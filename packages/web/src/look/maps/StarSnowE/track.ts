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
import { wordsPicture } from './signs';
import * as theme from './theme';

/* what each picture of the original is made of here; any other is 'concrete' */
const KINDS: Record<string, string> = {
  alpineasphaltdiffuse: 'road',
  alpineasphaltturbodiffuse: 'turbo',
  alpineasphaltfreewheeling: 'free',
  alpineroadwooddiffuse: 'woodroad',
  alpineroadwoodturbodiffuse: 'woodturbo',
  alpineroadwoodfreewheeling: 'woodfree',
  alpinegreatwallroad: 'paving',
  alpinegreatwallcastle: 'wall',
  alpineroadchaletdiffuse: 'temple',
  alpinetemplediffuse: 'temple',
  alpinelamp: 'lantern',
  alpinepylonswood: 'beams',
  alpinemetalgrid: 'grid',
  alpineraceflags: 'flags',
  alpineracesigns: 'boards',
  alpinesnow1: 'snow',
  alpinetoundra: 'tundra',
  alpineicediffuse: 'ice',
  alpinetunneldiffuse: 'rock',
  alpinetunnelradiosity: 'tunnel',
  seaheightpc3: 'water',
  advertisement: 'screen',
};
export const kindOf = (role: string): string => KINDS[role] ?? 'wall';
/* drawn as trees of our own (foliage.ts) */
export const TREES = /^(alpinehilltree|alpinetrees|alpinebark)$/;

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
  const vec3 v2RoadA = ${vec(theme.ROAD[0])}, v2RoadB = ${vec(theme.ROAD[1])}, v2Line = ${vec(theme.LINE)};
  const vec3 v2Concrete = ${vec(theme.CONCRETE)}, v2Steel = ${vec(theme.STEEL)}, v2Accent = ${vec(theme.ACCENT)};
  const vec3 v2SnowA = ${vec(theme.SNOW[0])}, v2SnowB = ${vec(theme.SNOW[1])};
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
  /* bricks in rows, by where they stand */
  vec3 v2Brick(vec2 q) {
    vec2 b = q / vec2(0.6, 0.25);
    b.x += 0.5 * mod(floor(b.y), 2.0);
    float k = v2Hash(floor(b));
    vec3 c = mix(${vec(theme.STONE[0])}, ${vec(theme.STONE[1])}, k * 0.6 + texture2D(v2Noise, q / 7.0).g * 0.4);
    vec2 f = abs(fract(b) - 0.5);
    float joint = max(1.0 - smoothstep(0.42, 0.47, 0.5 - f.x), 1.0 - smoothstep(0.38, 0.45, 0.5 - f.y));
    c *= 1.0 - 0.4 * joint * (1.0 - smoothstep(25.0, 80.0, length(v2World - cameraPosition)));
    return v2Worn(c, q);
  }
  vec3 v2Snow(vec2 xz, out vec2 bend) {
    vec4 n1 = texture2D(v2Noise, xz / 120.0), n2 = texture2D(v2Noise, xz / 13.0);
    vec4 s = texture2D(v2Stones, xz / 3.1);
    vec3 c = mix(v2SnowA, v2SnowB, smoothstep(0.3, 0.7, n1.r * 0.6 + n2.g * 0.4));
    bend = (s.rg - 0.5) * 0.25 + (n2.rg - 0.5) * 0.3;
    return c * (0.95 + s.b * 0.08);
  }
  /* snow lies on what faces up */
  vec3 v2Snowed(vec3 c, vec3 up, vec2 xz) {
    vec2 b;
    return mix(c, v2Snow(xz, b), smoothstep(0.6, 0.85, up.y + (texture2D(v2Noise, xz / 4.0).g - 0.5) * 0.3));
  }
  /* planks along u */
  vec3 v2Planks(vec2 uv, vec2 scale) {
    vec2 q = uv * scale;
    float plank = floor(q.y / 0.3);
    float grain = texture2D(v2Noise, vec2(q.x / 4.0 + plank * 0.37, q.y * 3.0)).g;
    vec3 c = mix(${vec(theme.WOOD[0])}, ${vec(theme.WOOD[1])}, grain * 0.6 + v2Hash(vec2(plank, 3.0)) * 0.4);
    return c * (1.0 - 0.5 * v2Lines(q.y / 0.3, 0.05));
  }
  /* snow along the road's sides (v near 0 and 1) */
  vec3 v2Banks(vec3 c) {
    float y = fract(v2Uv.y);
    float n = (texture2D(v2Noise, v2World.xz / 2.0).g - 0.5) * 0.03;
    vec2 b;
    return mix(c, v2Snow(v2World.xz, b), 1.0 - v2Bands(y + n, 0.06, 0.94, 0.01));
  }
