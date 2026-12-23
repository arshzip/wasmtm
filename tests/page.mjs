// The page in Chrome without the game: its real code and the published
// site's real Worker, over a stand-in for the WASM module and its files
// (tests/lib/fake-engine.js). Loading and its failures, what is kept on the
// device, the menus with keys and gamepads, records, campaigns, hotseat,
// ghosts, settings and a lost graphics context.
// (tests/browser.mjs is the test with the game itself.)
//
//   node tests/page.mjs [--headed] [--shots DIR]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { createServer } from 'vite';

import { launchChrome } from './lib/chrome.mjs';
import { check, failures } from './lib/harness.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* ---- the Worker over the site's data, in memory ---- */

const PART = 64 * 1024;
const PACK_BYTES = 1024 * 1024;
const maps = ['Nations/White/A01-Race', 'Nations/White/A02-Race', 'Nations/Green/B01-Race', 'Nations/Green/B02-Race', 'StarTrack/Bay/White/StarBayA1', 'StarTrack/Bay/White/StarBayA2', 'United/Stunts/StuntsA1'];
const objects = new Map();
const manifest = maps.map((m) => `Tracks/Campaigns/${m}.Challenge.Gbx`);
const files = { 'packs/packlist.dat': { size: 10, parts: 1 } };
objects.set('_parts/packs/packlist.dat/0', Buffer.alloc(10));
for (const name of ['game', 'resource', 'stadium', 'island', 'bay', 'coast', 'alpine', 'rally', 'speed']) {
  files[`packs/${name}.pak`] = { size: PACK_BYTES, parts: PACK_BYTES / PART };
  for (let i = 0; i < PACK_BYTES / PART; i++) objects.set(`_parts/packs/${name}.pak/${i}`, Buffer.alloc(PART, i));
}
const put = (key, text) => {
  objects.set(key, Buffer.from(text));
  files[key] = { size: objects.get(key).length, parts: 0 };
};
for (const m of maps) put(`gamedata/tracks/campaigns/${m.toLowerCase()}.challenge.gbx`, JSON.stringify({ name: m.split('/').pop() }));
put('gamedata/tracks/campaigns/nations/white/a01-race.replay.gbx', 'replay');
put('gamedata/tracks/campaigns/startrack/bay/white/starbaya1.replay.gbx', 'replay');
put('hints/a02-race.json', JSON.stringify({ 'Stadium.pak': '0,4-5,10,26,34,36' }));
/* a second of a low tone, for the races' music (a browser plays it whatever its name) */
const tone = Buffer.alloc(44 + 8000);
tone.write('RIFF', 0); tone.writeUInt32LE(36 + 8000, 4); tone.write('WAVEfmt ', 8); tone.writeUInt32LE(16, 16); tone.writeUInt16LE(1, 20); tone.writeUInt16LE(1, 22);
tone.writeUInt32LE(8000, 24); tone.writeUInt32LE(8000, 28); tone.writeUInt16LE(1, 32); tone.writeUInt16LE(8, 34); tone.write('data', 36); tone.writeUInt32LE(8000, 40);
for (let i = 0; i < 8000; i++) tone[44 + i] = 128 + 20 * Math.sin(i / 10);
for (const name of ['Skins/Stadium/Music/Race/Race.ogg']) {
  manifest.push(name);
  objects.set(`gamedata/${name.toLowerCase()}`, tone);
  files[`gamedata/${name.toLowerCase()}`] = { size: tone.length, parts: 0 };
}
objects.set('wasmtm-index.json', Buffer.from(JSON.stringify({ partBytes: PART, manifest, files, hints: true })));

const worker = (await import('../worker/index.js')).default;
/* files of the built site under tm/ that are not the app's (tools/maps/site-data.mjs) */
const siteFiles = new Map();
/* no kits yet: they come with the game's checks */
siteFiles.set('data/maps.json', Buffer.from(JSON.stringify({ kits: {} })));
globalThis.caches = { default: { match: async () => undefined, put: async () => undefined } };
const env = {
  /* the site's own files the Worker reads: siteFiles, and the library's copy (objects) */
  ASSETS: {
    fetch: async (request) => {
      const at = decodeURIComponent(new URL(request.url).pathname).replace(/^\/tm\//, '');
      const b = siteFiles.get(at) ?? (at.startsWith('data/library/') ? objects.get(at.slice('data/library/'.length)) : undefined);
      return b ? new Response(b, { headers: { ETag: '"s1"' } }) : new Response('', { status: 404 });
    },
  },
};
/* what the server does wrong: path pattern -> how many more times */
const trouble = [];
const asked = [];

const standIn = {
  name: 'stand-in-game',
  enforce: 'pre',
  resolveId(id) {
    if (id.endsWith('build/wasm/browser/tmuf.js')) return path.join(here, 'lib/fake-engine.js');
    if (id.includes('tmuf.wasm')) return '\0no-wasm';
  },
  load(id) {
    if (id === '\0no-wasm') return 'export default ""';
  },
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const url = req.originalUrl ?? req.url;
      if (url.startsWith('/tm/blank')) {
        res.setHeader('Content-Type', 'text/html');
        return res.end('<!doctype html><title>blank</title>');
      }
      if (/^\/tm\/data\//.test(url) && !/^\/tm\/data\/(kits\/|game\/|game-manifest)/.test(url)) {
        asked.push(url);
        const busy = trouble.find((x) => x.left > 0 && x.match.test(url));
        if (busy) {
          busy.left--;
          res.statusCode = 503;
          return res.end('busy');
        }
        const b = siteFiles.get(url.split('?')[0].slice('/tm/'.length));
        res.statusCode = b ? 200 : 404;
        return res.end(b ?? 'not found');
      }
      if (!/^\/tm\/data\//.test(url)) return next();
      asked.push(url);
      const t = trouble.find((x) => x.left > 0 && x.match.test(url));
      if (t) {
        t.left--;
        if (t.cut) return res.destroy();
        res.statusCode = 503;
        return res.end('trouble');
      }
      const answer = await worker.fetch(new Request(`http://x${url}`, { method: req.method, headers: req.headers }), env, { waitUntil() {} });
      res.statusCode = answer.status;
      answer.headers.forEach((v, k) => res.setHeader(k, v));
      res.end(Buffer.from(await answer.arrayBuffer()));
    });
  },
};
const server = await createServer({
  configFile: false,
  root: path.join(here, '../packages/web'),
  base: '/tm/',
  plugins: [standIn],
  server: { port: 5198, fs: { allow: [path.join(here, '..')] }, hmr: false },
  logLevel: 'error',
});
await server.listen();
const url = server.resolvedUrls.local[0];

/* ---- the page ---- */

