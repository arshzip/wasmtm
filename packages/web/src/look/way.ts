/*
 * Which way the race goes along a surface's u: the barriers' chevrons and the
 * boards' arrows point the way their picture's u runs, and an original block
 * set down backwards runs it against the race. A stretch of barrier (what
 * hangs together within one block) gets +1 where its u runs with the author's
 * run on its road, -1 where against it, and 0 where the run crosses it, does
 * not come near, or goes by it both ways: there an arrow would lead nowhere,
 * and none is shown (B07's channels). So too on a map without a run: nothing
 * says which way it goes, and a wrong arrow is worse than none.
 *
 * The road a barrier belongs to is the one in its own block and at its own
 * height, not merely the nearest: another may run beside it or under it the
 * other way. And a stretch is asked as a whole, so its arrows never turn
 * round half way along it.
 */
import * as THREE from 'three';

/* how far off the run may be (m), the blocks' size, and what a road in another block, or on another level, counts as farther */
const NEAR = 40;
const BLOCK = 32;
const OTHER_BLOCK = 14;
const LEVEL = 3;
/* the run's points are this far apart (m) */
const STEP = 4;

interface Run {
  /* x, y, z of each point, and the way it went there (a unit's length) */
  at: number[];
  go: number[];
  cells: Map<number, number[]>;
}

const cellOf = (x: number, z: number) => (Math.floor(x / BLOCK) + 512) * 1024 + Math.floor(z / BLOCK) + 512;

/* The run evenly spaced: before the start and after a crash the car only shakes on its springs, and that is no way to go. */
function runOf(path: Float32Array): Run | null {
  const at: number[] = [];
  let [x, y, z] = [path[0], path[1], path[2]];
  at.push(x, y, z);
  for (let i = 3; i + 2 < path.length; i += 3) {
    const [dx, dy, dz] = [path[i] - x, path[i + 1] - y, path[i + 2] - z];
    const far = Math.hypot(dx, dy, dz);
    if (far < STEP) continue;
    const n = Math.floor(far / STEP);
    /* back at a checkpoint: a jump, not a way */
    if (far < 60) for (let k = 1; k < n; k++) at.push(x + (dx * k) / n, y + (dy * k) / n, z + (dz * k) / n);
    [x, y, z] = [path[i], path[i + 1], path[i + 2]];
    at.push(x, y, z);
  }
  const count = at.length / 3;
  if (count < 3) return null;
  const go: number[] = [];
  const cells = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const a = Math.max(0, i - 2) * 3;
    const b = Math.min(count - 1, i + 2) * 3;
    const d = [at[b] - at[a], at[b + 1] - at[a + 1], at[b + 2] - at[a + 2]];
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    go.push(d[0] / l, d[1] / l, d[2] / l);
    const key = cellOf(at[i * 3], at[i * 3 + 2]);
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  }
  return { at, go, cells };
}

/* How far the race goes with a direction at a place: 1 along it, -1 against it, 0 across it, or if it goes both ways there; null: not near. */
function along(run: Run, x: number, y: number, z: number, dx: number, dy: number, dz: number): number | null {
  const own = cellOf(x, z);
  /* the nearest that goes with it, and the nearest that goes against it */
  let withIt = Infinity;
  let against = Infinity;
  let cosWith = 0;
  let cosAgainst = 0;
  for (let i = -2; i <= 2; i++)
    for (let k = -2; k <= 2; k++) {
      const key = cellOf(x + i * BLOCK, z + k * BLOCK);
      const list = run.cells.get(key);
      if (!list) continue;
      for (const p of list) {
        const [ax, ay, az] = [run.at[p * 3] - x, run.at[p * 3 + 1] - y, run.at[p * 3 + 2] - z];
        const flat = Math.hypot(ax, az);
        if (Math.hypot(flat, ay) > NEAR) continue;
        /* a car's height above its road is none; a deck's is */
        const far = Math.hypot(flat, Math.max(0, Math.abs(ay) - 2) * LEVEL) + (key === own ? 0 : OTHER_BLOCK);
        const cos = run.go[p * 3] * dx + run.go[p * 3 + 1] * dy + run.go[p * 3 + 2] * dz;
        if (cos >= 0) {
          if (far < withIt) {
            withIt = far;
            cosWith = cos;
          }
        } else if (far < against) {
          against = far;
          cosAgainst = cos;
        }
      }
    }
  if (withIt === Infinity && against === Infinity) return null;
  const [near, other] = withIt <= against ? [withIt, against] : [against, withIt];
  const cos = withIt <= against ? cosWith : cosAgainst;
  const back = withIt <= against ? cosAgainst : cosWith;
  /* the same road driven both ways */
  if (Math.abs(cos) > 0.5 && Math.abs(back) > 0.5 && other < near + 5) return 0;
  return cos;
}

