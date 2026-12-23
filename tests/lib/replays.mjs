// Drives replays through the browser's WebAssembly build (the one the site
// runs, loaded under Node) with the install's whole packs.
import fs from 'node:fs';
import path from 'node:path';
import { closeServer, createModule, game } from './harness.mjs';

/* Returns drive(bytes): the race time the game recorded in the replay and
   the one the simulation reaches with its inputs, in milliseconds. -1: no
   finish; -2: the library cannot read the replay or its map. */
export async function openReplayRunner() {
  const module = await createModule({ printErr: () => {} });
  closeServer();
  /* the packs in the module's memory file system, as the page has them */
  module.FS.mkdirTree('/packs');
  for (const name of fs.readdirSync(path.join(game, 'Packs'))) {
    if (/\.pak$|^packlist\.dat$/i.test(name)) module.FS.writeFile(`/packs/${name}`, fs.readFileSync(path.join(game, 'Packs', name)));
  }
  const packs = module.ccall('tmuf_web_open_packs', 'number', ['string'], ['/packs']);
  if (packs < 0) throw new Error(`cannot open the packs in ${game}/Packs`);

  return (bytes) => {
    const ptr = module._malloc(bytes.length);
    module.HEAPU8.set(bytes, ptr);
    const handle = module.ccall('tmuf_web_load_replay', 'number', ['number', 'number'], [ptr, bytes.length]);
    const recorded = handle >= 0 ? module.ccall('tmuf_web_replay_race_time', 'number', ['number'], [handle]) : -2;
    if (handle >= 0) module.ccall('tmuf_web_free_replay', null, ['number'], [handle]);
    const simulated = handle >= 0 ? module.ccall('tmuf_web_run_replay_handle', 'number', ['number', 'number', 'number'], [packs, ptr, bytes.length]) : -2;
    module._free(ptr);
    return { recorded, simulated };
  };
}
