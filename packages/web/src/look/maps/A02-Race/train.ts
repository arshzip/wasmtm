/* A steam train on its way across the desert, round and round, with telegraph poles beside the line. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { inTheLight, type StillShadow } from '../../light';
import { GROUND } from './layout';

/* the line: a ring round the track, well beyond its fence */
const CENTRE = new THREE.Vector3(430, GROUND, 520);
const RADIUS: [number, number] = [690, 560];
const SPEED = 17;
const CARS = 9;
const PUFFS = 44;

/** Whether this place is by the line. */
export function byTheLine(x: number, z: number): boolean {
  const a = Math.atan2((z - CENTRE.z) / RADIUS[1], (x - CENTRE.x) / RADIUS[0]);
  return Math.hypot(x - CENTRE.x - Math.cos(a) * RADIUS[0], z - CENTRE.z - Math.sin(a) * RADIUS[1]) < 10;
}

const ROUND = (() => {
  const steps = 720;
  const at: number[] = [0];
  for (let i = 1; i <= steps; i++) {
    const [a, b] = [i - 1, i].map((k) => (k / steps) * Math.PI * 2);
    at.push(at[i - 1] + Math.hypot((Math.cos(b) - Math.cos(a)) * RADIUS[0], (Math.sin(b) - Math.sin(a)) * RADIUS[1]));
  }
  return { steps, at, length: at[steps] };
})();

/* the place this far along the line (m), and which way it goes there */
function along(metres: number, place: THREE.Vector3): number {
  const m = ((metres % ROUND.length) + ROUND.length) % ROUND.length;
  let low = 0;
  let high = ROUND.steps;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (ROUND.at[mid] <= m) low = mid;
    else high = mid;
  }
  const a = ((low + (m - ROUND.at[low]) / (ROUND.at[low + 1] - ROUND.at[low])) / ROUND.steps) * Math.PI * 2;
  place.set(CENTRE.x + Math.cos(a) * RADIUS[0], CENTRE.y, CENTRE.z + Math.sin(a) * RADIUS[1]);
  return Math.atan2(-Math.sin(a) * RADIUS[0], Math.cos(a) * RADIUS[1]);
}

/* coloured pieces as one; forward is +z */
function join(pieces: [THREE.BufferGeometry, number, [number, number, number]][]): THREE.BufferGeometry {
  return mergeGeometries(
    pieces.map(([g, color, [x, y, z]]) => {
      const out = (g.index ? g.toNonIndexed() : g).translate(x, y, z);
      const c = new THREE.Color(color);
      const n = out.getAttribute('position').count;
      out.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
      out.deleteAttribute('uv');
      return out;
    }),
  );
}
const box = (w: number, h: number, l: number) => new THREE.BoxGeometry(w, h, l);
const barrel = (r: number, l: number) => new THREE.CylinderGeometry(r, r, l, 20).rotateX(Math.PI / 2);
const wheel = (r: number) => new THREE.CylinderGeometry(r, r, 0.2, 16).rotateZ(Math.PI / 2);
const both = (make: () => THREE.BufferGeometry, color: number, x: number, y: number, z: number): [THREE.BufferGeometry, number, [number, number, number]][] => [
  [make(), color, [x, y, z]],
  [make(), color, [-x, y, z]],
];

export class Train {
  readonly group = new THREE.Group();
  private readonly made: { dispose(): void }[] = [];
  private readonly engine: THREE.Mesh;
  private readonly cars: THREE.InstancedMesh;
  private readonly smoke: THREE.InstancedMesh;

