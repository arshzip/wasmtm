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
import { pushGlsl, signs as roadSigns, signsOf } from '../../way';
import { wordsPicture } from './signs';
import * as theme from './theme';
import { wallsGlsl } from './walls';

/* what each picture of the original is made of here; any other is 'concrete' */
const KINDS: Record<string, string> = {
  coastroad: 'road',
  coastcornicheroad: 'road',
  coastcircuit1: 'circuit',
  coastcornichetransition: 'track',
  coastroadmarks: 'marks',
  coastroadturbo: 'turbo',
  coasttunnelturbo: 'turbo',
  coasttunnelturbo2: 'turbo',
  coastconcrete: 'stone',
  coastdirt1: 'land',
  coastwarpgrass: 'land',
  coastvillage: 'village',
  coasttunnel: 'tunnel',
  coasttunnelsigns: 'led',
  coastroadsigns: 'works',
  coastroadsigns2: 'race',
  coastcircuitsigns: 'trackside',
  coastitemsalpha: 'items',
  coastsigns: 'roundsign',
  coastgrid: 'mesh',
  coastboats: 'boat',
  coastyacht: 'yacht',
  coastyachtfloor: 'deck',
  coastyachtalpha: 'glass',
  coastsubsea1: 'seabed',
  seaheightpc3: 'water',
  advertisement: 'screen',
};
export const kindOf = (role: string): string => KINDS[role] ?? 'stone';
/* drawn as trees of our own (foliage.ts) */
export const TREES = /^coast(vegetation|vegetation2|plantes)$/;

const HEAD = /* glsl */ `
  uniform sampler2D v2Noise, v2Stones, v2Ripples, v2Words;
  uniform float v2Clock;
  varying vec2 v2Uv;
  float v2Bands(float x, float from, float to, float w) { w = w * 0.75 + 1e-4; return smoothstep(from - w, from + w, x) * (1.0 - smoothstep(to - w, to + w, x)); }
  float v2Band(float x, float from, float to) { return v2Bands(x, from, to, fwidth(x)); }
  float v2Hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  ${wallsGlsl}
  /* lines every unit of x, half2 wide (in units), faded out when too fine to see */
  float v2Lines(float x, float half2) {
    float w = fwidth(x);
    return mix(1.0 - smoothstep(half2 - w * 0.5, half2 + w, abs(fract(x + 0.5) - 0.5)), half2 * 2.0, smoothstep(0.35, 0.9, w));
  }
  vec2 v2FlatOf(vec3 n) { n = abs(n); return n.y > 0.7 ? v2World.xz : n.x > n.z ? v2World.zy : v2World.xy; }
  #define v2Flat() v2FlatOf(v2Up)
  const vec3 v2RoadA = ${vec(theme.ROAD[0])}, v2RoadB = ${vec(theme.ROAD[1])}, v2Line = ${vec(theme.LINE)};
  const vec3 v2Concrete = ${vec(theme.CONCRETE)}, v2Steel = ${vec(theme.STEEL)}, v2Accent = ${vec(theme.ACCENT)};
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
    rough = ${theme.WET ? 'mix(0.16, 0.62, smoothstep(0.38, 0.62, broad.g * 0.6 + near.r * 0.4))' : '0.82 - 0.14 * streak'};
    bend = (stones.rg - 0.5) * 0.42 * detail * smoothstep(0.1, 0.6, rough);
    return c;
  }
  void v2Lean(inout vec3 n, vec2 bend) { n = normalize(n + (viewMatrix * vec4(bend.x, 0.0, bend.y, 0.0)).xyz); }
  /* asphalt laid where it stands */
  vec3 v2Road(vec3 up, out float rough, out vec2 bend) {
    return v2Asphalt(v2FlatOf(up), 3.0, rough, bend);
  }
  /* a 0 to 1 square of a board's picture, row of the words (0 START, 1 FINISH, 2 CHECKPOINT) */
  vec3 v2Board(vec2 at, float row) { return texture2D(v2Words, vec2(clamp(at.x, 0.002, 0.998), 1.0 - (row + 1.0 - clamp(at.y, 0.01, 0.99)) / 6.0)).rgb; }
  /* old stones in rows, by where they stand */
  vec3 v2Stone(vec2 q) {
    vec2 b = q / vec2(0.9, 0.45);
    b.x += 0.5 * mod(floor(b.y), 2.0);
    vec2 cell = floor(b);
    float k = v2Hash(cell);
    vec3 c = mix(${vec(theme.STONE[0])}, ${vec(theme.STONE[1])}, k * 0.7 + texture2D(v2Noise, q / 5.0).g * 0.3);
    vec2 f = abs(fract(b) - 0.5);
    float joint = max(1.0 - smoothstep(0.40, 0.47, 0.5 - f.x * 0.9 - 0.04), 1.0 - smoothstep(0.38, 0.46, 0.5 - f.y));
    c *= 1.0 - 0.45 * joint * (1.0 - smoothstep(25.0, 80.0, length(v2World - cameraPosition)));
    return v2Worn(c, q);
  }
  /* the dry land: dirt, dry grass, scrub */
  vec3 v2Land(vec2 xz, float far, out vec2 bend) {
    vec4 n1 = texture2D(v2Noise, xz / 230.0);
    vec4 n2 = texture2D(v2Noise, xz / 41.0 + n1.rg * 0.2);
    vec4 n3 = texture2D(v2Noise, xz / 6.1);
    float fine = 1.0 - smoothstep(25.0, 130.0, far);
    vec3 c = mix(${vec(theme.LAND[0])}, ${vec(theme.LAND[1])}, smoothstep(0.35, 0.65, n1.r * 0.5 + n2.r * 0.5));
    c = mix(c, ${vec(theme.LAND[2])}, smoothstep(0.55, 0.75, n2.g * 0.6 + n1.b * 0.4) * 0.8);
    c *= 0.8 + n3.g * 0.35;
    vec4 s = texture2D(v2Stones, xz / 1.9);
    /* blades of grass (../../noise.ts: the picture's alpha) */
    c *= mix(1.0, 0.52 + s.a * 0.92, fine);
    bend = (s.rg - 0.5) * 0.08 * fine;
    return c;
  }
  ${pushGlsl}
`;

