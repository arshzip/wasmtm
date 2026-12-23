/* The colours. They are light: red, green, blue, one being white. Glows are factors; 1 is a lamp by day. */
import type { Rgb } from '../../place';

/* asphalt: dark and light; the lines */
export const ROAD: Rgb[] = [[0.06, 0.062, 0.068], [0.13, 0.135, 0.14]];
export const LINE: Rgb = [0.82, 0.82, 0.8];
export const YELLOW: Rgb = [0.9, 0.62, 0.05];
/* grass: dark, light, dry; beach sand; cliffs */
export const LAND: Rgb[] = [[0.03, 0.09, 0.02], [0.1, 0.22, 0.04], [0.26, 0.26, 0.08]];
/* buildings: walls, glass, frames */
export const WALLS: Rgb[] = [[0.7, 0.69, 0.66], [0.5, 0.5, 0.5], [0.66, 0.56, 0.46]];
export const GLASS: Rgb = [0.03, 0.06, 0.1];
/* containers */
export const BOXES: Rgb[] = [[0.5, 0.06, 0.04], [0.04, 0.2, 0.45], [0.06, 0.3, 0.12], [0.6, 0.35, 0.04], [0.6, 0.6, 0.58]];
export const FRAME: Rgb = [0.1, 0.11, 0.12];
export const PAINT: Rgb = [0.42, 0.045, 0.03];
/* metal decks and steel */
export const PLATE: Rgb = [0.4, 0.41, 0.42];
export const STEEL: Rgb = [0.42, 0.44, 0.46];
export const TRUSS: Rgb = [0.9, 0.36, 0.05];
export const CONCRETE: Rgb = [0.52, 0.51, 0.49];
export const HULL: Rgb = [0.85, 0.85, 0.84];
export const ACCENT: Rgb = [1.0, 0.7, 0.05];
export const LEAVES: [Rgb, Rgb][] = [[[0.025, 0.06, 0.02], [0.09, 0.18, 0.04]], [[0.03, 0.07, 0.025], [0.12, 0.2, 0.05]]];
export const BARK: Rgb = [0.14, 0.1, 0.07];
export const WATER: Rgb[] = [[0.03, 0.18, 0.22], [0.004, 0.035, 0.07]];
export const SEABED: Rgb = [0.2, 0.26, 0.22];
export const SIGNS: [string, string, string][] = [['#0d47a1', '#ffffff', '#ffc107'], ['#b71c1c', '#ffffff', '#ffc107'], ['#0d47a1', '#ffffff', '#ffc107'], ['#4a148c', '#ffffff', '#ffc107'], ['#e65100', '#ffffff', '#ffc107'], ['#263238', '#ffffff', '#ffc107']];
export const WET: boolean = false;
export const SIGN_GLOW: number = 0.2;
export const LAMP_GLOW: number = 1.8;
export const WINDOW_GLOW: number = 0.8;
