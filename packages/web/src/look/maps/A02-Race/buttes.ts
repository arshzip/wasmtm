/* Table mountains and towers of layered rock: some near the track, many on the horizon. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { fbm, noise, random } from '../../noise';
import { BUTTES, MIDDLE } from './layout';
import { plainHeight } from './plain';
import { desertGlsl } from './rock-glsl';

const smooth = THREE.MathUtils.smoothstep;

/* one metre wide (its radius) and one tall; `slim`: how much of it stands up straight */
function butte(seed: number, slim: number, long: number, around: number, up: number): THREE.BufferGeometry {
  const position: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= up; j++) {
    const t = j / up;
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * Math.PI * 2;
      const cx = Math.cos(a);
      const cz = Math.sin(a);
      /* the outline: bays and corners, the same all the way up the cliff */
      const bays = 0.74 + (fbm(cx * 1.7 + 9, cz * 1.7 + 9, 3, seed) - 0.5) * 0.75;
      const flutes = (fbm(cx * 9 + 30, cz * 9 + 30, 3, seed + 1) - 0.5) * 0.20;
      let r: number;
      let y: number;
      if (t < 0.30) {
        /* the slope of rubble at its foot */
        const k = t / 0.30;
        y = k * k * 0.16 + k * 0.20;
        r = bays + flutes * k + (1 - k) ** 1.5 * 0.62 + (fbm(cx * 5 + 50, cz * 5 + k * 2, 3, seed + 2) - 0.5) * 0.14 * (1 - k);
      } else if (t < 0.88) {
        /* the cliff, with ledges */
        const k = (t - 0.30) / 0.58;
        y = 0.36 + k * 0.62;
        const ledge = Math.floor(k * 4.0 + noise(cx * 2 + 5, cz * 2 + 5, seed + 3) * 0.8);
        r = bays + flutes * (1 - k * 0.3) - ledge * 0.018 * slim - k * 0.05 + (noise(cx * 14 + 60, k * 9 + cz * 14, seed + 4) - 0.5) * 0.035;
      } else {
        const k = (t - 0.88) / 0.12;
        y = 0.98 + smooth(k, 0, 0.6) * 0.02 + (fbm(cx * k * 3 + 80, cz * k * 3 + 80, 2, seed + 5) - 0.5) * 0.03 * smooth(k, 0.1, 0.5);
        r = (bays + flutes * 0.7 - 0.05 - 0.018 * 4 * slim) * (1 - k);
      }
      position.push(cx * r * long, y, (cz * r) / long);
    }
  }
  for (let j = 0; j < up; j++)
    for (let i = 0; i < around; i++) {
      const a = j * (around + 1) + i;
      index.push(a, a + around + 1, a + 1, a + 1, a + around + 1, a + around + 2);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  /* no seam where it closes */
  const n = g.getAttribute('normal');
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  for (let j = 0; j <= up; j++) {
    const a = j * (around + 1);
    v.fromBufferAttribute(n, a).add(w.fromBufferAttribute(n, a + around)).normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(a + around, v.x, v.y, v.z);
  }
  return g;
}

export class Buttes {
  readonly group = new THREE.Group();
  private readonly made: { dispose(): void }[] = [];

