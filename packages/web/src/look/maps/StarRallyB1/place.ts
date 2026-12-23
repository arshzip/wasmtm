/* StarRallyB1: a countryside of woods, farms and castles, in the morning mist. */
import type { Place } from '../../place';

export const place: Place = {
  id: 'starrallyb1',
  sun: { direction: [-0.9469, 0.3, 0.1161], color: [1, 0.87, 0.72], strength: 4.6 },
  sky: {
    zenith: [0.28, 0.4, 0.58],
    middle: [[0.5, 0.58, 0.68], [0.72, 0.66, 0.62]],
    horizon: [[0.74, 0.75, 0.77], [1.1, 0.92, 0.72]],
    glow: [[0.3, 0.22, 0.14], [0.9, 0.66, 0.4]],
    cloud: { shade: [[0.55, 0.57, 0.63], [0.72, 0.66, 0.62]], bright: [[1.0, 0.96, 0.92], [1.5, 1.2, 0.9]], edge: [1.0, 0.8, 0.55], wisps: [[0.85, 0.86, 0.9], [1.1, 0.98, 0.85]], from: 0.4, to: 0.8 },
    below: [0.2, 0.2, 0.18],
    disk: [20, 15, 9],
    dome: [[0.2, 0.2, 0.18], [0.5, 0.55, 0.64], [0.2, 0.14, 0.08]],
  },
  haze: 0.0007200,
  post: { exposure: 0.98, gamma: 1.03, strength: 0.12, threshold: 1.15, saturation: 1.0, contrast: 1.08, vignette: 0.24 },
};
