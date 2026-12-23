/* StarDesertC4: a desert of red rock, its roads and its rusty towers, in the morning. */
import type { Place } from '../../place';

export const place: Place = {
  id: 'stardesertc4',
  sun: { direction: [-0.8642, 0.46, -0.2037], color: [1, 0.83, 0.62], strength: 6.6 },
  sky: {
    zenith: [0.055, 0.17, 0.46],
    middle: [[0.2, 0.42, 0.78], [0.42, 0.5, 0.66]],
    horizon: [[0.62, 0.6, 0.62], [1.0, 0.79, 0.55]],
    glow: [[0.3, 0.2, 0.1], [1.1, 0.8, 0.45]],
    cloud: { shade: [[0.46, 0.47, 0.58], [0.66, 0.6, 0.6]], bright: [[1.35, 1.2, 1.08], [1.9, 1.5, 1.1]], edge: [1.2, 0.95, 0.65], wisps: [[0.95, 0.93, 0.95], [1.3, 1.12, 0.92]], from: 0.54, to: 0.82 },
    below: [0.16, 0.14, 0.1],
    disk: [70, 52, 32],
    dome: [[0.17, 0.14, 0.1], [0.34, 0.43, 0.62], [0.22, 0.15, 0.08]],
  },
  haze: 0.0001400,
  post: { exposure: 0.92, gamma: 1.03, strength: 0.1, threshold: 1.15, saturation: 1.07, contrast: 1.06, vignette: 0.24 },
};
