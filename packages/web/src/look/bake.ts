/* Makes a map's kit (kit.ts) from the map as the game's files give it; for the tools, not for players. */
import type { Engine, TmufModule } from '../engine';
import type { MapHeader } from '../race';
import type { Story } from '../story-file';
import { parseVisuals } from '../visuals';
import { partsOf } from './dress';
import { writeKit } from './kit';

/** The file's bytes, to be packed by tools/maps/pack-kit.mjs. */
export async function bakeKit(module: TmufModule, engine: Engine, track: number, map: string, header: MapHeader, replay: { inputs: Int32Array; time: number }, scenes?: Story['race']): Promise<Uint8Array> {
  const size = module.ccall('tmuf_web_kit_write', 'number', ['number', 'number'], [track, 0]);
  if (size <= 0) throw new Error('the physics cannot be written');
  const at = module._malloc(size);
  module.ccall('tmuf_web_kit_write', 'number', ['number', 'number'], [track, at]);
  const physics = module.HEAPU8.slice(at, at + size);
  module._free(at);
  return writeKit({ header, info: engine.trackInfo(track), wheels: engine.wheelPlaces(track), time: replay.time, ...(engine.clips(track)?.clips.some((c) => c.cameras.length) ? { clips: engine.clips(track)! } : {}), ...(scenes ? { scenes } : {}) }, physics, replay.inputs, await partsOf(parseVisuals(engine.visualBlob(track)).track, map));
}
