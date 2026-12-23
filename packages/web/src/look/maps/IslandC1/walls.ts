/*
 * Walls: their windows lie in them, with a room behind each and the sky in the
 * glass; all in the shader, no pictures and nothing more to draw.
 */
import * as THREE from 'three';

/** Walls. For a surface's head (light.ts: it uses the sky's v2FarAir). */
export const wallsGlsl = /* glsl */ `
  float v2Chance(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float v2Box(vec2 f, vec4 box, vec2 w) {
    vec2 a = smoothstep(box.xy - w, box.xy + w, f) * (1.0 - smoothstep(box.zw - w, box.zw + w, f));
    return a.x * a.y;
  }
  /* the view of a wall, along it (as v2Flat goes), up, and in */
  vec3 v2Look(vec3 ray, vec3 up) { return vec3(abs(up.x) > abs(up.z) ? ray.z : ray.x, ray.y, -dot(ray, up)); }
  /* rows of tiles, each over the one below, none quite its neighbour's colour; one tile's size in m */
  float v2Tiles(vec2 q, vec2 size) {
    vec2 t = q / size;
    float far = smoothstep(0.25, 0.8, max(fwidth(t.x), fwidth(t.y)));
    t.x += 0.5 * mod(floor(t.y), 2.0);
    return mix((0.86 + 0.30 * v2Chance(floor(t))) * (1.0 - 0.45 * smoothstep(0.78, 1.0, fract(t.y))) * (1.0 - 0.2 * smoothstep(0.38, 0.5, abs(fract(t.x) - 0.5))), 0.90, far);
  }
  /* what the glass shows of the sky and of the town opposite */
  vec3 v2InGlass(vec3 ray, vec3 up, vec2 pane) {
    vec3 n = normalize(up + vec3(v2Chance(pane) - 0.5, v2Chance(pane + 7.0) - 0.5, v2Chance(pane + 3.0) - 0.5) * 0.035);
    vec3 r = reflect(ray, n);
    float edge = 1.0 - clamp(-dot(ray, n), 0.0, 1.0);
    float much = 0.075 + 0.925 * edge * edge * edge * edge * edge;
    vec3 sky = v2FarAir(normalize(vec3(r.x, abs(r.y) + 0.02, r.z)));
    return sky * much * mix(0.34, 1.0, smoothstep(-0.10, 0.06, r.y));
  }
  /* A window in each cell of a wall. at: the place, in cells; cell: a cell's size (m); hole: the opening in it (left, foot, right,
     top, 0 to 1); bars: panes across and up; deep: how far back the glass is (m); look: the view, along the wall, up, and in.
     Gives the opening, the glass in it, how light the opening's own sides are, the room's colour, and whether its lamp is lit. */
  struct V2Window { float hole; float glass; float side; vec3 room; float lit; vec2 id; };
  V2Window v2Window(vec2 at, vec2 w, vec2 cell, vec4 hole, vec2 bars, float deep, vec3 look, float seed, float share) {
    V2Window o;
    o.id = floor(at) + floor(seed * 97.0) * 13.0;
    float into = max(look.z, 0.10);
    vec2 f = fract(at);
    vec2 g = f + look.xy / into * deep / cell;
    float far = smoothstep(0.30, 0.95, max(w.x, w.y));
    w = min(w, vec2(0.5)) * 0.6 + 1e-4;
    o.hole = v2Box(f, hole, w);
    vec2 p = (g - hole.xy) / (hole.zw - hole.xy);
    vec2 pw = w / (hole.zw - hole.xy);
    float pane = v2Box(p, vec4(0.0, 0.0, 1.0, 1.0), pw);
    /* the frame, and the bars between the panes */
    vec2 thick = 0.045 / (cell * (hole.zw - hole.xy));
    vec2 b = abs(fract(p * bars + 0.5) - 0.5) / bars;
    float open = smoothstep(thick.x - pw.x, thick.x + pw.x, b.x) * smoothstep(thick.y - pw.y, thick.y + pw.y, b.y);
    o.side = p.y > 1.0 ? 0.42 : p.y < 0.0 ? 1.05 : 0.66;
    float chance = v2Chance(o.id);
    o.lit = step(1.0 - share, chance);
    /* the room: a box behind the cell */
    vec3 q = vec3(clamp(g, 0.0, 1.0) * cell, 0.0);
    vec3 d = vec3(look.xy, into);
    vec2 s = abs(d.xy) + 1e-4;
    float tx = (d.x > 0.0 ? cell.x - q.x : q.x) / s.x, ty = (d.y > 0.0 ? cell.y - q.y : q.y) / s.y, tz = 4.2 / into;
    float t = min(tz, min(tx, ty));
    float back = (q + d * t).z / 4.2;
    float paint = t == ty ? (d.y > 0.0 ? 0.80 : 0.30) : t == tx ? 0.52 : 0.62;
    vec3 hue = mix(vec3(0.95, 0.86, 0.72), vec3(0.74, 0.82, 0.90), v2Chance(o.id + 21.0));
    o.room = hue * paint * mix(0.20 * exp(-back * 2.6) + 0.02, 0.55 + 0.45 * back, o.lit);
    /* a blind, let down as far as each likes */
    float down = v2Chance(o.id + 11.0);
    if (down > 0.62 && p.y > 1.9 - down * 1.5) o.room = mix(o.room, hue * mix(0.40, 0.72, o.lit) * (0.86 + 0.14 * step(0.4, fract(p.y * 14.0))), 1.0 - far * 0.4);
    o.glass = mix(o.hole * pane * open, (hole.z - hole.x) * (hole.w - hole.y) * 0.86, far);
    o.hole = mix(o.hole, (hole.z - hole.x) * (hole.w - hole.y), far);
    /* too small to see one by one: all of them, evenly */
    o.lit = mix(o.lit, share, far);
    o.room = mix(o.room, vec3(0.05), far);
    return o;
  }

  /* what a building's walls are of: as they are, warm stone, brick, or dark slate */
  vec3 v2Built(float k) {
    float m = fract(k * 11.3);
    return m < 0.36 ? vec3(1.0) : m < 0.62 ? vec3(1.02, 0.86, 0.68) : m < 0.82 ? vec3(0.74, 0.46, 0.36) : vec3(0.52, 0.56, 0.62);
  }
  /* A building of one of four kinds (k, 0 to 1): stone with a window in each bay, bands of windows, glass all over, flats with
     balconies. place: in the world; up: the way the wall looks; ray: to it from the eye; share: how many lamps are lit; glow:
     how bright. shine: its light and what its glass shows. */
  vec3 v2Building(vec3 place, vec3 up, vec3 ray, float k, vec3 wall, vec3 trim, vec3 tint, float share, float glow, out vec3 shine) {
    vec3 side = normalize(vec3(up.z, 0.0, -up.x));
    vec3 look = vec3(dot(ray, side), ray.y, -dot(ray, up));
    float kind = floor(k * 3.999);
    vec2 cell = kind < 0.5 ? vec2(3.2, 3.5) : kind < 1.5 ? vec2(1.75, 3.5) : kind < 2.5 ? vec2(1.55, 3.6) : vec2(4.0, 3.1);
    vec4 hole = kind < 0.5 ? vec4(0.24, 0.22, 0.76, 0.84) : kind < 1.5 ? vec4(0.03, 0.32, 0.97, 0.86) : kind < 2.5 ? vec4(0.03, 0.24, 0.97, 0.985) : vec4(0.10, 0.05, 0.90, 0.88);
    vec2 bars = kind < 0.5 ? vec2(2.0, 1.0) : kind < 2.5 ? vec2(1.0) : vec2(3.0, 1.0);
    float deep = kind < 0.5 ? 0.30 : kind < 1.5 ? 0.20 : kind < 2.5 ? 0.05 : 1.05;
    vec2 at = vec2(dot(place, side), place.y) / cell;
    vec2 w = fwidth(at);
    float far = smoothstep(0.30, 0.95, max(w.x, w.y));
    V2Window o = v2Window(at, w, cell, hole, bars, deep, look, k, share);
    vec2 f = fract(at);
    vec2 e = min(w, vec2(0.5)) * 0.6 + 1e-4;
    vec3 c = wall;
    /* a ledge at each floor, light on top and its shadow under it */
    float ledge = v2Box(f, vec4(-1.0, 0.0, 2.0, 0.07), e);
    c = mix(c, trim, ledge * (1.0 - far) * (kind < 1.5 ? 0.75 : 0.4));
    c *= 1.0 - 0.30 * smoothstep(0.80, 1.0, f.y) * (1.0 - far) * (1.0 - o.hole);
    /* rain runs down from the sills */
    c *= 1.0 - 0.14 * v2Chance(vec2(floor(at.x * 6.0), 5.0)) * (1.0 - f.y) * (1.0 - far);
    if (kind > 1.5 && kind < 2.5) c = mix(c, tint * 1.6, 0.8 * (1.0 - ledge));
    else if (kind > 0.5 && kind < 1.5) c *= 1.0 - 0.22 * (1.0 - far) * (1.0 - v2Box(f, vec4(0.02, -1.0, 0.98, 2.0), e));
    /* the opening's sides, its frame, then the glass */
    c = mix(c, wall * o.side, o.hole * (1.0 - far));
    c = mix(c, trim * 0.55, o.hole * (1.0 - o.glass) * (1.0 - far) * step(0.0, o.side - 0.65) * (deep < 0.5 ? 0.8 : 0.0));
    c = mix(c, tint * 0.35 + o.room * (1.0 - o.lit) * 0.5, o.glass);
    vec3 lamp = mix(vec3(1.0, 0.70, 0.38), vec3(0.86, 0.92, 1.0), step(0.72, v2Chance(o.id + 5.0)));
    shine = lamp * mix(o.room * 1.3, vec3(1.0), far) * o.lit * o.glass * glow;
    float mirror = o.glass + (kind > 1.5 && kind < 2.5 ? (1.0 - o.hole) * 0.55 * (1.0 - ledge) : 0.0);
    shine += v2InGlass(ray, up, mix(o.id, floor(o.id / 5.0), far)) * mirror;
    /* before the balconies a rail, on each floor's own edge */
    if (kind > 2.5) {
      float rail = v2Box(f, vec4(0.07, 0.07, 0.93, 0.36), e) * (1.0 - far);
      float rods = max(1.0 - v2Box(f, vec4(0.07, 0.07, 0.93, 0.33), e), smoothstep(0.30, 0.12, abs(fract(at.x * 26.0) - 0.5)) * (1.0 - smoothstep(0.25, 0.7, w.x * 26.0)) + 0.35 * smoothstep(0.25, 0.7, w.x * 26.0));
      c = mix(c, trim * 0.8, rail * clamp(rods, 0.0, 1.0));
      shine *= 1.0 - rail * clamp(rods, 0.0, 1.0);
    }
    return c;
  }
`;

