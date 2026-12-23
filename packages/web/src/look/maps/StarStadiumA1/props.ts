/* Small things to live in the land: balloons, windmills. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { join } from './scatter';

const box = (w: number, h: number, l: number) => new THREE.BoxGeometry(w, h, l);

/** Hot-air balloons at [x, y, z, size, colour, colour]. */
export class Balloons {
  readonly group = new THREE.Group();
  private readonly list: { mesh: THREE.Group; at: THREE.Vector3 }[] = [];

  constructor(shadow: StillShadow, environment: THREE.Texture, made: { dispose(): void }[], places: [number, number, number, number, number, number][], glow = 0.05) {
    const points: THREE.Vector2[] = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const a = Math.PI * (0.045 + 0.955 * t);
      points.push(new THREE.Vector2(Math.max(0.001, Math.sin(a) * (a < 1.3 ? 0.16 + 0.84 * Math.min(1, a / 1.3) ** 0.8 : 1)), -Math.cos(a) * (a < 1.57 ? 1.28 : 1)));
    }
    const skin = new THREE.LatheGeometry(points, 48);
    const basket = join([[box(0.17, 0.14, 0.17), 0x6a4020, [0, -1.72, 0]], ...[-1, 1].flatMap((x) => [-1, 1].map((z) => [new THREE.CylinderGeometry(0.005, 0.005, 0.42, 4), 0x333333, [x * 0.08, -1.46, z * 0.08]] as [THREE.BufferGeometry, number, [number, number, number]]))]);
    const wicker = inTheLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), shadow, 'basket', { cheap: true });
    made.push(skin, basket, wicker);
    places.forEach(([x, y, z, size, a, b], i) => {
      const [one, two] = [new THREE.Color(a), new THREE.Color(b)];
      const cloth = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide, envMap: environment }), shadow, `balloon${i % 3}`, {
        uniforms: { v2One: { value: one }, v2Two: { value: two } },
        vertexHead: 'varying vec3 v2At;',
        vertex: 'v2At = position;',
        head: 'varying vec3 v2At;\nuniform vec3 v2One, v2Two;',
        surface: /* glsl */ `
          float turn = atan(v2At.z, v2At.x) / 6.2831853;
          float s = ${['turn * 12.0', 'v2At.y * 2.2', 'turn * 10.0 + v2At.y * 1.2'][i % 3]};
          float w = fwidth(s);
          w = w > 0.5 ? 0.02 : w;
          diffuseColor.rgb = mix(v2One, v2Two, smoothstep(-w, w, abs(fract(s) - 0.5) - 0.25));
          v2Glow += diffuseColor.rgb * ${glow.toFixed(2)};
        `,
      });
      made.push(cloth);
      const mesh = new THREE.Group();
      mesh.add(new THREE.Mesh(skin, cloth), new THREE.Mesh(basket, wicker));
      mesh.scale.setScalar(size);
      mesh.position.set(x, y, z);
      this.group.add(mesh);
      this.list.push({ mesh, at: mesh.position.clone() });
    });
  }

  update(seconds: number): void {
    this.list.forEach(({ mesh, at }, i) => {
      const t = seconds * 0.05 + i * 1.9;
      mesh.position.set(at.x + Math.sin(t) * 26, at.y + Math.sin(t * 1.7) * 7, at.z + Math.cos(t * 0.8) * 26);
      mesh.rotation.y = t * 0.6;
    });
  }
}

/** Windmills at [x, y, z, turn], their sails going round. */
export class Windmills {
  readonly still = new THREE.Group();
  readonly moving = new THREE.Group();
  private readonly sails: THREE.Object3D[] = [];

  constructor(shadow: StillShadow, made: { dispose(): void }[], places: [number, number, number, number][], body: number, cap: number) {
    const paint = inTheLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), shadow, 'mill', { cheap: true });
    const tower = join([
      [new THREE.CylinderGeometry(2.6, 4.2, 15, 12), body, [0, 7, 0]],
      [new THREE.ConeGeometry(3.3, 3.6, 12), cap, [0, 16.2, 0]],
      [box(1.6, 2.8, 0.3), 0x3a2a20, [0, 1.4, 4.05]],
      [new THREE.CylinderGeometry(0.22, 0.22, 2, 8).rotateX(Math.PI / 2), 0x3a2a20, [0, 14.6, 3.4]],
    ]);
    const sail = join([0, 1, 2, 3].flatMap((i) => {
      const turn = (g: THREE.BufferGeometry) => g.rotateZ((i * Math.PI) / 2);
      return [
        [turn(box(0.25, 11, 0.25).translate(0, 5.5, 0)), 0x4a382c],
        [turn(box(1.9, 8.2, 0.06).translate(1.05, 6.6, 0)), 0xf2ead8],
      ] as [THREE.BufferGeometry, number][];
    }));
    made.push(paint, tower, sail);
    for (const [x, y, z, turn] of places) {
      const body2 = new THREE.Mesh(tower, paint);
      body2.position.set(x, y, z);
      body2.rotation.y = turn;
      this.still.add(body2);
      const hold = new THREE.Group();
      hold.position.copy(body2.position);
      hold.rotation.y = turn;
      const wings = new THREE.Mesh(sail, paint);
      wings.position.set(0, 14.6, 4.5);
      hold.add(wings);
      this.moving.add(hold);
      this.sails.push(wings);
    }
  }

  update(seconds: number): void {
    this.sails.forEach((s, i) => (s.rotation.z = seconds * 0.55 + i));
  }
}
