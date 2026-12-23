// Makes every map's kit (packages/web/src/look/kit.ts) in Node, from the
// repository alone: each map's file and run (tracks/, tools/maps/tracks.mjs)
// and the block library (blocks/), through the same WASM and the same code as
// the page (look/bake.ts, by Vite's SSR). No kit is kept in git.
//
//   build/kits/<name>.kit.br       each kit, version 2, Brotli: its physics without
//                                  its surfaces' arrays, and where they are
//   build/kits/shapes/<hash>.br    the arrays, Brotli, in chunks: each kit's chunk has
//                                  the arrays no kit before it (by name) had. Many maps
//                                  have the same blocks: of 2.5 GB of arrays over the
//                                  422 kits, 222 MB are distinct. A kit names the chunks
//                                  it needs; a chunk's name is its bytes' hash, so a
//                                  browser keeps it for good.
//
//   node tools/maps/kits.mjs              all of them, once (made again only when an
//                                         input changes: build/kits/made)
//   node tools/maps/kits.mjs --check DIR  and each kit, as version 1 (its arrays put
//                                         back), against DIR/<name>.kit.br
//
// The maps are baked in a process per core (the slow part, about 2.5 s a map), then
// the chunks and kits are written in one. Needs the WASM (npm run build:wasm) and the
// dependencies (npm install).
import { fork } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

import { libraryRoot, pictureNames } from '../blocks/library.mjs';
import { mapFile, root, runFile, trackNames, tracksDir } from './tracks.mjs';

export const kitsDir = path.join(root, 'build', 'kits');
const workDir = path.join(kitsDir, 'work');
const arraysDir = path.join(workDir, 'arrays');
const KIT_MAGIC = 0x54494b52;
const { constants: c } = zlib;
const brotli = (bytes, quality) => zlib.brotliCompressSync(bytes, { params: { [c.BROTLI_PARAM_QUALITY]: quality, [c.BROTLI_PARAM_LGWIN]: 24, [c.BROTLI_PARAM_SIZE_HINT]: bytes.length } });

/* what the kits are made from: when any changes, they are made again */
export function inputsHash() {
  const hash = crypto.createHash('sha256');
  const add = (file) => hash.update(path.relative(root, file)).update(fs.readFileSync(file));
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) walk(at);
      else add(at);
    }
  };
  walk(tracksDir);
  walk(path.join(root, 'blocks'));
  walk(path.join(root, 'packages/web/src/look'));
  for (const f of ['visuals.ts', 'visual-geometry.ts', 'engine.ts', 'story-file.ts', 'map-cameras.ts']) add(path.join(root, 'packages/web/src', f));
  add(path.join(root, 'build/wasm/browser/tmuf.wasm'));
  add(fileURLToPath(import.meta.url));
  return hash.digest('hex');
}

/* ---- baking: a kit as version 1 ---- */

/** A baker: bake(name) gives a map's kit as version 1 (its physics whole), and where its
    physics has its surfaces' arrays (place, size: two numbers each). */
