/* The land: a wide mesh, fine near the track and coarse far out, flat wherever a car can get. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { grassField } from '../../grass';
import { GROUND, holeGlsl, type Ground } from './ground';

/** The middle of the blocks' square; a car can get about 730 m away from it. */
export const MIDDLE: [number, number] = [512, 512];
export const FLAT = 800;
const SIZE = 18000;
/* tiles a side; the land's steps are a multiple of it */
const TILES = 5;

export class Terrain {
  /* in tiles, so those out of sight are not drawn */
  readonly mesh = new THREE.Group();
  private readonly made: { dispose(): void }[] = [];

  /** Grass that stands on it, `many` times the usual (../../grass.ts); an object of its own, for what throws no shadow. */
  readonly grass: (many: number) => THREE.Object3D;

  /** `height`: above GROUND, at x, z (0 within FLAT). `surface`: GLSL, see inTheLight; `head` goes before it. */
  constructor(ground: Ground, shadow: StillShadow, pictures: { noise: THREE.Texture; asphalt: THREE.Texture; ripples: THREE.Texture }, height: (x: number, z: number) => number, head: string, surface: string, uniforms: Record<string, THREE.IUniform> = {}) {
    const steps = 340;
    const position = new Float32Array((steps + 1) ** 2 * 3);
    const spread = (t: number) => {
      const s = t * 2 - 1;
      return Math.sign(s) * (Math.abs(s) * 0.3 + Math.abs(s) ** 2.7 * 0.7) * 0.5 * SIZE;
    };
    for (let j = 0, o = 0; j <= steps; j++)
      for (let i = 0; i <= steps; i++, o += 3) {
        const x = MIDDLE[0] + spread(i / steps);
        const z = MIDDLE[1] + spread(j / steps);
        position.set([x, GROUND + (Math.hypot(x - MIDDLE[0], z - MIDDLE[1]) < FLAT ? 0 : height(x, z)), z], o);
      }
    const all = new THREE.BufferGeometry();
    all.setAttribute('position', new THREE.BufferAttribute(position, 3));
    const indexOf = (i0: number, i1: number, j0: number, j1: number) => {
      const index = new Uint32Array((i1 - i0) * (j1 - j0) * 6);
      for (let j = j0, o = 0; j < j1; j++)
        for (let i = i0; i < i1; i++, o += 6) {
          const a = j * (steps + 1) + i;
          index.set([a, a + steps + 1, a + 1, a + 1, a + steps + 1, a + steps + 2], o);
        }
      return new THREE.BufferAttribute(index, 1);
    };
    all.setIndex(indexOf(0, steps, 0, steps));
    all.computeVertexNormals();
    const own = { v2Noise: { value: pictures.noise }, v2Stones: { value: pictures.asphalt }, v2Ripples: { value: pictures.ripples }, v2Hole: { value: ground.hole }, ...uniforms };
    const heads = /* glsl */ `uniform sampler2D v2Noise, v2Stones, v2Ripples, v2Hole;
        float v2Hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        ${head}`;
    this.grass = (many) => {
      const field = grassField(shadow, { level: GROUND, hole: ground.hole, middle: MIDDLE, flat: FLAT, head: heads, surface, uniforms: own }, many);
      this.made.push(field);
      return field.mesh;
    };
    const material = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), shadow, 'land', {
      cheap: true,
      uniforms: own,
      head: heads,
      surface: /* glsl */ `
        ${holeGlsl}
        vec2 xz = v2World.xz;
        float far = length(v2World - cameraPosition);
        float out2 = length(xz - vec2(${MIDDLE[0].toFixed(1)}, ${MIDDLE[1].toFixed(1)}));
        vec2 bend = vec2(0.0);
        vec3 c;
        ${surface}
        /* by the car: single blades and grains */
        vec2 px = dFdx(xz) * 0.55, py = dFdy(xz) * 0.55;
        if (far < 60.0) {
          vec4 close2 = textureGrad(v2Stones, xz * 0.55, px, py);
          float fine2 = c.g > max(c.r, c.b) * 1.03 ? 0.55 + 0.88 * close2.a : 0.84 + 0.32 * close2.b;
          c *= mix(1.0, fine2, 1.0 - smoothstep(20.0, 60.0, far));
        }
        diffuseColor.rgb = c;
        normal = normalize((viewMatrix * vec4(normalize(v2Up + vec3(bend.x, 0.0, bend.y)), 0.0)).xyz);
      `,
    });
    const tile = steps / TILES;
    const corner = new THREE.Vector3();
    for (let j = 0; j < TILES; j++)
      for (let i = 0; i < TILES; i++) {
        /* the tiles have one set of corners between them */
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', all.getAttribute('position'));
        geometry.setAttribute('normal', all.getAttribute('normal'));
        const index = indexOf(i * tile, (i + 1) * tile, j * tile, (j + 1) * tile);
        geometry.setIndex(index);
        const box = new THREE.Box3();
        for (let k = 0; k < index.count; k++) box.expandByPoint(corner.fromBufferAttribute(all.getAttribute('position'), index.getX(k)));
        geometry.boundingBox = box;
        geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = 'v2-land';
        mesh.receiveShadow = true;
        this.mesh.add(mesh);
        this.made.push(geometry);
      }
    this.made.push(material);
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