const page = await launchChrome({ headless: !args.includes('--headed') });
/* what the page keeps is tested, not the browser's own cache */
await page.send('Network.enable');
await page.send('Network.setCacheDisabled', { cacheDisabled: true });
const W = 'window.__wasmtm';
const shot = async (name) => shots && page.screenshot(path.join(shots, `${name}.png`));
const visible = (id) => page.eval(`!document.getElementById('${id}').hidden && document.getElementById('${id}').offsetParent !== null || getComputedStyle(document.getElementById('${id}')).position === 'fixed' && !document.getElementById('${id}').hidden`);
const text = (id) => page.eval(`document.getElementById('${id}').textContent`);
const ready = (name) => page.waitFor(`${W} && ${W}.map && ${W}.map.name === '${name}' && !${W}.loading && ${W}.bootMs > 0`, 30000, 50);
const racing = () => page.waitFor(`${W}.state.raceTimeMs > 100`, 15000, 20);
const focused = () => page.eval(`document.activeElement?.id || document.activeElement?.dataset?.map || ''`);
/* a gamepad in the page's hands: which of its buttons are down, where its stick is */
const PAD_ID = 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';
const padState = (down = [], x = 0, id = PAD_ID) =>
  page.eval(`navigator.getGamepads = () => [{ id: ${JSON.stringify(id)}, index: 0, connected: true, mapping: 'standard', axes: [${x}, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: ${JSON.stringify(down)}.includes(i), value: ${JSON.stringify(down)}.includes(i) ? 1 : 0 })) }]`);
const padPress = async (...down) => {
  await padState(down);
  await sleep(90);
  await padState();
  await sleep(90);
};
const click = (id) => page.eval(`document.getElementById('${id}').click()`);
/* the share of the canvas that is not black, from what is on the screen */
const lit = async () => {
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
  return page.eval(`(async () => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,${data}')).blob()); const c = new OffscreenCanvas(64, 36); const x = c.getContext('2d'); x.drawImage(i, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] + d[k + 1] + d[k + 2] > 60) n++; return n / (64 * 36); })()`);
};

