/* A valley between mountains: meadows or snow, woods, a lake, a village, and a few things in the air. What it is like is in land.ts. */
import * as THREE from 'three';
import type { StillShadow } from '../../light';
import { fbm, random, ridges } from '../../noise';
import { vec } from '../../place';
import { GROUND, type Ground } from './ground';
import { houses } from './houses';
import * as land from './land';
import { Balloons, Windmills } from './props';
import { plant, spots } from './scatter';
import { Sea } from './sea';
import { FLAT, MIDDLE, Terrain } from './terrain';
import { broad, spruce, treeMaterial } from './trees';

const smooth = THREE.MathUtils.smoothstep;
const [mx, mz] = MIDDLE;
/* the lake lies this way */
const LAKE = new THREE.Vector2(Math.cos(land.LAKE_AT), Math.sin(land.LAKE_AT));
const LEVEL = -5;

/** How high the land is above the track's ground. */
function height(x: number, z: number): number {
  const dx = x - mx;
  const dz = z - mz;
  const r = Math.hypot(dx, dz);
  if (r < FLAT) return 0;
  const s = land.SEED;
  /* lower where the sun goes down and behind the lake, so there is sky to see */
  const open = Math.max(0, (dx * land.OPEN[0] + dz * land.OPEN[1]) / r);
  const toLake = Math.max(0, (dx * LAKE.x + dz * LAKE.y) / r);
  const hills = smooth(r, FLAT, 1900) * (fbm(x / 620, z / 620, 4, s) - 0.28) * land.HILLS;
  const high = smooth(r, 1500, 5200) * (0.30 + 0.70 * ridges(x / 2600 + 5, z / 2600 + 5, 6, s + 9)) * land.MOUNTAINS * (1 - 0.72 * open * open) * (1 - 0.45 * toLake ** 4);
  /* the lake: an uneven hollow */
  const lx = dx * LAKE.x + dz * LAKE.y - 1750;
  const lz = -dx * LAKE.y + dz * LAKE.x;
  const bay = Math.hypot(lx / 860, lz / 1250) + (fbm(x / 420, z / 420, 3, s + 21) - 0.5) * 0.7;
  const lake = land.LAKE ? 1 - smooth(bay, 0.72, 1.08) : 0;
  return (Math.max(0, hills) + high) * (1 - lake) - lake * 22 + 0.4 * smooth(r, FLAT, 1000);
}

export class Scenery {
  readonly still = new THREE.Group();
  readonly others: THREE.Object3D[] = [];
  private readonly made: { dispose(): void }[] = [];
  private readonly moving: { update(seconds: number): void }[] = [];

