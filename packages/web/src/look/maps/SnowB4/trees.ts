/*
 * Trees, each about one metre tall and drawn larger. A soft dark heart, and
 * round it small cards with sprays of leaves cut out of them (one picture,
 * made here), all lit as the round crown they are part of: so the outline is
 * leaves, and no facet shows. The attribute `leaf` is the colour (0 the trunk,
 * from 0.1 dark to 1 light leaves), `spray` the place in the picture (one
 * added; nought: whole).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { inTheLight, swaying, type StillShadow } from '../../light';
import { fbm, random } from '../../noise';
import { vec, type Rgb } from '../../place';

/* ---- the picture: leaves, a fir's bough, a palm's frond, side by side ---- */
const TILE = 256;
const TILES = 4;
const LEAVES = 0;
const BOUGH = 1;
const FROND = 2;

let picture: THREE.DataTexture | null = null;
/** Red: how light each leaf is; alpha: where there is leaf (a half at its edge). Made once, kept for the next map. */
function sprays(): THREE.DataTexture {
  if (picture) return picture;
  const wide = TILE * TILES;
  const data = new Uint8Array(wide * TILE * 4);
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = 128;
  const next = random(4711);
  /* one leaf: from (x, y) along `a`, pointed at both ends; places are 0 to 1 in the tile */
  const leaf = (tile: number, x: number, y: number, a: number, long: number, broad: number, shade: number) => {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const [mx, my] = [x + (c * long) / 2, y + (s * long) / 2];
    const reach = long / 2 + 0.02;
    for (let j = Math.max(3, Math.floor((my - reach) * TILE)); j <= Math.min(TILE - 4, (my + reach) * TILE); j++)
      for (let i = Math.max(3, Math.floor((mx - reach) * TILE)); i <= Math.min(TILE - 4, (mx + reach) * TILE); i++) {
        const [dx, dy] = [(i + 0.5) / TILE - x, (j + 0.5) / TILE - y];
        const along = (dx * c + dy * s) / long;
        const across = dy * c - dx * s;
        if (along < -0.1 || along > 1.1) continue;
        const half = broad * 0.5 * Math.sin(Math.PI * Math.min(1, Math.max(0, along)) ** 0.8);
        const edge = 0.5 + (half - Math.abs(across)) * TILE * 0.22;
        if (edge <= 0) continue;
        const at = (j * wide + tile * TILE + i) * 4;
        const alpha = Math.min(1, edge);
        if (alpha * 255 < data[at + 3] && alpha < 0.5) continue;
        /* lighter to the tip, a darker rib, one half in the other's shade */
        const rib = Math.abs(across) < broad * 0.05 ? -0.08 : 0;
        const tone = shade + (along - 0.5) * 0.22 + rib + (across > 0 ? 0.05 : -0.05);
        data[at] = data[at + 1] = data[at + 2] = Math.max(0, Math.min(255, tone * 255));
        data[at + 3] = Math.max(data[at + 3], alpha * 255);
      }
  };
  /* strewn over a round, each mostly outward but no two alike, so it is foliage and not a flower */
  const strewn = 120;
  for (let i = 0; i < strewn; i++) {
    const a = i * 2.39996 + next() * 0.9;
    const r = 0.415 * Math.sqrt(((i * 47) % strewn) / strewn);
    const long = 0.085 + next() * 0.05;
    const to = a + (next() - 0.5) * (r < 0.25 ? 6.2 : 2.6);
    leaf(LEAVES, 0.5 + Math.cos(a) * r - Math.cos(to) * long * 0.4, 0.5 + Math.sin(a) * r - Math.sin(to) * long * 0.4, to, long, 0.046 + next() * 0.018, 0.34 + (i / strewn) * 0.24 + (next() - 0.5) * 0.24);
  }
  /* boughs: twigs either side of a stem, shorter to the tip, needles on each */
  for (let i = 0; i < 15; i++) {
    const t = i / 15;
    const y = 0.03 + t * 0.84;
    const long = 0.44 * (1 - t) ** 0.7 + 0.06;
    for (const side of [-1, 1]) {
      const a = Math.PI / 2 - side * (0.98 - t * 0.35 + (next() - 0.5) * 0.12);
      const shade = 0.42 + next() * 0.16;
      leaf(BOUGH, 0.5, y, a, long, 0.026, shade - 0.08);
      for (let k = 1; k < 8; k++) {
        const s = (k / 8) * long;
        for (const q of [-1, 1]) leaf(BOUGH, 0.5 + Math.cos(a) * s, y + Math.sin(a) * s, a + q * 0.75, 0.066 * (1.1 - k / 14), 0.015, shade + (k / 8) * 0.16);
      }
    }
  }
  leaf(BOUGH, 0.5, 0.0, Math.PI / 2, 0.98, 0.035, 0.3);
  /* a frond: long leaflets off a rib */
  for (let i = 0; i < 34; i++) {
    const t = i / 34;
    const long = 0.46 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.13)) ** 0.7 + 0.03;
    for (const side of [-1, 1]) leaf(FROND, 0.5, 0.02 + t * 0.90, Math.PI / 2 - side * (1.05 - t * 0.55 + (next() - 0.5) * 0.10), long, 0.034, 0.44 + next() * 0.2);
  }
  leaf(FROND, 0.5, 0.0, Math.PI / 2, 0.98, 0.03, 0.62);
  picture = new THREE.DataTexture(data, wide, TILE, THREE.RGBAFormat);
  picture.generateMipmaps = true;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.magFilter = THREE.LinearFilter;
  picture.anisotropy = 4;
  picture.needsUpdate = true;
  return picture;
}

