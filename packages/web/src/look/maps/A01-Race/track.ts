/*
 * The track itself. Its shape is the map's own, vertex for vertex, so what is
 * seen is what is driven on; everything it is made of is new: asphalt with
 * painted lines and rubber, kerbs, glass walls with running lights, white
 * steel.
 */
import * as THREE from 'three';
import { roadMap, type RoadMap } from '../../ground-map';
import { inTheLight, type StillShadow } from '../../light';
import type { Line } from '../../line';
import { merge, signPicture } from '../../pieces';
import { paintedLines } from '../../road-paint';
import type { Part, Role } from '../../roles';
import { road as layout } from './layout';

/* how hard the road turns in the next stretch, 0 to 1, for each point of the line */
function turnings(line: Line): (along: number) => number {
  const out = new Float32Array(line.count);
  const heading = (i: number) => {
    const a = Math.max(0, i - 1);
    const b = Math.min(line.count - 1, i + 1);
    return Math.atan2(line.z[b] - line.z[a], line.x[b] - line.x[a]);
  };
  for (let i = 0; i < line.count; i++) {
    let most = 0;
    for (let k = 0; k < 8; k++) {
      const a = Math.min(line.count - 1, i + k);
      const b = Math.min(line.count - 1, i + k + 4);
      let turn = Math.abs(heading(b) - heading(a));
      if (turn > Math.PI) turn = Math.PI * 2 - turn;
      most = Math.max(most, turn);
    }
    out[i] = THREE.MathUtils.smoothstep(most, 0.12, 0.34);
  }
  return (along) => out[Math.min(line.count - 1, Math.round((along / line.length) * (line.count - 1)))];
}

const lightsGlsl = /* glsl */ `
  const vec3 v2Cool = vec3(0.10, 0.72, 0.95);
  const vec3 v2Warm = vec3(1.9, 0.30, 0.06);
`;

export interface TrackPictures {
  noise: THREE.Texture;
  asphalt: THREE.Texture;
}

export class Track {
  readonly group = new THREE.Group();
  readonly road: RoadMap;
  readonly clock = { value: 0 };
  private readonly made: { dispose(): void }[] = [];

