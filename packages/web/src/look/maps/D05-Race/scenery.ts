/* A desert: a plain of sand with cacti and dry bushes, table mountains and towers of layered rock, dunes. What it is like is in land.ts. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { fbm, random } from '../../noise';
import { vec } from '../../place';
import { GROUND, type Ground } from './ground';
import { houses } from './houses';
import * as land from './land';
import { Balloons } from './props';
import { boulder, stack } from './rocks';
import { plant, spots } from './scatter';
import { FLAT, MIDDLE, Terrain } from './terrain';
import { palm, treeMaterial } from './trees';

const smooth = THREE.MathUtils.smoothstep;
const [mx, mz] = MIDDLE;

/** How high the land is above the track's ground. */
function height(x: number, z: number): number {
  const r = Math.hypot(x - mx, z - mz);
  if (r < FLAT) return 0;
  const s = land.SEED;
  /* dunes: steep on the side away from the wind */
  const w = x * 0.8 + z * 0.6 + fbm(x / 500, z / 500, 3, s + 5) * 700;
  const t = ((w / 330) % 1 + 1) % 1;
  const dune = (t < 0.72 ? smooth(t, 0, 0.72) : 1 - smooth(t, 0.72, 1)) * (0.4 + fbm(x / 800, z / 800, 2, s + 6));
  return smooth(r, FLAT, 1500) * dune * land.DUNES + smooth(r, 900, 2200) * fbm(x / 900, z / 900, 4, s) * 45 + smooth(r, 3000, 7500) * fbm(x / 2400, z / 2400, 3, s + 1) * 260;
}

const layers = /* glsl */ `
  vec3 v2Layers(float h, float soft) {
    float a = texture2D(v2Noise, vec2(h / 150.0, 0.37)).r, b = texture2D(v2Noise, vec2(h / 44.0, 0.81)).g, d = texture2D(v2Noise, vec2(h / 9.0, 0.23)).g;
    vec3 c = mix(${vec(land.LAYERS[0])}, ${vec(land.LAYERS[1])}, smoothstep(0.34, 0.62, a));
    c = mix(c, ${vec(land.LAYERS[2])}, smoothstep(0.60, 0.70, b) * 0.75 * soft);
    c = mix(c, ${vec(land.LAYERS[0])} * 0.5, smoothstep(0.38, 0.30, b) * 0.65 * soft);
    return c * (0.86 + d * 0.28);
  }`;

export class Scenery {
  readonly still = new THREE.Group();
  readonly others: THREE.Object3D[] = [];
  private readonly made: { dispose(): void }[] = [];
  private readonly moving: { update(seconds: number): void }[] = [];

