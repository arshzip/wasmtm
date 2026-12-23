/*
 * The game's own car: an open-wheeled racer, made here from curves. Only
 * its wheels' places and size are the physics' (the kit's), so it stands and
 * rolls exactly where the car is.
 *
 * Forward is +z, up +y, the car's left +x; y = 0 is about the road.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CarLights, WheelRig } from '../scene';
import { liveUniforms, showsAround, type LiveUniforms } from './around';
import { LIVERIES } from './liveries';

/* a ring of a body: where along the car, its middle, half its width, how far up and down it goes, how square it is */
type Ring = [z: number, x: number, y: number, wide: number, up: number, down: number, square: number];

/* A smooth body through rings, closed at both ends. */
function loft(rings: Ring[], around = 40, between = 6): THREE.BufferGeometry {
  const curve = (k: number, t: number) => {
    /* Catmull-Rom through the rings' k-th numbers */
    const at = (i: number) => rings[Math.min(rings.length - 1, Math.max(0, i))][k];
    const i = Math.min(rings.length - 2, Math.floor(t));
    const f = t - i;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f * f * f);
  };
  const steps = (rings.length - 1) * between;
  const position: number[] = [];
  const index: number[] = [];
  for (let s = 0; s <= steps; s++) {
    const t = (s / steps) * (rings.length - 1);
    const [z, x, y, wide, up, down, square] = [0, 1, 2, 3, 4, 5, 6].map((k) => curve(k, t));
    for (let i = 0; i < around; i++) {
      const a = (i / around) * Math.PI * 2;
      const c = Math.cos(a);
      const n = Math.sin(a);
      const round = 2 / Math.max(1, square);
      position.push(x + Math.max(0, wide) * Math.sign(c) * Math.abs(c) ** round, y + Math.max(0, n > 0 ? up : down) * Math.sign(n) * Math.abs(n) ** round, z);
    }
  }
  for (let s = 0; s < steps; s++)
    for (let i = 0; i < around; i++) {
      const a = s * around + i;
      const b = s * around + ((i + 1) % around);
      index.push(a, b, a + around, b, b + around, a + around);
    }
  for (const end of [0, steps]) {
    const first = end * around;
    const middle = position.length / 3;
    const r = rings[end ? rings.length - 1 : 0];
    position.push(r[1], r[2], r[0]);
    for (let i = 0; i < around; i++) {
      const a = first + i;
      const b = first + ((i + 1) % around);
      if (end) index.push(middle, a, b);
      else index.push(middle, b, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  /* rings from the back to the front are the right way round */
  if (rings[0][0] < rings[rings.length - 1][0]) return g;
  g.index!.array.reverse();
  g.computeVertexNormals();
  return g;
}

/* a wing: a thin curved plate from side to side, `hang` lower at its ends */
function wing(half: number, chord: number, thick: number, y: number, z: number, tilt: number, hang = 0): THREE.BufferGeometry {
  const profile: [number, number][] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    profile.push([(0.5 - t) * chord, thick * (1.6 * Math.sqrt(t) * (1 - t) + 0.05) + 0.10 * chord * t * (1 - t)]);
  }
  for (let i = 10; i >= 0; i--) {
    const t = i / 10;
    profile.push([(0.5 - t) * chord, -thick * (0.8 * Math.sqrt(t) * (1 - t) + 0.05) + 0.10 * chord * t * (1 - t)]);
  }
  const across = 24;
  const position: number[] = [];
  const index: number[] = [];
  const n = profile.length;
  for (let s = 0; s <= across; s++) {
    const u = (s / across) * 2 - 1;
    const drop = -hang * u * u;
    for (const [a, b] of profile) position.push(u * half, y + drop + b * Math.cos(tilt) - a * Math.sin(tilt), z + a * Math.cos(tilt) + b * Math.sin(tilt));
  }
  for (let s = 0; s < across; s++)
    for (let i = 0; i < n; i++) {
      const a = s * n + i;
      const b = s * n + ((i + 1) % n);
      index.push(a, b, a + n, b, b + n, a + n);
    }
  for (const s of [0, across]) for (let i = 1; i < n - 1; i++) index.push(s * n, s * n + (s ? i : i + 1), s * n + (s ? i + 1 : i));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/* a wing whose ends curl: its profile (chord along the car, `tilt` its angle) drawn along a line seen from the front, (x, y) from one end to the other */
function curl(line: [number, number][], chord: number | ((t: number) => number), thick: number, z: number | ((t: number) => number), tilt: number, across = 72): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(line.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
  const profile: [number, number][] = [];
  for (let i = 0; i <= 10; i++) profile.push([0.5 - i / 10, thick * (1.6 * Math.sqrt(i / 10) * (1 - i / 10) + 0.06)]);
  for (let i = 10; i >= 0; i--) profile.push([0.5 - i / 10, -thick * (0.8 * Math.sqrt(i / 10) * (1 - i / 10) + 0.06)]);
  const n = profile.length;
  const position: number[] = [];
  const index: number[] = [];
  for (let k = 0; k <= across; k++) {
    const t = k / across;
    const at = curve.getPointAt(t);
    const along = curve.getTangentAt(t);
    /* across the wing's skin: up where the line runs level */
    const [nx, ny] = [-along.y, along.x];
    const c = typeof chord === 'number' ? chord : chord(t);
    const where = typeof z === 'number' ? z : z(t);
    for (const [a, b] of profile) {
      const camber = 0.10 * c * (0.25 - a * a) * 4 * 0.6;
      const out = (b + camber) * Math.cos(tilt) - a * c * Math.sin(tilt);
      position.push(at.x + nx * out, at.y + ny * out, where + a * c * Math.cos(tilt) + (b + camber) * Math.sin(tilt));
    }
  }
  for (let k = 0; k < across; k++)
    for (let i = 0; i < n; i++) {
      const a = k * n + i;
      const b = k * n + ((i + 1) % n);
      index.push(a, b, a + n, b, b + n, a + n);
    }
  for (const e of [0, across]) for (let i = 1; i < n - 1; i++) index.push(e * n, e * n + (e ? i : i + 1), e * n + (e ? i + 1 : i));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const mirrored = (half: [number, number][]): [number, number][] => [...half.map(([x, y]): [number, number] => [-x, y]).reverse(), ...half.filter(([x]) => x > 0.001)];

/* an upright plate at x, its outline given as (z, y) */
function plate(x: number, thick: number, outline: [number, number][]): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 8 });
  g.translate(0, 0, -thick / 2);
  /* (z, y, depth) to (x, y, z) */
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, x, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  return turned(g);
}

/* a flat plate at y, its outline given as (x, z) */
function sheet(y: number, thick: number, outline: [number, number][]): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 });
  g.applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, y, 0, 1, 0, 0, 0, 0, 0, 1));
  return turned(g);
}

