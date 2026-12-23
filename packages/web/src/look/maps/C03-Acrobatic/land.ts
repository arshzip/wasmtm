/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const GRASS: Rgb[] = [[0.04, 0.105, 0.018], [0.115, 0.2, 0.035]];
export const SAND: Rgb = [0.62, 0.5, 0.33];
export const ROCK: Rgb = [0.2, 0.185, 0.16];
export const HILL: number = 230.0;
export const ROCKS: number = 190.0;
export const PALMS: [Rgb, Rgb][] = [[[0.02, 0.06, 0.015], [0.11, 0.2, 0.04]], [[0.03, 0.07, 0.012], [0.16, 0.22, 0.05]]];
export const LEAVES: [Rgb, Rgb][] = [[[0.014, 0.045, 0.012], [0.07, 0.15, 0.03]], [[0.02, 0.05, 0.01], [0.11, 0.17, 0.035]]];
export const SAIL = 0xe0452e;
export const WALLS: number[] = [0xf6efe0, 0xf2d9b8, 0xcfe5e6];
export const ROOFS: number[] = [0xb0573a, 0x8f6a45];
export const WINDOWS: number = 0.15;
export const BALLOONS: [number, number, number, number, number, number][] = [[1416, 269, 361, 12.0, 0xf4efe4, 0xff8a1f], [1092, 331, 1556, 13.3, 0xc2185b, 0xe8532e], [-26, 294, -224, 14.0, 0xc2185b, 0x5b3fc4]];
export const SEED: number = 560;
export const HILL_AT: number = 2.211;
export const LIGHT_AT: number = 0.262;
