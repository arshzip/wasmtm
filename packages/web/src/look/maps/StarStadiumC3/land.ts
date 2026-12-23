/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const SAND: Rgb[] = [[0.62, 0.6, 0.56], [0.78, 0.75, 0.7], [0.84, 0.82, 0.78]];
export const LAYERS: Rgb[] = [[0.36, 0.27, 0.22], [0.56, 0.45, 0.37], [0.78, 0.7, 0.6]];
export const BUSH: Rgb[] = [[0.09, 0.11, 0.05], [0.3, 0.32, 0.14]];
export const STONY: number = 0.1;
export const DUNES: number = 40.0;
export const BUTTES: number = 26;
export const ROUND: number = 0.8;
export const CACTI: number = 0.0;
export const BUSHES: number = 0.6;
export const OASIS: boolean = true;
export const WALLS: number[] = [0xffffff, 0xf4efe6];
export const ROOFS: number[] = [0x3b8ea5, 0xf0e9dc];
export const WINDOWS: number = 0.2;
export const BALLOONS: [number, number, number, number, number, number][] = [[764, 380, -879, 14.5, 0x2f9e77, 0xf4efe4], [1241, 278, -681, 15.7, 0xf2c230, 0x5b3fc4], [1389, 359, 1330, 12.4, 0xe8532e, 0xf2c230], [-210, 264, 1292, 9.5, 0x5b3fc4, 0xc2185b]];
export const SEED: number = 570;
export const OASIS_AT: number = 3.923;
