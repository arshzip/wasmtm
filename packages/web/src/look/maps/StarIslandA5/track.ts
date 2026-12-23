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
import { wallsGlsl, wholes } from './walls';

/* what each picture of the original is made of here; any other is 'concrete' */
const KINDS: Record<string, string> = {
  islandhighwaydiffuse: 'highway',
  islandcroisette: 'highway',
  islandhighwayturbo: 'turbo',
  islandhighwayturbo2: 'turbo',
  islandhighwaytunnel: 'tunnel',
  islandroadmarks: 'marks',
  islandtarmac: 'tarmac',
  islandtarmacgrass1: 'grass',
  islandgrass1diffuse: 'grass',
  islandwarpgrass1: 'grass',
  islandbeach: 'beach',
  islanddecorcliff: 'cliff',
  islandundersea1: 'seabed',
  islandplateform: 'plate',
  islandplateformfloor: 'plate',
  islandplateformspecial: 'plate',
  islandmetal: 'plate',
  islandplateformturbo: 'plateturbo',
  islandplateformturbo2: 'plateturbo',
  islandplateformalpha: 'truss',
  islandspacealpha: 'truss',
  islandspace: 'facade',
  islandspacelaunch: 'facade',
  islandbuilding: 'facade',
  islandclub: 'facade',
  islandclubskin: 'facade',
  islandfloor: 'facade',
  islandconcrete: 'facade',
  islandplaneskin: 'plane',
  islandplanedetail: 'plane',
  islandboats: 'boat',
  islandcrashbarrier: 'barrier',
  islanditemsalpha: 'items',
  islandroadsigns: 'signs',
  islandroadsigns2: 'signs',
  islandtrafficlight: 'lights',
  islandsigns: 'screen',
  advertisement: 'screen',
  seaheightpc3: 'water',
};
const ARROW = /^(left|right|up|down|rightleft)(red|green|yellow|blue)$/;
export const kindOf = (role: string): string => KINDS[role] ?? (ARROW.test(role) ? role : 'facade');
/* drawn as trees of our own (foliage.ts) */
export const TREES = /^island(trees|vegetation|decorplantes|warpalpha)$/;

const HEAD = /* glsl */ `
  uniform sampler2D v2Noise, v2Stones, v2Ripples, v2Words;
  uniform float v2Clock;
  varying vec2 v2Uv;
  varying float v2Whole;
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
  const vec3 v2Concrete = ${vec(theme.CONCRETE)}, v2Steel = ${vec(theme.STEEL)}, v2Accent = ${vec(theme.ACCENT)}, v2Plate = ${vec(theme.PLATE)}, v2Yellow = ${vec(theme.YELLOW)};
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
  vec3 v2Land(vec2 xz, float far, out vec2 bend) {
    vec4 n1 = texture2D(v2Noise, xz / 230.0);
    vec4 n2 = texture2D(v2Noise, xz / 41.0 + n1.rg * 0.2);
    vec4 n3 = texture2D(v2Noise, xz / 6.1);
    float fine = 1.0 - smoothstep(25.0, 130.0, far);
    vec3 c = mix(${vec(theme.LAND[0])}, ${vec(theme.LAND[1])}, smoothstep(0.35, 0.65, n1.r * 0.5 + n2.r * 0.5));
    c = mix(c, ${vec(theme.LAND[2])}, smoothstep(0.62, 0.8, n2.g * 0.6 + n1.b * 0.4) * 0.5);
    c *= 0.8 + n3.g * 0.35;
    vec4 s = texture2D(v2Stones, xz / 1.9);
    /* blades of grass (../../noise.ts: the picture's alpha) */
    c *= mix(1.0, 0.52 + s.a * 0.92, fine);
    bend = (s.rg - 0.5) * 0.08 * fine;
    return c;
  }
  vec3 v2Cliff(vec2 q) {
    vec4 s = texture2D(v2Stones, q / 3.0);
    vec3 c = mix(${vec(theme.CLIFF[0])}, ${vec(theme.CLIFF[1])}, texture2D(v2Noise, q / vec2(6.0, 30.0)).r * 0.7 + s.b * 0.3);
    return c * (0.85 + texture2D(v2Noise, q / 1.3).g * 0.3);
  }
  /* buildings (../../buildings.ts), by where they stand; their tops plain */
  vec3 v2Facade(vec2 q, vec3 up, float k, out vec3 lit) {
    lit = vec3(0.0);
    if (abs(up.y) > 0.6) return v2Worn(${vec(theme.WALLS[1])}, q) * (1.0 - 0.2 * max(v2Lines(q.x / 4.0, 0.01), v2Lines(q.y / 4.0, 0.01)));
    vec3 wall = k < 0.33 ? ${vec(theme.WALLS[0])} : k < 0.66 ? ${vec(theme.WALLS[1])} : ${vec(theme.WALLS[2])};
    return v2Building(v2World, up, normalize(v2World - cameraPosition), fract(k * 6.0), v2Worn(wall, q) * v2Built(k), ${vec(theme.FRAME)}, ${vec(theme.GLASS)}, 0.22, ${theme.WINDOW_GLOW.toFixed(2)}, lit);
  }
  vec3 v2Deck(vec2 q) {
    vec3 c = v2Worn(v2Plate, q);
    c *= 1.0 - 0.3 * max(v2Lines(q.x / 2.0, 0.02), v2Lines(q.y / 2.0, 0.02));
    c *= 0.95 + 0.1 * v2Lines(q.x / 0.25 + q.y / 0.25, 0.2);
    return c;
  }
  /* an arrow on a coloured square, pointing along at (x right, y up) */
  vec3 v2Arrow(vec2 at, vec2 to, vec3 ground, vec3 ink) {
    vec2 p = at - 0.5;
    vec2 a = vec2(dot(p, to), dot(p, vec2(-to.y, to.x)));
    float shaft = v2Band(a.x, -0.3, 0.05) * v2Band(abs(a.y), 0.0, 0.1);
    float head = step(0.05, a.x + 0.25) * v2Band(abs(a.y) + a.x, -1.0, 0.27) * step(a.x, 0.3) * step(-0.05, a.x);
    float border = 1.0 - v2Band(max(abs(p.x), abs(p.y)), 0.0, 0.46);
    return mix(mix(ground, ink, max(shaft, head)), vec3(0.85), border);
  }
  ${pushGlsl}
`;

