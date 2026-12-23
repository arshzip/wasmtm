/*
 * The original's trees and bushes were flat pictures; here each is a tree of
 * our own, where it stood and as tall as it was: tall ones are spruces,
 * the rest lower spruces, all with snow on them.
 */
import * as THREE from 'three';
import type { StillShadow } from '../../light';
import type { Part } from '../../roles';
import * as theme from './theme';
import { spruce, treeMaterial } from './trees';

/** Where the pictures stood, one place for a tree: x, y (its foot), z, height, width. */
export function stands(parts: Part[]): [number, number, number, number, number][] {
  const cells = new Map<string, THREE.Box3>();
  const p = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (const part of parts) {
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    const at = g.getAttribute('position');
    for (let i = 0; i + 2 < at.count; i += 3) {
      const box = new THREE.Box3();
      c.set(0, 0, 0);
      for (let k = 0; k < 3; k++) {
        p.fromBufferAttribute(at, i + k).applyMatrix4(part.matrix);
        box.expandByPoint(p);
        c.add(p);
      }
      c.divideScalar(3);
      const key = `${Math.round(c.x / 2.5)} ${Math.round(c.z / 2.5)}`;
      const own = cells.get(key);
      if (own) own.union(box);
      else cells.set(key, box);
    }
  }
  return [...cells.values()].map((b) => [(b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2, b.max.y - b.min.y, Math.max(b.max.x - b.min.x, b.max.z - b.min.z)]);
}

/* the squares the trees are drawn in, and how far off they are plain (m) */
const SQUARE = 96;
const FAR = 170;
/* what is lower than this (m) is plain from nearer */
const LOW = 5;
const FAR_LOW = 90;

export class Foliage {
  readonly group = new THREE.Group();
  private readonly made: { dispose(): void }[] = [];

  constructor(parts: Part[], shadow: StillShadow) {
    const narrow: [number, number, number, number, number][] = [];
    const wide: [number, number, number, number, number][] = [];
    for (const s of stands(parts)) {
      if (s[3] < 0.4) continue;
      (s[3] > s[4] * 1.2 ? narrow : wide).push(s);
    }
    const material = treeMaterial(shadow, 'foliage', theme.LEAVES, theme.BARK, 0.8);
    this.made.push(material);
    /* in squares, so those out of sight are not drawn, and a square far off in its plain shape */
    const put = (list: typeof narrow, shape: THREE.BufferGeometry, plain: THREE.BufferGeometry, wideBy: number) => {
      this.made.push(shape, plain);
      const squares = new Map<string, typeof narrow>();
      for (const s of list) {
        const key = `${s[3] < LOW ? 'low' : 'tall'} ${Math.floor(s[0] / SQUARE)} ${Math.floor(s[2] / SQUARE)}`;
        const own = squares.get(key);
        if (own) own.push(s);
        else squares.set(key, [s]);
      }
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      for (const own of squares.values()) {
        const square = new THREE.LOD();
        square.position.set((Math.floor(own[0][0] / SQUARE) + 0.5) * SQUARE, own[0][1], (Math.floor(own[0][2] / SQUARE) + 0.5) * SQUARE);
        for (const [geometry, from] of [[shape, 0], [plain, own[0][3] < LOW ? FAR_LOW : FAR]] as const) {
          const mesh = new THREE.InstancedMesh(geometry, material, own.length);
          own.forEach(([x, y, z, h, w], i) => {
            q.setFromAxisAngle(up, (x * 7.3 + z * 3.1) % 6.28);
            const wide = Math.max(w * wideBy, h * 0.3);
            m.compose(new THREE.Vector3(x, y, z).sub(square.position), q, new THREE.Vector3(wide, h, wide));
            mesh.setMatrixAt(i, m);
          });
          mesh.computeBoundingSphere();
          square.addLevel(mesh, from, 0.05);
          this.made.push(mesh);
        }
        this.group.add(square);
      }
    };
    put(narrow, spruce(7, true), spruce(8, false), 1.0);
    put(wide, spruce(13, true).scale(1.3, 0.8, 1.3), spruce(14, false).scale(1.3, 0.8, 1.3), 1.0);
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
