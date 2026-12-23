/*
 * Heaped clouds with a body: a layer of them marched through once, as the sky
 * is painted (light.ts makeSky), so a frame pays nothing for them. Their
 * colours, and how much of the sky they cover, are each map's (place.ts).
 */
import * as THREE from 'three';
import { vec, type Place } from './place';

const SIZE = 64;
let picture: THREE.Data3DTexture | null = null;

const whole = (x: number, y: number, z: number, seed: number): number => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683) + Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Tiling noise in space: broad and soft in red, heaps of balls (1 in a ball's middle) in green. Made once, for all maps. */
export function heapsPicture(): THREE.Data3DTexture {
  if (picture) return picture;
  const soft = new Float32Array(SIZE ** 3);
  const balls = new Float32Array(SIZE ** 3);
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  for (const [cells, weight, seed] of [[4, 0.55, 1], [8, 0.28, 2], [16, 0.17, 3]]) {
    /* (cells: a power of two) */
    /* the corners' values, and a point in each cell (x, y, z) */
    const values = new Float32Array(cells ** 3);
    const points = new Float32Array(cells ** 3 * 3);
    for (let z = 0, o = 0; z < cells; z++)
      for (let y = 0; y < cells; y++)
        for (let x = 0; x < cells; x++, o++) {
          values[o] = whole(x, y, z, seed);
          for (let k = 0; k < 3; k++) points[o * 3 + k] = whole(x, y, z, seed * 10 + k);
        }
    /* (a quarter of a million times eight: no arrays made in here) */
    const last = cells - 1;
    for (let z = 0, o = 0; z < SIZE; z++) {
      const pz = (z / SIZE) * cells;
      const iz = Math.floor(pz);
      const w = ease(pz - iz);
      const sz = pz - iz > 0.5 ? 1 : -1;
      for (let y = 0; y < SIZE; y++) {
        const py = (y / SIZE) * cells;
        const iy = Math.floor(py);
        const v = ease(py - iy);
        const sy = py - iy > 0.5 ? 1 : -1;
        for (let x = 0; x < SIZE; x++, o++) {
          const px = (x / SIZE) * cells;
          const ix = Math.floor(px);
          const u = ease(px - ix);
          const sx = px - ix > 0.5 ? 1 : -1;
          let sum = 0;
          let near = 9;
          for (let k = 0; k < 2; k++)
            for (let j = 0; j < 2; j++)
              for (let i = 0; i < 2; i++) {
                sum += values[(((iz + k) & last) * cells + ((iy + j) & last)) * cells + ((ix + i) & last)] * (i ? u : 1 - u) * (j ? v : 1 - v) * (k ? w : 1 - w);
                /* the nearest point is nearly always in the eight cells on this side */
                const cx = ix + i * sx;
                const cy = iy + j * sy;
                const cz = iz + k * sz;
                const n = (((cz & last) * cells + (cy & last)) * cells + (cx & last)) * 3;
                const dx = cx + points[n] - px;
                const dy = cy + points[n + 1] - py;
                const dz = cz + points[n + 2] - pz;
                const r = dx * dx + dy * dy + dz * dz;
                if (r < near) near = r;
              }
          soft[o] += sum * weight;
          balls[o] += Math.max(0, 1 - Math.sqrt(near)) * weight;
        }
      }
    }
  }
  const data = new Uint8Array(SIZE ** 3 * 2);
  for (let i = 0; i < soft.length; i++) {
    data[i * 2] = Math.min(1, Math.max(0, soft[i])) * 255;
    data[i * 2 + 1] = Math.min(1, balls[i] * 1.25) * 255;
  }
  picture = new THREE.Data3DTexture(data, SIZE, SIZE, SIZE);
  picture.format = THREE.RGFormat;
  picture.wrapS = picture.wrapT = picture.wrapR = THREE.RepeatWrapping;
  picture.minFilter = picture.magFilter = THREE.LinearFilter;
  picture.needsUpdate = true;
  return picture;
}

/** Whether a map has any (space has none). */
export const cloudy = ({ sky }: Place): boolean => sky.cloud.from < 1;

/** `vec4 v2Heaps(vec3 d)`: the clouds' light in a direction, times how much they cover, and that cover. Needs `v2Sun`, `hash`. */
export const heapsGlsl = (place: Place) => {
  const { cloud } = place.sky;
  return /* glsl */ `
  uniform sampler3D v2HeapNoise;
  /* the layer, in its own height above the ground: the earth is small, so it comes down to the horizon */
  const float v2Round = 34.0, v2Low = 1.0, v2High = 1.62;
  float v2Reach(float up, float h) { float b = v2Round * up; return sqrt(b * b + 2.0 * v2Round * h + h * h) - b; }
  float v2Heap(vec3 p, float fine) {
    float h = (length(p + vec3(0.0, v2Round, 0.0)) - v2Round - v2Low) / (v2High - v2Low);
    if (h < 0.0 || h > 1.0) return 0.0;
    vec3 q = p + vec3(3.7, 0.0, 1.9);
    float where = texture(v2HeapNoise, q * vec3(0.17, 0.04, 0.17)).r * 0.60 + texture(v2HeapNoise, q.zyx * vec3(0.41, 0.09, 0.41) + 0.37).r * 0.40;
    float much = smoothstep(${(cloud.from + 0.012).toFixed(3)}, ${(cloud.to - 0.03).toFixed(3)}, where);
    if (much <= 0.0) return 0.0;
    /* flat below, heaped above, higher where there is more */
    float tall = 0.30 + 0.70 * much;
    float shape = much * smoothstep(0.0, 0.10, h) * (1.0 - smoothstep(tall * 0.35, tall, h));
    float balls = texture(v2HeapNoise, q * 0.83).g;
    shape -= (1.0 - balls) * (0.42 + 0.26 * h);
    if (shape <= 0.0 || fine < 0.5) return max(shape, 0.0);
    float small = texture(v2HeapNoise, q * 2.7 + balls * 0.12).g * 0.65 + texture(v2HeapNoise, q.yzx * 6.1).g * 0.35;
    return max(shape - (1.0 - small) * 0.20, 0.0);
  }
  vec4 v2Heaps(vec3 d) {
    float from = v2Reach(d.y, v2Low), to = v2Reach(d.y, v2High);
    const int STEPS = 44;
    float step2 = (to - from) / float(STEPS);
    float toSun = max(dot(d, v2Sun), 0.0);
    vec3 shade = mix(${vec(cloud.shade[0])}, ${vec(cloud.shade[1])}, toSun * toSun);
    /* a cloud's own shade is grey: the sky's rose or violet only tints it */
    shade = mix(shade, dot(shade, vec3(0.30, 0.55, 0.15)) * vec3(0.93, 1.0, 1.12), 0.62);
    vec3 bright = mix(${vec(cloud.bright[0])}, ${vec(cloud.bright[1])}, toSun * toSun);
    /* the sun low: its light still comes in from a little above */
    vec3 light = normalize(vec3(v2Sun.x, max(v2Sun.y, 0.30), v2Sun.z));
    /* the sun is seen: its light is on everything below */
    float clear2 = 1.0 - 0.9 * smoothstep(0.955, 0.992, toSun);
    float through = 1.0;
    vec3 sum = vec3(0.0);
    float t = from + step2 * hash(d.xz * 811.0 + d.y * 197.0);
    for (int i = 0; i < STEPS; i++) {
      vec3 p = d * t;
      float thick = v2Heap(p, 1.0) * clear2;
      if (thick > 0.002) {
        float over = 0.0, reach = 0.045;
        for (int k = 0; k < 5; k++) {
          over += v2Heap(p + light * reach, 0.0) * reach;
          reach *= 1.75;
        }
        float h = clamp((length(p + vec3(0.0, v2Round, 0.0)) - v2Round - v2Low) / (v2High - v2Low), 0.0, 1.0);
        /* straight through, and scattered about inside */
        float lit = max(exp(-over * 17.0), 0.42 * exp(-over * 4.0)) * (1.0 - 0.45 * exp(-thick * 14.0));
        lit = clamp(lit * 1.10 + 0.12 * h - 0.02, 0.0, 1.0);
        vec3 own = mix(shade * (0.72 + 0.45 * h + 0.35 * exp(-thick * 9.0)), bright, lit);
        /* thin edges glow in front of the sun */
        own += ${vec(cloud.edge)} * pow(toSun, 14.0) * exp(-over * 22.0) * 0.6;
        float gone = exp(-thick * step2 * 26.0);
        sum += own * through * (1.0 - gone);
        through *= gone;
        if (through < 0.02) break;
      }
      t += step2;
    }
    float there = 1.0 - through;
    /* far ones go into the air */
    float near = smoothstep(0.004, 0.16, d.y);
    return vec4(sum, there) * near;
  }
`;
};
