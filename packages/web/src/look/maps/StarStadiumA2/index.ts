/* StarStadiumA2: a dry island with white houses, in a blue sea, as the sun goes down. The track is the map's own, the rest is in scenery.ts; its colours are in theme.ts, its land in land.ts, its light in place.ts. */
import * as THREE from 'three';
import type { MapDesign } from '../../design';
import { Ground } from './ground';
import { place } from './place';
import { Scenery } from './scenery';
import { Track } from './track';

const map: MapDesign = {
  place,
  async build({ sky, shadow, pictures, options, rest }, parts) {
    const ground = new Ground(parts);
    /* the shadows reach as far as the track, and a little round it */
    shadow.box.copy(ground.box).expandByVector(new THREE.Vector3(25, 2, 25));
    await rest();
    const track = new Track(parts, shadow, sky.environment, pictures, options.path);
    await rest();
    const scenery = new Scenery(ground, shadow, sky.environment, pictures, options.trees, options.path);
    const still = new THREE.Group();
    still.add(track.group, scenery.still);
    return {
      still,
      others: scenery.others,
      update(seconds) {
        track.update(seconds);
        scenery.update(seconds);
      },
      dispose() {
        for (const thing of [ground, track, scenery]) thing.dispose();
      },
    };
  },
};

export default map;
