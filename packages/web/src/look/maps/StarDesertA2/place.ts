/* StarDesertA2: a desert of red rock, its roads and its rusty towers, at noon. */
import type { Place } from '../../place';

export const place: Place = {
  id: 'stardeserta2',
  sun: { direction: [-0.2475, 0.78, -0.5748], color: [1, 0.94, 0.84], strength: 6.0 },
  sky: {
    zenith: [0.035, 0.15, 0.5],
    middle: [[0.14, 0.4, 0.88], [0.24, 0.46, 0.86]],
    horizon: [[0.5, 0.68, 0.9], [0.66, 0.76, 0.88]],
    glow: [[0.1, 0.1, 0.08], [0.5, 0.45, 0.34]],
    cloud: { shade: [[0.6, 0.66, 0.78], [0.7, 0.72, 0.78]], bright: [[1.7, 1.68, 1.62], [2.0, 1.9, 1.75]], edge: [0.7, 0.65, 0.55], wisps: [[1.2, 1.25, 1.3], [1.4, 1.36, 1.3]], from: 0.5, to: 0.78 },
    below: [0.16, 0.17, 0.12],
    disk: [80, 74, 60],
    dome: [[0.17, 0.17, 0.12], [0.34, 0.47, 0.72], [0.1, 0.09, 0.06]],
  },
  haze: 0.0001000,
  post: { exposure: 0.86, gamma: 1.03, strength: 0.08, threshold: 1.15, saturation: 1.1, contrast: 1.08, vignette: 0.24 },
};
