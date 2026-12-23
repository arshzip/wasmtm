/*
 * A map's look: what is seen is new, what is driven on is not. The
 * physics never learn of any of this: the map, the car and the time steps
 * are the game's, so the same inputs end the same way. What is here is for
 * all maps; each one's own things are in its folder in maps/.
 */
import * as THREE from 'three';
import type { PostSettings } from '../post';
import { makeSky, StillShadow } from './light';
import { designOf } from './maps';
import type { Place } from './place';
import { noisePictures } from './noise';
import type { LookOptions } from './design';
import type { Part } from './roles';

export { makeCar } from './car';
export { inTheLight } from './light';
export { plainLight, shadowOf } from './plain-light';
export { dress, partsFrom, partsOf } from './dress';
export { readKit, withShapes } from './kit';
export { OWN_SOUNDS, ownSound } from './sounds';
export type { LookOptions } from './design';

const unit = new THREE.Vector3(1, 1, 1);

/* the sun's light in the air: where there is air, and a sun that is not behind a closed sky */
const shaftsOf = ({ sky, haze }: Place): number => (Math.max(...sky.disk) > 5 && sky.cloud.from >= 0.4 ? 0.16 * Math.min(1, haze / 0.00015) : 0);

export interface Look {
  group: THREE.Group;
  dome: THREE.Mesh;
  environment: THREE.Texture;
  shadow: StillShadow;
  sun: { direction: THREE.Vector3; color: THREE.Color; strength: number };
  post: Partial<PostSettings>;
  /** `car`: where it is, and how it lies. */
  update(seconds: number, car: THREE.Object3D): void;
  /** Draws what the water reflects; before the frame, which it does not touch. `hidden`: not in it. */
  reflect(scene: THREE.Scene, camera: THREE.PerspectiveCamera, hidden: THREE.Object3D[]): void;
  /** After a lost graphics context: draws again what was drawn here. */
  restore(): void;
  dispose(): void;
}

/** `map`: its name. `rest`: lets the page draw between the steps. */
export async function buildLook(renderer: THREE.WebGLRenderer, map: string, parts: Part[], options: LookOptions, rest: () => Promise<void> = async () => undefined): Promise<Look> {
  const { place, build } = await designOf(map);
  const pictures = noisePictures();
  const sky = makeSky(renderer, options.sky, place);
  const shadow = new StillShadow(place);
  shadow.uniforms.v2DriftNoise.value = pictures.noise;
  await rest();
  const world = await build({ renderer, sky, shadow, pictures, options, rest }, parts);
  const group = new THREE.Group();
  group.add(world.still);
  world.still.updateMatrixWorld(true);
  shadow.draw(renderer, world.still, options.shadow);
  if (world.others.length) group.add(...world.others);
  /* what covers much and is mostly covered comes after what covers it: the land and the sea, then the sky (light.ts) */
  group.traverse((o) => {
    if (/^v2-(land|plain|sea)$/.test(o.name)) o.renderOrder = 5;
  });
  return {
    group,
    dome: sky.dome,
    environment: sky.environment,
    shadow,
    sun: { direction: shadow.sun, color: new THREE.Color(...place.sun.color), strength: place.sun.strength },
    /* no local exposure: it lifted every shadow, and the days looked washed out */
    post: { occlusion: 0.8, local: 0, shafts: shaftsOf(place), ...place.post },
    update(seconds, car) {
      shadow.uniforms.v2Car.value.compose(car.position, car.quaternion, unit).invert();
      shadow.uniforms.v2Time.value = seconds % 3600;
      /* the wind, 9 m a second */
      shadow.uniforms.v2Drift.value.set((seconds * 8) % 3400, (seconds * 4) % 3400);
      world.update(seconds);
    },
    reflect: (scene, camera, hidden) => world.reflect?.(scene, camera, hidden),
    restore() {
      sky.draw();
      shadow.draw(renderer, world.still, options.shadow);
    },
    dispose() {
      world.dispose();
      for (const thing of [shadow, sky]) thing.dispose();
    },
  };
}
