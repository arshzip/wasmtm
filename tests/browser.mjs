// End-to-end check in Chrome: the real page, its fixed-step loop and its
// input handling.
//
//  - A01-Race: the map's replay drives the player's car through the page's
//    loop: the checkpoint counter counts up, the finish time appears and
//    equals the replay's recorded time.
//  - Backspace puts the car back at the last checkpoint (twice to the same
//    place, near where the counter went up); Enter restarts cleanly.
//  - After the finish the end screen shows the time and replays the run.
//  - Steering turns the front wheels; the ghost replays a run exactly.
//  - Three more maps open (one of Bay, its own car and
//    packs) in the same page session and each finishes with its replay's time.
//
// Needs Chrome (CHROME=... to choose) and the game install. Starts the Vite
// dev server unless URL is given (e.g. the production build on tools/serve.mjs).
//
//   node tests/browser.mjs [URL] [--headed] [--shots DIR]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { launchChrome } from './lib/chrome.mjs';
import { check, failures } from './lib/harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const headed = args.includes('--headed');
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args[shotsAt + 1] : null;
let url = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--shots');

let server = null;
if (!url) {
  const { createServer } = await import('vite');
  server = await createServer({
    configFile: path.join(here, '../packages/web/vite.config.ts'),
    root: path.join(here, '../packages/web'),
    server: { port: 5199, strictPort: false },
    logLevel: 'error',
  });
  await server.listen();
  url = server.resolvedUrls.local[0];
}
if (shots) fs.mkdirSync(shots, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const page = await launchChrome({ headless: !headed });
const W = 'window.__wasmtm';

async function waitReady(name) {
  await page.waitFor(
    `(${W} && ${W}.map && ${W}.map.name === ${JSON.stringify(name)} && !${W}.loading) || !document.getElementById('error').hidden`,
    180000,
  );
  const error = await page.eval(`document.getElementById('error').hidden ? '' : document.getElementById('error').textContent`);
  if (error) throw new Error(`page error: ${error}`);
}

const state = () =>
  page.eval(`({ pos: ${W}.state.pos.toArray(), speed: ${W}.state.speed, race: ${W}.state.raceTimeMs,
    cp: ${W}.state.checkpoints, finished: ${W}.state.finished, finish: ${W}.state.finishTimeMs,
    respawns: ${W}.state.respawns, replaying: ${W}.replaying })`);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const hud = (id) => page.eval(`document.getElementById(${JSON.stringify(id)}).textContent`);

/** Plays the map's replay in the page until the finish; returns what was seen. */
async function playToFinish(timeoutMs = 120000) {
  await page.eval(`${W}.playReplay()`);
  await page.waitFor(`${W}.replaying && ${W}.state.raceTimeMs === 0`, 10000, 20);
  const seen = { checkpoints: [], cpPositions: [] };
  const end = Date.now() + timeoutMs;
  let last = -1;
  for (;;) {
    const s = await state();
    if (s.cp !== last) {
      if (s.cp > last && last >= 0) {
        seen.checkpoints.push(s.cp);
        seen.cpPositions.push(s.pos);
      }
      last = s.cp;
    }
    if (s.finished) return { ...seen, final: s };
    if (Date.now() > end) return { ...seen, final: s, timedOut: true };
    await sleep(15);
  }
}

/* finish times of the maps' replays, as the library simulates them (tests/partial-packs.mjs) */
const recorded = { 'A01-Race': 24540, 'A02-Race': 16250, 'A05-Race': 16910, 'United/Race/Bay/White/BayA1': 17220 };

try {
  await page.goto(`${url}?map=A01-Race`);
  const t0 = Date.now();
  await waitReady('A01-Race');
  const metrics = await page.eval(`${W}.map.metrics`);
  console.log(`A01-Race ready in ${Date.now() - t0} ms (page metrics ${JSON.stringify(metrics)})`);
  const info = await page.eval(`${W}.map.info`);
  await sleep(500);
  if (shots) await page.screenshot(path.join(shots, 'a01-start.png'));
  const start = await state();

  /* steering turns the front wheels (after the countdown) */
  await page.waitFor(`${W}.state.raceTimeMs > 200`, 10000, 50);
  await page.key('keyDown', 'ArrowRight');
  await sleep(400);
  const wheels = await page.eval(`${W}.wheels()`);
  if (shots) await page.screenshot(path.join(shots, 'a01-steer-right.png'));
  await page.key('keyUp', 'ArrowRight');
  await page.press('Enter');
  await sleep(300);
  const steerAngles = [0, 1, 2, 3].map((i) => wheels[1 + i * 4]);
  check('steering turns two wheels', steerAngles.filter((a) => Math.abs(a) > 0.05).length === 2,
    steerAngles.map((a) => a.toFixed(3)).join(' '));

  /* a full lap with the replay's inputs */
  const lap = await playToFinish();
  console.log(`checkpoints seen ${lap.checkpoints.join(',')}; final ${JSON.stringify(lap.final)}`);
  check('checkpoint counter counts each checkpoint', lap.checkpoints.length === info.checkpoints &&
    lap.checkpoints.every((c, i) => c === i + 1), `${lap.checkpoints.length}/${info.checkpoints}`);
  check('finish time appears', (await hud('finish')).startsWith('finish '), await hud('finish'));
  check('finish time equals the replay', lap.final.finish === recorded['A01-Race'], `${lap.final.finish} ms`);
  if (shots) await page.screenshot(path.join(shots, 'a01-finish.png'));

  /* the end screen: after a moment at the line, the run's time and its replay */
  await page.waitFor(`${W}.phase() === 'podium'`, 10000, 50);
  check('end screen shows the run', (await hud('end-new')) === '0:24.54' && !(await page.eval(`document.getElementById('endscreen').hidden`)),
    await hud('end-new'));
  await page.waitFor(`${W}.state.raceTimeMs > 1000`, 10000, 50);
  check('end screen replays the run', await page.eval(`${W}.replaying && !${W}.state.finished`));
  if (shots) await page.screenshot(path.join(shots, 'a01-endscreen.png'));

  /* restart (behind the curtain) */
  await page.press('Enter');
  await sleep(600);
  const restarted = await state();
  check('Enter restarts: checkpoints, timer, finish', restarted.cp === 0 && restarted.race === 0 && !restarted.finished,
    JSON.stringify({ cp: restarted.cp, race: restarted.race, finished: restarted.finished }));
  check('Enter restarts: car at the start', dist(restarted.pos, start.pos) < 0.5, `${dist(restarted.pos, start.pos).toFixed(2)} m`);

  /* respawn at the last checkpoint: replay up to the first checkpoint, take over, drive off, respawn */
  await page.eval(`${W}.playReplay()`);
  await page.waitFor(`${W}.state.checkpoints >= 1`, 60000, 10);
  const atCheckpoint = (await state()).pos;
  await page.key('keyDown', 'ArrowLeft'); // a driving key ends the replay
  await page.key('keyDown', 'ArrowUp');
  await sleep(1500);
  await page.key('keyUp', 'ArrowLeft');
  await page.key('keyUp', 'ArrowUp');
  const away = await state();
  await page.press('Backspace');
  await sleep(400);
  const respawn1 = await state();
  await page.key('keyDown', 'ArrowRight');
  await page.key('keyDown', 'ArrowUp');
  await sleep(1200);
  await page.key('keyUp', 'ArrowRight');
  await page.key('keyUp', 'ArrowUp');
  await page.press('Backspace');
  await sleep(400);
  const respawn2 = await state();
  console.log(`checkpoint at ${atCheckpoint.map((v) => v.toFixed(1))}, drove to ${away.pos.map((v) => v.toFixed(1))}, ` +
    `respawned at ${respawn1.pos.map((v) => v.toFixed(1))} and ${respawn2.pos.map((v) => v.toFixed(1))}`);
  check('Backspace respawns', respawn2.respawns >= 2 && respawn1.cp === 1, `respawns ${respawn2.respawns}, cp ${respawn1.cp}`);
  check('respawn point is the same each time', dist(respawn1.pos, respawn2.pos) < 1.5, `${dist(respawn1.pos, respawn2.pos).toFixed(2)} m`);
  check('respawn point is the last checkpoint', dist(respawn1.pos, atCheckpoint) < 40, `${dist(respawn1.pos, atCheckpoint).toFixed(1)} m from where it was passed`);
  check('respawn leaves where the car drove to', dist(away.pos, respawn1.pos) > 5, `${dist(away.pos, respawn1.pos).toFixed(1)} m`);
  if (shots) await page.screenshot(path.join(shots, 'a01-respawn.png'));

  /* the ghost: the map's replay as the ghost while the car drives the same
     inputs: both must be at the same place (the simulation is deterministic) */
  await page.eval(`${W}.ghostFromReplay()`);
  await sleep(300);
  await page.eval(`${W}.playReplay()`);
  await page.waitFor(`${W}.replaying && ${W}.state.raceTimeMs === 0`, 10000, 20);
  await page.waitFor(`${W}.state.raceTimeMs >= 12000`, 60000, 10);
  const pair = await page.eval(`({ car: ${W}.state.pos.toArray(), ghost: ${W}.ghost() })`);
  check('ghost drives the same run', pair.ghost.active && dist(pair.car, pair.ghost.pos) < 0.01,
    `${dist(pair.car, pair.ghost.pos).toFixed(4)} m apart`);
  check('sound samples decode', (await page.eval(`${W}.audio.stats().failed`)) === 0,
    JSON.stringify(await page.eval(`${W}.audio.stats()`)));
  await page.press('Enter');

  /* more maps in the same session, one in another environment */
  for (const name of ['A02-Race', 'A05-Race', 'United/Race/Bay/White/BayA1']) {
    const before = Date.now();
    await page.eval(`void ${W}.loadMap(${JSON.stringify(name)})`);
    await sleep(100);
    await waitReady(name);
    const m = await page.eval(`${W}.map`);
    console.log(`${name} ready in ${Date.now() - before} ms (${JSON.stringify(m.metrics)})`);
    await sleep(300);
    if (shots) await page.screenshot(path.join(shots, `${name.split('/').pop().toLowerCase()}-start.png`));
    const run = await playToFinish();
    check(`${name} opens and finishes with the replay's time`,
      run.final.finished && run.checkpoints.length === m.info.checkpoints && run.final.finish === recorded[name],
      `finish ${run.final.finish} ms (replay ${recorded[name]}), ${run.checkpoints.length}/${m.info.checkpoints} checkpoints`);
  }

  /* a later visit: the game files come from the device's copy, none is
     asked of the server (the file list alone is checked again) */
  const tAgain = Date.now();
  await page.goto(`${url}?map=A01-Race`);
  await waitReady('A01-Race');
  const again = await page.eval(
    `(() => { const all = performance.getEntriesByType('resource').filter((e) => e.name.includes('/game/')); return { requests: all.length, bytes: all.reduce((s, e) => s + (e.transferSize || 0), 0) }; })()`,
  );
  check('a later visit asks the server for no game files', again.requests === 0 && again.bytes === 0, `${again.requests} requests, ${again.bytes} bytes; ready in ${Date.now() - tAgain} ms`);

  const frames = await page.eval(`${W}.frameStats()`);
  console.log(`frame times (last ${frames.frames}): mean ${frames.meanMs.toFixed(1)} ms, p95 ${frames.p95Ms.toFixed(1)} ms` +
    `${headed ? '' : ' (headless: not representative)'}`);
  const errors = page.console.filter((l) => l.startsWith('error') || l.startsWith('exception'));
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (error) {
  check('browser run', false, error.message);
} finally {
  await page.close();
  await server?.close();
}

if (failures()) process.exit(1);
