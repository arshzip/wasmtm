/* An island: the track on its level middle, beaches and palms round it, rocks in the sea, sails, a lighthouse. What it is like is in land.ts. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { fbm, random } from '../../noise';
import { vec } from '../../place';
import { GROUND, type Ground } from './ground';
import { houses } from './houses';
import * as land from './land';
import { Balloons } from './props';
import { boulder, stack } from './rocks';
import { join, plant, spots } from './scatter';
import { Sea } from './sea';
import { FLAT, MIDDLE, Terrain } from './terrain';
import { broad, palm, treeMaterial } from './trees';

const smooth = THREE.MathUtils.smoothstep;
const [mx, mz] = MIDDLE;
const LEVEL = -6;

/** How high the land is above the track's ground. */
function height(x: number, z: number): number {
  const [dx, dz] = [x - mx, z - mz];
  const r = Math.hypot(dx, dz);
  if (r < FLAT) return 0;
  const a = Math.atan2(dz, dx);
  const s = land.SEED;
  /* the shore: bays and points */
  const shore = 930 + (fbm(Math.cos(a) * 2 + 5, Math.sin(a) * 2 + 5, 4, s) - 0.45) * 520;
  const beach = -smooth(r, shore - 90, shore + 130) * 13 - smooth(r, shore + 100, shore + 900) * 45;
  /* a green hill at one end */
  const hx = dx - Math.cos(land.HILL_AT) * 1330;
  const hz = dz - Math.sin(land.HILL_AT) * 1330;
  const hill = Math.max(0, 1 - (Math.hypot(hx, hz) / 560) ** 2) * land.HILL * (0.55 + 0.9 * fbm(x / 260, z / 260, 4, s + 3)) * smooth(r, FLAT, 1050);
  return Math.max(beach, hill > 2 ? hill - 8 : -80);
}

export class Scenery {
  readonly still = new THREE.Group();
  readonly others: THREE.Object3D[] = [];
  private readonly made: { dispose(): void }[] = [];
  private readonly moving: { update(seconds: number): void }[] = [];