type Look = { settings: THREE.MeshStandardMaterialParameters; surface: string; cheap?: boolean };

const LOOKS: Record<string, Look> = {
  /* highways: the road at the top of the picture, the rest by where it faces */
  highway: {
    settings: { roughness: 0.8 },
    cheap: !theme.WET,
    surface: /* glsl */ `
      float rough; vec2 bend;
      float y = 1.0 - fract(v2Uv.y);
      vec3 c;
      if (y < 0.27 && v2Up.y > 0.5) {
        c = v2Road(v2Up, rough, bend);
        float worn = 0.7 + 0.3 * texture2D(v2Noise, v2Uv * 9.0).g;
        c = mix(c, v2Line, (v2Band(y, 0.015, 0.025) + v2Band(y, 0.245, 0.255)) * worn);
        c = mix(c, v2Line, v2Band(abs(y - 0.135), 0.0, 0.005) * step(0.5, fract(v2Uv.x * 4.0)) * worn);
      } else if (v2Up.y > 0.6) {
        c = v2Land(v2World.xz, length(v2World - cameraPosition), bend); rough = 0.95;
      } else {
        c = v2Worn(v2Concrete, v2Flat()); rough = 0.85; bend = vec2(0.0);
      }
      diffuseColor.rgb = c; roughnessFactor = rough; v2Lean(normal, bend);
    `,
  },
  turbo: {
    settings: { roughness: 0.7 },
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      float s = v2Push(v2Uv.y, v2Uv.x);
      c = mix(c, v2Accent, s * 0.9);
      v2Glow += v2Accent * s * 0.4;
      diffuseColor.rgb = c; roughnessFactor = rough;
    `,
  },
  tunnel: {
    settings: { roughness: 0.5 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c = v2Worn(v2Concrete, q) * 0.7;
      if (v2Up.y < -0.5) c = vec3(0.03);
      if (v2Up.y > 0.6) { float r; vec2 b; c = v2Road(v2Up, r, b); }
      float lamp = v2Band(fract(v2Uv.y), 0.82, 0.9) * step(0.5, fract(v2Uv.x * 8.0)) * step(v2Up.y, 0.5);
      v2Glow += vec3(1.0, 0.82, 0.55) * lamp * ${theme.LAMP_GLOW.toFixed(2)};
      diffuseColor.rgb = mix(c, vec3(1.0, 0.88, 0.65), lamp);
    `,
  },
  /* the start's, the checkpoints' and the finish's paving: chequers at the sides */
  marks: {
    settings: { roughness: 0.8 },
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      float u = v2Uv.x, y = 1.0 - fract(v2Uv.y);
      float check = mod(floor(u * 24.0) + floor(y * 24.0), 2.0);
      float edge = step(u, 0.12) + step(0.88, u) + step(y, 0.08);
      c = mix(c, mix(vec3(0.02), v2Line, check), min(edge, 1.0) * 0.9);
      c = mix(c, v2Yellow, v2Band(abs(u - 0.5), 0.0, 0.006) * (1.0 - min(edge, 1.0)));
      diffuseColor.rgb = c; roughnessFactor = rough;
    `,
  },
  /* the airfield's concrete, in slabs */
  tarmac: {
    settings: { roughness: 0.85 },
    surface: /* glsl */ `
      vec2 q = v2World.xz;
      vec3 c = v2Worn(v2Concrete * 0.9, q);
      c *= 1.0 - 0.25 * max(v2Lines(q.x / 8.0, 0.006), v2Lines(q.y / 8.0, 0.006));
      if (v2Up.y < 0.6) c = v2Worn(v2Concrete, v2Flat());
      diffuseColor.rgb = c;
    `,
  },
  grass: {
    settings: { roughness: 0.95 },
    surface: /* glsl */ `
      vec2 bend;
      vec3 c = v2Land(v2World.xz, length(v2World - cameraPosition), bend);
      c = mix(c, v2Cliff(v2Flat()), smoothstep(0.55, 0.3, v2Up.y) * 0.8);
      diffuseColor.rgb = c; v2Lean(normal, bend);
    `,
  },
  beach: {
    settings: { roughness: 0.9 },
    surface: /* glsl */ `
      vec2 q = v2World.xz;
      vec4 s = texture2D(v2Stones, q / 2.0);
      vec3 c = mix(${vec(theme.BEACH[0])}, ${vec(theme.BEACH[1])}, texture2D(v2Noise, q / 30.0).r * 0.6 + s.b * 0.4);
      /* wet near the sea */
      c *= mix(0.62, 1.0, smoothstep(0.6, 3.0, v2World.y - 0.0 + texture2D(v2Noise, q / 7.0).g));
      diffuseColor.rgb = c; v2Lean(normal, (s.rg - 0.5) * 0.3);
    `,
  },
  cliff: {
    settings: { roughness: 0.9 },
    surface: /* glsl */ `
      vec2 bend;
      vec3 c = v2Cliff(v2Flat());
      c = mix(c, v2Land(v2World.xz, length(v2World - cameraPosition), bend), smoothstep(0.6, 0.85, v2Up.y));
      diffuseColor.rgb = c;
    `,
  },
  plate: {
    settings: { roughness: 0.5, metalness: 0.4 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      diffuseColor.rgb = v2Deck(q);
    `,
  },
  plateturbo: {
    settings: { roughness: 0.5, metalness: 0.4 },
    surface: /* glsl */ `
      vec3 c = v2Deck(v2Flat());
      float s = v2Push(v2Uv.y, v2Uv.x);
      c = mix(c, v2Accent, s * 0.9);
      v2Glow += v2Accent * s * 0.4;
      diffuseColor.rgb = c;
    `,
  },
  /* open steel work: a frame with crosses */
  truss: {
    settings: { roughness: 0.55, metalness: 0.4 },
    surface: /* glsl */ `
      vec2 at = vec2(v2Uv.x, fract(v2Uv.y)) * vec2(4.0, 4.0);
      vec2 f = fract(at);
      float w = max(fwidth(at.x), fwidth(at.y)) * 1.5 + 0.04;
      float frame = max(step(f.x, w) + step(1.0 - w, f.x), step(f.y, w) + step(1.0 - w, f.y));
      float cross2 = step(abs(f.x - f.y), w) + step(abs(f.x + f.y - 1.0), w);
      if (max(frame, cross2) < 0.5) discard;
      diffuseColor.rgb = v2Worn(${vec(theme.TRUSS)}, v2Flat());
    `,
  },
  facade: {
    settings: { roughness: 0.6 },
    surface: /* glsl */ `
      diffuseColor.rgb = v2Facade(v2Flat(), v2Up, v2Whole, v2Lit);
    `,
  },
  plane: {
    settings: { roughness: 0.3, metalness: 0.3 },
    surface: /* glsl */ `
      vec3 c = ${vec(theme.HULL)};
      float y = fract(v2Uv.y);
      c = mix(c, ${vec(theme.FRAME)}, v2Band(y, 0.45, 0.52));
      diffuseColor.rgb = c;
    `,
  },
  boat: {
    settings: { roughness: 0.3 },
    surface: /* glsl */ `
      diffuseColor.rgb = v2Up.y > 0.7 ? vec3(0.4, 0.26, 0.14) : ${vec(theme.HULL)};
    `,
  },
  /* barriers: rails above, red and white, then yellow and black */
  barrier: {
    settings: { roughness: 0.45, metalness: 0.3 },
    surface: /* glsl */ `
      float y = 1.0 - fract(v2Uv.y);
      float s = step(0.5, fract(v2Uv.x * 4.0 + y * 2.0));
      vec3 c = y < 0.5 ? v2Steel * (0.8 + 0.3 * sin(y * 40.0)) : y < 0.75 ? mix(vec3(0.85), vec3(0.75, 0.05, 0.04), s) : mix(v2Yellow, vec3(0.02), s);
      diffuseColor.rgb = c;
    `,
  },
  items: {
    settings: { roughness: 0.5, metalness: 0.5 },
    surface: /* glsl */ `
      diffuseColor.rgb = v2Worn(v2Steel, v2Flat());
    `,
  },
  /* signs: coloured panels, and the race's words in the lower rows */
  signs: {
    settings: { roughness: 0.5 },
    surface: /* glsl */ `
      float u = v2Uv.x, y = 1.0 - fract(v2Uv.y);
      vec3 c;
      /* three boards across each row */
      float x = fract(u * 3.0);
      if (y > 0.67 && y < 0.78) c = v2Board(vec2(x, 1.0 - (y - 0.67) / 0.11), 1.0);
      else if (y > 0.78 && y < 0.89) c = v2Board(vec2(x, 1.0 - (y - 0.78) / 0.11), 2.0);
      else if (y > 0.89) c = v2Board(vec2(x, 1.0 - (y - 0.89) / 0.11), 0.0);
      else c = v2RoadSign();
      diffuseColor.rgb = c;
      v2Glow += c * ${theme.SIGN_GLOW.toFixed(2)};
    `,
  },
  lights: {
    settings: { roughness: 0.4 },
    surface: /* glsl */ `
      vec2 at = vec2(v2Uv.x, fract(v2Uv.y)) * 3.0;
      float row = floor(at.y);
      float on = 1.0 - smoothstep(0.3, 0.36, length(fract(at) - 0.5));
      vec3 lamp = row < 0.5 ? vec3(0.1, 0.9, 0.4) : row < 1.5 ? vec3(1.0, 0.7, 0.05) : vec3(1.0, 0.08, 0.04);
      diffuseColor.rgb = mix(vec3(0.03), lamp * 0.35, on);
      v2Glow += lamp * on * ${theme.LAMP_GLOW.toFixed(2)};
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

/* the arrow signs: their colour and way are in their name */
function lookOf(kind: string): Look {
  const arrow = /^(left|right|up|down|rightleft)(red|green|yellow|blue)$/.exec(kind);
  if (!arrow) return LOOKS[kind];
  const to = { left: 'vec2(-1.0, 0.0)', right: 'vec2(1.0, 0.0)', up: 'vec2(0.0, 1.0)', down: 'vec2(0.0, -1.0)', rightleft: 'vec2(-1.0, 0.0)' }[arrow[1]]!;
  const ground = { red: 'vec3(0.62, 0.03, 0.03)', green: 'vec3(0.03, 0.35, 0.1)', yellow: 'vec3(0.95, 0.68, 0.03)', blue: 'vec3(0.03, 0.15, 0.6)' }[arrow[2]]!;
  const ink = arrow[2] === 'yellow' ? 'vec3(0.02)' : 'vec3(0.9)';
  return {
    settings: { roughness: 0.4 },
    surface: `
      vec3 c = v2Arrow(vec2(v2Uv.x, fract(v2Uv.y)), ${to}, ${ground}, ${ink});
      diffuseColor.rgb = c;
      v2Glow += c * ${theme.SIGN_GLOW.toFixed(2)};
    `,
  };
}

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
      const look = lookOf(kind);
      const signed = kind === 'signs';
      const material = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, envMap: look.cheap ? null : environment, ...look.settings }), shadow, kind, {
        cheap: look.cheap,
        uniforms,
        /* whole: which building a wall is of */
        vertexHead: `attribute float whole;\nvarying float v2Whole;\nvarying vec2 v2Uv;\n${signed ? roadSigns.vertexHead : ''}`,
        vertex: `v2Uv = uv; v2Whole = whole;\n${signed ? roadSigns.vertex : ''}`,
        head: signed ? HEAD + roadSigns.head : HEAD,
        /* v2Lit: light of windows from the facades */
        surface: `vec3 v2Lit = vec3(0.0);\n${look.surface}\nv2Glow += v2Lit;`,
      });
      const geometry = kind === 'facade' ? wholes(merge(list)) : merge(list);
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
