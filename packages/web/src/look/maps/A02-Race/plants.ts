/* What grows and lies in the desert: cacti, dry bushes, boulders. None stand where a car may want to go. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { fbm, noise, random } from '../../noise';
import type { Ground } from './ground';
import { BUTTES, GROUND, MIDDLE } from './layout';
import { plainHeight } from './plain';
import { desertGlsl } from './rock-glsl';
import { byTheLine } from './train';

/* several shapes as one; `rib`: where round a stem a point is, for its ribs */
class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly rib: number[] = [];
  private readonly index: number[] = [];

  /** A round stem along points [x, y, z, radius], closed at its end. */
  stem(points: [number, number, number, number][], around = 12): this {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const steps = points.length * 4;
    const first = this.position.length / 3;
    const v = new THREE.Vector3();
    const out = new THREE.Vector3();
    const frames = curve.computeFrenetFrames(steps, false);
    for (let j = 0; j <= steps + 3; j++) {
      const t = Math.min(1, j / steps);
      /* the round top */
      const cap = Math.max(0, j - steps) / 3;
      const at = t * (points.length - 1);
      const i = Math.min(points.length - 2, Math.floor(at));
      const radius = (points[i][3] + (points[i + 1][3] - points[i][3]) * (at - i)) * Math.cos((cap * Math.PI) / 2);
      const k = Math.min(steps, j);
      curve.getPoint(t, v);
      v.addScaledVector(frames.tangents[k], points[points.length - 1][3] * Math.sin((cap * Math.PI) / 2));
      for (let a = 0; a <= around; a++) {
        const angle = (a / around) * Math.PI * 2;
        out.copy(frames.normals[k]).multiplyScalar(Math.cos(angle)).addScaledVector(frames.binormals[k], Math.sin(angle));
        this.position.push(v.x + out.x * radius, v.y + out.y * radius, v.z + out.z * radius);
        out.multiplyScalar(Math.cos((cap * Math.PI) / 2) + 0.01).addScaledVector(frames.tangents[k], Math.sin((cap * Math.PI) / 2)).normalize();
        this.normal.push(out.x, out.y, out.z);
        this.rib.push(a / around);
      }
    }
    for (let j = 0; j < steps + 3; j++)
      for (let a = 0; a < around; a++) {
        const o = first + j * (around + 1) + a;
        this.index.push(o, o + 1, o + around + 1, o + 1, o + around + 2, o + around + 1);
      }
    return this;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('rib', new THREE.Float32BufferAttribute(this.rib, 1));
    g.setIndex(this.index);
    return g;
  }
}

/* saguaros, about one tall */
const cacti = () => [
  new Shape()
    .stem([[0, -0.05, 0, 0.052], [0, 0.3, 0, 0.06], [0.005, 0.65, 0, 0.058], [0, 0.95, 0.004, 0.046]])
    .stem([[0.03, 0.40, 0, 0.032], [0.15, 0.40, 0.01, 0.036], [0.19, 0.50, 0.01, 0.038], [0.19, 0.72, 0.01, 0.032]], 10)
    .stem([[-0.03, 0.50, 0, 0.03], [-0.13, 0.50, -0.02, 0.034], [-0.17, 0.58, -0.02, 0.035], [-0.17, 0.82, -0.02, 0.03]], 10)
    .geometry(),
  new Shape()
    .stem([[0, -0.05, 0, 0.06], [0, 0.4, 0, 0.066], [0, 0.9, 0.01, 0.05]])
    .stem([[0, 0.34, 0.03, 0.034], [0.02, 0.33, 0.14, 0.038], [0.03, 0.43, 0.18, 0.04], [0.03, 0.60, 0.18, 0.034]], 10)
    .geometry(),
  new Shape().stem([[0, -0.05, 0, 0.075], [0.005, 0.4, 0, 0.088], [0, 0.85, 0, 0.066]]).geometry(),
];

