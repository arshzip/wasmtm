/* Where things are on A01: painted on the road, in the valley, and in the air. */
import type { PaintedLine } from '../../road-paint';

/* arrows: three each, this far round (m). bare: no edge lines here (x, z: from, to), where the start is made of many pieces. grid: the car's place */
export const road: { arrows: number[]; lines: PaintedLine[]; bare: [number, number, number, number][]; grid: PaintedLine } = {
  arrows: [118, 312, 628, 985, 1120, 1452, 1600, 1905, 2060],
  lines: [
    { kind: 'start', x: 189.2, y: 89.5, z: 688, dx: 1, dz: 0 },
    { kind: 'checkpoint', x: 973, y: 24, z: 304, dx: 0, dz: -1 },
    { kind: 'finish', x: 29, y: 113.5, z: 176.8, dx: -1, dz: 0 },
  ],
  bare: [[-1000, 600, 192, 2000]],
  grid: { kind: 'grid', x: 176.4, y: 90, z: 688, dx: 1, dz: 0 },
};

/* middle: of the flat land. river: x, z, half its width. boats: x, z, turn */
export const land: { middle: [number, number]; river: [number, number, number][]; village: { x: number; z: number }; boats: [number, number, number][] } = {
  middle: [512, 470],
  /* where it comes from, through the lake, and out to the west */
  river: [
    [880, 2050, 16],
    [760, 1720, 18],
    [610, 1420, 20],
    [560, 1160, 22],
    [585, 940, 24],
    [560, 760, 26],
    [540, 620, 40],
    [560, 480, 88],
    [430, 440, 78],
    [300, 470, 60],
    [140, 440, 36],
    [-60, 380, 34],
    [-300, 330, 44],
    [-560, 280, 78],
    [-770, 240, 140],
  ],
  village: { x: 330, z: 335 },
  boats: [
    [520, 470, 0.6],
    [585, 525, 2.1],
    [455, 425, -0.9],
    [480, 505, 1.5],
    [345, 468, 0.2],
    [610, 452, 2.8],
  ],
};

/* the lamp panels hang from pylons: x and z of each one's top, and of its pylon */
export const panels: [number, number, number, number][] = [
  [347, 635, 497, 626],
  [677, 635, 528, 626],
  [347, 805, 497, 814],
  [677, 805, 528, 814],
  [379, 91, 529, 82],
  [709, 91, 560, 82],
  [379, 261, 529, 270],
  [709, 261, 560, 270],
];

/* x, y, z, size, two colours */
export const balloons: [number, number, number, number, number, number][] = [
  [-190, 205, 60, 1.1, 0xd9481c, 0xf6e8cf],
  [-420, 300, 330, 1.2, 0x155a78, 0xf2c14e],
  [-650, 250, 120, 1.3, 0xf2b134, 0xb02a1e],
  [760, 170, 470, 1.0, 0xf4efe4, 0xd9481c],
  [430, 235, 520, 1.0, 0x1f7f86, 0xf6e8cf],
  [1290, 190, 560, 1.15, 0xb8321f, 0xf2b134],
  [1210, 280, 160, 1.05, 0x24406b, 0xe9e2d2],
  [900, 240, 960, 1.1, 0xe07a2c, 0x23303c],
  [250, 260, -260, 1.1, 0xeadfca, 0x1f7f86],
];
