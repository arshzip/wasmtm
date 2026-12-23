/*
 * The road seen from above, as two pictures for its shader: how far each
 * place is from the road's edge (exact, so the painted lines are crisp), and
 * where it lies along the driven line.
 */
import * as THREE from 'three';
import type { Place } from './place';

const REACH = 18;

export interface RoadMap {
  /* distance to the edge (m, up to 18; negative outside) */
  edge: THREE.DataTexture;
  /* across from the line (signed), along it, its direction (x, z) */
  way: THREE.DataTexture;
  dispose(): void;
}

const half = THREE.DataUtils.toHalfFloat;

/** `triangles`: the road's, as x, y, z of each corner. `exact`: the graphics can smooth whole floats (halves are a metre off at two kilometres). */
export function roadMap(triangles: Float32Array, exact: boolean, { area, line }: Place): RoadMap {
  if (!area || !line) throw new Error('the place has no area or line');
  /* a metre each */
  const CELLS = area.size;
  const AREA = area.size;
  const AREA_FROM = area.from;
  const n = triangles.length / 9;
  /* the triangles over each square of eight metres, to ask quickly what is road */
  const squares = AREA / 8;
  const over: number[][] = Array.from({ length: squares * squares }, () => []);
  const square = (v: number) => Math.min(squares - 1, Math.max(0, Math.floor((v - AREA_FROM) / 8)));
  for (let i = 0; i < n; i++) {
    const t = triangles.subarray(i * 9, i * 9 + 9);
    if (Math.abs((t[3] - t[0]) * (t[8] - t[2]) - (t[5] - t[2]) * (t[6] - t[0])) < 1e-4) continue;
    for (let z = square(Math.min(t[2], t[5], t[8])); z <= square(Math.max(t[2], t[5], t[8])); z++)
      for (let x = square(Math.min(t[0], t[3], t[6])); x <= square(Math.max(t[0], t[3], t[6])); x++) over[z * squares + x].push(i);
  }
  const isRoad = (x: number, z: number): boolean => {
    for (const i of over[square(z) * squares + square(x)]) {
      const o = i * 9;
      const [ax, az, bx, bz, cx, cz] = [triangles[o], triangles[o + 2], triangles[o + 3], triangles[o + 5], triangles[o + 6], triangles[o + 8]];
      const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      const u = ((bx - x) * (cz - z) - (bz - z) * (cx - x)) / area;
      const v = ((cx - x) * (az - z) - (cz - z) * (ax - x)) / area;
      if (u >= -1e-3 && v >= -1e-3 && u + v <= 1.001) return true;
    }
    return false;
  };

  /* the road's edges: sides of triangles with road on one side only. A side
     may be an edge for a part of its length, so it is looked at in pieces */
  const far = new Float32Array(CELLS * CELLS).fill(REACH * REACH);
  const splat = (ax: number, az: number, bx: number, bz: number) => {
    const dx = bx - ax;
    const dz = bz - az;
    const length = dx * dx + dz * dz;
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - AREA_FROM - REACH));
    const x1 = Math.min(CELLS - 1, Math.ceil(Math.max(ax, bx) - AREA_FROM + REACH));
    const z0 = Math.max(0, Math.floor(Math.min(az, bz) - AREA_FROM - REACH));
    const z1 = Math.min(CELLS - 1, Math.ceil(Math.max(az, bz) - AREA_FROM + REACH));
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 + AREA_FROM - ax;
        const pz = z + 0.5 + AREA_FROM - az;
        const t = Math.min(1, Math.max(0, (px * dx + pz * dz) / length));
        const ex = px - dx * t;
        const ez = pz - dz * t;
        const d = ex * ex + ez * ez;
        const at = z * CELLS + x;
        if (d < far[at]) far[at] = d;
      }
  };
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      const a = i * 9 + k * 3;
      const b = i * 9 + ((k + 1) % 3) * 3;
      const ax = triangles[a];
      const az = triangles[a + 2];
      const dx = triangles[b] - ax;
      const dz = triangles[b + 2] - az;
      const length = Math.hypot(dx, dz);
      if (length < 0.02) continue;
      const pieces = Math.max(1, Math.round(length));
      const nx = (-dz / length) * 0.06;
      const nz = (dx / length) * 0.06;
      let from = -1;
      for (let p = 0; p <= pieces; p++) {
        const t = (p + 0.5) / pieces;
        const edge = p < pieces && isRoad(ax + dx * t + nx, az + dz * t + nz) !== isRoad(ax + dx * t - nx, az + dz * t - nz);
        if (edge && from < 0) from = p;
        if (!edge && from >= 0) {
          splat(ax + (dx * from) / pieces, az + (dz * from) / pieces, ax + (dx * p) / pieces, az + (dz * p) / pieces);
          from = -1;
        }
      }
    }
  const distances = new Uint16Array(CELLS * CELLS);
  for (let z = 0; z < CELLS; z++)
    for (let x = 0; x < CELLS; x++) {
      const at = z * CELLS + x;
      const inside = isRoad(x + 0.5 + AREA_FROM, z + 0.5 + AREA_FROM);
      distances[at] = half(Math.sqrt(far[at]) * (inside ? 1 : -1));
    }
  const edge = new THREE.DataTexture(distances, CELLS, CELLS, THREE.RedFormat, THREE.HalfFloatType);

  const coarse = 264;
  const ways = new Float32Array(coarse * coarse * 4);
  for (let z = 0; z < coarse; z++)
    for (let x = 0; x < coarse; x++) {
      const px = ((x + 0.5) / coarse) * AREA + AREA_FROM;
      const pz = ((z + 0.5) / coarse) * AREA + AREA_FROM;
      const w = line.nearest(px, pz);
      ways.set([w.across, w.along, w.dx, w.dz], (z * coarse + x) * 4);
    }
  const way = exact
    ? new THREE.DataTexture(ways, coarse, coarse, THREE.RGBAFormat, THREE.FloatType)
    : new THREE.DataTexture(Uint16Array.from(ways, half), coarse, coarse, THREE.RGBAFormat, THREE.HalfFloatType);
  for (const t of [edge, way]) {
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
  }
  return {
    edge,
    way,
    dispose() {
      edge.dispose();
      way.dispose();
    },
  };
}
