/*
 * Grass that stands. On the land round a track: tufts in a square that goes
 * with the camera, each at a place of its own in the world (the square wraps
 * round), so there is one drawing, nothing to do for it between frames, and
 * no more of it than is seen. They take the land's own colour where they
 * stand, bend in the wind and lie down under the car. And, for the fields the
 * original drew as pictures on upright cards, blades cut out of those.
 */
import * as THREE from 'three';
import { inTheLight, type StillShadow } from './light';
import { random } from './noise';
import { vec } from './place';

/* the square's side, how high a tuft is, how high above the land the camera may be before it is not worth drawing (m) */
const WIDE = 46;
const TALL = 0.17;
const HIGH = 28;
/* tufts at the usual quality, and blades in each */
const MANY = 13000;
const BLADES = 5;

export interface Land {
  /* its height (m), where there is none (255), and how far from its middle it is flat */
  level: number;
  hole: THREE.Texture;
  middle: [number, number];
  flat: number;
  /* its shader (terrain.ts): what it declares, and what gives `c`, the colour at `xz` */
  head: string;
  surface: string;
  uniforms: Record<string, THREE.IUniform>;
}

export function grassField(shadow: StillShadow, land: Land, many: number): { mesh: THREE.Mesh; dispose(): void } {
  const next = random(31);
  const geometry = new THREE.InstancedBufferGeometry();
  const position: number[] = [];
  for (let b = 0; b < BLADES; b++) {
    const a = (b / BLADES) * Math.PI * 2 + next();
    const [x, z] = [Math.cos(a) * 0.16 * next(), Math.sin(a) * 0.16 * next()];
    const [wx, wz] = [Math.cos(a + 1.3) * 0.013, Math.sin(a + 1.3) * 0.013];
    const [lx, lz] = [Math.cos(a) * (0.03 + next() * 0.09), Math.sin(a) * (0.03 + next() * 0.09)];
    const tall = 0.65 + next() * 0.5;
    position.push(x - wx, 0, z - wz, x + wx, 0, z + wz, x + lx, tall, z + lz);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const count = Math.round(MANY * Math.min(1.3, many));
  geometry.setAttribute('place', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, (_, i) => (i % 4 < 2 ? next() * WIDE : next())), 4));
  geometry.instanceCount = count;

  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      /* glsl */ `
      /* the square before the camera; each tuft where its place in it falls in the world */
      vec2 ahead = -vec2(viewMatrix[0].z, viewMatrix[2].z);
      vec2 middle = cameraPosition.xz + ahead / max(length(ahead), 0.2) * ${(WIDE * 0.3).toFixed(1)};
      vec2 root = place.xy + floor((middle - place.xy) / ${WIDE.toFixed(1)} + 0.5) * ${WIDE.toFixed(1)};
      vec2 off = abs(root - middle) / ${(WIDE / 2).toFixed(1)};
      float size = (0.55 + 0.75 * place.z) * (1.0 - smoothstep(0.72, 1.0, length(off)));
      vec2 inMap = root / 1024.0;
      if (all(greaterThan(inMap, vec2(0.0))) && all(lessThan(inMap, vec2(1.0))) && texture2D(v2GrassHole, inMap).r > 0.02) size = 0.0;
      if (length(root - ${vec(land.middle)}) > ${(land.flat - 6).toFixed(1)}) size = 0.0;
      /* it lies down under the car, and leans out from beside it */
      vec3 car = (v2Car * vec4(root.x, ${land.level.toFixed(2)}, root.y, 1.0)).xyz;
      float under = (1.0 - smoothstep(0.7, 1.5, abs(car.x))) * (1.0 - smoothstep(1.9, 3.0, abs(car.z))) * (1.0 - smoothstep(0.8, 1.6, abs(car.y)));
      float high = position.y * ${TALL.toFixed(2)} * size * (1.0 - 0.85 * under);
      float turn = place.w * 6.2831853;
      vec2 at = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xz * size * 1.6;
      float gust = sin(dot(root, vec2(0.11, 0.07)) + v2Time * 1.7) * 0.6 + sin(dot(root, vec2(-0.31, 0.43)) + v2Time * 3.1 + place.z * 4.0) * 0.4;
      at += vec2(0.8, 0.5) * (0.35 + gust * 0.5) * position.y * position.y * high;
      vec3 transformed = vec3(root.x + at.x, ${(land.level - 0.02).toFixed(2)} + high, root.y + at.y);
      if (size <= 0.0) transformed = vec3(0.0, -1e5, 0.0);
      v2Root = vec3(root, position.y);`,
    );
    /* from both sides lit as the land it stands on */
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);\nvec3 nonPerturbedNormal = normal;');
  };
  const sun = shadow.place.sun;
  inTheLight(material, shadow, 'grass', {
    cheap: true,
    uniforms: { ...land.uniforms, v2GrassHole: { value: land.hole } },
    vertexHead: 'attribute vec4 place;\nuniform sampler2D v2GrassHole;\nuniform mat4 v2Car;\nuniform float v2Time;\nvarying vec3 v2Root;',
    head: `${land.head}\nvarying vec3 v2Root;`,
    surface: /* glsl */ `
      vec2 xz = v2Root.xy;
      float far = length(v2World - cameraPosition);
      float out2 = length(xz - ${vec(land.middle)});
      vec2 bend = vec2(0.0);
      vec3 c;
      ${land.surface}
      /* where the land is green: not on sand, rock or snow */
      if (c.g < max(c.r, c.b) * 1.03) discard;
      diffuseColor.rgb = c * (0.86 + 0.52 * v2Root.z);
      v2Sky *= 0.8 + 0.2 * v2Root.z;
      vec3 away = normalize(v2World - cameraPosition);
      v2Glow += c * ${vec(sun.color.map((x, i) => x * sun.strength * [0.10, 0.12, 0.04][i]))} * pow(max(dot(away, v2Sun), 0.0), 3.0) * v2Direct * v2Root.z;
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'v2-blades';
  mesh.frustumCulled = false;
  /* from high up there is nothing of it to see */
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    geometry.instanceCount = camera.matrixWorld.elements[13] - land.level < HIGH ? count : 0;
  };
  return {
    mesh,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * `float v2Blades(vec2 at, float many)`: how much of a card is covered by blades; at: metres along it, and 0 at
 * its foot to 1 at its top; many: blades a metre. Needs `v2Hash`. Where they are too fine to see, as much cover all over.
 */
export const bladesGlsl = /* glsl */ `
  float v2Blades(vec2 at, float many) {
    float w = fwidth(at.x) * many;
    float cover = 0.0;
    for (int k = 0; k < 2; k++) {
      float x = at.x * many * (k == 0 ? 1.0 : 0.73) + float(k) * 0.41;
      vec2 own = vec2(floor(x), float(k) * 17.0 + 3.0);
      float r = v2Hash(own), l = v2Hash(own + 5.3);
      float top = 0.55 + 0.45 * r;
      float half2 = 0.42 * (1.0 - at.y / top);
      float d = abs(fract(x) - 0.5 - (l - 0.5) * 0.5 * at.y * at.y);
      cover = max(cover, at.y < top ? 1.0 - smoothstep(half2 - w * 0.6 - 0.01, half2 + w * 0.6, d) : 0.0);
    }
    return mix(cover, 0.8 * (1.0 - smoothstep(0.35, 0.95, at.y)), smoothstep(0.6, 1.6, w));
  }
`;
