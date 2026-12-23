/* Life in the valley: a village by the lake, boats on it, and the cables that hold the lamp panels. */
import * as THREE from 'three';
import { GROUND, water } from './land';
import { land, panels } from './layout';
import { inTheLight, type StillShadow } from '../../light';
import { random } from '../../noise';

/* triangles with a colour each; flat faces */
class Shape {
  private readonly position: number[] = [];
  private readonly color: number[] = [];
  /* windows: across and up the wall (m), or far away where there are none */
  private readonly wall: number[] = [];

  quad(a: number[], b: number[], c: number[], d: number[], color: THREE.Color, wide = 0): this {
    const up = d[1] - a[1];
    const uv = wide ? [[0, a[1]], [wide, a[1]], [wide, a[1] + up], [0, a[1] + up]] : [[-9, -9], [-9, -9], [-9, -9], [-9, -9]];
    const p = [a, b, c, d];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.position.push(...p[i]);
      this.color.push(color.r, color.g, color.b);
      this.wall.push(...uv[i]);
    }
    return this;
  }

  triangle(a: number[], b: number[], c: number[], color: THREE.Color): this {
    for (const p of [a, b, c]) {
      this.position.push(...p);
      this.color.push(color.r, color.g, color.b);
      this.wall.push(-9, -9);
    }
    return this;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('wall', new THREE.Float32BufferAttribute(this.wall, 2));
    g.computeVertexNormals();
    return g;
  }
}

/* a house: plaster below, timber above, a wide roof */
function house(w: number, l: number, floor: number, top: number, roof: number): Shape {
  const s = new Shape();
  const plaster = new THREE.Color(0.72, 0.66, 0.56);
  const timber = new THREE.Color(0.17, 0.085, 0.040);
  const tiles = new THREE.Color(0.20, 0.070, 0.045);
  const x = w / 2;
  const z = l / 2;
  for (const [y0, y1, color] of [
    [-1, floor, plaster],
    [floor, top, timber],
  ] as const) {
    s.quad([-x, y0, z], [x, y0, z], [x, y1, z], [-x, y1, z], color, w);
    s.quad([x, y0, -z], [-x, y0, -z], [-x, y1, -z], [x, y1, -z], color, w);
    s.quad([x, y0, z], [x, y0, -z], [x, y1, -z], [x, y1, z], color, l);
    s.quad([-x, y0, -z], [-x, y0, z], [-x, y1, z], [-x, y1, -z], color, l);
  }
  const over = 1.1;
  const slope = (roof - top) / x;
  const low = top - over * slope;
  s.triangle([-x, top, z], [x, top, z], [0, roof, z], timber);
  s.triangle([x, top, -z], [-x, top, -z], [0, roof, -z], timber);
  for (const t of [0, 0.22]) {
    s.quad([x + over, low + t, z + over], [x + over, low + t, -z - over], [0, roof + t, -z - over], [0, roof + t, z + over], tiles);
    s.quad([-x - over, low + t, -z - over], [-x - over, low + t, z + over], [0, roof + t, z + over], [0, roof + t, -z - over], tiles);
  }
  return s;
}

function church(): Shape {
  const s = house(8, 17, 5.2, 5.4, 10.5);
  const plaster = new THREE.Color(0.78, 0.73, 0.64);
  const copper = new THREE.Color(0.10, 0.22, 0.18);
  const h = 19;
  const r = 2.3;
  const z0 = 8;
  const corner = [[-r, z0 + 2 * r], [r, z0 + 2 * r], [r, z0], [-r, z0]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corner[i];
    const [bx, bz] = corner[(i + 1) % 4];
    s.quad([ax, -1, az], [bx, -1, bz], [bx, h, bz], [ax, h, az], plaster, 2 * r);
    s.triangle([ax * 1.12, h, z0 + r + (az - z0 - r) * 1.12], [bx * 1.12, h, z0 + r + (bz - z0 - r) * 1.12], [0, h + 11, z0 + r], copper);
  }
  return s;
}

function boat(): Shape {
  const s = new Shape();
  const hull = new THREE.Color(0.80, 0.78, 0.74);
  const sail = new THREE.Color(0.92, 0.88, 0.80);
  const deck = new THREE.Color(0.30, 0.17, 0.08);
  for (const side of [-1, 1]) {
    s.triangle([0, 0.75, 4], [side * 1.2, 0.65, 0], [0, -0.2, 2.5], hull);
    s.quad([0, -0.3, 2.5], [side * 1.2, 0.65, 0], [side * 0.95, 0.65, -3.6], [0, -0.3, -3.6], hull);
  }
  s.triangle([0, 0.7, 4], [1.2, 0.62, 0], [-1.2, 0.62, 0], deck).quad([-1.2, 0.62, 0], [1.2, 0.62, 0], [0.95, 0.62, -3.6], [-0.95, 0.62, -3.6], deck);
  s.triangle([0, 1.4, 0.7], [0.75, 1.5, -3.5], [0, 11, 0.6], sail).triangle([0, 1.0, 3.8], [0.35, 1.2, 0.9], [0, 9, 0.7], sail);
  s.quad([-0.06, 0.6, 0.7], [0.06, 0.6, 0.7], [0.05, 11.4, 0.7], [-0.05, 11.4, 0.7], hull);
  return s;
}

