/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const GRASS: Rgb[] = [[0.12, 0.125, 0.04], [0.24, 0.21, 0.085]];
export const SAND: Rgb = [0.72, 0.62, 0.46];
export const ROCK: Rgb = [0.46, 0.39, 0.31];
export const HILL: number = 190.0;
export const ROCKS: number = 120.0;
export const PALMS: [Rgb, Rgb][] = [[[0.03, 0.06, 0.02], [0.14, 0.18, 0.06]]];
export const LEAVES: [Rgb, Rgb][] = [[[0.045, 0.06, 0.03], [0.17, 0.19, 0.09]], [[0.02, 0.04, 0.018], [0.07, 0.1, 0.04]]];
export const SAIL = 0x1f5fc4;
export const WALLS: number[] = [0xffffff, 0xfbf7ef, 0xf6f6f6];
export const ROOFS: number[] = [0x2a64c0, 0xf4f1ea, 0x2f6fd0];
export const WINDOWS: number = 0.15;
export const BALLOONS: [number, number, number, number, number, number][] = [[-273, 258, -376, 12.1, 0xc2185b, 0x2f9e77], [1779, 214, 528, 11.3, 0xff8a1f, 0x1d7fb8]];
export const SEED: number = 330;
export const HILL_AT: number = 0.351;
export const LIGHT_AT: number = 5.042;
