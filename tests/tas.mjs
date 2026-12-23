// Tool-assisted runs: the runs listed in tas-runs.json, driven through the
// browser's WebAssembly build, must finish on their recorded time to the
// millisecond. They lean on the physics far harder than people do (bugslides,
// wall rides, landings on an edge) and cover all seven cars.
//
//   node tests/tas.mjs [ID ...]
//
// The replays embed whole maps, so the repository holds only their ids and
// checksums: a run is downloaded from tmtas.exchange the first time (one a
// second) and kept in .cache/tas. The packs are the block library's, or an
// install's in WASMTM_GAME (tests/lib/harness.mjs).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { project } from './lib/harness.mjs';
import { openReplayRunner } from './lib/replays.mjs';

const cache = path.join(project, '.cache/tas');
const only = process.argv.slice(2).map(Number);
const runs = JSON.parse(fs.readFileSync(new URL('./tas-runs.json', import.meta.url), 'utf8')).filter((run) => !only.length || only.includes(run.id));
if (!runs.length) {
  console.error('none of these ids is in tests/tas-runs.json');
  process.exit(1);
}

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

let lastDownload = 0;
async function fetchRun(run) {
  const file = path.join(cache, `${run.id}.Replay.Gbx`);
  if (fs.existsSync(file)) {
    const bytes = fs.readFileSync(file);
    if (sha256(bytes) === run.sha256) return bytes;
  }
  await new Promise((resolve) => setTimeout(resolve, lastDownload + 1000 - Date.now()));
  let response;
  try {
    response = await fetch(`https://tmtas.exchange/api/replay?id=${run.id}`, { signal: AbortSignal.timeout(30_000) });
  } finally {
    lastDownload = Date.now();
  }
  if (!response.ok) throw new Error(`tmtas.exchange answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== run.sha256) throw new Error('tmtas.exchange has a different file now');
  fs.mkdirSync(cache, { recursive: true });
  fs.writeFileSync(file, bytes);
  return bytes;
}

const drive = await openReplayRunner();
const start = performance.now();
const differ = [];
const missing = [];
for (const run of runs) {
  const name = `${run.car.padEnd(7)} ${run.map} (${run.id}, ${run.version})`;
  let bytes;
  try {
    bytes = await fetchRun(run);
  } catch (error) {
    missing.push(run.id);
    console.log(`FAIL ${name}: not downloaded, ${error.cause?.message ?? error.message}`);
    continue;
  }
  const { recorded, simulated } = drive(bytes);
  const ok = recorded === run.time && simulated === run.time;
  if (!ok) differ.push(run.id);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${ok ? `${run.time} ms` : `expected ${run.time}, recorded ${recorded}, simulated ${simulated}`}`);
}

const matching = runs.length - differ.length - missing.length;
console.log(`${matching} of ${runs.length} tool-assisted runs finish on their recorded time (${((performance.now() - start) / 1000).toFixed(1)} s)`);
if (missing.length) console.error(`not downloaded, so not checked: ${missing.join(', ')}`);
if (differ.length) console.error(`do not match: ${differ.join(', ')}`);
if (missing.length || differ.length) process.exit(1);
