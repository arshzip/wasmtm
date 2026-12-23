/* The woods: spruces, finer near the road, simple ones far from it. */
import * as THREE from 'three';
import { GROUND, WATER_SIZE, type Land } from './land';
import { land as layout } from './layout';
import { inTheLight, type StillShadow } from '../../light';
import { random } from '../../noise';

/* a tree one metre tall: skirts of hanging branches round a trunk */
function spruce(tiers: number, points: number, seed: number, trunk = true): THREE.BufferGeometry {
  const next = random(seed);
  const position: number[] = [];
  const normal: number[] = [];
  /* how deep inside the tree: 0 by the trunk, 1 at the tips */
  const light: number[] = [];
  const put = (x: number, y: number, z: number, l: number) => {
    position.push(x, y, z);
    const n = new THREE.Vector3(x * 2.4, 0.30 + y * 0.35, z * 2.4).normalize();
    normal.push(n.x, n.y, n.z);
    light.push(l);
  };
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers;
    const top = 0.13 + ((t + 1.65) / (tiers + 0.65)) * 0.87;
    const low = 0.10 + f * 0.83;
    const wide = 0.205 * Math.pow(1 - f, 0.82) + 0.016;
    const turn = next() * 6.28;
    const ring: [number, number, number, number][] = [];
    for (let i = 0; i < points * 2; i++) {
      const tip = i % 2 === 0;
      const a = turn + (i / (points * 2)) * Math.PI * 2 + (next() - 0.5) * 0.16;
      const r = wide * (tip ? 0.86 + next() * 0.30 : 0.50 + next() * 0.12);
      ring.push([Math.cos(a) * r, low + (tip ? -0.024 - next() * 0.022 : 0.030), Math.sin(a) * r, tip ? 1 : 0.35]);
    }
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      put(0, Math.min(1, top), 0, 0.55);
      put(b[0], b[1], b[2], b[3]);
      put(a[0], a[1], a[2], a[3]);
    }
  }
  for (let i = 0; trunk && i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const b = ((i + 1) / 5) * Math.PI * 2;
    const r = 0.014;
    const q = [
      [Math.cos(a) * r, 0, Math.sin(a) * r],
      [Math.cos(b) * r, 0, Math.sin(b) * r],
      [Math.cos(a) * r, 0.2, Math.sin(a) * r],
      [Math.cos(b) * r, 0.2, Math.sin(b) * r],
    ];
    for (const k of [0, 2, 1, 1, 2, 3]) put(q[k][0], q[k][1], q[k][2], -1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('inner', new THREE.Float32BufferAttribute(light, 1));
  return g;
}

export class Trees {
  readonly group = new THREE.Group();
  /* those by the road, which are not in the water's reflection */
  readonly near = new THREE.Group();
  count = 0;
  private readonly made: { dispose(): void }[] = [];

  constructor(land: Land, shadow: StillShadow, many: number) {
    const next = random(7);
    const [mx, mz] = layout.middle;
    const near: number[][][] = [[], [], []];
    const far: number[][] = [];
    const step = 12 / Math.sqrt(many);
    for (let z = -WATER_SIZE / 2; z < WATER_SIZE / 2; z += step)
      for (let x = -WATER_SIZE / 2; x < WATER_SIZE / 2; x += step) {
        const px = mx + x + (next() - 0.5) * step * 1.5;
        const pz = mz + z + (next() - 0.5) * step * 1.5;
        const chance = next();
        const tall = 9 + next() * 10 + next() * next() * 9;
        const turn = next() * 6.28;
        const fat = 0.85 + next() * 0.5;
        const out = Math.hypot(px - mx, pz - mz);
        if (out > WATER_SIZE / 2) continue;
        const woods = land.woods(px, pz);
        if (chance > woods * 0.86) continue;
        const size = tall * (0.62 + 0.38 * woods);
        const tree = [px, Math.max(GROUND, land.height(px, pz)) - 0.3, pz, size, fat, turn];
        const road = shadow.place.line!.nearest(px, pz).distance;
        if (road < 190) near[Math.floor(next() * 3)].push(tree);
        else far.push(tree);
      }
    const material = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, side: THREE.DoubleSide }), shadow, 'trees', {
      cheap: true,
      vertexHead: 'attribute float inner;\nvarying float v2Inner;\nvarying float v2Own;\nvarying float v2Up01;',
      vertex: 'v2Inner = inner; v2Up01 = position.y; v2Own = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);',
      head: 'varying float v2Inner;\nvarying float v2Own;\nvarying float v2Up01;',
      surface: /* glsl */ `
        vec3 dark = mix(vec3(0.012, 0.032, 0.014), vec3(0.030, 0.046, 0.014), v2Own);
        vec3 tips = mix(vec3(0.050, 0.092, 0.026), vec3(0.120, 0.120, 0.030), v2Own);
        vec3 c = mix(dark, tips, clamp(v2Inner, 0.0, 1.0) * (0.45 + v2Up01 * 0.55));
        if (v2Inner < -0.01) c = vec3(0.060, 0.038, 0.025);
        diffuseColor.rgb = c;
        v2Sky *= 0.35 + 0.65 * smoothstep(0.0, 0.8, v2Up01);
        vec3 away = normalize(v2World - cameraPosition);
        v2Glow += c * vec3(1.6, 1.0, 0.36) * pow(max(dot(away, v2Sun), 0.0), 4.0) * 1.1 * v2Direct * pow(clamp(v2Inner, 0.0, 1.0), 3.0);
      `,
    });
    this.made.push(material);
    const matrix = new THREE.Matrix4();
    const turned = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const stand = (geometry: THREE.BufferGeometry, trees: number[][], group: THREE.Group) => {
      this.count += trees.length;
      this.made.push(geometry);
      /* in squares, so those behind the camera are not drawn */
      const squares = new Map<string, number[][]>();
      for (const t of trees) {
        const key = `${Math.floor(t[0] / 420)} ${Math.floor(t[2] / 420)}`;
        (squares.get(key) ?? squares.set(key, []).get(key)!).push(t);
      }
      for (const list of squares.values()) {
        const mesh = new THREE.InstancedMesh(geometry, material, list.length);
        list.forEach(([x, y, z, size, fat, turn], i) => {
          matrix.compose(new THREE.Vector3(x, y, z), turned.setFromAxisAngle(up, turn), new THREE.Vector3(size * fat, size, size * fat));
          mesh.setMatrixAt(i, matrix);
        });
        mesh.computeBoundingSphere();
        group.add(mesh);
        this.made.push(mesh);
      }
    };
    near.forEach((list, i) => stand(spruce(9, 9, 31 + i), list, this.near));
    stand(spruce(3, 3, 40, false), far, this.group);
    this.group.add(this.near);
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
