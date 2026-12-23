/* StarDesertC5: a desert of red rock, its roads and its rusty towers, at night. */
import type { Place } from '../../place';

export const place: Place = {
  id: 'stardesertc5',
  sun: { direction: [-0.1609, 0.62, -0.7679], color: [0.62, 0.76, 1], strength: 2.5 },
  sky: {
    zenith: [0.004, 0.008, 0.024],
    middle: [[0.01, 0.018, 0.048], [0.016, 0.026, 0.062]],
    horizon: [[0.026, 0.036, 0.08], [0.05, 0.055, 0.095]],
    glow: [[0.01, 0.014, 0.024], [0.03, 0.04, 0.06]],
    cloud: { shade: [[0.014, 0.018, 0.036], [0.02, 0.026, 0.046]], bright: [[0.05, 0.062, 0.1], [0.1, 0.12, 0.17]], edge: [0.06, 0.07, 0.1], wisps: [[0.03, 0.04, 0.07], [0.05, 0.06, 0.1]], from: 0.52, to: 0.82 },
    below: [0.012, 0.014, 0.022],
    disk: [0, 0, 0],
    dome: [[0.022, 0.026, 0.04], [0.085, 0.115, 0.2], [0.02, 0.026, 0.04]],
    extra: /* glsl */ `
    /* stars, and a band of them */
    if (d.y > -0.02) {
      vec3 q = d * 210.0;
      vec3 cell = floor(q);
      float own = hash(cell.xy + cell.z * 37.0);
      float band = exp(-pow(dot(d, normalize(vec3(0.42, 0.35, 0.84))) / 0.24, 2.0));
      float star = smoothstep(0.42, 0.0, length(fract(q) - 0.5)) * step(0.985 - band * 0.02, own) * (0.3 + 1.6 * fract(own * 91.7));
      vec3 milk = vec3(0.10, 0.12, 0.20) * band * layers(d.xz * 5.0 + d.y * 3.0 + 9.0, 6) * 1.00;
      c += (star * mix(vec3(0.75, 0.86, 1.2), vec3(1.2, 0.95, 0.75), fract(own * 37.1)) * 1.00 + milk) * smoothstep(0.0, 0.22, d.y) * (1.0 - there);
    }
    {
      vec3 at = normalize(vec3(-0.161, 0.384, -0.768));
      float far = acos(clamp(dot(d, at), -1.0, 1.0));
      float disk = 1.0 - smoothstep(0.0320, 0.0320 * 1.04, far);
      vec3 side = normalize(cross(at, vec3(0.0, 1.0, 0.0)));
      vec2 p = vec2(dot(d, side), dot(d, cross(side, at))) / 0.0320;
      float round2 = sqrt(max(0.0, 1.0 - dot(p, p)));
      float lit = smoothstep(-0.05, 0.35, dot(normalize(vec3(p, round2)), normalize(vec3(0.80, 0.35, 0.65))));
      vec3 face = vec3(0.920, 0.950, 1.000) * (0.62 + 0.55 * layers(p * 2.3 + 4.0, 6));
      c = mix(c, face * lit * 1.50, disk * (1.0 - there * 0.8));
      c += vec3(0.920, 0.950, 1.000) * exp(-far * 9.0) * 0.12 * 1.50 * (1.0 - there * 0.5);
    }
    `,
  },
  fill: [0.1, 0.115, 0.155],
  lamps: 3.0,
  haze: 0.0001300,
  post: { exposure: 1.18, gamma: 1.03, strength: 0.26, threshold: 0.85, saturation: 1.1, contrast: 1.04, vignette: 0.3 },
};
