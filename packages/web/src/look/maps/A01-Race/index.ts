/*
 * A01-Race: an evening in the mountains, over a lake. Asphalt with painted
 * lines, glass walls with running lights, white steel; a valley with woods, a
 * village and balloons.
 */
import * as THREE from 'three';
import { Mirror } from '../../mirror';
import type { MapDesign } from '../../design';
import type { Role } from '../../roles';
import { Balloons } from './balloons';
import { GROUND, Land } from './land';
import { place } from './place';
import { Track } from './track';
import { Trees } from './trees';
import { Village } from './village';

const ROLES: Record<string, Role> = {
  stadiumplatformd: 'road',
  stadiumroadd: 'road',
  stadiumroadgridd: 'road',
  stadiumroadraced: 'road',
  stadiumroadcircuitborderd: 'kerb',
  stadiumroadborderd: 'rail',
  racead8x1a: 'wall',
  racead8x1b: 'sign',
  racead8x1c: 'sign',
  stadiumcircuitd: 'hull',
  stadiumcircuitlogod: 'strip',
  stadiumroaddetailsd: 'metal',
  stadiumstructurealphad: 'pillar',
  stadiumpillard: 'pillar',
  stadiumracesignsrubberd: 'arch',
  stadiumcontrolinteriord: 'pod',
  stadiumcontrolglassd: 'glass',
  stadiumpubnvidiaworldcup: 'screen',
  stadiumfabricd: 'cloth',
  stadiumsculptd: 'statue',
};

const a01: MapDesign = {
  place,
  role(picture, box) {
    const role = ROLES[picture];
    /* (no stadium, grass or adverts) */
    if (!role) return null;
    if (role === 'wall') {
      /* the start's sign has the walls' picture */
      const { min, max } = box();
      if (min.x > 180 && max.x < 196) return { role: 'sign', word: 0 };
    }
    return role === 'sign' ? { role, word: picture === 'racead8x1b' ? 1 : 2 } : { role };
  },
  async build({ renderer, sky, shadow, pictures, options, rest }, parts) {
    const track = new Track(parts, shadow, sky.environment, pictures, renderer.extensions.has('OES_texture_float_linear'));
    await rest();
    const land = new Land(shadow, sky.cube, pictures);
    await rest();
    const trees = new Trees(land, shadow, options.trees);
    await rest();
    const balloons = new Balloons(shadow, sky.environment);
    const village = new Village(shadow, sky.environment);
    const still = new THREE.Group();
    still.add(track.group, trees.group, village.still);
    const mirror = options.mirror > 0 ? new Mirror(GROUND, options.mirror) : null;
    return {
      still,
      others: [land.mesh, balloons.group, village.boats],
      update(seconds) {
        track.update(seconds);
        land.clock.value = seconds % 3600;
        balloons.update(seconds);
        village.update(seconds);
      },
      reflect(scene, camera, hidden) {
        if (!mirror) return;
        const there = [sky.dome, trees.near, ...hidden].filter((o) => o.visible);
        for (const o of there) o.visible = false;
        /* not while it is drawn into */
        land.mirror.v2MirrorOn.value = 0;
        land.mirror.v2Mirror.value = null;
        mirror.draw(renderer, scene, camera, land.mirror.v2MirrorMatrix.value);
        land.mirror.v2Mirror.value = mirror.target.texture;
        land.mirror.v2MirrorOn.value = 1;
        for (const o of there) o.visible = true;
      },
      dispose() {
        mirror?.dispose();
        for (const thing of [track, land, trees, balloons, village]) thing.dispose();
      },
    };
  },
};

export default a01;