  constructor(ground: Ground, shadow: StillShadow, environment: THREE.Texture, pictures: { noise: THREE.Texture; asphalt: THREE.Texture; ripples: THREE.Texture }, many: number, path?: Float32Array) {
    const s = land.SEED;
    const terrain = new Terrain(ground, shadow, pictures, height, '', /* glsl */ `
      vec4 broad = texture2D(v2Noise, xz / 530.0);
      vec4 mid = texture2D(v2Noise, xz / 73.0 + broad.rg * 0.1);
      vec4 near = texture2D(v2Noise, xz / 5.1);
      float steep = 1.0 - v2Up.y;
      float detail = 1.0 - smoothstep(30.0, 170.0, far);
      c = mix(${vec(land.GRASS[0])}, ${vec(land.GRASS[1])}, smoothstep(0.28, 0.72, broad.g * 0.5 + mid.r * 0.5));
      c = mix(c, ${vec(land.GRASS[2])}, smoothstep(0.55, 0.78, mid.g * 0.6 + broad.b * 0.4) * 0.7);
      c *= mix(1.0, 0.72 + near.g * 0.40 + texture2D(v2Noise, xz / 1.3).b * 0.22, detail);
      /* mown in stripes by the track */
      c *= 1.0 + ${land.MOWN.toFixed(3)} * (step(0.5, fract((xz.x + xz.y) / 32.0)) - 0.5) * (1.0 - smoothstep(600.0, 900.0, out2));
      ${
        land.FIELDS > 0
          ? `/* fields, each its own colour */
      vec2 field = (xz + (broad.rg - 0.5) * 60.0) * mat2(0.94, 0.34, -0.34, 0.94) / vec2(170.0, 120.0);
      float own = v2Hash(floor(field));
      vec2 rim = abs(fract(field) - 0.5);
      vec3 crop = own < 0.3 ? ${vec(land.CROPS[0])} : own < 0.55 ? ${vec(land.CROPS[1])} : own < 0.75 ? ${vec(land.CROPS[2])} : c;
      crop *= 0.86 + 0.22 * sin(field.x * 170.0 * (own > 0.4 ? 1.1 : 0.8)) * (1.0 - smoothstep(200.0, 900.0, far)) + mid.g * 0.12;
      crop = mix(crop, ${vec(land.GRASS[0])} * 0.6, step(0.475, max(rim.x, rim.y)));
      c = mix(c, crop, smoothstep(760.0, 860.0, out2) * (1.0 - smoothstep(2500.0, 3600.0, out2)) * (1.0 - smoothstep(0.10, 0.2, steep)) * ${land.FIELDS.toFixed(2)});`
          : ''
      }
      /* woods too far to stand as trees */
      float wood = smoothstep(0.46, 0.56, texture2D(v2Noise, xz / 1500.0 + 0.31).g) * smoothstep(1900.0, 2700.0, far) * smoothstep(1400.0, 2000.0, out2);
      c = mix(c, ${vec(land.WOOD)} * (0.7 + mid.g * 0.6), wood * (1.0 - smoothstep(${land.SNOW_FROM.toFixed(1)} * 0.5, ${land.SNOW_FROM.toFixed(1)} * 0.8, v2World.y)));
      /* sand at the water */
      c = mix(c, ${vec(land.SHORE)}, 1.0 - smoothstep(${(GROUND + LEVEL + 1).toFixed(1)}, ${(GROUND + LEVEL + 4).toFixed(1)}, v2World.y));
      vec3 rock = ${vec(land.ROCK)} * (0.62 + texture2D(v2Noise, vec2(xz.x + xz.y, v2World.y * 2.0) / 330.0).g * 0.75 + mid.g * 0.15);
      c = mix(c, rock, smoothstep(0.20, 0.42, steep + (mid.r - 0.5) * 0.14) * smoothstep(850.0, 1200.0, out2));
      float snow = smoothstep(0.0, 130.0, v2World.y - ${land.SNOW_FROM.toFixed(1)} + (broad.r - 0.5) * 320.0) * (1.0 - smoothstep(0.42, 0.66, steep));
      c = mix(c, vec3(0.80, 0.84, 0.92), snow * 0.95);
      bend = ((near.rg - 0.5) * 0.5 + (mid.ba - 0.5) * 0.25) * detail;
    `);
    this.others.push(terrain.mesh);
    if (land.GRASS[0][1] > Math.max(land.GRASS[0][0], land.GRASS[0][2]) * 1.05) this.others.push(terrain.grass(many));
    this.made.push(terrain);
    if (land.LAKE) {
      const sea = new Sea(shadow, environment, pictures, height, LEVEL, 0.15);
      this.others.push(sea.mesh);
      this.made.push(sea);
      this.moving.push(sea);
    }

    /* woods in patches */
    const wood = (x: number, z: number) => fbm(x / 330 + 3, z / 330 + 3, 3, s + 40);
    const at = (seed: number, count: number, share: (w: number) => boolean, size: [number, number]) =>
      /* most of them near enough to be seen as trees */
      [[60, 1250, 0.62], [1250, 2600, 0.38]].flatMap(([from, to, part], k) => spots(ground, height, seed + k * 500, count * part * many, from, to, 46, (x, z, h, next) => {
        const r = Math.hypot(x - mx, z - mz);
        if (h < LEVEL + 3 && r > FLAT) return 0;
        if (!share(wood(x, z) + (next() - 0.5) * 0.06 + smooth(r, 650, 1300) * 0.05)) return 0;
        return size[0] + next() * (size[1] - size[0]);
      }));
    const needles = treeMaterial(shadow, 'spruce', land.NEEDLES, [0.075, 0.05, 0.035], land.TREE_SNOW);
    const leaves = treeMaterial(shadow, 'broad', land.LEAVES, [0.09, 0.065, 0.05], land.TREE_SNOW);
    this.made.push(needles, leaves);
    for (const k of [0, 1])
      if (land.SPRUCES > 0) plant(this.still, this.made, at(s + 50 + k, 19000 * land.SPRUCES, (w) => w > 0.51, [11, 24]), spruce(60 + k, true), needles, { geometry: spruce(62 + k, false), beyond: 190, ground, path });
    for (const k of [0, 1])
      if (land.BROADS > 0) plant(this.still, this.made, at(s + 55 + k, 9000 * land.BROADS, (w) => w > 0.43 && w < 0.55, [9, 17]), broad(70 + k, true), leaves, { geometry: broad(72 + k, false), beyond: 170, ground, path });

    /* a village, opposite the lake */
    const next = random(s + 70);
    const places: [number, number, number, number][] = [];
    const [vx, vz] = [mx + Math.cos(land.VILLAGE_AT) * 900, mz + Math.sin(land.VILLAGE_AT) * 900];
    for (let i = 0; i < 400 && places.length < 34; i++) {
      const x = vx + (next() + next() - 1) * 230;
      const z = vz + (next() + next() - 1) * 230;
      const h = Math.hypot(x - mx, z - mz) < FLAT ? 0 : height(x, z);
      if (h < LEVEL + 3 || ground.distance(x, z) < 60 || places.some((p) => Math.hypot(p[0] - x, p[2] - z) < 19)) continue;
      places.push([x, GROUND + h, z, Math.floor(next() * 4) * (Math.PI / 2) + 0.3]);
    }
    this.still.add(houses(shadow, environment, this.made, places, land.WALLS, land.ROOFS, land.WINDOWS));
    if (land.BALLOONS.length) {
      const balloons = new Balloons(shadow, environment, this.made, land.BALLOONS, land.BALLOON_GLOW);
      this.others.push(balloons.group);
      this.moving.push(balloons);
    }
    if (land.MILLS) {
      const mills = new Windmills(
        shadow,
        this.made,
        Array.from({ length: 5 }, (_, i) => {
          const a = land.VILLAGE_AT + 1.1 + i * 0.16;
          const r = 930 + (i % 2) * 110;
          const [x, z] = [mx + Math.cos(a) * r, mz + Math.sin(a) * r];
          return [x, GROUND + height(x, z) - 0.5, z, -a - Math.PI / 2];
        }),
        land.WALLS[0],
        land.ROOFS[0],
      );
      this.still.add(mills.still);
      this.others.push(mills.moving);
      this.moving.push(mills);
    }
  }

  update(seconds: number): void {
    for (const thing of this.moving) thing.update(seconds);
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
