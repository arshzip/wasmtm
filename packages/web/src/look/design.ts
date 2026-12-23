/* What a folder in maps/ gives (its index.ts, by default), and what it gets. */
import type * as THREE from 'three';
import type { Sky, StillShadow } from './light';
import type { Place } from './place';
import type { Part, Role } from './roles';

export interface LookOptions {
  /* the sun's shadow map, across (texels) */
  shadow: number;
  /* the sky's cube map, each side */
  sky: number;
  /* trees, against the usual number */
  trees: number;
  /* what the water reflects, across (0: the sky only) */
  mirror: number;
  /* what the car's paint reflects where it drives, across (0: what was round the start), and how many frames each of its six sides takes */
  around: number;
  aroundEvery: number;
  /* the author's run, where the car was every tenth of a second (x, y, z): the way the arrows point (way.ts) */
  path?: Float32Array;
}

/** What is there before the map's own things. */
export interface Base {
  renderer: THREE.WebGLRenderer;
  sky: Sky;
  /* its shadows are drawn once build() is done */
  shadow: StillShadow;
  pictures: { noise: THREE.Texture; asphalt: THREE.Texture; ripples: THREE.Texture };
  options: LookOptions;
  /* lets the page draw between the steps */
  rest: () => Promise<void>;
}

/** The map's own things. */
export interface World {
  /* what stands still and throws a shadow; and all else */
  still: THREE.Object3D;
  others: THREE.Object3D[];
  update(seconds: number): void;
  /** Draws what the water reflects, if there is any. */
  reflect?(scene: THREE.Scene, camera: THREE.PerspectiveCamera, hidden: THREE.Object3D[]): void;
  dispose(): void;
}

export interface MapDesign {
  place: Place;
  /** What a piece of the original is called in the kit, by its picture (nameOf) and where it stands; null: not in it. Without this: stadium.ts. */
  role?(picture: string, box: () => THREE.Box3): { role: Role; word?: number } | null;
  build(base: Base, parts: Part[]): Promise<World>;
}
