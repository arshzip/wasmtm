/*
 * The track: the map's own shapes, vertex for vertex, so what is seen is what
 * is driven on. Each of the original's pictures has a look of its own here
 * (KINDS), drawn from the pieces' uvs where the original had something at a
 * place in its picture (lines, boards, arrows) and from where they stand
 * otherwise. The colours are in theme.ts.
 */
import * as THREE from 'three';
import { bladesGlsl } from '../../grass';
import { inTheLight, type StillShadow } from '../../light';
import { merge } from '../../pieces';
import { vec } from '../../place';
import type { Part } from '../../roles';
import { wordsPicture } from './signs';
import * as theme from './theme';
import { wallsGlsl } from './walls';

/* what each picture of the original is made of here; any other is 'concrete' */
const KINDS: Record<string, string> = {
  rallyroadmediumdiffuse2: 'road',
  rallyroadlowtomediumdiffuse: 'roadend',
  rallyroadmediumturbodiffuse: 'turbo',
  rallyroadmediumfreewheeling: 'free',
  dirtyroaddiffuse: 'dirt',
  grasshh1diff: 'grass',
  rallylakeborderdiff: 'grass',
  rallyrockygrass1: 'rocky',
  rallyfield: 'wheat',
  rallyfieldvegetation: 'wheat',
  rallyfieldrouleau: 'straw',
  rallyvegetation: 'tallgrass',
  rallycastle: 'castle',
  rallystonebridge: 'castle',
  rallycastlebridge: 'planks',
  rallycastleharrows: 'portcullis',
  rallyhouse: 'house',
  rallytunnelradiosity: 'tunnel',
  rallywindmilldiffuse: 'mill',
  rallywoodbridge: 'planks',
  rallywhitewood: 'whitewood',
  rallyflagdiffuse: 'banner',
  rallyroadsigns: 'signs',
  seaheightpc3: 'water',
  advertisement: 'screen',
};
export const kindOf = (role: string): string => KINDS[role] ?? 'castle';
/* drawn as trees of our own (foliage.ts) */
export const TREES = /^(rallytreebranchalpha|rallywarptrees|trunk)$/;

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
  const vec3 v2DirtA = ${vec(theme.DIRT[0])}, v2DirtB = ${vec(theme.DIRT[1])};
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
    /* moss in the joints and low down */
    c = mix(c, ${vec(theme.MOSS)}, smoothstep(0.55, 0.8, texture2D(v2Noise, q / 3.0).g + joint * 0.3) * 0.6);
    return v2Worn(c, q);
  }
  vec3 v2Dirt(vec2 xz, out vec2 bend) {
    vec4 n1 = texture2D(v2Noise, xz / 37.0), n2 = texture2D(v2Noise, xz / 5.0);
    vec4 s = texture2D(v2Stones, xz / 1.9);
    vec3 c = mix(v2DirtA, v2DirtB, n1.r * 0.6 + n2.g * 0.4) * (0.8 + s.b * 0.4);
    bend = (s.rg - 0.5) * 0.6;
    return c;
  }
  /* grass: dark, light, a little dry */
  vec3 v2Land(vec2 xz, float far, out vec2 bend) {
    vec4 n1 = texture2D(v2Noise, xz / 230.0);
    vec4 n2 = texture2D(v2Noise, xz / 41.0 + n1.rg * 0.2);
    vec4 n3 = texture2D(v2Noise, xz / 6.1);
    float fine = 1.0 - smoothstep(25.0, 130.0, far);
    vec3 c = mix(${vec(theme.LAND[0])}, ${vec(theme.LAND[1])}, smoothstep(0.35, 0.65, n1.r * 0.5 + n2.r * 0.5));
    c = mix(c, ${vec(theme.LAND[2])}, smoothstep(0.6, 0.8, n2.g * 0.6 + n1.b * 0.4) * 0.5);
    c *= 0.8 + n3.g * 0.35;
    vec4 s = texture2D(v2Stones, xz / 1.9);
    /* blades of grass (../../noise.ts: the picture's alpha) */
    c *= mix(1.0, 0.52 + s.a * 0.92, fine);
    bend = (s.rg - 0.5) * 0.08 * fine;
    return c;
  }
  ${bladesGlsl}
