/*
 * Our own car on a map that is not designed: its materials in the light the
 * map's scene has (scene.ts), and its shadow on the ground, which the maps'
 * baked materials do not take from a light.
 */
import * as THREE from 'three';
import { CAR_AMBIENT, CAR_SUN, CarShadow } from '../scene';
import type { CarLight } from './car';

/** The same as inTheLight (light.ts) for what car.ts needs of it, without a map's sky, still shadow and haze. */
export const plainLight: CarLight = (material, key, extra = {}) => {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, extra.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${extra.vertexHead ?? ''}`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>\n${extra.vertex ?? ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${extra.head ?? ''}`)
      .replace(
        '#include <lights_physical_fragment>',
        `vec3 v2Glow = vec3(0.0);
        vec3 v2Tint = vec3(1.0);
        vec3 v2Up = inverseTransformDirection(normal, viewMatrix);
        float v2Direct = 1.0;
        float v2Sky = 1.0;
        ${extra.surface ?? ''}
        #include <lights_physical_fragment>`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse *= v2Sky * ${CAR_AMBIENT.toFixed(2)};
        reflectedLight.indirectSpecular *= v2Sky;
        reflectedLight.directDiffuse *= v2Direct * ${CAR_SUN.toFixed(2)};
        reflectedLight.directSpecular *= v2Direct * ${CAR_SUN.toFixed(2)};`,
      )
      .replace('#include <opaque_fragment>', 'outgoingLight += v2Glow;\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => `plain-${key}`;
  return material;
};

/* the shadow's picture: texels a metre, how far it goes past the car, how soft (m) */
const FINE = 40;
const ROUND = 0.5;
const SOFT = 0.09;

/** The car as it stands in `group`, seen from above, as its shadow. */
export function shadowOf(renderer: THREE.WebGLRenderer, group: THREE.Group): CarShadow {
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  const middle = box.getCenter(new THREE.Vector3());
  const [wide, long] = [size.x + ROUND * 2, size.z + ROUND * 2];
  const [w, h] = [Math.round(wide * FINE), Math.round(long * FINE)];
  const camera = new THREE.OrthographicCamera(-wide / 2, wide / 2, long / 2, -long / 2, 0.1, size.y + 2);
  /* the car's front at the top, its left to the left */
  camera.up.set(0, 0, 1);
  camera.position.set(middle.x, box.max.y + 1, middle.z);
  camera.lookAt(middle.x, box.min.y, middle.z);
  const black = new THREE.MeshBasicMaterial({ color: 0, side: THREE.DoubleSide });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xffffff);
  scene.overrideMaterial = black;
  const parent = group.parent;
  scene.add(group);
  const target = new THREE.WebGLRenderTarget(w, h);
  const before = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
  const seen = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(target, 0, 0, w, h, seen);
  renderer.setRenderTarget(before);
  scene.remove(group);
  parent?.add(group);
  target.dispose();
  black.dispose();
  /* softened: three box blurs */
  let from = Float32Array.from({ length: w * h }, (_, i) => seen[i * 4 + 1]);
  const r = Math.max(1, Math.round(SOFT * FINE));
  for (let pass = 0; pass < 6; pass++) {
    const to = new Float32Array(w * h);
    const [step, count, lines, stride] = pass % 2 ? [w, h, w, 1] : [1, w, h, w];
    for (let l = 0; l < lines; l++)
      for (let i = 0; i < count; i++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += from[l * stride + Math.min(count - 1, Math.max(0, i + k)) * step];
        to[l * stride + i * step] = sum / (2 * r + 1);
      }
    from = to;
  }
  const texture = new THREE.DataTexture(Uint8Array.from({ length: w * h * 4 }, (_, i) => from[i >> 2]), w, h);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return new CarShadow(texture, wide, long, middle);
}
