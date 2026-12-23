// Replay parity: the WebAssembly build must reproduce the native build's
// finish times for these replays. Run: node tests/replay-parity.mjs
import createTmufModule from '../build/wasm/tmuf_web.js';

const GAME = process.env.WASMTM_GAME ?? new URL('../game-install/app', import.meta.url).pathname;
const PACKS = `${GAME}/Packs`;
const ROOT = `${GAME}/GameData/Tracks`;

const cases = [
  ['Campaigns/United/Race/Stadium/White/StadiumA5.Replay.gbx', 22450],
  ['Campaigns/United/Race/Bay/White/BayA1.Replay.gbx', 17220],
  ['Campaigns/United/Race/Coast/White/CoastA3.Replay.gbx', 18260],
  ['Campaigns/United/Stunts/StuntA1(235).Replay.gbx', 19620],
];

const module = await createTmufModule();

let failed = 0;
for (const [relative, expected] of cases) {
  const replay = `${ROOT}/${relative}`;
  const got = module.ccall(
    'tmuf_web_run_replay',
    'number',
    ['string', 'string'],
    [PACKS, replay],
  );
  const name = relative.split('/').pop();
  const pass = got === expected;
  if (!pass) failed++;
  console.log(`${name} ${expected} ${got} ${pass ? 'PASS' : 'FAIL'}`);
}

if (failed) {
  console.error(`${failed} of ${cases.length} replays failed`);
  process.exit(1);
}
