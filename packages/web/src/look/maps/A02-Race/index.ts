/*
 * A02-Race: a desert of red rock in the morning. The dirt road and its hills
 * are packed earth and sandstone, the castle is a fort, the inflatable trees
 * are spires the wind has cut; beyond the fence are cacti, table mountains
 * and a train.
 */
import * as THREE from 'three';
import type { MapDesign } from '../../design';
import type { Role } from '../../roles';
import { Buttes } from './buttes';
import { place } from './place';
import { Plain } from './plain';
import { Plants } from './plants';
import { Track } from './track';
import { Train } from './train';

const ROLES: Record<string, Role> = {
  stadiumdirt1: 'earth',
  stadiumdirtroad: 'road',
  stadiumroadtodirtd: 'ramp',
  stadiumroadd: 'paving',
  stadiumroadraced: 'paving',
  stadiumroadborderd: 'tube',
  stadiumroaddetailsd: 'metal',
  stadiumdirtgrid: 'net',
  stadiumpubnvidiaworldcup: 'board',
  stadiumracesignsrubberd: 'rubber',
  stadiumstructuregenericd: 'timber',
  stadiumfabricd: 'cloth',
  stadiuminflatable2d: 'footing',
  stadiuminflatablecastled: 'fort',
  stadiuminflatablesnowtreed: 'spire',
  stadiumstartlogod: 'banner',
  staticracead8x1a: 'banner',
  staticad2x1a: 'banner',
  stadiumstartsignd: 'lamp',
  racead8x1a: 'sign',
  racead8x1b: 'sign',
  racead8x1c: 'sign',
};

/* on things by the road, and on the stadium round it, which is not shown */
const NEAR: [RegExp, Role][] = [
  [/^ad[28]x1/, 'banner'],
  [/^stadiumwarpauvent2d/, 'panel'],
  [/^stadiumwarpauventalphad/, 'cloth'],
  [/^stadiumwarplogosd/, 'sleeve'],
  [/^stadiumwarpspotsd/, 'metal'],
  [/^stadiumwarpspotsglow/, 'spots'],
];

const a02: MapDesign = {
  place,
  role(picture, box) {
    const role = ROLES[picture];
    if (role === 'sign') return { role, word: 'abc'.indexOf(picture.slice(-1)) };
    if (role) return { role };
    const near = NEAR.find(([name]) => name.test(picture));
    if (!near) return null;
    const { min, max } = box();
    return min.x > 0 && max.x < 870 && min.z > 285 && max.z < 770 ? { role: near[1] } : null;
  },
  async build({ renderer, sky, shadow, pictures, options, rest }, parts) {
    const track = new Track(parts, shadow, sky.environment, pictures, renderer.extensions.has('OES_texture_float_linear'));
    await rest();
    const plain = new Plain(track.ground, shadow, pictures);
    const buttes = new Buttes(shadow, pictures);
    await rest();
    const plants = new Plants(track.ground, shadow, pictures, options.trees);
    const train = new Train(shadow, sky.environment);
    const still = new THREE.Group();
    still.add(track.group, plants.group);
    return {
      still,
      others: [plain.mesh, buttes.group, train.group],
      update(seconds) {
        track.update(seconds);
        train.update(seconds);
      },
      dispose() {
        for (const thing of [track, plain, buttes, plants, train]) thing.dispose();
      },
    };
  },
};

export default a02;
