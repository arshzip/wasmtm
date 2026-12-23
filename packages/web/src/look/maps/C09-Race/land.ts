/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const GRASS: Rgb[] = [[0.07, 0.14, 0.03], [0.15, 0.23, 0.06], [0.24, 0.26, 0.09]];
export const MOWN: number = 0.05;
export const FIELDS: number = 0.55;
export const CROPS: Rgb[] = [[0.5, 0.4, 0.12], [0.2, 0.3, 0.07], [0.44, 0.24, 0.42]];
export const WOOD: Rgb = [0.28, 0.12, 0.15];
export const SHORE: Rgb = [0.3, 0.26, 0.19];
export const ROCK: Rgb = [0.24, 0.22, 0.215];
export const SNOW_FROM: number = 480.0;
export const HILLS: number = 190.0;
export const MOUNTAINS: number = 1500.0;
export const LAKE: boolean = true;
export const NEEDLES: [Rgb, Rgb][] = [[[0.01, 0.026, 0.012], [0.04, 0.085, 0.03]], [[0.013, 0.03, 0.018], [0.055, 0.095, 0.04]]];
export const LEAVES: [Rgb, Rgb][] = [[[0.34, 0.14, 0.17], [0.86, 0.5, 0.56]], [[0.38, 0.2, 0.22], [0.92, 0.66, 0.68]], [[0.3, 0.1, 0.14], [0.8, 0.38, 0.47]]];
export const SPRUCES: number = 0.25;
export const BROADS: number = 2.8;
export const TREE_SNOW: number = 0.0;
export const WALLS: number[] = [0xf5efe4, 0xe7dccb, 0xcfc2b0];
export const ROOFS: number[] = [0x2f3a46, 0x3b4450, 0x4a3a36];
export const WINDOWS: number = 0.25;
export const BALLOONS: [number, number, number, number, number, number][] = [[-108, 183, -91, 12.5, 0xc2185b, 0xf2c230], [-530, 340, 1051, 10.3, 0xff8a1f, 0x2f9e77], [390, 321, -457, 12.1, 0xc2185b, 0x2f9e77], [-261, 222, -602, 12.4, 0x5b3fc4, 0xc2185b]];
export const BALLOON_GLOW: number = 0.05;
export const MILLS: boolean = false;
export const SEED: number = 638;
export const OPEN: number[] = [-0.644, 0.765];
export const LAKE_AT: number = 3.382;
export const VILLAGE_AT: number = 5.166;
