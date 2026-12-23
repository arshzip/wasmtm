/* The map's own hills and road from above, as pictures: how high they are, and where the plain must leave room for them. */
import * as THREE from 'three';
import type { Place } from '../../place';

export class Ground {
  /* 255 where the plain is not drawn */
  readonly hole: THREE.DataTexture;
  private readonly heights: Float32Array;
  private readonly from: number;
  private readonly size: number;

  /** `triangles`: x, y, z of each corner. */
  constructor(lists: Float32Array[], place: Place) {
    const area = place.area!;
    const n = (this.size = area.size);
    this.from = area.from;
    const heights = (this.heights = new Float32Array(n * n).fill(-1e3));
    for (const t of lists)
      for (let o = 0; o < t.length; o += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = t.subarray(o, o + 9);
        const all = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
        if (Math.abs(all) < 1e-5) continue;
        const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) - area.from - 0.5));
        const x1 = Math.min(n - 1, Math.ceil(Math.max(ax, bx, cx) - area.from - 0.5));
        const z0 = Math.max(0, Math.floor(Math.min(az, bz, cz) - area.from - 0.5));
        const z1 = Math.min(n - 1, Math.ceil(Math.max(az, bz, cz) - area.from - 0.5));
        for (let z = z0; z <= z1; z++)
          for (let x = x0; x <= x1; x++) {
            const px = x + 0.5 + area.from;
            const pz = z + 0.5 + area.from;
            const u = ((bx - px) * (cz - pz) - (bz - pz) * (cx - px)) / all;
            const v = ((cx - px) * (az - pz) - (cz - pz) * (ax - px)) / all;
            if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
            const h = u * ay + v * by + (1 - u - v) * cy;
            const at = z * n + x;
            if (h > heights[at]) heights[at] = h;
          }
      }
    /* a metre and a half inside its edge, where it is level with the plain */
    const hole = new Uint8Array(n * n);
    for (let z = 2; z < n - 2; z++)
      for (let x = 2; x < n - 2; x++) {
        let all = true;
        for (let dz = -1; dz <= 1 && all; dz++) for (let dx = -1; dx <= 1; dx++) if (heights[(z + dz) * n + x + dx] < -900) all = false;
        hole[z * n + x] = all ? 255 : 0;
      }
    this.hole = new THREE.DataTexture(hole, n, n, THREE.RedFormat);
    this.hole.minFilter = this.hole.magFilter = THREE.LinearFilter;
    this.hole.needsUpdate = true;
  }

  /** How high the map's own ground is here; null where there is none. */
  height(x: number, z: number): number | null {
    const ix = Math.floor(x - this.from);
    const iz = Math.floor(z - this.from);
    if (ix < 0 || iz < 0 || ix >= this.size || iz >= this.size) return null;
    const h = this.heights[iz * this.size + ix];
    return h < -900 ? null : h;
  }

  dispose(): void {
    this.hole.dispose();
  }
}
