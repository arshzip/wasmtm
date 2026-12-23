/*
 * The map from above, as pictures: where the land must leave room (pools and
 * dirt lie lower than it), where a car can drive off onto it, and how far it
 * is to the nearest piece, so that nothing grows through the track.
 */
import * as THREE from 'three';
import type { Part } from '../../roles';

/** The height of the land round the track. */
export const GROUND = 9;
/* the blocks' square (m) */
const SIZE = 1024;
/* how coarse the distances are (m) */
const CELL = 8;
const WIDE = 2048 / CELL;
const START = -512;

export class Ground {
  /* 255 where the land is not drawn */
  readonly hole: THREE.DataTexture;
  private readonly away = new Float32Array(WIDE * WIDE).fill(1e6);
  /* the middle of all there is, and what it takes up */
  readonly box = new THREE.Box3();

  constructor(parts: Part[]) {
    const covered = new Uint8Array(SIZE * SIZE);
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let any = false;
    for (const { role, geometry, matrix } of parts) {
      const p = geometry.getAttribute('position');
      const index = geometry.index;
      const n = index ? index.count : p.count;
      const grass = role === 'grass1';
      for (let i = 0; i < n; i += 3) {
        for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(p, index ? index.getX(i + k) : i + k).applyMatrix4(matrix);
        if (grass) {
          any = true;
          this.fill(covered, v);
          continue;
        }
        for (const a of v) this.box.expandByPoint(a);
        const steps = Math.min(40, Math.ceil(Math.max(Math.hypot(v[0].x - v[1].x, v[0].z - v[1].z), Math.hypot(v[0].x - v[2].x, v[0].z - v[2].z), Math.hypot(v[1].x - v[2].x, v[1].z - v[2].z)) / CELL));
        for (let s = 0; s <= steps; s++)
          for (let t = 0; t <= steps - s; t++) {
            const [a, b] = steps ? [s / steps, t / steps] : [1, 0];
            const x = Math.floor((v[0].x * a + v[1].x * b + v[2].x * (1 - a - b) - START) / CELL);
            const z = Math.floor((v[0].z * a + v[1].z * b + v[2].z * (1 - a - b) - START) / CELL);
            if (x >= 0 && z >= 0 && x < WIDE && z < WIDE) this.away[z * WIDE + x] = 0;
          }
      }
    }
    /* no grass of its own: all of it is there */
    const data = new Uint8Array(SIZE * SIZE);
    if (any) for (let i = 0; i < data.length; i++) data[i] = covered[i] ? 0 : 255;
    this.hole = new THREE.DataTexture(data, SIZE, SIZE, THREE.RedFormat);
    this.hole.minFilter = this.hole.magFilter = THREE.LinearFilter;
    this.hole.needsUpdate = true;
    if (any) for (let z = 0; z < SIZE; z += CELL) for (let x = 0; x < SIZE; x += CELL) if (data[z * SIZE + x]) this.away[((z - START) / CELL) * WIDE + (x - START) / CELL] = 0;
    /* distances: twice over, from both corners */
    const d = this.away;
    const D = CELL * Math.SQRT2;
    for (let z = 0; z < WIDE; z++)
      for (let x = 0; x < WIDE; x++) {
        const i = z * WIDE + x;
        if (x) d[i] = Math.min(d[i], d[i - 1] + CELL);
        if (z) d[i] = Math.min(d[i], d[i - WIDE] + CELL);
        if (x && z) d[i] = Math.min(d[i], d[i - WIDE - 1] + D);
        if (z && x < WIDE - 1) d[i] = Math.min(d[i], d[i - WIDE + 1] + D);
      }
    for (let z = WIDE - 1; z >= 0; z--)
      for (let x = WIDE - 1; x >= 0; x--) {
        const i = z * WIDE + x;
        if (x < WIDE - 1) d[i] = Math.min(d[i], d[i + 1] + CELL);
        if (z < WIDE - 1) d[i] = Math.min(d[i], d[i + WIDE] + CELL);
        if (x < WIDE - 1 && z < WIDE - 1) d[i] = Math.min(d[i], d[i + WIDE + 1] + D);
        if (x && z < WIDE - 1) d[i] = Math.min(d[i], d[i + WIDE - 1] + D);
      }
  }

  private fill(covered: Uint8Array, [a, b, c]: THREE.Vector3[]): void {
    const all = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    if (Math.abs(all) < 1e-5) return;
    const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x) - 0.5));
    const x1 = Math.min(SIZE - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
    const z0 = Math.max(0, Math.floor(Math.min(a.z, b.z, c.z) - 0.5));
    const z1 = Math.min(SIZE - 1, Math.ceil(Math.max(a.z, b.z, c.z)));
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const pz = z + 0.5;
        const u = ((b.x - px) * (c.z - pz) - (b.z - pz) * (c.x - px)) / all;
        const w = ((c.x - px) * (a.z - pz) - (c.z - pz) * (a.x - px)) / all;
        if (u >= -1e-4 && w >= -1e-4 && u + w <= 1.0001) covered[z * SIZE + x] = 1;
      }
  }

  /** How far the nearest piece of the map is, seen from above (m, to about eight). */
  distance(x: number, z: number): number {
    const ix = Math.floor((x - START) / CELL);
    const iz = Math.floor((z - START) / CELL);
    if (ix < 0 || iz < 0 || ix >= WIDE || iz >= WIDE) return 500;
    return this.away[iz * WIDE + ix];
  }

  dispose(): void {
    this.hole.dispose();
  }
}

/** For the land's shader: leaves the holes out. Needs `uniform sampler2D v2Hole`. */
export const holeGlsl = /* glsl */ `
  if (v2World.x > 0.0 && v2World.z > 0.0 && v2World.x < ${SIZE.toFixed(1)} && v2World.z < ${SIZE.toFixed(1)} && texture2D(v2Hole, v2World.xz / ${SIZE.toFixed(1)}).r > 0.5) discard;
`;
