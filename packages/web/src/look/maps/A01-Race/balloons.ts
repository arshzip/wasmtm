/* Hot-air balloons, drifting. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { balloons } from './layout';

export class Balloons {
  readonly group = new THREE.Group();
  private readonly made: { dispose(): void }[] = [];
  private readonly all: { object: THREE.Object3D; at: THREE.Vector3; turn: number }[] = [];

  constructor(shadow: StillShadow, environment: THREE.Texture) {
    const outline: THREE.Vector2[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      /* from the mouth to the crown */
      const a = -1.12 + t * (Math.PI / 2 + 1.12);
      let r = Math.cos(a) * 10.4;
      let y = Math.sin(a) * 11.2;
      if (a < -0.15) {
        const k = (-0.15 - a) / 0.97;
        r *= 1 - k * k * 0.42;
        y -= k * k * 4.4;
      }
      outline.push(new THREE.Vector2(Math.max(0.01, r), y));
    }
    const envelope = new THREE.LatheGeometry(outline, 96);
    const basket = new THREE.CylinderGeometry(1.15, 0.95, 1.5, 4, 1);
    basket.rotateY(Math.PI / 4);
    basket.translate(0, -20.6, 0);
    const ropes = new THREE.CylinderGeometry(2.0, 1.05, 5.2, 8, 1, true);
    ropes.translate(0, -17.2, 0);
    const wicker = inTheLight(new THREE.MeshStandardMaterial({ color: 0x5b3a1e, roughness: 0.9, envMap: environment }), shadow, 'basket');
    const rope = new THREE.MeshBasicMaterial({ color: 0x2a221c, wireframe: true });
    this.made.push(envelope, basket, ropes, wicker, rope);
    balloons.forEach(([x, y, z, size, one, two], i) => {
      const cloth = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, side: THREE.DoubleSide, envMap: environment }), shadow, `balloon${i % 3}`, {
        uniforms: { v2One: { value: new THREE.Color(one) }, v2Two: { value: new THREE.Color(two) } },
        vertexHead: 'varying vec2 v2Uv;',
        vertex: 'v2Uv = uv;',
        head: 'uniform vec3 v2One, v2Two;\nvarying vec2 v2Uv;',
        surface: /* glsl */ `
          float gore = fract(v2Uv.x * 24.0);
          float pick = ${['step(0.5, fract(v2Uv.x * 6.0))', 'step(0.5, fract(v2Uv.x * 6.0 + v2Uv.y * 1.5))', 'step(0.5, fract(v2Uv.y * 4.0 + abs(fract(v2Uv.x * 12.0) - 0.5) * 0.8))'][i % 3]};
          vec3 c = mix(v2One, v2Two, pick);
          c = mix(c, v2Two, step(0.93, v2Uv.y));
          c *= 1.0 - 0.28 * smoothstep(0.42, 0.5, abs(gore - 0.5));
          diffuseColor.rgb = c;
          /* the sun through the cloth, and the burner inside */
          vec3 away = normalize(v2World - cameraPosition);
          v2Glow += c * vec3(1.3, 0.75, 0.35) * (0.22 + 0.75 * pow(max(dot(away, v2Sun), 0.0), 2.0));
          v2Glow += c * vec3(1.2, 0.55, 0.18) * (1.0 - smoothstep(0.0, 0.45, v2Uv.y)) * 0.8;
        `,
      });
      this.made.push(cloth);
      const balloon = new THREE.Group();
      balloon.add(new THREE.Mesh(envelope, cloth), new THREE.Mesh(basket, wicker), new THREE.Mesh(ropes, rope));
      balloon.scale.setScalar(size);
      balloon.position.set(x, y, z);
      this.group.add(balloon);
      this.all.push({ object: balloon, at: balloon.position.clone(), turn: i * 1.7 });
    });
  }

  update(seconds: number): void {
    for (const { object, at, turn } of this.all) {
      const t = seconds * 0.05 + turn;
      object.position.set(at.x + Math.sin(t) * 26, at.y + Math.sin(t * 1.9) * 6, at.z + Math.cos(t * 0.8) * 22);
      object.rotation.y = turn + seconds * 0.02;
    }
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