  constructor(shadow: StillShadow, pictures: { noise: THREE.Texture; asphalt: THREE.Texture }) {
    const material = inTheLight(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), shadow, 'butte', {
      cheap: true,
      uniforms: { v2Noise: { value: pictures.noise }, v2Stones: { value: pictures.asphalt } },
      vertexHead: 'varying float v2Tall;\nvarying vec2 v2Own;',
      vertex: 'v2Tall = position.y; v2Own = instanceMatrix[3].xz;',
      head: `uniform sampler2D v2Noise, v2Stones;\nvarying float v2Tall;\nvarying vec2 v2Own;\n${desertGlsl}`,
      surface: /* glsl */ `
        float far = length(v2World - cameraPosition);
        float across = v2World.x * v2Up.z - v2World.z * v2Up.x;
        float steep = 1.0 - smoothstep(0.35, 0.75, v2Up.y);
        vec4 broad = texture2D(v2Noise, vec2(across, v2World.y) / 170.0);
        vec4 near = texture2D(v2Noise, vec2(v2World.x + v2World.z, v2World.y * 1.3) / 37.0);
        /* the layers, a little bent; streaks of dark varnish running down */
        vec3 rock = v2Layers(v2World.y * 0.40 + texture2D(v2Noise, v2World.xz / 1500.0).r * 40.0 + near.r * 1.6 + dot(v2Own, vec2(0.013, 0.021)), 1.0);
        float streaks = texture2D(v2Noise, vec2(v2World.y / 900.0, (v2World.x - v2World.z) / 60.0)).a;
        rock *= mix(1.0, 0.52, smoothstep(0.50, 0.78, streaks) * smoothstep(0.35, 0.55, v2Tall));
        rock *= 0.74 + near.g * 0.30 + broad.g * 0.22;
        /* upright cracks */
        float crack = texture2D(v2Noise, vec2(v2World.y / 700.0, across / 95.0)).a;
        rock *= 1.0 - 0.42 * smoothstep(0.42, 0.28, crack);
        float rough; vec2 bend;
        vec3 sand = v2Sand(v2World.xz, far, rough, bend);
        sand = mix(sand, v2Layers(v2World.y * 0.4, 0.4), 0.45) * (0.82 + near.r * 0.3);
        diffuseColor.rgb = mix(sand, rock, steep);
        roughnessFactor = 0.92;
        /* cracks and blocks */
        vec2 e = vec2(1.0 / 256.0, 0.0);
        vec2 q = vec2(v2World.x + v2World.z, v2World.y * 0.7) / 90.0;
        float dx = texture2D(v2Noise, q + e.xy).g - texture2D(v2Noise, q - e.xy).g;
        float dy = texture2D(v2Noise, q + e.yx).g - texture2D(v2Noise, q - e.yx).g;
        vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), v2Up) + 1e-4);
        vec3 wn = normalize(v2Up - (side * dx + vec3(0.0, dy, 0.0)) * 5.0 * steep * (1.0 - smoothstep(1500.0, 4500.0, far) * 0.7));
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
        /* less of the sky in the clefts and by the ground */
        v2Sky *= 0.62 + 0.38 * smoothstep(0.0, 0.7, v2Tall) - 0.22 * steep * smoothstep(0.55, 0.35, broad.g);
      `,
    });
    this.made.push(material);
    /* [slim, long] of the four shapes: broad, tower, long table, small */
    const shapes = [
      [1.0, 1.15],
      [1.6, 0.92],
      [0.7, 1.45],
      [1.3, 1.0],
    ];
    const near: number[][][] = [[], [], [], []];
    for (const [x, z, wide, tall, shape, turn] of BUTTES) near[shape].push([x, z, wide, tall, turn]);
    const far: number[][][] = [[], [], [], []];
    const next = random(77);
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2 + (next() - 0.5) * 0.12;
      const r = 2500 + next() * 4300;
      const shape = [0, 1, 2, 2, 0, 3][Math.floor(next() * 6)];
      far[shape].push([MIDDLE[0] + Math.cos(a) * r, MIDDLE[1] + Math.sin(a) * r, (170 + next() * 420) * (shape === 1 ? 0.55 : 1), 150 + next() * 300 + r * 0.03, next() * 6.28]);
    }
    const matrix = new THREE.Matrix4();
    const turned = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const stand = (list: number[][], geometry: THREE.BufferGeometry) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach(([x, z, wide, tall, turn], i) => {
        matrix.compose(new THREE.Vector3(x, plainHeight(x, z) - 3 - tall * 0.01, z), turned.setFromAxisAngle(up, turn), new THREE.Vector3(wide, tall, wide));
        mesh.setMatrixAt(i, matrix);
      });
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      this.made.push(geometry, mesh);
    };
    shapes.forEach(([slim, long], k) => {
      stand(near[k], butte(400 + k * 10, slim, long, 288, 72));
      stand(far[k], butte(500 + k * 10, slim, long, 96, 30));
    });
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
