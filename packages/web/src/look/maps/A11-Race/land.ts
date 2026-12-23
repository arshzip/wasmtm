/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const SAND: Rgb[] = [[0.36, 0.098, 0.034], [0.5, 0.185, 0.073], [0.58, 0.285, 0.135]];
export const LAYERS: Rgb[] = [[0.3, 0.07, 0.026], [0.5, 0.15, 0.056], [0.66, 0.34, 0.175]];
export const BUSH: Rgb[] = [[0.115, 0.095, 0.042], [0.46, 0.32, 0.125]];
export const STONY: number = 1.0;
export const DUNES: number = 0.0;
export const BUTTES: number = 44;
export const ROUND: number = 0.0;
export const CACTI: number = 1.0;
export const BUSHES: number = 1.0;
export const OASIS: boolean = false;
export const WALLS: number[] = [0xd9a877];
export const ROOFS: number[] = [0xb98256];
export const WINDOWS: number = 0.2;
export const BALLOONS: [number, number, number, number, number, number][] = [[-1032, 166, 398, 12.7, 0xf4efe4, 0x1d7fb8], [1217, 195, 471, 12.5, 0xf4efe4, 0xff8a1f], [-559, 343, -134, 15.0, 0xff8a1f, 0x5b3fc4]];
export const SEED: number = 144;
export const OASIS_AT: number = 0.381;
