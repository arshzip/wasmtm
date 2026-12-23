/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const GRASS: Rgb[] = [[0.06, 0.13, 0.022], [0.14, 0.22, 0.045], [0.24, 0.25, 0.07]];
export const MOWN: number = 0.05;
export const FIELDS: number = 1.0;
export const CROPS: Rgb[] = [[0.62, 0.46, 0.1], [0.14, 0.26, 0.05], [0.6, 0.5, 0.06]];
export const WOOD: Rgb = [0.022, 0.045, 0.018];
export const SHORE: Rgb = [0.3, 0.26, 0.19];
export const ROCK: Rgb = [0.24, 0.22, 0.215];
export const SNOW_FROM: number = 2000.0;
export const HILLS: number = 150.0;
export const MOUNTAINS: number = 420.0;
export const LAKE: boolean = true;
export const NEEDLES: [Rgb, Rgb][] = [[[0.01, 0.026, 0.012], [0.04, 0.085, 0.03]], [[0.013, 0.03, 0.018], [0.055, 0.095, 0.04]]];
export const LEAVES: [Rgb, Rgb][] = [[[0.025, 0.05, 0.012], [0.12, 0.18, 0.04]], [[0.03, 0.055, 0.01], [0.16, 0.2, 0.045]]];
export const SPRUCES: number = 0.12;
export const BROADS: number = 1.7;
export const TREE_SNOW: number = 0.0;
export const WALLS: number[] = [0xf3ead8, 0xe9dcc2, 0xd9c7a8, 0xf6f2ea];
export const ROOFS: number[] = [0x8d4a34, 0x7a4030, 0x5d4640];
export const WINDOWS: number = 0.25;
export const BALLOONS: [number, number, number, number, number, number][] = [[1833, 378, 1243, 11.9, 0x2f9e77, 0xc2185b], [155, 234, -746, 12.7, 0xf2c230, 0xc2185b], [767, 296, 1971, 10.0, 0xf2c230, 0x2f9e77], [576, 373, -277, 11.6, 0x1d7fb8, 0xe8532e], [6, 291, -709, 10.9, 0x5b3fc4, 0x2f9e77], [-250, 184, 514, 10.4, 0x5b3fc4, 0x1d7fb8]];
export const BALLOON_GLOW: number = 0.05;
export const MILLS: boolean = true;
export const SEED: number = 447;
export const OPEN: number[] = [-0.935, -0.353];
export const LAKE_AT: number = 2.664;
export const VILLAGE_AT: number = 0.85;