export async function makeBaker() {
  const { createServer } = await import('vite');
  const server = await createServer({ root: path.join(root, 'packages/web'), configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom' });
  const { bakeKit } = await server.ssrLoadModule('/src/look/bake.ts');
  const { DESIGNED_MAPS, kitFile } = await server.ssrLoadModule('/src/look/maps.ts');
  const { Engine, TRACK_TRIANGLES, TRACK_VISUALS } = await server.ssrLoadModule('/src/engine.ts');
  const mapOf = new Map(DESIGNED_MAPS.map((m) => [kitFile(m).replace(/\.kit$/, ''), m]));

  /* the WASM as the page has it (its .wasm as a data: URL, which Node's fetch reads); the block library as an install */
  globalThis.window ??= globalThis;
  const { default: createTmufModule } = await import(path.join(root, 'build/wasm/browser/tmuf.js'));
  const wasm = `data:application/wasm;base64,${fs.readFileSync(path.join(root, 'build/wasm/browser/tmuf.wasm')).toString('base64')}`;
  const module = await createTmufModule({ locateFile: () => wasm });
  const library = libraryRoot();
  const engine = new Engine(module, {
    async file(p) {
      return new Uint8Array(fs.readFileSync(path.join(library, p)));
    },
    async range(p, start, end) {
      const file = path.join(library, p);
      const size = fs.statSync(file).size;
      const n = Math.max(0, Math.min(end, size) - start);
      const bytes = Buffer.alloc(n);
      const fd = fs.openSync(file, 'r');
      fs.readSync(fd, bytes, 0, n, start);
      fs.closeSync(fd);
      return { bytes: new Uint8Array(bytes), size };
    },
  });
  await engine.openPacks();
  engine.installGameDataStubs(pictureNames());
  /* one at a time: the engine's map is the last one loaded */
  let queue = Promise.resolve();
  const bakeOne = async (name) => {
    const map = mapOf.get(name);
    if (!map) throw new Error(`tracks/${name}: no map of that name in look/maps.ts`);
    const { head, inputs } = runFile(name);
    const track = await engine.loadMap(new Uint8Array(mapFile(name)), TRACK_TRIANGLES | TRACK_VISUALS);
    let kit;
    try {
      kit = Buffer.from(await bakeKit(module, engine, track, map, head.header, { inputs, time: head.time }, head.scenes));
    } finally {
      engine.freeTrack(track);
    }
    /* where the physics has its arrays (tmuf_web_kit_spans: the last kit written) */
    const count = module.ccall('tmuf_web_kit_spans', 'number', ['number'], [0]);
    const at = module._malloc(count * 8 + 4);
    module.ccall('tmuf_web_kit_spans', 'number', ['number'], [at]);
    const spans = new Uint32Array(module.HEAP32.slice(at >> 2, (at >> 2) + count * 2).buffer);
    module._free(at);
    return { kit, spans };
  };
  return {
    bake: (name) => (queue = queue.then(() => bakeOne(name), () => bakeOne(name))),
    close: () => server.close(),
  };
}

/* in each baking process: each kit as version 1, its arrays apart (workDir) */
async function bake(names, check) {
  const baker = await makeBaker();
  let differ = 0;
  for (const name of names) {
    const { kit: one, spans } = await baker.bake(name);
    if (check) {
      const theirs = path.join(check, `${name}.kit.br`);
      if (!(fs.existsSync(theirs) && zlib.brotliDecompressSync(fs.readFileSync(theirs)).equals(one))) {
        differ++;
        process.send?.({ log: `${name}: NOT the same as ${theirs}` });
      }
    }
    fs.writeFileSync(path.join(workDir, `${name}.br`), brotli(apart(one, spans), 1));
    process.send?.({ done: name });
  }
  await baker.close();
  return differ;
}

/* A version 1 kit with its physics' arrays out (each to arrays/<hash>, once): the head's
   size, the skeleton's size, the arrays' count, the physics' size; the head; the physics'
   skeleton; per array (in the physics' order) its place there, its size and its hash (20
   bytes); then the rest of the kit. */
function apart(kit, spans) {
  if (kit.readUInt32LE(0) !== KIT_MAGIC || kit.readUInt32LE(4) !== 1) throw new Error('not a version 1 kit');
  const length = kit.readUInt32LE(8);
  const head = JSON.parse(kit.toString('utf8', 12, 12 + length));
  const physicsAt = 12 + length;
  const physics = kit.subarray(physicsAt, physicsAt + head.physics);
  const rest = kit.subarray(physicsAt + ((head.physics + 3) & ~3));
  const count = spans.length / 2;
  const order = [...Array(count).keys()].sort((a, b) => spans[a * 2] - spans[b * 2]);
  const table = Buffer.alloc(count * 28);
  const pieces = [];
  let from = 0;
  order.forEach((k, i) => {
    const at = spans[k * 2];
    const size = spans[k * 2 + 1];
    const bytes = physics.subarray(at, at + size);
    const hash = crypto.createHash('sha1').update(bytes).digest();
    const file = path.join(arraysDir, hash.toString('hex'));
    if (!fs.existsSync(file)) fs.writeFileSync(file, bytes);
    pieces.push(physics.subarray(from, at));
    table.writeUInt32LE(at, i * 28);
    table.writeUInt32LE(size, i * 28 + 4);
    hash.copy(table, i * 28 + 8);
    from = at + size;
  });
  pieces.push(physics.subarray(from));
  const skeleton = Buffer.concat(pieces);
  const top = Buffer.alloc(16);
  top.writeUInt32LE(length, 0);
  top.writeUInt32LE(skeleton.length, 4);
  top.writeUInt32LE(count, 8);
  top.writeUInt32LE(physics.length, 12);
  return Buffer.concat([top, kit.subarray(12, 12 + length), skeleton, table, rest]);
}

/* ---- the kits and chunks (in one process) ---- */

/** The kits' folder, made if it is not there or its inputs changed. */
export async function makeKits({ check = null, jobs = os.cpus().length, log = console.log } = {}) {
  const stamp = path.join(kitsDir, 'made');
  const want = inputsHash();
  if (!check && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === want) return kitsDir;
  fs.rmSync(kitsDir, { recursive: true, force: true });
  fs.mkdirSync(arraysDir, { recursive: true });
  fs.mkdirSync(path.join(kitsDir, 'shapes'));
  const names = trackNames();
  const t0 = performance.now();

  /* the library laid out once, here, before the processes read it */
  libraryRoot();
  /* bake, a process per core, each taking every jobs-th map */
  let baked = 0;
  const lists = Array.from({ length: Math.max(1, Math.min(jobs, names.length)) }, (_, j) => names.filter((_, i) => i % jobs === j));
  const differ = await Promise.all(
    lists.map(
      (list) =>
        new Promise((resolve, reject) => {
          let differs = 0;
          const child = fork(fileURLToPath(import.meta.url), ['--bake', ...(check ? ['--check', check] : []), ...list], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
          child.on('message', (m) => {
            if (m.log) log(m.log);
            if (m.done && ++baked % 50 === 0) log(`kits: ${baked} of ${names.length} baked (${((performance.now() - t0) / 1000).toFixed(0)} s)`);
            if (m.differ !== undefined) differs = m.differ;
          });
          child.on('exit', (code) => (code ? reject(new Error(`a baking process stopped (${code})`)) : resolve(differs)));
        }),
    ),
  );
  const bad = differ.reduce((a, b) => a + b, 0);
  if (check) log(bad ? `${bad} kits are not the same as ${check}'s` : `every kit is the same as ${check}'s`);
  if (bad) throw new Error(`${bad} kits differ`);

  /* each array in the chunk of the first kit (by name) that has it; the chunks packed as
     well as Brotli does (slow: WASMTM_CHUNK_QUALITY 10 is half the time for 7% more), a
     core each, or taken as they are from an earlier site's (WASMTM_REUSE: its URL of
     them), where a chunk of the same name is the same bytes */
  const packing = [];
  const cores = Array.from({ length: jobs }, () => Promise.resolve());
  let core = 0;
  const reuse = process.env.WASMTM_REUSE;
  let reused = 0;
  let reuseFailed = false;
  const packChunk = (chunk, bytes) => {
    const at = core++ % cores.length;
    cores[at] = cores[at].then(async () => {
      const file = path.join(kitsDir, 'shapes', chunk);
      if (reuse && !reuseFailed) {
        try {
          const r = await fetch(`${reuse.replace(/\/?$/, '/')}${chunk}?packed`, { signal: AbortSignal.timeout(30000) });
          /* not there: a new chunk; anything else: that site is not asked again */
          if (!r.ok && r.status !== 404) throw new Error(`${r.status}`);
          const packed = r.ok ? Buffer.from(await r.arrayBuffer()) : null;
          if (packed && zlib.brotliDecompressSync(packed).equals(bytes)) {
            fs.writeFileSync(file, packed);
            reused++;
            return packed.length;
          }
        } catch (error) {
          reuseFailed = true;
          log(`kits: ${reuse} cannot be reached (${error.message}): the chunks are packed here`);
        }
      }
      const packed = await promisify(zlib.brotliCompress)(bytes, { params: { [c.BROTLI_PARAM_QUALITY]: Number(process.env.WASMTM_CHUNK_QUALITY ?? 11), [c.BROTLI_PARAM_LGWIN]: 24, [c.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
      fs.writeFileSync(file, packed);
      return packed.length;
    });
    return cores[at];
  };
  const home = new Map();
  let plain = 0;
  let kitBytes = 0;
  let chunkBytes = 0;
  let arrayBytes = 0;
  for (const name of names) {
    const work = zlib.brotliDecompressSync(fs.readFileSync(path.join(workDir, `${name}.br`)));
    const length = work.readUInt32LE(0);
    const skeletonLength = work.readUInt32LE(4);
    const count = work.readUInt32LE(8);
    plain += work.readUInt32LE(12);
    const headAt = 16;
    const skeletonAt = headAt + length;
    const tableAt = skeletonAt + skeletonLength;
    const restAt = tableAt + count * 28;
    /* this kit's new arrays, one after another */
    const fresh = [];
    let freshBytes = 0;
    const entries = [];
    for (let i = 0; i < count; i++) {
      const at = work.readUInt32LE(tableAt + i * 28);
      const size = work.readUInt32LE(tableAt + i * 28 + 4);
      const hash = work.toString('hex', tableAt + i * 28 + 8, tableAt + i * 28 + 28);
      if (!home.has(hash)) {
        home.set(hash, { chunk: null, offset: freshBytes });
        fresh.push(hash);
        freshBytes += size;
      }
      entries.push({ at, size, hash });
    }
    if (fresh.length) {
      const bytes = Buffer.concat(fresh.map((h) => fs.readFileSync(path.join(arraysDir, h))));
      const chunk = `${crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 24)}.br`;
      packing.push(packChunk(chunk, bytes).then((n) => (chunkBytes += n)));
      arrayBytes += bytes.length;
      for (const h of fresh) home.get(h).chunk = chunk;
    }
    /* the kit, version 2: the chunks it needs, and per array its place in the physics, its chunk, its place there, its size */
    const head = JSON.parse(work.toString('utf8', headAt, headAt + length));
    const chunks = [...new Set(entries.map((e) => home.get(e.hash).chunk))];
    const table = new Uint32Array(count * 4);
    entries.forEach((e, i) => {
      const { chunk, offset } = home.get(e.hash);
      table.set([e.at, chunks.indexOf(chunk), offset, e.size], i * 4);
    });
    let text = JSON.stringify({ ...head, physics: skeletonLength, shapes: count, chunks });
    while (Buffer.byteLength(text) & 3) text += ' ';
    const json = Buffer.from(text);
    const top = Buffer.alloc(12);
    top.writeUInt32LE(KIT_MAGIC, 0);
    top.writeUInt32LE(2, 4);
    top.writeUInt32LE(json.length, 8);
    const skeleton = work.subarray(skeletonAt, tableAt);
    const kit = Buffer.concat([top, json, skeleton, Buffer.alloc(-skeleton.length & 3), Buffer.from(table.buffer), work.subarray(restAt)]);
    const out = brotli(kit, 9);
    fs.writeFileSync(path.join(kitsDir, `${name}.kit.br`), out);
    kitBytes += out.length;
  }
  await Promise.all(packing);
  if (reuse) log(`kits: ${reused} chunks taken from ${reuse}`);
  fs.rmSync(workDir, { recursive: true, force: true });
  const mib = (n) => (n / 1048576).toFixed(0);
  log(`kits: ${names.length}, ${mib(kitBytes)} MiB packed without their shapes; the shapes ${mib(arrayBytes)} MiB of ${mib(plain)} MiB of physics, ${mib(chunkBytes)} MiB packed; ${((performance.now() - t0) / 1000).toFixed(0)} s`);
  fs.writeFileSync(stamp, want);
  return kitsDir;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--check');
  const check = at >= 0 ? path.resolve(args[at + 1]) : null;
  if (args[0] === '--bake') {
    const names = args.slice(1).filter((a, i, all) => a !== '--check' && all[i - 1] !== '--check');
    const differ = await bake(names, check);
    process.send?.({ differ });
    process.disconnect?.();
  } else {
    await makeKits({ check });
  }
}
