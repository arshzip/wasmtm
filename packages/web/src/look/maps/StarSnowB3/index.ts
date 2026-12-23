/* StarSnowB3: mountains in snow, and their villages, under the northern lights. The shapes are the map's own; how each of its pictures looks here is in track.ts, its colours in theme.ts, its light in place.ts. */
import * as THREE from 'three';
import type { MapDesign } from '../../design';
import type { Part } from '../../roles';
import { place } from './place';
import { Foliage } from './foliage';
import { kindOf, TREES, Track } from './track';

/* not drawn: the original's own sky, and the shadows it painted under things */
const LEFT_OUT = /^(speedsky|shadowcaster|shadowskirt)$/;
/* where the shadows are sharp: what is driven on */
const DRIVEN = ['road', 'turbo', 'free', 'woodroad', 'woodturbo', 'woodfree', 'paving', 'tunnel'];

const map: MapDesign = {
  place,
  role: (picture) => (LEFT_OUT.test(picture) ? null : { role: picture }),
  async build({ sky, shadow, pictures, rest }, parts) {
    const box = new THREE.Box3();
    for (const part of parts) {
      if (!DRIVEN.includes(kindOf(part.role))) continue;
      part.geometry.computeBoundingBox();
      box.union(part.geometry.boundingBox!.clone().applyMatrix4(part.matrix));
    }
    shadow.box.copy(box).expandByVector(new THREE.Vector3(30, 20, 30));
    await rest();
    /* the land goes on beyond the map, as far as can be seen, a little below its lowest snow */
    let low = Infinity;
    for (const part of parts) {
      if (kindOf(part.role) !== 'snow') continue;
      part.geometry.computeBoundingBox();
      low = Math.min(low, part.geometry.boundingBox!.clone().applyMatrix4(part.matrix).min.y);
    }
    const beyond: Part[] = [];
    if (low < Infinity) {
      const middle = box.getCenter(new THREE.Vector3());
      const plane = new THREE.CircleGeometry(14000, 64).rotateX(-Math.PI / 2).translate(middle.x, low - 0.4, middle.z);
      beyond.push({ role: 'alpinesnow1', geometry: plane, matrix: new THREE.Matrix4() });
    }
    const track = new Track([...parts.filter((p) => !TREES.test(p.role)), ...beyond], shadow, sky.environment, pictures);
    await rest();
    const foliage = new Foliage(parts.filter((p) => TREES.test(p.role)), shadow);
    const still = new THREE.Group();
    still.add(track.group, foliage.group);
    return {
      still,
      others: [],
      update(seconds) {
        track.update(seconds);
      },
      dispose() {
        track.dispose();
        foliage.dispose();
      },
    };
  },
};

export default map;
