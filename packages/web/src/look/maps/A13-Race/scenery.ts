/* Another world: grey dust with craters, sharp hills, a base with domes and a rocket, and a planet in the black sky (place.ts). What it is like is in land.ts. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { fbm, random, ridges } from '../../noise';
import { vec } from '../../place';
import { GROUND, type Ground } from './ground';
import * as land from './land';
import { boulder } from './rocks';
import { join, plant, spots } from './scatter';
import { FLAT, MIDDLE, Terrain } from './terrain';

const smooth = THREE.MathUtils.smoothstep;
const [mx, mz] = MIDDLE;

const CRATERS = (() => {
  const next = random(land.SEED + 3);
  const out: [number, number, number][] = [];
  for (let i = 0; i < 150; i++) {
    const a = next() * Math.PI * 2;
    const r = 900 + next() ** 1.3 * 6000;
    const size = 40 + next() ** 3 * 520;
    if (r - size * 1.5 < FLAT) continue;
    out.push([mx + Math.cos(a) * r, mz + Math.sin(a) * r, size]);
  }
  return out;
})();

/** How high the land is above the track's ground. */
function height(x: number, z: number): number {
  const r = Math.hypot(x - mx, z - mz);
  if (r < FLAT) return 0;
  const s = land.SEED;
  let h = smooth(r, FLAT, 2000) * (fbm(x / 520, z / 520, 4, s) - 0.35) * 60 + smooth(r, 2600, 6500) * ridges(x / 2400, z / 2400, 5, s + 1) * land.MOUNTAINS;
  for (const [cx, cz, size] of CRATERS) {
    const d = Math.hypot(x - cx, z - cz) / size;
    if (d < 1.7) h += size * (d < 1 ? (d * d - 1) * 0.22 + 0.07 * smooth(d, 0.7, 1) : 0.07 * (1 - smooth(d, 1, 1.7)));
  }
  return h;
}

export class Scenery {
  readonly still = new THREE.Group();
  readonly others: THREE.Object3D[] = [];
  private readonly made: { dispose(): void }[] = [];
  private move: (seconds: number) => void = () => undefined;

