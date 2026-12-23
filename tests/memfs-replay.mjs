// Browser-path check: load the web/worker WASM build under Node, put the game
// packs in its virtual FS, and run A01-Race from memory.
// Run: node tests/memfs-replay.mjs
//
// The browser build is an ES module with -sENVIRONMENT=web,worker. Node has
// no `window`, so this test provides one and serves tmuf.wasm over a local
// HTTP server for Emscripten's fetch path.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.resolve(here, '..');
const game = process.env.WASMTM_GAME ?? path.join(project, 'game-install/app');
const packsDir = `${game}/Packs`;
const tracksDir = `${game}/GameData/Tracks/Campaigns/Nations/White`;
const mapPath = `${tracksDir}/A01-Race.Challenge.Gbx`;
const replayPath = `${tracksDir}/A01-Race.Replay.gbx`;

const wasmBinary = fs.readFileSync(path.join(project, 'build/wasm/browser/tmuf.wasm'));
const server = http.createServer((req, res) => {
  if (req.url === '/tmuf.wasm') {
    res.setHeader('Content-Type', 'application/wasm');
    res.setHeader('Content-Length', wasmBinary.length);
    res.end(wasmBinary);
  } else {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

globalThis.window = globalThis;
const { default: createTmufModule } = await import('../build/wasm/browser/tmuf.js');
const module = await createTmufModule({
  locateFile: (file) => `http://127.0.0.1:${port}/${file}`,
});

function withBytes(bytes, fn) {
  const ptr = module._malloc(bytes.length);
  module.HEAPU8.set(bytes, ptr);
  try {
    return fn(ptr, bytes.length);
  } finally {
    module._free(ptr);
  }
}

module.FS.mkdir('/packs');
for (const name of ['packlist.dat', 'Game.pak', 'Resource.pak', 'Stadium.pak']) {
  module.FS.writeFile(`/packs/${name}`, fs.readFileSync(`${packsDir}/${name}`));
}

const packs = module.ccall('tmuf_web_open_packs', 'number', ['string'], ['/packs']);
if (packs < 0) throw new Error(`tmuf_web_open_packs failed: ${packs}`);

const mapBytes = fs.readFileSync(mapPath);
const track = withBytes(mapBytes, (ptr, size) =>
  module.ccall('tmuf_web_load_map', 'number', ['number', 'number', 'number', 'number'], [packs, ptr, size, 1]),
);
if (track < 0) throw new Error(`tmuf_web_load_map failed: ${track}`);

const triangleCount = module.ccall('tmuf_web_get_triangle_count', 'number', ['number'], [track]);
if (!(triangleCount > 1000)) throw new Error(`triangle count too small: ${triangleCount}`);

/* Exercise the live-world handle API as the web app does. */
const world = module.ccall('tmuf_web_new_world', 'number', ['number'], [track]);
if (world < 0) throw new Error(`tmuf_web_new_world failed: ${world}`);
const statePtr = module._malloc(20 * 4);
const readState = () => {
  module.ccall('tmuf_web_get_state', null, ['number', 'number'], [world, statePtr]);
  return new Float32Array(module.HEAPF32.buffer, statePtr, 20).slice();
};
const initial = readState();
if (initial[13] !== 0 || initial[14] !== 0 || initial[16] !== -1) {
  throw new Error(`unexpected initial state: ${Array.from(initial)}`);
}
for (let i = 0; i < 300; i++) {
  module.ccall('tmuf_web_set_input', null, ['number', 'number', 'number', 'number', 'number'], [
    world,
    1,
    0,
    0,
    0,
  ]);
  module.ccall('tmuf_web_tick', null, ['number'], [world]);
}
const driven = readState();
if (driven[13] !== 3000 || driven[14] !== 400 || !(driven[12] > 0)) {
  throw new Error(`unexpected driven state: ${Array.from(driven)}`);
}
module.ccall('tmuf_web_reset', null, ['number'], [world]);
const reset = readState();
if (reset[13] !== 0) throw new Error(`reset did not restart the clock: ${reset[13]}`);
module._free(statePtr);
module.ccall('tmuf_web_free_world', null, ['number'], [world]);

const forwardLen = Math.hypot(initial[3], initial[4], initial[5]);
const upLen = Math.hypot(initial[6], initial[7], initial[8]);

const replayBytes = fs.readFileSync(replayPath);
const finish = withBytes(replayBytes, (ptr, size) =>
  module.ccall(
    'tmuf_web_run_replay_handle',
    'number',
    ['number', 'number', 'number'],
    [packs, ptr, size],
  ),
);

let failed = 0;
function check(label, ok, detail) {
  console.log(`${label} ${detail} ${ok ? 'PASS' : 'FAIL'}`);
  if (!ok) failed++;
}

check('A01-Race finish', finish === 24540, `${finish}`);
check('A01-Race triangles', triangleCount > 1000, `${triangleCount}`);
check('A01-Race world state', Math.abs(forwardLen - 1) < 1e-3 && Math.abs(upLen - 1) < 1e-3,
  `forward=${forwardLen.toFixed(4)} up=${upLen.toFixed(4)} contacts=${initial[19]}`);

module.ccall('tmuf_web_free_track', null, ['number'], [track]);
module.ccall('tmuf_web_close_packs', null, ['number'], [packs]);
server.close();

if (failed) process.exit(1);
