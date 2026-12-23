/*
 * The track: the map's own shapes, vertex for vertex, so what is seen is what
 * is driven on, with materials of its own. Markings follow the pieces' uvs, so
 * they are right in loops and on walls too. The colours are in theme.ts.
 */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { merge } from '../../pieces';
import { vec } from '../../place';
import type { Part } from '../../roles';
import { boardsOf, wayAlongU } from '../../way';
import { panelsPicture, ROW_OF_BOARD, wordsPicture } from './signs';
import * as theme from './theme';

/* what each piece is made of, by its name in the kit */
const KINDS: Record<string, string> = {
  roadd: 'road',
  roadraced: 'gate',
  roadgridd: 'grid',
  roadturbod: 'turbo',
  roadborderd: 'border',
  roadcircuitborderd: 'kerb',
  platformd: 'platform',
  fabricfloord: 'platform',
  inflatable2d: 'mat',
  platformfloord: 'dark',
  circuitd: 'dark',
  warpstands2d: 'dark',
  soundsystemd: 'dark',
  fan: 'dark',
  roaddetailsd: 'details',
  controlinteriord: 'inside',
  warpauventalphad: 'lattice',
  structurealphad: 'truss',
  structuregenericd: 'brace',
  dirtgrid: 'net',
  controlglassd: 'glass',
  warpglassd: 'glass',
  inflatabled: 'soft',
  airshipd: 'soft',
  inflatablecastled: 'castle',
  inflatablecactusd: 'plant',
  inflatablesnowtreed: 'plant',
  inflatablepalmtreed: 'palm',
  circuitlogod: 'screen',
  warplogosd: 'screen',
  startlogod: 'screen',
  advertisement: 'screen',
  pubnvidiaworldcup: 'screen',
  racesignsrubberd: 'arch',
  sign: 'sign',
  startsignd: 'lamp',
  startsignglow: 'lamp',
  warpspotsd: 'lamp',
  warpspotsglow: 'lamp',
  dirt1: 'earth',
  dirtroad: 'earthroad',
  roadtodirtd: 'mixed',
  seaheightpc3: 'water',
  fabricpoold: 'pool',
  grass1: 'land',
};
const kindOf = (role: string) => KINDS[role] ?? (/^(static)?(race)?ad\d/.test(role) ? 'screen' : 'shell');

/* shared by all of them */
const HEAD = /* glsl */ `
  uniform sampler2D v2Noise, v2Stones;
  uniform float v2Clock;
  varying vec2 v2Uv;
  float v2Bands(float x, float from, float to, float w) { w = w * 0.75 + 1e-4; return smoothstep(from - w, from + w, x) * (1.0 - smoothstep(to - w, to + w, x)); }
  float v2Band(float x, float from, float to) { return v2Bands(x, from, to, fwidth(x)); }
  float v2Hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  /* lines every unit of x, w2 wide (in units), faded out when too fine to see */
  float v2Lines(float x, float half2) {
    float w = fwidth(x);
    return mix(1.0 - smoothstep(half2 - w * 0.5, half2 + w, abs(fract(x + 0.5) - 0.5)), half2 * 2.0, smoothstep(0.35, 0.9, w));
  }
  /* 0 and 1 by turns along x */
  float v2Blocks(float x) { float w = fwidth(x); return mix(smoothstep(-w, w, abs(fract(x) - 0.5) - 0.25), 0.5, smoothstep(0.4, 1.2, w)); }
  /* the surface's own two directions, in metres */
  vec2 v2FlatOf(vec3 n) { n = abs(n); return n.y > 0.7 ? v2World.xz : n.x > n.z ? v2World.zy : v2World.xy; }
  #define v2Flat() v2FlatOf(v2Up)
  const vec3 v2RoadA = ${vec(theme.ROAD[0])}, v2RoadB = ${vec(theme.ROAD[1])}, v2Line = ${vec(theme.LINE)};
  /* the zones' colours (theme.ts): on the kerbs and nothing else */
  const vec3 v2Kerb = ${vec(theme.KERB[0])}, v2Kerb2 = ${vec(theme.KERB[1])};
  const vec3 v2Barrier = ${vec(theme.BARRIER[0])}, v2Barrier2 = ${vec(theme.BARRIER[1])};
  const vec3 v2Shell = ${vec(theme.SHELL)}, v2Dark = ${vec(theme.DARK)}, v2Accent = ${vec(theme.ACCENT)}, v2Metal = ${vec(theme.METAL)};
  const vec3 v2Light = ${vec(theme.LIGHT)}, v2Light2 = ${vec(theme.LIGHT2)};
  const vec3 v2EarthA = ${vec(theme.EARTH[0])}, v2EarthB = ${vec(theme.EARTH[1])}, v2EarthRoad = ${vec(theme.EARTH[2])};
  /* asphalt: p in metres, along and across; mid: metres from the road's middle */
  vec3 v2Asphalt(vec2 p, float mid, out float rough, out vec2 bend) {
    vec4 broad = texture2D(v2Noise, p / 61.0);
    vec4 near = texture2D(v2Noise, p / 13.0 + 0.3);
    vec4 stones = texture2D(v2Stones, p / 2.1);
    float detail = 1.0 - smoothstep(14.0, 85.0, length(v2World - cameraPosition));
    float streak = texture2D(v2Noise, vec2(p.x / 90.0, p.y / 7.0)).a;
    vec3 c = mix(v2RoadA, v2RoadB, clamp(broad.r * 0.55 + near.g * 0.35 + 0.05, 0.0, 1.0));
    c *= mix(1.0, 0.72 + stones.b * 0.56, detail);
    /* rubber where most drive */
    c *= 1.0 - 0.42 * exp(-pow(mid / 2.6, 2.0)) * (0.35 + streak * 0.9);
    /* old seams, and patches laid later */
    c *= 1.0 - 0.09 * smoothstep(0.50, 0.78, texture2D(v2Noise, p / 37.0 + 0.7).g);
    rough = ${theme.WET ? 'mix(0.16, 0.62, smoothstep(0.38, 0.62, broad.g * 0.6 + near.r * 0.4))' : '0.80 - 0.14 * streak'};
    bend = (stones.rg - 0.5) * 0.42 * detail * smoothstep(0.1, 0.6, rough);
    return c;
  }
  vec3 v2Loose(vec2 p, out float rough, out vec2 bend) {
    vec4 broad = texture2D(v2Noise, p / 71.0);
    vec4 near = texture2D(v2Noise, p / 9.0);
    vec4 s1 = texture2D(v2Stones, p / 2.3);
    vec4 s2 = texture2D(v2Stones, p.yx / 6.1 + 0.3);
    float detail = 1.0 - smoothstep(20.0, 110.0, length(v2World - cameraPosition));
    vec3 c = mix(v2EarthA, v2EarthB, smoothstep(0.3, 0.7, broad.r * 0.55 + near.g * 0.45));
    c *= (0.80 + near.r * 0.36) * mix(1.0, 0.8 + s1.b * 0.4, detail);
    c = mix(c, v2EarthA * 0.55, smoothstep(0.62, 0.76, s2.b) * detail * 0.6);
    rough = 0.95;
    bend = ((s1.rg - 0.5) * 0.6 + (s2.gr - 0.5) * 0.6) * detail;
    return c;
  }
  /* leans the surface's own way */
  void v2Lean(inout vec3 n, vec2 bend) { n = normalize(n + (viewMatrix * vec4(bend.x, 0.0, bend.y, 0.0)).xyz); }
  vec3 v2Worn(vec3 c, vec2 p) { vec4 a = texture2D(v2Noise, p / 23.0), b = texture2D(v2Noise, p / 3.7); return c * (0.80 + a.g * 0.24 + b.g * 0.12); }
`;

