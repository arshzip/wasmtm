/*
 * The valley: a meadow with a lake and a river, hills, and mountains all
 * round. Flat at the height of the map's own ground wherever a car can get.
 */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { fbm, noise, ridges } from '../../noise';
import type { Place } from '../../place';
import { land as layout } from './layout';

export const GROUND = 9;
/* the whole land, and the part with water */
const SIZE = 15000;
const CELLS = 1024;
export const WATER_SIZE = 3200;
const WATER_CELLS = 640;

/** How far into the water a place is (m; negative on land). */
export function water(x: number, z: number): number {
  let best = -Infinity;
  for (let i = 1; i < layout.river.length; i++) {
    const [ax, az, aw] = layout.river[i - 1];
    const [bx, bz, bw] = layout.river[i];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.max(best, aw + (bw - aw) * t - Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best + (fbm(x / 130, z / 130, 4, 70) - 0.5) * 52;
}

const smooth = THREE.MathUtils.smoothstep;

/** The land's height. */
function shape({ sun }: Place, x: number, z: number): number {
  const dx = x - layout.middle[0];
  const dz = z - layout.middle[1];
  const [sx, , sz] = sun.direction;
  const r = Math.hypot(dx, dz) + (fbm(x / 900, z / 900, 2, 80) - 0.5) * 500;
  if (r < 760) return GROUND;
  /* lower where the sun goes down */
  const west = (dx * sx + dz * sz) / (Math.hypot(dx, dz) * Math.hypot(sx, sz) || 1);
  const open = smooth(west, 0.80, 0.985);
  const hills = smooth(r, 800, 2100) * (fbm(x / 620, z / 620, 5, 90) * 250 - 30) * (1 - open * 0.8);
  const rise = smooth(r, 1500, 4300);
  const bent = fbm(x / 1500, z / 1500, 2, 95) * 700;
  const peaks = ridges((x + bent) / 2700, (z - bent) / 2700, 7, 100);
  const tall = 0.55 + noise(x / 2600, z / 2600, 120) * 0.9;
  const mountains = rise * ((1 - Math.exp(-peaks * 1.9)) * 1750 * tall + 120) * (1 - open * 0.80);
  return GROUND + Math.max(0, hills) + mountains;
}

const landHead = /* glsl */ `
  uniform sampler2D v2Land, v2Noise, v2Shore, v2Ripples, v2Mirror;
  uniform samplerCube v2SkyCube;
  uniform mat4 v2MirrorMatrix;
  uniform float v2Clock, v2MirrorOn;
`;

export class Land {
  readonly mesh: THREE.Mesh;
  readonly clock = { value: 0 };
  readonly mirror = { v2Mirror: { value: null as THREE.Texture | null }, v2MirrorMatrix: { value: new THREE.Matrix4() }, v2MirrorOn: { value: 0 } };
  private readonly heights = new Float32Array(CELLS * CELLS);
  private readonly made: { dispose(): void }[] = [];

  private readonly place: Place;

  constructor(shadow: StillShadow, skyCube: THREE.CubeTexture, pictures: { noise: THREE.Texture; ripples: THREE.Texture }) {
    this.place = shadow.place;
    const MIDDLE = new THREE.Vector2(...layout.middle);
    for (let z = 0; z < CELLS; z++) for (let x = 0; x < CELLS; x++) this.heights[z * CELLS + x] = shape(this.place, ...this.placeOf(x, z));

    /* the slopes (x, z), the height, and how deep in a fold of the land (dark) */
    const land = new Uint16Array(CELLS * CELLS * 4);
    const cell = SIZE / (CELLS - 1);
    const at = (x: number, z: number) => this.heights[Math.min(CELLS - 1, Math.max(0, z)) * CELLS + Math.min(CELLS - 1, Math.max(0, x))];
    for (let z = 0; z < CELLS; z++)
      for (let x = 0; x < CELLS; x++) {
        const h = at(x, z);
        const round = (at(x - 3, z) + at(x + 3, z) + at(x, z - 3) + at(x, z + 3)) / 4;
        const wide = (at(x - 10, z) + at(x + 10, z) + at(x, z - 10) + at(x, z + 10)) / 4;
        const fold = THREE.MathUtils.clamp((h - round) / 90 + (h - wide) / 330, -1, 1);
        land.set(
          [(at(x - 1, z) - at(x + 1, z)) / (2 * cell), (at(x, z - 1) - at(x, z + 1)) / (2 * cell), h, fold].map(THREE.DataUtils.toHalfFloat),
          (z * CELLS + x) * 4,
        );
      }
    const landPicture = new THREE.DataTexture(land, CELLS, CELLS, THREE.RGBAFormat, THREE.HalfFloatType);
    /* where water is, and where the woods are */
    const shore = new Uint16Array(WATER_CELLS * WATER_CELLS * 2);
    for (let z = 0; z < WATER_CELLS; z++)
      for (let x = 0; x < WATER_CELLS; x++) {
        const px = MIDDLE.x + (x / (WATER_CELLS - 1) - 0.5) * WATER_SIZE;
        const pz = MIDDLE.y + (z / (WATER_CELLS - 1) - 0.5) * WATER_SIZE;
        const o = (z * WATER_CELLS + x) * 2;
        shore[o] = THREE.DataUtils.toHalfFloat(water(px, pz));
        shore[o + 1] = THREE.DataUtils.toHalfFloat(this.woods(px, pz));
      }
    const shorePicture = new THREE.DataTexture(shore, WATER_CELLS, WATER_CELLS, THREE.RGFormat, THREE.HalfFloatType);
    for (const t of [landPicture, shorePicture]) {
      t.minFilter = t.magFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      this.made.push(t);
    }

    /* the mesh: close together in the middle, wide apart far out */
    const steps = 360;
    const position = new Float32Array((steps + 1) ** 2 * 3);
    const spread = (t: number) => {
      const s = t * 2 - 1;
      return Math.sign(s) * (Math.abs(s) * 0.34 + Math.abs(s) ** 2.4 * 0.66) * 0.498 * SIZE;
    };
    for (let j = 0, o = 0; j <= steps; j++)
      for (let i = 0; i <= steps; i++, o += 3) {
        const x = MIDDLE.x + spread(i / steps);
        const z = MIDDLE.y + spread(j / steps);
        position[o] = x;
        position[o + 1] = this.height(x, z);
        position[o + 2] = z;
      }
    const index = new Uint32Array(steps * steps * 6);
    for (let j = 0, o = 0; j < steps; j++)
      for (let i = 0; i < steps; i++, o += 6) {
        const a = j * (steps + 1) + i;
        index.set([a, a + steps + 1, a + 1, a + 1, a + steps + 1, a + steps + 2], o);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    const up = new Float32Array(position.length);
    for (let i = 1; i < up.length; i += 3) up[i] = 1;
    geometry.setAttribute('normal', new THREE.BufferAttribute(up, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));

    const material = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), shadow, 'land', {
      cheap: true,
      uniforms: {
        ...this.mirror,
        v2Land: { value: landPicture },
        v2Shore: { value: shorePicture },
        v2Noise: { value: pictures.noise },
        v2Ripples: { value: pictures.ripples },
        v2SkyCube: { value: skyCube },
        v2Clock: this.clock,
      },
      head: landHead,
      surface: /* glsl */ `
        vec2 xz = v2World.xz;
        vec2 place = (xz - vec2(${MIDDLE.x.toFixed(1)}, ${MIDDLE.y.toFixed(1)})) / ${SIZE.toFixed(1)} + 0.5;
        vec4 land = texture2D(v2Land, (place * ${(CELLS - 1).toFixed(1)} + 0.5) / ${CELLS.toFixed(1)});
        vec2 near = (xz - vec2(${MIDDLE.x.toFixed(1)}, ${MIDDLE.y.toFixed(1)})) / ${WATER_SIZE.toFixed(1)} + 0.5;
        vec2 shore = texture2D(v2Shore, (near * ${(WATER_CELLS - 1).toFixed(1)} + 0.5) / ${WATER_CELLS.toFixed(1)}).rg;
        float inside = step(abs(near.x - 0.5), 0.499) * step(abs(near.y - 0.5), 0.499);
        shore = mix(vec2(-60.0, 0.6), shore, inside);
        float far = length(v2World - cameraPosition);
        vec4 n1 = texture2D(v2Noise, xz / 730.0);
        vec4 n2 = texture2D(v2Noise, xz / 97.0 + n1.rg * 0.2);
        vec4 n3 = texture2D(v2Noise, xz / 13.0);
        vec4 n4 = texture2D(v2Noise, xz / 2600.0 + 0.3);
        /* the meadow: greens and dry golds in broad patches, mown in places, flowers */
        vec3 green = mix(vec3(0.070, 0.125, 0.022), vec3(0.135, 0.175, 0.032), n2.r);
        vec3 gold = mix(vec3(0.24, 0.205, 0.060), vec3(0.30, 0.235, 0.080), n2.g);
        vec3 c = mix(green, gold, smoothstep(0.42, 0.68, n1.r * 0.65 + n2.g * 0.35));
        float fine = 1.0 - smoothstep(60.0, 420.0, far);
        c *= 0.74 + (n3.g * 0.5 + n3.b * 0.3) * 0.66 * mix(0.6, 1.0, fine);
        float bed = smoothstep(0.56, 0.70, n1.g * 0.5 + n2.r * 0.5) * (1.0 - smoothstep(-10.0, 0.0, shore.r));
        vec4 petals = texture2D(v2Noise, xz / 3.1);
        float flowers = bed * smoothstep(0.66, 0.80, petals.b) * (1.0 - smoothstep(150.0, 700.0, far));
        c = mix(c, mix(vec3(0.62, 0.30, 0.52), vec3(0.80, 0.62, 0.14), step(0.5, n2.b + n1.b - 0.5)), flowers * 0.75);
        c = mix(c, mix(c, vec3(0.30, 0.19, 0.22), 0.45), bed * smoothstep(150.0, 700.0, far) * 0.6);
        /* woods: dark ground under the trees, and trees themselves where they are too far to stand */
        float steep = length(land.rg);
        float high = land.b + (n4.r - 0.5) * 260.0 + (n1.r - 0.5) * 170.0;
        float wooded = shore.g * inside;
        float forest = smoothstep(0.38, 0.52, n4.g * 0.45 + n1.r * 0.35 + n2.r * 0.20 + smoothstep(40.0, 260.0, land.b) * 0.21) * (1.0 - smoothstep(470.0, 720.0, high)) * (1.0 - smoothstep(0.75, 1.1, steep));
        forest = mix(forest, smoothstep(0.25, 0.6, wooded), inside);
        vec3 needles = mix(vec3(0.016, 0.034, 0.013), vec3(0.050, 0.070, 0.020), mix(texture2D(v2Noise, xz / 41.0).g, n4.b * 0.4 + n1.g * 0.6, smoothstep(600.0, 2200.0, far)));
        c = mix(c, needles * 1.2, forest * 0.92);
        /* rock and snow */
        vec4 cliffs = texture2D(v2Noise, (xz + v2World.yy * vec2(0.7, -0.5)) / 310.0);
        vec3 rock = mix(vec3(0.082, 0.074, 0.074), vec3(0.235, 0.200, 0.178), cliffs.r * 0.5 + cliffs.g * 0.5);
        float bare = smoothstep(0.50, 0.82, steep + (n2.r - 0.5) * 0.34) * smoothstep(70.0, 220.0, land.b);
        bare = max(bare, smoothstep(560.0, 800.0, high));
        c = mix(c, rock, bare);
        /* the shape: the land's, and finer folds */
        vec2 slope = land.rg;
        vec2 e = vec2(1.0 / 256.0, 0.0);
        vec2 p1 = xz / 1130.0 + n4.rg * 0.12, p2 = xz / 290.0 + n1.rg * 0.2;
        vec2 f1 = vec2(texture2D(v2Noise, p1 - e.xy).r - texture2D(v2Noise, p1 + e.xy).r, texture2D(v2Noise, p1 - e.yx).r - texture2D(v2Noise, p1 + e.yx).r);
        vec2 f2 = vec2(texture2D(v2Noise, p2 - e.xy).r - texture2D(v2Noise, p2 + e.xy).r, texture2D(v2Noise, p2 - e.yx).r - texture2D(v2Noise, p2 + e.yx).r);
        slope += (f1 * 11.0 + f2 * 6.5 * (1.0 - smoothstep(2000.0, 5000.0, far))) * smoothstep(0.12, 0.7, steep);
        float ledge = length(slope);
        float white = smoothstep(0.0, 1.0, (high - 760.0) / 260.0 + land.a * 0.5 - (ledge - 1.0) * 1.15 + (n2.g - 0.5) * 0.7);
        c *= 1.0 - 0.42 * bare * smoothstep(0.0, 0.5, (f1.x + f1.y + f2.x + f2.y) * 2.5);
        c = mix(c, vec3(0.80, 0.80, 0.84), white);
        slope *= 1.0 - white * 0.35;
        slope += (vec2(n3.g, n3.r) - 0.5) * 0.5 * fine;
        /* tree tops catch the light like a rough sea */
        vec4 tops = mix(texture2D(v2Noise, xz / 73.0), texture2D(v2Noise, xz.yx / 610.0 + n1.rg * 0.15), smoothstep(700.0, 2400.0, far));
        slope += (tops.gr - 0.5) * 2.4 * forest * (1.0 - wooded * inside) * (1.0 - smoothstep(2500.0, 7000.0, far) * 0.7);
        vec3 wn = normalize(vec3(slope.x, 1.0, slope.y));
        float folds = clamp(1.0 + land.a * 0.75, 0.25, 1.25);
        v2Sky *= folds;
        /* far peaks shade each other: less sun in the folds */
        v2Direct *= smoothstep(-0.62, -0.05, land.a + 0.12) * 0.5 + 0.5;

        /* water */
        float deep = shore.r + (n3.r - 0.5) * 1.6;
        float wet = smoothstep(-0.25, 0.25, deep);
        c = mix(c, vec3(0.30, 0.245, 0.165) * (0.75 + n3.g * 0.5), smoothstep(-4.5 - n2.r * 5.0, -2.0, shore.r) * (1.0 - wet));
        c *= 1.0 - 0.45 * smoothstep(-1.6, -0.1, deep) * (1.0 - wet);
        roughnessFactor = mix(mix(0.95, 0.62, white), 0.9, forest);
        vec3 toEye = normalize(cameraPosition - v2World);
        /* blades and petals with the sun behind them */
        float behind = pow(max(dot(-toEye, v2Sun), 0.0), 3.0);
        v2Glow += c * vec3(1.35, 0.95, 0.40) * behind * 1.5 * v2Direct * (1.0 - bare) * (1.0 - white) * (1.0 - wet) * (1.0 - forest);
        if (wet > 0.001) {
          float calm = 1.0 - smoothstep(50.0, 1500.0, far);
          vec2 flow = vec2(v2Clock * 0.35, v2Clock * 0.12);
          vec2 r1 = texture2D(v2Ripples, (xz + flow * 3.0) / 27.0).rg - 0.5;
          vec2 r2 = texture2D(v2Ripples, (xz.yx - flow * 2.0) / 11.0).rg - 0.5;
          vec2 r3 = texture2D(v2Ripples, (xz + flow) / 130.0).rg - 0.5;
          vec2 ripple = (r1 * 0.5 + r2.yx * 0.35) * mix(0.25, 1.0, calm) + r3 * 0.5;
          vec3 wave = normalize(vec3(ripple.x * 0.16, 1.0, ripple.y * 0.16));
          float facing = max(dot(toEye, wave), 0.02);
          float fresnel = 0.07 + 0.93 * pow(1.0 - facing, 3.6);
          vec3 back = reflect(-toEye, wave);
          back.y = abs(back.y);
          vec3 mirror = textureCube(v2SkyCube, back).rgb;
          if (v2MirrorOn > 0.5) {
            vec4 q = v2MirrorMatrix * vec4(v2World.x, ${GROUND.toFixed(1)}, v2World.z, 1.0);
            vec2 uv = q.xy / q.w + ripple * 0.030;
            vec4 m = texture2D(v2Mirror, uv);
            mirror = mix(mirror, m.rgb, m.a);
          }
          float depth = clamp(deep / 14.0, 0.0, 1.0);
          vec3 body = mix(vec3(0.085, 0.115, 0.070), vec3(0.006, 0.032, 0.042), sqrt(depth));
          float foam = (1.0 - smoothstep(0.1, 1.5, deep + sin(v2Clock * 0.7 + n2.r * 20.0) * 0.4)) * smoothstep(0.35, 0.75, n3.g);
          vec3 glint = vec3(16.0, 9.0, 4.2) * pow(max(dot(back, v2Sun), 0.0), 420.0) * v2Direct;
          vec3 water = body * (0.35 + 0.9 * v2Sky) + (mirror - body * 0.4) * fresnel + glint * fresnel * 3.0 + vec3(0.40, 0.34, 0.30) * foam * 0.5;
          /* all its light is here; nothing more is added */
          c *= 1.0 - wet;
          v2Glow += water * wet;
          v2Direct *= 1.0 - wet;
          v2Sky *= 1.0 - wet;
        }
        diffuseColor.rgb = c;
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
      `,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'v2-land';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.made.push(geometry, material);
  }

  private placeOf(x: number, z: number): [number, number] {
    const [mx, mz] = layout.middle;
    return [mx + (x / (CELLS - 1) - 0.5) * SIZE, mz + (z / (CELLS - 1) - 0.5) * SIZE];
  }

  height(x: number, z: number): number {
    const [mx, mz] = layout.middle;
    const fx = Math.min(CELLS - 1.001, Math.max(0, ((x - mx) / SIZE + 0.5) * (CELLS - 1)));
    const fz = Math.min(CELLS - 1.001, Math.max(0, ((z - mz) / SIZE + 0.5) * (CELLS - 1)));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const u = fx - ix;
    const v = fz - iz;
    const h = this.heights;
    const o = iz * CELLS + ix;
    return (h[o] * (1 - u) + h[o + 1] * u) * (1 - v) + (h[o + CELLS] * (1 - u) + h[o + CELLS + 1] * u) * v;
  }

  /** How thick the woods are here, 0 to 1: none by the road, the water or the mountains' tops. */
  woods(x: number, z: number): number {
    const { middle, village } = layout;
    const patch = smooth(fbm(x / 260, z / 260, 4, 140), 0.44, 0.60);
    const out = Math.hypot(x - middle[0], z - middle[1]);
    const more = Math.min(1, patch + smooth(out, 620, 1250) * smooth(fbm(x / 210, z / 210, 3, 150), 0.30, 0.5));
    const dry = 1 - smooth(water(x, z), -24, -9);
    const homes = smooth(Math.hypot((x - village.x) / 1.25, (z - village.z) / 0.8), 88, 125);
    return more * dry * homes * smooth(this.place.line!.nearest(x, z).distance, 42, 62);
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