/* faces the other way round: a mirroring matrix turned them */
function turned(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  for (const name of ['position', 'normal']) {
    const a = flat.getAttribute(name);
    for (let i = 0; i < a.count; i += 3) {
      const [x, y, z] = [a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1)];
      a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2));
      a.setXYZ(i + 2, x, y, z);
    }
  }
  return flat;
}

/* a rod from a to b */
function rod(a: [number, number, number], b: [number, number, number], radius: number, flat = 1): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a);
  const along = new THREE.Vector3(...b).sub(from);
  const g = new THREE.CylinderGeometry(radius, radius, along.length(), 10);
  g.scale(1, 1, flat);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize()));
  const middle = from.addScaledVector(along, 0.5);
  g.translate(middle.x, middle.y, middle.z);
  return g;
}

const tube = (points: [number, number, number][], radius: number, steps = 48) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), steps, radius, 12);

const ball = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
  const g = new THREE.SphereGeometry(1, 32, 20);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
};

const block = (x: number, y: number, z: number, w: number, h: number, l: number) => {
  const g = new THREE.BoxGeometry(w, h, l);
  g.translate(x, y, z);
  return g;
};

/* many shapes as one */
function join(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const plain = list.map((g) => {
    const flat = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
    return flat;
  });
  const out = mergeGeometries(plain)!;
  for (const g of new Set([...list, ...plain])) g.dispose();
  return out;
}

const both = (make: (side: number) => THREE.BufferGeometry[]) => [...make(1), ...make(-1)];

/* the number on the car */
function numberPicture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#000';
  c.fillRect(0, 0, 512, 256);
  c.fillStyle = '#fff';
  c.font = 'italic 900 230px "Helvetica Neue", Arial, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('01', 240, 138);
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = 8;
  return t;
}

/** Makes a material stand in its map's light: inTheLight (light.ts) with a map's, plainLight with any other's. */
export type CarLight = <M extends THREE.MeshStandardMaterial>(
  material: M,
  key: string,
  extra?: { uniforms?: Record<string, THREE.IUniform>; vertexHead?: string; vertex?: string; head?: string; surface?: string },
) => M;

/* the Stadium car's wheels, which the body is made for: half the track, the axles, the height of the hubs and the radius */
const MADE_FOR = { x: 0.874, front: 1.782, rear: -1.2055, y: 0.3525, radius: 0.364 };

/* the body under another car's wheels: as wide and as long as they stand */
function fit(body: THREE.Group, wheels: [number, number, number, number][]): void {
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const front = wheels.filter((w) => w[2] > 0);
  const rear = wheels.filter((w) => w[2] <= 0);
  if (!front.length || !rear.length) return;
  const [zFront, zRear] = [mean(front.map((w) => w[2])), mean(rear.map((w) => w[2]))];
  const wide = mean(wheels.map((w) => Math.abs(w[0]))) / MADE_FOR.x;
  const long = (zFront - zRear) / (MADE_FOR.front - MADE_FOR.rear);
  if (Math.abs(wide - 1) < 0.01 && Math.abs(long - 1) < 0.01) return;
  const high = (wide + long) / 2;
  const ground = mean(wheels.map((w) => w[1] - w[3]));
  body.scale.set(wide, high, long);
  body.position.set(0, ground - (MADE_FOR.y - MADE_FOR.radius) * high, zRear - MADE_FOR.rear * long);
}

export interface OwnCar {
  wheels: WheelRig[];
  reflective: THREE.MeshStandardMaterial[];
  /** What its paint shows of the world around it (around.ts). */
  live: LiveUniforms;
  /** One of LIVERIES. */
  paint(name: string): void;
  dispose(): void;
}

/*
 * What is painted on it, one drawing for each livery (`style`). p: the place on
 * the car (m), side: how far from its middle, face: the way the skin looks
 * (the car's own directions), ray, up: the view and the skin's way in the world.
 */
