/* Puts the game in the place of the game's own track, sky and light. */
import * as THREE from 'three';
import type { MapScene } from '../scene';
import { buildGeometries, materialTextures } from '../visual-geometry';
import type { VisualSet } from '../visuals';
import { inTheLight } from './light';
import type { Look } from './index';
import { hasDesign, designOf } from './maps';
import { nameOf, type Part } from './roles';
import { stadiumRole } from './stadium';

/** The pieces a map (its name) shows, of the original's with these pictures. */
export async function partsFrom(map: string, pieces: { picture: string; geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }[]): Promise<Part[]> {
  const role = (hasDesign(map) ? (await designOf(map)).role : undefined) ?? stadiumRole;
  return pieces.flatMap(({ picture, geometry, matrix }) => {
    const is = role(nameOf(picture), () => {
      geometry.computeBoundingBox();
      return geometry.boundingBox!.clone().applyMatrix4(matrix);
    });
    return is ? [{ ...is, geometry, matrix }] : [];
  });
}

/** The same from the game's own. */
export async function partsOf(set: VisualSet, map: string): Promise<Part[]> {
  const textures = set.materials.map((m) => materialTextures(m, false));
  const wanted: VisualSet = { ...set, instances: set.instances.filter((i) => textures[i.material]?.base) };
  const numbers = new Map(wanted.instances.map((instance, i) => [instance, String(i)]));
  const all = buildGeometries(wanted, {
    uvs: (m) => textures[m].uvs,
    /* each piece by itself: what it is depends on where it stands */
    key: (instance) => numbers.get(instance)!,
  });
  return partsFrom(map, all.map(({ material, geometry }) => ({ picture: textures[material].base!, geometry, matrix: new THREE.Matrix4() })));
}

export function dress(map: MapScene, look: Look): void {
  const { dispose, sky, sunGlow } = map;
  map.track.add(look.group);
  map.sky = look.dome;
  map.sunGlow = null;
  map.sun.color.copy(look.sun.color);
  map.sun.intensity = look.sun.strength;
  map.sun.position.copy(look.sun.direction).multiplyScalar(1000);
  /* the car throws its long shadow on the road */
  const camera = map.sun.shadow.camera;
  camera.left = camera.bottom = -8;
  camera.right = camera.top = 8;
  camera.near = 1;
  camera.far = 90;
  map.sun.shadow.mapSize.set(2048, 2048);
  map.sun.shadow.bias = -0.0006;
  map.sun.shadow.normalBias = 0.035;
  map.sun.shadow.radius = 2.5;
  /* the sky's light comes with the reflections */
  map.ambient.color.setRGB(0.42, 0.44, 0.52);
  map.ambient.intensity = 0;
  map.fog = new THREE.Fog(0xc0a890, 1e6, 2e6);
  const done = new Set<THREE.Material>();
  map.car.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    /* the game's own car has the light in its materials already */
    if (!m?.isMeshStandardMaterial || done.has(m) || m.customProgramCacheKey().startsWith('v2-')) return;
    done.add(m);
    inTheLight(m, look.shadow, `car-${done.size}-${m.customProgramCacheKey()}`, {
      /* black rubber in so yellow a light looks olive green: dark things are
         dull, and the sun on them is nearly white */
      surface: /* glsl */ `
        float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float dark = 1.0 - smoothstep(0.08, 0.30, lum);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum * 1.35 + 0.010), dark);
        roughnessFactor = mix(roughnessFactor, 0.64, dark);
        metalnessFactor *= 1.0 - dark;
        v2Tint = mix(v2Tint, vec3(0.52, 0.76, 1.30), dark);
      `,
    });
  });
  map.dispose = () => {
    dispose();
    (sky.material as THREE.Material).dispose();
    if (sunGlow) sunGlow.clear();
    look.dispose();
  };
}
