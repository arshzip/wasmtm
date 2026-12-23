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
export const BALLOONS: [number, number, number, number, number, number][] = [[-242, 300, 1805, 13.6, 0x5b3fc4, 0xe8532e], [1176, 362, 1365, 13.1, 0x1d7fb8, 0xff8a1f], [1280, 160, -389, 14.4, 0xe8532e, 0xff8a1f], [-762, 346, 197, 15.9, 0xff8a1f, 0xf2c230], [-409, 363, 651, 12.9, 0x1d7fb8, 0x5b3fc4]];
export const BALLOON_GLOW: number = 0.05;
export const MILLS: boolean = false;
export const SEED: number = 427;
export const OPEN: number[] = [0.946, 0.324];
export const LAKE_AT: number = 1.166;
export const VILLAGE_AT: number = 3.105;