  constructor(shadow: StillShadow, environment: THREE.Texture) {
    const painted = inTheLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, envMap: environment }), shadow, 'train');
    const black = 0x1c1a1a;
    const red = 0x9a2a14;
    const brass = 0xd9a441;
    const engine = join([
      [barrel(1.15, 6.4), black, [0, 2.5, 1.6]],
      [barrel(1.2, 0.3), brass, [0, 2.5, 0.2]],
      [barrel(1.2, 0.3), brass, [0, 2.5, 3.2]],
      [barrel(1.0, 0.5), red, [0, 2.5, 5.0]],
      [new THREE.CylinderGeometry(0.62, 0.34, 1.7, 16), black, [0, 4.3, 4.0]],
      [new THREE.SphereGeometry(0.55, 16, 10), brass, [0, 3.7, 1.6]],
      [box(2.7, 3.0, 2.6), red, [0, 3.0, -2.9]],
      [box(3.2, 0.2, 3.3), black, [0, 4.6, -2.9]],
      [box(2.5, 0.5, 9.4), red, [0, 1.15, 0.6]],
      [box(2.3, 0.8, 1.2), red, [0, 0.8, 5.7]],
      [new THREE.SphereGeometry(0.3, 12, 8), 0xfff0c8, [0, 3.9, 5.1]],
      ...both(() => wheel(0.85), black, 1.05, 0.85, -2.2),
      ...both(() => wheel(0.85), black, 1.05, 0.85, -0.3),
      ...both(() => wheel(0.85), black, 1.05, 0.85, 1.6),
      ...both(() => wheel(0.48), black, 1.05, 0.48, 3.6),
      ...both(() => wheel(0.48), black, 1.05, 0.48, 4.9),
    ]);
    const car = join([
      [box(2.7, 2.3, 11), 0x2a6a68, [0, 2.45, 0]],
      [box(2.74, 0.75, 10.2), 0xf0dcae, [0, 2.95, 0]],
      [box(2.78, 0.14, 11.1), brass, [0, 2.05, 0]],
      [box(3.0, 0.3, 11.7), 0x53301e, [0, 3.72, 0]],
      [box(1.6, 0.35, 11), 0x53301e, [0, 4.0, 0]],
      [box(2.3, 0.4, 11.4), black, [0, 1.1, 0]],
      ...[-4, -2.9, 2.9, 4].flatMap((z) => both(() => wheel(0.45), black, 1.05, 0.45, z)),
    ]);
    this.engine = new THREE.Mesh(engine, painted);
    this.cars = new THREE.InstancedMesh(car, painted, CARS);
    this.cars.frustumCulled = false;
    const steam = new THREE.IcosahedronGeometry(1, 2);
    const white = inTheLight(new THREE.MeshStandardMaterial({ color: 0xf4ece2, roughness: 1, transparent: true, depthWrite: false }), shadow, 'steam', {
      cheap: true,
      /* soft at its rim */
      surface: 'diffuseColor.a = pow(clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.2) * 0.34;',
    });
    this.smoke = new THREE.InstancedMesh(steam, white, PUFFS);
    this.smoke.frustumCulled = false;

    /* the rails on their bed, and the poles */
    const bed: number[] = [];
    const colors: number[] = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const steps = 480;
    for (const [offset, half, y, tone] of [
      [0, 2.1, 0.08, 0.20],
      [0.75, 0.06, 0.34, 0.42],
      [-0.75, 0.06, 0.34, 0.42],
    ])
      for (let i = 0; i < steps; i++) {
        const ta = along((i / steps) * ROUND.length, a);
        const tb = along(((i + 1) / steps) * ROUND.length, b);
        const p = [
          [a, ta, offset - half],
          [a, ta, offset + half],
          [b, tb, offset - half],
          [b, tb, offset + half],
        ].map(([v, t, o]) => [(v as THREE.Vector3).x + Math.cos(t as number) * (o as number), GROUND + y, (v as THREE.Vector3).z - Math.sin(t as number) * (o as number)]);
        for (const k of [0, 2, 1, 1, 2, 3]) {
          bed.push(...p[k]);
          colors.push(tone, tone * 0.62, tone * 0.45);
        }
      }
    const rails = new THREE.BufferGeometry();
    rails.setAttribute('position', new THREE.Float32BufferAttribute(bed, 3));
    rails.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    rails.setAttribute('normal', new THREE.Float32BufferAttribute(bed.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const ground = new THREE.Mesh(rails, inTheLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, envMap: environment }), shadow, 'rails'));
    ground.frustumCulled = false;
    const pole = join([
      [new THREE.CylinderGeometry(0.11, 0.15, 8, 7), 0x4a3020, [0, 4, 0]],
      [box(2.2, 0.16, 0.16), 0x4a3020, [0, 7.3, 0]],
      [box(1.6, 0.14, 0.14), 0x4a3020, [0, 6.5, 0]],
    ]);
    const count = Math.round(ROUND.length / 48);
    const poles = new THREE.InstancedMesh(pole, painted, count);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      const t = along((i / count) * ROUND.length, a);
      matrix.makeRotationY(t).setPosition(a.x + Math.cos(t) * 6, GROUND, a.z - Math.sin(t) * 6);
      poles.setMatrixAt(i, matrix);
    }
    poles.computeBoundingSphere();
    const sleeper = join([[box(2.5, 0.16, 0.34), 0x3a2417, [0, 0.2, 0]]]);
    const many = Math.round(ROUND.length / 1.1);
    const sleepers = new THREE.InstancedMesh(sleeper, painted, many);
    for (let i = 0; i < many; i++) {
      const t = along((i / many) * ROUND.length, a);
      sleepers.setMatrixAt(i, matrix.makeRotationY(t).setPosition(a.x, GROUND, a.z));
    }
    sleepers.computeBoundingSphere();
    this.engine.name = 'v2-train';
    this.group.add(ground, sleepers, poles, this.engine, this.cars, this.smoke);
    this.made.push(painted, white, engine, car, steam, rails, ground.material, pole, poles, sleeper, sleepers, this.cars, this.smoke);
  }

  update(seconds: number): void {
    const head = seconds * SPEED + 1900;
    const matrix = new THREE.Matrix4();
    const at = new THREE.Vector3();
    this.engine.rotation.y = along(head, this.engine.position);
    for (let i = 0; i < CARS; i++) {
      const turn = along(head - 11 - i * 12.2, at);
      this.cars.setMatrixAt(i, matrix.makeRotationY(turn).setPosition(at.x, at.y, at.z));
    }
    this.cars.instanceMatrix.needsUpdate = true;
    /* each puff stays where it came out, rises and grows */
    const every = 0.24;
    for (let i = 0; i < PUFFS; i++) {
      const age = ((((seconds / every - i) % PUFFS) + PUFFS) % PUFFS) * every;
      along(head + 4 - age * SPEED, at);
      const size = 0.8 + age * 0.85 - Math.max(0, age - 7) * 1.9;
      at.y += 5.4 + age * 2.1 - age * age * 0.06;
      at.x += age * 1.4 + Math.sin(i * 2.4) * age * 0.18;
      at.z += age * 0.5;
      matrix.makeRotationY(i).scale(new THREE.Vector3(size, size * 0.85, size).max(new THREE.Vector3(0.01, 0.01, 0.01))).setPosition(at);
      this.smoke.setMatrixAt(i, matrix);
    }
    this.smoke.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
