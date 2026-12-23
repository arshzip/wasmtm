/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const GRASS: Rgb[] = [[0.11, 0.1, 0.025], [0.2, 0.165, 0.05], [0.27, 0.18, 0.06]];
export const MOWN: number = 0.05;
export const FIELDS: number = 0.9;
export const CROPS: Rgb[] = [[0.46, 0.32, 0.1], [0.24, 0.17, 0.06], [0.3, 0.13, 0.05]];
export const WOOD: Rgb = [0.16, 0.065, 0.015];
export const SHORE: Rgb = [0.3, 0.26, 0.19];
export const ROCK: Rgb = [0.24, 0.22, 0.215];
export const SNOW_FROM: number = 900.0;
export const HILLS: number = 190.0;
export const MOUNTAINS: number = 1100.0;
export const LAKE: boolean = true;
export const NEEDLES: [Rgb, Rgb][] = [[[0.01, 0.026, 0.012], [0.04, 0.085, 0.03]], [[0.013, 0.03, 0.018], [0.055, 0.095, 0.04]]];
export const LEAVES: [Rgb, Rgb][] = [[[0.16, 0.035, 0.008], [0.62, 0.16, 0.02]], [[0.18, 0.075, 0.008], [0.72, 0.36, 0.035]], [[0.13, 0.02, 0.008], [0.46, 0.06, 0.02]], [[0.08, 0.07, 0.015], [0.36, 0.3, 0.05]]];
export const SPRUCES: number = 0.35;
export const BROADS: number = 2.6;
export const TREE_SNOW: number = 0.0;
export const WALLS: number[] = [0xf3ead8, 0xe9dcc2, 0xd9c7a8, 0xf6f2ea];
export const ROOFS: number[] = [0x8d4a34, 0x7a4030, 0x5d4640];
export const WINDOWS: number = 0.25;
export const BALLOONS: [number, number, number, number, number, number][] = [[-6, 380, 1273, 12.3, 0x1d7fb8, 0xf4efe4], [-452, 203, -189, 10.0, 0xe8532e, 0xc2185b], [2015, 283, 718, 12.1, 0xf2c230, 0x2f9e77]];
export const BALLOON_GLOW: number = 0.05;
export const MILLS: boolean = true;
export const SEED: number = 622;
export const OPEN: number[] = [-0.589, -0.808];
export const LAKE_AT: number = 5.072;
export const VILLAGE_AT: number = 0.456;
