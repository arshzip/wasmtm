/*
 * The maps. Each is a folder in
 * maps/ with the map's name, and is all there: what it looks like (index.ts,
 * loaded only when it is raced) and its picture (picture.jpg). Put a folder
 * there and the map is in the game; take it away and it is not.
 */
import type { MapDesign } from './design';

const looks = import.meta.glob<{ default: MapDesign }>('./maps/*/index.ts');
const pictures = import.meta.glob<string>('./maps/*/picture.jpg', { eager: true, query: '?url', import: 'default' });

/* a map's id (library.ts) has its series' folder, but for Nations' first one's */
const SERIES: Record<string, string> = { B: 'Nations/Green/', C: 'Nations/Blue/', D: 'Nations/Red/', E: 'Nations/Black/' };
/* StarTrack's: StarStadiumB3 is StarTrack/Stadium/Green/ */
const COLOURS: Record<string, string> = { A: 'White', B: 'Green', C: 'Blue', D: 'Red', E: 'Black' };
const seriesOf = (name: string): string => {
  const star = /^Star([A-Z][a-z]+)([A-E])/.exec(name);
  if (star) return `StarTrack/${star[1]}/${COLOURS[star[2]]}/`;
  const race = /^(Bay|Coast|Desert|Island|Rally|Snow|Stadium)([A-E])/.exec(name);
  if (race) return `United/Race/${race[1]}/${COLOURS[race[2]]}/`;
  const other = /^(Platform|Puzzle)([A-E])/.exec(name);
  if (other) return `United/${other[1]}/${COLOURS[other[2]]}/`;
  if (/^Stunt[A-E]/.test(name)) return 'United/Stunts/';
  return SERIES[name[0]] ?? '';
};
const folder = (map: string) => map.slice(map.lastIndexOf('/') + 1);

/** Their ids. The first is the one behind the title. */
export const DESIGNED_MAPS = Object.keys(looks)
  .map((path) => path.split('/')[2])
  .sort()
  .map((name) => seriesOf(name) + name);


/* how a map of the player's own looks: as a
   map of its environment does, its shapes its own */
const UPLOAD_LOOKS: Record<string, string> = { Stadium: 'A03-Race', Alpine: 'SnowA1', Snow: 'SnowA1', Speed: 'DesertA1', Desert: 'DesertA1', Rally: 'RallyA1', Bay: 'BayA1', Coast: 'CoastA1', Island: 'IslandA1' };
/** The map whose look an upload of this environment takes, or null. */
export const uploadLook = (environment: string): string | null => {
  const pick = UPLOAD_LOOKS[environment];
  return (pick && DESIGNED_MAPS.find((map) => folder(map) === pick)) || null;
};

/** The name of a map's kit (kit.ts) on the server. */
export const kitFile = (map: string): string => `${folder(map).replace(/-Race$/, '').toLowerCase()}.kit`;
/** Where a chunk of the kits' shapes is (look/kit.ts): the site's own data, named by its bytes. */
export const shapesUrl = (chunk: string): string => `${import.meta.env.BASE_URL}data/shapes/${chunk}`;
/** Where it is: the site's own data (worker/site-files.js). */
export const kitUrl = (map: string): string => `${import.meta.env.BASE_URL}data/kits/${kitFile(map)}`;
/** Whether there is a folder for it. */
export const hasDesign = (map: string): boolean => DESIGNED_MAPS.includes(map);
export const pictureOf = (map: string): string => pictures[`./maps/${folder(map)}/picture.jpg`];

export async function designOf(map: string): Promise<MapDesign> {
  const look = looks[`./maps/${folder(map)}/index.ts`];
  if (!look) throw new Error(`${map} has no folder of its own`);
  return (await look()).default;
}
