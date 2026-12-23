// Replay corpus: every replay under the install's GameData (or the folders
// and files given) driven through the browser's WebAssembly build (the one
// the site runs, loaded under Node as in memfs-replay.mjs), its simulated
// finish compared with the race time the game recorded in the replay. The
// physics is meant to be bit-exact, so every finished replay must match to
// the millisecond.
//
//   node tests/replay-corpus.mjs [REPLAY_OR_FOLDER ...]   (VERBOSE=1 lists every replay)
//
// WASMTM_GAME picks the install (default game-install/app). Listed but not
// failed: replays that did not finish in the game (no recorded time), ones
// another game version recorded (their XML header's exever is not 2.11.x:
// United's own campaign replays from 0.1.9.x, before Forever, or
// ManiaPlanet's 3.x), and ones whose map the
// library cannot read. Replays without an XML header are checked.
//
// Tool-assisted runs: tests/tas.mjs checks a fixed set. For more,
// tools/corpus/fetch_corpus.py in vendor/tmuf_physics downloads them from
// tmtas.exchange; pass the folder.
import fs from 'node:fs';
import path from 'node:path';
import { game as GAME } from './lib/harness.mjs';
import { openReplayRunner } from './lib/replays.mjs';

const roots = process.argv.slice(2);
if (roots.length === 0) roots.push(path.join(GAME, 'GameData'));

function* replays(at) {
  const stat = fs.statSync(at);
  if (stat.isFile()) {
    yield at;
    return;
  }
  for (const entry of fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(at, entry.name);
    if (entry.isDirectory()) yield* replays(full);
    else if (/\.replay\.gbx$/i.test(entry.name)) yield full;
  }
}

const drive = await openReplayRunner();

/* the game version that recorded the replay, null without an XML header */
function recordedBy(bytes) {
  const head = bytes.subarray(0, Math.min(bytes.length, 4096)).toString('latin1');
  const header = /<header type="replay"[^>]*>/.exec(head);
  if (!header) return null;
  return /exever="([^"]*)"/.exec(header[0])?.[1] ?? '';
}

const counts = { match: 0, differ: 0, unfinished: 0, other: 0, error: 0 };
const failures = [];
const start = performance.now();
for (const root of roots) {
  for (const file of replays(root)) {
    const bytes = fs.readFileSync(file);
    const { recorded, simulated } = drive(bytes);

    const name = path.relative(root, file) || path.basename(file);
    const version = recordedBy(bytes);
    let verdict;
    if (version !== null && !version.startsWith('2.11')) verdict = 'other';
    else if (recorded === -2 || simulated === -2) verdict = 'error';
    else if (recorded < 0) verdict = 'unfinished';
    else verdict = simulated === recorded ? 'match' : 'differ';
    counts[verdict]++;
    if (verdict === 'differ') failures.push(`${name}: recorded ${recorded}, simulated ${simulated}`);
    if (verdict === 'differ' || process.env.VERBOSE) console.log(`${verdict.padEnd(10)} ${String(recorded).padStart(7)} ${String(simulated).padStart(7)}  ${name}`);
  }
}

const total = Object.values(counts).reduce((a, b) => a + b, 0);
const seconds = ((performance.now() - start) / 1000).toFixed(1);
console.log(`${total} replays in ${seconds} s: ${counts.match} match, ${counts.differ} differ, ${counts.unfinished} not finished in the game, ${counts.other} recorded by another game version, ${counts.error} with a map the library cannot read`);
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
