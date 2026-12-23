/*
 * The track. Its shape is the map's own, vertex for vertex, so what is seen is
 * what is driven on; what it is made of is new: packed earth, red hills, a
 * fort of sandstone blocks, woven cloth, weathered spires of rock.
 */
import * as THREE from 'three';
import { roadMap, type RoadMap } from '../../ground-map';
import { inTheLight, type StillShadow } from '../../light';
import { merge, signPicture } from '../../pieces';
import { paintedLines } from '../../road-paint';
import type { Part } from '../../roles';
import { Ground } from './ground';
import { LINES } from './layout';
import { desertGlsl } from './rock-glsl';

const positions = (g: THREE.BufferGeometry) => g.getAttribute('position').array as Float32Array;

/* where the spires stand: the middle and the reach of each one's lowest part */
function feet(position: Float32Array): [number, number, number, number][] {
  const found: { x: number; y: number; z: number; n: number; r: number }[] = [];
  const base = (x: number) => (x < 450 ? 9.1 : 25.1);
  const low: number[] = [];
  for (let i = 0; i < position.length; i += 3) if (position[i + 1] < base(position[i]) + 1.6) low.push(i);
  for (const i of low) {
    const [x, , z] = position.subarray(i, i + 3);
    const at = found.find((f) => Math.hypot(f.x / f.n - x, f.z / f.n - z) < 5.2);
    if (at) {
      at.x += x;
      at.z += z;
      at.n++;
    } else found.push({ x, y: base(x), z, n: 1, r: 0 });
  }
  return found.filter((f) => f.n > 20).map((f) => {
    let [x, z] = [f.x / f.n, f.z / f.n];
    let away: number[] = [];
    for (let again = 0; again < 4; again++) {
      /* (the others stand about six metres away) */
      const own = low.filter((i) => Math.hypot(position[i] - x, position[i + 2] - z) < 3.6);
      const middle = (k: number) => (Math.min(...own.map((i) => position[i + k])) + Math.max(...own.map((i) => position[i + k]))) / 2;
      [x, z] = [middle(0), middle(2)];
      away = own.map((i) => Math.hypot(position[i] - x, position[i + 2] - z));
    }
    return [x, f.y, z, away.reduce((m, d) => m + d, 0) / away.length];
  });
}

export class Track {
  readonly group = new THREE.Group();
  readonly road: RoadMap;
  readonly ground: Ground;
  readonly clock = { value: 0 };
  private readonly made: { dispose(): void }[] = [];

