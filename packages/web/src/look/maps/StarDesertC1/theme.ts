/* The colours. They are light: red, green, blue, one being white. Glows are factors; 1 is a lamp by day. */
import type { Rgb } from '../../place';

/* asphalt: dark and light; the lines: white and yellow */
export const ROAD: Rgb[] = [[0.085, 0.08, 0.075], [0.17, 0.16, 0.15]];
export const LINE: Rgb = [0.78, 0.77, 0.74];
export const YELLOW: Rgb = [0.85, 0.56, 0.08];
/* sand: dark, light, blown */
export const SAND: Rgb[] = [[0.34, 0.15, 0.06], [0.54, 0.28, 0.12], [0.66, 0.42, 0.22]];
/* rock in layers: three of them */
export const ROCK: Rgb[] = [[0.3, 0.1, 0.04], [0.5, 0.22, 0.09], [0.64, 0.4, 0.22]];
export const CONCRETE: Rgb = [0.5, 0.48, 0.45];
export const STEEL: Rgb = [0.42, 0.44, 0.46];
/* the bridges' paint, and the trimmings */
export const PAINT: Rgb = [0.42, 0.045, 0.03];
export const ACCENT: Rgb = [0.95, 0.55, 0.05];
/* rusty things: rust, old teal paint, green containers */
export const RUST: Rgb[] = [[0.36, 0.12, 0.04], [0.08, 0.26, 0.27], [0.05, 0.22, 0.12]];
export const PLANT: Rgb[] = [[0.12, 0.13, 0.03], [0.32, 0.3, 0.08]];
export const CACTUS: Rgb[] = [[0.06, 0.12, 0.04], [0.16, 0.26, 0.08]];
export const WOOD: Rgb[] = [[0.2, 0.12, 0.06], [0.42, 0.3, 0.18]];
/* shallow and deep */
export const WATER: Rgb[] = [[0.06, 0.3, 0.3], [0.012, 0.07, 0.09]];
/* boards: START, FINISH, CHECKPOINT, MULTILAP, TURBO, plain: ground, letters, trimmings */
export const SIGNS: [string, string, string][] = [['#1f5fbf', '#ffffff', '#ffd23f'], ['#e3a21a', '#1b1b1b', '#1b1b1b'], ['#1d7a46', '#ffffff', '#ffd23f'], ['#7a2fbf', '#ffffff', '#ffd23f'], ['#e3a21a', '#1b1b1b', '#1b1b1b'], ['#2b2b2b', '#ffffff', '#ffd23f']];
export const WET: boolean = false;
export const SIGN_GLOW: number = 0.16;
export const LAMP_GLOW: number = 1.8;
export const TURBO_GLOW: number = 1.0;