const DRAWINGS = /* glsl */ `
  float v2Rand(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float v2Soft(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(v2Rand(i), v2Rand(i + vec2(1.0, 0.0)), f.x), mix(v2Rand(i + vec2(0.0, 1.0)), v2Rand(i + vec2(1.0)), f.x), f.y);
  }
  /* the nearest of points strewn over a plane: which, and how far to the border with the next */
  vec3 v2Shard(vec2 p) {
    vec2 i = floor(p), own = vec2(0.0);
    float a = 9.0, b = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = i + vec2(float(x), float(y));
      float d = length(c + vec2(v2Rand(c), v2Rand(c + 17.0)) - p);
      if (d < a) { b = a; a = d; own = c; } else if (d < b) b = d;
    }
    return vec3(v2Rand(own + 5.0), b - a, v2Rand(own + 9.0));
  }
  vec3 v2Drawing(vec3 p, float side, vec3 face, vec3 ray, vec3 up) {
    vec3 c = v2Base;
    /* unrolled: along the car, and round it from its spine */
    vec2 q = vec2(p.z, p.y - side * 0.35);
    float slant = p.z + p.y * 0.9;
    /* above or below the shoulder's line */
    float run = p.y - 0.43 + 0.060 * (p.z - 0.2) - 0.05 * sin(clamp(p.z, -1.6, 1.6) * 1.4);
    if (side > 0.36 && p.z < 0.75) run = p.y - 0.44 - 0.05 * p.z;
    if (v2Style < 0.5) {
      /* tongues that run back from the nose, each to its own length, to a point */
      float back = 1.75 - p.z;
      float v = (p.y - side * 0.75 + 0.014 * sin(p.z * 4.0)) / 0.052;
      float reach = 0.55 + 1.75 * v2Rand(vec2(floor(v), 3.0));
      float off = abs(fract(v) - 0.5) * 2.0;
      c = mix(c, v2Extra, v2Edge1(pow(clamp((reach + 0.34 - back) / 1.2, 0.0, 1.0), 0.75) - off));
      c = mix(c, v2Trim, v2Edge1(pow(clamp((reach - back) / 1.2, 0.0, 1.0), 0.75) * 1.02 - off));
      c = mix(c, v2Trim * vec3(0.42, 0.25, 0.4), smoothstep(0.65, -0.1, back));
    } else if (v2Style < 1.5) {
      c = mix(c, v2Extra, smoothstep(0.3, -1.6, p.z + p.y * 0.6) * 0.85);
      vec2 g = vec2(p.z, p.y - side * 0.8) / 0.024;
      vec2 cell = floor(g);
      float star = v2Rand(cell);
      float glow = smoothstep(0.34, 0.05, length(fract(g) - 0.5)) * step(0.955, star) * (0.3 + 0.7 * v2Rand(cell + 3.0));
      c += vec3(0.75, 0.88, 1.0) * glow;
      float wave = run - 0.022 * sin(p.z * 5.0);
      c = mix(c, v2Trim, v2Edge1(0.0085 - abs(wave)));
      c = mix(c, v2Trim * 0.55, v2Edge1(0.0035 - abs(wave - 0.026)));
      c = mix(c, v2Trim * 0.28, v2Edge1(0.0030 - abs(wave - 0.046)));
    } else if (v2Style < 2.5) {
      float k = clamp((0.55 - slant) / 1.9, 0.0, 1.0);
      float f = fract(slant / 0.34);
      float bar = v2Edge1(k * 1.05 - f - 0.02);
      c = mix(c, v2Extra, v2Edge1(k * 1.05 + 0.045 - f) * step(0.001, k));
      c = mix(c, v2Trim, bar);
      c = mix(c, v2Trim, v2Edge1(p.z - 1.86));
      c = mix(c, v2Extra, v2Edge1(0.012 - abs(p.z - 1.84)));
    } else if (v2Style < 3.5) {
      c = mix(c, v2Extra, v2Edge1(0.085 - abs(p.z - 1.88)));
      c = mix(c, v2Trim, v2Edge1(0.007 - abs(abs(p.z - 1.88) - 0.10)));
      c = mix(c, v2Trim, v2Edge1(0.0060 - abs(run - 0.012)) * v2Edge1(1.70 - p.z));
      c = mix(c, v2Trim, v2Edge1(0.0028 - abs(run - 0.032)) * v2Edge1(1.70 - p.z));
    } else if (v2Style < 4.5) {
      vec3 s = v2Shard(vec2(p.z * 0.8 + p.y * 0.5, p.y * 1.5 - side * 1.2) * 4.6);
      float deep = clamp((0.75 - slant) / 1.8, 0.0, 1.0);
      c = mix(c, v2Extra, step(0.62, s.x) * 0.55);
      c = mix(c, c * 0.42, step(s.x, 0.34));
      c = mix(c, v2Low, step(s.z, deep * 0.95));
      c = mix(c, v2Trim, v2Edge1(0.016 - s.y) * step(0.05, deep) * step(s.z, deep * 0.95 + 0.14) * 0.9);
      c = mix(c, v2Trim, v2Edge1(p.z - 1.97 + side * 0.6));
    } else if (v2Style < 5.5) {
      float w1 = run - 0.055 + 0.034 * sin(p.z * 4.2) + 0.010 * sin(p.z * 9.0 + 1.0);
      float w2 = w1 + 0.058 + 0.018 * sin(p.z * 5.6 + 2.0);
      float w3 = w2 + 0.056 + 0.016 * sin(p.z * 6.4 + 4.0);
      c = mix(c, vec3(0.80, 0.82, 0.80), v2Edge1(-w1));
      c = mix(c, v2Trim, v2Edge1(-w1 - 0.012));
      c = mix(c, vec3(0.80, 0.82, 0.80), v2Edge1(-w2));
      c = mix(c, mix(v2Base, v2Extra, 0.55), v2Edge1(-w2 - 0.010));
      c = mix(c, v2Extra, v2Edge1(-w3));
    } else if (v2Style < 6.5) {
      vec2 from = side > 0.36 ? vec2(0.70, 0.36) : vec2(0.35, 0.34);
      vec2 to = vec2(p.z, p.y - side * 0.12) - from;
      float a = atan(to.y, to.x);
      float ray2 = abs(fract(a * 4.6) - 0.5);
      float open = smoothstep(0.15, 1.7, length(to));
      c = mix(c, v2Extra, v2Edge1(0.10 + 0.20 * open - ray2) * v2Edge1(0.6 - p.z));
      c = mix(c, v2Trim, v2Edge1(0.03 + 0.19 * open - ray2) * v2Edge1(0.6 - p.z));
      c = mix(c, v2Trim, v2Edge1(p.z - 1.90 + 0.5 * side));
    } else if (v2Style < 7.5) {
      vec2 g = vec2(p.z * 1.5, p.y * 2.2 - side * 1.8);
      float h = v2Soft(g * 1.6 + 4.0) + 0.45 * v2Soft(g * 3.4 + 9.0);
      float lines = abs(fract(h * 7.0) - 0.5) / max(fwidth(h * 7.0), 1e-4);
      float fifth = step(mod(floor(h * 7.0), 4.0), 0.5);
      c = mix(c, v2Extra, 0.5 * smoothstep(0.75, 1.25, h));
      lines += 40.0 * step(1.1, p.z) * smoothstep(0.17, 0.13, length(vec2(p.x, p.z - 1.36)));
      c = mix(c, v2Trim, (1.0 - smoothstep(0.35 + 0.7 * fifth, 1.0 + 0.9 * fifth, lines)) * mix(0.55, 1.0, fifth));
      c = mix(c, v2Trim, v2Edge1(p.z - 2.06));
    } else if (v2Style < 8.5) {
      float turn = clamp(dot(-ray, up), 0.0, 1.0);
      c = mix(mix(v2Extra, v2Base, smoothstep(0.15, 0.50, turn)), v2Trim, smoothstep(0.62, 0.98, turn) * 0.85);
      c = mix(c, vec3(0.86, 0.80, 0.92), v2Edge1(0.0065 - abs(run + slant * 0.22 + 0.06)));
      c = mix(c, v2Low, v2Edge1(-(run + slant * 0.22 + 0.075)) * 0.85);
    } else if (v2Style < 9.5) {
      c = mix(c, v2Extra, smoothstep(0.7, -1.5, p.z + p.y * 0.5) * 0.75);
      for (int k = 0; k < 2; k++) {
        float size = k == 0 ? 0.135 : 0.078;
        vec2 g = vec2(p.z + p.y * 0.4, p.y - side * 0.85) / size + float(k) * 7.3;
        vec2 cell = floor(g);
        vec2 f = fract(g) - 0.5 - (vec2(v2Rand(cell), v2Rand(cell + 2.0)) - 0.5) * 0.4;
        float a = v2Rand(cell + 4.0) * 6.28;
        f = mat2(cos(a), -sin(a), sin(a), cos(a)) * f;
        /* a petal: round behind, notched in front */
        float petal = 0.30 - length(f * vec2(1.0, 1.55)) - 0.13 * smoothstep(0.10, 0.0, abs(f.y)) * step(0.0, f.x);
        float there = step(v2Rand(cell + 6.0), 0.20 + 0.45 * smoothstep(1.4, -1.2, p.z));
        c = mix(c, v2Rand(cell + 8.0) < 0.5 ? v2Trim : vec3(0.88, 0.80, 0.80), v2Edge1(petal) * there);
      }
    } else if (v2Style < 10.5) {
      vec3 s = v2Shard(vec2(p.z * 0.9 + p.y * 0.5, p.y * 1.4 - side * 1.2) * 5.5);
      vec3 t = v2Shard(vec2(p.z * 0.9 + p.y * 0.5, p.y * 1.4 - side * 1.2) * 13.0 + 31.0);
      float deep = clamp((0.95 - slant) / 2.1, 0.0, 1.0);
      c = mix(c, vec3(0.84, 0.88, 0.90), step(0.6, s.x));
      c = mix(c, v2Extra, step(s.z, deep * 0.9));
      c = mix(c, v2Trim, step(s.z, deep * 0.62) * step(0.35, t.x));
      c = mix(c, vec3(0.90, 0.95, 0.97), v2Edge1(0.020 - s.y));
    } else {
      float w = run + 0.045 * sin(p.z * 2.3 + 0.6) + 0.02;
      float broad = 0.028 + 0.026 * smoothstep(1.8, -1.2, p.z);
      c = mix(c, v2Trim, v2Edge1(broad - abs(w - broad)));
      c = mix(c, v2Extra, v2Edge1(broad - abs(w + broad * 2.3)));
      c = mix(c, v2Low * 1.6, v2Edge1(0.0035 - abs(w + broad * 0.65)));
      c = mix(c, v2Trim, v2Edge1(p.z - 2.00 + 0.4 * side));
      c = mix(c, v2Extra, v2Edge1(0.014 - abs(p.z - 1.965 + 0.4 * side)));
    }
    return c;
  }
`;