type Look = { settings: THREE.MeshStandardMaterialParameters; surface: string; cheap?: boolean };

const LOOKS: Record<string, Look> = {
  /* v: 0 in the middle of the road to 0.625 at its edge, 16 m each; above that the start's boards */
  road: {
    settings: { roughness: 0.8 },
    cheap: !theme.WET,
    surface: /* glsl */ `
      vec2 p = v2Uv * 16.0;
      float rough; vec2 bend;
      vec3 c = v2Asphalt(v2Uv.x * 0.0 + (abs(v2Up.y) > 0.6 ? v2World.xz : p), p.y, rough, bend);
      c = mix(c, v2Asphalt(p, p.y, rough, bend), 0.5);
      float edge = 10.0 - p.y;
      float line = v2Band(edge, 0.42, 0.66);
      float worn = 0.72 + 0.28 * texture2D(v2Noise, p / 3.1).g;
      c = mix(c, v2Line, line * worn);
      /* dashes in the middle */
      c = mix(c, v2Line, v2Band(p.y, -1.0, 0.09) * step(0.5, fract(p.x / 12.0)) * 0.55 * worn);
      ${theme.ROAD_GLOW ? 'v2Glow += v2Light * line * 0.9;' : ''}
      if (v2Uv.y > 0.64) {
        /* the road's raised sides: plain concrete with its joints, not stripes that read as arrows */
        c = v2Uv.y > 0.73 ? (fract(v2Uv.x) < 0.45 ? mix(v2RoadB, v2Accent, 0.6) : v2Shell * (0.92 - 0.2 * v2Lines(p.x / 4.0, 0.012))) : v2RoadA * 0.8;
        rough = 0.7;
      }
      diffuseColor.rgb = c; roughnessFactor = rough; v2Lean(normal, bend);
    `,
  },
  /* the start's and the finish's paving: chequers across its end */
  gate: {
    settings: { roughness: 0.7 },
    cheap: true,
    surface: /* glsl */ `
      float finish = step(0.5, fract(v2Uv.y));
      float t = fract(v2Uv.y * 2.0);
      vec2 p = v2Uv * vec2(6.15, 20.9);
      vec4 near = texture2D(v2Noise, v2World.xz / 5.0);
      vec3 c = mix(v2RoadB, finish > 0.5 ? v2Accent : v2Barrier2, 0.75);
      c = mix(c, v2Line, v2Lines(p.x / 3.075 + p.y / 3.075, 0.06) * 0.25);
      float band = v2Bands(t, 0.83, 0.985, fwidth(v2Uv.y * 2.0));
      float a = mod(floor(p.x / 0.769) + floor((t - 0.83) / 0.0775), 2.0);
      c = mix(c, mix(vec3(0.012), vec3(0.82), a), band);
      diffuseColor.rgb = c * (0.82 + near.g * 0.26);
    `,
  },
  grid: {
    settings: { roughness: 0.45, metalness: 0.6 },
    surface: /* glsl */ `
      vec2 at = v2Uv * vec2(8.0, 8.0);
      at.x += 0.5 * mod(floor(at.y), 2.0);
      float w = max(fwidth(v2Uv.x), fwidth(v2Uv.y)) * 8.0;
      float holes = mix(1.0 - smoothstep(0.30 - w, 0.30 + w, length(fract(at) - 0.5)), 0.28, smoothstep(0.4, 1.0, w));
      vec2 frame = abs(fract(v2Uv * vec2(1.0, 2.0)) - 0.5);
      float rim = max(v2Bands(frame.x, 0.45, 0.6, fwidth(v2Uv.x)), v2Bands(frame.y, 0.41, 0.6, fwidth(v2Uv.y) * 2.0));
      vec3 c = v2Worn(v2Metal, v2Flat());
      c = mix(c * 0.02, c, max(1.0 - holes, rim));
      diffuseColor.rgb = c; metalnessFactor *= max(1.0 - holes, rim);
    `,
  },
  /* arrows of light running the way it pushes */
  turbo: {
    settings: { roughness: 0.4 },
    surface: /* glsl */ `
      float t = abs(fract(v2Uv.y * 2.0) - 0.5);
      float s = (v2Uv.x * 16.0 + t * 5.2) / 4.0;
      float run = fract(s - v2Clock * 1.4);
      float w = fwidth(s);
      float arrow = mix(smoothstep(0.30 - w, 0.30 + w, run) * (1.0 - smoothstep(0.82 - w, 0.82 + w, run)), 0.5, smoothstep(0.4, 1.0, w));
      float lane = 1.0 - smoothstep(0.43, 0.46, t);
      vec4 near = texture2D(v2Noise, v2Flat() / 4.0);
      diffuseColor.rgb = mix(vec3(0.014, 0.015, 0.018), v2Barrier2, arrow * lane * 0.8) * (0.8 + near.g * 0.4);
      v2Glow += v2Light2 * arrow * lane * (0.5 + 0.9 * run) * ${theme.TURBO_GLOW.toFixed(2)} + v2Light2 * v2Band(t, 0.465, 0.49) * 0.6;
    `,
  },
  /* the sides of the road, by rows of their picture */
  border: {
    settings: { roughness: 0.5 },
    surface: /* glsl */ `
      float v = v2Uv.y, u = v2Uv.x;
      vec2 p = vec2(u * 16.0, v * 8.0);
      vec3 c; float rough = 0.5; vec3 glow = vec3(0.0);
      if (v > 0.725) { c = v2Shell * (1.0 - 0.35 * v2Lines(p.x / 4.0, 0.006)); c = mix(c, v2Line * 1.15, v2Band(v, 0.955, 0.985)); rough = 0.45; }
      else if (v > 0.565) { c = v2Dark * (0.6 + 0.8 * v2Blocks(p.x / 0.5)); }
      else if (v > 0.432) {
        /* the barrier: dark, with a thin row of small chevrons pointing the way the
           original's lettering read; one stretch in three our lettering instead
           (signs.ts panelsPicture), smaller, in the middle of the band */
        c = v2Barrier; rough = 0.35;
        float s = (v - 0.432) / 0.133;
        float seg = u * 2.0;
        float pick = v2Hash(vec2(floor(seg), floor(v2World.y / 6.0)) + floor(v2World.xz / 64.0));
        float row = floor(fract(pick * 7.0) * 4.0);
        float inside = v2Band(s, 0.2, 0.8);
        /* the picture's rows 4 to 7 have their arrows the other way, for a block set against the race; 8 to 11 have none, where it does not run along */
        vec3 word = textureGrad(v2Panels, vec2(clamp(fract(seg), 0.002, 0.998), 1.0 - (row + (v2WayV < -0.5 ? 4.0 : v2WayV < 0.5 ? 8.0 : 0.0) + 1.0 - clamp((s - 0.2) / 0.6, 0.02, 0.98)) / 12.0), vec2(dFdx(seg), dFdx(s) / 7.2), vec2(dFdy(seg), dFdy(s) / 7.2)).rgb * inside;
        /* in metres: the band is a metre high, a chevron each 2.7 metres, its arms at 45 degrees */
        float ym = abs(s - 0.5) * 1.06;
        float xm = fract(seg * 3.0) * 2.67;
        if (v2WayV < -0.5) xm = 2.67 - xm;
        float arm = abs(xm - (1.7 - ym));
        float aa = fwidth(seg * 3.0) * 2.67;
        float chevron = (1.0 - smoothstep(0.11 - aa, 0.11 + aa, arm)) * (1.0 - smoothstep(0.3 - aa, 0.3 + aa, ym));
        chevron = mix(chevron, 0.06, smoothstep(0.15, 0.6, aa));
        /* none where the race does not run along the barrier (../../way.ts) */
        chevron *= step(0.5, abs(v2WayV));
        bool lettered = pick > 0.66;
        float edge = v2Band(s, -0.1, 0.08) + v2Band(s, 0.92, 1.1);
        vec3 shown = lettered ? word : v2Light2 * chevron;
        c = mix(mix(v2Barrier, shown * 0.3, max(inside, chevron)), v2Line * 0.8, edge);
        glow = shown * (1.0 - edge) * ${theme.BARRIER_GLOW.toFixed(2)} * 0.7;
      }
      else if (v > 0.262) {
        float s = (v - 0.262) / 0.17;
        /* one calm colour with a thin white line: the road's edge, plain to see */
        c = mix(v2Barrier2, v2Line, v2Band(s, 0.84, 0.93)); rough = 0.4;
      }
      else {
        /* the original's green: the zones' blue is for the kerbs alone */
        c = mix(vec3(0.02, 0.16, 0.035), vec3(0.03, 0.22, 0.05), v2Blocks(p.x / 4.0));
        c = mix(c, v2Line, v2Band(v, 0.205, 0.228) + v2Band(v, 0.012, 0.03));
        rough = 0.65;
      }
      diffuseColor.rgb = v2Worn(c, v2Flat()); roughnessFactor = rough; v2Glow += glow;
    `,
  },
  kerb: {
    settings: { roughness: 0.6 },
    surface: /* glsl */ `
      vec3 c = v2Uv.y > 0.27 ? mix(v2Kerb, v2Line, v2Lines(v2Uv.y * 4.0 + 0.06, 0.045) * 0.9) : mix(v2Kerb2, v2Kerb, v2Blocks(v2Uv.x * 5.0));
      diffuseColor.rgb = v2Worn(c, v2Flat());
    `,
  },
  platform: {
    settings: { roughness: 0.75 },
    cheap: !theme.WET,
    surface: /* glsl */ `
      vec2 p = v2Flat();
      float rough; vec2 bend;
      vec3 c = v2Asphalt(p, 100.0, rough, bend);
      c = mix(c, c * 1.22, v2Hash(floor(v2Uv * 2.0 + 0.001)) * 0.8);
      vec2 tile = abs(fract(v2Uv * 2.0 + 0.5) - 0.5);
      float seam = max(v2Bands(tile.x, -1.0, 0.004, fwidth(v2Uv.x) * 2.0), v2Bands(tile.y, -1.0, 0.004, fwidth(v2Uv.y) * 2.0));
      c *= 1.0 - seam * 0.5;
      /* small crosses where four plates meet */
      vec2 cross2 = abs(fract(v2Uv + 0.5) - 0.5) * 16.0;
      float mark = max(v2Band(cross2.x, -1.0, 0.07) * step(cross2.y, 0.8), v2Band(cross2.y, -1.0, 0.07) * step(cross2.x, 0.8));
      c = mix(c, v2Line, mark * 0.6);
      ${theme.ROAD_GLOW ? 'v2Glow += v2Light * mark * 0.7;' : ''}
      diffuseColor.rgb = c; roughnessFactor = rough; v2Lean(normal, bend);
    `,
  },
  mat: {
    settings: { roughness: 0.85 },
    cheap: true,
    surface: /* glsl */ `
      vec2 at = fract(v2Uv * 12.0) - 0.5;
      float w = fwidth(v2Uv.x) * 12.0;
      float dots = mix(1.0 - smoothstep(0.28 - w, 0.28 + w, length(at)), 0.25, smoothstep(0.3, 0.9, w));
      vec2 p = v2Flat();
      diffuseColor.rgb = v2Worn(mix(v2Accent * 0.55, v2Accent * 0.8, dots), p);
    `,
  },
  /* tall dark walls and undersides: plates, a thin line of light here and there */
  dark: {
    settings: { roughness: 0.55, metalness: 0.15 },
    surface: /* glsl */ `
      vec2 p = v2Flat();
      vec2 plate = p / vec2(8.0, 4.0);
      vec3 c = v2Worn(v2Dark, p) * (0.82 + 0.36 * v2Hash(floor(plate)));
      c *= 1.0 - 0.6 * max(v2Lines(plate.x, 0.006), v2Lines(plate.y, 0.012));
      float row = v2Hash(vec2(floor(plate.y), 3.0));
      float strip = v2Lines(plate.y + 0.5, 0.018) * step(0.55, row) * step(abs(v2Up.y), 0.4);
      v2Glow += mix(v2Light, v2Light2, step(0.8, row)) * strip * ${theme.WALL_GLOW.toFixed(2)};
      diffuseColor.rgb = c;
    `,
  },
  details: {
    settings: { roughness: 0.5 },
    surface: /* glsl */ `
      vec2 p = v2Flat();
      vec3 c;
      if (v2Uv.y > 0.5) { c = v2Shell * 0.92 * (1.0 - 0.45 * max(v2Lines(v2Uv.y * 6.0 + 0.1, 0.02), v2Lines(v2Uv.x * 2.0, 0.004))); }
      else { c = v2Metal * (0.35 + 0.4 * v2Hash(floor(v2Uv * vec2(8.0, 16.0)))); metalnessFactor = 0.7; roughnessFactor = 0.42; }
      diffuseColor.rgb = v2Worn(c, p);
    `,
  },
  inside: {
    settings: { roughness: 0.55 },
    surface: /* glsl */ `
      float v = v2Uv.y, u = v2Uv.x;
      vec2 p = v2Flat();
      vec3 c;
      if (v > 0.635) {
        vec2 pad = abs(fract(vec2(u * 8.0, (v - 0.635) * 11.0)) - 0.5);
        float w = fwidth(u) * 8.0;
        c = v2Shell * mix(1.0 - 0.35 * smoothstep(0.40, 0.5, max(pad.x, pad.y)), 0.9, smoothstep(0.4, 1.0, w));
      } else if (v > 0.425) {
        c = v2Dark * 0.6;
        v2Glow += v2Light * v2Band(v, 0.585, 0.605) * ${theme.INSIDE_GLOW.toFixed(2)} + v2Light2 * step(0.6, v2Hash(floor(vec2(u * 9.0, v * 14.0)))) * v2Band(abs(fract(v * 14.0) - 0.5), -1.0, 0.2) * 0.16;
      } else c = mix(v2Shell, v2Dark, 0.35) * (1.0 - 0.4 * max(v2Lines(u * 4.0, 0.006), v2Lines(v * 7.0, 0.012)));
      diffuseColor.rgb = v2Worn(c, p);
    `,
  },
  /* all the great white shapes */
  shell: {
    settings: { roughness: 0.42 },
    surface: /* glsl */ `
      vec2 p = v2Flat();
      vec3 c = v2Worn(v2Shell, p);
      c *= 1.0 - 0.16 * max(v2Lines(p.x / 8.0, 0.0035), v2Lines(p.y / 4.0, 0.006));
      c *= 1.0 - 0.14 * smoothstep(0.5, 0.8, texture2D(v2Noise, vec2(p.y / 70.0, p.x / 8.0)).a) * step(abs(v2Up.y), 0.6);
      ${theme.SHELL_STRIPE ? 'c = mix(c, v2Accent, v2Lines(p.y / 16.0 + 0.23, 0.045) * step(abs(v2Up.y), 0.5) * 0.9);' : ''}
      diffuseColor.rgb = c;
    `,
  },
  /* woven out of rods: what is between them is open */
  lattice: {
    settings: { roughness: 0.5, metalness: 0.4, alphaToCoverage: true },
    surface: /* glsl */ `
      vec2 q = v2Uv * vec2(6.0, 6.0);
      vec2 w = fwidth(q);
      vec2 f = fract(q);
      float tri = abs(f.x - 0.5) * 2.0;
      float rods = max(max(v2Bands(abs(f.y - 0.5), 0.40, 0.6, w.y), v2Bands(abs(f.x - 0.5), 0.455, 0.6, w.x)), v2Bands(abs(f.y - tri), -1.0, 0.11, w.y + w.x));
      rods = mix(rods, 0.5, smoothstep(0.35, 0.9, max(w.x, w.y)));
      if (rods < 0.03) discard;
      diffuseColor = vec4(v2Worn(v2Metal * 0.8, v2Flat()), rods);
    `,
  },
  truss: {
    settings: { roughness: 0.42, alphaToCoverage: true },
    surface: /* glsl */ `
      float v = fract(v2Uv.y), u = v2Uv.x;
      float open = step(0.39, v) * step(v, 0.61);
      vec2 q = vec2(u * 3.0, (v - 0.39) / 0.22 * 1.0);
      float w = fwidth(u) * 3.0;
      float tri = abs(fract(q.x) - 0.5) * 2.0;
      float rods = max(max(step(q.y, 0.12), step(0.88, q.y)), max(v2Bands(abs(q.y - tri), -1.0, 0.13, w * 2.0), v2Bands(abs(fract(q.x) - 0.5), 0.46, 0.6, w)));
      float there = mix(1.0, mix(rods, 0.5, smoothstep(0.4, 1.0, w)), open);
      if (there < 0.03) discard;
      diffuseColor = vec4(v2Worn(v2Shell, v2Flat()), there);
    `,
  },
  brace: {
    settings: { roughness: 0.45, alphaToCoverage: true },
    surface: /* glsl */ `
      vec2 f = fract(v2Uv);
      vec2 w = fwidth(v2Uv);
      float a = w.x + w.y;
      float rods = max(max(v2Bands(abs(f.x - f.y), -1.0, 0.045, a), v2Bands(abs(f.x + f.y - 1.0), -1.0, 0.045, a)), max(max(v2Bands(abs(f.x - 0.5), 0.46, 0.6, w.x), v2Bands(abs(f.x - 0.5), -1.0, 0.035, w.x)), v2Bands(abs(f.y - 0.5), 0.455, 0.6, w.y)));
      if (rods < 0.03) discard;
      diffuseColor = vec4(v2Worn(v2Shell, v2Flat()), rods);
    `,
  },
  net: {
    settings: { roughness: 0.6, metalness: 0.5, alphaToCoverage: true },
    surface: /* glsl */ `
      vec2 f = v2Flat();
      vec2 p = vec2(f.x + f.y, f.x - f.y) / 0.34;
      vec2 w = fwidth(p);
      vec2 d = abs(fract(p) - 0.5);
      float cord = mix(max(v2Bands(d.x, 0.44, 0.6, w.x), v2Bands(d.y, 0.44, 0.6, w.y)), 0.17, smoothstep(0.35, 0.9, max(w.x, w.y)));
      if (cord < 0.02) discard;
      diffuseColor = vec4(v2Metal, cord);
    `,
  },
  glass: {
    settings: { roughness: 0.06, metalness: 0.2, alphaToCoverage: true, envMapIntensity: 1.3 },
    surface: /* glsl */ `
      vec2 f = fract(v2Uv);
      vec2 w = fwidth(v2Uv);
      float frame = max(max(v2Bands(abs(f.x - 0.5), 0.41, 0.6, w.x), v2Bands(abs(f.x - 0.5), -1.0, 0.012, w.x)), max(v2Bands(abs(f.y - 0.5), 0.45, 0.6, w.y), max(v2Bands(abs(f.y - 0.5), -1.0, 0.012, w.y), v2Bands(f.y, 0.315, 0.34, w.y))));
      diffuseColor = vec4(mix(v2Light * 0.10 + 0.02, v2Dark, frame), mix(0.30, 1.0, frame));
      roughnessFactor = mix(0.05, 0.5, frame); metalnessFactor = 0.2;
    `,
  },
  /* blown-up walls: satin, with seams */
  soft: {
    settings: { roughness: 0.38 },
    surface: /* glsl */ `
      vec2 p = v2Flat();
      float seam = v2Lines(p.x / 2.6, 0.02);
      vec3 c = mix(v2Accent, v2Shell, v2Lines(p.y / 9.0 + 0.4, 0.075) * step(abs(v2Up.y), 0.6));
      c *= (1.0 - 0.35 * seam) * (0.88 + texture2D(v2Noise, p / 11.0).g * 0.2);
      diffuseColor.rgb = c;
      v2Glow += c * 0.06;
    `,
  },
  castle: {
    settings: { roughness: 0.85 },
    surface: /* glsl */ `
      vec2 p = v2Flat();
      vec2 q = vec2(p.x / 1.3 + 0.5 * mod(floor(p.y / 0.62), 2.0), p.y / 0.62);
      float joint = max(v2Lines(q.x, 0.022), v2Lines(q.y, 0.045));
      vec3 stone = mix(v2Shell, v2EarthB, 0.35);
      vec3 c = v2Worn(stone, p) * (0.8 + 0.35 * mix(v2Hash(floor(q)), 0.5, smoothstep(0.3, 1.0, fwidth(q.y)))) * (1.0 - 0.4 * joint);
      float roof = smoothstep(0.30, 0.42, v2Up.y) * (1.0 - smoothstep(0.90, 0.97, v2Up.y));
      c = mix(c, v2Accent * (0.7 + 0.4 * fract(p.y / 0.34)), roof);
      diffuseColor.rgb = c; roughnessFactor = mix(0.88, 0.35, roof);
    `,
  },
  plant: {
    settings: { roughness: 0.7 },
    surface: /* glsl */ `
      vec2 p = v2Flat();
      vec3 c = mix(${vec(theme.PLANT[0])}, ${vec(theme.PLANT[1])}, texture2D(v2Noise, p / 2.6).g * 0.7 + 0.5 * smoothstep(0.0, 0.8, v2Up.y));
      c *= 0.75 + 0.35 * v2Blocks((p.x + p.y * 0.15) / 0.7);
      diffuseColor.rgb = c;
    `,
  },
  palm: {
    settings: { roughness: 0.75 },
    surface: /* glsl */ `
      vec2 p = v2Flat();
      vec3 trunk = vec3(0.20, 0.125, 0.07) * (0.7 + 0.5 * v2Blocks(p.y / 0.5));
      vec3 leaf = mix(${vec(theme.PLANT[0])}, ${vec(theme.PLANT[1])}, texture2D(v2Noise, p / 1.7).g);
      diffuseColor.rgb = fract(v2Uv.x) > 0.6 && fract(v2Uv.y) > 0.3 ? trunk : leaf;
    `,
  },
  /* boards: our own lettering (signs.ts panelsPicture), reading left to right
     the way the original's did, each board one of four, with a glint running
     the same way */
  screen: {
    settings: { roughness: 0.3 },
    surface: /* glsl */ `
      /* one picture over a whole board, and its arrows its way (../../way.ts boardsOf): rows 4 to 7 point back, 8 to 11 have none */
      /* seen from behind: the picture the right way round, its arrows still the race's way */
      float way = gl_FrontFacing ? v2WayV : -v2WayV;
      float row = floor(v2PickV * 4.0) + (way < -0.5 ? 4.0 : way < 0.5 ? 8.0 : 0.0);
      /* its own place in the picture (../../way.ts): whole rows. The gradients of what is not yet wrapped keep the seams out of the mip choice */
      vec2 q = vec2(clamp(fract(v2AtV.x), 0.002, 0.998), clamp(v2AtV.y - floor(min(v2AtV.y, ceil(v2AtV.y) - 0.0001)), 0.01, 0.99));
      if (!gl_FrontFacing) q.x = 1.0 - q.x;
      vec3 c = textureGrad(v2Panels, vec2(q.x, 1.0 - (row + 1.0 - q.y) / 12.0), dFdx(v2AtV) / vec2(1.0, 12.0), dFdy(v2AtV) / vec2(1.0, 12.0)).rgb;
      vec2 p = v2Flat();
      vec2 dots = abs(fract(p / 0.12) - 0.5);
      float near = 1.0 - smoothstep(0.2, 0.7, fwidth(p.x) / 0.12);
      float led = mix(0.85, 1.0 - smoothstep(0.32, 0.48, max(dots.x, dots.y)) * 0.7, near);
      float glint = smoothstep(0.85, 1.0, fract((way < -0.5 ? 1.0 - q.x : q.x) * 0.5 - v2Clock * 0.25));
      diffuseColor.rgb = c * 0.2;
      v2Glow += c * led * (0.8 + 0.5 * glint) * ${theme.SCREEN_GLOW.toFixed(2)};
    `,
  },
  earth: {
    settings: { roughness: 0.95 },
    cheap: true,
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Loose(v2World.xz, rough, bend);
      vec4 broad = texture2D(v2Noise, v2World.xz / 33.0);
      vec4 tufts = texture2D(v2Noise, v2World.xz / 2.1);
      float steep = smoothstep(0.12, 0.34, 1.0 - v2Up.y);
      c = mix(c, c * 0.72, steep);
      c = mix(c, mix(${vec(theme.PLANT[0])}, ${vec(theme.PLANT[1])}, tufts.g), smoothstep(0.46, 0.64, broad.g * 0.6 + tufts.b * 0.4) * (1.0 - steep) * ${theme.EARTH_GROWN.toFixed(2)});
      diffuseColor.rgb = c; roughnessFactor = rough; v2Lean(normal, bend * 0.6);
    `,
  },
  earthroad: {
    settings: { roughness: 0.9 },
    cheap: true,
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 side = v2Loose(v2World.xz, rough, bend);
      float mid = (v2Uv.y - 0.5) * 27.5;
      vec2 p = vec2(v2Uv.x * 33.0, mid);
      vec4 broad = texture2D(v2Noise, v2World.xz / 41.0);
      vec4 near = texture2D(v2Noise, v2World.xz / 7.0);
      vec4 stones = texture2D(v2Stones, v2World.xz / 1.5);
      float detail = 1.0 - smoothstep(15.0, 90.0, length(v2World - cameraPosition));
      float along = texture2D(v2Noise, vec2(p.x / 66.0, p.y / 6.0)).a;
      float off = mid + (broad.r - 0.5) * 4.0;
      float ruts = clamp((exp(-pow((abs(off) - 0.85) / 0.38, 2.0)) + 0.7 * exp(-pow((abs(off + 3.0) - 0.85) / 0.45, 2.0))) * (0.45 + along * 0.8), 0.0, 1.0);
      vec3 hard = v2EarthRoad * (0.76 + near.g * 0.26 + along * 0.22) * mix(1.0, 0.76 + stones.b * 0.48, detail);
      hard = mix(hard, v2EarthA, ruts * 0.62);
      float in01 = smoothstep(8.6, 6.4, abs(mid) + (near.g - 0.5) * 3.0);
      diffuseColor.rgb = mix(side, hard, in01);
      roughnessFactor = mix(rough, 0.88, in01);
      v2Lean(normal, mix(bend * 0.6, (stones.rg - 0.5) * 0.45 * detail, in01));
    `,
  },
  mixed: {
    settings: { roughness: 0.85 },
    cheap: true,
    surface: /* glsl */ `
      float rough, rough2; vec2 bend, bend2;
      vec3 a = v2Asphalt(v2World.xz, 100.0, rough, bend);
      vec3 b = v2Loose(v2World.xz, rough2, bend2);
      float t = smoothstep(0.25, 0.75, v2Uv.x + (texture2D(v2Noise, v2World.xz / 6.0).g - 0.5) * 0.7);
      diffuseColor.rgb = mix(a, mix(b, v2EarthRoad * (0.8 + texture2D(v2Noise, v2World.xz / 9.0).g * 0.3), 0.7), t);
      roughnessFactor = mix(rough, rough2, t);
    `,
  },
  water: {
    settings: { roughness: 0.06, metalness: 0.0, envMapIntensity: 1.0 },
    surface: /* glsl */ `
      vec2 p = v2World.xz;
      vec4 a = texture2D(v2Ripples, p / 7.0 + v2Clock * vec2(0.021, 0.013));
      vec4 b = texture2D(v2Ripples, p.yx / 17.0 - v2Clock * vec2(0.009, 0.014));
      float far = length(v2World - cameraPosition);
      vec2 lean = ((a.rg - 0.5) * 0.35 + (b.rg - 0.5) * 0.45) * (1.0 - smoothstep(80.0, 600.0, far) * 0.75);
      vec3 n = normalize(vec3(lean.x, 1.0, lean.y));
      normal = normalize((viewMatrix * vec4(n, 0.0)).xyz);
      vec3 eye = normalize(cameraPosition - v2World);
      float depth = 1.0 - clamp(dot(eye, n), 0.0, 1.0);
      /* light dancing on the bottom */
      float net = smoothstep(0.62, 0.9, 1.0 - abs(texture2D(v2Ripples, p / 5.0 + lean * 0.6 + v2Clock * 0.013).b - 0.5) * 3.0);
      diffuseColor.rgb = mix(${vec(theme.WATER[0])}, ${vec(theme.WATER[1])}, pow(depth, 0.6)) + vec3(0.10, 0.12, 0.10) * net * (1.0 - depth) * v2Direct;
      roughnessFactor = 0.06 + 0.10 * smoothstep(60.0, 500.0, far);
      v2Glow += ${vec(theme.WATER[0])} * 0.10;
    `,
  },
  pool: {
    settings: { roughness: 0.5 },
    surface: /* glsl */ `
      vec2 q = v2World.xz / 1.0;
      float tiles = max(v2Lines(q.x, 0.03), v2Lines(q.y, 0.03));
      diffuseColor.rgb = v2Worn(mix(mix(v2Shell, ${vec(theme.WATER[0])}, 0.35), v2Shell, tiles), v2World.xz);
    `,
  },
  arch: {
    settings: { roughness: 0.45 },
    surface: /* glsl */ `
      vec3 c = texture2D(v2Words, vec2(v2Uv.x, fract(v2Uv.y))).rgb;
      diffuseColor.rgb = v2Worn(c, v2Flat());
      v2Glow += c * ${theme.SIGN_GLOW.toFixed(2)} * 0.6;
    `,
  },
  lamp: {
    settings: { roughness: 0.35 },
    surface: /* glsl */ `
      vec2 at = fract(v2Uv * vec2(4.0, 4.0)) - 0.5;
      float w = max(fwidth(v2Uv.x), fwidth(v2Uv.y)) * 4.0;
      float on = 1.0 - smoothstep(0.30 - w, 0.30 + w, length(at));
      diffuseColor.rgb = v2Dark * 0.6;
      v2Glow += v2Light2 * mix(on, 0.28, smoothstep(0.4, 1.0, w)) * ${theme.LAMP_GLOW.toFixed(2)};
    `,
  },
};

