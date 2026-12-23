/* StarDesertC1: a desert of red rock, its roads and its rusty towers, as the sun goes down. The shapes are the map's own; how each of its pictures looks here is in track.ts, its colours in theme.ts, its light in place.ts. */
import * as THREE from 'three';
import type { MapDesign } from '../../design';
import { place } from './place';
import { kindOf, Track } from './track';

/* not drawn: the original's own sky, and the shadows it painted under things */
const LEFT_OUT = /^(speedsky|shadowcaster|shadowskirt)$/;
/* where the shadows are sharp: what is driven on */
const DRIVEN = ['road', 'turbo', 'free', 'concrete', 'kerb', 'bridge', 'wood', 'grid'];

const map: MapDesign = {
  place,
  role: (picture) => (LEFT_OUT.test(picture) ? null : { role: picture }),
  async build({ sky, shadow, pictures, options, rest }, parts) {
    const box = new THREE.Box3();
    for (const part of parts) {
      if (!DRIVEN.includes(kindOf(part.role))) continue;
      part.geometry.computeBoundingBox();
      box.union(part.geometry.boundingBox!.clone().applyMatrix4(part.matrix));
    }
    shadow.box.copy(box).expandByVector(new THREE.Vector3(30, 20, 30));
    await rest();
    const track = new Track(parts, shadow, sky.environment, pictures, options.path);
    return {
      still: track.group,
      others: [],
      update(seconds) {
        track.update(seconds);
      },
      dispose() {
        track.dispose();
      },
    };
  },
};

export default map;
