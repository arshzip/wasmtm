/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const HILLS: number = 240.0;
export const ASH: Rgb[] = [[0.022, 0.02, 0.021], [0.06, 0.052, 0.05]];
export const MOSS: Rgb = [0.05, 0.07, 0.022];
export const LAVA: Rgb = [1.0, 0.2, 0.022];
export const SMOKE: Rgb = [0.09, 0.075, 0.075];
export const WIND: number[] = [0.8, 0.6];
export const SEED: number = 291;
export const PEAK_AT: number = 0.068;
