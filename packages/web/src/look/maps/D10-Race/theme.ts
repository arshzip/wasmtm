/* The track's colours. They are light: red, green, blue, one being white. The glows are factors; 1 is a lamp by day. */
import type { Rgb } from '../../place';

/* asphalt and concrete: the darkest and the lightest */
export const ROAD: Rgb[] = [[0.075, 0.077, 0.085], [0.15, 0.152, 0.16]];
export const LINE: Rgb = [0.76, 0.76, 0.76];
/* the zones beside the road: the original's blue and white, no other colour near them */
export const KERB: Rgb[] = [[0.012, 0.11, 0.58], [0.8, 0.79, 0.77]];
/* the road's sides: below the light, and the striped one */
export const BARRIER: Rgb[] = [[0.0385, 0.0066, 0.0385], [0.0356, 0.5732, 0.7519]];
/* the great smooth shapes */
export const SHELL: Rgb = [0.72, 0.69, 0.66];
/* tall walls and undersides */
export const DARK: Rgb = [0.052, 0.055, 0.062];
/* blown-up walls, paving, trimmings */
export const ACCENT: Rgb = [1.0, 0.1062, 0.3204];
export const METAL: Rgb = [0.3, 0.31, 0.33];
/* lines of light, boards */
export const LIGHT: Rgb = [1.0, 0.3, 0.6];
/* turbo arrows, lamps */
export const LIGHT2: Rgb = [0.15, 0.85, 1.0];
/* dirt: dark, light, and where it is driven on */
export const EARTH: Rgb[] = [[0.12, 0.08, 0.055], [0.22, 0.155, 0.11], [0.38, 0.29, 0.21]];
/* what grows on dirt, and the blown-up plants */
export const PLANT: Rgb[] = [[0.06, 0.12, 0.03], [0.2, 0.27, 0.08]];
/* shallow and deep */
export const WATER: Rgb[] = [[0.08, 0.33, 0.34], [0.02, 0.085, 0.11]];
/* START, FINISH, CHECKPOINT, MULTILAP, TURBO, plain: the ground, the letters, the trimmings */
export const SIGNS: [string, string, string][] = [['#be185d', '#ffffff', '#ffffff'], ['#27272a', '#ffffff', '#ffffff'], ['#db2777', '#ffffff', '#ffffff'], ['#be185d', '#ffffff', '#ffffff'], ['#27272a', '#ffffff', '#ffffff'], ['#db2777', '#ffffff', '#ffffff']];
export const WET: boolean = false;
export const ROAD_GLOW: boolean = false;
export const SHELL_STRIPE: boolean = false;
export const BARRIER_GLOW: number = 1.875;
export const WALL_GLOW: number = 1.5;
export const INSIDE_GLOW: number = 1.9;
export const SCREEN_GLOW: number = 1.3;
export const TURBO_GLOW: number = 0.65;
export const SIGN_GLOW: number = 0.7;
export const LAMP_GLOW: number = 3.2;
export const EARTH_GROWN: number = 0.8;
