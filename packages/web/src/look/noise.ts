/* Noise the game is made of: numbers for shapes, tiling pictures for the shaders. */
import * as THREE from 'three';

const hash = (x: number, y: number, seed: number): number => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Smooth noise, 0 to 1; repeats every `period` cells if given. */
export function noise(x: number, y: number, seed = 0, period = 0): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const wrap = (n: number) => (period ? ((n % period) + period) % period : n);
  const x0 = wrap(ix);
  const x1 = wrap(ix + 1);
  const y0 = wrap(iy);
  const y1 = wrap(iy + 1);
  const a = hash(x0, y0, seed);
  const b = hash(x1, y0, seed);
  const c = hash(x0, y1, seed);
  const d = hash(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Layers of it, each half as large and half as strong. */
export function fbm(x: number, y: number, octaves: number, seed = 0, period = 0): number {
  let sum = 0;
  let weight = 0.5;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y, seed + i, period) * weight;
    total += weight;
    weight *= 0.5;
    x *= 2;
    y *= 2;
    period *= 2;
  }
  return sum / total;
}

/** Mountains' ridges: sharp crests, 0 to 1. */
export function ridges(x: number, y: number, octaves: number, seed = 0): number {
  let sum = 0;
  let weight = 0.5;
  let total = 0;
  let last = 1;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise(x, y, seed + i) * 2 - 1);
    const sharp = n * n * last;
    last = Math.min(1, sharp * 2.2);
    sum += sharp * weight;
    total += weight;
    weight *= 0.5;
    const nx = x * 1.62 + y * 1.18;
    y = y * 1.62 - x * 1.18;
    x = nx;
  }
  return sum / total;
}

/** Numbers in a fixed order: the same world every time. */
export function random(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tiling(size: number, pixel: (u: number, v: number, out: Uint8Array, at: number) => void): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) pixel(x / size, y / size, data, (y * size + x) * 4);
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Four kinds of noise in one picture: broad clouds, finer ones, grain, streaks. */
const noisePicture = (): THREE.DataTexture =>
  tiling(256, (u, v, out, at) => {
    out[at] = fbm(u * 4, v * 4, 5, 11, 4) * 255;
    out[at + 1] = fbm(u * 16, v * 16, 4, 23, 16) * 255;
    out[at + 2] = noise(u * 128, v * 128, 37, 128) * 255;
    out[at + 3] = fbm(u * 2, v * 64, 3, 41, 2) * 255;
  });

/* a height, as the slopes it makes; x and y in red and green, the height in blue */
function slopes(size: number, height: (u: number, v: number) => number, strength: number): THREE.DataTexture {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = height(x / size, y / size);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  return tiling(size, (u, v, out, o) => {
    const x = Math.round(u * size);
    const y = Math.round(v * size);
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
    const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    out[o] = ((dx / l) * 0.5 + 0.5) * 255;
    out[o + 1] = ((dy / l) * 0.5 + 0.5) * 255;
    out[o + 2] = at(x, y) * 255;
    out[o + 3] = 255;
  });
}

/* stones lying anyhow, `cells` across: how high the one here is, each its own; no rows, as noise on a grid shows */
function stones(u: number, v: number, cells: number, seed: number): number {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let near = 9;
  let own = 0;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cx = (ix + i + cells) % cells;
      const cy = (iy + j + cells) % cells;
      const d = Math.hypot(ix + i + hash(cx, cy, seed) - x, iy + j + hash(cx, cy, seed + 1) - y);
      if (d < near) {
        near = d;
        own = hash(cx, cy, seed + 2);
      }
    }
  return Math.max(0, 1 - near * near * 1.5) * (0.45 + 0.55 * own);
}

/* grass from above, tiling: blades lying over one another, 0 between them to 1 */
function lawn(size: number): Uint8Array {
  const next = random(77);
  const out = new Uint8Array(size * size).fill(70);
  for (let b = 0; b < 3400; b++) {
    const long = 10 + next() * 16;
    const wide = 1 + next() * 0.9;
    const a = next() * Math.PI * 2;
    const curl = (next() - 0.5) * 0.09;
    /* the later, the higher and the lighter */
    const light = 70 + (b / 3400) * 90 + next() * 80;
    let [x, y, way] = [next() * size, next() * size, a];
    for (let s = 0; s < long; s += 0.5) {
      way += curl * 0.5;
      x += Math.cos(way) * 0.5;
      y += Math.sin(way) * 0.5;
      const half = wide * (1 - s / long);
      const value = light * (0.72 + 0.28 * (s / long));
      for (let w = -half; w <= half; w += 0.5) out[(((Math.floor(y + Math.cos(way) * w) % size) + size) % size) * size + (((Math.floor(x - Math.sin(way) * w) % size) + size) % size)] = value;
    }
  }
  return out;
}

/** Asphalt: stones of two sizes in a dark binder; and in alpha, which it has no use for, a lawn. */
const asphaltPicture = (): THREE.DataTexture => {
  const picture = slopes(256, (u, v) => stones(u, v, 58, 3) * 0.62 + stones(u, v, 101, 7) * 0.38, 1.7);
  const data = picture.image.data as Uint8Array;
  lawn(256).forEach((value, i) => (data[i * 4 + 3] = value));
  return picture;
};

/** The water's ripples. */
const ripplePicture = (): THREE.DataTexture => slopes(256, (u, v) => ridgedTile(u, v), 5);
const ridgedTile = (u: number, v: number) => {
  let sum = 0;
  let w = 0.5;
  for (let i = 0, p = 6; i < 4; i++, p *= 2, w *= 0.5) sum += (1 - Math.abs(noise(u * p, v * p, 60 + i, p) * 2 - 1)) * w;
  return sum;
};

let made: { noise: THREE.DataTexture; asphalt: THREE.DataTexture; ripples: THREE.DataTexture } | null = null;
/** The three of them, the same for every map: made with the first, and kept (a megabyte with their mipmaps). */
export const noisePictures = () => (made ??= { noise: noisePicture(), asphalt: asphaltPicture(), ripples: ripplePicture() });
