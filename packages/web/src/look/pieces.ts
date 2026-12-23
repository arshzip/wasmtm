/* For a map's track: many pieces as one mesh, and the gates' signs. */
import * as THREE from 'three';
import type { Part } from './roles';

/** Many pieces as one, in the world's coordinates. */
export function merge(parts: Part[], extra?: (position: Float32Array, uv: Float32Array, from: number, to: number, part: Part) => void): THREE.BufferGeometry {
  let count = 0;
  const flat = parts.map((p) => {
    const g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry;
    count += g.getAttribute('position').count;
    return g;
  });
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const v = new THREE.Vector3();
  let at = 0;
  flat.forEach((g, i) => {
    const from = at;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const t = g.getAttribute('uv');
    const turn = new THREE.Matrix3().getNormalMatrix(parts[i].matrix);
    for (let k = 0; k < p.count; k++, at++) {
      v.fromBufferAttribute(p, k).applyMatrix4(parts[i].matrix).toArray(position, at * 3);
      if (n) v.fromBufferAttribute(n, k).applyMatrix3(turn).normalize().toArray(normal, at * 3);
      if (t) {
        uv[at * 2] = t.getX(k);
        uv[at * 2 + 1] = t.getY(k);
      }
    }
    extra?.(position, uv, from, at, parts[i]);
    if (g !== parts[i].geometry) g.dispose();
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

/** The gates' words: each with the colour behind it, its own, and the trimmings'. */
export type SignWords = [word: string, ground: string, ink: string, trim: string][];

/** START, CHECKPOINT, FINISH: a row of the picture each. */
export function signPicture(rows: SignWords): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1536;
  const c = canvas.getContext('2d')!;
  rows.forEach(([word, ground, ink, trim], i) => {
    const y = i * 512;
    c.fillStyle = ground;
    c.fillRect(0, y, 2048, 512);
    if (word === 'FINISH') {
      c.fillStyle = trim;
      for (let x = 0; x < 2048; x += 64)
        for (let k = 0; k < 2; k++) {
          if (((x / 64) | 0) % 2 === k) {
            c.fillRect(x, y + 24 + k * 40, 64, 40);
            c.fillRect(x, y + 408 + k * 40, 64, 40);
          }
        }
    } else {
      c.fillStyle = trim;
      c.fillRect(0, y + 40, 2048, 14);
      c.fillRect(0, y + 458, 2048, 14);
      for (let k = 0; k < 5; k++)
        for (const side of [-1, 1]) {
          const x = 1024 + side * (990 - k * 62);
          c.beginPath();
          c.moveTo(x, y + 150);
          c.lineTo(x - side * 70, y + 256);
          c.lineTo(x, y + 362);
          c.lineTo(x - side * 30, y + 362);
          c.lineTo(x - side * 100, y + 256);
          c.lineTo(x - side * 30, y + 150);
          c.globalAlpha = 1 - k * 0.17;
          c.fill();
        }
      c.globalAlpha = 1;
    }
    c.fillStyle = ink;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = 'italic 900 270px "Helvetica Neue", Arial, sans-serif';
    const wide = c.measureText(word).width;
    c.save();
    c.translate(1024, y + 266);
    c.scale(Math.min(1.35, 1240 / wide), 1);
    c.fillText(word, 0, 0);
    c.restore();
  });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
