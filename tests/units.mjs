// The app's own logic, without the game, the WASM or a browser: split times,
// records, settings, file lists, retried downloads, what the device's copy
// saves, compressed textures and the motion between ticks.
// Run: node tests/units.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

import { check, failures } from './lib/harness.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../packages/web');
const vite = await createServer({ configFile: false, root, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error' });
const load = (name) => vite.ssrLoadModule(`/src/${name}.ts`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const warn = console.warn;
console.warn = () => undefined;

try {
  /* ---- times ---- */
  const { formatDiff, formatTime, beats, medalFor, plainName, PLAY_PLATFORM } = await load('race');
  check('a map\'s name without its colour codes', plainName('$w$c00S$000ky $c00L$000ine $c00II') === 'Sky Line II' && plainName('$l[http://a.b]Link$l $$5') === 'Link $5' && plainName('A01-Race') === 'A01-Race');
  const diffs = [[-320, '-00.32'], [0, '+00.00'], [5320, '+05.32'], [59990, '+59.99'], [60000, '+1:00.00'], [65320, '+1:05.32'], [-125000, '-2:05.00']];
  check('split differences', diffs.every(([ms, text]) => formatDiff(ms) === text), diffs.map(([ms]) => formatDiff(ms)).join(' '));
  check('times', formatTime(24540) === '0:24.54' && formatTime(605010) === '10:05.01');
  const run = (time, respawns = 0) => ({ time, respawns, checkpoints: [], inputs: [1, 1, 0, 0, 0, 0], date: 1 });
  check('a better run: by time', beats(0, 9, 5, run(10)) && !beats(0, 10, 0, run(10)) && beats(0, 99, 0, null));
  check('a better run: Platform by respawns first', beats(PLAY_PLATFORM, 99, 0, run(10, 1)) && !beats(PLAY_PLATFORM, 5, 2, run(10, 1)));
  const header = { playMode: 0, authorTime: 10, gold: 20, silver: 30, bronze: 40 };
  check('medals', same([10, 11, 30, 40, 41].map((t) => medalFor(header, t)), ['author', 'gold', 'silver', 'bronze', null]));

  /* ---- records ---- */
  const { readRun } = await load('records');
  check('a run is read', readRun(run(10))?.time === 10);
  check('broken runs are refused', [null, {}, { ...run(10), inputs: [1, 2] }, { ...run(10), inputs: [1e9, 0, 0, 0, 0, 0] }, { ...run(10), time: 'x' },
    { ...run(10), inputs: [0, 0, 0, 0, 0, 0] }, { ...run(10), inputs: [1, NaN, 0, 0, 0, 0] }].every((r) => readRun(r) === null));

  /* ---- settings ---- */
  const { readSettings, defaults, SettingsStore, keyName } = await load('settings');
  const stored = new Map([['wasmtm:ghost', '0'], ['wasmtm-space-brake', '1']]);
  globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) };
  check('settings without a store are the defaults', same(readSettings(null), defaults()) && same(readSettings('x'), defaults()));
  const odd = readSettings({ volume: 7, fov: 'wide', quality: 'ultra', ghost: 'replay', keys: { horn: ['KeyW', 5, 'Escape'], brake: 'x' } });
  check('wrong settings are put right', odd.volume === 1 && odd.fov === 65 && odd.quality === 'auto' && odd.ghost === 'replay' && same(odd.keys.horn, ['KeyW']) && same(odd.keys.brake, ['ArrowDown', 'KeyS']));
  let settings = new SettingsStore();
  check('the old settings are taken over', settings.values.ghost === 'off' && settings.values.keys.brake.includes('Space'));
  settings.bind('horn', 'KeyW');
  check('a key does one thing', settings.actionOf('KeyW') === 'horn' && same(settings.values.keys.accelerate, ['ArrowUp']));
  check('menu keys cannot be bound', !settings.bind('horn', 'Escape') && !settings.bind('horn', 'Tab'));
  settings = new SettingsStore();
  check('settings are kept', settings.actionOf('KeyW') === 'horn' && settings.values.ghost === 'off');
  check('key names', same(['KeyW', 'ArrowUp', 'Digit1', 'Numpad4'].map(keyName), ['W', '↑', '1', 'Num 4']));

  /* ---- downloads ---- */
  const { download, isMissing } = await load('net');
  let answers = [];
  let asked = 0;
  globalThis.fetch = async (url, init) => {
    asked++;
    const a = answers.shift();
    if (a instanceof Error) throw a;
    if (a === 'stall') return new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(3)); init.signal.addEventListener('abort', () => c.error(new Error('aborted'))); } }));
    return typeof a === 'number' ? new Response('no', { status: a }) : new Response(a);
  };
  const get = async (list, options = {}) => {
    answers = list;
    asked = 0;
    try {
      return new TextDecoder().decode((await download('http://x/', 'x', {}, { waits: [1, 1, 1], stallMs: 40, ...options })).body);
    } catch (error) {
      return error;
    }
  };
  check('a failed download is retried', (await get([new TypeError('network'), 503, 'stall', 'ok'])) === 'ok' && asked === 4, `${asked} tries`);
  check('it gives up in the end', (await get([503, 503, 503, 503, 'ok'])) instanceof Error && asked === 4, `${asked} tries`);
  const missing = await get([404, 'ok']);
  check('a missing file is not asked for again', isMissing(missing) && asked === 1);

  /* ---- byte ranges ---- */
  const { HttpSource } = await load('http-source');
  const pack = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 251);
  const requested = [];
  globalThis.fetch = async (url, init) => {
    const ranges = init.headers.Range.slice(6).split(',').map((r) => r.split('-').map(Number));
    requested.push(...ranges);
    const total = pack.length;
    if (ranges.length === 1) {
      const [a, b] = ranges[0];
      return new Response(pack.slice(a, b + 1), { status: 206, headers: { 'Content-Range': `bytes ${a}-${Math.min(b, total - 1)}/${total}`, 'X-Wasmtm-Part-Bytes': '1000' } });
    }
    const parts = ranges.flatMap(([a, b], i) => [new TextEncoder().encode(`${i ? '\r\n' : ''}--q\r\nContent-Range: bytes ${a}-${b}/${total}\r\n\r\n`), pack.slice(a, b + 1)]);
    return new Response(new Blob([...parts, '\r\n--q--\r\n']), { status: 206, headers: { 'Content-Type': 'multipart/byteranges; boundary=q', 'X-Wasmtm-Part-Bytes': '1000' } });
  };
  /* a cache in memory that can forget */
  const kept = new Map();
  let size = null;
  let full = false;
  const cache = {
    size: async () => size,
    putSize: async (_, s) => ((size = s), true),
    spans: async () => [...kept].map(([s, b]) => [s, s + b.length]).sort((a, b) => a[0] - b[0]),
    load: async (_, starts) => new Map(starts.filter((s) => kept.has(s)).map((s) => [s, kept.get(s)])),
    putRanges: async (_, list) => {
      if (!full) for (const { start, bytes } of list) kept.set(start, bytes.slice());
      return !full;
    },
  };
  const source = new HttpSource('http://x', cache);
  const right = (bytes, start, end) => bytes.length === end - start && bytes.every((v, i) => v === pack[start + i]);
  const read = async (...ranges) => {
    requested.length = 0;
    const out = await source.ranges('p', ranges);
    return out.every((b, i) => right(b, ...ranges[i]));
  };
  check('ranges are fetched', (await read([100, 200], [900, 2300])) && requested.length > 0);
  check('and then come from the device', (await read([100, 200], [1000, 2000])) && requested.length === 0);
  check('only what is missing is fetched', (await read([50, 250])) && same(requested, [[50, 99], [200, 249]]), JSON.stringify(requested));
  full = true;
  check('a full device still gets its bytes', (await read([150, 400], [2200, 2600])));
  const spans = cache.spans;
  cache.load = async () => new Map();
  check('bytes that went meanwhile are fetched after all', (await read([120, 180])) && requested.length === 1);
  cache.spans = spans;

  /* ---- a material's picture ---- */
  {
    const { materialTextures } = await load('visual-geometry');
    const of = (...textures) => materialTextures({ lightmapUv: 0xffffffff, textures: textures.map(([sampler, file]) => ({ sampler, file, texcoord: 0, generate: 0, transform: null })) }, false).base;
    check('the Island car has its paint and glass', of(['EnvCubic', 'env'], ['Diffuse_Gloss', 'paint']) === 'paint' && of(['Fresnel', 'f'], ['Translucent', 'glass']) === 'glass');
    check('the plain picture comes first', of(['Diffuse_Gloss', 'gloss'], ['Diffuse', 'plain']) === 'plain');
  }

  /* ---- a map's own signs ---- */
  {
    const { arrowPicture, modded, placeSigns, toTga } = await load('signs');
    const { decodeImage } = await load('textures');
    const small = { width: 2, height: 2, data: Uint8Array.from([1, 2, 3, 255, 4, 5, 6, 128, 7, 8, 9, 255, 10, 11, 12, 0]) };
    const back = decodeImage(toTga(small), modded('/tm/x/', '/GameData/Island/Media/Texture/Image/IslandRoadSigns.dds'));
    check('a picture made here is read like the game\'s', same([...back.data], [7, 8, 9, 255, 10, 11, 12, 0, 1, 2, 3, 255, 4, 5, 6, 128]));
    const right = arrowPicture('Skins\\Island\\Signs\\RightYellow.zip');
    const dark = (p, x, y) => p.data[(y * p.width + x) * 4] < 60;
    check('an arrow to the right has its head there', dark(right, 76, 80) && !dark(right, 51, 80) && dark(right, 38, 64) && arrowPicture('a/Harbor1.jpg') === null);
    const left = arrowPicture('LeftYellow.zip');
    check('and one to the left there', dark(left, 51, 80) && !dark(left, 76, 80));
    const texture = (file) => ({ file, sampler: 'Diffuse', texcoord: 0, generate: 0, unbound: false, transform: null });
    const at = (x, y, z, material) => ({ mesh: 0, material, r: Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1), t: Float32Array.of(x, y, z) });
    const track = {
      meshes: [{ positions: Float32Array.of(0, 0, 0, 1, 8, 50) }],
      materials: [{ name: 'sign', textures: [texture('/GameData/Island/Media/Texture/Image/IslandSigns.dds')] }, { name: 'road', textures: [texture('/a/IslandRoadSigns.dds')] }],
      /* the panels of two signs as they are in a map, one without a picture, and a road */
      instances: [at(121, 48, 1604, 0), at(313, 48, 2756, 0), at(700, 48, 700, 0), at(121, 48, 1604, 1)],
    };
    placeSigns({ track }, [{ x: 1, y: 6, z: 25, skin: 'RightYellow.zip' }, { x: 4, y: 6, z: 43, skin: 'Unknown.zip' }], [64, 8], (skin) => skin !== 'Unknown.zip');
    check('a sign gets its map\'s picture, the others keep theirs', same(track.instances.map((i) => i.material), [2, 0, 0, 1]) && track.materials[2].textures[0].file === 'sign:RightYellow.zip');
  }

  /* ---- a map's story ---- */
  {
    const { unpackLzo } = await load('story-file');
    const text = new TextEncoder().encode('story');
    check('a packed map body: as it is, and repeated', new TextDecoder().decode(unpackLzo(Uint8Array.of(17 + 5, ...text, 0x11, 0, 0), 5)) === 'story'
      && new TextDecoder().decode(unpackLzo(Uint8Array.of(17 + 5, ...text, 0x20 | 3, 4 << 2, 0, 0x11, 0, 0), 10)) === 'storystory');
    const { active, between, cameraAt, Director, styled } = await load('story');
    const clip = (name, end, keep = false) => ({ name, end, keep, tracks: [] });
    const scene = (name, cells, condition = 0, value = 0, keep = false) => ({ clip: clip(name, 2, keep), trigger: { cells, condition, value } });
    const d = new Director([scene('once', [[1, 5, 1]], 6, 0), scene('slow', [[2, 5, 1]], 4, 50, true), scene('after', [[3, 5, 1]], 3, 1), scene('never', [[4, 5, 1]], 2, 100)], [64, 8]);
    const drive = (x, speed = 100, time = 10) => (d.step(0.01, x * 64 + 5, 41, 70, time, speed), d.clip?.name ?? null);
    check('a scene is set off where the car comes into its place', drive(0) === null && drive(1, 100, -1) === null && drive(1) === 'once' && drive(1) === 'once' && d.at > 0);
    for (let i = 0; i < 250; i++) drive(0);
    check('and ends, and one for once is not set off again', d.clip === null && drive(1) === null);
    check('one waits for its speed, and one for the other', drive(3) === null && drive(2) === null && drive(2, 40) === 'slow' && drive(3) === 'after' && drive(4) === 'after');
    d.respawn();
    check('a respawn ends it and sets off what is there', d.clip === null && drive(3) === 'after');
    d.reset();
    check('a new race starts over', drive(3) === null && drive(1) === 'once');
    const key = (time, depth) => ({ time, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, opacity: 1, depth });
    const image = (file, start, end, depth) => ({ kind: 'image', file, start, end, keys: [key(start, depth), key(end, depth)] });
    const tracks = [{ keep: true, blocks: [image('a', 0, 1, 0.1), image('b', 1, 2, 0.1)] }, { keep: false, blocks: [image('c', 0, 3, 0.6)] }];
    const files = (at) => active({ tracks }, at).map((b) => b.file).join('');
    check('what is further back is drawn first, the last of a kept track stays', files(0.5) === 'ca' && files(1.5) === 'cb' && files(9) === 'b');
    check('between two keys', same(between([key(0), key(2)], 0.5), [0, 1, 0.25]) && same(between([key(0), key(2)], 5), [1, 1, 0]));
    check('a text in the game\'s colours', same(styled('$sA$f00B$z$$', '#fff').map((p) => [p.text, p.color, p.shadow]), [['A', '#fff', true], ['B', '#f00', true], ['$', '#fff', false]]));
    const THREE = await import('three');
    const at = (k, car) => {
      const out = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 0, showCar: true };
      cameraAt([{ time: 0, position: [0, 0, 0], pitch: 0, yaw: 0, roll: 0, fov: 50, anchor: -1, turns: false, anchorVisible: true, target: -1, ...k }], 0, car, out);
      return [...out.position.toArray(), ...new THREE.Vector3(0, 0, -1).applyQuaternion(out.quaternion).toArray()].map((v) => Math.round(v * 100) / 100 + 0);
    };
    const car = { pos: new THREE.Vector3(10, 60, 10), forward: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(0, 1, 0) };
    check('a scene\'s camera looks along its yaw, and down its pitch', same(at({ yaw: Math.PI / 2 }, car), [0, 0, 0, 1, 0, 0]) && same(at({ pitch: Math.PI / 2 }, car), [0, 0, 0, 0, -1, 0]));
    check('one fixed to the car is under and behind it', same(at({ anchor: 0, turns: true, position: [0, -58, -10] }, car), [0, 2, 10, 1, 0, 0]));
    check('one on the car looks at it', same(at({ target: 0, position: [10, 60, 0] }, car), [10, 60, 0, 0, 0, 1]));
  }

  /* ---- compressed textures ---- */
  const { decodeDds, decodeImage, dxtBlocks, faithfulMipmaps } = await load('textures');
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) & 255;
  const dds = (kind, width, height, mips) => {
    const block = kind === 'DXT1' ? 8 : 16;
    const sizes = Array.from({ length: mips }, (_, l) => Math.max(1, Math.ceil((width >> l) / 4)) * Math.max(1, Math.ceil((height >> l) / 4)) * block);
    const bytes = new Uint8Array(128 + sizes.reduce((a, b) => a + b, 0)).map((_, i) => (i < 128 ? 0 : random()));
    const view = new DataView(bytes.buffer);
    bytes.set([0x44, 0x44, 0x53, 0x20]);
    view.setUint32(8, 0x20000, true);
    view.setUint32(12, height, true);
    view.setUint32(16, width, true);
    view.setUint32(28, mips, true);
    bytes.set(new TextEncoder().encode(kind), 84);
    return { bytes, sizes };
  };
  for (const kind of ['DXT1', 'DXT3', 'DXT5']) {
    const { bytes, sizes } = dds(kind, 32, 16, 6);
    const image = dxtBlocks(bytes);
    /* each level, decoded from the flipped blocks, is the decoded and flipped level */
    let at = 128;
    const ok = image?.mipmaps.every((m, l) => {
      const alone = (data) => {
        const file = new Uint8Array(128 + data.length);
        file.set(bytes.subarray(0, 128));
        new DataView(file.buffer).setUint32(12, m.height, true);
        new DataView(file.buffer).setUint32(16, m.width, true);
        file.set(data, 128);
        return file;
      };
      const expected = decodeImage(alone(bytes.subarray(at, at + sizes[l])), 'x.dds').data;
      at += sizes[l];
      return same([...decodeDds(alone(m.data)).data], [...expected]);
    });
    check(`${kind} blocks upside down`, ok && image.mipmaps.length === 6, `${image?.mipmaps.length} levels`);
  }
  /* a picture of one grey whose mipmaps are another */
  const greys = (full, small) => {
    const { bytes, sizes } = dds('DXT1', 64, 64, 7);
    const view = new DataView(bytes.buffer);
    const grey = (v) => ((v >> 3) << 11) | ((v >> 2) << 5) | (v >> 3);
    for (let at = 128; at < bytes.length; at += 8) {
      const v = at < 128 + sizes[0] ? full : small;
      view.setUint16(at, grey(v), true);
      view.setUint16(at + 2, 0, true);
      view.setUint32(at + 4, 0, true);
    }
    return dxtBlocks(bytes);
  };
  check('mipmaps that fade are not used', faithfulMipmaps(greys(200, 200)) && faithfulMipmaps(greys(200, 196)) && !faithfulMipmaps(greys(200, 120)) && !faithfulMipmaps(greys(60, 120)));
  check('pictures the GPU cannot take as they are', dxtBlocks(dds('DXT1', 64, 64, 1).bytes) === null && dxtBlocks(dds('DXT5', 24, 16, 5).bytes) === null);

  /* ---- campaigns ---- */
  const { seriesOf, progress, stillLocked, nextChase, medalOn } = await load('progress');
  const folders = new Map([['United/Stunts', ['United/Stunts/S1']], ['Nations/Green', ['g1', 'g2', 'g3']], ['StarTrack/Bay/White', ['b1']], ['Nations/White', ['w1', 'w2', 'w3']], ['Nations/Black', ['k1']]]);
  const series = seriesOf(folders);
  check('folders become series, Nations first, White to Black', series.map((x) => `${x.campaign}/${x.title}:${x.levels.map((l) => l.name || '-')}`).join(' ') === '/Nations:White,Green,Black StarTrack/Bay:White United/Stunts:-', series.map((x) => x.id).join());
  const times = { playMode: 0, bronze: 40000, silver: 30000, gold: 25000, authorTime: 20000 };
  const runs = { w1: { time: 24000 }, w2: { time: 31000 }, 'United/Stunts/S1': { time: 1000 } };
  const known = { header: (id) => ({ ...times, uid: id, playMode: id.includes('Stunts') ? 5 : 0 }), run: (id) => runs[id] ?? null };
  const done = progress([...folders.values()].flat(), known);
  check('medals are counted, the lesser ones with them', done.finished === 3 && done.won.bronze === 2 && done.won.silver === 1 && done.won.gold === 1 && done.won.author === 0 && done.medals === 4 && done.possible === 32, JSON.stringify(done));
  check('a level opens with two thirds of the one before', stillLocked(series[0], 0, known) === 0 && stillLocked(series[0], 1, known) === 0 && stillLocked(series[0], 2, known) === 2);
  delete runs.w2;
  check('and those after a locked one stay locked', stillLocked(series[0], 1, known) === 1 && stillLocked(series[0], 2, known) === 2);
  runs.w2 = { time: 31000 };
  const chase = nextChase(['w1', 'w2', 'w3', 'United/Stunts/S1'], known);
  check('the next medal is the closest one', chase.id === 'w2' && chase.medal === 'silver' && chase.gap === 1000 && medalOn('w1', known) === 'gold', JSON.stringify(chase));
  const platform = { header: () => ({ ...times, playMode: 1, gold: 1, silver: 3, bronze: 8 }), run: () => ({ time: 50000, respawns: 3 }) };
  check('on Platform maps it is respawns', JSON.stringify(nextChase(['p'], platform)) === JSON.stringify({ id: 'p', medal: 'gold', gap: 2, unit: 'respawns' }));

  /* ---- hotseat ---- */
  const { Hotseat } = await load('hotseat');
  const seat = new Hotseat(['Ada', ' ', 'Cy'], 2);
  const order = [];
  const results = [];
  for (const time of [30000, null, 29000, 28000, 31000, 28000]) {
    order.push(seat.player.name[0] + seat.round);
    results.push(seat.finish(time === null ? null : { time, checkpoints: [], inputs: [], date: 0 }));
  }
  check('players take turns, round by round', order.join() === 'A1,P1,C1,A2,P2,C2' && seat.over);
  check('the lead is taken by a better run only', results.map((x) => Number(x.leads)).join('') === '101100' && results[5].better, JSON.stringify(results.map((x) => x.leads)));
  check('the first to a time stays ahead', seat.standings().map((x) => x.name).join() === 'Ada,Cy,Player 2');

  /* ---- gamepads ---- */
  const { steering, padBrand, padName, PadButtons, padDrive } = await load('pad');
  check('the dead zone is taken out of the stick', steering(0.1, 0.12) === 0 && steering(1, 0.12) === 1 && Math.abs(steering(-0.56, 0.12) + 0.5) < 1e-9);
  check('pads are told apart', padBrand('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)') === 'playstation' && padBrand('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)') === 'nintendo' && padBrand('Xbox 360 Controller') === 'xbox' && padName(0, 'nintendo') === 'B');
  let held = [];
  const gamepad = () => ({ id: 'x', index: 0, connected: true, mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: held.includes(i), value: held.includes(i) ? 1 : 0 })) });
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [null, gamepad()] }, configurable: true });
  const presses = new PadButtons();
  held = [13, 0];
  let moves = 0;
  let accepts = 0;
  for (let t = 0; t <= 800; t += 16) {
    const down = presses.poll(t);
    moves += down.has(13) ? 1 : 0;
    accepts += down.has(0) ? 1 : 0;
  }
  check('a held direction repeats, a held button does not', moves >= 4 && moves <= 7 && accepts === 1, `${moves} moves`);

  const own = readSettings({ padButtons: { accelerate: [2, 9], brake: [2, 7], horn: 'x' }, deadzone: 3 });
  check('stored buttons are checked', JSON.stringify(own.padButtons.accelerate) === '[2]' && JSON.stringify(own.padButtons.brake) === '[7]' && own.padButtons.horn[0] === 4 && own.deadzone === 0.5);
  held = [12];
  const spare = padDrive(defaults());
  const taken = padDrive({ ...defaults(), padButtons: { ...defaults().padButtons, horn: [12] } });
  check("the d-pad's up drives unless it is bound", spare?.accelerate === true && taken === null);
  held = [7];
  check('a rebound trigger brakes', padDrive(own)?.brake === true && padDrive(own)?.accelerate === false);

  /* ---- the player's own music ---- */
  const { levelGain } = await load('own-music');
  const loud = levelGain([new Float32Array(4000).fill(0.5), new Float32Array(4000).fill(-0.5)]);
  check("loud music is turned down to the theme's level, quiet music is left", Math.abs(loud - 0.2) < 1e-3 && levelGain([new Float32Array(4000).fill(0.01)]) === 1, loud.toFixed(3));

  /* ---- the player's own maps ---- */
  const { environmentOf, nameOfFile, Uploads } = await load('uploads');
  check("a map's name is its file's, without colours and folders", nameOfFile('$f00Fast$z one.Challenge.Gbx') === 'Fast one' && nameOfFile('a/b\\c.Map.Gbx') === 'a b c' && nameOfFile('.gbx') === 'Map', nameOfFile('$f00Fast$z one.Challenge.Gbx'));
  check('its environment is in its head', environmentOf(new TextEncoder().encode('GBX..<header><desc envir="Stadium" mood="Day"/>')) === 'Stadium' && environmentOf(new Uint8Array(9)) === '');
  const none = new Uploads();
  const thrown = (path) => { try { none.file(path); return 0; } catch (error) { return error.status; } };
  check("the server is never asked for them", none.file('GameData/a.dds') === null && thrown('GameData/Tracks/Campaigns/My maps/x.Replay.gbx') === 404 && thrown('hints/my maps/x.json') === 404);

  const { loudness } = await load('music');
  check('the music at 65% is 35% louder than that, and never more than all', Math.abs(loudness(0.65) - 0.8775) < 1e-9 && loudness(0) === 0 && Math.abs(loudness(1) - 1) < 1e-9 && loudness(0.8) > loudness(0.65));

  /* ---- motion ---- */
  const { Motion } = await load('motion');
  const pose = (x, spin) => [Float32Array.of(x, 0, 0, 0, 0, 1, 0, 1, 0, 111, 0, 0, 111, 0, 0, 0, 0, 0, 0, 4), Float32Array.of(1, 0.1, spin, 0, 1)];
  for (const hz of [60, 120, 144]) {
    const motion = new Motion();
    let x = 0;
    let acc = 0;
    let last = null;
    const steps = [];
    motion.push(...pose(x, 0), true);
    for (let f = 0; f < hz; f++) {
      acc += 1000 / hz;
      for (; acc >= 10; acc -= 10) motion.push(...pose((x += 1.11), 0));
      motion.show(acc / 10);
      if (last !== null && f > 2) steps.push(motion.pos.x - last);
      last = motion.pos.x;
    }
    const spread = Math.max(...steps) - Math.min(...steps);
    check(`even motion at ${hz} Hz`, spread < 0.01, `${Math.min(...steps).toFixed(3)}..${Math.max(...steps).toFixed(3)} m a frame`);
  }
  const motion = new Motion();
  motion.push(...pose(0, 512 * Math.PI - 1), true);
  motion.push(...pose(1, 1));
  motion.show(0.5);
  check('the wheels spin on past their last turn', Math.abs(motion.wheels[2] - 0) < 0.01 || Math.abs(motion.wheels[2] - 512 * Math.PI) < 0.01, motion.wheels[2].toFixed(3));
  motion.push(...pose(500, 1));
  motion.show(0);
  check('a respawn is not driven', motion.pos.x === 500);

  /* a video's run, in its box after the video's own (film.ts) */
  const { runBox, runOfFilm } = await load('film');
  const replay = Uint8Array.from([0x47, 0x42, 0x58, 6, 0, 1, 2, 3]);
  const box = (type, size) => {
    const b = new Uint8Array(size);
    new DataView(b.buffer).setUint32(0, size);
    b.set([...type].map((c) => c.charCodeAt(0)), 4);
    return b;
  };
  const parts = [box('ftyp', 24), box('mdat', 1000), box('moov', 300), runBox({ map: 'A01-Race', uid: 'u', time: 24540, inputs: [2600, 0, 0, 0, 0, 0], replay })];
  const file = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (file.set(p, at), at + p.length), 0);
  const back = runOfFilm(file);
  check('a video carries its run and replay', back?.map === 'A01-Race' && back.time === 24540 && back.inputs.length === 6 && back.replay?.length === 8 && back.replay[3] === 6);
  check('a video without one has none', runOfFilm(file.subarray(0, 1324)) === null);

  /* ---- a kit's shapes put back from their chunks (look/kit.ts, version 2) ---- */
  const { withShapes } = await load('look/kit');
  const whole = Uint8Array.from({ length: 40 }, (_, i) => i);
  /* bytes 8-16 and 24-36 in two chunks, the rest in the kit */
  const chunks = { a: Uint8Array.from([99, ...whole.subarray(8, 16)]), b: whole.slice(24, 36) };
  const kit = { physicsBytes: Uint8Array.from([...whole.subarray(0, 8), ...whole.subarray(16, 24), ...whole.subarray(36)]), shapeSpans: Uint32Array.from([8, 0, 1, 8, 24, 1, 0, 12]), chunks: ['a', 'b'] };
  const chunksAsked = [];
  const physics = await withShapes(kit, async (name) => (chunksAsked.push(name), chunks[name]));
  check('a kit\'s physics, its shapes put back from the chunks', same([...physics], [...whole]) && same(chunksAsked, ['a', 'b']));
  check('a version 1 kit\'s is whole already', (await withShapes({ physicsBytes: whole }, async () => null)) === whole);
  let refused = false;
  await withShapes({ ...kit, shapeSpans: Uint32Array.from([8, 0, 5, 8]) }, async (name) => chunks[name]).catch(() => (refused = true));
  check('a chunk without the shape is refused', refused);

  /* ---- the arrows go the race's way (look/way.ts) ---- */
  const THREE = await vite.ssrLoadModule('three');
  const { wayAlongU, boardsOf, signsOf } = await load('look/way');
  /* a wall `long` metres along x at z, its picture's u running with x (or against it), v from `low` to `high` */
  const wall = ({ x = 0, y = 0, z = 0, long = 32, high = 4, turned = false, v = [0, 1] }) => {
    const [a, b] = turned ? [1, 0] : [0, 1];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([x, y, z, x + long, y, z, x + long, y + high, z, x, y, z, x + long, y + high, z, x, y + high, z], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([a, v[0], b, v[0], b, v[1], a, v[0], b, v[1], a, v[1]], 2));
    return g;
  };
  /* a run along x at z, on the springs for a while before it starts */
  const drive = (z, from, to, y = 0) => {
    const out = [];
    for (let i = 0; i < 20; i++) out.push(from + (i % 2) * 0.01, y + (i % 3) * 0.02, z);
    for (let i = 1; i <= 40; i++) out.push(from + ((to - from) * i) / 40, y, z);
    return Float32Array.from(out);
  };
  const all = (list, n) => list.length > 0 && [...list].every((x) => x === n);
  check('arrows with the race, and turned round where the block is', all(wayAlongU(wall({ z: 8 }), drive(0, -100, 100)), 1) && all(wayAlongU(wall({ z: 8, turned: true }), drive(0, -100, 100)), -1));
  check('at the start line too, where the car only shakes', all(wayAlongU(wall({ x: -100, z: 8 }), drive(0, -90, 100)), 1));
  check('none without a run, or where the race does not come', all(wayAlongU(wall({}), undefined), 0) && all(wayAlongU(wall({ z: 500 }), drive(0, -100, 100)), 0));
  const there = drive(20, -100, 100);
  const below = drive(20, 100, -100, -16);
  check('not of the road below, the other way', all(wayAlongU(wall({ z: 28 }), Float32Array.from([...there, ...below])), 1));
  const half = boardsOf(wall({ long: 32, high: 2, v: [0.5, 1] }), drive(8, -100, 100)).at;
  check('a board on half of its picture shows whole words', Math.min(...half.filter((_, i) => i % 2)) === 0 && Math.max(...half.filter((_, i) => i % 2)) === 1);
  /* a sign facing the car, the road turning towards +z after it */
  const bend = Float32Array.from([...Array(15)].flatMap((_, i) => [i * 5 - 75, 0, 0]).concat([...Array(15)].flatMap((_, i) => [0, 0, i * 5])));
  const sign = wall({ long: 2, high: 2 }).rotateY(-Math.PI / 2).translate(4, 1, 0);
  check('a road sign points round the bend', signsOf(sign, bend)[2] === 1);

  /* ---- the cameras a map's clips change to (map-cameras.ts) ---- */
  const { MapCameras, eyeFov } = await load('map-cameras');
  const inLoop = new MapCameras();
  const clip = (cell, id) => ({ cells: [cell], condition: 0, value: 0, keep: true, end: 3, cameras: id ? [{ kind: 0, start: 0, end: 3, keep: true, id, entity: 0, keys: [] }] : [] });
  inLoop.set({ size: [32, 8], clips: [clip([1, 0, 0], 'Internal'), clip([2, 0, 0], null)] });
  const nose = { pos: new THREE.Vector3(40, 1, 5), forward: new THREE.Vector3(0.6, 0.8, 0), up: new THREE.Vector3(-0.8, 0.6, 0) };
  check('no clip yet: the race camera', inLoop.camera(nose, 68, eyeFov(65)) === null);
  inLoop.step(0.01, nose.pos, 1000, 90);
  const fromCar = inLoop.camera(nose, 68, eyeFov(65));
  const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(fromCar.quaternion);
  check('at a loop: the car\'s own view, fixed to it, the car not drawn', !fromCar.showCar && ahead.distanceTo(nose.forward) < 1e-6);
  check('its lens is the wide one, not the race camera\'s', fromCar.fov === 84);
  check('the player\'s field of view moves it, up to its most', eyeFov(75) === 94 && eyeFov(100) === 110);
  inLoop.step(0.01, new THREE.Vector3(70, 1, 5), 1100, 90);
  check('past the loop: the race camera again', inLoop.camera(nose, 68, eyeFov(65)) === null);

  /* ---- trees (each map's trees.ts): whole, and light enough to stand in thousands ---- */
  const trees = await load('look/maps/StadiumC5/trees');
  for (const [name, near, far] of [['broad', 750, 160], ['spruce', 400, 100], ['cypress', 400, 100], ['palm', 450, 100]])
    for (const [fine, most] of [[true, near], [false, far]]) {
      const shape = trees[name](11, fine);
      const places = shape.getAttribute('position').array;
      check(`trees: a ${name}${fine ? '' : ' far off'} is whole and no more than ${most} triangles`, places.every((x) => Math.abs(x) < 2) && places.length / 9 <= most, `${places.length / 9}`);
    }
  const { wholes } = await load('look/maps/BayA1/walls');
  const blocks = new THREE.BufferGeometry();
  const block = (x) => new THREE.BoxGeometry(10, 30, 10).toNonIndexed().translate(x, 15, 0).getAttribute('position').array;
  blocks.setAttribute('position', new THREE.Float32BufferAttribute([...block(0), ...block(40)], 3));
  const which = wholes(blocks).getAttribute('whole').array;
  check('walls: a building is one, and the next another', which.slice(0, 36).every((x) => x === which[0]) && which.slice(36).every((x) => x === which[36]) && which[0] !== which[36]);
} finally {
  console.warn = warn;
  await vite.close();
}
if (failures()) process.exit(1);
