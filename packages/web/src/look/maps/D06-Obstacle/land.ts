/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const GRASS: Rgb[] = [[0.6, 0.66, 0.76], [0.74, 0.79, 0.87], [0.66, 0.7, 0.78]];
export const MOWN: number = 0.03;
export const FIELDS: number = 0.0;
export const CROPS: Rgb[] = [[0.42, 0.33, 0.1], [0.16, 0.24, 0.05], [0.24, 0.15, 0.075]];
export const WOOD: Rgb = [0.06, 0.085, 0.1];
export const SHORE: Rgb = [0.62, 0.68, 0.76];
export const ROCK: Rgb = [0.2, 0.21, 0.235];
export const SNOW_FROM: number = -200.0;
export const HILLS: number = 190.0;
export const MOUNTAINS: number = 1750.0;
export const LAKE: boolean = true;
export const NEEDLES: [Rgb, Rgb][] = [[[0.01, 0.024, 0.018], [0.035, 0.07, 0.05]], [[0.012, 0.026, 0.022], [0.045, 0.08, 0.06]]];
export const LEAVES: [Rgb, Rgb][] = [[[0.1, 0.09, 0.085], [0.2, 0.18, 0.17]]];
export const SPRUCES: number = 1.25;
export const BROADS: number = 0.12;
export const TREE_SNOW: number = 0.85;
export const WALLS: number[] = [0x6e4a30, 0x7d5638, 0x5c3d28];
export const ROOFS: number[] = [0xe8eef6, 0xdfe7f2];
export const WINDOWS: number = 1.6;
export const BALLOONS: [number, number, number, number, number, number][] = [];
export const BALLOON_GLOW: number = 0.9;
export const MILLS: boolean = false;
export const SEED: number = 859;
export const OPEN: number[] = [-0.995, -0.103];
export const LAKE_AT: number = 2.672;
export const VILLAGE_AT: number = 0.046;