/* ---- shapes ---- */

/** Triangles under way: each corner's place, normal, colour and place in the picture. */
class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly leaf: number[] = [];
  private readonly spray: number[] = [];

  corner(p: THREE.Vector3, n: THREE.Vector3, leaf: number, tile = -1, u = 0, v = 0): void {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.leaf.push(leaf);
    if (tile < 0) this.spray.push(0, 0);
    else this.spray.push(1 + (tile + u) / TILES, 1 + v);
  }

  /** a, b, c, d round a square whose places in the picture are (u0, v0) to (u1, v1) */
  card(p: THREE.Vector3[], n: THREE.Vector3[], leaf: number[], tile: number, u0 = 0, v0 = 0, u1 = 1, v1 = 1): void {
    const at = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (const k of [0, 1, 2, 0, 2, 3]) this.corner(p[k], n[k], leaf[k], tile, at[k][0], at[k][1]);
  }

  /** A whole shape; its own normals unless `normal` gives others. */
  whole(g: THREE.BufferGeometry, leaf: (p: THREE.Vector3) => number, normal?: (p: THREE.Vector3) => THREE.Vector3): void {
    const flat = g.index ? g.toNonIndexed() : g;
    const [at, own] = [flat.getAttribute('position'), flat.getAttribute('normal')];
    for (let i = 0; i < at.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(at, i);
      this.corner(p, normal ? normal(p) : new THREE.Vector3().fromBufferAttribute(own, i), leaf(p));
    }
  }

  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('leaf', new THREE.Float32BufferAttribute(this.leaf, 1));
    g.setAttribute('spray', new THREE.Float32BufferAttribute(this.spray, 2));
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** A stem from one place to another. */
function limb(shape: Shape, from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, sides: number): void {
  const way = to.clone().sub(from);
  const g = new THREE.CylinderGeometry(r1, r0, way.length(), sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, way.clone().normalize()));
  g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
  shape.whole(g, () => 0);
}

