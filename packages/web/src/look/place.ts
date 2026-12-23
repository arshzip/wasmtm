/*
 * What the shared code must know of a map: its line, which way the light
 * falls and its colours, and how much room it takes.
 */
import type { PostSettings } from '../post';
import type { Line } from './line';

/** Light: red, green, blue, one being a white wall in the shade. */
export type Rgb = [number, number, number];

export interface Place {
  /* a short name, for the shaders' keys */
  id: string;
  /* for what needs it (ground-map.ts) */
  line?: Line;
  sun: { direction: [number, number, number]; color: Rgb; strength: number };
  /* all that stands still, and no more: its size is the shadow's sharpness. Or build() says so (StillShadow.box) */
  box?: { from: [number, number, number]; to: [number, number, number] };
  /* the square the road lies in (m), for its pictures from above: from (x and z), and its size, a multiple of 8 */
  area?: { from: number; size: number };
  sky: {
    zenith: Rgb;
    /* half way up: away from the sun, and by it */
    middle: [Rgb, Rgb];
    horizon: [Rgb, Rgb];
    /* the light round the sun: wide, and close */
    glow: [Rgb, Rgb];
    cloud: { shade: [Rgb, Rgb]; bright: [Rgb, Rgb]; edge: Rgb; wisps: [Rgb, Rgb]; from: number; to: number };
    /* below the horizon, for what reflects it */
    below: Rgb;
    disk: Rgb;
    /* the sky's light on rough things: from below, from above, and more from the sun's side */
    dome: [Rgb, Rgb, Rgb];
    /* GLSL that may change the sky's colour `c` in the direction `d`, after the clouds (`there`: how much of them): stars, a moon. Has `hash`, `layers` */
    extra?: string;
  };
  /* in the dark: light from everywhere, and how strong the car's lamps are on what is before it */
  fill?: Rgb;
  lamps?: number;
  /* how much the air hides: at a metre */
  haze: number;
  post: Partial<PostSettings>;
}

/** A colour or a place in GLSL. */
export const vec = (v: readonly number[]): string => `vec${v.length}(${v.map((x) => x.toFixed(5)).join(', ')})`;
