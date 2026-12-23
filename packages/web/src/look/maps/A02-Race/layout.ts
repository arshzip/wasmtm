/* Where things are on A02. */
import type { PaintedLine } from '../../road-paint';

/** The height of the map's own ground. */
export const GROUND = 9;
/** The middle of the flat land. */
export const MIDDLE: [number, number] = [430, 520];

/** On the paving of the start and the finish. */
export const LINES: PaintedLine[] = [
  { kind: 'start', x: 229.2, y: 9.3, z: 368, dx: -1, dz: 0 },
  { kind: 'grid', x: 242, y: 9.3, z: 368, dx: -1, dz: 0 },
  { kind: 'finish', x: 752, y: 25.3, z: 650.5, dx: 0, dz: 1 },
];

/** Rocks standing in the desert, near enough to look at: x, z, how wide, how tall, which shape (0 to 3), its turn. */
export const BUTTES: [number, number, number, number, number, number][] = [
  /* behind the first corner */
  [-560, 260, 170, 300, 0, 0.4],
  [-900, 620, 300, 340, 2, 1.9],
  [-420, -220, 90, 230, 1, 2.2],
  /* at the end of the long climb */
  [1520, 470, 150, 330, 1, 0.8],
  [1780, 690, 330, 390, 2, 0.2],
  [1640, 130, 190, 280, 0, 3.0],
  [1330, -180, 110, 210, 3, 1.2],
  /* behind the fort and the finish */
  [760, 1620, 260, 360, 2, 2.6],
  [1060, 1480, 120, 340, 1, 4.0],
  [420, 1500, 140, 260, 3, 0.9],
  [90, 1640, 290, 320, 0, 5.1],
  [1330, 1230, 100, 190, 3, 3.4],
  /* to the left of the road */
  [300, -640, 250, 290, 0, 1.1],
  [760, -720, 130, 330, 1, 2.9],
  [1010, -560, 80, 180, 3, 0.2],
];
