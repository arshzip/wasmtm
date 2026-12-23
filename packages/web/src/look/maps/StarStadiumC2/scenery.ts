/* A land of ash and basalt with rivers of lava, a smoking mountain, and embers in the air. What it is like is in land.ts. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { fbm, random, ridges } from '../../noise';
import { vec } from '../../place';
import { GROUND, type Ground } from './ground';
import * as land from './land';
import { boulder, stack } from './rocks';
import { plant, spots } from './scatter';
import { FLAT, MIDDLE, Terrain } from './terrain';

const smooth = THREE.MathUtils.smoothstep;
const [mx, mz] = MIDDLE;
const PEAK = new THREE.Vector2(mx + Math.cos(land.PEAK_AT) * 3900, mz + Math.sin(land.PEAK_AT) * 3900);

/** How high the land is above the track's ground. */
function height(x: number, z: number): number {
  const r = Math.hypot(x - mx, z - mz);
  if (r < FLAT) return 0;
  const s = land.SEED;
  const from = Math.hypot(x - PEAK.x, z - PEAK.y);
  const a = Math.atan2(z - PEAK.y, x - PEAK.x);
  const furrows = (fbm(Math.cos(a) * 9 + 20, Math.sin(a) * 9 + 20, 3, s + 4) - 0.5) * 260 * smooth(from, 250, 1500);
  const cone = from < 270 ? 1380 - (270 - from) * 0.9 : Math.max(0, 1500 * Math.exp(-(from - 180) / 900) - 60 + furrows * Math.exp(-from / 1800));
  const hills = smooth(r, FLAT, 2200) * ridges(x / 800, z / 800, 5, s) * land.HILLS + smooth(r, 2600, 7000) * ridges(x / 2300, z / 2300, 5, s + 2) * 620;
  return Math.max(cone * smooth(r, 900, 2000), hills);
}

export class Scenery {
  readonly still = new THREE.Group();
  readonly others: THREE.Object3D[] = [];
  private readonly clock = { value: 0 };
  private readonly made: { dispose(): void }[] = [];

