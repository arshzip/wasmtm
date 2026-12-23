/* The paints of the game's own car. Colours as light (linear); the first is the standard one. */
type Rgb = [number, number, number];

export interface Livery {
  base: Rgb;
  /* the drawing's first colour, and the tyres' bands */
  trim: Rgb;
  /* its second */
  extra: Rgb;
  /* below, and the fin */
  low: Rgb;
  number: Rgb;
  /* which drawing (car.ts, v2Drawing) */
  style: number;
  /* how much metal is in it, how rough it is under its lacquer, how much lacquer (0: matt) */
  finish: Rgb;
}

const BLACK: Rgb = [0.014, 0.016, 0.02];
const WHITE: Rgb = [0.8, 0.79, 0.77];
const PEARL: Rgb = [0.42, 0.3, 1];
const CANDY: Rgb = [0.75, 0.26, 1];
const GLOSS: Rgb = [0.08, 0.35, 1];

export const LIVERIES: Record<string, Livery> = {
  /* tongues of coral that run back from the nose */
  '': { base: WHITE, trim: [0.83, 0.05, 0.015], extra: [1, 0.36, 0.02], low: BLACK, number: WHITE, style: 0, finish: PEARL },
  /* a night sky, and a line of light along it */
  Midnight: { base: [0.006, 0.02, 0.11], trim: [0.02, 0.62, 0.85], extra: [0.16, 0.03, 0.34], low: BLACK, number: WHITE, style: 1, finish: CANDY },
  /* bars that close up towards the back */
  Papaya: { base: [0.95, 0.19, 0.008], trim: [0.012, 0.07, 0.36], extra: WHITE, low: BLACK, number: WHITE, style: 2, finish: GLOSS },
  /* an old racer: a cream band and disc, gold lines */
  Evergreen: { base: [0.002, 0.085, 0.022], trim: [0.72, 0.42, 0.08], extra: [0.72, 0.66, 0.5], low: [0.008, 0.014, 0.011], number: [0.008, 0.014, 0.011], style: 3, finish: [0.3, 0.3, 1] },
  /* cut like a stone */
  Crimson: { base: [0.42, 0.003, 0.008], trim: WHITE, extra: [0.9, 0.03, 0.02], low: BLACK, number: WHITE, style: 4, finish: CANDY },
  /* waves */
  Lagoon: { base: [0.12, 0.55, 0.62], trim: [0.95, 0.2, 0.05], extra: [0.008, 0.07, 0.17], low: [0.008, 0.025, 0.06], number: [0.008, 0.05, 0.13], style: 5, finish: PEARL },
  /* rays from the driver's seat */
  Sunburst: { base: [0.95, 0.5, 0.006], trim: BLACK, extra: [0.95, 0.2, 0.006], low: BLACK, number: BLACK, style: 6, finish: GLOSS },
  /* a map's height lines on matt black */
  Acid: { base: [0.012, 0.013, 0.016], trim: [0.4, 0.9, 0.012], extra: [0.03, 0.075, 0.008], low: BLACK, number: [0.4, 0.9, 0.012], style: 7, finish: [0, 0.62, 0.12] },
  /* violet from one side, rose or teal from another */
  Ultraviolet: { base: [0.12, 0.012, 0.42], trim: [0.95, 0.06, 0.4], extra: [0.01, 0.42, 0.5], low: BLACK, number: WHITE, style: 8, finish: [0.85, 0.24, 1] },
  /* petals in the wind */
  Blossom: { base: [0.86, 0.62, 0.62], trim: [0.85, 0.12, 0.24], extra: [0.95, 0.36, 0.44], low: [0.1, 0.012, 0.035], number: [0.42, 0.02, 0.07], style: 9, finish: PEARL },
  /* broken ice */
  Glacier: { base: [0.6, 0.76, 0.86], trim: [0.012, 0.16, 0.6], extra: [0.12, 0.5, 0.78], low: [0.012, 0.03, 0.09], number: [0.008, 0.03, 0.2], style: 10, finish: PEARL },
  /* three ribbons */
  Saffron: { base: WHITE, trim: [0.95, 0.2, 0.01], extra: [0.004, 0.19, 0.035], low: [0.008, 0.018, 0.08], number: [0.008, 0.018, 0.12], style: 11, finish: PEARL },
};