/* What hangs together: per triangle, the number of its group. Triangles that share an edge and run their u the same way (the
   front and the back of a board are two); `split`: only within a block. Also each triangle's u in the world,
   its size, and its sheet: what of its group is also one stretch of the picture, without a jump in it. */
function groupsOf(position: THREE.BufferAttribute, uv: THREE.BufferAttribute, split: boolean): { group: Int32Array; dir: Float32Array; size: Float32Array; scale: Float32Array; sheet: Int32Array } {
  const triangles = Math.floor(position.count / 3);
  const p = position.array;
  const t2 = uv.array;
  const w = uv.itemSize;
  const dir = new Float32Array(triangles * 3);
  const size = new Float32Array(triangles);
  /* metres to a u, and to a v */
  const scale = new Float32Array(triangles * 2);
  const cell = new Float64Array(triangles);
  for (let t = 0; t < triangles; t++) {
    const a = t * 9;
    const u = t * 3 * w;
    const [ex, ey, ez] = [p[a + 3] - p[a], p[a + 4] - p[a + 1], p[a + 5] - p[a + 2]];
    const [fx, fy, fz] = [p[a + 6] - p[a], p[a + 7] - p[a + 1], p[a + 8] - p[a + 2]];
    size[t] = Math.hypot(ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx) / 2;
    cell[t] = split ? cellOf((p[a] + p[a + 3] + p[a + 6]) / 3, (p[a + 2] + p[a + 5] + p[a + 8]) / 3) : 0;
    const [du1, dv1, du2, dv2] = [t2[u + w] - t2[u], t2[u + w + 1] - t2[u + 1], t2[u + 2 * w] - t2[u], t2[u + 2 * w + 1] - t2[u + 1]];
    const det = du1 * dv2 - du2 * dv1;
    if (Math.abs(det) < 1e-12) continue;
    const [x, y, z] = [(ex * dv2 - fx * dv1) / det, (ey * dv2 - fy * dv1) / det, (ez * dv2 - fz * dv1) / det];
    const l = Math.hypot(x, y, z) || 1;
    dir.set([x / l, y / l, z / l], t * 3);
    scale.set([l, Math.hypot(fx * du1 - ex * du2, fy * du1 - ey * du2, fz * du1 - ez * du2) / Math.abs(det)], t * 2);
  }
  const parent = Int32Array.from({ length: triangles }, (_, i) => i);
  const pages = parent.slice();
  const root = (i: number, of = parent): number => {
    while (of[i] !== i) i = of[i] = of[of[i]];
    return i;
  };
  /* corners by their place (2 cm), as numbers: strings took most of this function's time */
  const ids = new Map<number, number>();
  const idOf = (v: number) => {
    const key = ((Math.round(p[v * 3] * 50) + 65536) * 131072 + Math.round(p[v * 3 + 1] * 50) + 65536) * 131072 + Math.round(p[v * 3 + 2] * 50) + 65536;
    let id = ids.get(key);
    if (id === undefined) ids.set(key, (id = ids.size));
    return id;
  };
  /* each edge's triangles, as the number of the corner it begins at there */
  const edges = new Map<number, number[]>();
  const corner = (v: number) => (v % 3 === 2 ? v - 2 : v + 1);
  const same = (a: number, b: number) => Math.abs(t2[a * w] - t2[b * w]) < 0.02 && Math.abs(t2[a * w + 1] - t2[b * w + 1]) < 0.015;
  const id = new Int32Array(triangles * 3);
  for (let v = 0; v < id.length; v++) id[v] = idOf(v);
  for (let v = 0; v < id.length; v++) {
    const [a, b] = [id[v], id[corner(v)]];
    const key = Math.min(a, b) * 67108864 + Math.max(a, b);
    const list = edges.get(key);
    if (!list) {
      edges.set(key, [v]);
      continue;
    }
    const t = Math.floor(v / 3);
    for (const e of list) {
      const o = Math.floor(e / 3);
      if (cell[o] !== cell[t] || dir[o * 3] * dir[t * 3] + dir[o * 3 + 1] * dir[t * 3 + 1] + dir[o * 3 + 2] * dir[t * 3 + 2] <= 0) continue;
      parent[root(o)] = root(t);
      const [e0, e1] = id[e] === a ? [e, corner(e)] : [corner(e), e];
      if (same(e0, v) && same(e1, corner(v))) pages[root(o, pages)] = root(t, pages);
    }
    list.push(v);
  }
  return { group: parent.map((_, i) => root(i)), dir, size, scale, sheet: pages.map((_, i) => root(i, pages)) };
}