  constructor(ground: Ground, shadow: StillShadow, _environment: THREE.Texture, pictures: { noise: THREE.Texture; asphalt: THREE.Texture; ripples: THREE.Texture }, _many: number) {
    const s = land.SEED;
    const terrain = new Terrain(
      ground,
      shadow,
      pictures,
      height,
      'uniform float v2Clock;',
      /* glsl */ `
      vec4 broad = texture2D(v2Noise, xz / 610.0);
      vec4 mid = texture2D(v2Noise, xz / 53.0 + broad.rg * 0.2);
      vec4 near = texture2D(v2Noise, xz / 6.1);
      vec4 stones = texture2D(v2Stones, xz / 2.9);
      float detail = 1.0 - smoothstep(30.0, 150.0, far);
      float steep = 1.0 - v2Up.y;
      c = mix(${vec(land.ASH[0])}, ${vec(land.ASH[1])}, smoothstep(0.3, 0.7, broad.g * 0.5 + mid.r * 0.5));
      c *= 0.72 + near.g * 0.4 + (stones.b - 0.5) * 0.35 * detail;
      c = mix(c, ${vec(land.MOSS)}, smoothstep(0.56, 0.72, mid.g * 0.5 + broad.b * 0.5) * (1.0 - smoothstep(0.1, 0.25, steep)) * 0.55);
      c = mix(c, ${vec(land.ASH[0])} * 0.7, smoothstep(0.25, 0.5, steep));
      /* rivers of lava: along lines of the noise, with a crust that drifts */
      vec4 bendy = texture2D(v2Noise, xz / 1300.0 + 0.17);
      float line = abs(texture2D(v2Noise, xz / 2900.0 + bendy.rg * 0.11).r - 0.5) * 2.0;
      float wide = 0.017 * smoothstep(760.0, 960.0, out2);
      float river = 1.0 - smoothstep(wide * 0.8, wide, line);
      vec2 flow = xz / 34.0 + vec2(v2Clock * 0.012, -v2Clock * 0.009);
      float crust = smoothstep(0.36, 0.62, texture2D(v2Noise, flow).g * 0.6 + texture2D(v2Noise, flow * 3.1 + 0.4).g * 0.4);
      float hot = river * (1.0 - crust * 0.86);
      /* glowing cracks by its banks, and far from it a few */
      float crack = smoothstep(0.035, 0.0, abs(mid.b - 0.5)) * smoothstep(wide * 3.4 + 0.004, wide, line) * step(0.001, wide);
      c = mix(c, vec3(0.012, 0.009, 0.008), max(river, smoothstep(wide * 2.0 + 0.001, wide, line) * 0.7));
      v2Glow += ${vec(land.LAVA)} * (hot * 1.5 + crack * 0.5 + exp(-line / max(wide, 0.001) * 1.1) * step(0.001, wide) * (1.0 - river) * 0.05);
      /* down the mountain's sides */
      vec2 from = xz - ${vec([PEAK.x, PEAK.y])};
      float a = atan(from.y, from.x);
      float gully = smoothstep(0.68, 0.78, texture2D(v2Noise, vec2(a * 1.3, length(from) / 9000.0)).g + 0.02) * smoothstep(1900.0, 300.0, length(from));
      v2Glow += ${vec(land.LAVA)} * gully * (0.4 + 0.6 * texture2D(v2Noise, vec2(a * 9.0, length(from) / 300.0 - v2Clock * 0.01)).g) * 0.8;
      v2Glow += ${vec(land.LAVA)} * smoothstep(300.0, 200.0, length(from)) * 3.0;
      bend = ((near.rg - 0.5) * 0.8 + (stones.rg - 0.5) * 0.5) * detail;
    `,
      { v2Clock: this.clock },
    );
    this.others.push(terrain.mesh);
    this.made.push(terrain);

    const basalt = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 }), shadow, 'basalt', {
      cheap: true,
      uniforms: { v2Noise: { value: pictures.noise } },
      vertexHead: 'varying float v2Tall;',
      vertex: 'v2Tall = position.y;',
      head: 'uniform sampler2D v2Noise;\nvarying float v2Tall;',
      surface: /* glsl */ `
        vec4 a = texture2D(v2Noise, vec2(v2World.x + v2World.z, v2World.y) / 31.0);
        float columns = texture2D(v2Noise, vec2(v2World.y / 600.0, (v2World.x + v2World.z * 0.7) / 34.0)).a;
        vec3 c = mix(${vec(land.ASH[0])}, ${vec(land.ASH[1])}, a.r) * (0.65 + a.g * 0.6) * (1.0 - 0.45 * smoothstep(0.46, 0.34, columns));
        c = mix(c, ${vec(land.ASH[1])} * 1.3, smoothstep(0.6, 0.9, v2Up.y) * 0.6);
        diffuseColor.rgb = c;
        v2Glow += ${vec(land.LAVA)} * smoothstep(0.10, 0.0, v2Tall) * smoothstep(0.5, 0.7, a.b) * 0.6;
      `,
    });
    this.made.push(basalt);
    const next = random(s + 10);
    const matrix = new THREE.Matrix4();
    const turned = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    [0, 1, 2].forEach((k) => {
      const g = stack(s + 300 + k * 9, 0.8, [0.2, 0.7, 1][k], 130, 40);
      const mesh = new THREE.InstancedMesh(g, basalt, 22);
      for (let i = 0; i < 22; i++) {
        const a = next() * Math.PI * 2;
        const r = 900 + next() ** 1.4 * 2400;
        const [x, z] = [mx + Math.cos(a) * r, mz + Math.sin(a) * r];
        const size = (14 + next() * 34) * (1 + r / 2200);
        mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, GROUND + height(x, z) - 4, z), turned.setFromAxisAngle(up, next() * 6.28), new THREE.Vector3(size, size * (1.4 + next() * 2.4), size)));
      }
      mesh.computeBoundingSphere();
      this.others.push(mesh);
      this.made.push(g, mesh);
    });
    [0, 1].forEach((k) => plant(this.still, this.made, spots(ground, height, s + 70 + k, 2600, 80, 1500, 48, (x, z, _h, n) => (fbm(x / 130, z / 130, 3, s + 30) < 0.46 ? 0 : 0.5 + n() ** 3 * 5)), boulder(70 + k * 3), basalt));

    /* smoke over the mountain: soft balls, rising */
    const ball = new THREE.IcosahedronGeometry(1, 3);
    const smoke = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, depthWrite: false }), shadow, 'smoke', {
      cheap: true,
      surface: /* glsl */ `
        diffuseColor.rgb = ${vec(land.SMOKE)};
        v2Glow += ${vec(land.LAVA)} * smoothstep(${(GROUND + 2100).toFixed(1)}, ${(GROUND + 1350).toFixed(1)}, v2World.y) * 0.5 * max(-v2Up.y * 0.6 + 0.5, 0.0);
        diffuseColor.a = pow(clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 1.6) * 0.55;
      `,
    });
    const puffs = 46;
    const plume = new THREE.InstancedMesh(ball, smoke, puffs);
    plume.frustumCulled = false;
    /* embers round the camera's land: bright specks */
    const speck = new THREE.OctahedronGeometry(0.09, 0);
    const ember = new THREE.MeshBasicMaterial({ color: new THREE.Color(...land.LAVA).multiplyScalar(3.5) });
    const embers = new THREE.InstancedMesh(speck, ember, 900);
    embers.frustumCulled = false;
    this.others.push(plume, embers);
    this.made.push(ball, smoke, plume, speck, ember, embers);
    const own = Array.from({ length: 900 }, () => [next() * 1024, next(), next() * 1024, 0.6 + next()]);
    this.move = (seconds) => {
      this.clock.value = seconds % 5000;
      for (let i = 0; i < puffs; i++) {
        const t = (((seconds * 0.012 + i / puffs) % 1) + 1) % 1;
        const size = 130 + t * 560;
        matrix.compose(new THREE.Vector3(PEAK.x + t * t * 2300 * land.WIND[0] + Math.sin(i * 2.4) * size * 0.35, GROUND + 1360 + t * 1700 - t * t * 500, PEAK.y + t * t * 2300 * land.WIND[1] + Math.cos(i * 1.9) * size * 0.35), turned.identity(), new THREE.Vector3(size, size * 0.8, size).multiplyScalar(Math.min(1, t * 9) * Math.min(1, (1 - t) * 5) + 0.001));
        plume.setMatrixAt(i, matrix);
      }
      plume.instanceMatrix.needsUpdate = true;
      own.forEach(([x, y, z, v], i) => {
        const t = (y + seconds * 0.03 * v) % 1;
        embers.setMatrixAt(i, matrix.makeTranslation(x + Math.sin(seconds * 0.5 * v + i) * 7 + t * 30, GROUND + t * 120, z + Math.cos(seconds * 0.4 * v + i * 2) * 7).scale(up.clone().set(1, 1.6, 1).multiplyScalar(1 - t * 0.7)));
      });
      embers.instanceMatrix.needsUpdate = true;
    };
  }

  private move: (seconds: number) => void = () => undefined;

  update(seconds: number): void {
    this.move(seconds);
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