/** A broad tree: oak, maple, cherry. `fine`: for those near the track. */
export function broad(seed: number, fine: boolean): THREE.BufferGeometry {
  const next = random(seed);
  const shape = new Shape();
  const lean = v3((next() - 0.5) * 0.05, 0, (next() - 0.5) * 0.05);
  limb(shape, v3(), v3(lean.x, 0.60, lean.z), 0.030, 0.008, fine ? 7 : 3);
  /* a foot that widens into the ground */
  if (fine) limb(shape, v3(0, -0.02, 0), v3(lean.x * 0.12, 0.05, lean.z * 0.12), 0.044, 0.028, 7);

  /* the crown: heaps, a great one on top and others round it */
  const heaps: { at: THREE.Vector3; r: number }[] = [{ at: v3(lean.x, 0.70, lean.z), r: 0.25 }];
  const round = fine ? 6 : 3;
  for (let i = 0; i < round; i++) {
    const a = (i / round) * Math.PI * 2 + next() * 0.7;
    const out = 0.17 + next() * 0.07;
    heaps.push({ at: v3(lean.x + Math.cos(a) * out, 0.49 + next() * 0.20, lean.z + Math.sin(a) * out), r: (0.155 + next() * 0.05) * (fine ? 1 : 1.12) });
  }
  if (fine) for (const { at } of heaps.slice(1)) if (next() < 0.7) limb(shape, v3(lean.x * 0.7, 0.30, lean.z * 0.7), at.clone().lerp(v3(lean.x, at.y, lean.z), 0.35), 0.013, 0.006, 3);

  const FLAT = 0.86;
  const middle = v3(lean.x, 0.55, lean.z);
  /* the way a place on a heap looks: its heap's, the whole crown's, and a little up */
  const looks = (p: THREE.Vector3, at: THREE.Vector3) =>
    p.clone().sub(at).normalize().multiplyScalar(0.62).add(p.clone().sub(middle).normalize().multiplyScalar(0.55)).add(v3(0, 0.22, 0)).normalize();
  /* light at the top and outside, dark within */
  const tone = (p: THREE.Vector3) => Math.max(0, Math.min(1, (p.y - 0.30) / 0.62));

  heaps.forEach(({ at, r }, i) => {
    const g = new THREE.IcosahedronGeometry(r * (!fine ? 0.64 : i > 0 ? 0.52 : 0.74), fine && i === 0 ? 1 : 0);
    const p = g.getAttribute('position');
    for (let k = 0; k < p.count; k++) {
      const [x, y, z] = [p.getX(k), p.getY(k), p.getZ(k)];
      const f = 0.84 + fbm(x * 9 + i * 7 + 20, (y + z) * 9 + 20, 2, seed) * 0.32;
      p.setXYZ(k, x * f, y * f * FLAT, z * f);
    }
    g.translate(at.x, at.y, at.z);
    shape.whole(g, (q) => 0.14 + tone(q) * 0.42, (q) => looks(q, at));
  });

  /* the sprays: evenly round each heap, none inside another */
  const side = fine ? 0.070 : 0.132;
  const turn = new THREE.Quaternion();
  for (const own of heaps) {
    const many = Math.round((own.r / 0.25) ** 2 * (fine ? 78 : 12));
    const start = next() * 6.28;
    for (let i = 0; i < many; i++) {
      const y = 1 - ((i + 0.5) / many) * 1.92;
      const flat = Math.sqrt(Math.max(0, 1 - y * y));
      const a = start + i * 2.39996;
      const out = v3(Math.cos(a) * flat, y, Math.sin(a) * flat);
      const p = own.at.clone().add(v3(out.x, out.y * FLAT, out.z).multiplyScalar(own.r * (0.80 + next() * 0.26)));
      if (heaps.some((h) => h !== own && v3(p.x - h.at.x, (p.y - h.at.y) / FLAT, p.z - h.at.z).length() < h.r * 0.70)) continue;
      /* it lies on the heap, turned a little any way, its lower edge out */
      const facing = out.clone().add(v3(next() - 0.5, next() * 0.7 - 0.15, next() - 0.5).multiplyScalar(0.95)).normalize();
      turn.setFromUnitVectors(v3(0, 0, 1), facing);
      const spin = next() * 6.28;
      const size = side * (0.80 + next() * 0.45);
      const right = v3(Math.cos(spin), Math.sin(spin), 0).applyQuaternion(turn).multiplyScalar(size);
      const top = v3(-Math.sin(spin), Math.cos(spin), 0).applyQuaternion(turn).multiplyScalar(size);
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => p.clone().addScaledVector(right, u).addScaledVector(top, v));
      const light = 0.30 + tone(p) * 0.58 + (next() - 0.5) * 0.20;
      shape.card(corners, corners.map((c) => looks(c, own.at)), corners.map(() => Math.max(0.12, Math.min(1, light))), LEAVES);
    }
  }
  return shape.done();
}

