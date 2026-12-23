/*
 * What the browser tests ask of the scene (window.__wasmtm, main.ts): what is
 * drawn somewhere, how the car stands on the ground.
 */
import * as THREE from 'three';

import type { LoadedMap } from './map-loader';

export function sceneHooks(current: () => LoadedMap | null, state: { pos: THREE.Vector3; up: THREE.Vector3 }, camera: THREE.Camera) {
  return {
    /* the car model's lowest point below its origin (its tyres) */
    carBottom: () => {
      if (!current()) return null;
      const car = current()!.scene.car;
      const inv = car.matrixWorld.clone().invert();
      let min = Infinity;
      const v = new THREE.Vector3();
      car.updateMatrixWorld(true);
      car.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const pos = m.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i += 3) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
          min = Math.min(min, v.y);
        }
      });
      return min;
    },
    /* the visible ground below the car (the track's meshes, not the collision) */
    visualGround: () => {
      if (!current()) return null;
      const from = state.pos.clone().addScaledVector(state.up, 1.5);
      const ray = new THREE.Raycaster(from, state.up.clone().negate(), 0, 8);
      const hit = ray.intersectObject(current()!.scene.track, true)[0];
      return hit ? { distanceBelowCar: hit.distance - 1.5, object: hit.object.name } : null;
    },
    shadow: () => {
      const m = current()?.shadow?.mesh;
      if (!m) return null;
      m.geometry.computeBoundingBox();
      const b = m.geometry.boundingBox!;
      return { visible: m.visible, pos: m.position.toArray(), car: state.pos.toArray(), box: [b.min.toArray(), b.max.toArray()],
        wheels: current()!.scene.wheels.map((w) => w.rollingPivot.toArray()) };
    },
    /* what is drawn at the window's pixel (x, y): the nearest visible surface */
    pick: (x: number, y: number) => {
      if (!current()) return null;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((x / window.innerWidth) * 2 - 1, 1 - (y / window.innerHeight) * 2), camera);
      const hit = ray
        .intersectObjects([current()!.scene.track, current()!.scene.car], true)
        .find((h) => ((h.object as THREE.Mesh).material as THREE.Material).visible && h.object.visible);
      if (!hit) return null;
      const mesh = hit.object as THREE.Mesh;
      const material = mesh.material as THREE.Material & { lightMap?: THREE.Texture | null; map?: THREE.Texture | null };
      const visual = mesh.userData.visual as { name: string; textures: { sampler: string; file: string; texcoord: number }[]; lightmapUv: number; drawFlags: number } | undefined;
      const uv1 = mesh.geometry.getAttribute('uv1');
      return {
        distance: hit.distance,
        type: material.type,
        name: visual?.name,
        samplers: visual?.textures.map((t) => `${t.sampler}:${t.file.split(/[\\/]/).pop()}@${t.texcoord}`),
        lightmapUv: visual?.lightmapUv,
        drawFlags: visual?.drawFlags,
        light: (mesh.userData.textures as { light: string | null } | undefined)?.light ?? null,
        uv1: hit.face && uv1 ? [uv1.getX(hit.face.a), uv1.getY(hit.face.a)] : null,
        /* the mean of the base and light pictures (0..255, as stored) */
        means: [material.map, material.lightMap].map((t) => {
          const data = (t?.image as { data?: Uint8Array } | undefined)?.data;
          if (!data) return null;
          const m = [0, 0, 0];
          const step = Math.max(4, Math.floor(data.length / 4 / 4096) * 4);
          let n = 0;
          for (let i = 0; i < data.length; i += step, n++) for (let c = 0; c < 3; c++) m[c] += data[i + c];
          return m.map((v) => Math.round(v / Math.max(1, n)));
        }),
        normal: hit.face?.normal.toArray(),
      };
    },
  };
}
