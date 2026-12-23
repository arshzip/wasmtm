// The block library as the page downloads it (each file deflated, tools/blocks/deflate.mjs),
// read through packages/web/src/deflated-packs.ts, must give the plain library's bytes:
// every pack whole, and for a few tool-assisted runs the same map (visual blob) and finish.
// Needs the runs in .cache/tas (npm run test:tas fetches them) and the WASM.
// Run: node tests/deflated-packs.mjs [ID,ID,...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { libraryRoot } = await import(`${repo}/tools/blocks/library.mjs`);
const plainRoot = libraryRoot();
const zRoot = libraryRoot({ deflated: true });
process.env.WASMTM_GAME = plainRoot;
const { DeflatedPacks } = await import(`${repo}/packages/web/src/deflated-packs.ts`);
const { Engine, TRACK_TRIANGLES, TRACK_VISUALS } = await import(`${repo}/packages/web/src/engine.ts`);
const { createModule, closeServer } = await import(`${repo}/tests/lib/harness.mjs`);
const disk = (root, stats) => ({
  async file(p) { const b = new Uint8Array(fs.readFileSync(path.join(root, p))); stats.bytes += b.length; return b; },
  async range(p, s, e) { const f = path.join(root, p); const size = fs.statSync(f).size; const n = Math.max(0, Math.min(e, size) - s); const b = Buffer.alloc(n); const fd = fs.openSync(f, 'r'); fs.readSync(fd, b, 0, n, s); fs.closeSync(fd); stats.bytes += n; stats.requests++; return { bytes: new Uint8Array(b), size }; },
  async ranges(p, list) { stats.requests++; return Promise.all(list.map(async ([s, e]) => { const r = await this.range(p, s, e); stats.requests--; return r.bytes; })); },
});
const eq = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
let bad = 0;
const ids = (process.argv[2] ?? '5876,5347,5871').split(',');
const runs = {};
for (const mode of ['plain', 'deflated']) {
  const stats = { bytes: 0, requests: 0 };
  const source = mode === 'plain' ? disk(plainRoot, stats) : new DeflatedPacks(disk(zRoot, stats));
  const module = await createModule();
  const engine = new Engine(module, source);
  await engine.openPacks();
  for (const id of ids) {
    const bytes = new Uint8Array(fs.readFileSync(`${repo}/.cache/tas/${id}.Replay.Gbx`));
    const finish = await engine.withPackData(() => engine.withBytes(bytes, (p, n) => module.ccall('tmuf_web_run_replay_handle', 'number', ['number', 'number', 'number'], [engine.packs, p, n])));
    const h = engine.withBytes(bytes, (p, n) => module.ccall('tmuf_web_load_replay', 'number', ['number', 'number'], [p, n]));
    const size = module.ccall('tmuf_web_replay_map', 'number', ['number', 'number'], [h, 0]);
    const at = module._malloc(size); module.ccall('tmuf_web_replay_map', 'number', ['number', 'number'], [h, at]);
    const map = module.HEAPU8.slice(at, at + size); module._free(at); module.ccall('tmuf_web_free_replay', null, ['number'], [h]);
    const track = await engine.loadMap(map, TRACK_TRIANGLES | TRACK_VISUALS);
    const blob = engine.visualBlob(track).slice();
    engine.freeTrack(track);
    (runs[id] ??= {})[mode] = { finish, blob };
  }
  console.log(`${mode}: ${(stats.bytes / 1048576).toFixed(1)} MB read in ${stats.requests} reads`);
}
for (const id of ids) {
  const { plain, deflated } = runs[id];
  const ok = plain.finish === deflated.finish && eq(plain.blob, deflated.blob);
  if (!ok) bad++;
  console.log(id, plain.finish, deflated.finish, ok ? 'PASS' : 'FAIL');
}
/* whole packs, plain from the deflated form */
const z = new DeflatedPacks(disk(zRoot, { bytes: 0, requests: 0 }));
for (const name of fs.readdirSync(path.join(plainRoot, 'Packs')).filter((f) => f.endsWith('.pak'))) {
  const ok = eq(await z.file(`Packs/${name}`), fs.readFileSync(path.join(plainRoot, 'Packs', name)));
  if (!ok) bad++;
  console.log(`Packs/${name} whole ${ok ? 'PASS' : 'FAIL'}`);
}
closeServer();
process.exit(bad ? 1 : 0);
