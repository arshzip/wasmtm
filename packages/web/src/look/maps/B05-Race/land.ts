/* What the land is like (scenery.ts). Colours are light: red, green, blue, one being white. Angles go round the middle of the map. */
import type { Rgb } from '../../place';

export const LAWN: Rgb[] = [[0.03, 0.06, 0.024], [0.06, 0.1, 0.036]];
export const PAVING: Rgb = [0.09, 0.09, 0.1];
export const STREET_LIGHT: Rgb = [1.0, 0.62, 0.26];
export const DOWNTOWN: number[] = [4.612, 0.325, 2.586];
export const TALL: number = 270.0;
export const LIT: number = 0.24;
export const TOWER: Rgb[] = [[0.035, 0.04, 0.052], [0.055, 0.05, 0.052], [0.025, 0.032, 0.045]];
export const NEON: Rgb[] = [[0.06, 0.85, 1.0], [1.0, 0.12, 0.6], [1.0, 0.62, 0.1]];
export const LEAVES: [Rgb, Rgb][] = [[[0.01, 0.025, 0.01], [0.05, 0.09, 0.03]], [[0.012, 0.028, 0.016], [0.04, 0.085, 0.045]]];
export const SEED: number = 326;
