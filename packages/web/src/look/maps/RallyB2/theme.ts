/* The colours. They are light: red, green, blue, one being white. Glows are factors; 1 is a lamp by day. */
import type { Rgb } from '../../place';

/* asphalt: dark and light; the lines */
export const ROAD: Rgb[] = [[0.08, 0.08, 0.078], [0.16, 0.158, 0.15]];
export const LINE: Rgb = [0.8, 0.8, 0.78];
/* grass: dark, light, and dry; dirt roads */
export const LAND: Rgb[] = [[0.045, 0.09, 0.02], [0.12, 0.2, 0.04], [0.3, 0.28, 0.1]];
export const DIRT: Rgb[] = [[0.2, 0.08, 0.04], [0.34, 0.17, 0.08]];
/* wheat and straw */
export const WHEAT: Rgb[] = [[0.42, 0.28, 0.09], [0.66, 0.5, 0.2]];
/* old stone, and moss on it */
export const STONE: Rgb[] = [[0.42, 0.4, 0.34], [0.62, 0.58, 0.5]];
export const MOSS: Rgb = [0.1, 0.16, 0.04];
/* the houses: plaster, timber, slates */
export const PLASTER: Rgb = [0.78, 0.74, 0.66];
export const TIMBER: Rgb = [0.07, 0.045, 0.03];
export const SLATE: Rgb = [0.09, 0.1, 0.12];
export const WOOD: Rgb[] = [[0.16, 0.11, 0.07], [0.36, 0.28, 0.2]];
export const STEEL: Rgb = [0.3, 0.31, 0.32];
export const CONCRETE: Rgb = [0.5, 0.49, 0.47];
export const ACCENT: Rgb = [0.95, 0.42, 0.05];
export const LEAVES: [Rgb, Rgb][] = [[[0.025, 0.06, 0.015], [0.09, 0.16, 0.03]], [[0.04, 0.07, 0.02], [0.13, 0.19, 0.05]], [[0.05, 0.06, 0.02], [0.18, 0.18, 0.06]]];
export const BARK: Rgb = [0.1, 0.08, 0.06];
export const WATER: Rgb[] = [[0.04, 0.16, 0.12], [0.01, 0.04, 0.05]];
export const SIGNS: [string, string, string][] = [['#1e7d32', '#ffffff', '#ffd23f'], ['#b71c1c', '#ffffff', '#ffd23f'], ['#1565c0', '#ffffff', '#ffd23f'], ['#4a148c', '#ffffff', '#ffd23f'], ['#e65100', '#ffffff', '#ffd23f'], ['#263238', '#ffffff', '#ffd23f']];
export const WET: boolean = false;
export const SIGN_GLOW: number = 0.25;
export const LAMP_GLOW: number = 1.8;
