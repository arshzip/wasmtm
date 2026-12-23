/* The track's colours. They are light: red, green, blue, one being white. The glows are factors; 1 is a lamp by day. */
import type { Rgb } from '../../place';

/* asphalt and concrete: the darkest and the lightest */
export const ROAD: Rgb[] = [[0.075, 0.077, 0.085], [0.15, 0.152, 0.16]];
export const LINE: Rgb = [0.76, 0.76, 0.76];
/* the zones beside the road: the original's blue and white, no other colour near them */
export const KERB: Rgb[] = [[0.012, 0.11, 0.58], [0.8, 0.79, 0.77]];
/* the road's sides: below the light, and the striped one */
export const BARRIER: Rgb[] = [[0.0037, 0.0078, 0.0055], [0.3889, 0.7667, 0.0231]];
/* the great smooth shapes */
export const SHELL: Rgb = [0.2, 0.19, 0.19];
/* tall walls and undersides */
export const DARK: Rgb = [0.052, 0.055, 0.062];
/* blown-up walls, paving, trimmings */
export const ACCENT: Rgb = [0.2674, 0.5668, 0.0041];
export const METAL: Rgb = [0.3, 0.31, 0.33];
/* lines of light, boards */
export const LIGHT: Rgb = [0.55, 1.0, 0.08];
/* turbo arrows, lamps */
export const LIGHT2: Rgb = [0.1, 0.8, 1.0];
/* dirt: dark, light, and where it is driven on */
export const EARTH: Rgb[] = [[0.05, 0.04, 0.037], [0.115, 0.088, 0.077], [0.25, 0.19, 0.16]];
/* what grows on dirt, and the blown-up plants */
export const PLANT: Rgb[] = [[0.04, 0.055, 0.02], [0.1, 0.12, 0.045]];
/* shallow and deep */
export const WATER: Rgb[] = [[0.03, 0.17, 0.17], [0.008, 0.035, 0.045]];
/* START, FINISH, CHECKPOINT, MULTILAP, TURBO, plain: the ground, the letters, the trimmings */
export const SIGNS: [string, string, string][] = [['#1a2e05', '#ffffff', '#d9f99d'], ['#3f6212', '#ffffff', '#d9f99d'], ['#365314', '#ffffff', '#d9f99d'], ['#1a2e05', '#ffffff', '#d9f99d'], ['#3f6212', '#ffffff', '#d9f99d'], ['#365314', '#ffffff', '#d9f99d']];
export const WET: boolean = false;
export const ROAD_GLOW: boolean = true;
export const SHELL_STRIPE: boolean = true;
export const BARRIER_GLOW: number = 1.875;
export const WALL_GLOW: number = 1.5;
export const INSIDE_GLOW: number = 1.9;
export const SCREEN_GLOW: number = 1.3;
export const TURBO_GLOW: number = 0.65;
export const SIGN_GLOW: number = 0.7;
export const LAMP_GLOW: number = 3.2;
export const EARTH_GROWN: number = 0.3;