/* each group's way: +1, -1 or 0, by its triangles' size */
function vote(position: THREE.BufferAttribute, { group, dir, size }: ReturnType<typeof groupsOf>, path: Float32Array | undefined): Map<number, number> {
  const out = new Map<number, number>();
  const run = path && path.length >= 9 ? runOf(path) : null;
  if (!run) return out;
  const sums = new Map<number, [number, number]>();
  const p = position.array;
  /* of a group of many triangles, some two dozen are asked */
  const members = new Map<number, number>();
  for (const g of group) members.set(g, (members.get(g) ?? 0) + 1);
  const seen = new Map<number, number>();
  for (let t = 0; t < group.length; t++) {
    if (size[t] < 1e-6) continue;
    const nth = seen.get(group[t]) ?? 0;
    seen.set(group[t], nth + 1);
    if (nth % Math.ceil(members.get(group[t])! / 24)) continue;
    const a = t * 9;
    const cos = along(run, (p[a] + p[a + 3] + p[a + 6]) / 3, (p[a + 1] + p[a + 4] + p[a + 7]) / 3, (p[a + 2] + p[a + 5] + p[a + 8]) / 3, dir[t * 3], dir[t * 3 + 1], dir[t * 3 + 2]);
    let sum = sums.get(group[t]);
    if (!sum) sums.set(group[t], (sum = [0, 0]));
    sum[0] += (cos ?? 0) * size[t];
    sum[1] += size[t];
  }
  /* no more than 60 degrees off, all in all */
  for (const [g, [sum, all]] of sums) out.set(g, Math.abs(sum) >= 0.5 * all ? Math.sign(sum) : 0);
  return out;
}

/** The author's run as points (x, y, z) a tenth of a second apart; per vertex of geometry (without an index), +1, -1 or 0: the same over a stretch of barrier. */
export function wayAlongU(geometry: THREE.BufferGeometry, path: Float32Array | undefined): Float32Array {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const way = new Float32Array(position.count);
  if (!path || !uv || geometry.getIndex()) return way;
  const groups = groupsOf(position, uv, true);
  const ways = vote(position, groups, path);
  for (let v = 0; v < way.length; v++) way[v] = ways.get(groups.group[Math.floor(v / 3)]) ?? 0;
  return way;
}

/* our picture's rows are eight times as wide as high (signs.ts panelsPicture) */
const ROW_WIDE = 8;

/**
 * The boards: per vertex, `way` (+1, -1 or 0 as wayAlongU, one for the whole
 * board), `pick` (0..1, from where the board stands: which of the four
 * pictures it shows), and `at`, where in the picture it is: across in x, from
 * 0 at the bottom of a row to 1 at its top in y. The original's boards take
 * what part of their own picture they need, some half its height, some from
 * the middle of one to the middle of the next; ours has one row of words, which
 * that cut in two (its arrows into strokes). So a board gets whole rows, as
 * many across as leave the letters their shape.
 */
