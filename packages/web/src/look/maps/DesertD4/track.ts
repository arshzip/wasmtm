/*
 * The track: the map's own shapes, vertex for vertex, so what is seen is what
 * is driven on. Each of the original's pictures has a look of its own here
 * (KINDS), drawn from the pieces' uvs where the original had something at a
 * place in its picture (lines, boards, arrows) and from where they stand
 * otherwise. The colours are in theme.ts.
 */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { merge } from '../../pieces';
import { vec } from '../../place';
import type { Part } from '../../roles';
import { signs as roadSigns, signsOf } from '../../way';
import { wordsPicture } from './signs';
import * as theme from './theme';

/* what each picture of the original is made of here; any other is 'concrete' */
const KINDS: Record<string, string> = {
  speedasphalt: 'road',
  speedturbo: 'turbo',
  speedfreewheeling: 'free',
  speedconcrete: 'concrete',
  speedconcreteborder: 'kerb',
  speedcrashbarrier: 'rail',
  speedbrushedmetal: 'steel',
  speedmetalgrid: 'grid',
  speedmetalalphas: 'fence',
  speedbridgealpha: 'bridge',
  speedwoodplanks: 'wood',
  speeddecors: 'rusty',
  speedroadsigns: 'boards',
  speedtrafficlightdiffuse: 'lights',
  advertisement: 'screen',
  speedrock: 'rock',
  speedcliff2rock: 'rock',
  speedsand: 'sand',
  speedriverground1: 'riverbed',
  speedcliff2plant: 'bush',
  speedsaguaro: 'cactus',
  echelle: 'ladder',
  seaheightpc3: 'water',
};
export const kindOf = (role: string): string => KINDS[role] ?? 'concrete';