/* a bush: thin blades from one point */
function bush(seed: number, blades: number): THREE.BufferGeometry {
  const next = random(seed);
  const position: number[] = [];
  const normal: number[] = [];
  const rib: number[] = [];
  for (let i = 0; i < blades; i++) {
    const a = next() * Math.PI * 2;
    const lean = 0.25 + next() * 0.85;
    const l = 0.6 + next() * 0.4;
    const x = Math.cos(a) * Math.sin(lean) * l;
    const z = Math.sin(a) * Math.sin(lean) * l;
    const y = Math.cos(lean) * l * 0.8;
    const wx = -Math.sin(a) * 0.055;
    const wz = Math.cos(a) * 0.055;
    position.push(-wx * 0.6, 0, -wz * 0.6, wx * 0.6, 0, wz * 0.6, x * 0.62 + wx, y * 0.74, z * 0.62 + wz);
    position.push(wx * 0.4, 0, wz * 0.4, x + wx * 0.2, y, z + wz * 0.2, x * 0.55 - wx, y * 0.66, z * 0.55 - wz);
    for (let k = 0; k < 6; k++) {
      normal.push(x * 0.6, 0.8, z * 0.6);
      rib.push([0, 0, 0.8, 0, 1, 0.7][k]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('rib', new THREE.Float32BufferAttribute(rib, 1));
  return g;
}

function boulder(seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 5);
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    /* faces broken flat */
    let r = 1;
    for (let k = 0; k < 9; k++) {
      const n = new THREE.Vector3(noise(k + 0.5, seed, 5) - 0.5, (noise(k + 0.5, seed, 6) - 0.5) * 0.9, noise(k + 0.5, seed, 7) - 0.5).normalize();
      const d = v.dot(n);
      if (d > 0.1) r = Math.min(r, (0.62 + noise(k + 0.5, seed, 8) * 0.25) / d);
    }
    r += (fbm(v.x * 2 + 7, v.y * 2 + v.z * 2 + 7, 3, seed) - 0.5) * 0.12;
    p.setXYZ(i, v.x * r, v.y * r * 0.8, v.z * r);
  }
  g.computeVertexNormals();
  return g;
}

export class Plants {
  readonly group = new THREE.Group();
  private readonly made: { dispose(): void }[] = [];

  constructor(ground: Ground, shadow: StillShadow, pictures: { noise: THREE.Texture; asphalt: THREE.Texture }, many: number) {
    const line = shadow.place.line!;
    const next = random(19);
    const heightAt = (x: number, z: number) => ground.height(x, z) ?? plainHeight(x, z);
    const inButte = (x: number, z: number) => BUTTES.some(([bx, bz, wide]) => Math.hypot(x - bx, z - bz) < wide * 1.5);
    /* by the fence nothing grows through it */
    const byFence = (x: number, z: number) => {
      const here = ground.height(x, z) === null;
      return [[6, 0], [-6, 0], [0, 6], [0, -6]].some(([dx, dz]) => (ground.height(x + dx, z + dz) === null) !== here);
    };
    type Spot = [number, number, number, number, number];
    const tall: Spot[][] = [[], [], []];
    const low: Spot[][] = [[], []];
    const stones: Spot[][] = [[], []];
    const scatter = (count: number, reach: number, put: (x: number, z: number, road: number, out: number) => void) => {
      for (let i = 0; i < count * many; i++) {
        const a = next() * Math.PI * 2;
        const r = Math.sqrt(next()) * reach;
        const x = MIDDLE[0] + Math.cos(a) * r * 1.2;
        const z = MIDDLE[1] + Math.sin(a) * r;
        if (byFence(x, z) || inButte(x, z) || byTheLine(x, z)) continue;
        put(x, z, line.nearest(x, z).distance, r);
      }
    };
    scatter(2600, 1300, (x, z, road) => {
      if (road < 60 || ground.height(x, z) !== null || fbm(x / 240, z / 240, 3, 330) < 0.47) return;
      tall[Math.floor(next() * 3)].push([x, GROUND - 0.1 + (plainHeight(x, z) - GROUND), z, 4.5 + next() * 5.5, next() * 6.28]);
    });
    scatter(34000, 1000, (x, z, road) => {
      const own = ground.height(x, z) !== null;
      if (road < (own ? 14 : 24) || fbm(x / 90, z / 90, 3, 340) < (own ? 0.36 : 0.44) + next() * 0.16) return;
      low[Math.floor(next() * 2)].push([x, heightAt(x, z) - 0.04, z, (own ? 0.55 : 0.7) + next() * 0.8, next() * 6.28]);
    });
    scatter(2400, 1400, (x, z, road) => {
      if (road < 55 || ground.height(x, z) !== null || fbm(x / 170, z / 170, 3, 350) < 0.50) return;
      stones[Math.floor(next() * 2)].push([x, plainHeight(x, z), z, 0.4 + next() ** 4 * 5.5, next() * 6.28]);
    });

    const uniforms = { v2Noise: { value: pictures.noise }, v2Stones: { value: pictures.asphalt } };
    const green = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 }), shadow, 'cactus', {
      cheap: true,
      vertexHead: 'attribute float rib;\nvarying float v2Rib;\nvarying float v2Up01;',
      vertex: 'v2Rib = rib; v2Up01 = position.y;',
      head: 'varying float v2Rib;\nvarying float v2Up01;',
      surface: /* glsl */ `
        float r = abs(fract(v2Rib * 14.0) - 0.5) * 2.0;
        r = mix(r, 0.5, smoothstep(0.3, 1.0, fwidth(v2Rib * 14.0)));
        diffuseColor.rgb = mix(vec3(0.030, 0.062, 0.022), vec3(0.150, 0.205, 0.082), r * 0.8 + v2Up01 * 0.15);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.185, 0.10), smoothstep(0.16, 0.0, v2Up01) * 0.7);
      `,
    });
    const dry = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide }), shadow, 'bush', {
      cheap: true,
      vertexHead: 'attribute float rib;\nvarying float v2Rib;\nvarying float v2Own;',
      vertex: 'v2Rib = rib; v2Own = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9898, 78.233))) * 43758.5453);',
      head: 'varying float v2Rib;\nvarying float v2Own;',
      surface: /* glsl */ `
        normal = normalize((viewMatrix * vec4(normalize(vec3(v2Up.x, abs(v2Up.y) + 0.35, v2Up.z)), 0.0)).xyz);
        vec3 tips = v2Own < 0.55 ? mix(vec3(0.235, 0.215, 0.105), vec3(0.205, 0.235, 0.155), v2Own * 1.8) : vec3(0.46, 0.32, 0.125);
        diffuseColor.rgb = mix(vec3(0.075, 0.052, 0.026), tips, v2Rib);
        v2Sky *= 0.4 + 0.6 * v2Rib;
        v2Direct *= 0.45 + 0.55 * v2Rib;
      `,
    });
    const rock = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), shadow, 'boulder', {
      cheap: true,
      uniforms,
      head: `uniform sampler2D v2Noise, v2Stones;\n${desertGlsl}`,
      surface: /* glsl */ `
        vec4 near = texture2D(v2Noise, (v2World.xz + v2World.y) / 5.0);
        diffuseColor.rgb = v2Layers(v2World.y * 2.2 + v2World.x * 0.09 + near.r * 3.0, 0.6) * (0.7 + near.g * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.30, 0.15), smoothstep(0.75, 1.0, v2Up.y) * 0.35);
      `,
    });
    this.made.push(green, dry, rock);
    const matrix = new THREE.Matrix4();
    const turned = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const stand = (geometry: THREE.BufferGeometry, material: THREE.Material, spots: Spot[]) => {
      this.made.push(geometry);
      /* in squares, so those behind the camera are not drawn */
      const squares = new Map<string, Spot[]>();
      for (const s of spots) {
        const key = `${Math.floor(s[0] / 360)} ${Math.floor(s[2] / 360)}`;
        (squares.get(key) ?? squares.set(key, []).get(key)!).push(s);
      }
      for (const list of squares.values()) {
        const mesh = new THREE.InstancedMesh(geometry, material, list.length);
        list.forEach(([x, y, z, size, turn], i) => mesh.setMatrixAt(i, matrix.compose(new THREE.Vector3(x, y, z), turned.setFromAxisAngle(up, turn), new THREE.Vector3(size, size, size))));
        mesh.computeBoundingSphere();
        this.group.add(mesh);
        this.made.push(mesh);
      }
    };
    cacti().forEach((g, i) => stand(g, green, tall[i]));
    low.forEach((list, i) => stand(bush(60 + i, 26), dry, list));
    stones.forEach((list, i) => stand(boulder(70 + i * 3), rock, list));
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
