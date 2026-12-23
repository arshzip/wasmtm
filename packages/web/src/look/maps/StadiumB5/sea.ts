/* Still or moving water below the land: the sea, a lake, or ice. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { vec } from '../../place';
import { GROUND } from './ground';
import { FLAT, MIDDLE } from './terrain';
import { WATER } from './theme';

const SIZE = 18000;

export class Sea {
  readonly mesh: THREE.Mesh;
  private readonly clock = { value: 0 };
  private readonly made: { dispose(): void }[] = [];

  /** `level`: above the sea's bottom, as `height` is above GROUND (so below 0). `waves`: 1 for the sea, 0 for a lake. */
  constructor(shadow: StillShadow, environment: THREE.Texture, pictures: { noise: THREE.Texture; ripples: THREE.Texture }, height: (x: number, z: number) => number, level: number, waves: number) {
    const steps = 220;
    const position = new Float32Array((steps + 1) ** 2 * 3);
    const deep = new Float32Array((steps + 1) ** 2);
    const spread = (t: number) => {
      const s = t * 2 - 1;
      return Math.sign(s) * (Math.abs(s) * 0.34 + Math.abs(s) ** 3 * 0.66) * 0.5 * SIZE;
    };
    const under = new Uint8Array((steps + 1) ** 2);
    for (let j = 0, i = 0; j <= steps; j++)
      for (let k = 0; k <= steps; k++, i++) {
        const x = MIDDLE[0] + spread(k / steps);
        const z = MIDDLE[1] + spread(j / steps);
        const h = Math.hypot(x - MIDDLE[0], z - MIDDLE[1]) < FLAT ? 0 : height(x, z);
        position.set([x, GROUND + level, z], i * 3);
        deep[i] = level - h;
        under[i] = level - h > -3 ? 1 : 0;
      }
    /* only where there is water */
    const index: number[] = [];
    for (let j = 0; j < steps; j++)
      for (let k = 0; k < steps; k++) {
        const a = j * (steps + 1) + k;
        const four = [a, a + 1, a + steps + 1, a + steps + 2];
        if (four.some((i) => under[i])) index.push(a, a + steps + 1, a + 1, a + 1, a + steps + 1, a + steps + 2);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(position, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geometry.setAttribute('deep', new THREE.BufferAttribute(deep, 1));
    geometry.setIndex(index);
    const material = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, envMap: environment }), shadow, 'sea', {
      uniforms: { v2Ripples: { value: pictures.ripples }, v2Noise: { value: pictures.noise }, v2Clock: this.clock },
      vertexHead: 'attribute float deep;\nvarying float v2Deep;',
      vertex: 'v2Deep = deep;',
      head: 'uniform sampler2D v2Ripples, v2Noise;\nuniform float v2Clock;\nvarying float v2Deep;',
      surface: /* glsl */ `
        vec2 p = v2World.xz;
        float far = length(v2World - cameraPosition);
        float calm = 1.0 - smoothstep(150.0, 2600.0, far) * 0.8;
        vec4 a = texture2D(v2Ripples, p / 19.0 + v2Clock * vec2(0.017, 0.011));
        vec4 b = texture2D(v2Ripples, p.yx / 71.0 - v2Clock * vec2(0.006, 0.010));
        vec4 d = texture2D(v2Ripples, p / 290.0 + v2Clock * vec2(0.0021, -0.0013));
        vec2 lean = ((a.rg - 0.5) * 0.22 + (b.rg - 0.5) * 0.36 + (d.rg - 0.5) * 0.30) * calm * ${(0.45 + waves * 0.55).toFixed(2)};
        vec3 n = normalize(vec3(lean.x, 1.0, lean.y));
        normal = normalize((viewMatrix * vec4(n, 0.0)).xyz);
        float flat2 = pow(1.0 - clamp(dot(normalize(cameraPosition - v2World), n), 0.0, 1.0), 0.6);
        vec4 patch2 = texture2D(v2Noise, p / 900.0 + lean * 0.05);
        float shallow = exp(-max(v2Deep, 0.0) / 5.0);
        vec3 c = mix(${vec(WATER[1])}, ${vec(WATER[0])}, clamp(shallow + (patch2.g - 0.5) * 0.25, 0.0, 1.0));
        /* foam where it runs up the shore */
        float edge = v2Deep + (a.b - 0.5) * 1.6 + sin(v2Clock * 0.5 + patch2.r * 20.0) * 0.35;
        float foam = smoothstep(1.3, 0.2, edge) * smoothstep(0.35, 0.65, texture2D(v2Noise, p / 9.0 + lean * 0.2).g) * ${(0.2 + waves * 0.7).toFixed(2)};
        foam += smoothstep(0.80, 0.95, b.b + a.b * 0.35) * 0.28 * ${waves.toFixed(2)} * calm;
        diffuseColor.rgb = mix(c * (1.0 - flat2 * 0.4), vec3(0.86), clamp(foam, 0.0, 1.0));
        roughnessFactor = mix(0.07 + 0.16 * smoothstep(100.0, 2500.0, far), 0.8, clamp(foam, 0.0, 1.0));
        v2Sky = 1.0;
      `,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'v2-sea';
    this.mesh.frustumCulled = false;
    this.made.push(geometry, material);
  }

  update(seconds: number): void {
    this.clock.value = seconds % 3600;
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
