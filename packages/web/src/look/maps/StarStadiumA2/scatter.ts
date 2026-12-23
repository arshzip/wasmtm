/* Puts many of one thing into the land, away from the track. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { random } from '../../noise';
import { GROUND, type Ground } from './ground';
import { FLAT, MIDDLE } from './terrain';

/** x, y, z, size, turn */
export type Spot = [number, number, number, number, number];

/** Places in a ring round the middle: `put` says the size there (0: nothing). `clear`: how far from the track (m). */
export function spots(ground: Ground, height: (x: number, z: number) => number, seed: number, many: number, from: number, to: number, clear: number, put: (x: number, z: number, h: number, next: () => number) => number): Spot[] {
  const next = random(seed);
  const out: Spot[] = [];
  for (let i = 0; i < many; i++) {
    const a = next() * Math.PI * 2;
    const r = Math.sqrt(from * from + next() * (to * to - from * from));
    const x = MIDDLE[0] + Math.cos(a) * r;
    const z = MIDDLE[1] + Math.sin(a) * r;
    if (ground.distance(x, z) < clear) continue;
    const h = r < FLAT ? 0 : height(x, z);
    const size = put(x, z, h, next);
    if (size > 0) out.push([x, GROUND + h, z, size, next() * Math.PI * 2]);
  }
  return out;
}

const CELL = 44;

/** In squares, so those behind the camera are not drawn. Those far from the road, and from where the author drove, may have a plainer shape. */
export function plant(to: THREE.Object3D, made: { dispose(): void }[], list: Spot[], near: THREE.BufferGeometry, material: THREE.Material, far?: { geometry: THREE.BufferGeometry; beyond: number; ground: Ground; path?: Float32Array }): void {
  /* the cells the author drove through or by (`path`: x, y, z, ten a second): who leaves the road for the open land comes close to what stands there */
  const by = new Set<string>();
  const path = far?.path ?? [];
  for (let i = 0; i + 2 < path.length; i += 12)
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) by.add(`${Math.floor(path[i] / CELL) + dx} ${Math.floor(path[i + 2] / CELL) + dz}`);
  const matrix = new THREE.Matrix4();
  const turned = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const squares = new Map<string, Spot[]>();
  for (const s of list) {
    const plain = far && far.ground.distance(s[0], s[2]) > far.beyond && !by.has(`${Math.floor(s[0] / CELL)} ${Math.floor(s[2] / CELL)}`);
    const side = plain ? 900 : 300;
    const key = `${plain ? 'far' : 'near'} ${Math.floor(s[0] / side)} ${Math.floor(s[2] / side)}`;
    const own = squares.get(key);
    if (own) own.push(s);
    else squares.set(key, [s]);
  }
  for (const [key, own] of squares) {
    const mesh = new THREE.InstancedMesh(key.startsWith('far') ? far!.geometry : near, material, own.length);
    own.forEach(([x, y, z, size, turn], i) => mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, y, z), turned.setFromAxisAngle(up, turn), new THREE.Vector3(size, size, size))));
    mesh.computeBoundingSphere();
    to.add(mesh);
    made.push(mesh);
  }
  made.push(near, ...(far ? [far.geometry] : []));
}

/** Coloured shapes as one: each with its colour (sRGB) and place. Give the material `vertexColors`. */
export function join(pieces: [THREE.BufferGeometry, number, [number, number, number]?][]): THREE.BufferGeometry {
  return mergeGeometries(
    pieces.map(([g, color, at]) => {
      const out = g.index ? g.toNonIndexed() : g;
      if (at) out.translate(...at);
      const c = new THREE.Color(color);
      out.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: out.getAttribute('position').count }, () => [c.r, c.g, c.b]).flat(), 3));
      for (const name of Object.keys(out.attributes)) if (!['position', 'normal', 'color'].includes(name)) out.deleteAttribute(name);
      return out;
    }),
  )!;
}