/** A spruce; `fine`: for those near the track. */
export function spruce(seed: number, fine: boolean): THREE.BufferGeometry {
  const next = random(seed);
  const shape = new Shape();
  limb(shape, v3(), v3(0, 0.30, 0), 0.017, 0.012, fine ? 7 : 3);
  const wide = (y: number) => 0.205 * Math.max(0, 1 - (y - 0.10) / 0.90) ** 0.86 + 0.012;
  const looks = (p: THREE.Vector3) => {
    const r = Math.hypot(p.x, p.z) + 1e-4;
    const out = Math.min(1, r / 0.05);
    return v3((p.x / r) * out, 0.55, (p.z / r) * out).normalize();
  };
  const tone = (p: THREE.Vector3) => 0.16 + 0.42 * Math.min(1, Math.hypot(p.x, p.z) / wide(p.y)) + p.y * 0.34;
  /* the heart: what is dark between the boughs */
  shape.whole(new THREE.ConeGeometry(0.095, 0.74, fine ? 7 : 4, 1, true).translate(0, 0.52, 0), (p) => 0.12 + p.y * 0.16, looks);
  const floors = fine ? 11 : 6;
  let turned = next() * 6.28;
  for (let i = 0; i < floors; i++) {
    const t = i / floors;
    const y = 0.135 + t * 0.80;
    const many = fine ? Math.round(6.4 - t * 3) : t < 0.4 ? 4 : 3;
    turned += 1.1;
    for (let k = 0; k < many; k++) {
      const a = turned + ((k + (next() - 0.5) * 0.4) / many) * Math.PI * 2;
      const long = wide(y) * (0.92 + next() * 0.28);
      const half = Math.min(long * 0.62, (Math.PI * long) / many) * (fine ? 1.18 : 1.35) + 0.014;
      /* out a little up, then hanging */
      const at = (s: number, side: number) => {
        const hang = 0.02 * s + ((fine ? 0.052 : 0.070) + long * 0.32) * s * s;
        const out = long * s;
        return v3(Math.cos(a) * out - Math.sin(a) * half * side, y + 0.045 - hang - (side * half * 0.22 * (k % 2 ? 1 : -1)), Math.sin(a) * out + Math.cos(a) * half * side);
      };
      const own = (next() - 0.5) * 0.16;
      const steps = fine ? [0.04, 0.55, 1.06] : [0.04, 1.06];
      for (let q = 0; q + 1 < steps.length; q++) {
        const [s0, s1] = [steps[q], steps[q + 1]];
        const v = (s: number) => (s - 0.04) / 1.02;
        const p = [at(s0, -1), at(s0, 1), at(s1, 1), at(s1, -1)];
        shape.card(p, p.map(looks), p.map((c) => Math.max(0.1, tone(c) + own)), BOUGH, 0, v(s0), 1, v(s1));
      }
    }
  }
  /* the top */
  for (const a of [0.4, 1.97]) {
    const w = 0.042;
    const p = [v3(-Math.cos(a) * w, 0.86, -Math.sin(a) * w), v3(Math.cos(a) * w, 0.86, Math.sin(a) * w), v3(Math.cos(a) * w, 1.02, Math.sin(a) * w), v3(-Math.cos(a) * w, 1.02, -Math.sin(a) * w)];
    shape.card(p, p.map(looks), p.map(() => 0.72), BOUGH);
  }
  return shape.done();
}