  constructor(ground: Ground, shadow: StillShadow, environment: THREE.Texture, pictures: { noise: THREE.Texture; asphalt: THREE.Texture; ripples: THREE.Texture }, _many: number) {
    const s = land.SEED;
    const terrain = new Terrain(
      ground,
      shadow,
      pictures,
      height,
      /* glsl */ `
      /* small craters, as a lean of the ground: one in each square */
      vec3 v2Pit(vec2 p, float size) {
        vec2 q = p / size, id = floor(q);
        float own = v2Hash(id);
        vec2 at = fract(q) - 0.5 - (vec2(v2Hash(id + 3.1), v2Hash(id + 7.7)) - 0.5) * 0.4;
        float r = 0.10 + own * 0.20, d = length(at) / r;
        float in01 = step(own, 0.62);
        float slope = d < 1.0 ? d : -exp(-(d - 1.0) * 4.0) * 0.6;
        return vec3(at / max(length(at), 1e-3) * slope * step(d, 2.2), d < 1.0 ? -0.18 * (1.0 - d) : 0.10 * exp(-(d - 1.0) * 5.0)) * in01;
      }`,
      /* glsl */ `
      vec4 broad = texture2D(v2Noise, xz / 730.0);
      vec4 mid = texture2D(v2Noise, xz / 61.0);
      vec4 near = texture2D(v2Noise, xz / 5.3);
      vec4 stones = texture2D(v2Stones, xz / 2.7);
      float detail = 1.0 - smoothstep(25.0, 140.0, far);
      c = mix(${vec(land.DUST[0])}, ${vec(land.DUST[1])}, smoothstep(0.3, 0.7, broad.g * 0.6 + mid.r * 0.4));
      c *= 0.84 + near.g * 0.22 + (stones.b - 0.5) * 0.25 * detail;
      vec3 pit = v2Pit(xz, 47.0) * (1.0 - smoothstep(300.0, 1100.0, far)) + v2Pit(xz + 13.0, 13.0) * 0.8 * (1.0 - smoothstep(90.0, 320.0, far)) + v2Pit(xz * 1.01 + 71.0, 210.0) * (1.0 - smoothstep(1500.0, 5000.0, far)) * smoothstep(700.0, 900.0, out2);
      c *= 1.0 + pit.z * 1.6;
      /* tracks of wheels, long ago */
      float trail = abs(texture2D(v2Noise, xz / 900.0 + 0.4).r - 0.5) * 900.0;
      c *= 1.0 - 0.22 * smoothstep(0.45, 0.2, abs(trail - 1.6)) * detail;
      bend = -pit.xy * 0.55 + ((near.rg - 0.5) * 0.45 + (stones.rg - 0.5) * 0.45) * detail;
    `,
    );
    this.others.push(terrain.mesh);
    this.made.push(terrain);
    const rock = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), shadow, 'rock', {
      cheap: true,
      uniforms: { v2Noise: { value: pictures.noise } },
      head: 'uniform sampler2D v2Noise;',
      surface: `vec4 a = texture2D(v2Noise, (v2World.xz + v2World.y) / 5.0); diffuseColor.rgb = mix(${vec(land.DUST[0])}, ${vec(land.DUST[1])}, a.r) * (0.7 + a.g * 0.5);`,
    });
    this.made.push(rock);
    [0, 1].forEach((k) => plant(this.still, this.made, spots(ground, height, s + 70 + k, 2800, 80, 1500, 40, (x, z, _h, n) => (fbm(x / 140, z / 140, 3, s + 30) < 0.47 ? 0 : 0.3 + n() ** 4 * 6)), boulder(70 + k * 3), rock));

    /* the base */
    const [bx, bz] = [mx + Math.cos(land.BASE_AT) * 960, mz + Math.sin(land.BASE_AT) * 960];
    const paint = inTheLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.15, envMap: environment }), shadow, 'base', {
      surface: /* glsl */ `
        /* round windows along the walls */
        float lit = step(0.97, diffuseColor.r) * step(diffuseColor.b, 0.6);
        v2Glow += ${vec(land.BASE_LIGHT)} * lit * 2.4;
        diffuseColor.rgb *= 1.0 - 0.14 * smoothstep(0.46, 0.5, abs(fract(v2World.y / 3.0) - 0.5));
      `,
    });
    const LIT = 0xffd080;
    const pieces: [THREE.BufferGeometry, number, [number, number, number]?][] = [];
    const next = random(s + 20);
    const domes: [number, number, number][] = [[0, 0, 34], [72, 20, 22], [-64, 34, 24], [18, -70, 20], [-40, -58, 16], [96, -50, 15]];
    for (const [x, z, r] of domes) {
      pieces.push([new THREE.SphereGeometry(r, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2), 0xe9ecef, [x, 3, z]], [new THREE.CylinderGeometry(r + 1.5, r + 2.5, 5, 36), 0x8f979f, [x, 1.5, z]]);
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        pieces.push([new THREE.SphereGeometry(r * 0.055, 8, 6), LIT, [x + Math.cos(a) * r * 0.955, 3 + r * 0.30, z + Math.sin(a) * r * 0.955]]);
      }
      if (x || z) {
        const l = Math.hypot(x, z);
        pieces.push([new THREE.CylinderGeometry(3.2, 3.2, l, 16).rotateZ(Math.PI / 2).rotateY(-Math.atan2(z, x)), 0xc4cad0, [x / 2, 3.4, z / 2]]);
      }
    }
    /* a rocket on its legs */
    const [rx, rz] = [150, 60];
    const body: THREE.Vector2[] = [];
    for (let i = 0; i <= 20; i++) body.push(new THREE.Vector2(Math.max(0.01, 6.5 * Math.sin(Math.PI * (0.16 + (i / 20) * 0.84)) ** 0.75), i * 3.1));
    pieces.push([new THREE.LatheGeometry(body, 32), 0xf2f3f5, [rx, 9, rz]], [new THREE.CylinderGeometry(6.55, 6.6, 4, 32, 1, true), land.STRIPE, [rx, 38, rz]], [new THREE.SphereGeometry(1.7, 14, 10), LIT, [rx - 5.7, 52, rz]]);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      pieces.push([new THREE.BoxGeometry(11, 24, 1).translate(8, 0, 0).rotateZ(-0.35).rotateY(-a), land.STRIPE, [rx, 11, rz]]);
    }
    /* masts with dishes, and panels that take the sun */
    for (let i = 0; i < 5; i++) {
      const [x, z] = [-130 + i * 30, 110 + (i % 2) * 12];
      pieces.push([new THREE.CylinderGeometry(0.3, 0.4, 14, 6), 0x9aa2aa, [x, 7, z]], [new THREE.BoxGeometry(20, 0.5, 10).rotateX(0.7), 0x14245a, [x, 14, z]]);
    }
    pieces.push([new THREE.CylinderGeometry(0.6, 1, 34, 8), 0x9aa2aa, [-110, 17, -30]], [new THREE.SphereGeometry(13, 24, 8, 0, Math.PI * 2, 0, 1.0).rotateX(2.3), 0xdfe3e6, [-110, 40, -22]]);
    const base = join(pieces);
    const mesh = new THREE.Mesh(base, paint);
    mesh.position.set(bx, GROUND + height(bx, bz) - 1, bz);
    mesh.rotation.y = -land.BASE_AT + Math.PI / 2;
    this.still.add(mesh);
    this.made.push(paint, base);

    /* rovers on their rounds */
    const rover = join([
      [new THREE.BoxGeometry(3.2, 1, 5), 0xe6e8ea, [0, 1.6, 0]],
      [new THREE.SphereGeometry(1.5, 16, 10), 0x22304a, [0, 2.4, 1]],
      [new THREE.BoxGeometry(0.3, 0.3, 0.3), LIT, [0.9, 1.7, 2.6]],
      [new THREE.BoxGeometry(0.3, 0.3, 0.3), LIT, [-0.9, 1.7, 2.6]],
      ...[-1, 1].flatMap((x) => [-1.7, 0, 1.7].map((z) => [new THREE.CylinderGeometry(0.8, 0.8, 0.5, 14).rotateZ(Math.PI / 2), 0x2a2c30, [x * 1.9, 0.8, z]] as [THREE.BufferGeometry, number, [number, number, number]])),
    ]);
    const rovers = new THREE.InstancedMesh(rover, paint, 9);
    rovers.frustumCulled = false;
    this.others.push(rovers);
    this.made.push(rover, rovers);
    const matrix = new THREE.Matrix4();
    const turns = Array.from({ length: 9 }, () => [next() * 6.28, 800 + next() * 60]);
    this.move = (seconds) => {
      turns.forEach(([a0, r], i) => {
        const way = i % 2 ? 1 : -1;
        const a = a0 + (way * seconds * 5) / r;
        const [x, z] = [mx + Math.cos(a) * r, mz + Math.sin(a) * r];
        rovers.setMatrixAt(i, matrix.makeRotationY(-a + (way > 0 ? 0 : Math.PI)).setPosition(x, GROUND + height(x, z), z));
      });
      rovers.instanceMatrix.needsUpdate = true;
    };
  }

  update(seconds: number): void {
    this.move(seconds);
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