/**
 * Says of each corner which building it is on (the attribute `whole`, 0 to 1):
 * what hangs together is one, so a wall is not of two kinds.
 */
export function wholes(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const at = geometry.getAttribute('position');
  const index = geometry.index;
  const corners = index ? index.count : at.count;
  const parent = new Int32Array(at.count).map((_, i) => i);
  const root = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const join = (a: number, b: number) => {
    [a, b] = [root(a), root(b)];
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
  };
  /* corners at one place (to a quarter of a metre) are one; so are blocks one above the other */
  const places = new Map<number, number>();
  for (let i = 0; i < at.count; i++) {
    const key = (Math.round(at.getX(i) * 4) + 32768) * 65536 * 4096 + (Math.round(at.getZ(i) * 4) + 32768) * 4096 + (Math.round(at.getY(i) * 4) & 4095);
    const other = places.get(key);
    if (other === undefined) places.set(key, i);
    else join(i, other);
  }
  for (let i = 0; i + 2 < corners; i += 3) {
    const [a, b, c] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
    join(a, b);
    join(a, c);
  }
  const own = new Float32Array(at.count);
  for (let i = 0; i < own.length; i++) {
    const k = root(i);
    const h = Math.sin(Math.round(at.getX(k)) * 12.9898 + Math.round(at.getZ(k)) * 78.233) * 43758.5453;
    own[i] = h - Math.floor(h);
  }
  geometry.setAttribute('whole', new THREE.BufferAttribute(own, 1));
  return geometry;
}