/** A cypress: a slender flame of boughs that stand up close to it. */
export function cypress(seed: number, fine: boolean): THREE.BufferGeometry {
  const next = random(seed);
  const shape = new Shape();
  limb(shape, v3(), v3(0, 0.12, 0), 0.016, 0.014, fine ? 7 : 3);
  /* how wide it is at each height: soon full, long and slowly to a point */
  const wide = (y: number) => {
    const t = Math.min(1, Math.max(0, (y - 0.02) / 0.98));
    return 0.105 * Math.min(1, t / 0.163) ** 0.6 * (1 - t ** 2.2) ** 0.75;
  };
  const looks = (p: THREE.Vector3) => {
    const r = Math.hypot(p.x, p.z) + 1e-4;
    return v3(p.x / r, 0.30 + p.y * 0.25, p.z / r).normalize();
  };
  const rings = fine ? 6 : 3;
  const heart = Array.from({ length: rings + 1 }, (_, i) => new THREE.Vector2(wide(0.06 + (i / rings) * 0.88) * 0.80 + 0.001, 0.06 + (i / rings) * 0.88));
  shape.whole(new THREE.LatheGeometry(heart, fine ? 7 : 5), (p) => 0.14 + p.y * 0.20, looks);
  const many = fine ? 120 : 26;
  for (let i = 0; i < many; i++) {
    const t = (i + 0.5) / many;
    const y = 0.05 + t ** 1.1 * 0.92;
    const a = i * 2.39996 + next() * 0.5;
    const size = (fine ? 0.036 : 0.066) * (1 - t * 0.45) * (0.8 + next() * 0.5);
    const out = Math.max(0.004, wide(y) * (0.90 + next() * 0.16));
    /* taller than they are wide, along the outline, turned a little any way */
    const [along, tilt, twist] = [(next() - 0.5) * 0.9, (next() - 0.5) * 0.8, (next() - 0.5) * 0.7];
    const place = (u: number, v: number) => {
      const side = (u * Math.cos(along) - v * Math.sin(along)) * size;
      const up = (v * Math.cos(along) + u * Math.sin(along)) * size * 1.9;
      const r = Math.max(0.002, out + v * tilt * size - (out - Math.max(0.004, wide(Math.min(0.995, y + up)))) * (v > 0 ? 1 : 0.6) * 0.8 + u * twist * size);
      return v3(Math.cos(a) * r - Math.sin(a) * side, y + up, Math.sin(a) * r + Math.cos(a) * side);
    };
    const p = [place(-1, -1), place(1, -1), place(1, 1), place(-1, 1)];
    const light = 0.34 + y * 0.34 + (next() - 0.5) * 0.24;
    shape.card(p, p.map(looks), p.map(() => Math.max(0.12, light)), LEAVES);
  }
  return shape.done();
}

/** A palm, bent by the wind. `wide`, `high`: how far its fronds reach out and hang, for those drawn narrower than they are high. */
export function palm(seed: number, fine: boolean, wide = 1, high = 1): THREE.BufferGeometry {
  const next = random(seed);
  const shape = new Shape();
  const lean = 0.10 + next() * 0.16;
  const curve = new THREE.QuadraticBezierCurve3(v3(), v3(lean * 0.2, 0.5, 0), v3(lean, 0.84, 0));
  shape.whole(new THREE.TubeGeometry(curve, fine ? 7 : 3, 0.015, fine ? 6 : 3), () => 0);
  if (fine) limb(shape, v3(0, -0.02, 0), v3(lean * 0.03, 0.07, 0), 0.027, 0.015, 7);
  const fronds = fine ? 15 : 8;
  const steps = fine ? 5 : 2;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 * 2 + next() * 0.4;
    /* the young ones stand, the old ones hang */
    const rise = 1.05 - (i / fronds) * 1.15 + (next() - 0.5) * 0.2;
    const long = 0.30 + next() * 0.07;
    const half = fine ? 0.082 : 0.10;
    const at = (s: number, w: number) => {
      const out = long * s * (1 - Math.max(0, rise) * 0.22);
      const y = 0.842 + (out * rise - ((out * out) / long) * (0.62 + Math.max(0, rise) * 0.55) - Math.abs(w) * half * 0.45) * high;
      return v3(lean + (Math.cos(a) * out - Math.sin(a) * w * half) * wide, y, (Math.sin(a) * out + Math.cos(a) * w * half) * wide);
    };
    const own = (next() - 0.5) * 0.14 + rise * 0.10;
    for (let k = 0; k < steps; k++) {
      const [s, t] = [k / steps, (k + 1) / steps];
      for (const side of [-1, 1]) {
        const p = [at(s, 0), at(s, side), at(t, side), at(t, 0)];
        /* as a fan of leaves lies: up, and out to its side */
        const n = v3(Math.cos(a) * 0.35 - Math.sin(a) * side * 0.35, 0.85, Math.sin(a) * 0.35 + Math.cos(a) * side * 0.35).normalize();
        shape.card(p, p.map(() => n), [s, s, t, t].map((u) => Math.max(0.12, 0.34 + u * 0.36 + own)), FROND, 0.5, s, 0.5 + side * 0.5, t);
      }
    }
  }
  return shape.done();
}