type Look = { settings: THREE.MeshStandardMaterialParameters; surface: string; cheap?: boolean };

const LOOKS: Record<string, Look> = {
  /* roads: asphalt on top; the walls under them are old stone */
  road: {
    settings: { roughness: 0.8 },
    cheap: !theme.WET,
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      if (v2Up.y < 0.6) { c = v2Stone(v2Flat()); rough = 0.9; bend = vec2(0.0); }
      diffuseColor.rgb = c; roughnessFactor = rough; v2Lean(normal, bend);
    `,
  },
  circuit: {
    settings: { roughness: 0.75 },
    cheap: !theme.WET,
    surface: /* glsl */ `
      float rough; vec2 bend;
      diffuseColor.rgb = v2Road(v2Up, rough, bend) * 0.85; roughnessFactor = rough; v2Lean(normal, bend);
    `,
  },
  /* a road across dirt: the road in the middle of its picture */
  track: {
    settings: { roughness: 0.85 },
    surface: /* glsl */ `
      float rough; vec2 bend, b2;
      vec3 road = v2Road(v2Up, rough, bend);
      vec3 land = v2Land(v2World.xz, length(v2World - cameraPosition), b2);
      float y = 1.0 - fract(v2Uv.y);
      float on = v2Bands(y + (texture2D(v2Noise, v2World.xz / 4.0).g - 0.5) * 0.06, 0.43, 0.64, 0.01);
      diffuseColor.rgb = mix(land, road, on);
    `,
  },
  /* the start's paving: chequers at the ends */
  marks: {
    settings: { roughness: 0.8 },
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      float u = v2Uv.x, y = 1.0 - fract(v2Uv.y);
      float check = mod(floor(u * 40.0) + floor(y * 40.0), 2.0);
      float edge = (step(u, 0.1) + step(0.9, u)) * step(y, 0.3);
      c = mix(c, mix(vec3(0.02), v2Line, check), edge * 0.9);
      diffuseColor.rgb = c; roughnessFactor = rough;
    `,
  },
  turbo: {
    settings: { roughness: 0.7 },
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      float streak = v2Push(v2Uv.x * 0.5, v2Uv.y);
      c = mix(c, v2Accent, streak * 0.85);
      v2Glow += v2Accent * streak * 0.5;
      diffuseColor.rgb = c; roughnessFactor = rough;
    `,
  },
  stone: {
    settings: { roughness: 0.9 },
    cheap: true,
    surface: /* glsl */ `
      diffuseColor.rgb = v2Up.y > 0.7 ? v2Worn(v2Concrete, v2Flat()) : v2Stone(v2Flat());
    `,
  },
  land: {
    settings: { roughness: 0.95 },
    surface: /* glsl */ `
      vec2 bend;
      vec3 c = v2Land(v2World.xz, length(v2World - cameraPosition), bend);
      /* steep: bare earth and rock */
      c = mix(c, v2Stone(v2Flat()) * 0.75, smoothstep(0.55, 0.3, v2Up.y) * 0.7);
      diffuseColor.rgb = c; v2Lean(normal, bend);
    `,
  },
  /* houses: plaster with shutters by the window, tiles on what faces up */
  village: {
    settings: { roughness: 0.85 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      if (v2Up.y > 0.5) {
        float tile = mix(0.75 + 0.25 * sin(q.x / 0.22 * 6.2832), 0.75, smoothstep(0.08, 0.20, max(fwidth(q.x), fwidth(q.y))));
        diffuseColor.rgb = v2Worn(${vec(theme.TILES)} * tile * v2Tiles(q, vec2(0.22, 0.32)), q);
      } else {
        float k = v2Hash(floor(v2World.xz / 9.0));
        vec3 wall = k < 0.33 ? ${vec(theme.PLASTER[0])} : k < 0.66 ? ${vec(theme.PLASTER[1])} : ${vec(theme.PLASTER[2])};
        vec2 w = q / vec2(3.0, 3.2);
        vec2 f = fract(w) - 0.5;
        V2Window o = v2Window(w, fwidth(w), vec2(3.0, 3.2), vec4(0.36, 0.28, 0.64, 0.76), vec2(2.0, 3.0), 0.20, v2Look(v2Ray, v2Up), k, 0.3);
        vec2 e = fwidth(w) * 0.6 + 1e-4;
        float slats = 0.78 + 0.34 * mix(step(0.45, fract(q.y * 11.0)), 0.55, smoothstep(0.02, 0.06, fwidth(q.y)));
        float shutter = v2Box(vec2(abs(f.x), f.y), vec4(0.15, -0.22, 0.29, 0.26), e);
        float base = step(q.y / 3.2 - floor(q.y / 3.2), 0.05);
        vec3 c = v2Worn(wall, q) * (1.0 - 0.10 * base);
        /* the shade beside a shutter, and stone round the window */
        c *= 1.0 - 0.22 * v2Box(vec2(abs(f.x), f.y), vec4(0.14, -0.25, 0.31, 0.25), e * 2.0);
        c = mix(c, wall * 1.15, v2Box(f + 0.5, vec4(0.345, 0.25, 0.655, 0.79), e));
        c = mix(c, ${vec(theme.SHUTTERS)} * slats, shutter);
        c = mix(c, wall * o.side * 0.9, o.hole);
        c = mix(c, vec3(0.012, 0.015, 0.02) + o.room * (1.0 - o.lit) * 0.4, o.glass);
        v2Glow += vec3(1.0, 0.75, 0.4) * o.room * o.lit * o.glass * ${(theme.WINDOW_GLOW * 1.4).toFixed(2)} + v2InGlass(v2Ray, v2Up, o.id) * o.glass;
        diffuseColor.rgb = c;
      }
    `,
  },
  /* inside the tunnels: white tiles, lamps in a row, a dark top */
  tunnel: {
    settings: { roughness: 0.4 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c = v2Worn(vec3(0.62, 0.64, 0.66), q) * (1.0 - 0.25 * max(v2Lines(q.x / 0.5, 0.04), v2Lines(q.y / 0.5, 0.04)));
      if (v2Up.y < -0.5) c = vec3(0.04);
      if (v2Up.y > 0.6) { float r; vec2 b; c = v2Road(v2Up, r, b); }
      float lamp = v2Band(fract(v2Uv.x), 0.9, 0.96) * step(0.5, fract(v2Uv.y * 6.0));
      v2Glow += vec3(1.0, 0.8, 0.5) * lamp * ${theme.LAMP_GLOW.toFixed(2)};
      diffuseColor.rgb = mix(c, vec3(1.0, 0.85, 0.6), lamp);
    `,
  },
  /* boards of light in the tunnels */
  led: {
    settings: { roughness: 0.4 },
    surface: /* glsl */ `
      float u = v2Uv.x, y = 1.0 - fract(v2Uv.y);
      vec3 c = vec3(0.12);
      if (y < 0.24 && u < 0.98) c = v2Board(vec2(u, 1.0 - y / 0.24), 2.0);
      else if (y < 0.44 && u < 0.98) c = v2Board(vec2(u, 1.0 - (y - 0.24) / 0.2), 4.0);
      float dots = v2Lines(u * 120.0, 0.3) * v2Lines(y * 120.0, 0.3);
      diffuseColor.rgb = c * (0.6 + 0.4 * dots);
      v2Glow += c * 0.8;
    `,
  },
  /* road signs: the way on */
  works: {
    settings: { roughness: 0.5 },
    surface: /* glsl */ `
      diffuseColor.rgb = v2RoadSign();
    `,
  },
  /* the race's own boards */
  race: {
    settings: { roughness: 0.5 },
    surface: /* glsl */ `
      float u = v2Uv.x, y = 1.0 - fract(v2Uv.y);
      vec3 c;
      if (u < 0.5 && y < 0.11) c = v2Board(vec2(u / 0.5, 1.0 - y / 0.11), 0.0);
      else if (u < 0.5 && y < 0.21) c = v2Board(vec2(u / 0.5, 1.0 - (y - 0.11) / 0.1), 1.0);
      else if (u < 0.5 && y < 0.31) c = v2Board(vec2(u / 0.5, 1.0 - (y - 0.21) / 0.1), 2.0);
      else if (u > 0.5 && y > 0.28 && y < 0.48) c = v2Board(vec2((u - 0.5) / 0.5, 1.0 - (y - 0.28) / 0.2), 2.0);
      else c = mix(vec3(0.85, 0.85, 0.82), v2Accent, step(0.5, v2Hash(floor(vec2(u, y) * 5.0))));
      diffuseColor.rgb = c;
      v2Glow += c * ${theme.SIGN_GLOW.toFixed(2)};
    `,
  },
  /* by a circuit: tyres, red and white */
  trackside: {
    settings: { roughness: 0.6 },
    surface: /* glsl */ `
      vec2 at = vec2(v2Uv.x, fract(v2Uv.y));
      float k = v2Hash(floor(at * vec2(2.0, 6.0)) + 5.0);
      vec3 c = k < 0.4 ? mix(vec3(0.75, 0.05, 0.04), vec3(0.85), step(0.5, fract(at.x * 8.0))) : k < 0.7 ? vec3(0.03) : vec3(0.7, 0.7, 0.68);
      diffuseColor.rgb = v2Worn(c, v2Flat());
    `,
  },
  items: {
    settings: { roughness: 0.5, metalness: 0.4 },
    surface: /* glsl */ `
      vec2 at = vec2(v2Uv.x, fract(v2Uv.y));
      float k = v2Hash(floor(at * 4.0) + 2.0);
      vec3 c = k < 0.6 ? v2Steel : k < 0.8 ? vec3(0.8, 0.8, 0.78) : vec3(0.7, 0.05, 0.04);
      diffuseColor.rgb = v2Worn(c, v2Flat());
    `,
  },
  roundsign: {
    settings: { roughness: 0.45 },
    surface: /* glsl */ `
      float r = length(vec2(v2Uv.x, fract(v2Uv.y)) - 0.5);
      diffuseColor.rgb = r < 0.33 ? vec3(0.85) : r < 0.46 ? vec3(0.7, 0.03, 0.03) : vec3(0.6);
    `,
  },
  /* wire mesh fences */
  mesh: {
    settings: { roughness: 0.5, metalness: 0.7 },
    surface: /* glsl */ `
      vec2 at = v2Uv * 8.0;
      vec2 d = vec2(at.x + at.y, at.x - at.y);
      float wire = max(v2Lines(d.x, 0.06), v2Lines(d.y, 0.06));
      if (wire < 0.4) discard;
      diffuseColor.rgb = v2Steel;
    `,
  },
  boat: {
    settings: { roughness: 0.3 },
    surface: /* glsl */ `
      vec3 c = v2Up.y > 0.7 ? ${vec(theme.DECK)} * (0.8 + 0.4 * v2Lines(v2Flat().x / 0.12, 0.08)) : ${vec(theme.HULL)};
      diffuseColor.rgb = v2Worn(c, v2Flat());
    `,
  },
  yacht: {
    settings: { roughness: 0.25 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c = ${vec(theme.HULL)};
      /* a band of windows, and the waterline */
      float y = fract(v2Uv.y);
      c = mix(c, vec3(0.03, 0.05, 0.08), v2Band(y, 0.55, 0.62));
      c = mix(c, vec3(0.02, 0.06, 0.18), step(y, 0.12));
      if (v2Up.y > 0.7) c = ${vec(theme.DECK)} * (0.8 + 0.4 * v2Lines(q.x / 0.12, 0.08));
      diffuseColor.rgb = c;
    `,
  },
  deck: {
    settings: { roughness: 0.7 },
    cheap: true,
    surface: /* glsl */ `
      diffuseColor.rgb = ${vec(theme.DECK)} * (0.8 + 0.4 * v2Lines(v2Flat().x / 0.12, 0.08));
    `,
  },
  glass: {
    settings: { roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.35, depthWrite: false },
    surface: /* glsl */ `
      diffuseColor.rgb = vec3(0.05, 0.08, 0.1);
    `,
  },
  seabed: {
    settings: { roughness: 0.9 },
    cheap: true,
    surface: /* glsl */ `
      vec4 n = texture2D(v2Noise, v2World.xz / 30.0);
      diffuseColor.rgb = ${vec(theme.SEABED)} * (0.7 + n.g * 0.5);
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
      const signed = kind === 'works';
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