const HEAD = /* glsl */ `
  uniform sampler2D v2Noise, v2Stones, v2Ripples, v2Words;
  uniform float v2Clock;
  varying vec2 v2Uv;
  float v2Bands(float x, float from, float to, float w) { w = w * 0.75 + 1e-4; return smoothstep(from - w, from + w, x) * (1.0 - smoothstep(to - w, to + w, x)); }
  float v2Band(float x, float from, float to) { return v2Bands(x, from, to, fwidth(x)); }
  float v2Hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  /* lines every unit of x, half2 wide (in units), faded out when too fine to see */
  float v2Lines(float x, float half2) {
    float w = fwidth(x);
    return mix(1.0 - smoothstep(half2 - w * 0.5, half2 + w, abs(fract(x + 0.5) - 0.5)), half2 * 2.0, smoothstep(0.35, 0.9, w));
  }
  vec2 v2FlatOf(vec3 n) { n = abs(n); return n.y > 0.7 ? v2World.xz : n.x > n.z ? v2World.zy : v2World.xy; }
  #define v2Flat() v2FlatOf(v2Up)
  const vec3 v2RoadA = ${vec(theme.ROAD[0])}, v2RoadB = ${vec(theme.ROAD[1])}, v2Line = ${vec(theme.LINE)}, v2Yellow = ${vec(theme.YELLOW)};
  const vec3 v2Concrete = ${vec(theme.CONCRETE)}, v2Steel = ${vec(theme.STEEL)}, v2Paint = ${vec(theme.PAINT)}, v2Accent = ${vec(theme.ACCENT)};
  vec3 v2Worn(vec3 c, vec2 p) { vec4 a = texture2D(v2Noise, p / 23.0), b = texture2D(v2Noise, p / 3.7); return c * (0.80 + a.g * 0.24 + b.g * 0.12); }
  /* asphalt: p in metres; mid: metres from where most drive */
  vec3 v2Asphalt(vec2 p, float mid, out float rough, out vec2 bend) {
    vec4 broad = texture2D(v2Noise, p / 61.0);
    vec4 near = texture2D(v2Noise, p / 13.0 + 0.3);
    vec4 stones = texture2D(v2Stones, p / 2.1);
    float detail = 1.0 - smoothstep(14.0, 85.0, length(v2World - cameraPosition));
    float streak = texture2D(v2Noise, vec2(p.x / 90.0, p.y / 7.0)).a;
    vec3 c = mix(v2RoadA, v2RoadB, clamp(broad.r * 0.55 + near.g * 0.35 + 0.05, 0.0, 1.0));
    c *= mix(1.0, 0.72 + stones.b * 0.56, detail);
    c *= 1.0 - 0.32 * exp(-pow(mid / 2.4, 2.0)) * (0.35 + streak * 0.9);
    c *= 1.0 - 0.09 * smoothstep(0.50, 0.78, texture2D(v2Noise, p / 37.0 + 0.7).g);
    /* sand blown over it */
    c = mix(c, ${vec(theme.SAND[2])} * 0.8, smoothstep(0.58, 0.8, texture2D(v2Noise, p / 19.0 + 0.2).r) * 0.35);
    rough = ${theme.WET ? 'mix(0.16, 0.62, smoothstep(0.38, 0.62, broad.g * 0.6 + near.r * 0.4))' : '0.82 - 0.14 * streak'};
    bend = (stones.rg - 0.5) * 0.42 * detail * smoothstep(0.1, 0.6, rough);
    return c;
  }
  void v2Lean(inout vec3 n, vec2 bend) { n = normalize(n + (viewMatrix * vec4(bend.x, 0.0, bend.y, 0.0)).xyz); }
  /* the road's picture: across (u, 0 to 1) and along (m); its lines */
  vec3 v2Road(vec3 up, out float rough, out vec2 bend) {
    vec2 p = vec2(v2Uv.y * 32.0, (v2Uv.x - 0.5) * 17.2);
    vec3 c = v2Asphalt(abs(up.y) > 0.6 ? v2World.xz : p, p.y, rough, bend);
    float worn = 0.7 + 0.3 * texture2D(v2Noise, p / 3.1).g;
    float side = abs(v2Uv.x - 0.5);
    c = mix(c, v2Line, v2Band(side, 0.452, 0.468) * worn);
    c = mix(c, v2Yellow, v2Band(side, 0.0, 0.009) * step(0.5, fract(v2Uv.y * 4.0)) * worn);
    return c;
  }
  /* a 0 to 1 square of a board's picture, row of the words (0 START, 1 FINISH, 2 CHECKPOINT) */
  vec3 v2Board(vec2 at, float row) { return texture2D(v2Words, vec2(clamp(at.x, 0.002, 0.998), 1.0 - (row + 1.0 - clamp(at.y, 0.01, 0.99)) / 6.0)).rgb; }
  /* layered rock, by height */
  vec3 v2Rock(vec3 w, vec3 up, out vec2 bend) {
    vec4 n1 = texture2D(v2Noise, w.xz / 90.0 + w.y / 400.0);
    float h = w.y + (n1.r - 0.5) * 10.0;
    float a = texture2D(v2Noise, vec2(h / 37.0, 0.37)).r, b = texture2D(v2Noise, vec2(h / 11.0, 0.81)).g, d = texture2D(v2Noise, vec2(h / 2.3, 0.23)).g;
    vec3 c = mix(${vec(theme.ROCK[0])}, ${vec(theme.ROCK[1])}, smoothstep(0.30, 0.65, a));
    c = mix(c, ${vec(theme.ROCK[2])}, smoothstep(0.62, 0.72, b) * 0.7);
    c *= 0.82 + d * 0.3;
    vec2 q = v2FlatOf(up);
    vec4 s = texture2D(v2Stones, q / 3.3);
    c *= 0.85 + s.b * 0.3;
    bend = (s.rg - 0.5) * 0.7;
    return c;
  }
  vec3 v2Sand(vec2 xz, float far, out vec2 bend) {
    vec4 n1 = texture2D(v2Noise, xz / 410.0);
    vec4 n2 = texture2D(v2Noise, xz / 57.0 + n1.rg * 0.2);
    vec4 n3 = texture2D(v2Noise, xz / 7.3);
    float fine = 1.0 - smoothstep(25.0, 130.0, far);
    vec3 c = mix(${vec(theme.SAND[0])}, ${vec(theme.SAND[1])}, smoothstep(0.30, 0.70, n1.r * 0.5 + n2.r * 0.5));
    c = mix(c, ${vec(theme.SAND[2])}, smoothstep(0.52, 0.80, n2.g * 0.6 + n1.g * 0.4) * 0.7);
    c *= 0.82 + n3.g * 0.32;
    float wave = dot(xz, vec2(2.1, 1.1)) + n2.r * 34.0 + n3.r * 5.0;
    c *= 1.0 + sin(wave) * 0.06 * fine;
    bend = vec2(cos(wave) * 0.12 * fine, 0.0) + (texture2D(v2Stones, xz / 2.0).rg - 0.5) * 0.3 * fine;
    return c;
  }
`;