  constructor(ground: Ground, shadow: StillShadow, environment: THREE.Texture, pictures: { noise: THREE.Texture; asphalt: THREE.Texture; ripples: THREE.Texture }, many: number, path?: Float32Array) {
    const s = land.SEED;
    const terrain = new Terrain(ground, shadow, pictures, height, '', /* glsl */ `
      vec4 n1 = texture2D(v2Noise, xz / 410.0);
      vec4 n2 = texture2D(v2Noise, xz / 57.0 + n1.rg * 0.2);
      vec4 n3 = texture2D(v2Noise, xz / 7.3);
      vec4 s1 = texture2D(v2Stones, xz / 2.3);
      vec4 s2 = texture2D(v2Stones, xz.yx / 6.1 + 0.3);
      float fine = 1.0 - smoothstep(25.0, 130.0, far);
      c = mix(${vec(land.SAND[0])}, ${vec(land.SAND[1])}, smoothstep(0.30, 0.70, n1.r * 0.5 + n2.r * 0.5));
      c = mix(c, ${vec(land.SAND[2])}, smoothstep(0.52, 0.80, n2.g * 0.6 + n1.g * 0.4) * 0.7);
      c *= 0.80 + n3.g * 0.36;
      float stony = smoothstep(0.50, 0.68, n2.r * 0.5 + n1.b * 0.2 + n2.b * 0.3) * ${land.STONY.toFixed(2)};
      c = mix(c, ${vec(land.LAYERS[0])} * 1.2, smoothstep(0.60, 0.74, s2.b) * stony * fine * 0.8);
      float wave = dot(xz, vec2(2.1, 1.1)) + n2.r * 34.0 + n3.r * 5.0;
      float blown = (1.0 - stony) * fine;
      c *= 1.0 + sin(wave) * 0.06 * blown;
      /* bushes too far to stand */
      c = mix(c, ${vec(land.BUSH[0])}, smoothstep(0.60, 0.72, texture2D(v2Noise, xz / 83.0).g) * smoothstep(0.42, 0.62, texture2D(v2Noise, xz / 1900.0 + 0.2).g) * smoothstep(250.0, 700.0, far) * 0.5 * ${land.STONY.toFixed(2)});
      bend = ((s1.rg - 0.5) * (0.35 + stony * 0.6) + vec2(0.88, 0.47) * cos(wave) * 0.16 * blown) * fine * 0.5;
    `);
    this.others.push(terrain.mesh);
    this.made.push(terrain);

    /* the rocks */
    const rock = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), shadow, 'butte', {
      cheap: true,
      uniforms: { v2Noise: { value: pictures.noise } },
      vertexHead: 'varying float v2Tall;\nvarying vec2 v2Own;',
      vertex: 'v2Tall = position.y; v2Own = instanceMatrix[3].xz;',
      head: `uniform sampler2D v2Noise;\nvarying float v2Tall;\nvarying vec2 v2Own;\n${layers}`,
      surface: /* glsl */ `
        float far = length(v2World - cameraPosition);
        float steep = 1.0 - smoothstep(0.35, 0.75, v2Up.y);
        vec4 broad = texture2D(v2Noise, vec2(v2World.x * v2Up.z - v2World.z * v2Up.x, v2World.y) / 170.0);
        vec4 near = texture2D(v2Noise, vec2(v2World.x + v2World.z, v2World.y * 1.3) / 37.0);
        vec3 c = v2Layers(v2World.y * 0.40 + texture2D(v2Noise, v2World.xz / 1500.0).r * 40.0 + near.r * 1.6 + dot(v2Own, vec2(0.013, 0.021)), 1.0);
        c *= mix(1.0, 0.52, smoothstep(0.50, 0.78, texture2D(v2Noise, vec2(v2World.y / 900.0, (v2World.x - v2World.z) / 60.0)).a) * smoothstep(0.35, 0.55, v2Tall));
        c *= (0.74 + near.g * 0.30 + broad.g * 0.22) * (1.0 - 0.4 * smoothstep(0.42, 0.28, texture2D(v2Noise, vec2(v2World.y / 700.0, (v2World.x + v2World.z) / 95.0)).a));
        vec3 sand = mix(${vec(land.SAND[0])}, ${vec(land.SAND[1])}, broad.r) * (0.82 + near.r * 0.3);
        diffuseColor.rgb = mix(sand, c, steep);
        vec2 q = vec2(v2World.x + v2World.z, v2World.y * 0.7) / 90.0;
        vec2 e = vec2(1.0 / 256.0, 0.0);
        float dx = texture2D(v2Noise, q + e.xy).g - texture2D(v2Noise, q - e.xy).g;
        float dy = texture2D(v2Noise, q + e.yx).g - texture2D(v2Noise, q - e.yx).g;
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), v2Up) + 1e-4);
        normal = normalize((viewMatrix * vec4(normalize(v2Up - (side * dx + vec3(0.0, dy, 0.0)) * 5.0 * steep), 0.0)).xyz);
        v2Sky *= 0.62 + 0.38 * smoothstep(0.0, 0.7, v2Tall);
      `,
    });
    this.made.push(rock);
    const next = random(s + 10);
    const lists: [number, number, number, number, number][][] = [[], [], []];
    for (let i = 0; i < land.BUTTES; i++) {
      const near = i < land.BUTTES * 0.36;
      const a = (i / (near ? land.BUTTES * 0.36 : land.BUTTES * 0.64)) * Math.PI * 2 + (next() - 0.5) * 0.5 + s;
      const r = near ? 1260 + next() * 750 : 2500 + next() * 4300;
      const shape = Math.floor(next() * 3);
      const size = (near ? 1 : 1.5 + next()) * (shape === 1 ? 0.55 : 1);
      lists[shape].push([mx + Math.cos(a) * r, mz + Math.sin(a) * r, (130 + next() * 150) * size, (190 + next() * 210) * (near ? 1 : 1.15), next() * 6.28]);
    }
    const matrix = new THREE.Matrix4();
    const turned = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    lists.forEach((list, k) => {
      if (!list.length) return;
      const g = stack(s + 400 + k * 10, 1, land.ROUND, 240, 64);
      const mesh = new THREE.InstancedMesh(g, rock, list.length);
      list.forEach(([x, z, wide, tall, turn], i) => mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, GROUND + height(x, z) - 6 - tall * 0.02, z), turned.setFromAxisAngle(up, turn), new THREE.Vector3(wide * (k === 2 ? 1.5 : 1), tall, wide))));
      mesh.computeBoundingSphere();
      this.others.push(mesh);
      this.made.push(g, mesh);
    });
    const inRock = (x: number, z: number) => lists.some((l) => l.some(([bx, bz, wide]) => Math.hypot(x - bx, z - bz) < wide * 1.7));

    /* what grows and lies about */
    const green = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 }), shadow, 'cactus', {
      cheap: true,
      vertexHead: 'attribute float rib;\nvarying float v2Rib;\nvarying float v2High;',
      vertex: 'v2Rib = rib; v2High = position.y;',
      head: 'varying float v2Rib;\nvarying float v2High;',
      surface: /* glsl */ `
        float r = mix(abs(fract(v2Rib * 14.0) - 0.5) * 2.0, 0.5, smoothstep(0.3, 1.0, fwidth(v2Rib * 14.0)));
        diffuseColor.rgb = mix(vec3(0.030, 0.062, 0.022), vec3(0.150, 0.205, 0.082), r * 0.8 + v2High * 0.15);
      `,
    });
    const dry = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide }), shadow, 'bush', {
      cheap: true,
      vertexHead: 'attribute float rib;\nvarying float v2Rib;\nvarying float v2Own;',
      vertex: 'v2Rib = rib; v2Own = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);',
      head: 'varying float v2Rib;\nvarying float v2Own;',
      surface: /* glsl */ `
        normal = normalize((viewMatrix * vec4(normalize(vec3(v2Up.x, abs(v2Up.y) + 0.35, v2Up.z)), 0.0)).xyz);
        diffuseColor.rgb = mix(vec3(0.075, 0.052, 0.026), v2Own < 0.55 ? ${vec(land.BUSH[0])} * 2.0 : ${vec(land.BUSH[1])}, v2Rib);
        v2Sky *= 0.4 + 0.6 * v2Rib;
      `,
    });
    const loose = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), shadow, 'boulder', {
      cheap: true,
      uniforms: { v2Noise: { value: pictures.noise } },
      head: `uniform sampler2D v2Noise;\n${layers}`,
      surface: 'vec4 near = texture2D(v2Noise, (v2World.xz + v2World.y) / 5.0); diffuseColor.rgb = v2Layers(v2World.y * 2.2 + near.r * 3.0, 0.6) * (0.7 + near.g * 0.5);',
    });
    this.made.push(green, dry, loose);
    const patch = (x: number, z: number, wide: number) => fbm(x / wide, z / wide, 3, s + 30);
    if (land.CACTI > 0) [0, 1].forEach((k) => plant(this.still, this.made, spots(ground, height, s + 50 + k, 1300 * land.CACTI * many, 100, 1300, 55, (x, z, _h, n) => (patch(x, z, 240) < 0.47 || inRock(x, z) ? 0 : 4.5 + n() * 5.5)), cactus(k), green));
    [0, 1].forEach((k) => plant(this.still, this.made, spots(ground, height, s + 60 + k, 9000 * land.BUSHES * many, 60, 1000, 26, (x, z, _h, n) => (patch(x, z, 90) < 0.5 || inRock(x, z) ? 0 : 0.7 + n() * 0.9)), bush(60 + k), dry));
    [0, 1].forEach((k) => plant(this.still, this.made, spots(ground, height, s + 70 + k, 1200, 100, 1400, 55, (x, z, _h, n) => (patch(x, z, 170) < 0.52 || inRock(x, z) ? 0 : 0.4 + n() ** 4 * 5.5)), boulder(70 + k * 3), loose));

    /* an oasis: palms, and a few flat houses */
    if (land.OASIS) {
      const [ox, oz] = [mx + Math.cos(land.OASIS_AT) * 900, mz + Math.sin(land.OASIS_AT) * 900];
      const fronds = treeMaterial(shadow, 'palm', [[[0.03, 0.07, 0.02], [0.14, 0.2, 0.06]]], [0.2, 0.135, 0.085]);
      this.made.push(fronds);
      [0, 1].forEach((k) => plant(this.still, this.made, spots(ground, height, s + 80 + k, 9000, 620, 1250, 55, (x, z, _h, n) => (Math.hypot(x - ox, z - oz) > 60 + n() * 130 || n() < 0.35 ? 0 : 9 + n() * 8)), palm(60 + k, true), fronds, { geometry: palm(64 + k, false), beyond: 260, ground, path }));
      const places: [number, number, number, number][] = [];
      for (let i = 0; i < 400 && places.length < 20; i++) {
        const x = ox + (next() + next() - 1) * 170;
        const z = oz + (next() + next() - 1) * 170;
        if (ground.distance(x, z) < 60 || places.some((p) => Math.hypot(p[0] - x, p[2] - z) < 16)) continue;
        places.push([x, GROUND + (Math.hypot(x - mx, z - mz) < FLAT ? 0 : height(x, z)), z, Math.floor(next() * 4) * 1.57]);
      }
      this.still.add(houses(shadow, environment, this.made, places, land.WALLS, land.ROOFS, land.WINDOWS));
    }
    if (land.BALLOONS.length) {
      const balloons = new Balloons(shadow, environment, this.made, land.BALLOONS);
      this.others.push(balloons.group);
      this.moving.push(balloons);
    }
  }

  update(seconds: number): void {
    for (const thing of this.moving) thing.update(seconds);
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}

