/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const GRASS: Rgb[] = [[0.052, 0.105, 0.022], [0.125, 0.19, 0.045], [0.19, 0.2, 0.065]];
export const MOWN: number = 0.05;
export const FIELDS: number = 0.8;
export const CROPS: Rgb[] = [[0.42, 0.33, 0.1], [0.16, 0.24, 0.05], [0.24, 0.15, 0.075]];
export const WOOD: Rgb = [0.022, 0.045, 0.018];
export const SHORE: Rgb = [0.3, 0.26, 0.19];
export const ROCK: Rgb = [0.24, 0.22, 0.215];
export const SNOW_FROM: number = 620.0;
export const HILLS: number = 190.0;
export const MOUNTAINS: number = 1750.0;
export const LAKE: boolean = true;
export const NEEDLES: [Rgb, Rgb][] = [[[0.01, 0.026, 0.012], [0.04, 0.085, 0.03]], [[0.013, 0.03, 0.018], [0.055, 0.095, 0.04]]];
export const LEAVES: [Rgb, Rgb][] = [[[0.025, 0.05, 0.012], [0.12, 0.18, 0.04]], [[0.03, 0.055, 0.01], [0.16, 0.2, 0.045]]];
export const SPRUCES: number = 1.0;
export const BROADS: number = 0.8;
export const TREE_SNOW: number = 0.0;
export const WALLS: number[] = [0xf3ead8, 0xe9dcc2, 0xd9c7a8, 0xf6f2ea];
export const ROOFS: number[] = [0x8d4a34, 0x7a4030, 0x5d4640];
export const WINDOWS: number = 0.25;
export const BALLOONS: [number, number, number, number, number, number][] = [[-431, 189, 526, 10.9, 0x1d7fb8, 0xf2c230], [-4, 352, -596, 12.6, 0xe8532e, 0xff8a1f], [-654, 284, 348, 12.4, 0xc2185b, 0x1d7fb8], [-376, 371, 1580, 14.3, 0xf2c230, 0x2f9e77], [1169, 354, 814, 12.5, 0xc2185b, 0x2f9e77]];
export const BALLOON_GLOW: number = 0.05;
export const MILLS: boolean = false;
export const SEED: number = 239;
export const OPEN: number[] = [-0.982, 0.189];
export const LAKE_AT: number = 2.286;
export const VILLAGE_AT: number = 5.793;