export function boardsOf(geometry: THREE.BufferGeometry, path: Float32Array | undefined): { way: Float32Array; pick: Float32Array; at: Float32Array } {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const count = position.count;
  const way = new Float32Array(count);
  const pick = new Float32Array(count);
  const at = new Float32Array(count * 2);
  if (geometry.getIndex() || !uv) return { way, pick, at };
  const groups = groupsOf(position, uv, false);
  const ways = vote(position, groups, path);
  /* each board's middle, and each of its sheets' share of the original's picture, with its size in metres */
  const middles = new Map<number, [number, number, number, number]>();
  interface Sheet { from: [number, number]; to: [number, number]; wide: number; tall: number; size: number; times: number; rows: number }
  const sheets = new Map<number, Sheet>();
  for (let t = 0; t < groups.group.length; t++) {
    let m = middles.get(groups.group[t]);
    if (!m) middles.set(groups.group[t], (m = [0, 0, 0, 0]));
    let b = sheets.get(groups.sheet[t]);
    if (!b) sheets.set(groups.sheet[t], (b = { from: [Infinity, Infinity], to: [-Infinity, -Infinity], wide: 0, tall: 0, size: 0, times: 1, rows: 1 }));
    for (let v = t * 3; v < t * 3 + 3; v++) {
      m[0] += position.getX(v);
      m[1] += position.getY(v);
      m[2] += position.getZ(v);
      m[3]++;
      b.from = [Math.min(b.from[0], uv.getX(v)), Math.min(b.from[1], uv.getY(v))];
      b.to = [Math.max(b.to[0], uv.getX(v)), Math.max(b.to[1], uv.getY(v))];
    }
    b.size += groups.size[t];
    b.wide += groups.scale[t * 2] * groups.size[t];
    b.tall += groups.scale[t * 2 + 1] * groups.size[t];
  }
  for (const b of sheets.values()) {
    const [u, v] = [b.to[0] - b.from[0], b.to[1] - b.from[1]];
    b.rows = Math.max(1, Math.round(v));
    const row = ((b.tall / (b.size || 1)) * v) / b.rows;
    b.times = Math.max(1, Math.round(((b.wide / (b.size || 1)) * u) / (row || 1) / ROW_WIDE));
  }
  for (let v = 0; v < count; v++) {
    const t = Math.floor(v / 3);
    const [x, y, z, n] = middles.get(groups.group[t])!;
    const b = sheets.get(groups.sheet[t])!;
    /* a hash of where it stands (metres) */
    const h = Math.sin(Math.round(x / n) * 12.9898 + Math.round(y / n) * 4.1414 + Math.round(z / n) * 78.233) * 43758.5453;
    way[v] = ways.get(groups.group[t]) ?? 0;
    pick[v] = h - Math.floor(h);
    at[v * 2] = ((uv.getX(v) - b.from[0]) / (b.to[0] - b.from[0] || 1)) * b.times;
    at[v * 2 + 1] = ((uv.getY(v) - b.from[1]) / (b.to[1] - b.from[1] || 1)) * b.rows;
  }
  return { way, pick, at };
}

/**
 * Small road signs: per vertex, where on its board it is (0..1 across, 0..1
 * up), which way along its u the race goes on from there (+1, -1; 0 straight
 * past it, or no run), and how wide the board is for its height. A sign by
 * the road mostly faces the driver, so it is not the road here that it tells
 * of but the next 50 m.
 */
