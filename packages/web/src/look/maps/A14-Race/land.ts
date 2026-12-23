/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const SAND: Rgb[] = [[0.56, 0.33, 0.14], [0.7, 0.46, 0.22], [0.78, 0.56, 0.32]];
export const LAYERS: Rgb[] = [[0.34, 0.17, 0.075], [0.54, 0.32, 0.16], [0.74, 0.54, 0.33]];
export const BUSH: Rgb[] = [[0.12, 0.11, 0.045], [0.5, 0.38, 0.16]];
export const STONY: number = 0.25;
export const DUNES: number = 62.0;
export const BUTTES: number = 12;
export const ROUND: number = 0.35;
export const CACTI: number = 0.0;
export const BUSHES: number = 0.35;
export const OASIS: boolean = true;
export const WALLS: number[] = [0xe4c79a, 0xd8b485, 0xf0dcb8];
export const ROOFS: number[] = [0xcaa374, 0xd9b98a];
export const WINDOWS: number = 0.2;
export const BALLOONS: [number, number, number, number, number, number][] = [[1143, 264, 916, 13.3, 0x2f9e77, 0xc2185b], [35, 354, 1718, 15.1, 0xff8a1f, 0xf4efe4], [1637, 246, -390, 15.6, 0xf4efe4, 0xc2185b], [-543, 206, -73, 9.9, 0x2f9e77, 0xff8a1f]];
export const SEED: number = 183;
export const OASIS_AT: number = 4.971;