const CUT = /* glsl */ `
  vec4 cut = texture2D(v2Spray, v2SprayAt - 1.0);
  float leafy = 1.0;
  if (v2SprayAt.x > 0.5) {
    /* from far off the picture is a blur: then more of it counts as leaf, or the crown would thin out */
    vec2 px = max(abs(dFdx(v2SprayAt)), abs(dFdy(v2SprayAt))) * vec2(${(TILE * TILES).toFixed(1)}, ${TILE.toFixed(1)});
    float edge = cut.a * (1.0 + clamp(log2(max(px.x, px.y)), 0.0, 3.0) * 0.28);
    diffuseColor.a = clamp((edge - 0.5) / max(fwidth(edge), 0.02) + 0.5, 0.0, 1.0);
    /* nor is one seen from its edge a line in the air */
    vec3 lies = normalize(cross(dFdx(v2World), dFdy(v2World)));
    diffuseColor.a *= smoothstep(0.10, 0.32, abs(dot(lies, normalize(v2World - cameraPosition))));
    if (diffuseColor.a < 0.08) discard;
    leafy = 0.62 + cut.r * 0.84;
  }
`;

/** `leaves`: dark and light of each sort, one picked for each tree. `snow`: how much lies on them (0 to 1). */
export function treeMaterial(shadow: StillShadow, key: string, leaves: [Rgb, Rgb][], bark: Rgb = [0.09, 0.06, 0.04], snow = 0): THREE.MeshStandardMaterial {
  const sun = shadow.place.sun;
  const base = swaying(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, side: THREE.DoubleSide, alphaToCoverage: true }));
  const sways = base.onBeforeCompile;
  base.onBeforeCompile = (shader, renderer) => {
    sways.call(base, shader, renderer);
    /* what is cut away goes first, before any light is worked out for it */
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', CUT);
    /* a card seen from behind is lit as the crown it is on, not as its own back */
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;');
  };
  return inTheLight(base, shadow, key, {
    cheap: true,
    uniforms: { v2Spray: { value: sprays() } },
    vertexHead: 'attribute float leaf;\nattribute vec2 spray;\nvarying float v2Leaf;\nvarying float v2Own;\nvarying vec2 v2SprayAt;',
    vertex: 'v2Leaf = leaf; v2SprayAt = spray; v2Own = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);',
    head: 'uniform sampler2D v2Spray;\nvarying float v2Leaf;\nvarying float v2Own;\nvarying vec2 v2SprayAt;',
    surface: /* glsl */ `
      vec3 dark = ${vec(leaves[0][0])}, light = ${vec(leaves[0][1])};
      ${leaves
        .slice(1)
        .map(([a, b], i) => `if (v2Own > ${((i + 1) / leaves.length).toFixed(3)}) { dark = ${vec(a)}; light = ${vec(b)}; }`)
        .join('\n')}
      vec3 c = mix(dark, light, clamp(v2Leaf * leafy, 0.0, 1.0)) * (0.82 + 0.36 * fract(v2Own * 7.31));
      vec3 leaves = c;
      ${snow > 0 ? `c = mix(c, vec3(0.80, 0.84, 0.92), smoothstep(0.10, 0.55, v2Up.y + v2Leaf * 0.25 - 0.1 + (cut.r - 0.5) * 0.5 * step(0.5, v2SprayAt.x)) * ${snow.toFixed(2)});` : ''}
      bool wood = v2Leaf < 0.05;
      diffuseColor.rgb = wood ? ${vec(bark)} * (0.85 + 0.25 * sin(atan(v2Up.z, v2Up.x) * 17.0 + sin(v2World.y * 1.7) * 1.4)) : c;
      v2Sky *= wood ? 0.6 : 0.58 + 0.42 * clamp(v2Leaf * 1.2, 0.0, 1.0);
      if (!wood) {
        /* the sun through the leaves (not through snow), looking towards it; and what the lit ground and the other leaves send back up */
        vec3 away = normalize(v2World - cameraPosition);
        float behind = max(dot(away, v2Sun), 0.0);
        vec3 through = leaves * ${vec(sun.color.map((x, i) => x * sun.strength * [0.17, 0.19, 0.07][i]) as unknown as Rgb)};
        v2Glow += through * (behind * behind * behind + 0.10) * (0.35 + 0.65 * v2Direct) * smoothstep(0.05, 0.6, v2Leaf)${snow > 0 ? ` * ${(1 - snow * 0.8).toFixed(2)}` : ''};
        v2Glow += through * (0.36 - 0.22 * v2Up.y);
      }
    `,
  });
}