  constructor(parts: Part[], shadow: StillShadow, environment: THREE.Texture, pictures: { noise: THREE.Texture; asphalt: THREE.Texture }, exact: boolean) {
    const area = shadow.place.area!;
    const take = (...roles: string[]) => parts.filter((p) => roles.includes(p.role));
    const road = merge(take('road'));
    const ramp = merge(take('ramp'));
    const paving = merge(take('paving'));
    const earth = merge(take('earth'));
    const driven = new Float32Array([...[road, ramp, paving].flatMap((g) => [positions(g)])].reduce((n, a) => n + a.length, 0));
    [road, ramp, paving].reduce((at, g) => (driven.set(positions(g), at), at + positions(g).length), 0);
    this.road = roadMap(driven, exact, shadow.place);
    this.ground = new Ground([driven, positions(earth)], shadow.place);
    this.made.push(this.road, this.ground);
    const maps = {
      v2Edge: { value: this.road.edge },
      v2Way: { value: this.road.way },
      v2Noise: { value: pictures.noise },
      v2Stones: { value: pictures.asphalt },
      v2Clock: this.clock,
    };
    const head = /* glsl */ `
      uniform sampler2D v2Edge, v2Way, v2Noise, v2Stones;
      uniform float v2Clock;
      varying vec2 v2Uv;
      vec2 v2Place(vec2 xz) { return (xz - ${area.from.toFixed(1)}) / ${area.size.toFixed(1)}; }
      float v2Bands(float x, float from, float to, float w) { w = w * 0.75 + 1e-4; return smoothstep(from - w, from + w, x) * (1.0 - smoothstep(to - w, to + w, x)); }
      float v2Band(float x, float from, float to) { return v2Bands(x, from, to, fwidth(x)); }
      float v2Hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      const vec3 v2Cream = vec3(0.72, 0.62, 0.46);
      const vec3 v2Teal = vec3(0.012, 0.185, 0.205);
      const vec3 v2Rust = vec3(0.42, 0.085, 0.028);
      const vec3 v2Ochre = vec3(0.62, 0.30, 0.055);
      /* woven bands: diamonds and steps. p in metres along and up from 0 to 1 */
      vec3 v2Weave(vec2 p, float w) {
        float y = abs(p.y - 0.5) * 2.0;
        vec2 cell = vec2(abs(fract(p.x / 1.6) - 0.5) * 2.0, y);
        float diamond = floor((cell.x + cell.y * 0.9) * 5.0);
        vec3 c = diamond < 2.0 ? v2Cream : diamond < 3.0 ? v2Teal : diamond < 5.0 ? v2Rust : diamond < 6.0 ? v2Cream : v2Ochre;
        c = mix(c, mix(v2Rust, v2Cream, 0.28), smoothstep(0.25, 0.9, w));
        return mix(c, y > 0.93 ? v2Cream : v2Teal, step(0.84, y));
      }
      ${desertGlsl}
    `;
    const standard = (settings: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, envMap: environment, ...settings });
    const add = (role: string, geometry: THREE.BufferGeometry, settings: THREE.MeshStandardMaterialParameters, surface: string, more: { uniforms?: Record<string, THREE.IUniform>; cheap?: boolean; vertexHead?: string; vertex?: string; head?: string } = {}) => {
      const material = inTheLight(standard(more.cheap ? { ...settings, envMap: null } : settings), shadow, role, {
        cheap: more.cheap,
        uniforms: { ...maps, ...more.uniforms },
        vertexHead: `varying vec2 v2Uv;\n${more.vertexHead ?? ''}`,
        vertex: `v2Uv = uv;\n${more.vertex ?? ''}`,
        head: head + (more.head ?? ''),
        surface,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `v2-${role}`;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.made.push(geometry, material);
      return mesh;
    };
    const plain = (role: string, settings: THREE.MeshStandardMaterialParameters, surface = '') => {
      const list = take(role);
      if (list.length) add(role, merge(list), settings, surface);
    };

    /* the hills */
    const hills = /* glsl */ `
      vec2 xz = v2World.xz;
      float far = length(v2World - cameraPosition);
      float edge = texture2D(v2Edge, v2Place(xz)).r;
      float rough; vec2 bend;
      vec3 c = v2Sand(xz, far, rough, bend);
      vec4 broad = texture2D(v2Noise, xz / 71.0);
      vec4 near = texture2D(v2Noise, xz / 11.0);
      /* layers of rock where it is steep or has been washed bare */
      float steep = smoothstep(0.10, 0.30, 1.0 - v2Up.y + (broad.g - 0.5) * 0.10);
      vec3 rock = v2Layers(v2World.y * 3.1 + broad.r * 9.0, 0.75) * (0.72 + near.g * 0.5);
      c = mix(c, rock, steep * 0.85);
      /* dry grass on the gentle tops, gone to gold */
      float grown = smoothstep(0.50, 0.66, broad.g * 0.5 + near.r * 0.5) * (1.0 - steep) * smoothstep(-2.5, -7.0, edge);
      vec4 tufts = texture2D(v2Noise, xz / 1.7);
      c = mix(c, mix(vec3(0.33, 0.205, 0.095), vec3(0.175, 0.130, 0.062), tufts.b), grown * (0.25 + 0.45 * tufts.g));
      /* thrown up beside the road: paler, softer */
      float thrown = smoothstep(-7.0, -0.2, edge + (near.g - 0.5) * 4.0);
    `;
    /* the road itself: earth packed hard, two pale polished tracks, loose stuff between and outside */
    const packed = /* glsl */ `
      vec4 way = texture2D(v2Way, v2Place(xz));
      vec4 stones = texture2D(v2Stones, xz / 1.5);
      vec4 stones2 = texture2D(v2Stones, xz.yx / 3.7 + 0.37);
      float detail = 1.0 - smoothstep(15.0, 90.0, far);
      float along = texture2D(v2Noise, vec2(way.y / 60.0, way.x / 6.0)).a;
      float along2 = texture2D(v2Noise, vec2(way.y / 23.0 + 0.4, way.x / 2.3)).a;
      float off = way.x + (broad.r - 0.5) * 3.0;
      float tracks = exp(-pow((abs(off) - 0.85) / 0.36, 2.0)) + 0.75 * exp(-pow((abs(off + 2.6 * (broad.g - 0.4) * 2.0) - 0.85) / 0.42, 2.0)) + 0.5 * exp(-pow((abs(off - 3.4 * (near.r - 0.2)) - 0.85) / 0.5, 2.0));
      tracks = clamp(tracks * (0.45 + along * 0.8), 0.0, 1.0);
      float groove = exp(-pow(way.x / 4.2, 2.0));
      vec3 hard = mix(vec3(0.50, 0.265, 0.140), vec3(0.72, 0.475, 0.290), clamp(groove * 0.45 + along * 0.45 + (broad.r - 0.5) * 0.5, 0.0, 1.0));
      hard *= 0.80 + near.g * 0.22 + (along2 - 0.5) * 0.36;
      hard = mix(hard, vec3(0.300, 0.128, 0.062), tracks * 0.66);
      /* patches worn through to the red, and pools of pale dust */
      hard = mix(hard, vec3(0.42, 0.170, 0.074), smoothstep(0.52, 0.72, broad.g * 0.6 + near.r * 0.4) * 0.55);
      hard = mix(hard, vec3(0.78, 0.55, 0.36), smoothstep(0.56, 0.74, texture2D(v2Noise, xz / 33.0 + 0.5).g) * 0.35 * (1.0 - tracks));
      hard *= mix(1.0, 0.74 + stones.b * 0.52, detail * (1.0 - tracks * 0.5));
      /* loose stones beside the tracks */
      float loose = smoothstep(0.64, 0.80, stones2.b) * (1.0 - tracks) * detail;
      hard = mix(hard, mix(vec3(0.21, 0.095, 0.055), vec3(0.58, 0.40, 0.28), stones.g), loose * 0.7);
      float hardRough = 0.90 - tracks * 0.16;
      vec2 hardBend = ((stones.rg - 0.5) * 0.5 + (stones2.gr - 0.5) * 0.6) * detail * (1.0 - tracks * 0.6);
      /* ruts: the tracks lie a little lower */
      vec2 side = vec2(-way.w, way.z);
      hardBend += side * (along2 - 0.5) * 0.26 * detail;
    `;
    const land = (body: string) => /* glsl */ `${hills}${body}
      normal = normalize((viewMatrix * vec4(normalize(v2Up + vec3(bend.x, 0.0, bend.y) * 0.62), 0.0)).xyz);
      diffuseColor.rgb = c;
      roughnessFactor = rough;
    `;
    const mixed = /* glsl */ `
      float in01 = smoothstep(-0.9, 1.7, edge + (near.g - 0.5) * 3.0 + (stones.b - 0.5) * 0.8);
      vec3 loose3 = mix(c, vec3(0.40, 0.135, 0.052) * (0.75 + near.g * 0.5), thrown * 0.6);
      c = mix(loose3, hard, in01);
      rough = mix(rough, hardRough, in01);
      bend = mix(bend, hardBend, in01);
    `;
    add('earth', earth, { color: 0xffffff }, land(packed + mixed), { cheap: true });
    add('road', road, { color: 0xffffff }, land(packed + mixed), { cheap: true });
    /* from the paving down to the earth: slabs under blown sand */
    const slabs = /* glsl */ `
      vec2 slab = xz / vec2(2.4, 1.6) + vec2(0.5 * mod(floor(xz.y / 1.6), 2.0), 0.0);
      vec2 cell = abs(fract(slab) - 0.5);
      vec2 w2 = fwidth(xz / vec2(2.4, 1.6));
      float joint = max(v2Bands(cell.x, 0.488, 0.6, w2.x), v2Bands(cell.y, 0.482, 0.6, w2.y));
      float own = v2Hash(floor(slab));
      vec3 floor3 = mix(vec3(0.40, 0.265, 0.165), vec3(0.60, 0.44, 0.30), own) * (0.80 + near.g * 0.3) * mix(1.0, 0.82 + stones.b * 0.36, detail);
      floor3 *= 1.0 - joint * 0.5;
      floor3 *= 1.0 - tracks * 0.22;
      float dust = smoothstep(0.46, 0.74, broad.g * 0.4 + near.r * 0.6);
      floor3 = mix(floor3, vec3(0.57, 0.31, 0.16), dust * 0.55);
    `;
    add('ramp', ramp, { color: 0xffffff }, land(`${packed}${slabs}
      float sunk = smoothstep(0.30, 0.62, near.r * 0.55 + stones.b * 0.2 + broad.g * 0.35);
      c = mix(floor3, hard, sunk); rough = 0.86; bend = hardBend * 0.6;`), { cheap: true });
    add('paving', paving, { color: 0xffffff }, land(`${packed}${slabs}
      float paint = v2Band(edge, 0.5, 0.85) * 0.0;
      vec3 ink = vec3(0.80, 0.76, 0.68);
      ${paintedLines(LINES)}
      paint *= 0.62 + 0.38 * smoothstep(0.25, 0.6, near.g + (1.0 - dust) * 0.3);
      c = mix(floor3, ink * (0.85 + near.g * 0.2), paint);
      rough = mix(0.82, 0.6, paint); bend = hardBend * 0.35;`), { cheap: true });

    /* walls of cut sandstone, worn by the wind; roofs of glazed tiles; slits with lamps behind them */
    plain('fort', { color: 0xffffff, roughness: 0.88 }, /* glsl */ `
      vec4 broad = texture2D(v2Noise, vec2(v2World.x + v2World.z, v2World.y) / 41.0);
      vec4 near = texture2D(v2Noise, vec2(v2World.x - v2World.z, v2World.y * 1.4) / 6.3);
      vec4 grain = texture2D(v2Stones, vec2(v2World.x + v2World.z, v2World.y) / 2.1);
      float far = length(v2World - cameraPosition);
      float detail = 1.0 - smoothstep(20.0, 110.0, far);
      float along = abs(v2Up.x) > abs(v2Up.z) ? v2World.z : v2World.x;
      float row = v2World.y / 0.62;
      float run = along / 1.35 + 0.5 * mod(floor(row), 2.0);
      vec2 cell = abs(vec2(fract(run), fract(row)) - 0.5);
      float wr = fwidth(v2World.y / 0.62), wa = fwidth(along / 1.35);
      float joint = max(v2Bands(cell.x, 0.478, 0.6, wa), v2Bands(cell.y, 0.458, 0.6, wr));
      joint = mix(joint, 0.10, smoothstep(0.3, 1.0, max(wa, wr)));
      float own = mix(v2Hash(vec2(floor(run), floor(row))), 0.5, smoothstep(0.3, 1.0, max(wa, wr)));
      vec3 c = mix(vec3(0.46, 0.225, 0.105), vec3(0.68, 0.40, 0.215), own * 0.6 + broad.r * 0.4);
      c *= (0.82 + near.g * 0.34) * mix(1.0, 0.84 + grain.b * 0.32, detail);
      c *= 1.0 - joint * 0.42;
      /* dark below the battlements, and where the ground's damp and dust reach */
      c *= 1.0 - smoothstep(0.55, 0.85, texture2D(v2Noise, vec2(v2World.y / 60.0, (v2World.x + v2World.z) / 9.0)).a) * 0.28;
      c = mix(c, vec3(0.47, 0.20, 0.09), (1.0 - smoothstep(25.0, 27.6, v2World.y + near.r * 1.4)) * 0.6);
      float wall = 1.0 - smoothstep(0.10, 0.28, abs(v2Up.y));
      /* slits: narrow, deep, some with a light behind */
      vec2 slit = vec2(along / 4.4, (v2World.y - 29.5) / 4.2);
      vec2 in2 = vec2(abs(fract(slit.x) - 0.5) * 4.4, abs(fract(slit.y) - 0.5) * 4.2);
      float arch = in2.x + max(0.0, (fract(slit.y) - 0.62)) * 1.2;
      float open = v2Bands(arch, -1.0, 0.21, fwidth(along)) * v2Bands(in2.y, -1.0, 0.72, fwidth(v2World.y)) * wall * step(29.5, v2World.y) * step(v2World.y, 37.8) * step(0.35, v2Hash(floor(slit)));
      c = mix(c, vec3(0.018, 0.012, 0.010), open);
      v2Glow += vec3(1.9, 0.85, 0.24) * open * step(0.72, v2Hash(floor(slit) + 7.0)) * 0.5;
      /* roofs */
      float roof = smoothstep(0.30, 0.42, v2Up.y) * (1.0 - smoothstep(0.90, 0.97, v2Up.y)) * smoothstep(33.0, 35.0, v2World.y);
      float tile = abs(fract(v2World.y / 0.34 ) - 0.5) * 2.0;
      vec3 glaze = mix(vec3(0.010, 0.165, 0.185), vec3(0.030, 0.315, 0.300), near.g) * (0.66 + 0.5 * mix(tile, 0.6, smoothstep(0.2, 0.8, fwidth(v2World.y / 0.34))));
      c = mix(c, glaze, roof);
      /* sand on what lies flat */
      c = mix(c, vec3(0.55, 0.30, 0.155), smoothstep(0.90, 0.98, v2Up.y) * 0.6);
      diffuseColor.rgb = c;
      roughnessFactor = mix(0.88, 0.30, roof);
      vec3 sideways = normalize(cross(vec3(0.0, 1.0, 0.0), v2Up) + 1e-4);
      vec3 wn = normalize(v2Up + (sideways * (grain.r - 0.5) + vec3(0.0, grain.g - 0.5, 0.0)) * 0.55 * detail * (1.0 - roof));
      normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
    `);
    /* the spires: layers of hard and soft rock */
    plain('spire', { color: 0xffffff, roughness: 0.92 }, /* glsl */ `
      vec4 broad = texture2D(v2Noise, v2World.xz / 23.0);
      vec2 face = abs(v2Up.x) > abs(v2Up.z) ? v2World.zy : v2World.xy;
      vec4 near = texture2D(v2Noise, face * vec2(0.5, 1.6) / 4.1);
      vec4 grain = texture2D(v2Stones, face / 2.2);
      float h = v2World.y - (v2World.x < 450.0 ? 9.0 : 25.0);
      vec3 c = v2Layers(h * 5.2 + broad.r * 18.0, 1.0);
      float fine = 0.5 + 0.5 * sin(h * 17.0 + near.r * 5.0);
      c *= 0.74 + fine * 0.16 * (1.0 - smoothstep(60.0, 200.0, length(v2World - cameraPosition))) + near.g * 0.34 + (grain.b - 0.5) * 0.2;
      /* the undersides are dark and the tops dusty */
      c = mix(c, vec3(0.64, 0.38, 0.20), smoothstep(0.25, 0.8, v2Up.y) * 0.38);
      v2Sky *= 0.55 + 0.45 * smoothstep(-0.6, 0.3, v2Up.y);
      diffuseColor.rgb = c;
      vec3 sideways = normalize(cross(vec3(0.0, 1.0, 0.0), v2Up) + 1e-4);
      normal = normalize((viewMatrix * vec4(normalize(v2Up + (sideways * (grain.r - 0.5) + vec3(0.0, (grain.g - 0.5) + cos(h * 17.0 + near.r * 5.0) * 0.22, 0.0)) * 0.6), 0.0)).xyz);
    `);
    /* rubble round their feet, inside their own reach */
    const rubble = new THREE.SphereGeometry(1, 28, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const spots = feet(positions(merge(take('spire'))));
    const heaps = new THREE.InstancedMesh(
      rubble,
      inTheLight(standard({ color: 0xffffff, roughness: 0.95, envMap: null }), shadow, 'rubble', {
        cheap: true,
        uniforms: maps,
        vertexHead: 'varying vec2 v2Uv;',
        vertex: 'v2Uv = uv;',
        head,
        surface: 'float rough; vec2 bend; vec4 near = texture2D(v2Noise, v2World.xz / 2.3); diffuseColor.rgb = v2Sand(v2World.xz, 0.0, rough, bend) * (0.62 + near.g * 0.4); v2Sky *= 0.6;',
      }),
      spots.length,
    );
    spots.forEach(([x, y, z, r], i) => heaps.setMatrixAt(i, new THREE.Matrix4().makeScale(r * 1.1, 0.95, r * 1.1).setPosition(x, y - 0.3, z)));
    heaps.receiveShadow = true;
    heaps.computeBoundingSphere();
    this.group.add(heaps);
    this.made.push(rubble, heaps, heaps.material as THREE.Material);
    /* what the fort and the spires stand on: drifted sand and footing */
    plain('footing', { color: 0xffffff, roughness: 0.95 }, /* glsl */ `
      float rough; vec2 bend;
      diffuseColor.rgb = v2Sand(v2World.xz, length(v2World - cameraPosition), rough, bend);
      normal = normalize((viewMatrix * vec4(normalize(v2Up + vec3(bend.x, 0.0, bend.y) * 0.5), 0.0)).xyz);
    `);
    /* the round barriers: canvas tubes, rust and cream */
    plain('tube', { color: 0xffffff, roughness: 0.62 }, /* glsl */ `
      vec4 near = texture2D(v2Noise, (v2World.xz + v2World.yy) / 3.1);
      float s = (abs(v2Up.x) > abs(v2Up.z) ? v2World.z : v2World.x) / 4.0;
      vec4 way = texture2D(v2Way, v2Place(v2World.xz));
      s = way.y / 5.0;
      float w = fwidth(s);
      float block = smoothstep(-w, w, abs(fract(s) - 0.5) - 0.25);
      block = mix(block, 0.5, smoothstep(0.4, 1.2, w));
      vec3 c = mix(v2Cream, v2Rust * 1.15, block);
      c *= 0.84 + near.g * 0.24;
      c = mix(c, vec3(0.50, 0.26, 0.13), smoothstep(0.35, -0.75, v2Up.y) * 0.6 + smoothstep(0.55, 0.8, near.r) * 0.3);
      diffuseColor.rgb = c;
    `);
    /* the rest of them, and the gates' arches: deep teal with bands of cream */
    const sleeve = (base: string) => /* glsl */ `
      vec4 near = texture2D(v2Noise, (v2World.xz + v2World.yy) / 3.1);
      vec4 way = texture2D(v2Way, v2Place(v2World.xz));
      float s = way.y / 2.6;
      float w = fwidth(s);
      float band = mix(v2Bands(abs(fract(s) - 0.5), -1.0, 0.11, w), 0.22, smoothstep(0.4, 1.2, w));
      vec3 c = mix(${base}, v2Cream, band) * (0.80 + near.g * 0.34);
      c = mix(c, vec3(0.46, 0.20, 0.09), smoothstep(0.1, -0.8, v2Up.y) * 0.5 + smoothstep(0.55, 0.8, near.r) * 0.35);
      diffuseColor.rgb = c;
    `;
    plain('rubber', { color: 0xffffff, roughness: 0.6 }, sleeve('v2Teal * 1.25'));
    plain('sleeve', { color: 0xffffff, roughness: 0.65 }, sleeve('v2Rust * 1.2'));
    /* panels that close the sides of the climb: boards of old timber, painted once */
    plain('panel', { color: 0xffffff, roughness: 0.82 }, /* glsl */ `
      float run = abs(v2Up.x) > abs(v2Up.z) ? v2World.z : v2World.x;
      float b = run / 0.42;
      float own = v2Hash(vec2(floor(b), 3.0));
      vec4 wood = texture2D(v2Noise, vec2(v2World.y / 9.0 + own, b / 14.0));
      vec4 broad = texture2D(v2Noise, vec2(run, v2World.y) / 13.0);
      float gap = v2Bands(abs(fract(b) - 0.5), 0.465, 0.6, fwidth(b));
      vec3 c = mix(vec3(0.20, 0.105, 0.055), vec3(0.42, 0.265, 0.155), wood.a * 0.6 + own * 0.4);
      /* two painted stripes along the slope, worn */
      float s = (v2World.y - 8.0 - clamp(v2World.x - 455.0, 0.0, 62.0) * 0.27) / 1.7;
      float stripe = v2Band(s, 0.9, 1.5) + v2Band(s, 1.8, 2.4);
      c = mix(c, (s < 1.65 ? v2Cream : v2Teal * 1.7) * (0.8 + own * 0.3), stripe * (0.9 - 0.5 * smoothstep(0.45, 0.7, wood.a)));
      c *= 0.85 + broad.r * 0.25;
      diffuseColor.rgb = c * (1.0 - gap * 0.7);
    `);
    plain('metal', { color: 0x6d5a4b, roughness: 0.5, metalness: 0.75 }, 'vec4 near = texture2D(v2Noise, (v2World.xz + v2World.yy) / 2.9); float rust = smoothstep(0.42, 0.66, near.g); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.085, 0.035), rust * 0.8); metalnessFactor *= 1.0 - rust; roughnessFactor = mix(0.42, 0.85, rust);');
    /* posts and frames: old timber */
    plain('timber', { color: 0xffffff, roughness: 0.8 }, 'vec4 near = texture2D(v2Noise, vec2(v2World.y * 0.4, v2World.x + v2World.z) / 1.9); diffuseColor.rgb = mix(vec3(0.135, 0.070, 0.036), vec3(0.34, 0.205, 0.115), near.a * 0.6 + near.g * 0.4);');
    /* canvas in the sun: broad stripes, each tent its own two colours, the light coming through */
    plain('cloth', { color: 0xffffff, roughness: 0.85 }, /* glsl */ `
      vec4 near = texture2D(v2Noise, (v2World.xz + v2World.yy) / 2.7);
      vec2 tent = floor(v2World.xz / 27.0);
      float pick = v2Hash(tent);
      vec3 one = pick < 0.34 ? v2Teal * 1.5 : pick < 0.67 ? v2Rust * 1.3 : v2Ochre;
      float s = (pick < 0.5 ? v2World.x : v2World.z) / 1.5;
      float w = fwidth(s);
      float stripe = mix(smoothstep(-w, w, abs(fract(s) - 0.5) - 0.25), 0.5, smoothstep(0.4, 1.2, w));
      vec3 c = mix(v2Cream, one, stripe) * (0.86 + near.g * 0.2);
      diffuseColor.rgb = c;
      v2Glow += c * vec3(1.0, 0.80, 0.55) * 0.30 * v2Direct;
    `);
    /* boards and banners: woven bands */
    const woven = /* glsl */ `
      vec4 near = texture2D(v2Noise, (v2World.xz + v2World.yy) / 2.3);
      float run = abs(v2Up.x) > abs(v2Up.z) ? v2World.z : v2World.x;
      vec3 c = v2Weave(vec2(run, clamp(fract(v2Uv.y), 0.01, 0.99)), fwidth(run) * 3.0) * (0.84 + near.g * 0.22);
      diffuseColor.rgb = c;
      v2Glow += c * vec3(1.0, 0.80, 0.55) * 0.12 * v2Direct;
    `;
    plain('board', { color: 0xffffff, roughness: 0.85 }, woven);
    plain('banner', { color: 0xffffff, roughness: 0.85 }, woven);
    /* the fence round it all: a net on posts */
    const nets = take('net');
    if (nets.length)
      add('net', merge(nets), { color: 0x8a6f52, roughness: 0.9, alphaToCoverage: true }, /* glsl */ `
        float run = abs(v2Up.x) > abs(v2Up.z) ? v2World.z : v2World.x;
        vec2 p = vec2(run + v2World.y, run - v2World.y) / 0.34;
        vec2 w = fwidth(p);
        vec2 d = abs(fract(p) - 0.5);
        float cord = max(v2Bands(d.x, 0.44, 0.6, w.x), v2Bands(d.y, 0.44, 0.6, w.y));
        cord = mix(cord, 0.17, smoothstep(0.35, 0.9, max(w.x, w.y)));
        diffuseColor.a = cord;
        if (cord < 0.02) discard;
      `);

    /* the gates' signs: painted boards */
    const words = signPicture([
      ['START', '#0f5a60', '#f6e7c8', '#e9a13a'],
      ['CHECKPOINT', '#d99a35', '#3a1a0c', '#8f2c12'],
      ['FINISH', '#9c2f12', '#f8ead0', '#f8ead0'],
    ]);
    this.made.push(words);
    const word: number[] = [];
    const signs = merge(take('sign'), (_position, _uv, from, to, part) => {
      for (let i = from; i < to; i++) word.push(part.word ?? 0);
    });
    signs.setAttribute('word', new THREE.BufferAttribute(new Float32Array(word), 1));
    add(
      'sign',
      signs,
      { color: 0xffffff, roughness: 0.6 },
      /* glsl */ `
        vec2 at = fract(v2Uv);
        vec4 near = texture2D(v2Noise, vec2(v2World.y * 0.3, v2World.x + v2World.z) / 2.1);
        vec3 c = texture2D(v2Words, vec2(at.x, 1.0 - (floor(v2Word + 0.5) + 1.0 - clamp(at.y, 0.01, 0.99)) / 3.0)).rgb;
        diffuseColor.rgb = c * (0.84 + near.a * 0.2);
        v2Glow += c * 0.10;
      `,
      { uniforms: { v2Words: { value: words } }, vertexHead: 'attribute float word;\nvarying float v2Word;', vertex: 'v2Word = word;', head: 'uniform sampler2D v2Words;\nvarying float v2Word;' },
    );
    /* the gates' spotlights: rows of small lamps in a dark frame */
    plain('spots', { color: 0x1a110b, roughness: 0.4 }, /* glsl */ `
      vec2 at = fract(v2Uv) * vec2(6.0, 6.0);
      vec2 w = fwidth(v2Uv * vec2(6.0, 6.0));
      float r = length(fract(at) - 0.5);
      float lamp = 1.0 - smoothstep(0.30 - max(w.x, w.y), 0.30 + max(w.x, w.y), r);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.20, 0.10), v2Bands(r, 0.31, 0.37, max(w.x, w.y)));
      v2Glow += vec3(2.3, 1.45, 0.62) * lamp * (0.55 + 0.45 * smoothstep(0.3, 0.0, r));
    `);
    plain('lamp', { color: 0x15100c, roughness: 0.3 }, 'v2Glow += vec3(1.6, 0.75, 0.2) * smoothstep(0.3, 0.1, length(fract(v2Uv * vec2(1.0, 3.0)) - 0.5));');
  }

  update(seconds: number): void {
    this.clock.value = seconds % 3200;
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
