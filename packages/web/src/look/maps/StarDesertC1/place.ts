/* StarDesertC1: a desert of red rock, its roads and its rusty towers, in the evening. */
import type { Place } from '../../place';

export const place: Place = {
  id: 'stardesertc1',
  sun: { direction: [-0.9358, 0.32, -0.1476], color: [1, 0.645, 0.34], strength: 7.2 },
  sky: {
    zenith: [0.07, 0.175, 0.4],
    middle: [[0.25, 0.38, 0.58], [0.5, 0.37, 0.35]],
    horizon: [[0.66, 0.5, 0.4], [1.18, 0.5, 0.155]],
    glow: [[0.39, 0.15, 0.042], [1.32, 0.5775, 0.187]],
    cloud: { shade: [[0.33, 0.3, 0.31], [0.6, 0.34, 0.32]], bright: [[1.1, 0.6, 0.46], [2.1, 0.86, 0.3]], edge: [2.4, 1.05, 0.36], wisps: [[0.98, 0.76, 0.6], [1.6, 0.8, 0.38]], from: 0.45, to: 0.74 },
    below: [0.115, 0.125, 0.085],
    disk: [60, 34, 13],
    dome: [[0.11, 0.105, 0.075], [0.43, 0.43, 0.46], [0.3, 0.15, 0.04]],
  },
  haze: 0.0002100,
  post: { exposure: 0.92, gamma: 1.03, strength: 0.14, threshold: 1.15, saturation: 1.07, contrast: 1.06, vignette: 0.24 },
};