type Look = { settings: THREE.MeshStandardMaterialParameters; surface: string; cheap?: boolean };

const LOOKS: Record<string, Look> = {
  road: {
    settings: { roughness: 0.8 },
    cheap: !theme.WET,
    surface: /* glsl */ `
      float rough; vec2 bend;
      diffuseColor.rgb = v2Road(v2Up, rough, bend); roughnessFactor = rough; v2Lean(normal, bend);
    `,
  },
  /* arrows the way it pushes, three across */
  turbo: {
    settings: { roughness: 0.7 },
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      float lane = fract(v2Uv.x * 3.0) - 0.5;
      float t = fract(v2Uv.y * 2.0 - v2Clock * 0.8);
      float arrow = v2Band(abs(lane) + t * 0.55, 0.18, 0.34) * step(0.1, t);
      c = mix(c, v2Accent, arrow * 0.9);
      v2Glow += v2Accent * arrow * ${theme.TURBO_GLOW.toFixed(2)} * 0.5;
      diffuseColor.rgb = c; roughnessFactor = rough;
    `,
  },
  /* where the engine is cut: stripes across */
  free: {
    settings: { roughness: 0.75 },
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      float in2 = v2Band(v2Uv.x, 0.07, 0.93);
      float s = step(0.5, fract((v2Uv.x * 17.2 + v2Uv.y * 10.7) / 3.2));
      c = mix(c, mix(vec3(0.75, 0.73, 0.7), vec3(0.62, 0.08, 0.03), s), in2 * 0.9);
      diffuseColor.rgb = c; roughnessFactor = rough;
    `,
  },
  concrete: {
    settings: { roughness: 0.85 },
    cheap: true,
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c = v2Worn(v2Concrete, q);
      c *= 1.0 - 0.25 * max(v2Lines(q.x / 4.0, 0.006), v2Lines(q.y / 4.0, 0.006));
      c = mix(c, ${vec(theme.SAND[1])} * 0.9, smoothstep(0.6, 0.85, texture2D(v2Noise, q / 15.0).r) * 0.4 * smoothstep(0.3, 0.9, v2Up.y));
      diffuseColor.rgb = c;
    `,
  },
  /* the road's raised sides: concrete, with a band of hazard stripes */
  kerb: {
    settings: { roughness: 0.8 },
    cheap: true,
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c = v2Worn(v2Concrete * 1.15, q);
      float band = v2Band(fract(v2Uv.y), 0.55, 0.8);
      float s = step(0.5, fract(v2Uv.x * 30.0 + fract(v2Uv.y) * 2.0));
      c = mix(c, mix(vec3(0.03), v2Accent, s), band * 0.85);
      diffuseColor.rgb = c;
    `,
  },
  /* steel rails, bent in waves across */
  rail: {
    settings: { roughness: 0.35, metalness: 0.85 },
    surface: /* glsl */ `
      float v = fract(v2Uv.y);
      float wave = 0.75 + 0.25 * sin(v * 6.2832 * 2.0);
      vec3 c = v2Worn(v2Steel * 1.3, v2Flat()) * wave;
      c *= 1.0 - 0.5 * v2Band(v, 0.47, 0.53);
      diffuseColor.rgb = c;
    `,
  },
  steel: {
    settings: { roughness: 0.4, metalness: 0.8 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      float brushed = texture2D(v2Noise, vec2(q.x / 0.3, q.y / 9.0)).g;
      diffuseColor.rgb = v2Worn(v2Steel, q) * (0.85 + brushed * 0.3);
    `,
  },
  grid: {
    settings: { roughness: 0.5, metalness: 0.7 },
    surface: /* glsl */ `
      vec2 at = v2Uv * 32.0;
      float w = max(fwidth(at.x), fwidth(at.y));
      vec2 f = abs(fract(at) - 0.5);
      float bar = max(1.0 - smoothstep(0.38 - w, 0.38 + w, 0.5 - f.x), 1.0 - smoothstep(0.38 - w, 0.38 + w, 0.5 - f.y));
      bar = mix(bar, 0.6, smoothstep(0.4, 1.0, w));
      if (bar < 0.3) discard;
      diffuseColor.rgb = v2Worn(v2Steel * 0.8, v2Flat());
    `,
  },
  /* railings: rails along, bars up */
  fence: {
    settings: { roughness: 0.5, metalness: 0.7 },
    surface: /* glsl */ `
      float v = fract(v2Uv.y), u = v2Uv.x;
      float w = fwidth(u * 24.0);
      float bars = v2Lines(u * 24.0, 0.12) * step(0.5, v);
      float low = v2Lines(u * 8.0, 0.08) * step(v, 0.5);
      float rails = v2Band(v, 0.93, 0.98) + v2Band(v, 0.55, 0.6) + v2Band(v, 0.47, 0.5);
      if (max(max(bars, low), rails) < 0.4) discard;
      diffuseColor.rgb = v2Worn(mix(v2Steel, v2Paint, 0.5), v2Flat());
    `,
  },
  /* the bridges and towers: painted steel, panels and rivets */
  bridge: {
    settings: { roughness: 0.55, metalness: 0.3 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c = v2Worn(v2Paint, q * 1.7);
      c *= 1.0 - 0.3 * max(v2Lines(v2Uv.x * 8.0, 0.02), v2Lines(v2Uv.y * 6.0, 0.02));
      float rivet = v2Lines(v2Uv.x * 64.0, 0.12) * v2Lines(v2Uv.y * 6.0 + 0.04, 0.03);
      c *= 1.0 - 0.3 * rivet;
      /* paint gone in places */
      float bare = smoothstep(0.62, 0.78, texture2D(v2Noise, q / 4.0).g * 0.6 + texture2D(v2Noise, q / 0.9).r * 0.4);
      c = mix(c, ${vec(theme.RUST[0])} * 0.7, bare * 0.6);
      diffuseColor.rgb = c;
    `,
  },
  wood: {
    settings: { roughness: 0.85 },
    cheap: true,
    surface: /* glsl */ `
      vec2 q = v2Uv * vec2(7.7, 18.4);
      float plank = floor(q.x / 0.3);
      float grain = texture2D(v2Noise, vec2(q.x * 3.0, q.y / 4.0 + plank * 0.37)).g;
      vec3 c = mix(${vec(theme.WOOD[0])}, ${vec(theme.WOOD[1])}, grain * 0.7 + v2Hash(vec2(plank, 3.0)) * 0.3);
      c *= 1.0 - 0.6 * v2Lines(q.x / 0.3, 0.05);
      diffuseColor.rgb = c;
    `,
  },
  /* tanks, pipes, sheds, containers: patches of old paint and rust */
  rusty: {
    settings: { roughness: 0.75, metalness: 0.25 },
    surface: /* glsl */ `
      vec2 cell = floor(v2Uv * vec2(2.0, 4.0));
      float k = v2Hash(cell + 7.0);
      vec3 paint = k < 0.33 ? ${vec(theme.RUST[0])} : k < 0.66 ? ${vec(theme.RUST[1])} : ${vec(theme.RUST[2])};
      vec2 q = v2Flat();
      float ribs = 0.88 + 0.12 * sin(v2Uv.x * 6.2832 * 40.0);
      float rust = smoothstep(0.5, 0.75, texture2D(v2Noise, q / 3.0).r * 0.6 + texture2D(v2Noise, q / 0.7).g * 0.4);
      vec3 c = mix(paint, ${vec(theme.RUST[0])} * 0.8, rust) * ribs;
      diffuseColor.rgb = v2Worn(c, q);
    `,
  },
  /* the signs over and by the road: the start's, the checkpoints', the finish's, and arrows */
  boards: {
    settings: { roughness: 0.5 },
    surface: /* glsl */ `
      float u = v2Uv.x, v = fract(v2Uv.y), y = 1.0 - v;
      vec3 c = vec3(0.55, 0.56, 0.58);
      if (y < 0.205) c = v2Board(vec2(u / 0.98, 1.0 - y / 0.205), 2.0);
      else if (u < 0.58 && y > 0.235 && y < 0.435) c = v2Board(vec2(u / 0.58, 1.0 - (y - 0.235) / 0.2), 1.0);
      else if (u < 0.58 && y > 0.475 && y < 0.685) c = v2Board(vec2(u / 0.58, 1.0 - (y - 0.475) / 0.21), 0.0);
      else {
        /* small signs: the way on */
        c = v2RoadSign();
      }
      diffuseColor.rgb = c;
      v2Glow += c * ${theme.SIGN_GLOW.toFixed(2)};
    `,
  },
  lights: {
    settings: { roughness: 0.4 },
    surface: /* glsl */ `
      vec2 at = vec2(v2Uv.x, fract(v2Uv.y) * 3.0);
      float which = floor(at.y);
      float on = 1.0 - smoothstep(0.32, 0.36, length(fract(at) - 0.5));
      vec3 lamp = which < 0.5 ? vec3(0.1, 0.9, 0.5) : which < 1.5 ? vec3(1.0, 0.7, 0.05) : vec3(1.0, 0.08, 0.04);
      diffuseColor.rgb = mix(vec3(0.6, 0.45, 0.05), lamp * 0.4, on);
      v2Glow += lamp * on * ${theme.LAMP_GLOW.toFixed(2)};
    `,
  },
  screen: {
    settings: { roughness: 0.35 },
    surface: /* glsl */ `
      vec2 at = vec2(v2Uv.x, fract(v2Uv.y));
      vec3 c = mix(vec3(0.02), v2Accent, v2Band(at.y, 0.35, 0.65) * v2Band(fract(at.x * 6.0 - at.y * 2.0), 0.0, 0.5));
      diffuseColor.rgb = c;
      v2Glow += c * 0.6;
    `,
  },
  rock: {
    settings: { roughness: 0.92 },
    surface: /* glsl */ `
      vec2 bend;
      vec3 c = v2Rock(v2World, v2Up, bend);
      /* sand settles on what is flat */
      vec2 b2;
      vec3 s = v2Sand(v2World.xz, length(v2World - cameraPosition), b2);
      float flat2 = smoothstep(0.75, 0.92, v2Up.y + (texture2D(v2Noise, v2World.xz / 8.0).g - 0.5) * 0.25);
      diffuseColor.rgb = mix(c, s, flat2);
      v2Lean(normal, mix(bend, b2, flat2));
    `,
  },
  sand: {
    settings: { roughness: 0.95 },
    surface: /* glsl */ `
      vec2 bend;
      diffuseColor.rgb = v2Sand(v2World.xz, length(v2World - cameraPosition), bend);
      v2Lean(normal, bend);
    `,
  },
  riverbed: {
    settings: { roughness: 0.6 },
    surface: /* glsl */ `
      vec2 bend;
      vec3 c = v2Sand(v2World.xz, length(v2World - cameraPosition), bend) * 0.62;
      c = mix(c, ${vec(theme.ROCK[0])} * 0.6, smoothstep(0.55, 0.75, texture2D(v2Stones, v2World.xz / 1.7).b) * 0.6);
      diffuseColor.rgb = c; v2Lean(normal, bend);
    `,
  },
  /* dry bushes on the cliffs' tops */
  bush: {
    settings: { roughness: 0.9 },
    surface: /* glsl */ `
      vec2 at = vec2(v2Uv.x, fract(v2Uv.y)) - vec2(0.5, 0.45);
      float n = texture2D(v2Noise, v2Uv * 3.0).r * 0.5 + texture2D(v2Noise, v2Uv * 11.0).g * 0.5;
      float r = length(at * vec2(1.0, 1.25)) + (n - 0.5) * 0.35;
      if (r > 0.42) discard;
      diffuseColor.rgb = mix(${vec(theme.PLANT[0])}, ${vec(theme.PLANT[1])}, n) * (0.6 + 0.5 * smoothstep(-0.4, 0.3, -at.y));
    `,
  },
  cactus: {
    settings: { roughness: 0.6 },
    surface: /* glsl */ `
      float ribs = 0.7 + 0.3 * sin(v2Uv.x * 6.2832 * 3.0);
      vec3 c = mix(${vec(theme.CACTUS[0])}, ${vec(theme.CACTUS[1])}, texture2D(v2Noise, v2Uv * vec2(2.0, 6.0)).g) * ribs;
      diffuseColor.rgb = c;
    `,
  },
  ladder: {
    settings: { roughness: 0.5, metalness: 0.7 },
    surface: /* glsl */ `
      float u = v2Uv.x, v = v2Uv.y;
      float rails = v2Band(u, 0.17, 0.23) + v2Band(u, 0.66, 0.72);
      float rungs = v2Lines(v * 8.0, 0.06) * v2Band(u, 0.2, 0.69);
      if (rails + rungs < 0.4) discard;
      diffuseColor.rgb = v2Steel * 0.7;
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
      diffuseColor.rgb = mix(${vec(theme.WATER[0])}, ${vec(theme.WATER[1])}, pow(depth, 0.6));
      roughnessFactor = 0.06 + 0.10 * smoothstep(60.0, 500.0, far);
    `,
  },
};

export class Track {
  readonly group = new THREE.Group();
  private readonly clock = { value: 0 };
  private readonly made: { dispose(): void }[] = [];

  constructor(parts: Part[], shadow: StillShadow, environment: THREE.Texture, pictures: { noise: THREE.Texture; asphalt: THREE.Texture; ripples: THREE.Texture }, path?: Float32Array) {
    const words = wordsPicture();
    this.made.push(words);
    const uniforms = { v2Noise: { value: pictures.noise }, v2Stones: { value: pictures.asphalt }, v2Ripples: { value: pictures.ripples }, v2Words: { value: words }, v2Clock: this.clock };
    const kinds = new Map<string, Part[]>();
    for (const part of parts) {
      const kind = kindOf(part.role);
      kinds.set(kind, [...(kinds.get(kind) ?? []), part]);
    }
    for (const [kind, list] of kinds) {
      const look = LOOKS[kind];
      const signed = kind === 'boards';
      const material = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, envMap: look.cheap ? null : environment, ...look.settings }), shadow, kind, {
        cheap: look.cheap,
        uniforms,
        vertexHead: `varying vec2 v2Uv;\n${signed ? roadSigns.vertexHead : ''}`,
        vertex: `v2Uv = uv;\n${signed ? roadSigns.vertex : ''}`,
        head: signed ? HEAD + roadSigns.head : HEAD,
        surface: look.surface,
      });
      const geometry = merge(list);
      if (signed) geometry.setAttribute('v2Sign', new THREE.BufferAttribute(signsOf(geometry, path), 4));
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `v2-${kind}`;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.made.push(geometry, material);
    }
  }

  update(seconds: number): void {
    this.clock.value = seconds % 3200;
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
