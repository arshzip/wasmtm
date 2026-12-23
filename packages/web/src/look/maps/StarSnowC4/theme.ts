/* The colours. They are light: red, green, blue, one being white. Glows are factors; 1 is a lamp by day. */
import type { Rgb } from '../../place';

/* asphalt: dark and light; the lines */
export const ROAD: Rgb[] = [[0.075, 0.075, 0.08], [0.15, 0.15, 0.155]];
export const LINE: Rgb = [0.8, 0.8, 0.8];
/* snow: in the shade's blue, and lit; ice; rock and earth showing through */
export const SNOW: Rgb[] = [[0.62, 0.68, 0.78], [0.86, 0.88, 0.92]];
export const ICE: Rgb = [0.3, 0.42, 0.52];
export const EARTH: Rgb[] = [[0.12, 0.1, 0.08], [0.24, 0.22, 0.17]];
/* the wall's stone */
export const STONE: Rgb[] = [[0.3, 0.3, 0.3], [0.46, 0.45, 0.43]];
/* the temples: lacquer, plaster, roof */
export const LACQUER: Rgb = [0.42, 0.045, 0.03];
export const PLASTER: Rgb = [0.78, 0.76, 0.72];
export const ROOF: Rgb = [0.1, 0.12, 0.11];
export const WOOD: Rgb[] = [[0.2, 0.09, 0.03], [0.46, 0.24, 0.09]];
export const STEEL: Rgb = [0.3, 0.31, 0.33];
export const CONCRETE: Rgb = [0.5, 0.5, 0.5];
export const ACCENT: Rgb = [1.0, 0.75, 0.05];
export const LEAVES: [Rgb, Rgb][] = [[[0.015, 0.045, 0.03], [0.05, 0.11, 0.06]], [[0.02, 0.05, 0.035], [0.07, 0.13, 0.07]]];
export const BARK: Rgb = [0.1, 0.07, 0.05];
export const WATER: Rgb[] = [[0.05, 0.2, 0.26], [0.01, 0.05, 0.08]];
export const SIGNS: [string, string, string][] = [['#5d2a0c', '#f3e3c3', '#c9a227'], ['#5d2a0c', '#f3e3c3', '#c9a227'], ['#5d2a0c', '#f3e3c3', '#c9a227'], ['#5d2a0c', '#f3e3c3', '#c9a227'], ['#5d2a0c', '#f3e3c3', '#c9a227'], ['#5d2a0c', '#f3e3c3', '#c9a227']];
export const WET: boolean = false;
export const SIGN_GLOW: number = 0.12;
export const LAMP_GLOW: number = 2.2;
