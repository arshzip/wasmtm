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
export const BALLOONS: [number, number, number, number, number, number][] = [[-491, 361, -22, 15.9, 0xc2185b, 0xe8532e], [-341, 350, 1660, 9.0, 0xe8532e, 0x1d7fb8], [1430, 340, -527, 13.9, 0xf2c230, 0xe8532e], [1419, 289, 889, 12.7, 0xe8532e, 0x1d7fb8]];
export const SEED: number = 213;
export const OASIS_AT: number = 2.772;