try {
  /* ---- an older version's copy of the game files ---- */
  await page.goto(`${url}blank`);
  await page.waitFor(`document.title === 'blank'`);
  await page.eval(`(async () => {
    localStorage.setItem('wasmtm:pb:v1:uid-B01-Race', JSON.stringify({ time: 7777, checkpoints: [3000, 7777], inputs: [900, 1, 0, 0, 0, 0], date: 5 }));
    const db = await new Promise((resolve) => { const q = indexedDB.open('wasmtm-game', 3); q.onupgradeneeded = () => { for (const s of ['files', 'sizes', 'ranges', 'meta']) q.result.createObjectStore(s); }; q.onsuccess = () => resolve(q.result); });
    const answer = new Uint8Array(4 * 1024 * 1024).fill(9);
    const tx = db.transaction(['ranges', 'meta'], 'readwrite');
    tx.objectStore('meta').put('2', 'epoch');
    for (let i = 0; i < 40; i++) tx.objectStore('ranges').put({ end: 500000 + i * 100 + 50, bytes: answer.subarray(i * 50, i * 50 + 50) }, ['Packs/Speed.pak', 500000 + i * 100]);
    await new Promise((resolve) => (tx.oncomplete = resolve));
    db.close();
  })()`);

  /* ---- the first visit ---- */
  /* (a headless Chrome refuses fullscreen: as if it had not) */
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.locked = []; Element.prototype.requestFullscreen = async () => undefined; if (window.Keyboard) Keyboard.prototype.lock = async (keys) => { window.locked.push(String(keys)); };` });
  await page.goto(`${url}`);
  await page.waitFor(`document.getElementById('title') && !document.getElementById('title').hidden`, 30000, 20);
  check('the title comes first, before the map is there', !(await visible('loading')));
  await ready('A01-Race');
  await page.waitFor(`${W}.phase() === 'attract' && ${W}.replaying && ${W}.state.speed > 1`, 10000, 50);
  check('a replay drives behind it', (await visible('title')) && !(await visible('hud')));
  await shot('title');
  const rounds = await page.eval(`${W}.map.metrics.mapLoadRounds`);
  check('with a file list the map loads in one round', rounds === 1, `${rounds} rounds`);
  const copy = await page.eval(`(async () => {
    const db = await new Promise((resolve) => { const q = indexedDB.open('wasmtm-game'); q.onsuccess = () => resolve(q.result); });
    const all = (s, m) => new Promise((resolve) => { const q = db.transaction(s).objectStore(s)[m](); q.onsuccess = () => resolve(q.result); });
    const ranges = await all('ranges', 'getAll');
    const out = { ranges: ranges.length, ends: (await all('ends', 'getAllKeys')).length, old: (await all('ranges', 'getAllKeys')).filter((k) => k[0] === 'Packs/Speed.pak' && k[1] >= 500000).length,
      wasted: ranges.reduce((s, r) => s + r.bytes.buffer.byteLength - r.bytes.byteLength, 0) };
    db.close();
    return out;
  })()`);
  check('the device keeps the bytes of each range and no more', copy.wasted === 0 && copy.ends === copy.ranges, JSON.stringify(copy));
  check('an older copy is made smaller, not thrown away', copy.old === 40, `${copy.old} ranges`);

  /* ---- a race ---- */
  await page.press('KeyX', 'x');
  await page.waitFor(`!document.getElementById('home').hidden`, 3000, 20);
  check('any key goes to the home menu', (await focused()) === 'home-continue' && (await page.eval(`document.getElementById('home-continue').textContent`)).startsWith('Continue'), `${await focused()} ${await text('home-continue')}`);
  check('going fullscreen, the page takes Esc for itself', (await page.eval(`window.locked.join()`)) === 'Escape');
  await page.press('ArrowUp');
  const wrapped = await focused();
  await page.press('ArrowDown');
  check('its list goes round', wrapped === 'home-fullscreen' && (await focused()) === 'home-continue', wrapped);
  check('it has About, out to the about page', (await visible('home-about')) && (await text('home-about')).includes('About') && (await text('home-about')).includes('↗'), await text('home-about'));
  check('the menu sounds are there', (await page.eval(`${W}.audio.stats().menu`)) === 4);
  check('no music comes with the page', (await page.eval(`${W}.music.stats().playing`)) === null && !(await visible('home-music')), JSON.stringify(await page.eval(`${W}.music.stats()`)));
  await shot('home');
  check('and the pause menu has fullscreen', (await page.eval(`!document.getElementById('pause-fullscreen').hidden`)));
  await page.eval(`document.getElementById('home-continue').focus()`);
  await page.press('Enter');
  await page.waitFor(`!${W}.menus.open && ${W}.phase() === 'race'`, 10000, 50);
  await page.waitFor(`${W}.state.raceTimeMs > 0`, 15000, 20);
  check('and none in the race', (await page.eval(`${W}.music.stats().wanted`)) === null);
  await page.key('keyDown', 'ArrowUp');
  /* a small window: without a GPU a frame of a large one takes more ticks
     than the loop catches up on, and there is nothing between them to see */
  const size = (width, height) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await size(240, 135);
  await sleep(1200);
  const drawn = await page.eval(`new Promise((resolve) => { const out = []; let n = 0; const f = () => { out.push([${W}.drawn.pos.z, ${W}.state.pos.z, ${W}.state.speed]); if (++n < 30) requestAnimationFrame(f); else resolve(out); }; requestAnimationFrame(f); })`);
  if (args.includes('--verbose')) console.log(JSON.stringify(drawn.map((d) => d.map((v) => Number(v.toFixed(4))))));
  check('the car is drawn between the last two ticks', drawn.every(([z, last, v]) => z <= last + 1e-3 && z >= last - v * 0.0105 - 1e-3) && drawn.some(([z, last]) => last - z > 1e-3));
  await size(1280, 720);
  await sleep(300);
  await shot('race');
  check('the GPU takes the pictures as they are', (await page.eval(`(() => { const t = []; ${W}.scene.traverse((o) => { if (o.material?.map?.isCompressedTexture) t.push(o); }); return t.length; })()`)) > 0,
    JSON.stringify(await page.eval(`${W}.textureStats()`)));
  await page.waitFor(`${W}.state.finished`, 20000, 20);
  await page.key('keyUp', 'ArrowUp');
  const time = await page.eval(`${W}.state.finishTimeMs`);
  await page.waitFor(`${W}.phase() === 'medal'`, 10000, 50);
  await shot('medal');
  await page.press('Enter');
  await page.waitFor(`${W}.phase() === 'podium'`, 10000, 50);
  await sleep(300);
  await shot('end');
  check('the end screen has a way back to the campaigns', await visible('end-campaigns'));
  check('the end screen shows each medal\'s time', (await page.eval(`[...document.querySelectorAll('#end-coins .end-coin > span')].map((s) => s.textContent).join(' ')`)).split(' ').filter((t) => /^\d+:\d\d\.\d\d$/.test(t)).length === 4);
  check('the end screen starts at "improve"', (await focused()) === 'end-improve');

  /* ---- the run saved: as the game's replay, and as a video ---- */
  let filmBytes = null;
  const downloads = fs.mkdtempSync('/tmp/wasmtm-saved-');
  await page.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  const saved = async (ending, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
      const name = fs.readdirSync(downloads).find((f) => f.endsWith(ending));
      if (name) return fs.readFileSync(path.join(downloads, name));
    }
    return null;
  };
  await page.eval(`document.getElementById('end-save').click()`);
  await page.waitFor(`!document.getElementById('save').hidden`, 5000, 50);
  check('Save opens its choices', (await focused()) === 'save-replay');
  await page.eval(`document.getElementById('save-replay').click()`);
  const replayFile = await saved('.Replay.Gbx', 10000);
  check('the run is saved as a .Replay.Gbx', replayFile !== null && replayFile.subarray(0, 3).toString() === 'GBX', replayFile ? `${replayFile.length} bytes` : 'none');
  await page.waitFor(`[480, 720, 1080].some((h) => !document.getElementById('save-video-' + h).disabled) || !document.getElementById('save-no-video').hidden`, 10000, 50);
  const canFilm = await page.eval(`!document.getElementById('save-video-480').disabled`);
  check('this Chrome can make a video', canFilm);
  if (canFilm) {
    /* the stand-in has no sounds of its own: the game's, so the film has some to mix */
    await page.eval(`${W}.ownSounds()`);
    await page.eval(`document.getElementById('save-video-480').click()`);
    const video = await saved('.mp4', 240000);
    const box = video ? video.indexOf(Buffer.from('wasmtm-run-box-1')) : -1;
    check('the video is an MP4', video !== null && video.subarray(4, 8).toString() === 'ftyp', video ? `${(video.length / 1e6).toFixed(2)} MB` : 'none');
    check('the video has a sound track', video !== null && (video.indexOf(Buffer.from('mp4a')) > 0 || video.indexOf(Buffer.from('Opus')) > 0));
    const loudness = await page.eval(`${W}.filmLoudness`);
    check('and the engine is heard through the race', loudness > 0.02, loudness.toFixed(4));
    check('the video carries its run and replay', box > 0 && video.indexOf(Buffer.from('"app":"wasmtm"'), box) > 0 && video.indexOf(Buffer.from('GBX'), box) > 0);
    await page.waitFor(`document.getElementById('film').hidden && !document.getElementById('save').hidden`, 10000, 50);
    if (video && shots) fs.writeFileSync(path.join(shots, 'film.mp4'), video);
    filmBytes = video;
    const canvas = await page.eval(`(() => { const c = document.querySelector('canvas'); return [c.width / innerWidth, c.height / innerHeight, c.style.width, innerWidth + 'px']; })()`);
    check('the page draws at its own size again', Math.abs(canvas[0] - canvas[1]) < 0.01 && canvas[2] === canvas[3], JSON.stringify(canvas));
  }
  await page.eval(`document.getElementById('save-back').click()`);
  await page.waitFor(`document.getElementById('save').hidden`, 5000, 50);
  fs.rmSync(downloads, { recursive: true, force: true });
  await page.eval(`document.getElementById('end-improve').focus()`);
  await page.press('Enter');
  await page.waitFor(`${W}.phase() === 'race' && ${W}.state.raceTimeMs === 0`, 10000, 20);

  /* ---- the replay viewer ---- */
  await page.eval(`${W}.playReplay()`);
  await page.waitFor(`${W}.replaying && !document.getElementById('viewer').hidden`, 10000, 20);
  await page.waitFor(`${W}.state.worldTimeMs > 3000`, 15000, 20);
  await shot('viewer');
  await page.eval(`document.getElementById('viewer-play').click()`);
  await sleep(100);
  const pausedAt = await page.eval(`${W}.state.worldTimeMs`);
  await sleep(500);
  check('the viewer pauses the run', (await page.eval(`${W}.state.worldTimeMs`)) === pausedAt && (await page.eval(`document.getElementById('viewer').classList.contains('paused')`)));
  /* the slider runs from the start ("GO"), in ticks */
  await page.eval(`(() => { const s = document.getElementById('viewer-seek'); s.value = '300'; s.dispatchEvent(new Event('input')); })()`);
  await page.waitFor(`${W}.state.worldTimeMs === 5600`, 5000, 20);
  check('and puts it where the slider says', (await page.eval(`${W}.state.worldTimeMs`)) === 5600 && (await page.eval(`${W}.replaying`)));
  await page.press('KeyJ', 'j');
  await page.waitFor(`${W}.state.worldTimeMs === 600`, 5000, 20);
  check('J goes back five seconds', (await page.eval(`${W}.state.worldTimeMs`)) === 600);
  await page.eval(`document.querySelector('#viewer [data-view="car"]').click()`);
  await sleep(150);
  const inCar = await page.eval(`(() => ({ car: ${W}.scene.getObjectByName('car').visible, camera: Math.hypot(${W}.camera.position.x - ${W}.state.pos.x, ${W}.camera.position.y - ${W}.state.pos.y, ${W}.camera.position.z - ${W}.state.pos.z) }))()`);
  check('"In the car" is the car\'s own view', !inCar.car && inCar.camera < 1.5, JSON.stringify(inCar));
  await shot('viewer-car');
  await page.eval(`document.querySelector('#viewer [data-view="chase"]').click()`);
  /* (a small window, so that the stand-in's frames keep up) */
  await page.send('Emulation.setDeviceMetricsOverride', { width: 240, height: 135, deviceScaleFactor: 1, mobile: false });
  const rateAt = async (speed) => {
    await page.eval(`document.querySelector('#viewer [data-speed="${speed}"]').click()`);
    await sleep(300);
    const a = await page.eval(`[${W}.state.worldTimeMs, performance.now()]`);
    await sleep(1000);
    const b = await page.eval(`[${W}.state.worldTimeMs, performance.now()]`);
    return (b[0] - a[0]) / (b[1] - a[1]);
  };
  await page.eval(`(() => { const s = document.getElementById('viewer-seek'); s.value = '10'; s.dispatchEvent(new Event('input')); })()`);
  await page.waitFor(`${W}.state.worldTimeMs === 2700`, 5000, 20);
  await page.eval(`document.getElementById('viewer-play').click()`);
  const normal = await rateAt(0.25);
  const fast = await rateAt(0.5);
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  check('½× runs it twice as fast as ¼×', fast / normal > 1.6 && fast / normal < 2.4, `${normal.toFixed(2)} ${fast.toFixed(2)}`);
  await page.eval(`document.querySelector('#viewer [data-speed="1"]').click()`);
  await shot('viewer-slow');
  await page.eval(`document.getElementById('viewer-drive').click()`);
  await sleep(100);
  check('"Drive from here" hands the car over', !(await page.eval(`${W}.replaying`)) && (await page.eval(`document.getElementById('viewer').hidden`)));
  await page.press('Enter');
  await page.waitFor(`${W}.phase() === 'race' && ${W}.state.raceTimeMs === 0`, 10000, 20);
  /* the run watched, raced as a ghost */
  await page.eval(`${W}.playReplay()`);
  await page.waitFor(`${W}.replaying && !document.getElementById('viewer').hidden`, 10000, 20);
  await page.eval(`document.getElementById('viewer-race').click()`);
  await page.waitFor(`!${W}.replaying && ${W}.phase() === 'race' && ${W}.state.worldTimeMs < 1000`, 5000, 20);
  await page.waitFor(`${W}.state.worldTimeMs > 3200`, 15000, 20);
  const against = await page.eval(`({ ghost: ${W}.ghost(), notice: document.getElementById('notice').textContent })`);
  check('"Race against it" races the run as a ghost, from the start', against.ghost.active && against.ghost.visible === true && /Racing against/.test(against.notice), JSON.stringify(against));
  check('the corner names the run raced against', /ghost: Author's run/.test(await text('status')), await text('status'));
  await sleep(600);
  const menuShown = () => page.eval(`getComputedStyle(document.getElementById('corner-menu')).opacity`);
  check('the Menu button is out of sight while racing', (await menuShown()) === '0', await menuShown());
  /* another ghost chosen: back to the setting's (three turns of G come back to it) */
  for (let i = 0; i < 3; i++) await page.press('KeyG', 'g');
  await page.press('Enter');
  await page.waitFor(`${W}.phase() === 'race' && ${W}.state.raceTimeMs === 0`, 10000, 20);

  /* ---- ghosts ---- */
  check('the best run is the ghost', (await page.eval(`${W}.ghost().active`)) && (await page.eval(`${W}.settings.values.ghost`)) === 'best' && (await text('status')).includes('your best ghost'), await text('status'));
  await page.press('KeyG', 'g');
  await page.waitFor(`${W}.settings.values.ghost === 'replay' && ${W}.ghost().active`, 5000, 20);
  await page.eval(`${W}.playReplay()`);
  await page.waitFor(`${W}.replaying && ${W}.state.raceTimeMs > 1500`, 20000, 20);
  const pair = await page.eval(`({ car: ${W}.state.pos.toArray(), ghost: ${W}.ghost() })`);
  check("the map's replay is the ghost", pair.ghost.active && Math.hypot(...pair.car.map((v, i) => v - pair.ghost.pos[i])) < 0.001, await text('notice'));
  await page.press('KeyG', 'g');
  await sleep(100);
  check('the ghost can be off', !(await page.eval(`${W}.ghost().visible`)) && (await text('status')).includes('ghost off'));

  /* ---- a gamepad takes over the replay ---- */
  await padState([7]);
  await page.waitFor(`!${W}.replaying`, 3000, 20).catch(() => undefined);
  check('a gamepad takes over the replay', !(await page.eval(`${W}.replaying`)));
  await padState([6]);
  await sleep(400);
  check('braking lights the tail lights', (await page.eval(`${W}.carLights().tail.value`)) > 1.2, String(await page.eval(`JSON.stringify(${W}.carLights())`)));
  await shot('brake');
  check('the page names the buttons of the pad in hand', (await page.eval(`document.body.classList.contains('pad') && document.body.dataset.padBrand === 'playstation' && document.querySelector('#pause [data-pad="0"]').textContent === '✕'`)));
  await page.eval(`navigator.getGamepads = () => []`);

  /* ---- settings ---- */
  await page.press('Escape');
  await page.waitFor(`!document.getElementById('pause').hidden`, 3000, 20);
  await click('pause-settings');
  check('the settings open', await visible('settings'));
  await shot('settings');
  await page.eval(`(() => { const [volume] = document.querySelectorAll('#settings input[type=range]'); volume.focus(); })()`);
  await page.press('ArrowLeft');
  for (let i = 0; i < 4; i++) await page.press('ArrowDown');
  await page.press('Enter');
  await page.eval(`document.querySelector('#settings [data-action=horn]').click()`);
  await page.press('KeyJ', 'j');
  await page.eval(`document.querySelector('#settings [data-action=accelerate]').click()`);
  await page.press('Escape');
  await page.eval(`(() => { const s = document.querySelectorAll('#settings select')[0]; s.value = 'low'; s.dispatchEvent(new Event('change')); })()`);
  const set = await page.eval(`${W}.settings.values`);
  check('settings change with the keys', Math.abs(set.volume - 0.65) < 1e-6 && set.muted === true && set.keys.horn[0] === 'KeyJ' && set.keys.accelerate.length === 2 && (await visible('settings')), JSON.stringify(set.keys.horn));
  await sleep(200);
  check('quality applies at once', (await page.eval(`${W}.frameStats().pixelRatio`)) === 0.75 && (await lit()) > 0.3, `${(await lit()).toFixed(2)} of the screen lit`);
  await page.press('Escape');
  check('Esc goes back to the pause menu', !(await visible('settings')) && (await visible('pause')));
  /* the same with a gamepad: along the list, a button chosen anew */
  await click('pause-settings');
  await padPress(5);
  await padPress(5);
  await padPress(5);
  const section = await page.eval(`document.activeElement.closest('.setting').querySelector('span').textContent`);
  for (let i = 0; i < 5; i++) await padPress(13);
  const row = await page.eval(`document.activeElement.dataset.pads`);
  await padPress(0);
  const asking = await page.eval(`document.activeElement.classList.contains('waiting')`);
  await padPress(10);
  const bound = await page.eval(`${W}.settings.values.padButtons`);
  check('a pad moves through the settings and takes a new button', section === 'Button names' && row === 'respawn' && asking && bound.respawn[0] === 10 && bound.respawn.length === 2, JSON.stringify([section, row, asking, bound.respawn]));
  await page.eval(`document.querySelector('#settings [data-pads=ghost]').focus()`);
  await padPress(0);
  await padPress(9);
  check('Start cancels, and is not to be had', (await page.eval(`JSON.stringify(${W}.settings.values.padButtons.ghost)`)) === '[5]' && (await visible('settings')));
  await shot('settings-pad');
  await padPress(1);
  check('B goes back', (await visible('pause')) && !(await visible('settings')));
  await padPress(9);
  check('Start goes on with the race', !(await page.eval(`${W}.menus.open`)));
  await page.eval(`navigator.getGamepads = () => []`);

  /* ---- the graphics go and come back ---- */
  await page.eval(`(() => { const gl = document.querySelector('#app canvas').getContext('webgl2'); window.lose = gl.getExtension('WEBGL_lose_context'); window.lose.loseContext(); })()`);
  await sleep(300);
  check('lost graphics are said', await visible('notice'), await text('notice'));
  await page.eval(`window.lose.restoreContext()`);
  await sleep(800);
  check('and the race waits', await visible('pause'));
  await page.eval(`document.getElementById('pause-resume').click()`);
  await sleep(500);
  const after = await lit();
  check('the picture comes back', after > 0.5, `${after.toFixed(2)} of the screen lit`);
  await shot('restored');

  /* ---- the next map ---- */
  const before = await page.eval(`${W}.textureStats()`);
  asked.length = 0;
  await page.eval(`${W}.loadMap('A02-Race')`);
  await ready('A02-Race');
  const stats = await page.eval(`${W}.textureStats()`);
  check('the last map\'s pictures are dropped', stats.count === before.count, JSON.stringify(stats));
  check("the server's file list is used", asked.some((u) => u.includes('/hints/a02-race.json')) && (await page.eval(`${W}.map.metrics.mapLoadRounds`)) === 1);

  /* ---- trouble ---- */
  trouble.push({ match: /b01-race/i, left: 2, cut: true });
  await page.eval(`void ${W}.loadMap('Nations/Green/B01-Race')`);
  await ready('Nations/Green/B01-Race');
  check('a few failed downloads do not show', !(await visible('error')));
  check('a record of before is still there', (await page.eval(`document.getElementById('medals').textContent`)).includes('0:07.77'));
  trouble.length = 0;
  trouble.push({ match: /a01-race\.replay/i, left: 99 });
  await page.eval(`(async () => { const db = await new Promise((r) => { const q = indexedDB.open('wasmtm-game'); q.onsuccess = () => r(q.result); }); const tx = db.transaction('files', 'readwrite'); tx.objectStore('files').clear(); await new Promise((r) => (tx.oncomplete = r)); db.close(); })()`);
  trouble.push({ match: /a02-race\.challenge/i, left: 4 });
  await page.eval(`void ${W}.loadMap('A02-Race')`);
  await page.waitFor(`!document.getElementById('error').hidden`, 30000, 50);
  check('a failed load says so and offers ways on', (await visible('error-retry')) && (await visible('error-maps')), await text('error'));
  await shot('error');
  await page.press('ArrowRight');
  await page.key('keyDown', 'Enter', 'Enter');
  await page.send('Input.dispatchKeyEvent', { type: 'char', text: '\r' });
  await page.key('keyUp', 'Enter', 'Enter');
  await sleep(200);
  check('another map can be chosen', (await visible('picker')) && !(await visible('loading')));
  await page.press('Escape');
  await sleep(400);
  check('the last map is still there', (await page.eval(`${W}.map.name`)) === 'Nations/Green/B01-Race' && (await visible('home')) && (await page.eval(`${W}.phase()`)) === 'attract');
  trouble.push({ match: /a02-race\.challenge/i, left: 4 });
  await page.eval(`void ${W}.loadMap('A02-Race')`);
  await page.waitFor(`!document.getElementById('error').hidden`, 30000, 50);
  await click('error-retry');
  await ready('A02-Race');
  check('trying again works', !(await visible('error')) && !(await visible('loading')));

  /* ---- the campaigns, and a map's intro ---- */
  trouble.length = 0;
  await page.press('Escape');
  await click('pause-home');
  await page.waitFor(`!document.getElementById('home').hidden && ${W}.phase() === 'attract'`, 5000, 20);
  check('the next medal to go for is the closest', (await page.eval(`document.getElementById('home-chase').hidden`)) === false, await text('home-chase'));
  await click('home-campaigns');
  await page.waitFor(`!document.getElementById('picker').hidden`, 3000, 20);
  await sleep(400);
  const at = await page.eval(`({ rail: [...document.querySelectorAll('.rail-item')].map((t) => t.textContent), levels: [...document.querySelectorAll('.level h3')].map((h) => h.firstChild.textContent), medal: document.querySelector('[data-map="A01-Race"] .map-medal').className })`);
  check('the campaigns are series with their levels', at.rail.join() === 'Nations,StarTrackBay,UnitedStunts,My maps' && at.levels.join() === 'White,Green', JSON.stringify(at));
  check('a won map shows its medal', /medal-(gold|author)/.test(at.medal), at.medal);
  await shot('campaigns');
  const here = await focused();
  await page.press('ArrowLeft');
  const left = await focused();
  await page.press('ArrowDown');
  const below = await focused();
  check('the arrows move over the maps', here === 'A02-Race' && left === 'A01-Race' && below === 'Nations/Green/B01-Race', [here, left, below].join(' '));
  await page.press('KeyE', 'e');
  check('E goes to the next campaign', (await focused()) === 'StarTrack/Bay/White/StarBayA1');
  await page.press('Enter');
  await ready('StarTrack/Bay/White/StarBayA1');
  await page.waitFor(`${W}.phase() === 'intro'`, 5000, 20);
  await sleep(900);
  check('a new map is flown over first', (await visible('intro')) && !(await visible('hud')) && (await page.eval(`${W}.state.raceTimeMs === 0 && ${W}.state.worldTimeMs === 0`)), await text('intro-campaign'));
  const height = await page.eval(`new Promise((resolve) => { let y = 0; let n = 0; const f = () => { y = Math.max(y, ${W}.camera.position.y); if (++n < 5) requestAnimationFrame(f); else resolve(y); }; f(); })`);
  await shot('intro');
  await page.press('Space', ' ');
  await page.waitFor(`${W}.phase() === 'race'`, 3000, 20);
  check('from high up, and a key skips it', height > 20, `${height.toFixed(0)} m`);
  /* out to sea: just under the horizon it is nearly the sky's colour, and no beam is a black shape */
  await page.eval(`${W}.setCamera([420, 30, 100], [2000, 22, 100])`);
  await sleep(700);
  await shot('sea');
  const strip = async () => {
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    return page.eval(`(async () => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,${data}')).blob()); const c = new OffscreenCanvas(1, 720); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(i, 200, 0, 900, 720, 0, 0, 1, 720); const d = x.getImageData(0, 0, 1, 720).data; const l = []; for (let k = 0; k < 720; k++) l.push(Math.round((d[k * 4] + d[k * 4 + 1] + d[k * 4 + 2]) / 3)); return l; })()`);
  };
  const column = await strip();
  const jump = Math.max(...column.slice(150, 500).map((v, i, l) => (i > 5 ? Math.abs(v - l[i - 6]) : 0)));
  check('the sea meets the sky without a line', jump < 40, `a step of ${jump} of 255`);
  await page.eval(`${W}.setCamera([0, 2, 18], [0, 5, 40])`);
  await sleep(500);
  await shot('beam');
  await page.eval(`${W}.setCamera(null)`);
  await page.eval(`(() => { const s = ${W}.settings; s.set({ unlock: true }); })()`);
  await page.press('Tab');
  await page.press('KeyQ', 'q');
  await sleep(200);
  const locks = await page.eval(`[...document.querySelectorAll('.map-tile.locked')].map((t) => t.dataset.map).join()`);
  check('levels can open one by one', locks === 'Nations/Green/B01-Race,Nations/Green/B02-Race', await page.eval(`document.querySelectorAll('.level h3')[1].textContent`));
  await page.eval(`document.querySelector('.map-tile.locked').click()`);
  check('a locked map is not raced', await visible('picker'));
  await page.eval(`${W}.settings.set({ unlock: false })`);
  await page.press('Escape');

  /* ---- hotseat, with a gamepad ---- */
  await page.press('Escape');
  await click('pause-home');
  await page.waitFor(`!document.getElementById('home').hidden`, 5000, 20);
  await sleep(300);
  await click('home-hotseat');
  await page.eval(`(() => { const t = [...document.querySelectorAll('#hotseat select')][1]; t.value = '1'; t.dispatchEvent(new Event('change')); const n = document.querySelector('#hotseat input'); n.value = 'Ada'; n.dispatchEvent(new Event('input')); })()`);
  await page.eval(`document.querySelector('#hotseat input').focus()`);
  await page.key('keyDown', 'KeyQ', 'q');
  await page.key('keyUp', 'KeyQ', 'q');
  check('a name can be typed', await visible('hotseat'));
  await shot('hotseat');
  await page.eval(`${W}.settings.set({ ghost: 'best' })`);
  const recordsBefore = await page.eval(`${W}.records.size`);
  await page.eval(`document.querySelector('#hotseat .menu-button').click()`);
  await page.waitFor(`!document.getElementById('turn').hidden`, 10000, 20);
  check('whose turn it is', (await text('turn-name')) === 'Ada', await text('turn-note'));
  await shot('turn');
  const drive = async (how) => {
    await padPress(0);
    await page.waitFor(`${W}.phase() === 'race' && !${W}.menus.open`, 5000, 20);
    await padState([7]);
    await how();
    await padState();
  };
  await drive(() => page.waitFor(`${W}.phase() === 'finished'`, 30000, 20));
  const ada = await page.eval(`${W}.state.finishTimeMs`);
  await page.waitFor(`!document.getElementById('turn').hidden`, 10000, 20);
  check('then the next player, the car back at the start', (await page.eval(`${W}.drawn.pos.z < 1 && document.getElementById('hud').hidden`)) && (await text('turn-name')) === 'Player 2' && (await text('turn-last')).startsWith('Ada: '), await text('turn-last'));
  await drive(async () => {
    await page.waitFor(`${W}.state.raceTimeMs > 800`, 15000, 20);
    check('the leader is the ghost', await page.eval(`${W}.ghost().active`));
    await padPress(1);
    await page.waitFor(`${W}.state.raceTimeMs < 500`, 5000, 10);
    check('an early restart is a false start', (await page.eval(`${W}.hotseat.players[1].tries.length`)) === 0);
    await page.waitFor(`${W}.state.raceTimeMs > 5200`, 30000, 20);
    await padPress(1);
  });
  await page.waitFor(`!document.getElementById('turn').hidden`, 15000, 20);
  check('a late one gives the try up', (await page.eval(`JSON.stringify(${W}.hotseat.players[1].tries)`)) === '[null]', await text('turn-last'));
  await padPress(0);
  await page.waitFor(`!document.getElementById('standings').hidden`, 5000, 20);
  const table = await page.eval(`[...document.querySelectorAll('#standings-table li')].map((l) => l.textContent)`);
  check('the standings', (await text('standings-title')) === 'Ada wins' && table.length === 2 && table[1].includes('–'), `${await text('standings-title')}: ${table.join(' | ')} (Ada ${ada})`);
  await shot('standings');
  check('hotseat runs are nobody\'s records', (await page.eval(`${W}.records.size`)) === recordsBefore);
  await padPress(1);
  await page.waitFor(`!document.getElementById('home').hidden`, 5000, 20);
  check('and back to the home menu', (await page.eval(`${W}.hotseat`)) === null);
  await page.eval(`navigator.getGamepads = () => []`);

  /* ---- the player's own menu music ---- */
  await page.eval(`${W}.settings.set({ muted: false })`);
  const pick = (name, body) => page.eval(`(() => { const d = new DataTransfer(); d.items.add(new File([${body}], ${JSON.stringify(name)}, { type: 'audio/wav' })); const i = document.getElementById('own-music'); i.files = d.files; i.dispatchEvent(new Event('change')); })()`);
  await pick('notes.wav', "'not a sound'");
  await page.waitFor(`document.getElementById('notice').textContent.includes('notes.wav is not')`, 5000, 20);
  await pick('mine.wav', `Uint8Array.from(atob('${tone.toString('base64')}'), (c) => c.charCodeAt(0))`);
  await page.waitFor(`${W}.music.stats().own && ${W}.music.stats().level > 0.2`, 8000, 50).catch(() => undefined);
  check('the menus play a file of the player\'s own', await page.eval(`(() => { const m = ${W}.music.stats(); return m.own && m.playing === 'menu' && !m.paused; })()`), await text('notice'));
  await page.eval(`${W}.settings.set({ muted: true })`);

  /* ---- records and cars ---- */
  await sleep(300);
  await click('home-records');
  const listed = await page.eval(`[...document.querySelectorAll('.record-row')].map((x) => x.dataset.map)`);
  check('the records are listed by campaign', listed.join() === 'A01-Race,Nations/Green/B01-Race', listed.join());
  await shot('records');
  await page.press('Escape');
  await click('home-cars');
  await sleep(300);
  check('the car is on show', (await visible('cars')) && (await page.eval(`${W}.phase()`)) === 'showroom');
  await shot('cars');
  await page.press('Escape');
  await page.waitFor(`${W}.phase() === 'attract'`, 3000, 20);

  /* ---- a later visit ---- */
  asked.length = 0;
  await page.goto(`${url}?map=A01-Race`);
  await page.waitFor(`${W} && ${W}.bootMs === 0 || true`);
  await sleep(300);
  await ready('A01-Race');
  const packs = asked.filter((u) => /\.pak/.test(u));
  check('a later visit downloads no pack data again', packs.length === 0, packs.slice(0, 3).join(' '));
  check('the record is kept', (await page.eval(`${W}.records.get('uid-A01-Race')?.time`)) === time, `${time} ms`);
  const again = await page.eval(`${W}.settings.values`);
  check('the settings are kept', again.muted && again.quality === 'low' && again.keys.horn[0] === 'KeyJ' && again.padButtons.respawn[0] === 10);
  check('a map in the address is raced at once', (await page.eval(`${W}.phase()`)) === 'race' && !(await page.eval(`${W}.menus.open`)));
  check('the help shows the keys', await page.eval(`document.querySelector('[data-keys="mute horn engine"]').textContent === 'NJHE' || document.querySelector('[data-keys="mute horn engine"]').textContent.includes('J')`));

  /* ---- the game ---- */
  await page.goto(`${url}`);
  await sleep(300);
  await ready('A01-Race');
  check('A01 is behind the title, as this game draws it', (await page.eval(`${W}.map.designed`)) === true && (await visible('title')));
  await page.goto(`${url}?map=A01-Race`);
  await sleep(300);
  await ready('A01-Race');
  /* (software draws a frame of it in seconds; on two busy cores, up to a minute) */
  await page.waitFor(`document.body.classList.contains('has-scene') && ${W}.state.worldTimeMs > 0`, 60000, 100);
  const dusk = await lit();
  check('it is drawn', dusk > 0.5, `${dusk.toFixed(2)} of the screen lit`);
  await shot('map');
  /* the same from its own file: nothing of the game is asked for */
  const { writeKit } = await server.ssrLoadModule('/src/look/kit.ts');
  const { BufferAttribute, BufferGeometry, Matrix4 } = await server.ssrLoadModule('three');
  const road = new BufferGeometry();
  road.setAttribute('position', new BufferAttribute(Float32Array.of(-16, 0, -20, 16, 0, 400, 16, 0, -20, -16, 0, -20, -16, 0, 400, 16, 0, 400), 3));
  road.setAttribute('normal', new BufferAttribute(Float32Array.from({ length: 18 }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const ticks = Int32Array.from({ length: 1500 * 5 }, (_, i) => (i % 5 ? 0 : 1));
  const kit = writeKit(
    {
      header: { name: 'A01-Race', uid: 'uid-A01-Race', author: 'Test', authorZone: '', bronze: 60000, silver: 40000, gold: 30000, authorTime: 5000, laps: 1, lapRace: 0, checkpoints: 1, playMode: 0, comments: '', thumbnail: 0 },
      info: { name: 'A01-Race', environment: 'Stadium', decoration: 'Day', vehicle: 'StadiumCar', checkpoints: 1, laps: 1 },
      wheels: [[0.86, 0.35, 1.78, 0.36], [-0.86, 0.35, 1.78, 0.36], [-0.88, 0.35, -1.2, 0.36], [0.88, 0.35, -1.2, 0.36]],
      time: 4000,
    },
    Buffer.from(JSON.stringify({ name: 'A01-Race' })),
    ticks,
    [{ role: 'road', geometry: road, matrix: new Matrix4() }],
  );
  const packed = zlib.brotliCompressSync(kit);
  siteFiles.set('data/kits/a01.kit', packed);
  asked.length = 0;
  await page.goto(`${url}?map=A01-Race`);
  await sleep(300);
  await ready('A01-Race');
  await page.waitFor(`document.body.classList.contains('has-scene') && ${W}.state.worldTimeMs > 0`, 60000, 100);
  const own = asked.filter((u) => !u.includes('game-manifest'));
  check('with its own file it asks for nothing of the game', own.length === 1 && own[0].includes('/data/kits/a01.kit'), own.slice(0, 4).join(' '));
  const run = await page.eval(`${W}.trace()`);
  check("and has the author's run in it", run.ticks === 1500 && run.last[16] > 0, JSON.stringify(run.last.slice(14, 19)));
  check('its car has four wheels on the road', (await page.eval(`(() => { let n = 0; ${W}.scene.getObjectByName('car').traverse((o) => { if (/^wheel-rolling/.test(o.name)) n++; }); return n; })()`)) === 4);
  await shot('map-kit');
  /* from the site's own data: the same map, and nothing else */
  siteFiles.set('data/kits/a01.kit', packed);
  siteFiles.set('data/maps.json', Buffer.from(JSON.stringify({ kits: { 'a01.kit': { name: 'A01-Race', uid: 'uid-A01-Race', author: 'Test', authorZone: '', bronze: 60000, silver: 40000, gold: 30000, authorTime: 5000, laps: 1, lapRace: 0, checkpoints: 1, playMode: 0, comments: '', thumbnail: 0 } } })));
  asked.length = 0;
  await page.goto(`${url}?map=A01-Race`);
  await sleep(300);
  await ready('A01-Race');
  await page.waitFor(`document.body.classList.contains('has-scene') && ${W}.state.worldTimeMs > 0`, 60000, 100);
  check('it races the game from the site\'s own files', (await page.eval(`${W}.map.designed`)) === true && asked.includes('/tm/data/kits/a01.kit') && asked.includes('/tm/data/maps.json'), asked.slice(0, 4).join(' '));
  check('and asks for nothing else', !asked.some((u) => !u.startsWith('/tm/data/')), asked.filter((u) => !u.startsWith('/tm/data/')).slice(0, 4).join(' '));
  check('the game\'s files come from the site\'s copy', asked.some((u) => u.startsWith('/tm/data/game-manifest')));
  const ids = await page.eval(`${W}.library.ids`);
  check('with every map', ids.includes('A01-Race') && ids.includes('StarTrack/Bay/White/StarBayA1'), ids.slice(0, 5).join());
  asked.length = 0;
  await page.goto(`${url}?map=A01-Race`);
  await sleep(300);
  await ready('A01-Race');
  check('the page asks for nothing but its data', (await page.eval(`${W}.map.designed`)) === true && asked.includes('/tm/data/kits/a01.kit') && !asked.some((u) => /^\/tm\/game/.test(u)), asked.slice(0, 4).join(' '));
  await page.goto(`${url}?map=A01-Race`);
  await ready('A01-Race');
  /* a map without a folder takes its environment's look */
  await page.eval(`${W}.loadMap('United/Stunts/StuntsA1')`);
  await ready('United/Stunts/StuntsA1');
  check('another map opens the packs then', asked.some((u) => /\.pak/.test(u)) || (await page.eval(`${W}.map.metrics.mapLoadRounds`)) >= 1);
  check('and has a design too', (await page.eval(`${W}.map.designed`)) === true);

  /* ---- the player's own maps ---- */
  const drop = (list) => page.eval(`(() => { const t = new DataTransfer(); for (const [name, text] of ${JSON.stringify(list)}) t.items.add(new File([text], name)); window.dispatchEvent(new DragEvent('drop', { dataTransfer: t })); })()`);
  const mine = () => page.eval(`${W}.library.ids.filter((id) => id.startsWith('My maps/')).join()`);
  const mapText = (name) => `GBX${JSON.stringify({ name })}`;
  await drop([['notes.txt', 'this is a note and not a map at all']]);
  await page.waitFor(`document.getElementById('notice').textContent.includes('is not a map')`, 5000, 50);
  check('a file that is no map is refused', (await mine()) === '');
  asked.length = 0;
  await drop([['$f00My$fff first.Challenge.Gbx', mapText('Mine')]]);
  await ready('My maps/My first');
  const driven = await page.eval(`(() => { const car = ${W}.scene.getObjectByName('car'); let wheels = 0; car.traverse((o) => { if (/^wheel-rolling/.test(o.name)) wheels++; }); return { wheels, own: !!car.getObjectByName('helmet'), designed: ${W}.map.designed, music: ${W}.music.stats().wanted }; })()`);
  check('a map file dropped on the page is raced in our look, with our own car and no music', driven.wheels === 4 && driven.own && driven.designed === true && driven.music === null, JSON.stringify(driven));
  check('and is sent nowhere', !asked.some((u) => /my%20maps|my maps/i.test(u)));
  await drop([['My first.Challenge.Gbx', mapText('Another')], ['My first.Challenge.Gbx', mapText('Mine')]]);
  await page.waitFor(`${W}.library.ids.includes('My maps/My first 2')`, 5000, 50);
  check('another of its name does not take its place', (await mine()) === 'My maps/My first,My maps/My first 2');
  await page.goto(`${url}?map=My%20maps/My%20first`);
  await sleep(300);
  await ready('My maps/My first');
  check('they are there the next time', (await mine()) === 'My maps/My first,My maps/My first 2');
  /* a replay: the map it carries, kept, then its run on it */
  await drop([['Watch this.Replay.Gbx', 'a replay']]);
  await ready('My maps/Watch this');
  await page.waitFor(`${W}.replaying`, 20000, 100);
  check('a replay file dropped on the page is watched on the map it carries', (await mine()).includes('My maps/Watch this') && (await page.eval(`document.getElementById('input-mode')?.textContent ?? ''`)).startsWith('Watch this.Replay.Gbx'));
  /* a video exported here: its run, watched on its map */
  if (filmBytes) {
    await page.eval(`(() => { const b = Uint8Array.from(atob('${filmBytes.toString('base64')}'), (c) => c.charCodeAt(0)); const t = new DataTransfer(); t.items.add(new File([b], 'A01-Race 0m04s00 480p.mp4', { type: 'video/mp4' })); window.dispatchEvent(new DragEvent('drop', { dataTransfer: t })); })()`);
    await page.waitFor(`${W}.replaying && !document.getElementById('viewer').hidden && document.getElementById('input-mode').textContent.includes('480p.mp4')`, 20000, 50).catch(() => undefined);
    const banner = await page.eval(`document.getElementById('input-mode').textContent + ' | ' + document.getElementById('notice').textContent + ' | ' + ${W}.map?.name + ' ' + ${W}.replaying`);
    check('a video exported here plays its run again', banner.includes('480p.mp4'), banner);
  }
  /* a map's clips: the car's own view in the loop's cell, behind it again past that (StarBayA2's, tests/lib/fake-engine.js) */
  await page.eval(`${W}.loadMap('StarTrack/Bay/White/StarBayA2')`);
  await ready('StarTrack/Bay/White/StarBayA2');
  await page.waitFor(`${W}.phase() === 'race' && ${W}.state.worldTimeMs > 0`, 15000, 20);
  await page.key('keyDown', 'ArrowUp');
  await page.waitFor(`${W}.state.raceTimeMs > 200 && ${W}.state.pos.z < 28`, 15000, 20);
  await sleep(100);
  const inside = await page.eval(`(() => ({ car: ${W}.scene.getObjectByName('car').visible, z: ${W}.state.pos.z, camera: Math.hypot(${W}.camera.position.x - ${W}.state.pos.x, ${W}.camera.position.y - ${W}.state.pos.y, ${W}.camera.position.z - ${W}.state.pos.z) }))()`);
  check("a map's clip changes to the car's own view where it is set off", !inside.car && inside.camera < 1.5, JSON.stringify(inside));
  await page.waitFor(`${W}.state.pos.z > 40`, 20000, 20);
  await sleep(100);
  const past = await page.eval(`(() => ({ car: ${W}.scene.getObjectByName('car').visible, camera: Math.hypot(${W}.camera.position.x - ${W}.state.pos.x, ${W}.camera.position.y - ${W}.state.pos.y, ${W}.camera.position.z - ${W}.state.pos.z) }))()`);
  check('and the next one back behind the car', past.car && past.camera > 3, JSON.stringify(past));
  await page.key('keyUp', 'ArrowUp');

  /* ---- records to another browser ---- */
  const moved = await page.eval(`(async () => {
    const r = ${W}.records; const file = JSON.parse(r.exported());
    file.runs['uid-A01-Race'].time = ${time} - 10; file.runs['uid-B01-Race'].time = 99999; file.runs.bad = { time: 1 };
    const result = await r.import(JSON.stringify(file)); let wrong = ''; await r.import('{"a":1}').catch((e) => (wrong = e.message));
    return { result, wrong, a: r.get('uid-A01-Race').time, b: r.get('uid-B01-Race').time, bad: r.get('bad') };
  })()`);
  check('an import takes only better runs', moved.result.found === 2 && moved.result.better === 1 && moved.a === time - 10 && moved.b === 7777 && moved.bad === null && moved.wrong !== '', JSON.stringify(moved.result));

  /* ---- a phone: fingers drive, a pad's press puts the touch controls away ---- */
  await page.goto(`${url}?map=A01-Race`);
  await ready('A01-Race');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const finger = async (type, points) => page.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  await finger('touchStart', [[422, 60]]);
  await finger('touchEnd', []);
  check('a finger shows the touch hints', await page.eval(`document.body.classList.contains('touch') && getComputedStyle(document.querySelector('#title-go .touch-keys')).display !== 'none'`));
  await page.eval(`void ${W}.loadMap('A01-Race')`);
  await racing();
  await page.waitFor(`!document.getElementById('touch').hidden`, 15000, 50);
  const middle = (id) => page.eval(`(() => { const b = document.getElementById('${id}').getBoundingClientRect(); return [b.x + b.width * 0.75, b.y + b.height / 2]; })()`);
  const [gas, steer] = [await middle('touch-pedals'), await middle('touch-steer')];
  await finger('touchStart', [gas, steer]);
  await sleep(200);
  const held = await page.eval(`${W}.drive`);
  check('fingers on the gas and the right half of the steering drive', held.accelerate && !held.brake && held.steer === 65536 && held.source === 'touch', JSON.stringify(held));
  await shot('phone-race');
  await finger('touchEnd', []);
  await sleep(100);
  check('and let go, nothing is held', !(await page.eval(`${W}.drive.accelerate`)));
  await padPress(7);
  await page.waitFor(`!document.body.classList.contains('touch') && document.getElementById('touch').hidden`, 5000, 50);
  check('a pad\'s press puts the touch controls away', true);
  await page.eval(`navigator.getGamepads = () => []`);
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

  /* ---- a server that does not answer ---- */
  trouble.length = 0;
  trouble.push({ match: /maps\.json/, left: 4 });
  await page.goto(`${url}`);
  await page.waitFor(`document.getElementById('error') && !document.getElementById('error').hidden`, 30000, 50);
  check('an unreachable server is said, with a way to try again', (await visible('error-retry')) && !(await visible('error-maps')), (await text('error')).split('\n')[0]);
  await shot('unreachable');
  await click('error-retry');
  await sleep(500);
  /* the last map raced is one of the player's own */
  await ready('My maps/Watch this');
  check('and trying again reaches it, with a map that is there', await visible('title'));
  check('the own music is kept on the device', await page.eval(`document.getElementById('settings-rows').textContent.includes('mine.wav')`));

  const errors = page.console.filter((l) => l.startsWith('exception') || (l.startsWith('error') && !/HTTP 503|could not be reached|WebGL|CONTEXT_LOST|Context Lost/i.test(l)));
  check('no page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
} catch (error) {
  check('the page', false, `${error.message}\n${page.console.slice(-8).join('\n')}`);
  await shot('failed');
} finally {
  await page.close();
  await Promise.race([server.close(), sleep(2000)]);
}
process.exit(failures() ? 1 : 0);