/* a cactus with two arms or one, about a metre tall; `rib`: where round its stem a point is */
function cactus(kind: number): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const rib: number[] = [];
  const stem = (points: [number, number, number][], r: number) => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const g = new THREE.TubeGeometry(curve, 10, r, 10).toNonIndexed();
    const cap = new THREE.SphereGeometry(r, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(...points[points.length - 1]).toNonIndexed();
    for (const part of [g, cap]) {
      position.push(...part.getAttribute('position').array);
      normal.push(...part.getAttribute('normal').array);
      const uv = part.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) rib.push(part === g ? uv.getY(i) : uv.getX(i));
    }
  };
  stem([[0, -0.05, 0], [0, 0.45, 0], [0.004, 0.95, 0]], 0.055);
  stem([[0.02, 0.40, 0], [0.15, 0.40, 0.01], [0.19, 0.50, 0.01], [0.19, 0.72, 0.01]], 0.035);
  if (kind === 0) stem([[-0.02, 0.50, 0], [-0.13, 0.50, -0.02], [-0.17, 0.58, -0.02], [-0.17, 0.82, -0.02]], 0.032);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('rib', new THREE.Float32BufferAttribute(rib, 1));
  return g;
}

function bush(seed: number): THREE.BufferGeometry {
  const next = random(seed);
  const position: number[] = [];
  const normal: number[] = [];
  const rib: number[] = [];
  for (let i = 0; i < 24; i++) {
    const a = next() * Math.PI * 2;
    const lean = 0.25 + next() * 0.85;
    const l = 0.6 + next() * 0.4;
    const [x, y, z] = [Math.cos(a) * Math.sin(lean) * l, Math.cos(lean) * l * 0.8, Math.sin(a) * Math.sin(lean) * l];
    const [wx, wz] = [-Math.sin(a) * 0.055, Math.cos(a) * 0.055];
    position.push(-wx * 0.6, 0, -wz * 0.6, wx * 0.6, 0, wz * 0.6, x * 0.62 + wx, y * 0.74, z * 0.62 + wz, wx * 0.4, 0, wz * 0.4, x + wx * 0.2, y, z + wz * 0.2, x * 0.55 - wx, y * 0.66, z * 0.55 - wz);
    for (let k = 0; k < 6; k++) {
      normal.push(x * 0.6, 0.8, z * 0.6);
      rib.push([0, 0, 0.8, 0, 1, 0.7][k]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('rib', new THREE.Float32BufferAttribute(rib, 1));
  return g;
}
