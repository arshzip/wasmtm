/* The colours. They are light: red, green, blue, one being white. Glows are factors; 1 is a lamp by day. */
import type { Rgb } from '../../place';

/* asphalt: dark and light; the lines */
export const ROAD: Rgb[] = [[0.07, 0.068, 0.066], [0.15, 0.145, 0.14]];
export const LINE: Rgb = [0.8, 0.79, 0.76];
/* the dry land: dirt, dry grass, green scrub */
export const LAND: Rgb[] = [[0.26, 0.15, 0.08], [0.46, 0.34, 0.17], [0.12, 0.16, 0.05]];
/* old stone walls, and the mortar */
export const STONE: Rgb[] = [[0.5, 0.44, 0.36], [0.68, 0.62, 0.52]];
/* the villages: plaster, shutters, roof tiles */
export const PLASTER: Rgb[] = [[0.74, 0.62, 0.44], [0.86, 0.8, 0.68], [0.7, 0.42, 0.28]];
export const SHUTTERS: Rgb = [0.42, 0.045, 0.03];
export const TILES: Rgb = [0.46, 0.16, 0.07];
export const CONCRETE: Rgb = [0.5, 0.49, 0.47];
export const STEEL: Rgb = [0.42, 0.44, 0.46];
export const HULL: Rgb = [0.82, 0.82, 0.8];
export const DECK: Rgb = [0.42, 0.26, 0.13];
export const ACCENT: Rgb = [0.95, 0.42, 0.05];
/* trees: dark and light leaves, a few kinds; their bark */
export const LEAVES: [Rgb, Rgb][] = [[[0.03, 0.07, 0.02], [0.11, 0.17, 0.04]], [[0.04, 0.08, 0.03], [0.15, 0.2, 0.07]], [[0.06, 0.08, 0.03], [0.2, 0.22, 0.08]]];
export const BARK: Rgb = [0.12, 0.08, 0.05];
/* shallow and deep, and the sea's floor */
export const WATER: Rgb[] = [[0.03, 0.3, 0.34], [0.005, 0.05, 0.11]];
export const SEABED: Rgb = [0.3, 0.32, 0.22];
/* boards: START, FINISH, CHECKPOINT, MULTILAP, TURBO, plain: ground, letters, trimmings */
export const SIGNS: [string, string, string][] = [['#14325c', '#ffffff', '#ffb000'], ['#14325c', '#ffffff', '#ffb000'], ['#14325c', '#ffffff', '#ffb000'], ['#14325c', '#ffffff', '#ffb000'], ['#111111', '#ffb000', '#ffb000'], ['#14325c', '#ffffff', '#ffb000']];
export const WET: boolean = false;
export const SIGN_GLOW: number = 0.16;
export const LAMP_GLOW: number = 1.8;
export const WINDOW_GLOW: number = 0.0;
