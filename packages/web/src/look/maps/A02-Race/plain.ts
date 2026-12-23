/* The desert round the track: a plain at the height of the map's own ground, with dunes far out. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { fbm } from '../../noise';
import type { Ground } from './ground';
import { GROUND, MIDDLE } from './layout';
import { desertGlsl } from './rock-glsl';

const SIZE = 16000;
const smooth = THREE.MathUtils.smoothstep;

/** The plain's height: flat wherever a car can get. */
export function plainHeight(x: number, z: number): number {
  const r = Math.hypot(x - MIDDLE[0], z - MIDDLE[1]);
  if (r < 800) return GROUND;
  return GROUND + smooth(r, 800, 2000) * fbm(x / 900, z / 900, 4, 310) * 55 + smooth(r, 3000, 7000) * fbm(x / 2400, z / 2400, 3, 320) * 240;
}

export class Plain {
  readonly mesh: THREE.Mesh;
  private readonly made: { dispose(): void }[] = [];

  constructor(ground: Ground, shadow: StillShadow, pictures: { noise: THREE.Texture; asphalt: THREE.Texture }) {
    const steps = 300;
    const position = new Float32Array((steps + 1) ** 2 * 3);
    const spread = (t: number) => {
      const s = t * 2 - 1;
      return Math.sign(s) * (Math.abs(s) * 0.3 + Math.abs(s) ** 2.6 * 0.7) * 0.5 * SIZE;
    };
    for (let j = 0, o = 0; j <= steps; j++)
      for (let i = 0; i <= steps; i++, o += 3) {
        const x = MIDDLE[0] + spread(i / steps);
        const z = MIDDLE[1] + spread(j / steps);
        position.set([x, plainHeight(x, z), z], o);
      }
    const index = new Uint32Array(steps * steps * 6);
    for (let j = 0, o = 0; j < steps; j++)
      for (let i = 0; i < steps; i++, o += 6) {
        const a = j * (steps + 1) + i;
        index.set([a, a + steps + 1, a + 1, a + 1, a + steps + 1, a + steps + 2], o);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    geometry.computeVertexNormals();
    const area = shadow.place.area!;
    const material = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), shadow, 'plain', {
      cheap: true,
      uniforms: { v2Noise: { value: pictures.noise }, v2Stones: { value: pictures.asphalt }, v2Hole: { value: ground.hole } },
      head: `uniform sampler2D v2Noise, v2Stones, v2Hole;\n${desertGlsl}`,
      surface: /* glsl */ `
        vec2 own = (v2World.xz - ${area.from.toFixed(1)}) / ${area.size.toFixed(1)};
        if (own.x > 0.0 && own.y > 0.0 && own.x < 1.0 && own.y < 1.0 && texture2D(v2Hole, own).r > 0.5) discard;
        float far = length(v2World - cameraPosition);
        float rough; vec2 bend;
        vec3 c = v2Sand(v2World.xz, far, rough, bend);
        /* dry bushes, where they are too far to stand; and broad pale pans of dust */
        vec4 wide = texture2D(v2Noise, v2World.xz / 1900.0 + 0.2);
        vec4 spots = texture2D(v2Noise, v2World.xz / 83.0);
        c = mix(c, vec3(0.64, 0.42, 0.26), smoothstep(0.55, 0.72, wide.r) * 0.55);
        c = mix(c, vec3(0.115, 0.095, 0.042), smoothstep(0.60, 0.72, spots.g) * smoothstep(0.42, 0.62, wide.g) * smoothstep(250.0, 700.0, far) * 0.55);
        diffuseColor.rgb = c;
        roughnessFactor = rough;
        normal = normalize((viewMatrix * vec4(normalize(v2Up + vec3(bend.x, 0.0, bend.y) * 0.5), 0.0)).xyz);
      `,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'v2-plain';
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.made.push(geometry, material);
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
