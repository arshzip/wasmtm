// Puts a map in tracks/ (tools/maps/tracks.mjs), from which its kit is made
// (tools/maps/kits.mjs): its file without its thumbnail, and the author's run
// from a replay of it (or none: an empty run, as United's Platform and Puzzle
// maps have). Its look still needs a folder (slop-docs/MAPS.md); its name is
// the kit's (look/maps.ts kitFile: a01 for A01-Race).
//
//   node tools/maps/add-track.mjs <name> <map.Challenge.Gbx> [<author.Replay.Gbx>]
import fs from 'node:fs';
import path from 'node:path';

import { root, tracksDir, withoutThumbnail, writeRun } from './tracks.mjs';

const [name, mapPath, replayPath] = process.argv.slice(2);
if (!name || !mapPath || !/^[\w.-]+$/.test(name)) {
  console.error('node tools/maps/add-track.mjs <name> <map.Challenge.Gbx> [<author.Replay.Gbx>]');
  process.exit(1);
}

globalThis.window ??= globalThis;
const { default: createTmufModule } = await import(path.join(root, 'build/wasm/browser/tmuf.js'));
const wasm = `data:application/wasm;base64,${fs.readFileSync(path.join(root, 'build/wasm/browser/tmuf.wasm')).toString('base64')}`;
const module = await createTmufModule({ locateFile: () => wasm });
const withBytes = (bytes, f) => {
  const at = module._malloc(Math.max(1, bytes.length));
  module.HEAPU8.set(bytes, at);
  try {
    return f(at, bytes.length);
  } finally {
    module._free(at);
  }
};

const map = withoutThumbnail(fs.readFileSync(mapPath));
/* the map's header as the page reads it */
const { Engine } = await import('../../packages/web/src/engine.ts');
const header = new Engine(module, null).mapHeader(new Uint8Array(map));
if (!header) throw new Error(`${mapPath}: not a map the engine can read`);

let inputs = new Int32Array(0);
let time = 0;
if (replayPath) {
  const handle = withBytes(fs.readFileSync(replayPath), (p, n) => module.ccall('tmuf_web_load_replay', 'number', ['number', 'number'], [p, n]));
  if (handle < 0) throw new Error(`${replayPath}: not a replay (${handle})`);
  const count = module.ccall('tmuf_web_replay_inputs', 'number', ['number', 'number'], [handle, 0]);
  const at = module._malloc(Math.max(1, count * 20));
  module.ccall('tmuf_web_replay_inputs', 'number', ['number', 'number'], [handle, at]);
  inputs = module.HEAP32.slice(at >> 2, (at >> 2) + count * 5);
  module._free(at);
  time = module.ccall('tmuf_web_replay_race_time', 'number', ['number'], [handle]);
  module.ccall('tmuf_web_free_replay', null, ['number'], [handle]);
}

fs.mkdirSync(tracksDir, { recursive: true });
fs.writeFileSync(path.join(tracksDir, `${name}.Challenge.Gbx`), map);
fs.writeFileSync(path.join(tracksDir, `${name}.run.br`), writeRun({ header, time }, inputs));
console.log(`tracks/${name}: ${map.length} bytes of map, a run of ${inputs.length / 5} ticks (${time} ms)`);