  constructor(parts: Part[], shadow: StillShadow, environment: THREE.Texture, pictures: TrackPictures, exact: boolean) {
    const { place } = shadow;
    const line = place.line!;
    const turningAt = turnings(line);
    const groups = new Map<Role, Part[]>();
    for (const part of parts) {
      const { role } = part;
      const list = groups.get(role) ?? [];
      list.push(part);
      groups.set(role, list);
    }
    const take = (role: Role) => groups.get(role) ?? [];

    const road = merge(take('road'));
    this.road = roadMap(road.getAttribute('position').array as Float32Array, exact, place);
    const maps = {
      v2Edge: { value: this.road.edge },
      v2Way: { value: this.road.way },
      v2Noise: { value: pictures.noise },
      v2Stones: { value: pictures.asphalt },
      v2Clock: this.clock,
    };
    this.made.push(this.road);
    const mapsHead = /* glsl */ `
      uniform sampler2D v2Edge, v2Way, v2Noise, v2Stones;
      uniform float v2Clock;
      vec2 v2Place(vec2 xz) { return (xz - ${place.area!.from.toFixed(1)}) / ${place.area!.size.toFixed(1)}; }
      ${lightsGlsl}
      float v2Bands(float x, float from, float to, float w) { w = w * 0.75 + 1e-4; return smoothstep(from - w, from + w, x) * (1.0 - smoothstep(to - w, to + w, x)); }
      float v2Band(float x, float from, float to) { float w = fwidth(x) * 0.75 + 1e-4; return smoothstep(from - w, from + w, x) * (1.0 - smoothstep(to - w, to + w, x)); }
    `;
    const standard = (settings: THREE.MeshPhysicalMaterialParameters, physical = false) => {
      const common = { side: THREE.DoubleSide, envMap: environment, envMapIntensity: 1, ...settings };
      return physical ? new THREE.MeshPhysicalMaterial(common) : new THREE.MeshStandardMaterial(common);
    };
    const add = (role: string, geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `v2-${role}`;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      /* the girders end level with the road, and would glint through it */
      if (role === 'hull') mesh.position.y = -0.2;
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.made.push(geometry, material);
    };

    add(
      'road',
      road,
      inTheLight(standard({ color: 0xffffff, roughness: 1 }), shadow, 'road', {
        uniforms: maps,
        head: mapsHead,
        surface: /* glsl */ `
          vec2 xz = v2World.xz;
          float edge = texture2D(v2Edge, v2Place(xz)).r;
          vec4 way = texture2D(v2Way, v2Place(xz));
          vec4 broad = texture2D(v2Noise, xz / 61.0);
          vec4 near = texture2D(v2Noise, xz / 9.7 + broad.rg * 0.1);
          vec4 stones = texture2D(v2Stones, xz / 1.9);
          vec4 stones2 = texture2D(v2Stones, xz.yx / 2.7 + 0.37);
          float far = length(v2World - cameraPosition);
          float detail = 1.0 - smoothstep(12.0, 70.0, far);
          /* the stones and the binder between them */
          float stone = mix(0.5, stones.b * 0.6 + stones2.b * 0.4, detail);
          vec3 c = mix(vec3(0.028, 0.029, 0.033), vec3(0.083, 0.080, 0.080), stone);
          c *= 0.80 + broad.r * 0.28 + (near.g - 0.5) * 0.24;
          float rough = 0.80 - (broad.g - 0.5) * 0.30 - (near.r - 0.5) * 0.14;
          /* laid in lanes: a fine joint every eight metres */
          /* rubber: two dark smooth tracks and a wide polished groove where everyone drives */
          float off = way.x + (broad.r - 0.5) * 2.6;
          float tyres = exp(-pow((abs(off) - 0.82) / 0.34, 2.0)) + 0.7 * exp(-pow((abs(off + 1.5 * (broad.g - 0.5) * 3.0) - 0.82) / 0.30, 2.0));
          float groove = exp(-pow(way.x / 4.6, 2.0));
          float streak = texture2D(v2Noise, vec2(way.y / 46.0, way.x / 5.0)).a;
          float rubber = clamp(tyres * (0.32 + streak * 0.75), 0.0, 1.0) * 0.62 + groove * 0.28;
          c *= 1.0 - rubber * 0.62;
          rough -= rubber * 0.20;
          /* paint */
          float worn = smoothstep(0.20, 0.52, near.g * 0.55 + stones.b * 0.35 * detail + (1.0 - rubber) * 0.32);
          float white = v2Band(edge, 0.55, 0.95) + v2Band(edge, 1.22, 1.32) * 0.75;
          /* none round the pieces the start is made of */
          ${layout.bare.map(([x0, z0, x1, z1]) => `if (xz.x > ${x0.toFixed(1)} && xz.y > ${z0.toFixed(1)} && xz.x < ${x1.toFixed(1)} && xz.y < ${z1.toFixed(1)}) white = 0.0;`).join('\n          ')}
          float paint = white * mix(0.82, 1.0, worn);
          vec3 ink = vec3(0.80, 0.79, 0.76);
          float arrows = 0.0;
          ${layout.arrows.map((m) => `{ float s = way.y - ${m.toFixed(1)} + abs(way.x) * 0.85; arrows += v2Band(s, 0.0, 1.5) * 0.42 + v2Band(s, 3.6, 5.1) * 0.7 + v2Band(s, 7.2, 8.7); }`).join('\n          ')}
          arrows *= v2Band(abs(way.x), -1.0, 3.1) * step(2.2, edge);
          paint = max(paint, arrows * 0.72 * worn);
          ${paintedLines([...layout.lines, layout.grid])}
          /* asphalt shows through the paint */
          paint *= 1.0 - 0.35 * detail * smoothstep(0.55, 0.85, stones.b);
          c = mix(c, ink * (0.90 + near.g * 0.16), paint);
          rough = mix(rough, 0.52, paint);
          diffuseColor.rgb = c;
          roughnessFactor = clamp(rough, 0.30, 1.0);
          vec2 slope = (stones.rg - 0.5) * 0.75 + (stones2.gr - 0.5) * 0.55;
          slope *= detail * (1.0 - paint * 0.65) * (1.0 - rubber * 0.45);
          vec3 wn = normalize(v2Up + vec3(slope.x, 0.0, slope.y) * 0.62);
          normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
          /* the walls' light on the road */
          v2Glow += c * v2Cool * exp(-max(edge, 0.0) * 0.42) * 1.1;
        `,
      }),
    );

    add(
      'kerb',
      merge(take('kerb')),
      inTheLight(standard({ color: 0xffffff, roughness: 0.6 }), shadow, 'kerb', {
        uniforms: maps,
        vertexHead: 'varying vec2 v2Uv;',
        vertex: 'v2Uv = uv;',
        head: `${mapsHead}\nvarying vec2 v2Uv;`,
        surface: /* glsl */ `
          vec4 broad = texture2D(v2Noise, v2World.xz / 33.0);
          vec4 near = texture2D(v2Noise, v2World.xz / 5.1);
          vec4 stones = texture2D(v2Stones, v2World.xz / 1.9);
          float far = length(v2World - cameraPosition);
          float detail = 1.0 - smoothstep(10.0, 60.0, far);
          float level = smoothstep(0.75, 0.95, abs(v2Up.y)) * step(0.49, v2Uv.y) * step(v2Uv.y, 0.77);
          float across = (v2Uv.y - 0.5) / 0.26;
          /* slanted blocks of the original's blue and white, two metres each: no other colour is near it */
          float s = v2Uv.x * 4.0 + across * 0.35;
          float w = fwidth(s) * 0.75;
          float block = abs(fract(s) - 0.5) - 0.25;
          float red = smoothstep(-w, w, block);
          red = mix(red, 0.5, smoothstep(0.4, 1.2, w));
          vec3 c = mix(vec3(0.80, 0.78, 0.74), vec3(0.012, 0.11, 0.58), red);
          /* an edge of graphite on the far side, steel where it is not level */
          c = mix(c, vec3(0.045, 0.047, 0.052), smoothstep(0.86, 0.88, across));
          float dirt = smoothstep(0.35, 0.80, near.g * 0.6 + broad.r * 0.5) * 0.30 + (1.0 - smoothstep(0.0, 0.5, across)) * 0.16;
          c *= 1.0 - dirt;
          c *= mix(1.0, 0.82 + stones.b * 0.36, detail);
          diffuseColor.rgb = mix(vec3(0.055, 0.058, 0.066), c, level);
          roughnessFactor = mix(0.45, 0.50 + near.r * 0.22, level);
          vec2 slope = (stones.rg - 0.5) * 0.35 * detail * level;
          normal = normalize((viewMatrix * vec4(normalize(v2Up + vec3(slope.x, 0.0, slope.y)), 0.0)).xyz);
        `,
      }),
    );

    const plain = (key: string, role: Role, settings: THREE.MeshPhysicalMaterialParameters, surface = '', physical = false) => {
      const list = take(role);
      if (list.length === 0) return;
      add(
        role,
        merge(list),
        inTheLight(standard(settings, physical), shadow, key, {
          uniforms: maps,
          vertexHead: 'varying vec2 v2Uv;',
          vertex: 'v2Uv = uv;',
          head: `${mapsHead}\nvarying vec2 v2Uv;`,
          surface,
        }),
      );
    };
    const weather = /* glsl */ `
      vec4 broad = texture2D(v2Noise, (v2World.xz + v2World.yy * 0.7) / 23.0);
      vec4 near = texture2D(v2Noise, vec2(v2World.x + v2World.z, v2World.y) / 3.7);
    `;
    /* the round barrier beside the kerb, and every pipe and rail */
    plain(
      'rail',
      'rail',
      { color: 0xe9e6df, roughness: 0.36, metalness: 0 },
      `${weather}
      diffuseColor.rgb *= 0.90 + broad.r * 0.14;
      roughnessFactor = 0.30 + near.r * 0.16;`,
    );
    plain('metal', 'metal', { color: 0x8d9299, roughness: 0.34, metalness: 1 }, `${weather} roughnessFactor = 0.26 + near.g * 0.22;`);
    plain('arch', 'arch', { color: 0x23262b, roughness: 0.42, metalness: 0.2 }, `${weather} roughnessFactor = 0.34 + near.g * 0.16;`);
    plain(
      'pillar',
      'pillar',
      { color: 0xf1ede4, roughness: 0.42 },
      /* glsl */ `${weather}
      /* panels: a joint every four metres up, streaks of weather below each */
      float up = v2World.y / 4.0;
      float joint = v2Bands(abs(fract(up) - 0.5), 0.488, 0.6, fwidth(up));
      diffuseColor.rgb *= 0.90 + broad.r * 0.14 - joint * 0.45;
      diffuseColor.rgb *= 1.0 - smoothstep(0.45, 0.9, texture2D(v2Noise, vec2(v2World.y / 90.0, (v2World.x + v2World.z) / 7.0)).a) * 0.14;
      roughnessFactor = 0.34 + near.r * 0.2;`,
    );
    /* the girders under the road */
    plain(
      'hull',
      'hull',
      { color: 0xe6e2da, roughness: 0.5 },
      /* glsl */ `${weather}
      vec2 cell = vec2(fract(v2Uv.x * 4.0), v2Uv.y);
      float joint = max(v2Bands(abs(cell.x - 0.5), 0.488, 0.6, fwidth(v2Uv.x * 4.0)), v2Band(v2Uv.y, 0.93, 0.95));
      diffuseColor.rgb *= 0.86 + broad.r * 0.16 - joint * 0.4;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.115, 0.035), v2Band(v2Uv.y, 0.02, 0.085));
      roughnessFactor = 0.44 + near.r * 0.2;`,
    );
    /* the panel outside, under the walls: graphite with a line of light */
    plain(
      'strip',
      'strip',
      { color: 0x24272d, roughness: 0.32, metalness: 0.35 },
      /* glsl */ `${weather}
      float lamp = v2Band(v2Uv.y, 0.47, 0.53);
      v2Glow += v2Cool * lamp * 1.5;
      roughnessFactor = 0.28 + near.r * 0.16;`,
    );
    plain('pod', 'pod', { color: 0xf0ece4, roughness: 0.4 }, `${weather} diffuseColor.rgb *= 0.92 + broad.r * 0.1; roughnessFactor = 0.32 + near.r * 0.2;`);
    plain('cloth', 'cloth', { color: 0xd8401c, roughness: 0.8 });
    plain('statue', 'statue', { color: 0xffffff, roughness: 0.14, metalness: 1 });
    plain('glass', 'glass', { color: 0x0c1218, roughness: 0.06, metalness: 0.6 }, `float lamp = v2Band(fract(v2Uv.y), 0.46, 0.54); v2Glow += v2Cool * lamp * 1.2;`);
    plain(
      'screen',
      'screen',
      { color: 0x080a0d, roughness: 0.2 },
      /* glsl */ `
      float run = v2Uv.x * 2.0 - v2Clock * 0.35 + abs(fract(v2Uv.y) - 0.5) * 0.7;
      float bar = v2Bands(fract(run * 4.0), 0.1, 0.5, fwidth(run * 4.0));
      v2Glow += v2Warm * bar * 1.7 * v2Band(abs(fract(v2Uv.y) - 0.5), -1.0, 0.36);`,
    );

    /* the walls: dark glass, with arrows of light behind it running the way
       the road goes; warm where it is about to turn */
    const walls = take('wall');
    const heat: number[] = [];
    const wall = merge(walls, (position, uv, from, to) => {
      for (let i = from; i < to; i += 3) {
        const x = (position[i * 3] + position[i * 3 + 3] + position[i * 3 + 6]) / 3;
        const z = (position[i * 3 + 2] + position[i * 3 + 5] + position[i * 3 + 8]) / 3;
        const w = line.nearest(x, z);
        let turn = 0;
        for (let a = 0; a < 3; a++) {
          const b = (a + 1) % 3;
          const du = uv[(i + b) * 2] - uv[(i + a) * 2];
          turn += du * ((position[(i + b) * 3] - position[(i + a) * 3]) * w.dx + (position[(i + b) * 3 + 2] - position[(i + a) * 3 + 2]) * w.dz);
        }
        for (let k = i; k < i + 3; k++) {
          if (turn < 0) uv[k * 2] = -uv[k * 2];
          heat.push(turningAt(line.nearest(position[k * 3], position[k * 3 + 2]).along));
        }
      }
    });
    wall.setAttribute('heat', new THREE.BufferAttribute(new Float32Array(heat), 1));
    add(
      'wall',
      wall,
      inTheLight(standard({ color: 0x0b0e13, roughness: 0.09, metalness: 0.1 }), shadow, 'wall', {
        uniforms: maps,
        vertexHead: 'attribute float heat;\nvarying float v2Heat;\nvarying vec2 v2Uv;',
        vertex: 'v2Uv = uv;\nv2Heat = heat;',
        head: `${mapsHead}\nvarying vec2 v2Uv;\nvarying float v2Heat;`,
        surface: /* glsl */ `
          /* x in metres the way the road goes, y from 0 at the bottom to 1 */
          vec2 p = vec2(v2Uv.x * 32.0, clamp(v2Uv.y < 0.499 ? v2Uv.y * 2.0 : (v2Uv.y - 0.5) * 2.0, 0.0, 1.0));
          vec3 lamp = mix(v2Cool, v2Warm, smoothstep(0.25, 0.75, v2Heat));
          float sweep = p.x - v2Clock * mix(17.0, 11.0, v2Heat) ;
          float tip = abs(p.y - 0.5) * 2.9;
          float s = p.x + tip;
          float gap = mix(4.0, 2.0, step(0.5, v2Heat));
          float arrow = v2Bands(fract(s / gap) * gap, gap * 0.30, gap * 0.30 + 0.62, fwidth(s));
          arrow = mix(arrow, 0.62 / gap, smoothstep(gap * 0.25, gap * 0.8, fwidth(s)));
          float wave = fract(sweep / 32.0);
          float lit = 0.10 + 1.5 * pow(wave, 5.0) + 0.35 * pow(fract(sweep / 8.0), 3.0);
          float inside = v2Band(p.y, 0.20, 0.80);
          float seam = v2Bands(abs(fract(p.x / 8.0 + 0.5) - 0.5) * 8.0, -1.0, 0.035, fwidth(p.x));
          v2Glow += lamp * arrow * inside * lit * 1.9;
          v2Glow += lamp * (v2Band(p.y, 0.03, 0.075) * 2.2 + exp(-p.y * 9.0) * 0.10);
          v2Glow += vec3(1.0, 0.96, 0.88) * v2Band(p.y, 0.945, 0.975) * 0.35;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30), max(seam, v2Band(p.y, 0.94, 1.1)));
          roughnessFactor = mix(0.08, 0.4, seam);
        `,
      }),
    );

    /* the gates' signs: panels of lights */
    const words = signPicture([
      ['START', '#0a1c20', '#8ff4ff', '#27c8dd'],
      ['CHECKPOINT', '#101a2a', '#ffffff', '#ff6a3d'],
      ['FINISH', '#2a0d08', '#ffffff', '#ffffff'],
    ]);
    this.made.push(words);
    const word: number[] = [];
    const signs = merge(take('sign'), (_position, _uv, from, to, part) => {
      for (let i = from; i < to; i++) word.push(part.word ?? 0);
    });
    signs.setAttribute('word', new THREE.BufferAttribute(new Float32Array(word), 1));
    add(
      'sign',
      signs,
      inTheLight(standard({ color: 0x0a0c10, roughness: 0.25 }), shadow, 'sign', {
        uniforms: { ...maps, v2Words: { value: words } },
        vertexHead: 'attribute float word;\nvarying float v2Word;\nvarying vec2 v2Uv;',
        vertex: 'v2Uv = uv;\nv2Word = word;',
        head: `${mapsHead}\nuniform sampler2D v2Words;\nvarying vec2 v2Uv;\nvarying float v2Word;`,
        surface: /* glsl */ `
          vec2 at = fract(v2Uv);
          vec3 lit = texture2D(v2Words, vec2(at.x, 1.0 - (floor(v2Word + 0.5) + 1.0 - clamp(at.y, 0.01, 0.99)) / 3.0)).rgb;
          /* small lamps, when near enough to see */
          vec2 dots = v2Uv * vec2(256.0, 64.0);
          float close = 1.0 - smoothstep(0.15, 0.5, max(fwidth(dots.x), fwidth(dots.y)));
          vec2 d = fract(dots) - 0.5;
          lit *= mix(1.0, smoothstep(0.5, 0.25, length(d)) * 1.7, close);
          v2Glow += lit * 1.5;
        `,
      }),
    );
  }

  /** Once the shadows are drawn nothing here moves but the lights. */
  update(seconds: number): void {
    this.clock.value = seconds % 3200;
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
