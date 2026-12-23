/* The city's towers: each on its lot, of one of five shapes and four kinds of wall. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { random } from '../../noise';
import { vec, type Rgb } from '../../place';
import { wallsGlsl } from './walls';

export interface Lot {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /* 0 to 1: which one it is */
  tone: number;
}

/* what a part of a tower is */
const BODY = 0;
const LANTERN = 1;
const MAST = 2;
const PLANT = 3;

/** A block one metre each way, standing on the ground, with so many sides: 4 a box, 8 one with its corners cut, more: round. */
function prism(sides: number): THREE.BufferGeometry {
  if (sides === 4) return new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
  const ring: [number, number][] = sides === 8
    ? [[0.5, -0.32], [0.5, 0.32], [0.32, 0.5], [-0.32, 0.5], [-0.5, 0.32], [-0.5, -0.32], [-0.32, -0.5], [0.32, -0.5]]
    : Array.from({ length: sides }, (_, i) => [Math.cos((i / sides) * Math.PI * 2) * 0.5, Math.sin((i / sides) * Math.PI * 2) * 0.5]);
  const position: number[] = [];
  const normal: number[] = [];
  ring.forEach(([x0, z0], i) => {
    const [x1, z1] = ring[(i + 1) % ring.length];
    const l = Math.hypot(x1 - x0, z1 - z0);
    const n = [(z1 - z0) / l, 0, -(x1 - x0) / l];
    position.push(x0, 0, z0, x0, 1, z0, x1, 1, z1, x0, 0, z0, x1, 1, z1, x1, 0, z1, 0, 1, 0, x1, 1, z1, x0, 1, z0);
    for (let k = 0; k < 6; k++) normal.push(...n);
    for (let k = 0; k < 3; k++) normal.push(0, 1, 0);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  return g;
}

/** The towers on their lots, `ground` their foot. `walls`: three colours of stone; `neon`: of their lanterns; `lit`: how many windows are. */
export function towers(lots: Lot[], ground: number, shadow: StillShadow, made: { dispose(): void }[], walls: Rgb[], neon: Rgb[], lit: number, seed: number): THREE.Object3D[] {
  const middle = [0, 1].map((k) => lots.reduce((n, l) => n + (k ? l.z : l.x), 0) / Math.max(1, lots.length));
  type Part = [number, number, number, number, number, number, number, number];
  const parts = new Map<number, Part[]>([[4, []], [8, []], [16, []]]);
  const next = random(seed + 77);
  const put = (sides: number, x: number, y: number, z: number, w: number, h: number, d: number, tone: number, kind: number) => parts.get(sides)!.push([x, ground + y, z, w, h, d, tone, kind]);
  /* what stands on a roof: lifts' heads, coolers */
  const top = (x: number, y: number, z: number, w: number, d: number, tone: number) => {
    put(4, x + (next() - 0.5) * w * 0.3, y, z + (next() - 0.5) * d * 0.3, w * (0.25 + next() * 0.2), 3 + next() * 3, d * (0.25 + next() * 0.2), tone, PLANT);
    if (next() < 0.6) put(4, x + (next() - 0.5) * w * 0.6, y, z + (next() - 0.5) * d * 0.6, 4, 2.2, 3, tone, PLANT);
  };
  for (const { x, z, w, d, h, tone } of lots) {
    if (h < 62) {
      put(4, x, 0, z, w, h, d, tone, BODY);
      /* nothing on those too far off to see it */
      if (Math.hypot(x - middle[0], z - middle[1]) > 1900) continue;
      /* a wing that is lower, or a set-back floor */
      if (next() < 0.5) put(4, x, h, z, w * 0.74, 3.5 + 3.5 * Math.floor(next() * 2), d * 0.74, tone, BODY);
      else top(x, h, z, w, d, tone);
      continue;
    }
    /* a broad foot on the street */
    put(4, x, 0, z, w * 1.10, 10 + next() * 10, d * 1.10, (tone * 3.7) % 1, BODY);
    const way = next();
    const mast = h > 150 && next() < 0.7;
    if (way < 0.30) {
      /* in steps, each to one side of the last */
      const steps = h > 130 ? 4 : 3;
      let [cx, cz, cw, cd, foot] = [x, z, w * 0.94, d * 0.94, 0];
      for (let i = 0; i < steps; i++) {
        const tall = (h * [0.52, 0.24, 0.15, 0.09][i]) / (steps === 3 ? 0.91 : 1);
        put(i > 1 && tone > 0.5 ? 8 : 4, cx, foot, cz, cw, tall, cd, tone, BODY);
        foot += tall;
        const [nw, nd] = [cw * (0.72 + next() * 0.12), cd * (0.72 + next() * 0.12)];
        cx += (next() - 0.5) * (cw - nw) * 0.9;
        cz += (next() - 0.5) * (cd - nd) * 0.9;
        [cw, cd] = [nw, nd];
      }
      put(4, cx, foot, cz, cw * 0.9, 5, cd * 0.9, tone, next() < 0.5 ? LANTERN : PLANT);
      if (mast) put(4, cx, foot + 5, cz, 1.4, 26 + next() * 22, 1.4, tone, MAST);
    } else if (way < 0.52) {
      /* a slab, and beside it the shaft its lifts run in */
      const flat = next() < 0.5;
      const [sw, sd] = flat ? [w * 0.92, d * 0.52] : [w * 0.52, d * 0.92];
      put(4, x, 0, z, sw, h, sd, tone, BODY);
      put(4, x + (flat ? 0 : sw * 0.62), 0, z + (flat ? sd * 0.62 : 0), flat ? w * 0.24 : w * 0.18, h + 9, flat ? d * 0.18 : d * 0.24, tone, PLANT);
      top(x, h, z, sw, sd, tone);
    } else if (way < 0.72) {
      /* round, or with its corners cut, under a crown of light */
      const sides = next() < 0.5 ? 16 : 8;
      const size = Math.min(w, d) * 0.92;
      put(sides, x, 0, z, size, h * 0.93, size, tone, BODY);
      put(sides, x, h * 0.93, z, size * 0.90, 3.2, size * 0.90, tone, LANTERN);
      put(sides, x, h * 0.93 + 3.2, z, size * 0.82, h * 0.07, size * 0.82, tone, BODY);
      if (mast) put(4, x, h + 3.2, z, 1.4, 22 + next() * 30, 1.4, tone, MAST);
      else top(x, h + 3.2, z, size * 0.6, size * 0.6, tone);
    } else if (way < 0.86) {
      /* ever slimmer, to a point */
      const steps = 7;
      for (let i = 0; i < steps; i++) {
        const s = 0.94 - 0.60 * (i / steps) ** 1.5;
        put(8, x, (h * i) / steps, z, w * s, h / steps, d * s, tone, BODY);
      }
      put(8, x, h, z, w * 0.22, h * 0.05, d * 0.22, tone, LANTERN);
      put(4, x, h * 1.05, z, 1.5, h * 0.12 + 10, 1.5, tone, MAST);
    } else {
      /* two of them, a bridge between */
      const [gx, gz] = w > d ? [w * 0.27, 0] : [0, d * 0.27];
      const [tw, td] = w > d ? [w * 0.40, d * 0.80] : [w * 0.80, d * 0.40];
      for (const s of [-1, 1]) {
        const tall = h * (s < 0 ? 1 : 0.86);
        put(4, x + gx * s, 0, z + gz * s, tw, tall, td, tone, BODY);
        top(x + gx * s, tall, z + gz * s, tw, td, tone);
      }
      put(4, x, h * 0.58, z, w > d ? w * 0.3 : tw * 0.5, 8, w > d ? td * 0.5 : d * 0.3, tone, BODY);
    }
  }
  const material = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }), shadow, 'tower', {
    cheap: true,
    vertexHead: 'attribute vec2 which;\nvarying vec2 v2Which;\nvarying vec3 v2At;\nvarying vec3 v2Size;',
    vertex: 'v2Which = which; v2At = position; v2Size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));',
    head: `varying vec2 v2Which; varying vec3 v2At; varying vec3 v2Size;\n${wallsGlsl}`,
    surface: /* glsl */ `
      float tone = v2Which.x, part = v2Which.y;
      float third = fract(tone * 5.3);
      vec3 wall = (third < 0.4 ? ${vec(walls[0])} : third < 0.75 ? ${vec(walls[1])} : ${vec(walls[2])}) * (1.7 + 2.2 * fract(tone * 9.7));
      vec3 lantern = fract(tone * 7.0) < 0.5 ? ${vec(neon[0])} : ${vec(neon[1 % neon.length])};
      float up = v2At.y * v2Size.y;
      if (part > 1.5 && part < 2.5) {
        diffuseColor.rgb = vec3(0.10);
        v2Glow += vec3(1.0, 0.05, 0.03) * smoothstep(v2Size.y - 2.2, v2Size.y - 1.6, up) * 3.0;
      } else if (v2Up.y > 0.5) {
        diffuseColor.rgb = wall * 0.7;
      } else if (part > 2.5) {
        diffuseColor.rgb = wall * (0.75 + 0.12 * step(0.5, fract(up / 1.2)));
      } else if (part > 0.5) {
        diffuseColor.rgb = wall * 0.5;
        v2Glow += mix(lantern, vec3(1.0, 0.86, 0.66), 0.45) * 0.9;
      } else {
        /* no two alike: each kind of wall again and again, and few of stone among the highest */
        float k = fract(tone * 13.7);
        k = k < 0.18 ? 0.10 : k < 0.45 ? 0.35 : k < 0.86 ? 0.62 : 0.85;
        vec3 shine;
        vec3 place = vec3(v2World.x, up, v2World.z);
        vec3 c = v2Building(place, v2Up, v2Ray, k, wall, wall * 1.5, mix(vec3(0.020, 0.030, 0.042), vec3(0.030, 0.034, 0.034), fract(tone * 3.1)), ${lit.toFixed(3)} * (0.25 + 1.1 * fract(tone * 23.0)), 0.55, shine);
        /* every so many floors one for the machines, blind and dark; piers that run up past all of them */
        float engine = step(0.93, fract(up / (3.5 * 15.0) + tone)) * step(40.0, v2Size.y);
        c = mix(c, wall * 0.45, engine);
        shine *= 1.0 - engine;
        float along = abs(v2Up.x) > abs(v2Up.z) ? v2World.z : v2World.x;
        float w = fwidth(along) / 7.0;
        float pier = (1.0 - smoothstep(0.055, 0.055 + w * 1.2 + 0.002, abs(fract(along / 7.0) - 0.5))) * step(fract(tone * 31.0), 0.45);
        c = mix(c, wall * 1.35, pier);
        shine *= 1.0 - pier;
        /* a wall to the roof's edge */
        float brow = smoothstep(v2Size.y - 1.6, v2Size.y - 1.2, up);
        c = mix(c, wall * 1.4, brow);
        shine *= 1.0 - brow;
        diffuseColor.rgb = c;
        v2Glow += shine;
        /* darker down in the streets */
        v2Sky *= 0.55 + 0.45 * smoothstep(0.0, 60.0, v2World.y);
      }
    `,
  });
  made.push(material);
  const matrix = new THREE.Matrix4();
  const out: THREE.Object3D[] = [];
  for (const [sides, list] of parts) {
    if (!list.length) continue;
    const g = prism(sides);
    const which = new Float32Array(list.length * 2);
    const mesh = new THREE.InstancedMesh(g, material, list.length);
    list.forEach(([x, y, z, w, h, d, tone, kind], i) => {
      mesh.setMatrixAt(i, matrix.makeScale(w, h, d).setPosition(x, y, z));
      which[i * 2] = tone;
      which[i * 2 + 1] = kind;
    });
    g.setAttribute('which', new THREE.InstancedBufferAttribute(which, 2));
    mesh.frustumCulled = false;
    out.push(mesh);
    made.push(g, mesh);
  }
  return out;
}
