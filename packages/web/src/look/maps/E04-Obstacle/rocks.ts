/* Rocks of one metre, to be drawn larger: boulders, and tall ones with steep sides. */
import * as THREE from 'three';
import { fbm, noise } from '../../noise';

/** A boulder with faces broken flat. */
export function boulder(seed: number, fine = 4): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, fine);
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  const faces = Array.from({ length: 10 }, (_, k) => [new THREE.Vector3(noise(k + 0.5, seed, 5) - 0.5, (noise(k + 0.5, seed, 6) - 0.5) * 0.9, noise(k + 0.5, seed, 7) - 0.5).normalize(), 0.60 + noise(k + 0.5, seed, 8) * 0.27] as const);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let r = 1;
    for (const [n, far] of faces) if (v.dot(n) > 0.1) r = Math.min(r, far / v.dot(n));
    r += (fbm(v.x * 2 + 7, v.y * 2 + v.z * 2 + 7, 3, seed) - 0.5) * 0.12;
    p.setXYZ(i, v.x * r, v.y * r * 0.8, v.z * r);
  }
  g.computeVertexNormals();
  return g;
}

/** A tall rock: one wide (its radius) and one tall. `foot`: how far its slope of rubble reaches out; `top`: how round it ends (0 flat, 1 round). */
export function stack(seed: number, foot: number, top: number, around = 160, up = 48): THREE.BufferGeometry {
  const position: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= up; j++) {
    const t = j / up;
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2;
      const [cx, cz] = [Math.cos(a), Math.sin(a)];
      const bays = 0.74 + (fbm(cx * 1.7 + 9, cz * 1.7 + 9, 3, seed) - 0.5) * 0.75;
      const flutes = (fbm(cx * 8 + 30, cz * 8 + 30, 3, seed + 1) - 0.5) * 0.22;
      let r: number;
      let y: number;
      if (t < 0.26) {
        const k = t / 0.26;
        y = (k * k * 0.5 + k * 0.5) * 0.28 * foot;
        r = bays + flutes * k + (1 - k) ** 1.5 * 0.6 * foot + (fbm(cx * 5 + 50, cz * 5 + k * 2, 3, seed + 2) - 0.5) * 0.14 * (1 - k);
      } else if (t < 0.82) {
        const k = (t - 0.26) / 0.56;
        y = 0.28 * foot + k * (0.97 - 0.28 * foot - top * 0.22);
        r = (bays + flutes) * (1 - top * 0.30 * k * k) - k * 0.06 + (noise(cx * 12 + 60, k * 8 + cz * 12, seed + 4) - 0.5) * 0.05;
      } else {
        const k = (t - 0.82) / 0.18;
        y = 0.97 - top * 0.22 + Math.sin((k * Math.PI) / 2) * (0.03 + top * 0.22) + (fbm(cx * k * 3 + 80, cz * k * 3 + 80, 2, seed + 5) - 0.5) * 0.05 * k;
        r = ((bays + flutes) * (1 - top * 0.30) - 0.06) * Math.cos((k * Math.PI) / 2);
      }
      position.push(cx * r, y, cz * r);
    }
  }
  for (let j = 0; j < up; j++)
    for (let i = 0; i < around; i++) {
      const a = j * (around + 1) + i;
      index.push(a, a + around + 1, a + 1, a + 1, a + around + 1, a + around + 2);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  /* no seam where it closes */
  const n = g.getAttribute('normal');
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  for (let j = 0; j <= up; j++) {
    const a = j * (around + 1);
    v.fromBufferAttribute(n, a).add(w.fromBufferAttribute(n, a + around)).normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(a + around, v.x, v.y, v.z);
  }
  return g;
}
