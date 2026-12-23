/* The words on the gates: START, CHECKPOINT, FINISH, MULTILAP, TURBO, and a plain band. */
import * as THREE from 'three';
import { ACCENT, LIGHT, LIGHT2, SIGNS } from './theme';

/* the map's name and its campaign's, on the boards (panelsPicture) */
const MAP_LABEL = 'E02 ENDURANCE';
const CAMPAIGN = 'NATIONS';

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

/* What the original showed its own logos with: boards and the barriers' band.
   Here: words of our own, each followed by arrows, so they read left to right
   as the road goes. Four rows; each board or stretch of barrier picks one. */
const hex = (c: readonly number[]): string =>
  `#${c.map((x) => Math.round(255 * Math.min(1, Math.max(0, x)) ** (1 / 2.2)).toString(16).padStart(2, '0')).join('')}`;

export function panelsPicture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 3072;
  const c = canvas.getContext('2d')!;
  /* the four rows, the same with their arrows the other way (the blocks set against the race, ../../way.ts),
     and with none (boards the race does not run along) */
  const row = canvas.height / 12;
  const rows: [string, string, string][] = [
    ['WASMTM', '#0d0e11', hex(LIGHT)],
    [MAP_LABEL, hex(ACCENT.map((x) => x * 0.6)), '#ffffff'],
    ['', '#0d0e11', hex(LIGHT2)],
    [CAMPAIGN, '#f2f2f0', '#111111'],
  ];
  /* an open chevron, its arms at 45 degrees (the boards squeeze it sideways: drawn wide); back: pointing left */
  const arrow = (x: number, y: number, h: number, back: boolean) => {
    const t = h * 0.42;
    const w = h * 2 + t * 1.4;
    const at = (ax: number) => (back ? x + w - ax : x + ax);
    c.beginPath();
    c.moveTo(at(0), y - h);
    c.lineTo(at(t * 1.4), y - h);
    c.lineTo(at(h * 2 + t * 1.4), y);
    c.lineTo(at(t * 1.4), y + h);
    c.lineTo(at(0), y + h);
    c.lineTo(at(h * 2), y);
    c.fill();
  };
  for (let i = 0; i < 12; i++) {
    const [text, ground, ink] = rows[i % 4];
    const back = i >= 4 && i < 8;
    const none = i >= 8;
    const y = i * row;
    c.fillStyle = ground;
    c.fillRect(0, y, canvas.width, row);
    c.fillStyle = ink;
    c.font = `italic 800 ${row * 0.5}px "Helvetica Neue", Arial, sans-serif`;
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    const width = text ? Math.min(c.measureText(text).width, canvas.width * 0.62) : 0;
    /* the arrows: three at most, well apart, after the words (before them, pointing back) */
    const h = row * 0.26;
    const step = h * 3.6;
    const room = text ? canvas.width - 40 - (70 + width + 90) : canvas.width - 110;
    const arrows = none ? 0 : Math.max(0, Math.min(3, Math.floor((room - h * 2.6) / step) + 1));
    let x = 70;
    if (back) {
      for (let k = 0; k < arrows; k++, x += step) arrow(x, y + row / 2, h, true);
      if (text) x += 90 - step + h * 2.6;
    }
    if (text) {
      c.fillText(text, x, y + row * 0.53, canvas.width * 0.62);
      x += width + 90;
    }
    if (!back) for (let k = 0; k < arrows; k++, x += step) arrow(x, y + row / 2, h, false);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