/** Puts the car into `group`. `wheels`: each one's centre and radius. */
export function makeCar(group: THREE.Group, wheels: [number, number, number, number][], light: CarLight, lights: CarLights): OwnCar {
  const body = new THREE.Group();
  group.add(body);
  fit(body, wheels);
  const made: { dispose(): void }[] = [];
  const live = liveUniforms();
  const number = numberPicture();
  made.push(number);
  const local = { vertexHead: 'varying vec3 v2At;\nvarying vec3 v2Face;', vertex: 'v2At = position; v2Face = normal;', head: 'varying vec3 v2At;\nvarying vec3 v2Face;' };
  const line = 'float v2Edge1(float x) { float w = fwidth(x) * 0.8 + 1e-5; return smoothstep(-w, w, x); }';

  const colour = () => ({ value: new THREE.Vector3() });
  const colours = { v2Base: colour(), v2Trim: colour(), v2Low: colour(), v2Ink: colour(), v2Extra: colour(), v2Finish: colour() };
  const style = { value: 0 };
  const repaint = (name: string) => {
    const livery = LIVERIES[name] ?? LIVERIES[''];
    colours.v2Base.value.set(...livery.base);
    colours.v2Trim.value.set(...livery.trim);
    colours.v2Low.value.set(...livery.low);
    colours.v2Ink.value.set(...livery.number);
    colours.v2Extra.value.set(...livery.extra);
    colours.v2Finish.value.set(...livery.finish);
    style.value = livery.style;
  };
  repaint('');
  /* the paint: one colour running back from the nose over another, a dark one
     below, and the number on the engine's cover and the nose */
  const paint = light(showsAround(new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.36, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.1 }), live, 0.16, 'v2Dull'), 'own-paint', {
    ...local,
    uniforms: { v2Number: { value: number }, v2Style: style, ...colours },
    head: `${local.head}\nuniform sampler2D v2Number;\nuniform vec3 v2Base, v2Trim, v2Low, v2Ink, v2Extra, v2Finish;\nuniform float v2Style;\nfloat v2Dull = 0.0;\n${line}\n${DRAWINGS}`,
    surface: /* glsl */ `
      vec3 p = v2At;
      float side = abs(p.x);
      vec3 dark = v2Low;
      vec3 c = v2Drawing(p, side, v2Face, v2Ray, v2Up);
      /* below, and under the sidepods, dark; a thin line of the trim over it */
      float hem = p.y - 0.268 - 0.02 * p.z;
      if (p.z < 1.6) { c = mix(c, v2Trim, v2Edge1(0.006 - abs(hem - 0.014)) * step(side, 0.36)); c = mix(c, dark, v2Edge1(-hem)); }
      /* the rear wing: its ends in the drawing's colours, its plane dark with a bright edge */
      if (p.z < -1.35 && p.y > 0.55 && side > 0.05) {
        c = mix(v2Base, v2Trim, v2Edge1(0.72 + (p.z + 1.7) * 0.35 - p.y));
        c = mix(c, v2Extra, v2Edge1(0.012 - abs(0.738 + (p.z + 1.7) * 0.35 - p.y)));
        if (p.y > 0.90) c = mix(v2Trim, dark, v2Edge1(0.40 - side));
      }
      /* the front flaps */
      if (p.z > 1.90 && side > 0.15) c = mix(v2Trim, v2Base, v2Edge1(side - 0.62));
      /* the fin: dark, with the number on it */
      if (side < 0.030 && p.y > 0.655 && p.z < -0.42) {
        float slant = p.z + p.y * 0.9;
        c = mix(v2Trim, dark, v2Edge1(-slant + 0.15));
        c = mix(c, v2Extra, v2Edge1(0.010 - abs(slant - 0.128)));
        vec2 at = vec2((p.x > 0.0 ? -1.0 : 1.0) * (p.z + 1.12) / 0.42 + 0.5, (p.y - 0.765) / 0.21 + 0.5);
        if (all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0)))) c = mix(c, dot(v2Base, vec3(0.33)) > 0.25 ? v2Base : v2Trim, texture2D(v2Number, at).r);
      }
      /* the helmet: dark, a band of the trim over it */
      bool helmet = side < 0.112 && p.y > 0.66 && p.z > -0.055 && p.z < 0.21;
      if (helmet) c = mix(mix(dark, v2Extra, v2Edge1(0.046 - side)), v2Trim, v2Edge1(0.030 - side) + v2Edge1(0.020 - abs(p.y - 0.700 + p.z * 0.1)));
      /* the number on the nose, to be read from in front */
      vec2 on = vec2(p.x / 0.26 + 0.5, 0.5 - (p.z - 1.36) / 0.13);
      if (v2Style > 2.5 && v2Style < 3.5 && v2Face.y > 0.4 && p.z > 1.1) c = mix(c, v2Extra, v2Edge1(0.105 - length(vec2(p.x, (p.z - 1.36) * 0.85))));
      if (v2Face.y > 0.5 && p.z > 1.1 && all(greaterThan(on, vec2(0.0))) && all(lessThan(on, vec2(1.0)))) c = mix(c, v2Ink, texture2D(v2Number, on).r);
      /* metal in the paint: darker where it turns away, and flakes that catch the light one by one */
      float facing = clamp(dot(-v2Ray, v2Up), 0.0, 1.0);
      float pale = smoothstep(0.35, 0.75, min(c.r, min(c.g, c.b)));
      vec3 cell = floor(p / 0.0035);
      float flake = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      float seen = 1.0 - smoothstep(0.0012, 0.0045, fwidth(p.z) + fwidth(p.x) + fwidth(p.y));
      /* a white is a pearl: silver where it faces you, a breath of gold and blue where it turns */
      vec3 pearl = mix(vec3(0.44, 0.47, 0.54), vec3(0.74, 0.74, 0.75), facing) + 0.05 * cos(6.2832 * (facing * 1.3 + vec3(0.0, 0.33, 0.67)));
      c = mix(c * mix(1.0, mix(0.45, 1.25, facing), v2Finish.x), c * pearl * 1.12, pale);
      metalnessFactor = v2Finish.x * mix(1.0, 0.75, pale) * step(0.02, max(c.r, max(c.g, c.b)));
      roughnessFactor = v2Finish.y + 0.10 * (flake - 0.5) * seen;
      v2Dull = 1.0 - v2Finish.z;
      v2Glow += c * v2Tint * v2Direct * seen * pow(flake, 24.0) * 2.4 * v2Finish.x * pow(max(dot(reflect(v2Ray, v2Up), v2Sun), 0.0), 3.0);
      /* the joints between the panels: a dark gap, and the light on its far edge */
      float gaps = 1e3;
      if (side < 0.36 && p.z > -1.36 && p.z < 1.9) {
        gaps = min(gaps, abs(p.z - 1.62));
        gaps = min(gaps, abs(p.z + 0.34 - (p.y - 0.5) * 0.35) + step(0.66, p.y));
      } else if (side < 0.80 && p.z < 0.6 && p.z > -1.1) {
        gaps = min(gaps, abs(p.z - 0.34));
        /* slots that let the heat out, on top */
        vec2 slot = vec2(abs(side - 0.545 - 0.07 * p.z) - 0.075, abs(fract((p.z + side * 0.5) / 0.055) - 0.5) * 0.055 - 0.011);
        if (v2Face.y > 0.55 && p.z < -0.18 && p.z > -0.60) { float open = 1.0 - v2Edge1(max(slot.x, slot.y)); c = mix(c, vec3(0.004), open); metalnessFactor *= 1.0 - open; roughnessFactor = mix(roughnessFactor, 0.9, open); v2Dull = max(v2Dull, open); }
      }
      float gap = 1.0 - smoothstep(0.0016, 0.0024 + fwidth(p.z) + 0.35 * fwidth(p.y), gaps);
      c *= 1.0 - 0.80 * gap;
      v2Dull = max(v2Dull, gap * 0.8);
      diffuseColor.rgb = c;
      /* its own shade: under it, beside the tub, behind the wheels */
      v2Sky *= mix(0.30, 1.0, smoothstep(-0.8, 0.5, v2Up.y));
      v2Sky *= mix(0.55, 1.0, clamp(smoothstep(0.10, 0.0, 0.36 - side) + smoothstep(0.40, 0.56, p.y) + step(0.62, p.z), 0.0, 1.0));
    `,
  });
  /* woven carbon */
  const carbon = light(showsAround(new THREE.MeshPhysicalMaterial({ color: 0x15171a, roughness: 0.42, metalness: 0.1, clearcoat: 0.75, clearcoatRoughness: 0.08, envMapIntensity: 0.9 }), live, 0.045), 'own-carbon', {
    ...local,
    surface: /* glsl */ `
      /* a twill: each thread over two and under two, so the light runs in slanting steps */
      vec2 at = (v2At.xz + v2At.yy * vec2(0.4, 0.7)) / 0.009;
      vec2 w = floor(at);
      float over = step(1.5, mod(w.x + w.y, 4.0));
      float thread = mix(sin(fract(at.x) * 3.1416), sin(fract(at.y) * 3.1416), over);
      float close = 1.0 - smoothstep(0.003, 0.010, fwidth(v2At.z) + fwidth(v2At.x));
      float shine = mix(abs(v2Ray.x), abs(v2Ray.z), over);
      diffuseColor.rgb *= mix(1.0, (0.45 + 1.1 * thread) * (0.6 + 1.0 * shine), close);
      v2Tint = vec3(0.72, 0.86, 1.15);
      v2Sky *= mix(0.35, 1.0, smoothstep(-0.8, 0.5, v2Up.y));
    `,
  });
  const metal = light(showsAround(new THREE.MeshStandardMaterial({ color: 0xb4b8be, roughness: 0.20, metalness: 1 }), live), 'own-metal');
  const rubber = light(new THREE.MeshStandardMaterial({ color: 0x1b1b1c, roughness: 0.78 }), 'own-rubber', {
    ...local,
    uniforms: { v2Radius: { value: wheels[0]?.[3] ?? 0.36 }, v2Trim: colours.v2Trim },
    head: `${local.head}\nuniform float v2Radius;\nuniform vec3 v2Trim;\n${line}`,
    surface: /* glsl */ `
      float r = length(v2At.yz) / v2Radius;
      float turn = atan(v2At.y, v2At.z);
      /* grooves slanting across the tread, and a band on the wall */
      float groove = smoothstep(0.10, 0.04, abs(fract(turn * 7.64 + abs(v2At.x) * 3.2) - 0.5)) * step(0.96, r) * step(0.035, abs(v2At.x));
      groove = max(groove, smoothstep(0.0045, 0.0025, abs(abs(v2At.x) - 0.030)) * step(0.96, r));
      diffuseColor.rgb *= 1.0 - 0.6 * groove;
      float band = v2Edge1(0.012 - abs(r - 0.80));
      float gap = step(0.16, abs(fract(turn / 3.14159265) - 0.5));
      /* rings pressed into the wall, and a tread worn smooth and a little shiny in its middle */
      float wall = step(0.08, abs(v2Face.x)) * step(r, 0.96);
      diffuseColor.rgb *= 1.0 - 0.35 * wall * smoothstep(0.0035, 0.0015, abs(fract(r * 26.0) - 0.5) / 26.0);
      roughnessFactor = mix(0.62, 0.88, wall);
      diffuseColor.rgb = mix(diffuseColor.rgb, v2Trim, band * gap * step(0.08, abs(v2Face.x)));
      v2Tint = mix(vec3(0.62, 0.80, 1.22), vec3(1.0), band * gap);
    `,
  });
  const visor = light(showsAround(new THREE.MeshPhysicalMaterial({ color: 0x141a26, roughness: 0.06, metalness: 0.9, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6 }), live, 0.12), 'own-visor');
  /* lamps: cool in front, red behind, brighter on the brakes; a line along each side */
  const lamp = light(new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.3 }), 'own-lamp', {
    ...local,
    uniforms: { v2Lamps: lights.lamps, v2Tail: lights.tail },
    head: `${local.head}\nuniform float v2Lamps, v2Tail;`,
    surface: /* glsl */ `
      vec3 front = vec3(0.75, 0.92, 1.0) * (1.6 + v2Lamps * 1.6);
      vec3 rear = vec3(1.0, 0.045, 0.02) * (1.2 + v2Tail * 7.0);
      vec3 line = vec3(0.10, 0.72, 0.95) * 1.5;
      v2Glow += v2At.z > 1.5 ? front : v2At.z < -1.35 ? rear : line;
    `,
  });
  /* the brakes' discs: carbon that glows when they bite, hottest halfway out */
  const disc = light(new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.5, metalness: 0.3 }), 'own-disc', {
    ...local,
    uniforms: { v2Tail: lights.tail },
    head: `${local.head}\nuniform float v2Tail;`,
    surface: /* glsl */ `
      float r = length(v2At.yz);
      float hole = step(length(fract(vec2(atan(v2At.y, v2At.z) * 7.0, r * 46.0)) - 0.5), 0.30);
      float heat = smoothstep(0.45, 1.0, v2Tail) * smoothstep(0.07, 0.12, r) * smoothstep(0.20, 0.15, r);
      diffuseColor.rgb *= 1.0 - 0.7 * hole;
      v2Glow += vec3(1.0, 0.16, 0.02) * heat * (3.2 - 1.8 * hole);
    `,
  });
  /* the wheels' covers: dark, with slots like a turbine's and a ring of the trim */
  const cover = light(showsAround(new THREE.MeshPhysicalMaterial({ color: 0x22252a, roughness: 0.32, metalness: 0.75, clearcoat: 1, clearcoatRoughness: 0.03 }), live, 0.07), 'own-cover', {
    ...local,
    uniforms: { v2Radius: { value: wheels[0]?.[3] ?? 0.36 }, v2Trim: colours.v2Trim, v2Tail: lights.tail },
    head: `${local.head}\nuniform float v2Radius, v2Tail;\nuniform vec3 v2Trim;\n${line}`,
    surface: /* glsl */ `
      float r = length(v2At.yz) / v2Radius;
      float turn = atan(v2At.y, v2At.z);
      float blade = fract((turn + (r - 0.3) * 1.5 * sign(v2At.x)) * 7.0 / 6.28318);
      float slot = v2Edge1(0.17 - abs(blade - 0.5) * (0.45 / max(r, 0.2))) * v2Edge1(r - 0.27) * v2Edge1(0.60 - r);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004), slot);
      metalnessFactor *= 1.0 - slot;
      diffuseColor.rgb = mix(diffuseColor.rgb, v2Trim, v2Edge1(0.011 - abs(r - 0.655)));
      /* the disc shines through the slots when it is hot */
      v2Glow += vec3(1.0, 0.16, 0.02) * slot * smoothstep(0.45, 1.0, v2Tail) * 2.4;
    `,
  });
  const materials = { paint, carbon, metal, rubber, visor, lamp, disc, cover };
  made.push(...Object.values(materials));

  const add = (to: THREE.Object3D, material: THREE.Material, list: THREE.BufferGeometry[]) => {
    const geometry = join(list);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    to.add(mesh);
    made.push(geometry);
    return mesh;
  };

  /* ---- the body ---- */
  const tub: Ring[] = [
    [2.40, 0, 0.190, 0.085, 0.020, 0.018, 2.6],
    [2.30, 0, 0.205, 0.118, 0.040, 0.034, 2.8],
    [2.02, 0, 0.248, 0.128, 0.062, 0.056, 3.0],
    [1.60, 0, 0.330, 0.150, 0.085, 0.090, 3.4],
    [1.15, 0, 0.415, 0.195, 0.105, 0.150, 3.6],
    [0.70, 0, 0.455, 0.265, 0.125, 0.240, 3.4],
    [0.25, 0, 0.460, 0.305, 0.150, 0.290, 3.2],
    [-0.15, 0, 0.460, 0.300, 0.200, 0.290, 2.8],
    [-0.50, 0, 0.450, 0.255, 0.225, 0.270, 2.4],
    [-0.92, 0, 0.420, 0.180, 0.190, 0.220, 2.2],
    [-1.32, 0, 0.380, 0.115, 0.125, 0.150, 2.1],
    [-1.66, 0, 0.350, 0.060, 0.060, 0.080, 2],
    [-1.80, 0, 0.345, 0.040, 0.034, 0.040, 2],
  ];
  add(body, paint, [
    /* a low, flat nose; the tub; the engine under a cover drawn tight */
    loft(tub, 56, 9),
    ...both((s) => [
      /* sidepods: high and broad in front, falling away to the floor between the wheels */
      loft(
        [
          [0.60, s * 0.505, 0.475, 0.190, 0.068, 0.058, 5.0],
          [0.50, s * 0.515, 0.472, 0.212, 0.086, 0.085, 4.8],
          [0.22, s * 0.530, 0.462, 0.226, 0.094, 0.118, 4.2],
          [-0.12, s * 0.530, 0.440, 0.222, 0.092, 0.130, 3.6],
          [-0.50, s * 0.500, 0.385, 0.205, 0.086, 0.130, 3.0],
          [-0.88, s * 0.430, 0.295, 0.170, 0.076, 0.110, 2.6],
          [-1.20, s * 0.345, 0.215, 0.120, 0.052, 0.080, 2.3],
          [-1.46, s * 0.280, 0.165, 0.050, 0.020, 0.034, 2],
        ],
        48,
        9,
      ),
    ]),
    /* the airbox, three-cornered and close behind the helmet */
    loft(
      [
        [-0.06, 0, 0.770, 0.088, 0.082, 0.070, 2.2],
        [-0.13, 0, 0.768, 0.112, 0.098, 0.115, 2.2],
        [-0.34, 0, 0.735, 0.104, 0.098, 0.170, 2.1],
        [-0.70, 0, 0.660, 0.074, 0.085, 0.170, 2],
        [-1.10, 0, 0.565, 0.040, 0.050, 0.120, 2],
        [-1.44, 0, 0.470, 0.016, 0.024, 0.050, 2],
      ],
      36,
      7,
    ),
    /* the fin along its spine */
    plate(0, 0.014, [[-0.42, 0.80], [-0.72, 0.868], [-1.36, 0.880], [-1.50, 0.800], [-1.44, 0.560], [-1.10, 0.560], [-0.60, 0.68]]),
    /* front wing: the two upper flaps, turned up into the ends */
    curl(mirrored([[0, 0.232], [0.16, 0.226], [0.50, 0.200], [0.76, 0.200], [0.865, 0.222], [0.900, 0.285]]), (t) => 0.135 - 0.05 * (Math.abs(t - 0.5) * 2) ** 3, 0.011, (t) => 2.035 - 0.10 * Math.abs(t - 0.5) * 2, 0.50),
    /* rear wing: one ribbon, up one side, over and down the other */
    curl(mirrored([[0, 0.925], [0.30, 0.925], [0.43, 0.918], [0.495, 0.875], [0.515, 0.800], [0.505, 0.68], [0.480, 0.52]]), (t) => 0.30 + 0.05 * (Math.abs(t - 0.5) * 2) ** 2, 0.017, -1.60, 0.16, 110),
    curl(mirrored([[0, 0.985], [0.25, 0.985], [0.41, 0.978], [0.462, 0.955]]), 0.15, 0.012, -1.775, 0.62, 60),
    /* mirrors */
    ...both((s) => [loft([[0.62, s * 0.545, 0.655, 0.040, 0.016, 0.016, 2.4], [0.59, s * 0.545, 0.655, 0.078, 0.030, 0.028, 2.8], [0.55, s * 0.545, 0.655, 0.084, 0.034, 0.030, 3.2]], 24, 4)]),
  ]);

  add(body, carbon, [
    /* the tub's lower half between the sidepods and the floor: cut in, so air (and light) goes under them */
    ...both((s) => [
      loft([[0.52, s * 0.30, 0.25, 0.10, 0.20, 0.17, 3], [0.10, s * 0.34, 0.24, 0.13, 0.20, 0.16, 3], [-0.40, s * 0.33, 0.22, 0.12, 0.16, 0.14, 2.6], [-0.95, s * 0.26, 0.18, 0.08, 0.10, 0.10, 2.3], [-1.25, s * 0.20, 0.15, 0.03, 0.03, 0.05, 2]], 32, 6),
    ]),
    /* the floor, its raised edge and the fences at its mouth */
    sheet(0.068, 0.020, [[-0.18, 1.12], [0.18, 1.12], [0.50, 0.92], [0.70, 0.62], [0.72, 0.30], [0.66, -0.10], [0.72, -0.55], [0.60, -0.84], [0.50, -1.60], [-0.50, -1.60], [-0.60, -0.84], [-0.72, -0.55], [-0.66, -0.10], [-0.72, 0.30], [-0.70, 0.62], [-0.50, 0.92]]),
    ...both((s) => [
      tube([[s * 0.70, 0.105, 0.58], [s * 0.745, 0.135, 0.28], [s * 0.735, 0.150, -0.15], [s * 0.735, 0.140, -0.52], [s * 0.66, 0.100, -0.76]], 0.013, 40),
      plate(s * 0.27, 0.010, [[1.08, 0.075], [1.02, 0.17], [0.78, 0.225], [0.62, 0.215], [0.60, 0.075]]),
      plate(s * 0.40, 0.010, [[0.99, 0.075], [0.93, 0.16], [0.70, 0.210], [0.52, 0.200], [0.50, 0.075]]),
      plate(s * 0.53, 0.010, [[0.89, 0.075], [0.83, 0.15], [0.64, 0.195], [0.44, 0.185], [0.42, 0.075]]),
    ]),
    /* the diffuser */
    wing(0.50, 0.50, 0.012, 0.185, -1.64, 0.46),
    ...both((s) => [
      plate(s * 0.50, 0.010, [[-1.16, 0.07], [-1.16, 0.15], [-1.60, 0.27], [-1.88, 0.34], [-1.90, 0.26], [-1.86, 0.10]]),
      plate(s * 0.30, 0.008, [[-1.30, 0.07], [-1.30, 0.12], [-1.86, 0.29], [-1.86, 0.13]]),
      plate(s * 0.12, 0.008, [[-1.30, 0.07], [-1.30, 0.12], [-1.86, 0.29], [-1.86, 0.13]]),
    ]),
    /* front wing: the plane and its first flap, one with their ends */
    curl(mirrored([[0, 0.118], [0.20, 0.112], [0.50, 0.092], [0.78, 0.090], [0.880, 0.112], [0.912, 0.180], [0.912, 0.265]]), (t) => 0.25 - 0.03 * Math.abs(t - 0.5) * 2, 0.015, (t) => 2.265 - 0.13 * Math.abs(t - 0.5) * 2, 0.07, 100),
    curl(mirrored([[0, 0.172], [0.18, 0.166], [0.50, 0.140], [0.77, 0.140], [0.872, 0.162], [0.905, 0.225]]), 0.145, 0.012, (t) => 2.135 - 0.115 * Math.abs(t - 0.5) * 2, 0.30, 90),
    /* the lower rear wing, and two necks that take the upper one from above */
    curl(mirrored([[0, 0.545], [0.24, 0.535], [0.40, 0.500], [0.480, 0.44]]), 0.15, 0.012, -1.66, 0.42, 60),
    ...both((s) => [plate(s * 0.060, 0.012, [[-1.40, 0.42], [-1.30, 0.70], [-1.34, 0.90], [-1.43, 0.962], [-1.56, 0.968], [-1.60, 0.945], [-1.51, 0.930], [-1.44, 0.86], [-1.42, 0.70], [-1.56, 0.42]])]),
    /* the cockpit, its rim, and the hoop over it, flattened */
    ball(0, 0.575, 0.28, 0.205, 0.060, 0.40),
    tube([[0, 0.640, 0.80], [0.15, 0.640, 0.62], [0.205, 0.632, 0.25], [0.175, 0.655, -0.08], [0, 0.670, -0.14], [-0.175, 0.655, -0.08], [-0.205, 0.632, 0.25], [-0.15, 0.640, 0.62], [0, 0.640, 0.80]], 0.022, 80),
    tube([[0.218, 0.630, -0.12], [0.240, 0.745, 0.02], [0.205, 0.815, 0.28], [0.110, 0.838, 0.52], [0, 0.842, 0.60], [-0.110, 0.838, 0.52], [-0.205, 0.815, 0.28], [-0.240, 0.745, 0.02], [-0.218, 0.630, -0.12]], 0.024, 90),
    tube([[0, 0.834, 0.605], [0, 0.775, 0.72], [0, 0.600, 0.86]], 0.017, 20),
    /* the wheel, and the hands on it */
    block(0, 0.655, 0.40, 0.19, 0.085, 0.022),
    ...both((s) => [ball(s * 0.100, 0.655, 0.392, 0.026, 0.044, 0.034), rod([s * 0.105, 0.645, 0.375], [s * 0.165, 0.60, 0.12], 0.030)]),
    ball(0, 0.60, 0.02, 0.185, 0.085, 0.13),
    /* what the sidepods and the airbox breathe through */
    ...both((s) => [loft([[0.570, s * 0.505, 0.475, 0.168, 0.050, 0.041, 5.0], [0.610, s * 0.505, 0.475, 0.168, 0.050, 0.041, 5.0]], 40, 1)]),
    ball(0, 0.772, -0.056, 0.074, 0.066, 0.014),
    ...both((s) => [rod([s * 0.27, 0.575, 0.52], [s * 0.480, 0.645, 0.585], 0.007, 2), rod([s * 0.44, 0.555, 0.52], [s * 0.545, 0.632, 0.585], 0.006, 2)]),
    /* aerials */
    rod([0, 0.505, 1.02], [0, 0.575, 0.99], 0.004),
    block(0, 0.285, -1.62, 0.14, 0.11, 0.28),
  ]);
  add(body, metal, [
    (() => {
      const g = new THREE.CylinderGeometry(0.056, 0.048, 0.20, 32, 1, true);
      g.rotateX(Math.PI / 2 - 0.12);
      g.translate(0, 0.438, -1.735);
      return g;
    })(),
  ]);
  const helmet = add(body, paint, [ball(0, 0.735, 0.075, 0.104, 0.114, 0.126)]);
  helmet.name = 'helmet';
  add(body, visor, [ball(0, 0.744, 0.097, 0.097, 0.048, 0.112), ...both((s) => [loft([[0.553, s * 0.545, 0.655, 0.074, 0.026, 0.023, 3.2], [0.546, s * 0.545, 0.655, 0.074, 0.026, 0.023, 3.2]], 24, 1)])]);
  add(body, lamp, [
    ...both((s) => [tube([[s * 0.100, 0.232, 2.27], [s * 0.128, 0.262, 2.10], [s * 0.136, 0.300, 1.86]], 0.0060, 16)]),
    /* behind: one light in the middle, a line down each side of the wing */
    block(0, 0.345, -1.822, 0.085, 0.050, 0.02),
    ...both((s) => [tube([[s * 0.516, 0.84, -1.772], [s * 0.518, 0.74, -1.776], [s * 0.500, 0.60, -1.782]], 0.0065, 16), tube([[s * 0.735, 0.470, 0.40], [s * 0.758, 0.455, 0.10], [s * 0.752, 0.420, -0.25], [s * 0.708, 0.355, -0.60]], 0.0048, 24)]),
  ]);

  /* the arms that hold the wheels: from each hub into the tub's own side, wherever that is at their place along the car */
  const side = (z: number) => {
    const at = (z - body.position.z) / body.scale.z;
    const i = Math.min(tub.length - 2, Math.max(0, tub.findIndex((r, k) => k + 1 < tub.length && at <= r[0] && at >= tub[k + 1][0])));
    const f = Math.min(1, Math.max(0, (tub[i][0] - at) / (tub[i][0] - tub[i + 1][0])));
    const [y, wide, up, down] = [2, 3, 4, 5].map((k) => tub[i][k] + (tub[i + 1][k] - tub[i][k]) * f);
    return { y, wide, up, down };
  };
  add(
    group,
    carbon,
    wheels.flatMap(([x, y, z]) => {
      const s = Math.sign(x);
      const hub = x - s * 0.12;
      /* a place just under the tub's skin: how far out (of its half width), and how far above or below its middle (of what it goes) */
      const into = (at: number, out: number, high: number): [number, number, number] => {
        const t = side(at);
        return [s * t.wide * out * body.scale.x, body.position.y + (t.y + (high > 0 ? t.up : t.down) * high) * body.scale.y, at];
      };
      return [
        rod(into(z - 0.28, 0.72, 0.50), [hub, y + 0.09, z], 0.011, 2.2),
        rod(into(z + 0.24, 0.72, 0.50), [hub, y + 0.09, z], 0.011, 2.2),
        rod(into(z - 0.30, 0.72, -0.55), [hub, y - 0.13, z], 0.011, 2.2),
        rod(into(z + 0.26, 0.72, -0.55), [hub, y - 0.13, z], 0.011, 2.2),
        rod(into(z + 0.02, 0.62, 0.62), [hub, y - 0.10, z], 0.009),
        rod(into(z, 0.4, 0), [hub, y, z], z > 0 ? 0.008 : 0.020),
      ];
    }),
  );

  /* ---- the wheels ---- */
  const rigs = wheels.map(([x, y, z, radius], i): WheelRig => {
    const s = Math.sign(x);
    const front = z > 0;
    const half = front ? 0.135 : 0.165;
    const rolling = new THREE.Group();
    rolling.name = `wheel-rolling-${i}`;
    const steering = new THREE.Group();
    steering.name = `wheel-steering-${i}`;
    const lathe = (points: [number, number][], segments = 56) => {
      const g = new THREE.LatheGeometry(points.map(([r, at]) => new THREE.Vector2(r, at)), segments);
      g.rotateZ(-Math.PI / 2);
      return g;
    };
    const rim = radius * 0.72;
    add(rolling, rubber, [
      lathe([
        [rim, -half * 0.80],
        [rim + 0.02, -half * 0.98],
        [radius * 0.80, -half * 1.03],
        [radius * 0.93, -half * 0.97],
        [radius * 0.985, -half * 0.84],
        [radius, -half * 0.60],
        [radius * 1.002, 0],
        [radius, half * 0.60],
        [radius * 0.985, half * 0.84],
        [radius * 0.93, half * 0.97],
        [radius * 0.80, half * 1.03],
        [rim + 0.02, half * 0.98],
        [rim, half * 0.80],
      ]),
    ]);
    /* the rim: a barrel and a lip; a dished cover; the nut */
    add(rolling, metal, [
      lathe([[rim * 1.01, -half * 0.94], [rim * 1.02, -half * 0.86], [rim * 0.95, -half * 0.70], [rim * 0.93, 0], [rim * 0.95, half * 0.70], [rim * 1.02, half * 0.86], [rim * 1.01, half * 0.94]]),
      (() => {
        const g = new THREE.CylinderGeometry(0.030, 0.040, 0.05, 6);
        g.rotateZ(-s * (Math.PI / 2));
        g.translate(s * half * 0.72, 0, 0);
        return g;
      })(),
    ]);
    const dish: [number, number][] = [[0.030, half * 0.62], [rim * 0.30, half * 0.60], [rim * 0.62, half * 0.70], [rim * 0.88, half * 0.86], [rim * 0.985, half * 0.88]];
    add(rolling, cover, [lathe(s > 0 ? [...dish].reverse() : dish.map(([r, at]): [number, number] => [r, -at]), 72)]);
    /* behind them the disc, which turns, and the caliper, which does not */
    add(rolling, disc, [
      (() => {
        const g = new THREE.CylinderGeometry(rim * 0.80, rim * 0.80, 0.022, 40);
        g.rotateZ(Math.PI / 2);
        g.translate(s * half * 0.10, 0, 0);
        return g;
      })(),
    ]);
    add(steering, paint, [block(s * half * 0.10, rim * 0.10, front ? -rim * 0.66 : rim * 0.66, 0.06, rim * 0.66, rim * 0.26)]);
    add(steering, carbon, [
      block(-s * half * 0.42, 0, 0, 0.07, rim * 0.92, rim * 0.50),
    ]);
    const centre = new THREE.Vector3(x, y, z);
    for (const g of [rolling, steering]) {
      g.position.copy(centre);
      group.add(g);
    }
    return { simWheel: i, steers: front, rolling, steering, rollingPivot: centre.clone(), steeringPivot: centre.clone() };
  });

  return {
    wheels: rigs,
    reflective: Object.values(materials),
    live,
    paint: repaint,
    dispose() {
      for (const thing of made) thing.dispose();
    },
  };
}
