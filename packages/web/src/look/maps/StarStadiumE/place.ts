/* StarStadiumE: a grey world without air, a planet in its sky, under the stars. */
import type { Place } from '../../place';

export const place: Place = {
  id: 'starstadiume',
  sun: { direction: [-0.0639, 0.42, 0.9053], color: [1, 0.97, 0.92], strength: 7.4 },
  sky: {
    zenith: [0.0015, 0.002, 0.004],
    middle: [[0.0015, 0.002, 0.004], [0.003, 0.003, 0.005]],
    horizon: [[0.002, 0.003, 0.006], [0.005, 0.005, 0.008]],
    glow: [[0.002, 0.002, 0.003], [0.2, 0.19, 0.17]],
    cloud: { shade: [[0, 0, 0], [0, 0, 0]], bright: [[0, 0, 0], [0, 0, 0]], edge: [0, 0, 0], wisps: [[0, 0, 0], [0, 0, 0]], from: 2.0, to: 2.1 },
    below: [0.04, 0.04, 0.042],
    disk: [300, 290, 270],
    dome: [[0.05, 0.05, 0.052], [0.035, 0.045, 0.07], [0.03, 0.03, 0.03]],
    extra: /* glsl */ `
    /* stars, and a band of them */
    if (d.y > -0.02) {
      vec3 q = d * 210.0;
      vec3 cell = floor(q);
      float own = hash(cell.xy + cell.z * 37.0);
      float band = exp(-pow(dot(d, normalize(vec3(0.42, 0.35, 0.84))) / 0.24, 2.0));
      float star = smoothstep(0.42, 0.0, length(fract(q) - 0.5)) * step(0.985 - band * 0.02, own) * (0.3 + 1.6 * fract(own * 91.7));
      vec3 milk = vec3(0.10, 0.12, 0.20) * band * layers(d.xz * 5.0 + d.y * 3.0 + 9.0, 6) * 1.30;
      c += (star * mix(vec3(0.75, 0.86, 1.2), vec3(1.2, 0.95, 0.75), fract(own * 37.1)) * 1.50 + milk) * smoothstep(0.0, 0.22, d.y) * (1.0 - there);
    }
    {
      /* a planet with bands, clouds and a ring */
      vec3 at = normalize(vec3(-0.772, 0.344, -0.636));
      vec3 side = normalize(cross(at, vec3(0.25, 1.0, 0.1)));
      vec3 top = cross(side, at);
      vec2 p = vec2(dot(d, side), dot(d, top)) / (max(dot(d, at), 0.05) * 0.280);
      float r = length(p);
      vec3 sunward = normalize(vec3(dot(v2Sun, side), dot(v2Sun, top), 0.35));
      float z = sqrt(max(0.0, 1.0 - r * r));
      vec3 n = vec3(p, z);
      float lit = smoothstep(-0.12, 0.6, dot(n, sunward));
      float bands = layers(vec2(p.x * 0.8 / (z + 0.6), p.y * 5.0) + layers(p * 3.0 + 8.0, 4) * 0.8, 5);
      vec3 face = mix(vec3(0.420, 0.260, 0.120), vec3(0.880, 0.740, 0.520), smoothstep(0.3, 0.7, bands));
      face += vec3(0.25, 0.5, 1.0) * pow(1.0 - z, 3.0) * 0.5;
      float on = (1.0 - smoothstep(0.995, 1.005, r)) * step(0.0, dot(d, at));
      c = mix(c, face * (lit + 0.012), on);
      c += vec3(1.000, 0.760, 0.460) * exp(-max(r - 1.0, 0.0) * 9.0) * (1.0 - on) * step(0.0, dot(d, at)) * 0.22 * smoothstep(1.35, 0.95, r);
      vec2 q = vec2(p.x, p.y * 4.6 + p.x * 0.9);
      float ring = length(q);
      float there2 = smoothstep(1.35, 1.40, ring) * (1.0 - smoothstep(2.20, 2.28, ring)) * (0.35 + 0.65 * layers(vec2(ring * 14.0, 3.0), 3)) * step(0.0, dot(d, at));
      float front = step(0.0, -(p.y * 4.6 + p.x * 0.9)) + step(1.0, r);
      c = mix(c, vec3(0.860, 0.760, 0.600) * 0.9, there2 * min(front, 1.0) * 0.00);
    }
    `,
  },
  fill: [0.085, 0.086, 0.092],
  lamps: 2.2,
  haze: 0.0000015,
  post: { exposure: 0.86, gamma: 1.03, strength: 0.18, threshold: 1.0, saturation: 1.06, contrast: 1.1, vignette: 0.26 },
};
