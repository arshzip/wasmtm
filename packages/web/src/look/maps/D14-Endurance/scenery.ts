/* A city at night: the track in its great park, towers all round with their windows lit, streets with lamps and moving lights. What it is like is in land.ts. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { random } from '../../noise';
import { vec } from '../../place';
import { GROUND, type Ground } from './ground';
import * as land from './land';
import { join, plant, spots } from './scatter';
import { MIDDLE, Terrain } from './terrain';
import { towers, type Lot } from './towers';
import { broad, treeMaterial } from './trees';

const [mx, mz] = MIDDLE;
/* the blocks between the streets (m), and the streets */
const BLOCK = 118;
const STREET = 24;
/* no towers nearer than this to the middle */
const PARK = 850;
const REACH = 4200;

const height = () => 0;

export class Scenery {
  readonly still = new THREE.Group();
  readonly others: THREE.Object3D[] = [];
  private readonly made: { dispose(): void }[] = [];
  private readonly moving: { update(seconds: number): void }[] = [];

  constructor(ground: Ground, shadow: StillShadow, environment: THREE.Texture, pictures: { noise: THREE.Texture; asphalt: THREE.Texture; ripples: THREE.Texture }, many: number, path?: Float32Array) {
    const s = land.SEED;
    const terrain = new Terrain(ground, shadow, pictures, height, '', /* glsl */ `
      vec4 broad = texture2D(v2Noise, xz / 430.0);
      vec4 mid = texture2D(v2Noise, xz / 47.0);
      vec4 near = texture2D(v2Noise, xz / 4.3);
      float detail = 1.0 - smoothstep(30.0, 160.0, far);
      /* the park: lawn, with paths */
      vec3 lawn = mix(${vec(land.LAWN[0])}, ${vec(land.LAWN[1])}, broad.g * 0.5 + mid.r * 0.5) * mix(1.0, 0.7 + near.g * 0.55, detail);
      lawn *= 1.0 + 0.10 * (step(0.5, fract((xz.x - xz.y) / 32.0)) - 0.5);
      float ring = abs(out2 - ${(PARK - 60).toFixed(1)});
      vec3 path = ${vec(land.PAVING)} * (0.8 + mid.g * 0.3);
      c = mix(lawn, path, 1.0 - smoothstep(7.0, 7.6, ring));
      v2Glow += ${vec(land.STREET_LIGHT)} * 0.35 * exp(-ring * ring / 260.0) * (0.35 + 0.65 * exp(-pow((fract(atan(xz.y - 512.0, xz.x - 512.0) * 22.0) - 0.5) * 5.0, 2.0))) * lawn * 6.0;
      /* the streets between the towers */
      vec2 cell = (xz + 4000.0) / ${(BLOCK + STREET).toFixed(1)};
      vec2 at = abs(fract(cell) - 0.5) * ${(BLOCK + STREET).toFixed(1)};
      float street = max(step(${(BLOCK / 2).toFixed(1)}, at.x), step(${(BLOCK / 2).toFixed(1)}, at.y));
      vec3 town = mix(${vec(land.PAVING)} * 0.55, vec3(0.018, 0.019, 0.024), street);
      float lamps = exp(-pow((max(at.x, at.y) - ${(BLOCK / 2 + 3).toFixed(1)}) / 7.0, 2.0)) * (0.4 + 0.6 * exp(-pow((fract(min(at.x, at.y) / 30.0) - 0.5) * 4.0, 2.0)));
      float in01 = smoothstep(${(PARK - 12).toFixed(1)}, ${(PARK - 8).toFixed(1)}, out2);
      c = mix(c, town, in01);
      v2Glow += ${vec(land.STREET_LIGHT)} * lamps * in01 * 0.11;
      bend = (near.rg - 0.5) * 0.4 * detail;
    `);
    this.others.push(terrain.mesh, terrain.grass(many));
    this.made.push(terrain);

    const next = random(s);
    /* towers, on lots between the streets (../../buildings.ts) */
    const lots: Lot[] = [];
    const step = BLOCK + STREET;
    for (let i = -Math.ceil(REACH / step); i <= REACH / step; i++)
      for (let k = -Math.ceil(REACH / step); k <= REACH / step; k++) {
        const cx = (Math.floor((mx + 4000) / step) + i + 0.5) * step - 4000;
        const cz = (Math.floor((mz + 4000) / step) + k + 0.5) * step - 4000;
        const r = Math.hypot(cx - mx, cz - mz);
        if (r < PARK + 95 || r > REACH) continue;
        const a = Math.atan2(cz - mz, cx - mx);
        /* two quarters of towers, lower in between */
        const high = land.DOWNTOWN.reduce((m, at) => Math.max(m, Math.exp(-((Math.atan2(Math.sin(a - at), Math.cos(a - at)) / 0.55) ** 2))), 0) * Math.exp(-(((r - 1500) / 900) ** 2));
        const parts = next() < 0.35 ? 1 : 2;
        for (let p = 0; p < parts * parts; p++) {
          if (next() < 0.12) continue;
          const size = BLOCK / parts - 10;
          const w = size * (0.62 + next() * 0.36);
          const d = size * (0.62 + next() * 0.36);
          const h = (22 + next() ** 2 * 60) * (parts === 1 ? 1.3 : 1) + high * (60 + next() ** 1.6 * land.TALL);
          lots.push({ x: cx + (parts === 1 ? 0 : ((p % 2) - 0.5) * (BLOCK / 2)), z: cz + (parts === 1 ? 0 : ((p >> 1) - 0.5) * (BLOCK / 2)), w, d, h, tone: next() });
        }
      }
    this.others.push(...towers(lots, GROUND, shadow, this.made, land.TOWER, land.NEON, land.LIT, s));
    const matrix = new THREE.Matrix4();

    /* signs high on the towers by the park: plain shapes of light */
    const near = lots.filter((l) => l.h > 55 && Math.hypot(l.x - mx, l.z - mz) < 1500).slice(0, 70);
    const plate = new THREE.PlaneGeometry(1, 1);
    const neon = inTheLight(new THREE.MeshStandardMaterial({ color: 0x060608, roughness: 0.4, side: THREE.DoubleSide }), shadow, 'neon', {
      cheap: true,
      vertexHead: 'varying vec2 v2Uv;\nvarying float v2Own;',
      vertex: 'v2Uv = uv; v2Own = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);',
      head: 'varying vec2 v2Uv;\nvarying float v2Own;\nuniform float v2Clock;',
      uniforms: { v2Clock: this.clock },
      surface: /* glsl */ `
        vec2 p = v2Uv - 0.5;
        float kind = floor(v2Own * 5.0);
        float shape = kind < 1.0 ? abs(length(p) - 0.32) - 0.05
          : kind < 2.0 ? max(abs(abs(p.x) - 0.2) - 0.06, abs(p.y) - 0.4)
          : kind < 3.0 ? abs(abs(p.x) + abs(p.y) - 0.34) - 0.05
          : kind < 4.0 ? max(abs(fract(p.y * 4.0 + abs(p.x) * 3.0) - 0.5) - 0.2, abs(p.x) - 0.4)
          : max(abs(fract(p.y * 5.0) - 0.5) - 0.25, abs(p.x) - 0.36 + 0.5 * v2Own * step(0.5, fract(p.y * 2.5)));
        float w = fwidth(shape) + 0.004;
        vec3 tone = fract(v2Own * 9.1) < 0.4 ? ${vec(land.NEON[0])} : fract(v2Own * 9.1) < 0.75 ? ${vec(land.NEON[1])} : ${vec(land.NEON[2])};
        float beat = 0.82 + 0.18 * sin(v2Clock * (1.0 + v2Own * 3.0) + v2Own * 40.0);
        v2Glow += tone * ((1.0 - smoothstep(-w, w, shape)) * 3.0 + exp(-max(shape, 0.0) * 16.0) * 0.35) * beat;
      `,
    });
    const signs = new THREE.InstancedMesh(plate, neon, near.length);
    const turned = new THREE.Quaternion();
    near.forEach((l, i) => {
      const alongX = Math.abs(l.x - mx) > Math.abs(l.z - mz);
      const size = Math.min(l.w, l.d) * 0.6;
      const at = new THREE.Vector3(l.x, GROUND + l.h - size * 0.75, l.z);
      if (alongX) at.x -= Math.sign(l.x - mx) * (l.w / 2 + 0.5);
      else at.z -= Math.sign(l.z - mz) * (l.d / 2 + 0.5);
      signs.setMatrixAt(i, matrix.compose(at, turned.setFromEuler(new THREE.Euler(0, alongX ? (-Math.sign(l.x - mx) * Math.PI) / 2 : l.z > mz ? Math.PI : 0, 0)), new THREE.Vector3(size, size * 1.15, 1)));
    });
    signs.frustumCulled = false;
    this.others.push(signs);
    this.made.push(plate, neon, signs);

    /* lamps along the park's path */
    const post = join([
      [new THREE.CylinderGeometry(0.07, 0.1, 5, 6), 0x24262c, [0, 2.5, 0]],
      [new THREE.SphereGeometry(0.34, 10, 8), 0xffffff, [0, 5.2, 0]],
    ]);
    const iron = inTheLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }), shadow, 'post', { cheap: true, surface: `v2Glow += ${vec(land.STREET_LIGHT)} * step(0.7, diffuseColor.r) * 5.0;` });
    this.made.push(post, iron);
    const lamps = 138;
    const row = new THREE.InstancedMesh(post, iron, lamps);
    for (let i = 0; i < lamps; i++) {
      const a = ((i + 0.5) / lamps) * Math.PI * 2;
      row.setMatrixAt(i, matrix.makeTranslation(mx + Math.cos(a) * (PARK - 50), GROUND, mz + Math.sin(a) * (PARK - 50)));
    }
    row.frustumCulled = false;
    this.others.push(row);
    this.made.push(row);

    /* cars: lights on two ring roads */
    const light = new THREE.BoxGeometry(2, 0.5, 4.2);
    const tail = inTheLight(new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.4 }), shadow, 'traffic', {
      cheap: true,
      vertexHead: 'varying vec3 v2At;',
      vertex: 'v2At = position;',
      head: 'varying vec3 v2At;',
      surface: 'v2Glow += v2At.z > 2.05 ? vec3(4.0, 3.6, 2.8) : v2At.z < -2.05 ? vec3(4.0, 0.12, 0.05) : vec3(0.0);',
    });
    const cars = 190;
    const traffic = new THREE.InstancedMesh(light, tail, cars);
    traffic.frustumCulled = false;
    const own = Array.from({ length: cars }, () => [next() * Math.PI * 2, 13 + next() * 8]);
    this.others.push(traffic);
    this.made.push(light, tail, traffic);
    this.moving.push({
      update: (seconds) => {
        own.forEach(([a0, v], i) => {
          const way = i % 2 ? 1 : -1;
          const r = PARK + 10 + (i % 4) * 4.5;
          const a = a0 + (way * v * seconds) / r;
          traffic.setMatrixAt(i, matrix.makeRotationY(-a + (way > 0 ? 0 : Math.PI)).setPosition(mx + Math.cos(a) * r, GROUND + 0.7, mz + Math.sin(a) * r));
        });
        traffic.instanceMatrix.needsUpdate = true;
      },
    });

    /* trees in the park */
    const leaves = treeMaterial(shadow, 'broad', land.LEAVES);
    this.made.push(leaves);
    for (const k of [0, 1])
      plant(this.still, this.made, spots(ground, height, s + 50 + k, 1700 * many, 80, PARK - 70, 46, (_x, _z, _h, n) => 7 + n() * 7), broad(70 + k, true), leaves, { geometry: broad(72 + k, false), beyond: 110, ground, path });
  }

  private readonly clock = { value: 0 };

  update(seconds: number): void {
    this.clock.value = seconds % 3600;
    for (const thing of this.moving) thing.update(seconds);
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