  constructor(ground: Ground, shadow: StillShadow, environment: THREE.Texture, pictures: { noise: THREE.Texture; asphalt: THREE.Texture; ripples: THREE.Texture }, many: number, path?: Float32Array) {
    const s = land.SEED;
    const terrain = new Terrain(ground, shadow, pictures, height, '', /* glsl */ `
      vec4 broad = texture2D(v2Noise, xz / 430.0);
      vec4 mid = texture2D(v2Noise, xz / 61.0 + broad.rg * 0.1);
      vec4 near = texture2D(v2Noise, xz / 4.7);
      float detail = 1.0 - smoothstep(30.0, 170.0, far);
      float steep = 1.0 - v2Up.y;
      vec3 grass = mix(${vec(land.GRASS[0])}, ${vec(land.GRASS[1])}, smoothstep(0.28, 0.72, broad.g * 0.5 + mid.r * 0.5)) * mix(1.0, 0.74 + near.g * 0.5, detail);
      grass *= 1.0 + 0.05 * (step(0.5, fract((xz.x + xz.y) / 32.0)) - 0.5) * (1.0 - smoothstep(600.0, 900.0, out2));
      vec3 sand = ${vec(land.SAND)} * (0.88 + mid.g * 0.16 + (near.g - 0.5) * 0.14 * detail);
      sand *= 1.0 + 0.05 * sin(dot(xz, vec2(1.7, 0.9)) + mid.r * 20.0) * detail;
      float dry = smoothstep(${(GROUND - 1.4).toFixed(1)}, ${(GROUND - 0.1).toFixed(1)}, v2World.y + (mid.g - 0.5) * 1.1);
      /* sand also in patches on the grass */
      c = mix(sand, grass, dry * (1.0 - smoothstep(0.60, 0.74, mid.g * 0.6 + broad.b * 0.4) * 0.75));
      c = mix(c, sand * 0.58, 1.0 - smoothstep(${(GROUND + LEVEL - 0.4).toFixed(1)}, ${(GROUND + LEVEL + 1.3).toFixed(1)}, v2World.y));
      c = mix(c, ${vec(land.ROCK)} * (0.6 + mid.g * 0.8), smoothstep(0.30, 0.5, steep + (mid.r - 0.5) * 0.12));
      bend = ((near.rg - 0.5) * 0.5 + (mid.ba - 0.5) * 0.25) * detail;
    `);
    const sea = new Sea(shadow, environment, pictures, height, LEVEL, 1);
    this.others.push(terrain.mesh, sea.mesh);
    if (land.GRASS[0][1] > Math.max(land.GRASS[0][0], land.GRASS[0][2]) * 1.05) this.others.push(terrain.grass(many));
    this.made.push(terrain, sea);
    this.moving.push(sea);

    /* palms in groves and along the beach, other trees on the hill */
    const groves = (x: number, z: number) => fbm(x / 150 + 3, z / 150 + 3, 3, s + 40);
    const fronds = treeMaterial(shadow, 'palm', land.PALMS, [0.20, 0.135, 0.085]);
    const leaves = treeMaterial(shadow, 'broad', land.LEAVES, [0.12, 0.085, 0.06]);
    this.made.push(fronds, leaves);
    for (const k of [0, 1, 2])
      plant(
        this.still,
        this.made,
        spots(ground, height, s + 50 + k, 2300 * many, 60, 1300, 42, (x, z, h, next) => (h < -4.6 || h > 24 || groves(x, z) + (h < -0.5 ? 0.06 : 0) < 0.53 ? 0 : 9 + next() * 8)),
        palm(60 + k, true),
        fronds,
        { geometry: palm(64 + k, false), beyond: 260, ground, path },
      );
    for (const k of [0, 1])
      plant(this.still, this.made, spots(ground, height, s + 55 + k, 5200 * many, 820, 2100, 46, (x, z, h, next) => (h < 2 || groves(x * 1.4, z * 1.4) < 0.40 ? 0 : 8 + next() * 9)), broad(70 + k, true), leaves, { geometry: broad(72 + k, false), beyond: 140, ground, path });

    /* rocks out in the sea: steep, green on top */
    const next = random(s + 80);
    const cliff = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), shadow, 'cliff', {
      cheap: true,
      uniforms: { v2Noise: { value: pictures.noise } },
      vertexHead: 'varying float v2Tall;',
      vertex: 'v2Tall = position.y;',
      head: 'uniform sampler2D v2Noise;\nvarying float v2Tall;',
      surface: /* glsl */ `
        vec4 a = texture2D(v2Noise, vec2(v2World.x + v2World.z, v2World.y * 0.6) / 120.0);
        vec4 b = texture2D(v2Noise, vec2(v2World.x - v2World.z, v2World.y) / 23.0);
        float streak = texture2D(v2Noise, vec2(v2World.y / 500.0, (v2World.x - v2World.z) / 40.0)).a;
        vec3 c = ${vec(land.ROCK)} * (0.62 + a.g * 0.6 + b.g * 0.25) * (1.0 - 0.4 * smoothstep(0.5, 0.75, streak));
        c *= 1.0 - 0.18 * smoothstep(0.35, 0.5, abs(fract(v2World.y / 17.0 + a.r) - 0.5));
        float green = smoothstep(0.34, 0.62, v2Up.y + (b.g - 0.5) * 0.5 + v2Tall * 0.18);
        c = mix(c, mix(${vec(land.LEAVES[0][0])}, ${vec(land.LEAVES[0][1])}, b.r) * 1.15, green);
        /* wet and dark at the water */
        c *= 1.0 - 0.5 * (1.0 - smoothstep(${(GROUND + LEVEL + 1).toFixed(1)}, ${(GROUND + LEVEL + 7).toFixed(1)}, v2World.y));
        diffuseColor.rgb = c;
        v2Sky *= 0.65 + 0.35 * smoothstep(0.0, 0.7, v2Tall);
      `,
    });
    this.made.push(cliff);
    const rocks: [number, number, number, number, number][][] = [[], [], []];
    for (let i = 0; i < 60; i++) {
      const a = next() * Math.PI * 2;
      const r = i < 14 ? 1500 + next() * 900 : 2400 + next() ** 1.4 * 4800;
      if (Math.abs(Math.atan2(Math.sin(a - land.HILL_AT), Math.cos(a - land.HILL_AT))) < 0.35 && r < 2600) continue;
      rocks[i % 3].push([mx + Math.cos(a) * r, mz + Math.sin(a) * r, (45 + next() * 110) * (1 + r / 6000), (70 + next() * land.ROCKS) * (1 + r / 7000), next() * 6.28]);
    }
    const matrix = new THREE.Matrix4();
    const turned = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    rocks.forEach((list, k) => {
      const g = stack(400 + s + k * 7, 0.35, [0.9, 0.6, 1][k]);
      const mesh = new THREE.InstancedMesh(g, cliff, list.length);
      list.forEach(([x, z, wide, tall, turn], i) => mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, GROUND + LEVEL - 6, z), turned.setFromAxisAngle(up, turn), new THREE.Vector3(wide, tall, wide * (0.7 + (i % 3) * 0.15)))));
      mesh.computeBoundingSphere();
      this.others.push(mesh);
      this.made.push(g, mesh);
    });
    const loose = spots(ground, height, s + 90, 2600, 800, 1500, 60, (_x, _z, h, n) => (h > -0.8 || h < -9 || n() < 0.86 ? 0 : 0.8 + n() ** 3 * 5));
    plant(this.still, this.made, loose, boulder(5, 3), cliff);

    /* boats under sail */
    const boat = join([
      [new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1.5, 1.4, 5.2), 0xf4f1ea, [0, 0.9, 0]],
      [new THREE.BoxGeometry(2.6, 0.12, 9), 0xb98a55, [0, 0.95, 0]],
      [new THREE.CylinderGeometry(0.07, 0.1, 13, 6), 0xd8d8d8, [0, 7.4, 0.6]],
      [sail([[0, 1.9, 0.4], [0, 13.6, 0.5], [0.9, 2.0, -4.6]]), 0xffffff],
      [sail([[0, 1.6, 4.9], [0, 12.4, 0.7], [0.8, 1.7, 0.9]]), land.SAIL],
    ]);
    const paint = inTheLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide, envMap: environment }), shadow, 'boat', { surface: 'v2Glow += diffuseColor.rgb * 0.05;' });
    this.made.push(boat, paint);
    const fleet = new THREE.InstancedMesh(boat, paint, 14);
    fleet.frustumCulled = false;
    const start = Array.from({ length: 14 }, () => [next() * Math.PI * 2, 1500 + next() * 900, 0.8 + next() * 0.7]);
    this.others.push(fleet);
    this.made.push(fleet);
    this.moving.push({
      update(seconds) {
        start.forEach(([a0, r, size], i) => {
          const a = a0 + (seconds * 3.2 * (i % 2 ? 1 : -1)) / r;
          const roll = Math.sin(seconds * 0.8 + i) * 0.05;
          matrix.compose(
            new THREE.Vector3(mx + Math.cos(a) * r, GROUND + LEVEL - 0.2 + Math.sin(seconds * 0.9 + i * 2) * 0.2, mz + Math.sin(a) * r),
            turned.setFromEuler(new THREE.Euler(0, -a + (i % 2 ? 0 : Math.PI), roll + 0.1, 'YXZ')),
            new THREE.Vector3(size, size, size),
          );
          fleet.setMatrixAt(i, matrix);
        });
        fleet.instanceMatrix.needsUpdate = true;
      },
    });

    /* a lighthouse on the point, and a few houses by it */
    const la = land.LIGHT_AT;
    let lr = 860;
    while (lr < 1200 && height(mx + Math.cos(la) * (lr + 20), mz + Math.sin(la) * (lr + 20)) > -3) lr += 10;
    const [lx, lz] = [mx + Math.cos(la) * lr, mz + Math.sin(la) * lr];
    const ly = GROUND + height(lx, lz);
    const tower = join([
      [new THREE.CylinderGeometry(7, 8.5, 6, 20), 0x8d8478, [0, 0, 0]],
      ...[0, 1, 2, 3, 4].map((i) => [new THREE.CylinderGeometry(3.3 - i * 0.26, 3.56 - i * 0.26, 6, 20), i % 2 ? land.SAIL : 0xf6f2ea, [0, 6 + i * 6, 0]] as [THREE.BufferGeometry, number, [number, number, number]]),
      [new THREE.CylinderGeometry(3.1, 3.1, 0.5, 20), 0x2c2c30, [0, 33.2, 0]],
      [new THREE.CylinderGeometry(1.5, 1.5, 3, 12), 0xfff0c0, [0, 35, 0]],
      [new THREE.ConeGeometry(2.3, 2.2, 16), 0x2c2c30, [0, 37.5, 0]],
    ]);
    const house = new THREE.Mesh(tower, paint);
    house.position.set(lx, ly, lz);
    this.made.push(tower);
    this.still.add(house);
    const places: [number, number, number, number][] = [];
    for (let i = 0; i < 300 && places.length < 16; i++) {
      const a = la + (next() - 0.5) * 0.7;
      const r = 780 + next() * 160;
      const [x, z] = [mx + Math.cos(a) * r, mz + Math.sin(a) * r];
      const h = r < FLAT ? 0 : height(x, z);
      if (h < -2 || ground.distance(x, z) < 60 || Math.hypot(x - lx, z - lz) < 25 || places.some((p) => Math.hypot(p[0] - x, p[2] - z) < 18)) continue;
      places.push([x, GROUND + h, z, a]);
    }
    this.still.add(houses(shadow, environment, this.made, places, land.WALLS, land.ROOFS, land.WINDOWS));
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

function sail(corners: [number, number, number][]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
  g.computeVertexNormals();
  return g;
}
