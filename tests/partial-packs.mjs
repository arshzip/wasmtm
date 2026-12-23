// Partial packs: loading a map from packs downloaded only in part (headers,
// then the files the load reports missing) must give exactly what the whole
// packs give: the same visual blob and the same replay finish time.
// Run: node tests/partial-packs.mjs
import fs from 'node:fs';
import path from 'node:path';

import { Engine, TRACK_TRIANGLES, TRACK_VISUALS } from '../packages/web/src/engine.ts';
import { check, closeServer, createModule, diskSource, failures, game, nationsWhite } from './lib/harness.mjs';

const maps = (process.argv[2] ?? 'A01-Race,A07-Race').split(',');

function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

async function run(whole) {
  const module = await createModule();
  const source = diskSource();
  const engine = new Engine(module, source);
  let t = performance.now();
  await engine.openPacks(undefined, whole);
  const openMs = performance.now() - t;
  const results = [];
  for (const name of maps) {
    const mapBytes = fs.readFileSync(path.join(game, nationsWhite, `${name}.Challenge.Gbx`));
    const before = { ...source.stats };
    t = performance.now();
    const track = await engine.loadMap(mapBytes, TRACK_TRIANGLES | TRACK_VISUALS);
    const loadMs = performance.now() - t;
    const rounds = engine.lastRounds;
    const blob = engine.visualBlob(track);
    engine.freeTrack(track);

    const replayBytes = fs.readFileSync(path.join(game, nationsWhite, `${name}.Replay.gbx`));
    const finish = await engine.withPackData(() =>
      engine.withBytes(replayBytes, (ptr, size) =>
        module.ccall('tmuf_web_run_replay_handle', 'number', ['number', 'number', 'number'], [engine.packs, ptr, size]),
      ),
    );
    results.push({
      name,
      blob,
      finish,
      loadMs,
      rounds,
      requests: source.stats.requests - before.requests,
      bytes: source.stats.bytes - before.bytes,
    });
  }
  return { results, openMs, total: source.stats.bytes };
}

const whole = await run(true);
const partial = await run(false);

const MB = (n) => `${(n / 1048576).toFixed(1)} MB`;
console.log(`whole packs: ${MB(whole.total)} read, open ${whole.openMs.toFixed(0)} ms`);
console.log(`partial packs: open ${partial.openMs.toFixed(0)} ms`);
for (let i = 0; i < maps.length; i++) {
  const w = whole.results[i];
  const p = partial.results[i];
  console.log(
    `${p.name}: partial fetched ${MB(p.bytes)} in ${p.requests} requests, ${p.rounds} load rounds, ${p.loadMs.toFixed(0)} ms ` +
      `(whole: load ${w.loadMs.toFixed(0)} ms)`,
  );
  check(`${p.name} blob identical`, equalBytes(w.blob, p.blob), `${p.blob.length} bytes`);
  check(`${p.name} replay finish identical`, w.finish === p.finish && w.finish > 0, `${p.finish} ms`);
}
console.log(`partial total ${MB(partial.total)} of ${MB(whole.total)}`);
check('partial downloads less', partial.total < whole.total);

closeServer();
if (failures()) process.exit(1);
