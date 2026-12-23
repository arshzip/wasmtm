/* The words on the gates: START, CHECKPOINT, FINISH, MULTILAP, TURBO, and a plain band. */
import * as THREE from 'three';
import { SIGNS } from './theme';

const WORDS = ['START', 'FINISH', 'CHECKPOINT', 'MULTILAP', 'TURBO', ''];
/* a row of the gates' boards (word 0 START, 1 CHECKPOINT, 2 FINISH, 3 MULTILAP) */
export const ROW_OF_BOARD = [0, 2, 1, 3];

/** Six rows, from the top, as the arches' own picture has them. */
export function wordsPicture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1152;
  const c = canvas.getContext('2d')!;
  const row = canvas.height / WORDS.length;
  WORDS.forEach((word, i) => {
    const [ground, ink, trim] = SIGNS[Math.min(i, SIGNS.length - 1)];
    const y = i * row;
    c.fillStyle = ground;
    c.fillRect(0, y, canvas.width, row);
    c.fillStyle = trim;
    c.fillRect(0, y + row * 0.07, canvas.width, row * 0.045);
    c.fillRect(0, y + row * 0.885, canvas.width, row * 0.045);
    /* arrows at both ends point to the middle */
    for (const side of [0, 1])
      for (let k = 0; k < 3; k++) {
        c.save();
        c.translate(side ? canvas.width - 40 - k * 42 : 40 + k * 42, y + row / 2);
        if (side) c.scale(-1, 1);
        c.beginPath();
        c.moveTo(-16, -row * 0.24);
        c.lineTo(2, -row * 0.24);
        c.lineTo(22, 0);
        c.lineTo(2, row * 0.24);
        c.lineTo(-16, row * 0.24);
        c.lineTo(4, 0);
        c.fill();
        c.restore();
      }
    c.fillStyle = ink;
    c.font = `italic 900 ${row * 0.66}px "Helvetica Neue", Arial, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(word, canvas.width / 2, y + row * 0.515, canvas.width * 0.68);
  });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}
