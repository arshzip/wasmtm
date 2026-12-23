/* Houses. */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from '../../light';
import { random } from '../../noise';
import { wallsGlsl } from './walls';

/** Houses at [x, y, z, turn], as one. `lit`: how bright their windows are. */
export function houses(shadow: StillShadow, environment: THREE.Texture, made: { dispose(): void }[], places: [number, number, number, number][], walls: number[], roofs: number[], lit: number): THREE.Mesh {
  const next = random(places.length + 5);
  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  /* along the wall from its middle and up from its foot (m), half its width, and what it is: 0 plain, 1 with windows, 2 with a door too, 3 a roof */
  const face: number[] = [];
  const [ab, ac, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const p = new THREE.Vector3();
  for (const [x, y, z, turn] of places) {
    const [w, l, h, rise] = [6.4 + next() * 2.6, 9 + next() * 5, next() < 0.5 ? 3.1 : 5.7, 2.6 + next() * 1.6];
    const wall = new THREE.Color(walls[Math.floor(next() * walls.length)]);
    const tiles = new THREE.Color(roofs[Math.floor(next() * roofs.length)]);
    const wood = new THREE.Color(0x4a3a2e);
    const stone = new THREE.Color(0x8b8378);
    const [co, si] = [Math.cos(turn), Math.sin(turn)];
    /* corners in the house's own metres, round it to the left as seen from outside; u, v: as in `face` */
    const put = (c: THREE.Color, corners: number[][], uv: number[][], half: number, kind: number) => {
      for (let k = 1; k + 1 < corners.length; k++) {
        const [a, b, d] = [corners[0], corners[k], corners[k + 1]];
        ab.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        ac.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
        n.crossVectors(ab, ac).normalize();
        for (const j of [0, k, k + 1]) {
          p.fromArray(corners[j]);
          position.push(x + p.x * co + p.z * si, y + p.y, z - p.x * si + p.z * co);
          normal.push(n.x * co + n.z * si, n.y, -n.x * si + n.z * co);
          color.push(c.r, c.g, c.b);
          face.push(uv[j][0], uv[j][1], half, kind);
        }
      }
    };
    const none = [[0, 0], [0, 0], [0, 0], [0, 0]];
    const box = (c: THREE.Color, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => {
      const [x0, x1, y0, y1, z0, z1] = [cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, cz - sz / 2, cz + sz / 2];
      put(c, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], none, 0, 0);
      put(c, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], none, 0, 0);
      put(c, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], none, 0, 0);
      put(c, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], none, 0, 0);
      put(c, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], none, 0, 0);
      put(c, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], none, 0, 0);
    };
    const [a, b] = [w / 2, l / 2];
    const foot = -1.6;
    const flat = (half: number) => [[-half, foot], [half, foot], [half, h], [-half, h]];
    /* the long sides, one with the door; the ends, up into the gable */
    put(wall, [[a, foot, b], [a, foot, -b], [a, h, -b], [a, h, b]], flat(b), b, 2);
    put(wall, [[-a, foot, -b], [-a, foot, b], [-a, h, b], [-a, h, -b]], flat(b), b, 1);
    for (const s of [1, -1]) put(wall, [[-a * s, foot, b * s], [a * s, foot, b * s], [a * s, h, b * s], [0, h + rise, b * s], [-a * s, h, b * s]], [[-a, foot], [a, foot], [a, h], [0, h + rise], [-a, h]], a, 1);
    /* the foot, of stone */
    box(stone, 0, -0.55, 0, w + 0.16, 2.0, l + 0.16);
    /* the roof: two slopes with some thickness, out over the walls */
    const [over, end, thick] = [0.55, 0.45, 0.20];
    const slope = rise / a;
    const low = h - over * slope;
    const long = Math.hypot(a + over, rise + over * slope);
    for (const s of [1, -1]) {
      const [x1, z1] = [(a + over) * s, (b + end) * s];
      const q = [[x1, low + thick, z1], [x1, low + thick, -z1], [0, h + rise + thick, -z1], [0, h + rise + thick, z1]];
      put(tiles, q, [[-b, 0], [b, 0], [b, long], [-b, long]], b, 3);
      /* its lower edge, its underside, its ends */
      put(wood, [[x1, low, z1], [x1, low, -z1], [x1, low + thick, -z1], [x1, low + thick, z1]], none, 0, 0);
      put(wood, [[0, h + rise, z1], [0, h + rise, -z1], [x1, low, -z1], [x1, low, z1]], none, 0, 0);
      for (const e of [1, -1]) {
        const ze = (b + end) * e;
        const board = [[x1, low, ze], [x1, low + thick, ze], [0, h + rise + thick, ze], [0, h + rise, ze]];
        put(wood, s * e > 0 ? board : board.reverse(), none, 0, 0);
      }
    }
    /* a chimney, and a roof on posts before the door */
    const cz = l * (0.18 + next() * 0.12);
    box(stone, w * 0.2, h + rise * 0.72, cz, 0.85, rise * 0.9 + 0.8, 0.85);
    box(wood, w * 0.2, h + rise * 1.17 + 0.44, cz, 1.05, 0.14, 1.05);
    put(tiles, [[a + 1.5, 2.35, 1.1], [a + 1.5, 2.35, -1.1], [a, 2.85, -1.1], [a, 2.85, 1.1]], none, 0, 0);
    put(wood, [[a, 2.75, 1.1], [a, 2.75, -1.1], [a + 1.5, 2.25, -1.1], [a + 1.5, 2.25, 1.1]], none, 0, 0);
    for (const s of [1, -1]) box(wood, a + 1.4, 0.9, s, 0.13, 2.8, 0.13);
  }
  const all = new THREE.BufferGeometry();
  all.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  all.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  all.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  all.setAttribute('face', new THREE.Float32BufferAttribute(face, 4));
  const material = inTheLight(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, envMap: environment }), shadow, 'houses', {
    vertexHead: 'attribute vec4 face;\nvarying vec4 v2Face;',
    vertex: 'v2Face = face;',
    head: `varying vec4 v2Face;\n${wallsGlsl}`,
    surface: /* glsl */ `
      float kind = floor(v2Face.w + 0.5);
      vec2 e = fwidth(v2Face.xy);
      float near2 = 1.0 - smoothstep(0.10, 0.35, max(e.x, e.y));
      if (kind > 2.5) {
        /* rows of tiles, each over the one below and none quite the next one's colour */
        vec2 t = v2Face.xy / vec2(0.30, 0.38);
        t.x += 0.5 * mod(floor(t.y), 2.0);
        diffuseColor.rgb *= 0.86 + 0.28 * v2Chance(floor(t)) * near2;
        diffuseColor.rgb *= 1.0 - near2 * (0.45 * smoothstep(0.80, 1.0, fract(t.y)) + 0.18 * smoothstep(0.34, 0.5, abs(fract(t.x) - 0.5)));
      } else if (kind > 0.5) {
        vec3 wall = diffuseColor.rgb * (0.92 + 0.10 * v2Chance(floor(v2Face.xy * 5.0)) * near2);
        /* as many windows as fit between the corners, a storey each 2.7 m */
        float many = max(1.0, floor((v2Face.z * 2.0 - 0.8) / 2.5));
        vec2 cell = vec2((v2Face.z * 2.0 - 0.6) / many, 2.7);
        vec2 at = vec2((v2Face.x + v2Face.z - 0.3) / cell.x, v2Face.y / cell.y);
        vec2 w = fwidth(at);
        vec3 side = normalize(vec3(v2Up.z, 0.0, -v2Up.x));
        vec3 look = vec3(dot(v2Ray, side), v2Ray.y, -dot(v2Ray, v2Up));
        float half2 = 0.52 / cell.x;
        float there = step(0.0, at.x) * step(at.x, many) * step(0.0, at.y) * step(abs(v2Face.x), v2Face.z - 0.6);
        bool door = kind > 1.5 && abs(v2Face.x) < 0.75 && v2Face.y < 2.2;
        if (kind > 1.5 && at.y < 1.0 && abs(v2Face.x) < 0.75 + half2 * cell.x) there = 0.0;
        V2Window o = v2Window(at, w, cell, vec4(0.5 - half2, 0.34, 0.5 + half2, 0.80), vec2(2.0, 2.0), 0.16, look, v2Chance(floor(v2World.xz / 40.0)), 0.55);
        o.hole *= there; o.glass *= there;
        vec2 f = fract(at);
        vec2 b = w * 0.6 + 1e-4;
        /* a white surround, and shutters laid back beside it */
        float around = v2Box(f, vec4(0.5 - half2 * 1.18, 0.31, 0.5 + half2 * 1.18, 0.83), b) * there;
        float leaves = v2Box(vec2(abs(f.x - 0.5), f.y), vec4(half2 * 1.22, 0.33, half2 * 2.1, 0.81), b) * there;
        vec3 paint = v2Chance(floor(v2World.xz / 40.0) + 2.0) < 0.5 ? vec3(0.10, 0.19, 0.16) : vec3(0.22, 0.09, 0.06);
        vec3 c = mix(wall, paint * (0.8 + 0.3 * step(0.5, fract(v2Face.y * 9.0)) * near2), leaves);
        c = mix(c, vec3(0.72, 0.70, 0.66), around);
        c = mix(c, vec3(0.55, 0.53, 0.50) * o.side, o.hole);
        c = mix(c, vec3(0.012, 0.016, 0.022) + o.room * (1.0 - o.lit) * 0.4, o.glass);
        /* the shade of the eaves */
        c *= 1.0 - 0.35 * smoothstep(0.7, 0.0, abs(v2Face.y - (v2Face.y > 4.0 ? 5.7 : 3.1))) * step(abs(v2Face.x), v2Face.z) * step(kind, 2.5) * near2 * 0.6;
        if (door) c = abs(v2Face.x) > 0.62 || v2Face.y > 2.07 ? vec3(0.72, 0.70, 0.66) : paint * (0.8 + 0.4 * step(0.12, abs(fract(v2Face.x * 2.4) - 0.5)));
        diffuseColor.rgb = c;
        if (!door) v2Glow += vec3(1.0, 0.58, 0.24) * o.room * o.lit * o.glass * ${(lit * 1.6).toFixed(2)} + v2InGlass(v2Ray, v2Up, o.id) * o.glass;
      }
    `,
  });
  made.push(all, material);
  const mesh = new THREE.Mesh(all, material);
  mesh.name = 'houses';
  mesh.frustumCulled = false;
  return mesh;
}