export class Track {
  readonly group = new THREE.Group();
  private readonly clock = { value: 0 };
  private readonly made: { dispose(): void }[] = [];

  constructor(parts: Part[], shadow: StillShadow, environment: THREE.Texture, pictures: { noise: THREE.Texture; asphalt: THREE.Texture; ripples: THREE.Texture }, path?: Float32Array) {
    const words = wordsPicture();
    const panels = panelsPicture();
    this.made.push(words, panels);
    const uniforms = { v2Noise: { value: pictures.noise }, v2Stones: { value: pictures.asphalt }, v2Ripples: { value: pictures.ripples }, v2Words: { value: words }, v2Panels: { value: panels }, v2Clock: this.clock };
    const kinds = new Map<string, Part[]>();
    for (const part of parts) {
      const kind = kindOf(part.role);
      if (kind !== 'land') kinds.set(kind, [...(kinds.get(kind) ?? []), part]);
    }
    const add = (kind: string, geometry: THREE.BufferGeometry, look: Look, more: { vertexHead?: string; vertex?: string; head?: string } = {}) => {
      const material = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, envMap: look.cheap ? null : environment, ...look.settings }), shadow, kind, {
        cheap: look.cheap,
        uniforms,
        vertexHead: `varying vec2 v2Uv;\n${more.vertexHead ?? ''}`,
        vertex: `v2Uv = uv;\n${more.vertex ?? ''}`,
        head: `uniform sampler2D v2Ripples, v2Words, v2Panels;\n${HEAD}${more.head ?? ''}`,
        surface: look.surface,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `v2-${kind}`;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.made.push(geometry, material);
    };
    for (const [kind, list] of kinds) {
      if (kind !== 'sign') {
        const geometry = merge(list);
        /* the arrows' way (../../way.ts): -1 where an original block runs its picture against the race, 0 where the race does not run along it */
        if (kind === 'screen') {
          const boards = boardsOf(geometry, path);
          geometry.setAttribute('v2Way', new THREE.BufferAttribute(boards.way, 1));
          geometry.setAttribute('v2Pick', new THREE.BufferAttribute(boards.pick, 1));
          geometry.setAttribute('v2At', new THREE.BufferAttribute(boards.at, 2));
          add(kind, geometry, LOOKS[kind], { vertexHead: 'attribute float v2Way, v2Pick;\nattribute vec2 v2At;\nvarying float v2WayV, v2PickV;\nvarying vec2 v2AtV;', vertex: 'v2WayV = v2Way; v2PickV = v2Pick; v2AtV = v2At;', head: 'varying float v2WayV, v2PickV;\nvarying vec2 v2AtV;\n' });
        } else if (kind === 'border') {
          geometry.setAttribute('v2Way', new THREE.BufferAttribute(wayAlongU(geometry, path), 1));
          add(kind, geometry, LOOKS[kind], { vertexHead: 'attribute float v2Way;\nvarying float v2WayV;', vertex: 'v2WayV = v2Way;', head: 'varying float v2WayV;\n' });
        } else add(kind, geometry, LOOKS[kind]);
        continue;
      }
      const row: number[] = [];
      const geometry = merge(list, (_position, _uv, from, to, part) => {
        for (let i = from; i < to; i++) row.push(ROW_OF_BOARD[part.word ?? 0]);
      });
      geometry.setAttribute('row', new THREE.BufferAttribute(new Float32Array(row), 1));
      add(
        kind,
        geometry,
        {
          settings: { roughness: 0.4 },
          surface: /* glsl */ `
            vec3 c = texture2D(v2Words, vec2(clamp(fract(v2Uv.x), 0.002, 0.998), 1.0 - (floor(v2Row + 0.5) + 1.0 - clamp(fract(v2Uv.y), 0.01, 0.99)) / 6.0)).rgb;
            diffuseColor.rgb = c;
            v2Glow += c * ${theme.SIGN_GLOW.toFixed(2)};
          `,
        },
        { vertexHead: 'attribute float row;\nvarying float v2Row;', vertex: 'v2Row = row;', head: 'varying float v2Row;' },
      );
    }
  }

  update(seconds: number): void {
    this.clock.value = seconds % 3200;
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