export function signsOf(geometry: THREE.BufferGeometry, path: Float32Array | undefined): Float32Array {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const out = new Float32Array(position.count * 4);
  const { sheet, dir, size, scale } = groupsOf(position, uv, false);
  const run = path && path.length >= 9 ? runOf(path) : null;
  interface Board { from: [number, number]; to: [number, number]; at: [number, number, number]; n: number; first: number; way: number; shape: number }
  const boards = new Map<number, Board>();
  for (let v = 0; v < position.count; v++) {
    const t = Math.floor(v / 3);
    let b = boards.get(sheet[t]);
    if (!b) boards.set(sheet[t], (b = { from: [Infinity, Infinity], to: [-Infinity, -Infinity], at: [0, 0, 0], n: 0, first: t, way: 0, shape: 1 }));
    b.from = [Math.min(b.from[0], uv.getX(v)), Math.min(b.from[1], uv.getY(v))];
    b.to = [Math.max(b.to[0], uv.getX(v)), Math.max(b.to[1], uv.getY(v))];
    b.at = [b.at[0] + position.getX(v), b.at[1] + position.getY(v), b.at[2] + position.getZ(v)];
    b.n++;
    if (size[t] > size[b.first]) b.first = t;
  }
  for (const b of boards.values()) {
    const t = b.first;
    b.shape = (scale[t * 2] * (b.to[0] - b.from[0])) / (scale[t * 2 + 1] * (b.to[1] - b.from[1]) || 1);
    if (!run) continue;
    const [x, y, z] = b.at.map((a) => a / b.n);
    let best = 60;
    let near = -1;
    for (let i = 0; i < run.at.length / 3; i++) {
      const far = Math.hypot(run.at[i * 3] - x, (run.at[i * 3 + 1] - y) * 2, run.at[i * 3 + 2] - z);
      if (far < best) {
        best = far;
        near = i;
      }
    }
    if (near < 0) continue;
    const on = Math.min(run.at.length / 3 - 1, near + 12);
    const go = [0, 1, 2].map((k) => run.at[on * 3 + k] - run.at[near * 3 + k]);
    const cos = (go[0] * dir[t * 3] + go[1] * dir[t * 3 + 1] + go[2] * dir[t * 3 + 2]) / (Math.hypot(go[0], go[1], go[2]) || 1);
    b.way = Math.abs(cos) > 0.22 ? Math.sign(cos) : 0;
  }
  for (let v = 0; v < position.count; v++) {
    const b = boards.get(sheet[Math.floor(v / 3)])!;
    out.set([(uv.getX(v) - b.from[0]) / (b.to[0] - b.from[0] || 1), (uv.getY(v) - b.from[1]) / (b.to[1] - b.from[1] || 1), b.way, b.shape], v * 4);
  }
  return out;
}

/** What signsOf gives, for a material: its attribute, and `vec3 v2RoadSign()`: yellow with black chevrons the race's way, plain where there is none; what is no board (a post) is grey. Needs v2Bands. */
export const signs = {
  vertexHead: 'attribute vec4 v2Sign;\nvarying vec4 v2SignV;',
  vertex: 'v2SignV = v2Sign;',
  head: /* glsl */ `
  varying vec4 v2SignV;
  vec3 v2RoadSign() {
    float shape = v2SignV.w;
    if (shape > 9.0 || shape < 0.25) return vec3(0.42, 0.43, 0.45);
    /* in the board's heights, from its middle */
    vec2 p = (v2SignV.xy - 0.5) * vec2(shape, 1.0);
    float w = max(fwidth(p.x), fwidth(p.y));
    float rim = min(shape * 0.5 - abs(p.x), 0.5 - abs(p.y));
    vec3 c = vec3(0.86, 0.58, 0.03);
    float way = v2SignV.z;
    if (abs(way) > 0.5) {
      float many = max(1.0, floor(shape + 0.3));
      float each = shape / many;
      float x = (fract(p.x * sign(way) / each + 0.5 * many) - 0.5) * each;
      c = mix(c, vec3(0.012), v2Bands(x + abs(p.y) * 0.9, 0.0, 0.26, w * 1.4) * (1.0 - smoothstep(0.36 - w, 0.36 + w, abs(p.y))));
    }
    return mix(c, vec3(0.012), v2Bands(rim, 0.035, 0.075, w));
  }
`,
};

/** `float v2Push(float on, float side)`: chevrons running the way a booster pushes; on: along it, one a unit; side: across, two rows a unit. Needs v2Bands, v2Clock. */
export const pushGlsl = /* glsl */ `
  float v2Push(float on, float side) {
    float off = abs(fract(side * 2.0) - 0.5);
    float s = on + off * 1.3 - v2Clock * 1.1;
    float w = fwidth(on) + fwidth(side) * 1.3;
    float apart = 1.0 - smoothstep(0.36, 0.36 + fwidth(side) * 3.0, off);
    return mix(v2Bands(fract(s), 0.12, 0.50, w), 0.38, smoothstep(0.35, 0.9, w)) * apart;
  }
`;
