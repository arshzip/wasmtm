/* The track's colours. They are light: red, green, blue, one being white. The glows are factors; 1 is a lamp by day. */
import type { Rgb } from '../../place';

/* asphalt and concrete: the darkest and the lightest */
export const ROAD: Rgb[] = [[0.075, 0.077, 0.085], [0.15, 0.152, 0.16]];
export const LINE: Rgb = [0.76, 0.76, 0.76];
/* the zones beside the road: the original's blue and white, no other colour near them */
export const KERB: Rgb[] = [[0.012, 0.11, 0.58], [0.8, 0.79, 0.77]];
/* the road's sides: below the light, and the striped one */
export const BARRIER: Rgb[] = [[0.005, 0.006, 0.0084], [0.82, 0.82, 0.82]];
/* the great smooth shapes */
export const SHELL: Rgb = [0.82, 0.8, 0.77];
/* tall walls and undersides */
export const DARK: Rgb = [0.3, 0.3, 0.295];
/* blown-up walls, paving, trimmings */
export const ACCENT: Rgb = [0.0189, 0.022, 0.029];
export const METAL: Rgb = [0.3, 0.31, 0.33];
/* lines of light, boards */
export const LIGHT: Rgb = [0.8, 0.9, 1.0];
/* turbo arrows, lamps */
export const LIGHT2: Rgb = [1.0, 0.25, 0.08];
/* dirt: dark, light, and where it is driven on */
export const EARTH: Rgb[] = [[0.5, 0.44, 0.36], [0.68, 0.62, 0.53], [0.8, 0.75, 0.67]];
/* what grows on dirt, and the blown-up plants */
export const PLANT: Rgb[] = [[0.08, 0.11, 0.04], [0.26, 0.28, 0.11]];
/* shallow and deep */
export const WATER: Rgb[] = [[0.07, 0.46, 0.5], [0.012, 0.11, 0.16]];
/* START, FINISH, CHECKPOINT, MULTILAP, TURBO, plain: the ground, the letters, the trimmings */
export const SIGNS: [string, string, string][] = [['#16181c', '#ffffff', '#f4f4f5'], ['#3f3f46', '#ffffff', '#f4f4f5'], ['#27272a', '#ffffff', '#f4f4f5'], ['#16181c', '#ffffff', '#f4f4f5'], ['#3f3f46', '#ffffff', '#f4f4f5'], ['#27272a', '#ffffff', '#f4f4f5']];
export const WET: boolean = false;
export const ROAD_GLOW: boolean = false;
export const SHELL_STRIPE: boolean = false;
export const BARRIER_GLOW: number = 0.75;
export const WALL_GLOW: number = 0;
export const INSIDE_GLOW: number = 0.95;
export const SCREEN_GLOW: number = 0.9;
export const TURBO_GLOW: number = 1.5;
export const SIGN_GLOW: number = 0.16;
export const LAMP_GLOW: number = 1.8;
export const EARTH_GROWN: number = 0.15;