`;

type Look = { settings: THREE.MeshStandardMaterialParameters; surface: string; cheap?: boolean };

const LOOKS: Record<string, Look> = {
  road: {
    settings: { roughness: 0.75 },
    cheap: !theme.WET,
    surface: /* glsl */ `
      float rough; vec2 bend;
      diffuseColor.rgb = v2Banks(v2Road(v2Up, rough, bend)); roughnessFactor = rough; v2Lean(normal, bend);
    `,
  },
  turbo: {
    settings: { roughness: 0.75 },
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      vec2 at = vec2(fract(v2Uv.x * 2.0 - v2Clock * 0.5), fract(fract(v2Uv.y) * 3.0) - 0.5);
      float arrow = max(v2Band(abs(at.y), 0.0, 0.06) * step(0.15, at.x) * step(at.x, 0.7), v2Band(abs(at.y) + (at.x - 0.9) * 0.9, -0.1, 0.0) * step(0.62, at.x));
      c = mix(c, v2Accent, arrow * 0.9);
      v2Glow += v2Accent * arrow * 0.4;
      diffuseColor.rgb = v2Banks(c); roughnessFactor = rough;
    `,
  },
  free: {
    settings: { roughness: 0.75 },
    surface: /* glsl */ `
      float rough; vec2 bend;
      vec3 c = v2Road(v2Up, rough, bend);
      float s = step(0.5, fract((v2Uv.x * 3.0 + fract(v2Uv.y) * 1.5)));
      c = mix(c, mix(vec3(0.8, 0.78, 0.75), vec3(0.6, 0.05, 0.03), s), v2Band(fract(v2Uv.y), 0.08, 0.92) * 0.9);
      diffuseColor.rgb = v2Banks(c); roughnessFactor = rough;
    `,
  },
  woodroad: {
    settings: { roughness: 0.8 },
    surface: /* glsl */ `
      diffuseColor.rgb = v2Banks(v2Planks(v2Uv, vec2(32.3, 37.5)));
    `,
  },
  woodturbo: {
    settings: { roughness: 0.8 },
    surface: /* glsl */ `
      vec3 c = v2Planks(v2Uv, vec2(10.7, 42.7));
      vec2 at = vec2(fract(v2Uv.x * 2.0 - v2Clock * 0.5), fract(fract(v2Uv.y) * 3.0) - 0.5);
      float arrow = max(v2Band(abs(at.y), 0.0, 0.06) * step(0.15, at.x) * step(at.x, 0.7), v2Band(abs(at.y) + (at.x - 0.9) * 0.9, -0.1, 0.0) * step(0.62, at.x));
      c = mix(c, v2Accent, arrow * 0.9);
      v2Glow += v2Accent * arrow * 0.4;
      diffuseColor.rgb = v2Banks(c);
    `,
  },
  woodfree: {
    settings: { roughness: 0.8 },
    surface: /* glsl */ `
      vec3 c = v2Planks(v2Uv, vec2(10.7, 42.7));
      float s = step(0.5, fract((v2Uv.x * 3.0 + fract(v2Uv.y) * 1.5)));
      c = mix(c, mix(vec3(0.8, 0.78, 0.75), vec3(0.6, 0.05, 0.03), s), v2Band(fract(v2Uv.y), 0.08, 0.92) * 0.9);
      diffuseColor.rgb = v2Banks(c);
    `,
  },
  /* the great wall's paving */
  paving: {
    settings: { roughness: 0.85 },
    surface: /* glsl */ `
      vec3 c = v2Brick(v2Flat() * 1.6);
      float u = v2Uv.x + (texture2D(v2Noise, v2World.xz / 2.0).g - 0.5) * 0.03;
      vec2 b;
      c = mix(c, v2Snow(v2World.xz, b), 1.0 - v2Bands(u, 0.06, 0.94, 0.01));
      diffuseColor.rgb = c;
    `,
  },
  wall: {
    settings: { roughness: 0.85 },
    surface: /* glsl */ `
      diffuseColor.rgb = v2Snowed(v2Brick(v2Flat()), v2Up, v2World.xz);
    `,
  },
  /* temples and their houses: lacquered pillars, white walls, dark roofs with snow */
  temple: {
    settings: { roughness: 0.7 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c;
      if (v2Up.y > 0.3) {
        c = ${vec(theme.ROOF)} * (0.75 + 0.25 * sin(q.x / 0.3 * 6.2832));
        c = v2Snowed(c, v2Up + vec3(0.0, 0.25, 0.0), v2World.xz);
      } else {
        vec2 w = q / vec2(3.0, 3.6);
        vec2 f = fract(w);
        float pillar = v2Band(f.x, 0.0, 0.1);
        float lattice = v2Band(f.x, 0.25, 0.75) * v2Band(f.y, 0.3, 0.8) * max(v2Lines(q.x / 0.25, 0.1), v2Lines(q.y / 0.25, 0.1));
        float pane = v2Band(f.x, 0.25, 0.75) * v2Band(f.y, 0.3, 0.8);
        c = v2Worn(${vec(theme.PLASTER)}, q);
        c = mix(c, vec3(0.08, 0.05, 0.03), pane);
        c = mix(c, ${vec(theme.LACQUER)}, max(pillar, lattice));
        c = mix(c, ${vec(theme.LACQUER)} * 0.6, v2Band(f.y, 0.9, 1.0));
        v2Glow += vec3(1.0, 0.7, 0.35) * pane * (1.0 - lattice) * 0.0;
      }
      diffuseColor.rgb = c;
    `,
  },
  lantern: {
    settings: { roughness: 0.4 },
    surface: /* glsl */ `
      vec3 c = ${vec(theme.LACQUER)} * 1.2;
      diffuseColor.rgb = c;
      v2Glow += vec3(1.0, 0.45, 0.15) * ${theme.LAMP_GLOW.toFixed(2)} * 0.35 * (0.8 + 0.2 * sin(v2Clock * 3.0 + v2World.x));
    `,
  },
  beams: {
    settings: { roughness: 0.8 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c = mix(${vec(theme.WOOD[0])}, ${vec(theme.WOOD[1])}, texture2D(v2Noise, q * vec2(0.2, 2.0)).g);
      diffuseColor.rgb = v2Snowed(c, v2Up, v2World.xz);
    `,
  },
  grid: {
    settings: { roughness: 0.5, metalness: 0.7 },
    surface: /* glsl */ `
      vec2 at = v2Uv * 24.0;
      float w = max(fwidth(at.x), fwidth(at.y));
      vec2 f = abs(fract(at) - 0.5);
      float bar = max(1.0 - smoothstep(0.42 - w, 0.42 + w, 0.5 - f.x), 1.0 - smoothstep(0.42 - w, 0.42 + w, 0.5 - f.y));
      bar = mix(bar, 0.5, smoothstep(0.4, 1.0, w));
      if (bar < 0.3) discard;
      diffuseColor.rgb = v2Steel;
    `,
  },
  /* cloth banners on poles */
  flags: {
    settings: { roughness: 0.8 },
    surface: /* glsl */ `
      float u = v2Uv.x, y = 1.0 - fract(v2Uv.y);
      float k = floor(u * 5.0);
      vec3 cloth = mod(k, 2.0) < 0.5 ? ${vec(theme.LACQUER)} : vec3(0.85, 0.82, 0.74);
      cloth = mix(cloth, vec3(0.85, 0.65, 0.15), v2Band(fract(u * 5.0), 0.04, 0.1) + v2Band(fract(u * 5.0), 0.9, 0.96));
      diffuseColor.rgb = cloth * (0.85 + 0.15 * sin(y * 30.0 + v2Clock * 2.0));
    `,
  },
  /* wooden boards: CHECKPOINT, START, FINISH from the top */
  boards: {
    settings: { roughness: 0.6 },
    surface: /* glsl */ `
      float u = v2Uv.x, y = 1.0 - fract(v2Uv.y);
      vec3 c = y < 0.32 ? v2Board(vec2(u, 1.0 - y / 0.32), 2.0) : y < 0.6 ? v2Board(vec2(u, 1.0 - (y - 0.32) / 0.28), 0.0) : v2Board(vec2(u, 1.0 - (y - 0.6) / 0.32), 1.0);
      diffuseColor.rgb = c;
      v2Glow += c * ${theme.SIGN_GLOW.toFixed(2)};
    `,
  },
  snow: {
    settings: { roughness: 0.7 },
    surface: /* glsl */ `
      vec2 bend;
      vec3 c = v2Snow(v2World.xz, bend);
      c = mix(c, v2Brick(v2Flat()) * 0.6, smoothstep(0.45, 0.2, v2Up.y) * 0.5);
      diffuseColor.rgb = c; v2Lean(normal, bend);
    `,
  },
  tundra: {
    settings: { roughness: 0.85 },
    surface: /* glsl */ `
      vec2 bend;
      vec3 c = v2Snow(v2World.xz, bend);
      float bare = smoothstep(0.5, 0.72, texture2D(v2Noise, v2World.xz / 6.0).r * 0.6 + texture2D(v2Stones, v2World.xz / 2.0).b * 0.4);
      c = mix(c, mix(${vec(theme.EARTH[0])}, ${vec(theme.EARTH[1])}, texture2D(v2Noise, v2World.xz).g), bare * 0.75);
      diffuseColor.rgb = c; v2Lean(normal, bend);
    `,
  },
  ice: {
    settings: { roughness: 0.15, metalness: 0.0 },
    surface: /* glsl */ `
      vec4 n = texture2D(v2Noise, v2World.xz / 9.0);
      diffuseColor.rgb = ${vec(theme.ICE)} * (0.85 + n.g * 0.3);
      roughnessFactor = 0.1 + n.r * 0.2;
    `,
  },
  rock: {
    settings: { roughness: 0.9 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec4 s = texture2D(v2Stones, q / 2.5);
      vec3 c = mix(vec3(0.16, 0.16, 0.17), vec3(0.3, 0.29, 0.28), texture2D(v2Noise, q / 9.0).r) * (0.8 + s.b * 0.4);
      diffuseColor.rgb = v2Snowed(c, v2Up, v2World.xz);
    `,
  },
  tunnel: {
    settings: { roughness: 0.7 },
    surface: /* glsl */ `
      vec2 q = v2Flat();
      vec3 c = v2Brick(q) * 0.6;
      if (v2Up.y > 0.6) { float r; vec2 b; c = v2Road(v2Up, r, b); }
      float lamp = v2Band(fract(v2Uv.x * 4.0), 0.45, 0.55) * v2Band(fract(v2Uv.y * 4.0), 0.4, 0.6) * step(v2Up.y, -0.3);
      v2Glow += vec3(1.0, 0.6, 0.3) * lamp * ${theme.LAMP_GLOW.toFixed(2)};
      diffuseColor.rgb = mix(c, vec3(1.0, 0.7, 0.4), lamp);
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