export class Village {
  /* what throws a shadow on the land */
  readonly still = new THREE.Group();
  readonly boats = new THREE.Group();
  private readonly made: { dispose(): void }[] = [];

  constructor(shadow: StillShadow, environment: THREE.Texture) {
    const next = random(21);
    const { village } = land;
    const material = inTheLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, envMap: environment }), shadow, 'houses', {
      vertexHead: 'attribute vec2 wall;\nvarying vec2 v2Wall;\nvarying float v2House;',
      vertex: 'v2Wall = wall; v2House = fract(dot(instanceMatrix[3].xz, vec2(0.317, 0.731)));',
      head: 'varying vec2 v2Wall;\nvarying float v2House;',
      surface: /* glsl */ `
        if (v2Wall.x > -1.0) {
          vec2 cell = vec2(fract(v2Wall.x / 2.4), fract(v2Wall.y / 2.7));
          vec2 id = vec2(floor(v2Wall.x / 2.4), floor(v2Wall.y / 2.7));
          float pane = step(abs(cell.x - 0.5), 0.17) * step(abs(cell.y - 0.55), 0.21) * step(0.2, v2Wall.y);
          float lit = step(0.35, fract(sin(dot(id, vec2(12.9, 78.2)) + v2House * 91.0) * 4375.5));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), pane);
          v2Glow += vec3(2.6, 1.35, 0.45) * pane * lit;
        }
      `,
    });
    this.made.push(material);
    const place = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const put = (shape: Shape, where: [number, number, number, number][], group: THREE.Group) => {
      const geometry = shape.geometry();
      const mesh = new THREE.InstancedMesh(geometry, material, where.length);
      where.forEach(([x, z, angle, size], i) => mesh.setMatrixAt(i, place.compose(new THREE.Vector3(x, GROUND, z), turn.setFromAxisAngle(up, angle), new THREE.Vector3(size, size, size))));
      mesh.computeBoundingSphere();
      group.add(mesh);
      this.made.push(geometry, mesh);
    };
    const homes: [number, number, number, number][][] = [[], []];
    const taken: [number, number][] = [[village.x, village.z]];
    for (let tries = 0; tries < 900 && taken.length < 34; tries++) {
      const a = next() * Math.PI * 2;
      const r = 16 + Math.sqrt(next()) * 74;
      const x = village.x + Math.cos(a) * r * 1.25;
      const z = village.z + Math.sin(a) * r * 0.75;
      if (water(x, z) > -10 || taken.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 17)) continue;
      taken.push([x, z]);
      homes[next() < 0.55 ? 0 : 1].push([x, z, Math.round(next() * 4) * (Math.PI / 2) + 0.25 + (next() - 0.5) * 0.5, 0.95 + next() * 0.35]);
    }
    put(house(8, 10, 2.7, 5.4, 8.6), homes[0], this.still);
    put(house(9.6, 13, 2.7, 8.1, 11.8), homes[1], this.still);
    put(church(), [[village.x, village.z, 0.4, 1.15]], this.still);
    const sails: [number, number, number, number][] = [];
    for (const [x, z, a] of land.boats) if (water(x, z) > 12) sails.push([x, z, a, 1.25]);
    if (sails.length) put(boat(), sails, this.boats);

    /* cables: from the pylon to the panel, and on to the ground */
    const steel = inTheLight(new THREE.MeshStandardMaterial({ color: 0xd8d5cd, roughness: 0.4, metalness: 0.6, envMap: environment }), shadow, 'cable');
    const rod = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
    const cables = new THREE.InstancedMesh(rod, steel, panels.length * 2);
    panels.forEach(([x, z, px, pz], i) => {
      const panel = new THREE.Vector3(x, 168.5, z);
      const ends = [new THREE.Vector3(px, 206, pz), new THREE.Vector3(x + (x - px) * 1.25, GROUND, z)];
      ends.forEach((end, k) => {
        const along = end.clone().sub(panel);
        const length = along.length();
        place.compose(panel.clone().addScaledVector(along, 0.5), turn.setFromUnitVectors(up, along.normalize()), new THREE.Vector3(0.16, length, 0.16));
        cables.setMatrixAt(i * 2 + k, place);
      });
    });
    cables.computeBoundingSphere();
    this.still.add(cables);
    this.made.push(steel, rod, cables);
  }

  update(seconds: number): void {
    this.boats.position.set(Math.sin(seconds * 0.05) * 5, Math.sin(seconds * 0.8) * 0.06, Math.cos(seconds * 0.037) * 5);
  }

  dispose(): void {
    for (const thing of this.made) thing.dispose();
  }
}
