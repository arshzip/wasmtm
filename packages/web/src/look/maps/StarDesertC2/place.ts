/* StarDesertC2: a desert of red rock, its roads and its rusty towers, before a storm. */
import type { Place } from '../../place';

export const place: Place = {
  id: 'stardesertc2',
  sun: { direction: [-0.8042, 0.36, 0.473], color: [0.82, 0.9, 1], strength: 3.2 },
  sky: {
    zenith: [0.12, 0.17, 0.24],
    middle: [[0.22, 0.28, 0.35], [0.32, 0.36, 0.41]],
    horizon: [[0.38, 0.44, 0.5], [0.62, 0.66, 0.66]],
    glow: [[0.08, 0.09, 0.1], [0.3, 0.32, 0.32]],
    cloud: { shade: [[0.12, 0.15, 0.2], [0.2, 0.23, 0.28]], bright: [[0.42, 0.47, 0.54], [0.8, 0.84, 0.86]], edge: [0.4, 0.42, 0.42], wisps: [[0.35, 0.4, 0.46], [0.5, 0.55, 0.6]], from: 0.3, to: 0.66 },
    below: [0.1, 0.12, 0.13],
    disk: [4, 4, 4],
    dome: [[0.1, 0.12, 0.13], [0.34, 0.41, 0.5], [0.06, 0.07, 0.08]],
  },
  haze: 0.0005000,
  post: { exposure: 1.05, gamma: 1.03, strength: 0.14, threshold: 1.15, saturation: 1.02, contrast: 1.12, vignette: 0.3 },
};