`;

type Look = { settings: THREE.MeshStandardMaterialParameters; surface: string; cheap?: boolean };

const LOOKS: Record<string, Look> = {
  /* asphalt, the road running along u: white lines at its sides */
  road: {
    settings: { roughness: 0.8 },
    cheap: !theme.WET,
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      float y = fract(v2Uv.y);
      c = mix(c, v2Line, (v2Band(y, 0.03, 0.06) + v2Band(y, 0.94, 0.97)) * (0.7 + 0.3 * texture2D(v2Noise, v2Uv * 9.0).g));
      diffuseColor.rgb = c; roughnessFactor = rough; v2Lean(normal, bend);
    `,
  },
  /* where the road turns to dirt */
  roadend: {
    settings: { roughness: 0.85 },
    surface: /* glsl */ `
      float rough; vec2 bend, b2;
      vec3 road = v2Road(v2Up, rough, bend);
      vec3 dirt = v2Dirt(v2World.xz, b2);
      float t = smoothstep(0.38, 0.5, v2Uv.x + (texture2D(v2Noise, v2World.xz / 3.0).g - 0.5) * 0.12);
      diffuseColor.rgb = mix(dirt, road, t);
    `,
  },
  turbo: {
    settings: { roughness: 0.75 },
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      vec2 at = vec2(fract(v2Uv.x * 2.0 - v2Clock * 0.5), fract(fract(v2Uv.y) * 4.0) - 0.5);
      float arrow = max(v2Band(abs(at.y), 0.0, 0.06) * step(0.15, at.x) * step(at.x, 0.7), v2Band(abs(at.y) + (at.x - 0.9) * 0.9, -0.1, 0.0) * step(0.62, at.x));
      c = mix(c, v2Line, arrow * 0.9);
      v2Glow += v2Accent * arrow * 0.3;
      diffuseColor.rgb = c; roughnessFactor = rough;
    `,
  },
  free: {
    settings: { roughness: 0.75 },
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      float s = step(0.5, fract((v2Uv.x * 3.0 + fract(v2Uv.y) * 1.5)));
      c = mix(c, mix(vec3(0.8, 0.78, 0.75), vec3(0.6, 0.05, 0.03), s), v2Band(v2Uv.x, 0.15, 0.85) * 0.9);
      diffuseColor.rgb = c; roughnessFactor = rough;
    `,
  },
  dirt: {
    settings: { roughness: 0.95 },
    surface: /* glsl */ `
      vec2 bend;
      vec3 c = v2Dirt(v2World.xz, bend);
      /* the ruts */
      float y = fract(v2Uv.y);
      c *= 1.0 - 0.18 * (v2Band(y, 0.25, 0.35) + v2Band(y, 0.65, 0.75));
      diffuseColor.rgb = c; v2Lean(normal, bend);
    `,
  },
  grass: {
    settings: { roughness: 0.95 },
    surface: /* glsl */ `
      vec2 bend;
      vec3 c = v2Land(v2World.xz, length(v2World - cameraPosition), bend);
      c = mix(c, v2Stone(v2Flat()) * 0.7, smoothstep(0.5, 0.25, v2Up.y) * 0.6);
      diffuseColor.rgb = c; v2Lean(normal, bend);
    `,
  },
  rocky: {
    settings: { roughness: 0.95 },
    surface: /* glsl */ `
      vec2 bend;
      vec3 c = v2Land(v2World.xz, length(v2World - cameraPosition), bend);
      float rock = smoothstep(0.5, 0.7, texture2D(v2Noise, v2World.xz / 9.0).r * 0.6 + texture2D(v2Stones, v2World.xz / 3.0).b * 0.4);
      diffuseColor.rgb = mix(c, v2Stone(v2Flat()) * 0.8, rock * 0.8); v2Lean(normal, bend);
    `,
  },
  wheat: {
    settings: { roughness: 0.9, alphaToCoverage: true },
    cheap: true,
    surface: /* glsl */ `
      vec2 q = v2World.xz;
      vec3 c = mix(${vec(theme.WHEAT[0])}, ${vec(theme.WHEAT[1])}, texture2D(v2Noise, q / 23.0).r * 0.6 + texture2D(v2Noise, q / 2.0).g * 0.4);
      if (abs(v2Up.y) < 0.4) {
        /* a field's upright cards: stalks and ears */
        float y = clamp(fract(v2Uv.y) / 0.26, 0.0, 1.0);
        float there = v2Blades(vec2(v2Uv.x * 40.0, y), 4.5);
        if (there < 0.05) discard;
        c *= 0.60 + 0.55 * y + 0.25 * step(0.62, y);
        diffuseColor = vec4(c, there);
        v2Sky *= 0.6 + 0.4 * y;
        normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        v2Glow += c * vec3(0.5, 0.4, 0.18) * pow(max(dot(normalize(v2World - cameraPosition), v2Sun), 0.0), 3.0) * v2Direct * y;
      } else {
        float rows = dot(q, vec2(0.6, 0.8)) / 0.7;
        float fine = 1.0 - smoothstep(0.3, 0.9, fwidth(rows));
        c *= 0.86 + 0.14 * sin(rows * 6.2832) * fine;
        /* the ears, seen from above */
        c *= 0.80 + 0.45 * texture2D(v2Stones, q / 1.7).b * fine + 0.2 * (1.0 - fine);
        diffuseColor.rgb = c;
      }
    `,
  },
  straw: {
    settings: { roughness: 0.9 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      float coil = 0.8 + 0.2 * sin(length(fract(vec2(v2Uv.x, fract(v2Uv.y))) - vec2(0.75, 0.5)) * 80.0);
      diffuseColor.rgb = ${vec(theme.WHEAT[1])} * coil * (0.8 + 0.3 * texture2D(v2Noise, q * 2.0).g);
    `,
  },
  /* long grass: blades from the bottom of its picture */
  /* cards a metre high, 38 m to a u, their picture's lowest quarter: blades */
  tallgrass: {
    settings: { roughness: 0.9, alphaToCoverage: true },
    cheap: true,
    surface: /* glsl */ `
      float y = clamp(fract(v2Uv.y) / 0.26, 0.0, 1.0);
      float there = v2Blades(vec2(v2Uv.x * 38.4, y), 7.0);
      if (there < 0.05) discard;
      vec3 c = mix(${vec(theme.LAND[0])}, ${vec(theme.LAND[2])}, y * 0.8 + 0.3 * texture2D(v2Noise, v2World.xz / 9.0).g);
      diffuseColor = vec4(c * (0.55 + 0.6 * y), there);
      /* lit as the field it is, from above, and by the sun through it */
      v2Sky *= 0.6 + 0.4 * y;
      normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
      v2Glow += c * vec3(0.9, 0.75, 0.3) * pow(max(dot(normalize(v2World - cameraPosition), v2Sun), 0.0), 3.0) * v2Direct * y;
    `,
  },
  castle: {
    settings: { roughness: 0.9 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c = v2Stone(q * 0.8);
      if (v2Up.y > 0.75) { vec2 b; c = mix(v2Land(v2World.xz, 50.0, b), c, 0.5); }
      diffuseColor.rgb = c;
    `,
  },
  planks: {
    settings: { roughness: 0.85 },
    cheap: true,
    surface: /* glsl */ `
      vec2 q = v2Flat();
      float plank = floor(q.x / 0.25);
      float grain = texture2D(v2Noise, vec2(q.x * 3.0, q.y / 4.0 + plank * 0.37)).g;
      vec3 c = mix(${vec(theme.WOOD[0])}, ${vec(theme.WOOD[1])}, grain * 0.7 + v2Hash(vec2(plank, 3.0)) * 0.3);
      diffuseColor.rgb = c * (1.0 - 0.6 * v2Lines(q.x / 0.25, 0.05));
    `,
  },
  whitewood: {
    settings: { roughness: 0.8 },
    cheap: true,
    surface: /* glsl */ `
      vec2 q = v2Flat();
      diffuseColor.rgb = mix(vec3(0.72, 0.72, 0.68), ${vec(theme.WOOD[0])}, smoothstep(0.6, 0.8, texture2D(v2Noise, q * vec2(0.5, 4.0)).g) * 0.6);
    `,
  },
  portcullis: {
    settings: { roughness: 0.5, metalness: 0.7 },
    surface: /* glsl */ `
      float bars = max(v2Lines(v2Uv.x * 6.0, 0.06), v2Lines(fract(v2Uv.y) * 5.0, 0.05));
      if (bars < 0.4) discard;
      diffuseColor.rgb = v2Steel * 0.6;
    `,
  },
  /* half-timbered houses: plaster between dark beams, slate roofs */
  house: {
    settings: { roughness: 0.85 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c;
      if (v2Up.y > 0.35) {
        c = v2Worn(${vec(theme.SLATE)}, q) * v2Tiles(q, vec2(0.34, 0.30));
      } else {
        vec2 w = q / vec2(2.4, 2.8);
        vec2 f = fract(w);
        float beam = max(v2Lines(w.x, 0.05), v2Lines(w.y, 0.06));
        float brace = v2Band(abs(f.x - f.y), 0.0, 0.05) * step(0.5, v2Hash(floor(w)));
        c = v2Worn(${vec(theme.PLASTER)}, q);
        /* the beams stand out of the plaster: a shadow under each, and their own grain */
        c *= 1.0 - 0.28 * smoothstep(0.86, 0.95, f.y);
        c = mix(c, ${vec(theme.TIMBER)} * (0.75 + 0.5 * texture2D(v2Noise, vec2(q.x * 2.0, q.y * 0.4)).g), max(beam, brace));
        float there = step(0.45, v2Hash(floor(w) + 4.0));
        V2Window o = v2Window(w, fwidth(w), vec2(2.4, 2.8), vec4(0.28, 0.32, 0.72, 0.76), vec2(2.0, 2.0), 0.18, v2Look(v2Ray, v2Up), 0.3, 0.35);
        c = mix(c, ${vec(theme.TIMBER)} * (0.6 + 0.8 * o.side), max(o.hole, v2Box(f, vec4(0.25, 0.28, 0.75, 0.79), fwidth(w))) * there);
        c = mix(c, vec3(0.012, 0.015, 0.02) + o.room * (1.0 - o.lit) * 0.4, o.glass * there);
        v2Glow += (vec3(1.0, 0.62, 0.28) * o.room * o.lit * 0.8 + v2InGlass(v2Ray, v2Up, o.id)) * o.glass * there;
        /* stone below */
        if (fract(q.y / 8.4) < 0.3 && v2World.y < 60.0) c = mix(c, v2Stone(q), 0.0);
      }
      diffuseColor.rgb = c;
    `,
  },
  tunnel: {
    settings: { roughness: 0.6 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c = v2Stone(q) * 0.7;
      if (v2Up.y > 0.6) { float r; vec2 b; c = v2Road(v2Up, r, b); }
      float lamp = v2Band(fract(v2Uv.x * 4.0), 0.45, 0.55) * v2Band(fract(v2Uv.y * 4.0), 0.45, 0.55) * step(v2Up.y, -0.3);
      v2Glow += vec3(1.0, 0.8, 0.55) * lamp * ${theme.LAMP_GLOW.toFixed(2)};
      diffuseColor.rgb = mix(c, vec3(1.0, 0.85, 0.6), lamp);
    `,
  },
  mill: {
    settings: { roughness: 0.85 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      float y = fract(v2Uv.y);
      vec3 wood = mix(${vec(theme.WOOD[0])}, ${vec(theme.WOOD[1])}, texture2D(v2Noise, q * vec2(0.3, 3.0)).g) * (1.0 - 0.5 * v2Lines(q.y / 0.3, 0.06));
      diffuseColor.rgb = (y > 0.25 && y < 0.6) ? v2Stone(q) : wood;
    `,
  },
  /* banners over the road: START, CHECKPOINT, FINISH from the top */
  banner: {
    settings: { roughness: 0.5 },
    surface: /* glsl */ `
      /* its picture is mirrored on the shapes */
      float u = 1.0 - v2Uv.x, y = 1.0 - fract(v2Uv.y);
      vec3 c = y < 0.33 ? v2Board(vec2(u, 1.0 - y / 0.33), 0.0) : y < 0.66 ? v2Board(vec2(u, 1.0 - (y - 0.33) / 0.33), 2.0) : v2Board(vec2(u, 1.0 - (y - 0.66) / 0.34), 1.0);
      diffuseColor.rgb = c;
      v2Glow += c * ${theme.SIGN_GLOW.toFixed(2)};
    `,
  },
  /* round road signs above, a wooden board below */
  signs: {
    settings: { roughness: 0.5 },
    surface: /* glsl */ `
      float u = v2Uv.x, y = 1.0 - fract(v2Uv.y);
      vec3 c;
      if (y < 0.6) {
        vec2 cell = floor(vec2(u * 8.0, y * 5.0));
        vec2 f = fract(vec2(u * 8.0, y * 5.0)) - 0.5;
        float r = length(f);
        vec3 face = cell.y < 2.0 ? (cell.x < 4.0 ? vec3(0.7, 0.03, 0.03) : vec3(0.9, 0.65, 0.03)) : vec3(0.05, 0.2, 0.65);
        c = r < 0.42 ? face : ${vec(theme.WOOD[0])};
        c = mix(c, vec3(0.9), v2Band(abs(f.y), 0.0, 0.06) * step(r, 0.3) * step(cell.y, 1.5) * step(cell.x, 3.5));
      } else {
        vec2 q = v2Flat();
        c = mix(${vec(theme.WOOD[0])}, ${vec(theme.WOOD[1])}, texture2D(v2Noise, q * vec2(0.3, 3.0)).g);
      }
      diffuseColor.rgb = c;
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

  constructor(parts: Part[], shadow: StillShadow, environment: THREE.Texture, pictures: { noise: THREE.Texture; asphalt: THREE.Texture; ripples: THREE.Texture }) {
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
      const material = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, envMap: look.cheap ? null : environment, ...look.settings }), shadow, kind, {
        cheap: look.cheap,
        uniforms,
        vertexHead: 'varying vec2 v2Uv;',
        vertex: 'v2Uv = uv;',
        head: HEAD,
        surface: look.surface,
      });
      const geometry = merge(list);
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
