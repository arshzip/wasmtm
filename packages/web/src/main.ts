/*
 * The game: the race and its loop, what is shown when (the title over a
 * replay, a map's intro, the race, its end), and the menus' wiring. Loading a
 * map is map-loader.ts's, the cameras are cameras.ts's, the menus nav.ts's.
 */
import { startAnalytics, track } from './analytics';
import { eyeFov, MapCameras } from './map-cameras';
import * as THREE from 'three';

import createTmufModule from '../../../build/wasm/browser/tmuf.js';
import wasmUrl from '../../../build/wasm/browser/tmuf.wasm?url';
import { GameAudio, type CarAudioState } from './audio';
import { Cameras, FLIGHT_STEP, planFlight, segmentCast, type Flight } from './cameras';
import type { WheelContact } from './effects';
import { ALL_PACKS, Engine, type TmufModule } from './engine';
import { GameCache } from './game-cache';
import { Home, Title, type Game } from './home';
import { sceneHooks } from './hooks';
import { FALSE_START_MS, type Hotseat } from './hotseat';
import { HotseatScreens } from './hotseat-ui';
import { DeflatedPacks } from './deflated-packs';
import { HttpSource } from './http-source';
import { TouchControls, isPhone } from './touch';
import { Driver, NO_INPUT, windowManners } from './input';
import type { LookOptions } from './look';
import { kitFile, pictureOf, DESIGNED_MAPS } from './look/maps';
import { LIVERIES } from './look/liveries';
import { isUpload, MY_MAPS, nameOfFile, Uploads } from './uploads';
import { DEFAULT_MAP, Library, mapFile, mapLabel } from './library';
import { MapLoader, type LoadedMap } from './map-loader';
import { Motion } from './motion';
import { Music } from './music';
import { keyPress, Menus, type Screen } from './nav';
import { download, isMissing } from './net';
import { OwnMusic } from './own-music';
import { menuPresses, PAD, PadButtons, PadRumble, padName } from './pad';
import { Picker } from './picker';
import { POST_DEFAULTS, PostProcess } from './post';
import { medalOn, stillLocked } from './progress';
import {
  beats,
  countdownAt,
  formatDiff,
  formatRun,
  formatTime,
  plainName,
  InputPlayer,
  InputRecorder,
  MEDAL_NAMES,
  medalFor,
  medalTargets,
  PLAY_PLATFORM,
  PLAY_STUNTS,
  RACE_START_MS,
  type MapHeader,
  type Medal,
  type Run,
  type TickInput,
} from './race';
import { Records } from './records';
import { GRASS_DISTANCE, lightCar, placeSunGlow, poseWheels } from './scene';
import { keyName, MUSIC, SettingsStore, type GhostMode, type Settings } from './settings';
import { GHOSTS, SettingsPanel } from './settings-ui';
import { plainScenes, StoryPlayer, type StoryCamera } from './story';
import { detectDxt } from './textures';
import {
  behindCurtain,
  byId,
  clearError,
  clearNotice,
  coin,
  errorMaps,
  errorRetry,
  hasError,
  leaveError,
  loadingScreen,
  mapCredit,
  shownAuthor,
  medalTable,
  nameControls,
  notice,
  setHidden,
  setText,
  showError,
  showPad,
  showTouch,
} from './ui';

/* ---- constants ---- */

const STATE_FLOATS = 20;
const WHEEL_FLOATS = 1 + 4 * 4;
const STEP_MS = 10;
const MAX_STEPS = 5;
const SKIN_KEY = 'wasmtm:skin';
const LAST_MAP_KEY = 'wasmtm:last-map';
const AUDIO_FLOATS = 32;
/* A change throws away the game files kept on the device (game-cache.ts)
   and asks for the manifest under a name the browser has not cached: used
   when a deployment may have filled either cache with bad bytes. */
const GAME_CACHE_EPOCH = '2';
/* the field of view widens a little with speed, as the sense of speed of the
   game's camera. The field of view itself is the player's (settings.ts) */
const SPEED_FOV = { degrees: 7, lagMs: 350 };
/* the longest run looked ahead for a map's intro: two minutes */
const MAX_FLIGHT_TICKS = 12000;

/* The game's speed blur: none below blurFrom, full above blurTo (km/h). */
const SPEED_BLUR = { from: 300, to: 700, max: 0.85, lagMs: 200 };

/*
 * The quality settings: device pixels per CSS pixel (at most the display's),
 * samples per pixel and how far grass is drawn. "auto" starts at the most and
 * lowers the resolution while frames take too long, down to its minimum.
 */
const QUALITY: Record<Settings['quality'], { ratio: number; minRatio?: number; samples: number; grass: number; look: LookOptions }> = {
  auto: { ratio: 1.5, minRatio: 0.75, samples: 4, grass: 1, look: { shadow: 4096, sky: 1024, trees: 1, mirror: 768, around: 256, aroundEvery: 2 } },
  high: { ratio: 2, samples: 4, grass: 1, look: { shadow: 8192, sky: 1024, trees: 1.3, mirror: 1280, around: 320, aroundEvery: 1 } },
  medium: { ratio: 1, samples: 4, grass: 0.8, look: { shadow: 4096, sky: 1024, trees: 0.7, mirror: 512, around: 192, aroundEvery: 2 } },
  low: { ratio: 0.75, samples: 2, grass: 0.4, look: { shadow: 2048, sky: 512, trees: 0.4, mirror: 0, around: 0, aroundEvery: 1 } },
};

/* a phone's "auto": a smaller start and floor, fewer samples, smaller shadow and mirror maps */
if (isPhone()) QUALITY.auto = { ratio: 1.25, minRatio: 0.6, samples: 2, grass: 0.6, look: { shadow: 2048, sky: 512, trees: 0.6, mirror: 512, around: 0, aroundEvery: 1 } };

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* The wheels' steer angle turns them about the car's up axis: negative when
   steering right, which with three.js's right-handed rotation points them
   right (checked on screen). */
const WHEEL_STEER_SIGN = 1;

/* ---- the race's elements ---- */

const ui = {
  hud: byId('hud'),
  inputMode: byId('input-mode'),
  speed: byId('speed'),
  time: byId('time'),
  checkpoints: byId('checkpoints'),
  lap: byId('lap'),
  finish: byId('finish'),
  fps: byId('fps'),
  status: byId('status'),
  countdown: byId('countdown'),
  split: byId('split'),
  splitLabel: byId('split-label'),
  splitTime: byId('split-time'),
  splitDiff: byId('split-diff'),
  result: byId('result'),
  resultMedal: byId('result-medal'),
  resultRecord: byId('result-record'),
  speedBar: byId('speed-bar'),
  replayBanner: byId('replay-banner'),
  intro: byId('intro'),
};

/* Shown when the browser will not give the page a WebGL 2 context: graphics
   acceleration is off, the GPU or driver is blocklisted, or the browser's
   GPU process has crashed. None of that is fixable from the page, so the
   player gets the steps instead of three.js's bare message. */
const NO_WEBGL = [
  'Your browser could not start WebGL 2, which the game needs to draw.',
  'Chrome: Settings > System > turn on "Use graphics acceleration when available", then relaunch.',
  'Then open chrome://gpu: WebGL2 should read "Hardware accelerated". If it reads "Disabled" or "Software only", update the graphics driver, or enable chrome://flags/#ignore-gpu-blocklist.',
  'If the game worked here before, restart the browser: its GPU process may have crashed.',
].join('\n\n');

/** Whether a WebGL 2 context can be made, checked before any download. */
function hasWebGL2(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gl !== null;
}

/* ---- state ---- */

interface CarState {
  pos: THREE.Vector3;
  forward: THREE.Vector3;
  up: THREE.Vector3;
  velocity: THREE.Vector3;
  speed: number;
  worldTimeMs: number;
  raceTimeMs: number;
  checkpoints: number;
  finishTimeMs: number;
  respawns: number;
  finished: boolean;
  wheelContacts: number;
}

/*
 * What is going on: a replay behind the title and the home menu ("attract"),
 * the car on show ("showroom"), the flight over a new map ("intro"), the
 * race; and after the finish, as the game: the camera stops at the line
 * ("finished"), the medal popup ("medal") when the run won medals, then the
 * end screen ("podium") replaying the run.
 */
type Phase = 'attract' | 'showroom' | 'intro' | 'race' | 'finished' | 'medal' | 'podium';

/*
 * The server's list of game files: null where it serves none (a plain static
 * build: a 404, or the page itself). Throws when it could not be asked.
 */
async function servedFiles(base: string): Promise<{ files: string[]; version: string; hints: boolean } | null> {
  try {
    const { response, body } = await download(`${base}game-manifest?v=${GAME_CACHE_EPOCH}`, 'the list of game files');
    if (!(response.headers.get('content-type') ?? '').includes('json')) return null;
    return {
      files: JSON.parse(new TextDecoder().decode(body)) as string[],
      /* the server's name for these bytes: part of every game file's URL,
         so a browser never answers with an older version's response */
      version: response.headers.get('x-wasmtm-version') ?? '',
      hints: response.headers.has('x-wasmtm-hints'),
    };
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/* the maps: each kit the site has, with its map's header (tools/maps/site-data.mjs) */
async function siteMaps(base: string): Promise<Record<string, MapHeader | null>> {
  const { body } = await download(`${base}data/maps.json`, 'the list of maps');
  return (JSON.parse(new TextDecoder().decode(body)) as { kits: Record<string, MapHeader | null> }).kits;
}

/* ---- the game ---- */

async function main(): Promise<void> {
  const bootStart = performance.now();
  const settings = new SettingsStore();
  startAnalytics({
    standalone: matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
    touch: matchMedia('(pointer: coarse)').matches,
    phone: isPhone(),
  });
  settings.watch((v) => nameControls(v));
  loadingScreen.say('Starting');
  if (!hasWebGL2()) throw new Error(NO_WEBGL);
  const module = (await createTmufModule({
    locateFile: () => wasmUrl,
    printErr: (text: string) => console.debug(text),
  })) as TmufModule;

  /* the site's own data (/tm/data/: worker/index.js): each map's kit, and the
     block library the player's own maps are built from. What is downloaded
     once is kept on the device (game-cache.ts). */
  const base = import.meta.env.BASE_URL;
  const kits = await siteMaps(base);
  const gameBase = `${base}data/`;
  /* the block library's packs, kept in their downloaded form (deflated, WTBLOCKZ: the epoch names it) */
  const cache = new GameCache('wasmtm-library', `${GAME_CACHE_EPOCH}-z1`);
  cache.onTidy = (share) => loadingScreen.say(`Tidying the saved game files (once) ${Math.round(share * 100)}%`);
  const served = await servedFiles(gameBase).catch(() => null);
  /* the maps there are: those whose kit the site has */
  const builtIn = DESIGNED_MAPS.filter((map) => Object.hasOwn(kits, kitFile(map)));
  /* ask the browser not to evict the kept files under storage pressure */
  if (served) void navigator.storage?.persist?.().catch(() => false);
  const source = new HttpSource(`${gameBase}game`, cache, served?.version ?? '');
  const manifest = served?.files ?? [];
  const packs = ALL_PACKS;
  /* the maps: there without their files */
  for (const map of builtIn) {
    const file = mapFile(map, 'Challenge.Gbx').slice('GameData/'.length);
    if (!manifest.includes(file)) manifest.push(file);
  }
  /* the player's own maps */
  const uploads = new Uploads();
  await uploads.open();
  source.given = (path) => uploads.file(path);
  for (const id of uploads.ids) manifest.push(mapFile(id, 'Challenge.Gbx').slice('GameData/'.length));
  /* the library's packs come deflated file by file (deflated-packs.ts); the engine reads them plain */
  const engine = new Engine(module, new DeflatedPacks(source));
  engine.installGameDataStubs(manifest);

  let audio = new GameAudio(async (path) => (path.startsWith('own:') ? (await import('./look')).ownSound(path) : source.file(path)));
  settings.watch((v) => audio.setVolume(v.volume, v.muted));
  const music = new Music();
  settings.watch((v) => music.setVolume(v.muted ? 0 : v.music));
  const ownMusic = new OwnMusic();
  ownMusic.watch((track) => music.setOwn(track));
  const ownMusicReady = ownMusic.open();
  const records = new Records();
  const recordsReady = records.open();

  /* the game has no use for them: opened there when another map is wanted */
  let packsOpen: Promise<void> | null = null;
  const openPacks = (): Promise<void> => {
    packsOpen ??= engine.openPacks((p) => loadingScreen.download(p), false, packs).catch((error) => {
      packsOpen = null;
      throw error;
    });
    return packsOpen;
  };
  await recordsReady;
  await ownMusicReady;
  const library = new Library(manifest, (path) => source.file(path), engine, records, MY_MAPS);
  for (const map of builtIn) library.give(map, pictureOf(map));

  const statePtr = module._malloc(STATE_FLOATS * 4);
  const wheelsPtr = module._malloc(WHEEL_FLOATS * 4);
  const audioPtr = module._malloc(AUDIO_FLOATS * 4);
  const timesPtr = module._malloc(256 * 4);

  /* ---- three.js ---- */

  const scene = new THREE.Scene();
  /* no canvas antialiasing: the scene is drawn into the post pass's multisampled target */
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: false });
  } catch {
    throw new Error(NO_WEBGL);
  }
  detectDxt(renderer);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY.auto.ratio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  byId('app').appendChild(renderer.domElement);
  const post = new PostProcess(renderer);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  /* count a frame's draws over all its passes (reset in frame()) */
  renderer.info.autoReset = false;
  const camera = new THREE.PerspectiveCamera(settings.values.fov, window.innerWidth / window.innerHeight, 0.1, 50000);

  const debugCar = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 1.5, 4.5),
    new THREE.MeshLambertMaterial({ color: 0xd02020 }),
  );
  debugCar.visible = false;
  scene.add(debugCar);

  const loader = new MapLoader(module, engine, source, renderer, scene, camera);
  loader.openPacks = openPacks;
  loader.lookOptions = () => QUALITY[settings.values.quality].look;
  /** Any other map's texts, fades and shakes, from its file (a kit carries them: LoadedMap.scenes). */
  async function plainStory(map: LoadedMap): Promise<void> {
    story.openPlain(map.info.environment, null);
    try {
      const [{ readStory }, bytes] = await Promise.all([import('./story-file'), source.file(mapFile(map.name, 'Challenge.Gbx'))]);
      if (current === map) story.openPlain(map.info.environment, plainScenes(readStory(bytes)));
    } catch (error) {
      console.debug(`no scenes for ${map.name}: ${(error as Error).message}`);
    }
  }
  /* the cameras the map's own clips change to (B13's loops: the car's own view) */
  const mapCameras = new MapCameras();
  const story = new StoryPlayer(byId('app'), () => audio.storyOutput(), () => {
    const { padButtons, keys } = settings.values;
    return document.body.classList.contains('pad') && padButtons.respawn.length
      ? padName(padButtons.respawn[0], document.body.dataset.padBrand as Parameters<typeof padName>[1])
      : keyName(keys.respawn[0] ?? 'Enter').toUpperCase();
  }, scene);
  settings.watch((v) => v.stories || story.stop());
  let current: LoadedMap | null = null;
  loader.onUnload = () => {
    story.close();
    current = null;
    audio.setSounds(null);
  };

  /* ---- the cars' paints (Skins/Vehicles/<car>/<name>.zip) ---- */

  const skinsByCar = new Map<string, string[]>();
  for (const f of manifest) {
    const m = /^Skins\/Vehicles\/([^/]+)\/([^/]+)\.zip$/i.exec(f);
    if (m) skinsByCar.set(m[1], [...(skinsByCar.get(m[1]) ?? []), m[2]]);
  }
  const carOf = (map: LoadedMap) => map.info.vehicle || 'StadiumCar';
  /* the game's own car has its own */
  const paintKey = (map: LoadedMap) => (map.own ? `${SKIN_KEY}:own` : `${SKIN_KEY}:${carOf(map)}`);
  function paintOf(map: LoadedMap): string {
    if (!map.own) return skinOf(carOf(map));
    const name = localStorage.getItem(paintKey(map)) ?? '';
    return name in LIVERIES ? name : '';
  }
  const paintsOf = (map: LoadedMap) => (map.own ? Object.keys(LIVERIES).filter(Boolean) : (skinsByCar.get(carOf(map)) ?? []).sort());

  function skinOf(car: string): string {
    const name = localStorage.getItem(`${SKIN_KEY}:${car}`) ?? (car === 'StadiumCar' ? (localStorage.getItem(SKIN_KEY) ?? '') : '');
    return skinsByCar.get(car)?.includes(name) ? name : '';
  }

  /* ---- what is going on ---- */

  let phase: Phase = 'attract';
  let phaseAt = 0;
  let best: Run | null = null;
  let hotseat: Hotseat | null = null;
  let replayInputs: Int32Array | null = null;
  let replayTick = 0;
  let respawnQueued = false;
  /* after a respawn the car waits at the checkpoint for a short 3-2-1: the
     simulation is held (not ticked), so the race time does not run on */
  const RESPAWN_HOLD_MS = 600;
  let respawnHoldUntil = -Infinity;
  let respawnBeep = false;
  let resetQueued = false;
  let replayRequested = false;
  let showCollision = false;
  let showFps = false;
  let inputSource = 'keyboard';

  /* a replay is driving, and no input takes over */
  const showing = () => phase === 'podium' || phase === 'attract';
  /* the run the splits are measured against: the player's best, or the hotseat's */
  const reference = (): Run | null => (hotseat ? (hotseat.leader?.best ?? null) : best);

  function setPhase(next: Phase): void {
    phase = next;
    phaseAt = performance.now();
    if (next !== 'race') story.stop();
    if (next !== 'race') touch.show(false);
    ui.hud.hidden = !current || !(phase === 'race' || phase === 'finished' || phase === 'medal');
    ui.intro.hidden = phase !== 'intro';
    updateMusic();
  }

  function updateMusic(): void {
    const inRace = phase !== 'attract' && phase !== 'showroom' && current !== null;
    /* the game's races have none */
    music.play(!inRace ? 'menu' : null);
    music.duck(inRace && menus.holds);
  }

  /* ---- the ghost: the best run, the map's replay, or none ---- */

  /* the map's replay: 5 ints per tick (tmuf_web_replay_inputs) and its finish time */
  async function replayOf(name: string): Promise<{ inputs: Int32Array; time: number }> {
    if (current?.name === name && current.run) return current.run;
    return runOfReplay(await source.file(mapFile(name, 'Replay.gbx')));
  }

  /* another replay of the current map to watch in place of the author's (a tool-assisted run, say) */
  let otherRun: { map: string; inputs: Int32Array; time: number; label?: string } | null = null;

  /** A replay file's inputs (5 ints per tick) and finish time; `map`: also the map it carries (Challenge.Gbx bytes, empty without one). */
  function runOfReplay(bytes: Uint8Array, map?: { bytes: Uint8Array }): { inputs: Int32Array; time: number } {
    const handle = engine.withBytes(bytes, (ptr, size) =>
      module.ccall('tmuf_web_load_replay', 'number', ['number', 'number'], [ptr, size]),
    );
    if (handle < 0) throw new Error(`tmuf_web_load_replay failed (${handle})`);
    try {
      if (map) {
        const size = module.ccall('tmuf_web_replay_map', 'number', ['number', 'number'], [handle, 0]);
        const at = size > 0 ? module._malloc(size) : 0;
        if (at) {
          module.ccall('tmuf_web_replay_map', 'number', ['number', 'number'], [handle, at]);
          map.bytes = module.HEAPU8.slice(at, at + size);
          module._free(at);
        }
      }
      const count = module.ccall('tmuf_web_replay_inputs', 'number', ['number', 'number'], [handle, 0]);
      const ptr = module._malloc(Math.max(1, count * 5 * 4));
      module.ccall('tmuf_web_replay_inputs', 'number', ['number', 'number'], [handle, ptr]);
      const inputs = module.HEAP32.slice(ptr >> 2, (ptr >> 2) + count * 5);
      module._free(ptr);
      const time = module.ccall('tmuf_web_replay_race_time', 'number', ['number'], [handle]);
      return { inputs, time };
    } finally {
      module.ccall('tmuf_web_free_replay', null, ['number'], [handle]);
    }
  }

  /* the replay for the tools (trace, bake): an empty run for a map without one (United's Platform and Puzzle maps) */
  const authorRun = (name: string) => replayOf(name).catch(() => ({ inputs: new Int32Array(0), time: 0 }));

  /* the map's replay as a run's inputs; null until asked for, or without one */
  let replayGhost: { map: string; inputs: number[] | null } | null = null;
  /* which one is driving now ('file': a run raced against, below) */
  let ghostKind: GhostMode | 'file' = 'off';
  /* a run to race against on its map, chosen in the replay viewer: the ghost there, whatever the setting, until another ghost is chosen or the map changes */
  let raceAgainst: { map: string; inputs: number[]; label: string } | null = null;

  /** Reads the current map's replay for the ghost; says so when there is none. */
  async function loadReplayGhost(tell: boolean): Promise<void> {
    const name = current?.name;
    if (!name || replayGhost?.map === name) return;
    let inputs: number[] | null = null;
    try {
      const { inputs: ticks } = await replayOf(name);
      const recorder = new InputRecorder();
      for (let i = 0; i < ticks.length; i += 5) recorder.push([ticks[i], ticks[i + 1], ticks[i + 2], ticks[i + 3], ticks[i + 4]]);
      inputs = recorder.encoded();
    } catch (error) {
      console.info(`no replay for ${name}: ${(error as Error).message}`);
      if (tell) notice('This map has no author ghost');
      /* one that could not be fetched is asked for again */
      if (!isMissing(error)) return;
    }
    if (current?.name === name) replayGhost = { map: name, inputs };
  }

  function ghostInputs(): number[] | null {
    if (hotseat) return settings.values.ghost === 'off' ? null : (hotseat.leader?.best?.inputs ?? null);
    if (raceAgainst && raceAgainst.map === current?.name) return raceAgainst.inputs;
    if (settings.values.ghost === 'off') return null;
    return settings.values.ghost === 'best' ? (best?.inputs ?? null) : (replayGhost?.inputs ?? null);
  }

  function nextGhost(): void {
    const i = GHOSTS.findIndex(([mode]) => mode === settings.values.ghost);
    settings.set({ ghost: GHOSTS[(i + 1) % GHOSTS.length][0] });
  }

  /* ---- state reading ---- */

  const state: CarState = {
    pos: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, 1),
    up: new THREE.Vector3(0, 1, 0),
    velocity: new THREE.Vector3(),
    speed: 0,
    worldTimeMs: 0,
    raceTimeMs: 0,
    checkpoints: 0,
    finishTimeMs: -1,
    respawns: 0,
    finished: false,
    wheelContacts: 0,
  };

  /* what is drawn of the car and the ghost, between the physics' ticks */
  const car = new Motion();
  const ghost = new Motion();
  const cameras = new Cameras(module, camera, car);
  const probe = new THREE.Vector3();

  /** Takes a world's car after a tick (`jump`: it was put there). */
  function follow(motion: Motion, world: number, jump = false): void {
    module._tmuf_web_get_state(world, statePtr);
    module._tmuf_web_get_wheels(world, wheelsPtr);
    const wheels = module.HEAPF32.subarray(wheelsPtr >> 2, (wheelsPtr >> 2) + WHEEL_FLOATS);
    motion.push(module.HEAPF32.subarray(statePtr >> 2, (statePtr >> 2) + STATE_FLOATS), wheels, jump);
  }

  /* the race's state after a tick: the truth for the rules, the clock and the sounds */
  function readState(world: number, jump = false): void {
    follow(car, world, jump);
    const s = module.HEAPF32.subarray(statePtr >> 2, (statePtr >> 2) + STATE_FLOATS);
    state.pos.set(s[0], s[1], s[2]);
    state.forward.set(s[3], s[4], s[5]);
    state.up.set(s[6], s[7], s[8]);
    state.velocity.set(s[9], s[10], s[11]);
    state.speed = s[12];
    state.worldTimeMs = s[13];
    state.raceTimeMs = s[14];
    state.checkpoints = s[15];
    state.finishTimeMs = s[16];
    state.respawns = s[17];
    state.finished = s[18] !== 0;
    state.wheelContacts = s[19];
  }

  function updateCar(map: LoadedMap): void {
    map.scene.car.position.copy(car.pos);
    map.scene.car.quaternion.copy(car.rotation);
    debugCar.position.copy(car.pos);
    debugCar.quaternion.copy(car.rotation);
    poseWheels(map.scene.wheels, car.wheels, car.wheels[0] ?? 0, WHEEL_STEER_SIGN);
  }

  /** Draws the car where it was put, not on its way there. */
  function placeCar(map: LoadedMap): void {
    readState(map.world, true);
    car.show(1);
    updateCar(map);
    updateCamera(map, true, 0, performance.now());
  }

  /* a fixed camera set by the tests (screenshots from chosen viewpoints) */
  let cameraOverride: { position: THREE.Vector3; target: THREE.Vector3 } | null = null;

  function updateCamera(map: LoadedMap, snap: boolean, dtMs: number, now: number): void {
    if (filmShot) {
      /* a film: down to the car before the start, behind it as when driving, and watching it past the line */
      if (state.worldTimeMs < RACE_START_MS) cameras.swoop(map.track, 1 - (RACE_START_MS - state.worldTimeMs) / FILM_SWOOP_MS);
      else if (state.finished) cameras.watch();
      else {
        /* the map's own cameras too, as when driving */
        const scene = settings.values.stories ? mapCameras.camera(car, raceFov(), eyeFov(settings.values.fov)) : null;
        if (!scene && sceneCamera) cameras.cut();
        cameras.chase(map.track, state.speed, snap || (!scene && sceneCamera !== null), dtMs);
        if (scene) {
          camera.position.copy(scene.position);
          camera.quaternion.copy(scene.quaternion);
        }
        sceneCamera = scene;
        return;
      }
      sceneCamera = null;
    } else if (cameraOverride) {
      camera.position.copy(cameraOverride.position);
      camera.lookAt(cameraOverride.target);
    } else if (phase === 'finished' || phase === 'medal') cameras.watch();
    else if (showing()) cameras.beside(map.track, state.speed, snap);
    else if (phase === 'showroom') cameras.around(map.track, now);
    else if (phase === 'intro') {
      /* by the frames drawn: a map's first ones take long, and are not missed */
      flown += Math.min(dtMs, 40);
      if (!cameras.fly(map.track, flight, flown)) startRace();
    } else if (viewing() && viewer.view === 'trackside') {
      sceneCamera = null;
      cameras.beside(map.track, state.speed, snap);
    } else {
      const own = viewing() && viewer.view === 'car' ? mapCameras.eye(car, eyeFov(settings.values.fov)) : null;
      const scene = own ?? (phase === 'race' ? (story.camera(car) ?? (settings.values.stories ? mapCameras.camera(car, raceFov(), eyeFov(settings.values.fov)) : null)) : null);
      /* back from a scene's camera to behind the car: at once */
      if (!scene && sceneCamera) cameras.cut();
      cameras.chase(map.track, state.speed, snap || (!scene && sceneCamera !== null), dtMs);
      if (scene) {
        camera.position.copy(scene.position);
        camera.quaternion.copy(scene.quaternion);
      }
      /* a scene's shake on the race's camera too (its own camera has it already) */
      else if (phase === 'race') story.shake(camera.quaternion);
      sceneCamera = scene;
    }
  }
  /* the camera of the map's story or its clips, while that shows the race */
  let sceneCamera: StoryCamera | null = null;
  /** The race camera's field of view at this speed. */
  const raceFov = () => settings.values.fov + SPEED_FOV.degrees * smoothstep(80, 650, state.speed * 3.6);
  /* filming: the film's own cameras (updateCamera) */
  let filmShot = false;
  const FILM_SWOOP_MS = 1500;

  /* ---- a replay shown to the player: behind the title, and at the end ---- */

  const review = { inputs: [] as number[], paused: false, endedAt: 0 };

  /** Drives a run in the main world (the simulation is deterministic). */
  function showRun(inputs: number[]): void {
    if (!current) return;
    const ticks: number[] = [];
    const d = inputs;
    for (let i = 0; i + 6 <= d.length; i += 6) for (let k = 0; k < d[i]; k++) ticks.push(d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5]);
    Object.assign(review, { inputs, paused: false, endedAt: 0 });
    replayInputs = Int32Array.from(ticks);
    replayTick = 0;
    mapCameras.reset();
    cameras.cut();
    module._tmuf_web_reset(current.world);
    accumulator = 0;
    respawnHoldUntil = -Infinity;
    lastCheckpointCount = 0;
    lastCountdown = null;
    finishHandled = false;
    ghostPlayer = null;
    current.ghost.car.visible = false;
    current.effects.clear();
    /* behind the title there is no countdown to wait for */
    if (phase === 'attract') for (let i = 0; i < RACE_START_MS / STEP_MS; i++) tick(current);
    placeCar(current);
  }

  /** Behind the menus: the map with a car on its way, or standing at the start. */
  async function attract(): Promise<void> {
    const map = current;
    if (!map) return;
    hotseat = null;
    setPhase('attract');
    replayInputs = null;
    restart();
    if (!best) await loadReplayGhost(false);
    const inputs = best?.inputs ?? (replayGhost?.map === map.name ? replayGhost.inputs : null);
    if (current !== map || phase !== 'attract') return;
    if (inputs) showRun(inputs);
    else cameras.cut();
  }

  /* ---- the flight over a new map ---- */

  let flight: Flight = planFlight([new THREE.Vector3()]);
  let flown = 0;

  /* where the race goes: a run driven ahead in the ghost's world */
  async function scout(map: LoadedMap, inputs: number[] | null): Promise<Flight> {
    const path: THREE.Vector3[] = [];
    const point = () => {
      module._tmuf_web_get_state(map.ghost.world, statePtr);
      const s = module.HEAPF32.subarray(statePtr >> 2, (statePtr >> 2) + STATE_FLOATS);
      path.push(new THREE.Vector3(s[0], s[1], s[2]));
      return s[18] !== 0;
    };
    module._tmuf_web_reset(map.ghost.world);
    point();
    const player = inputs ? new InputPlayer(inputs) : null;
    for (let i = 1; player && i < MAX_FLIGHT_TICKS; i++) {
      const input = player.next();
      if (!input) break;
      setInput(map.ghost.world, input);
      module._tmuf_web_tick(map.ghost.world);
      if (i > RACE_START_MS / STEP_MS && i % FLIGHT_STEP === 0 && point()) break;
      /* long runs take a moment: let the page live meanwhile */
      if (i % 1500 === 0) await new Promise((resolve) => setTimeout(resolve));
    }
    return planFlight(path);
  }

  async function intro(map: LoadedMap): Promise<void> {
    if (!best) await loadReplayGhost(false);
    flight = await scout(map, best?.inputs ?? replayGhost?.inputs ?? null);
    const series = library.seriesOf(map.name);
    const level = series?.levels.find((l) => l.maps.includes(map.name))?.name ?? '';
    byId('intro-campaign').textContent = series ? [series.campaign, series.title, level].filter(Boolean).join(' · ') : '';
    byId('intro-name').textContent = map.header?.name || map.info.name;
    byId('intro-author').textContent = mapCredit(map.header);
    byId('intro-medals').innerHTML = medalTable(map.header, best);
    replayInputs = null;
    restart();
    flown = 0;
    setPhase('intro');
  }

  /* ---- the race ---- */

  const recorder = new InputRecorder();
  let runTainted = false; // driven by the map's replay at some point: not a personal run
  let ghostPlayer: InputPlayer | null = null;
  let lastCheckpointCount = 0;
  let lastCountdown: number | null = null;
  let splitHideAt = 0;
  let finishHandled = false;
  let lastRun: { run: Run; record: boolean; newMedals: number; medal: Medal } | null = null;
  let accumulator = 0;

  function showMapInfo(map: LoadedMap): void {
    const h = map.header;
    byId('map-name').textContent = h?.name || map.info.name;
    byId('map-author').textContent = mapCredit(h);
    byId('medals').innerHTML = medalTable(h, best) + (h?.playMode === PLAY_STUNTS ? '<tr><td colspan="2">stunt points are not scored</td></tr>' : '');
  }

  /** The race from its start, with no menu in the way. */
  function startRace(): void {
    menus.reset();
    replayInputs = null;
    setPhase('race');
    const seat = byId('seat');
    seat.hidden = !hotseat;
    byId('map-info').hidden = !!hotseat;
    if (hotseat) {
      const lead = hotseat.leader?.best;
      byId('seat-name').textContent = hotseat.player.name;
      byId('seat-note').textContent = `Try ${hotseat.round} of ${hotseat.tries}${lead ? ` · ${formatRun(current?.header ?? null, lead.time, lead.respawns ?? 0)} to beat` : ''}`;
    }
    restart();
  }

  function restart(): void {
    if (!current) return;
    module._tmuf_web_reset(current.world);
    module._tmuf_web_reset(current.ghost.world);
    accumulator = 0;
    respawnQueued = false;
    respawnHoldUntil = -Infinity;
    respawnBeep = false;
    lastFrame = performance.now();
    recorder.reset();
    story.reset();
    mapCameras.reset();
    runTainted = false;
    const ghostRun = ghostInputs();
    ghostPlayer = ghostRun ? new InputPlayer(ghostRun) : null;
    ghostKind = !ghostRun ? 'off' : raceAgainst && raceAgainst.map === current.name && !hotseat ? 'file' : settings.values.ghost;
    follow(ghost, current.ghost.world, true);
    lastCheckpointCount = 0;
    lastCountdown = null;
    finishHandled = false;
    ui.result.hidden = true;
    ui.split.hidden = true;
    ui.countdown.hidden = true;
    current.effects.clear();
    placeCar(current);
  }

  /* the player asked for a new start: in the hotseat that ends the try, once it is one */
  function wantRestart(): void {
    if (hotseat && phase === 'finished') return;
    if (hotseat && state.raceTimeMs > FALSE_START_MS) return endTurn(null);
    if (phase === 'finished') setPhase('race');
    restart();
  }

  /* ---- the replay viewer: a run watched in the race (the author's, a replay's, a video's) ---- */

  type ViewerView = 'chase' | 'trackside' | 'car';
  const viewer = { paused: false, speed: 1, view: 'chase' as ViewerView, time: 0, label: '', seekTo: -1, dragging: false };
  const VIEWER_SPEEDS = [0.25, 0.5, 1, 2];
  const VIEWER_VIEWS: ViewerView[] = ['chase', 'trackside', 'car'];
  const viewerEl = byId('viewer');
  const viewerSeek = byId<HTMLInputElement>('viewer-seek');
  /** A run is being watched in the race (not the end screen's loop). */
  const viewing = () => replayInputs !== null && phase === 'race' && !showing();
  /* the slider runs over the race, from its start (the countdown's end) to just short of the finish */
  const RACE_START_TICK = Math.round(RACE_START_MS / STEP_MS);
  const viewerEnd = () => Math.max(1, Math.round(viewer.time / STEP_MS) - 3);

  /** Puts the run at a tick: from the start, again (the simulation is deterministic, and quick). */
  function seekRun(target: number): void {
    const map = current;
    const inputs = replayInputs;
    if (!map || !inputs) return;
    target = Math.max(0, Math.min(RACE_START_TICK + viewerEnd(), Math.round(target)));
    restart();
    replayInputs = inputs;
    replayTick = 0;
    runTainted = true;
    for (let i = 0; i < target; i++) tick(map);
    /* its checkpoints and countdown already passed: no sounds for them now */
    lastCheckpointCount = state.checkpoints;
    if (state.worldTimeMs >= RACE_START_MS) ui.countdown.hidden = true;
    placeCar(map);
    car.show(1);
    cameras.cut();
    audio.quietCar();
  }

  function setViewerSpeed(speed: number): void {
    viewer.speed = speed;
  }

  const viewerClick = (id: string, fn: () => void) => byId(id).addEventListener('click', fn);
  viewerClick('viewer-play', () => (viewer.paused = !viewer.paused));
  viewerClick('viewer-restart', () => (viewer.seekTo = RACE_START_TICK));
  viewerClick('viewer-back', () => (viewer.seekTo = Math.max(0, replayTick - 500)));
  viewerClick('viewer-forward', () => (viewer.seekTo = replayTick + 500));
  /* the run watched, as a ghost to race: from the start, the car the player's */
  viewerClick('viewer-race', () => {
    const map = current;
    const inputs = replayInputs;
    if (!map || !inputs) return;
    const recorder = new InputRecorder();
    for (let i = 0; i + 4 < inputs.length; i += 5) recorder.push([inputs[i], inputs[i + 1], inputs[i + 2], inputs[i + 3], inputs[i + 4]]);
    raceAgainst = { map: map.name, inputs: recorder.encoded(), label: viewer.label || "Author's run" };
    viewer.paused = false;
    viewer.speed = 1;
    track('race_against', { map: map.name, kind: otherRun?.map === map.name ? 'file' : 'author' });
    startRace();
    notice(`Racing against ${raceAgainst.label}`);
  });
  viewerClick('viewer-drive', () => {
    /* the car is the player's from here (as any key does while it plays) */
    replayInputs = null;
    viewer.paused = false;
    viewer.speed = 1;
  });
  for (const pill of viewerEl.querySelectorAll<HTMLButtonElement>('[data-speed]')) pill.addEventListener('click', () => setViewerSpeed(Number(pill.dataset.speed)));
  for (const pill of viewerEl.querySelectorAll<HTMLButtonElement>('[data-view]')) pill.addEventListener('click', () => (viewer.view = pill.dataset.view as ViewerView));
  viewerSeek.addEventListener('pointerdown', () => (viewer.dragging = true));
  window.addEventListener('pointerup', () => (viewer.dragging = false));
  /* (one seek a frame however fast the slider moves: step() takes it) */
  viewerSeek.addEventListener('input', () => (viewer.seekTo = RACE_START_TICK + Number(viewerSeek.value)));
  /* keys that drive nothing: K pause, J and L five seconds, comma and period a tick, C the camera, [ and ] the speed, Home the start */
  window.addEventListener('keydown', (event) => {
    if (!viewing() || menus.open || event.ctrlKey || event.metaKey || event.altKey) return;
    if (Object.values(settings.values.keys).some((codes) => codes.includes(event.code))) return;
    const s = VIEWER_SPEEDS.indexOf(viewer.speed);
    if (event.code === 'KeyK') viewer.paused = !viewer.paused;
    else if (event.code === 'KeyJ') viewer.seekTo = Math.max(0, replayTick - 500);
    else if (event.code === 'KeyL') viewer.seekTo = replayTick + 500;
    else if (event.code === 'Home') viewer.seekTo = RACE_START_TICK;
    else if (event.code === 'Comma' && viewer.paused) viewer.seekTo = Math.max(0, replayTick - 1);
    else if (event.code === 'Period' && viewer.paused && current) {
      tick(current);
      car.show(1);
    } else if (event.code === 'KeyC') viewer.view = VIEWER_VIEWS[(VIEWER_VIEWS.indexOf(viewer.view) + 1) % VIEWER_VIEWS.length];
    else if (event.code === 'BracketLeft') setViewerSpeed(VIEWER_SPEEDS[Math.max(0, s - 1)]);
    else if (event.code === 'BracketRight') setViewerSpeed(VIEWER_SPEEDS[Math.min(VIEWER_SPEEDS.length - 1, s + 1)]);
    else return;
    event.preventDefault();
  });

  /** The viewer as the run stands now (updateHud). */
  function drawViewer(): void {
    const on = viewing();
    document.body.classList.toggle('viewing', on);
    setHidden(viewerEl, !on);
    if (!on) return;
    viewerEl.classList.toggle('paused', viewer.paused);
    const end = viewerEnd();
    if (viewerSeek.max !== String(end)) viewerSeek.max = String(end);
    const at = Math.max(0, Math.min(end, replayTick - RACE_START_TICK));
    if (!viewer.dragging) viewerSeek.value = String(at);
    viewerSeek.style.setProperty('--done', `${(at / end) * 100}%`);
    setText(byId('viewer-time'), formatTime(Math.max(0, state.raceTimeMs)));
    setText(byId('viewer-total'), formatTime(viewer.time));
    const playLabel = viewer.paused ? 'Play (K)' : 'Pause (K)';
    const play = byId('viewer-play');
    if (play.getAttribute('aria-label') !== playLabel) {
      play.setAttribute('aria-label', playLabel);
      play.title = playLabel;
    }
    for (const pill of viewerEl.querySelectorAll<HTMLElement>('[data-speed]')) pill.classList.toggle('on', Number(pill.dataset.speed) === viewer.speed);
    for (const pill of viewerEl.querySelectorAll<HTMLElement>('[data-view]')) pill.classList.toggle('on', pill.dataset.view === viewer.view);
    const r = replayInputs!;
    const i = Math.max(0, replayTick - 1) * 5;
    byId('viewer-gas').classList.toggle('on', (r[i] ?? 0) > 0);
    byId('viewer-brake').classList.toggle('on', (r[i + 1] ?? 0) > 0);
    byId('viewer-steer').style.transform = `translateX(${((r[i + 2] ?? 0) / 65536) * 30}px)`;
  }

  async function startReplay(): Promise<void> {
    if (!current || hotseat) return;
    const { name } = current;
    try {
      const run = otherRun?.map === name ? otherRun : await replayOf(name);
      if (current?.name !== name || phase !== 'race') return;
      track('replay_watch', { map: name, kind: otherRun?.map === name ? 'file' : 'author' });
      restart();
      replayInputs = run.inputs;
      replayTick = 0;
      viewer.time = run.time;
      viewer.paused = false;
      viewer.label = otherRun?.map === name ? (otherRun.label ?? 'Replay') : "Author's run";
    } catch (error) {
      console.warn('replay unavailable', error);
      notice("This map has no author's run to watch");
    }
  }

  function checkpointTimes(world: number): number[] {
    const n = module.ccall('tmuf_web_checkpoint_times', 'number', ['number', 'number', 'number'], [world, timesPtr, 256]);
    return Array.from(module.HEAP32.subarray(timesPtr >> 2, (timesPtr >> 2) + Math.max(0, Math.min(n, 256))));
  }

  /* checkpoints, the finish and the countdown: HUD and sounds */
  function raceEvents(map: LoadedMap, now: number, triggerCorpus: number): void {
    /* a replay reached the line, or ran out: watch it again */
    if (showing() && !review.endedAt && (state.finished || replayTick * 5 > (replayInputs?.length ?? 0) + 1000)) review.endedAt = now;
    if (phase === 'attract') return;
    /* after a respawn: one beep as the car goes again */
    if (respawnBeep && now >= respawnHoldUntil) {
      respawnBeep = false;
      audio.playInterface('RaceGo');
    }
    const figure = countdownAt(state.worldTimeMs);
    if (figure !== lastCountdown) {
      if (figure !== null) {
        ui.countdown.textContent = figure === 0 ? 'GO!' : String(figure);
        /* each figure pops in afresh */
        ui.countdown.style.animation = 'none';
        void ui.countdown.offsetWidth;
        ui.countdown.style.animation = '';
        audio.playInterface(figure === 0 ? 'RaceGo' : `Race${figure}`);
      }
      lastCountdown = figure;
    }
    setHidden(ui.countdown, figure === null);

    if (state.checkpoints > lastCheckpointCount) {
      const times = checkpointTimes(map.world);
      const index = times.length - 1;
      const time = times[index] ?? state.raceTimeMs;
      const cpPerLap = map.info.checkpoints + 1;
      const isFinish = state.finished;
      ui.splitLabel.textContent = isFinish
        ? 'finish'
        : (index + 1) % cpPerLap === 0
          ? `lap ${Math.floor((index + 1) / cpPerLap)}`
          : `checkpoint ${(index + 1) % cpPerLap}/${map.info.checkpoints}`;
      ui.splitTime.textContent = formatTime(time);
      const split = runTainted ? undefined : reference()?.checkpoints[index];
      ui.splitDiff.textContent = split === undefined ? '' : formatDiff(time - split);
      ui.splitDiff.className = split !== undefined && time <= split ? 'ahead' : 'behind';
      ui.split.hidden = isFinish;
      splitHideAt = now + 3000;
      if (!isFinish) {
        const corpus = triggerCorpus >= 0 ? module.ccall('tmuf_web_trigger_sound', 'number', ['number', 'number'], [map.track, triggerCorpus]) : -1;
        if (split !== undefined) audio.playInterface(time <= split ? 'RaceCheckPointAhead' : 'RaceCheckPointLate');
        else if (corpus >= 0 && !map.own) audio.playScene(corpus);
        else audio.playInterface((index + 1) % cpPerLap === 0 ? 'RaceLap' : 'RaceCheckPoint');
      }
      lastCheckpointCount = state.checkpoints;
    }
    if (now > splitHideAt) setHidden(ui.split, true);

    if (state.finished && !finishHandled && phase === 'race') {
      finishHandled = true;
      finish(map);
    }
  }

  function finish(map: LoadedMap): void {
    const { header } = map;
    const time = state.finishTimeMs;
    const { respawns } = state;
    const before = reference();
    const run: Run = { time, respawns, checkpoints: checkpointTimes(map.world), inputs: recorder.encoded(), date: Date.now(), playMode: header?.playMode ?? 0 };
    const medal = medalFor(header, time, respawns);
    const better = beats(header?.playMode, time, respawns, before);
    const record = !runTainted && better && !hotseat;
    ui.finish.textContent = `finish ${formatTime(time)}${header?.playMode === PLAY_PLATFORM ? ` · ${respawns} resp.` : ''}`;
    ui.resultMedal.textContent = medal ? `${MEDAL_NAMES[medal]} medal` : '';
    ui.resultMedal.className = medal ? `medal-text-${medal}` : '';
    if (runTainted) ui.resultRecord.textContent = "the author's run";
    else if (!before) ui.resultRecord.textContent = hotseat ? 'the time to beat' : 'first finish';
    else ui.resultRecord.innerHTML = `<span class="${better ? 'ahead' : 'behind'}">${formatDiff(time - before.time)}</span> ${hotseat ? (better ? 'takes the lead' : 'behind the lead') : better ? 'new record!' : 'vs best'}`;
    ui.result.hidden = false;
    audio.playInterface('RaceFinish');
    const rank = (m: Medal) => (m ? ['bronze', 'silver', 'gold', 'author'].indexOf(m) + 1 : 0);
    const gained = record ? Math.max(0, rank(medal) - rank(before ? medalFor(header, before.time, before.respawns ?? 0) : null)) : 0;
    lastRun = { run, record, newMedals: gained, medal };
    if (!runTainted && !hotseat) track('race_finish', { map: map.name, time_ms: time, medal: medal ?? 'none', record, first: !before, respawns, input: inputSource });
    setPhase('finished');
    if (record && header) keepRecord(map, run, gained > 0 ? medal : null, before !== null);
  }

  function keepRecord(map: LoadedMap, run: Run, newMedal: Medal, hadOne: boolean): void {
    const series = library.seriesOf(map.name);
    const next = series ? series.levels.findIndex((l) => l.maps.includes(map.name)) + 1 : 0;
    const locked = () => (settings.values.unlock && series?.levels[next] ? stillLocked(series, next, library) : 0);
    const before = locked();
    best = run;
    void records.save(map.header!.uid, run).then((kept) => {
      if (!kept) notice('This record could not be saved on this device. Free some space, or export your records in the settings before you close the page.', true);
    });
    showMapInfo(map);
    if (before > 0 && locked() === 0) notice(`The ${series!.levels[next].name.toLowerCase()} maps are open`);
    window.setTimeout(() => {
      if (newMedal) audio.playInterface(newMedal === 'author' ? 'RaceAuthor' : `Race${newMedal[0].toUpperCase()}${newMedal.slice(1)}`);
      else if (hadOne) audio.playInterface('RaceNewRecord');
    }, 700);
  }

  /* the phases' timing, each frame */
  function updatePhases(now: number): void {
    if (phase === 'finished' && now - phaseAt > 2500 && lastRun) {
      ui.result.hidden = true;
      if (hotseat) endTurn(runTainted ? null : lastRun.run);
      else if (lastRun.newMedals > 0 && lastRun.medal) showMedal(lastRun.medal, lastRun.newMedals);
      else showEnd();
    }
    if (showing() && review.endedAt && now - review.endedAt > 2500) showRun(review.inputs);
  }

  let lastSpeedFill = -1;
  function updateHud(fps: number): void {
    const kmh = Math.round(state.speed * 3.6);
    setText(ui.speed, String(kmh));
    /* the bar fills up to 700 km/h; moved by transform only (no layout) */
    const fill = Math.round(Math.min(1, kmh / 700) * 200) / 200;
    if (fill !== lastSpeedFill) {
      lastSpeedFill = fill;
      ui.speedBar.style.transform = `scaleX(${fill})`;
    }
    /* before the start the game's chrono counts up from minus the countdown */
    setText(
      ui.time,
      state.finished
        ? formatTime(state.finishTimeMs)
        : state.worldTimeMs < RACE_START_MS
          ? `-${formatTime(RACE_START_MS - state.worldTimeMs)}`
          : formatTime(state.raceTimeMs),
    );
    const total = current?.info.checkpoints ?? 0;
    const laps = Math.max(1, current?.info.laps ?? 1);
    const perLap = total + 1;
    const lapsDone = laps > 1 ? Math.min(laps - 1, Math.floor(state.checkpoints / perLap)) : 0;
    const inLap = state.checkpoints - lapsDone * perLap;
    setText(ui.checkpoints, total > 0 ? `checkpoint ${Math.min(inLap, total)}/${total}` : 'no checkpoints');
    setText(ui.lap, laps > 1 ? `· lap ${lapsDone + 1}/${laps}` : '');
    setText(ui.fps, showFps ? `${fps.toFixed(0)} fps · ${renderer.info.render.calls} draws` : '');
    const mouse = driver.mouseSteering && inputSource.includes('mouse') && 'mouse steering';
    const flags = [showCollision && 'collision view', audio.muted && 'sound off', audio.engineMode === 'samples' && 'sampled engine', ghostFlag(), mouse];
    setText(ui.status, flags.filter(Boolean).join(' · '));
    const watching = replayInputs !== null && phase === 'race';
    setHidden(ui.replayBanner, !watching);
    if (watching) setText(ui.inputMode, `${viewer.label || "Author's run"} · ${current?.header?.name ?? current?.name ?? ''}${viewer.paused ? ' · paused' : viewer.speed !== 1 ? ` · ${viewer.speed}×` : ''}`);
    drawViewer();
    document.body.classList.toggle('racing', phase === 'race' && !watching && state.worldTimeMs > 0);
  }

  /** Which ghost the race is against, for the corner: the run raced against, the hotseat leader, the author, your best, or none. */
  function ghostFlag(): string {
    if (ghostKind === 'file' && raceAgainst) {
      const label = raceAgainst.label.length > 32 ? `${raceAgainst.label.slice(0, 31)}…` : raceAgainst.label;
      return `ghost: ${label}`;
    }
    const mode = settings.values.ghost;
    if (mode === 'off') return 'ghost off';
    if (hotseat) return 'leader ghost';
    return mode === 'replay' ? 'author ghost' : ghostPlayer || phase !== 'race' ? 'your best ghost' : 'your best ghost (no run yet)';
  }

  /* the corner's Menu button: out of sight while racing, back while the mouse moves */
  let pointerAwake = 0;
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    document.body.classList.add('pointer-awake');
    clearTimeout(pointerAwake);
    pointerAwake = window.setTimeout(() => document.body.classList.remove('pointer-awake'), 2500);
  });

  /* ---- the menus ---- */

  const driver = new Driver(settings);
  const touch = new TouchControls(() => {
    respawnQueued = true;
  });
  driver.touch = () => touch.read();
  const menus = new Menus();
  menus.onSound = (sound) => audio.menu(sound);
  const touchBack = byId<HTMLButtonElement>('touch-back');
  touchBack.addEventListener('click', () => menus.press('back'));
  menus.onChange = () => {
    driver.release();
    touchBack.hidden = !menus.open || ['title', 'home', 'endscreen'].includes(menus.top?.el.id ?? '');
    if (!menus.open) (document.activeElement as HTMLElement | null)?.blur();
    updateMusic();
  };
  settings.watch(() => updateMusic());

  const picker = new Picker(library, settings, () => audio.menu('move'));
  /* who comes for the game sees it behind the title */
  let builtInFirst = library.has(builtIn[0]);
  const lastMap = () => {
    if (builtInFirst) return builtIn[0];
    const id = localStorage.getItem(LAST_MAP_KEY);
    return id && library.has(id) ? id : library.has(DEFAULT_MAP) ? DEFAULT_MAP : library.ids[0];
  };
  function nextMap(from = current?.name ?? lastMap()): string {
    let id = library.next(from);
    for (let i = 0; i < library.ids.length && !picker.open(id); i++) id = library.next(id);
    return id;
  }
  function campaigns(): void {
    if (!menus.has(picker)) menus.show(picker.aim('Campaigns', current?.name ?? lastMap(), race));
  }

  /* ---- the player's own maps ---- */

  /* a replay to watch once its map is there */
  let watchOnLoad = false;

  /** A replay file: its map (the library's of its uid, else the one it carries, kept as the player's), then its run on it. */
  async function addReplay(file: File): Promise<{ id: string; kept: boolean }> {
    const map = { bytes: new Uint8Array(0) };
    let run: { inputs: Int32Array; time: number };
    try {
      run = runOfReplay(new Uint8Array(await file.arrayBuffer()), map);
    } catch {
      throw new Error(`${file.name} is not a replay (.Replay.Gbx).`);
    }
    return watchOn(file.name, map.bytes, run);
  }

  /** A video this page made (film.ts): the run inside it, watched as a replay is. */
  async function addFilm(file: File): Promise<{ id: string; kept: boolean }> {
    const { runOfFilm } = await import('./film');
    const film = runOfFilm(new Uint8Array(await file.arrayBuffer()));
    if (!film?.inputs.length) throw new Error(`${file.name} has no run in it: only videos exported from wasmtm do.`);
    /* the map from the replay inside it; the run from its own inputs, as it was driven */
    const map = { bytes: new Uint8Array(0) };
    if (film.replay) {
      try {
        runOfReplay(film.replay, map);
      } catch {
        /* the map by its name or id, then */
      }
    }
    return watchOn(file.name, map.bytes, { inputs: ticksOf(film.inputs), time: film.time }, film.uid, film.map);
  }

  /** A run to watch on its map: the library's of that id or uid, else the map it came with, kept as the player's. */
  async function watchOn(name: string, mapBytes: Uint8Array, run: { inputs: Int32Array; time: number }, uid?: string, mapId?: string): Promise<{ id: string; kept: boolean }> {
    const header = mapBytes.length ? (engine.mapHeader(mapBytes) as MapHeader | null) : null;
    const key = header?.uid || uid;
    const byId = mapId && library.has(mapId) && (!key || library.header(mapId)?.uid === undefined || library.header(mapId)?.uid === key) ? mapId : undefined;
    const known = byId ?? (key ? (library.idOf(key) ?? builtIn.find((id) => kits[kitFile(id)]?.uid === key)) : undefined);
    let result: { id: string; kept: boolean };
    if (known && library.has(known)) result = { id: known, kept: true };
    else if (header?.uid) result = await uploads!.add(new File([mapBytes as Uint8Array<ArrayBuffer>], `${nameOfFile(name).replace(/\.mp4$/i, '').replace(/ (480|720|1080)p$/, '')}.Challenge.Gbx`), (bytes) => engine.mapHeader(bytes) as MapHeader | null);
    else throw new Error(`${name} carries no map to watch it on, and its map is not here.`);
    otherRun = { map: result.id, ...run, label: name };
    loader.runFor = { map: result.id, inputs: run.inputs };
    watchOnLoad = true;
    return result;
  }

  /** Takes map files and replays; one alone is raced (a replay: watched) at once. */
  async function addMaps(files: File[]): Promise<void> {
    if (!uploads || !files.length) return;
    let last = '';
    let kept = true;
    for (const file of files) {
      try {
        const replay = /\.replay\.gbx$/i.test(file.name);
        const video = /\.mp4$/i.test(file.name) || file.type === 'video/mp4';
        const added = video ? await addFilm(file) : replay ? await addReplay(file) : await uploads.add(file, (bytes) => engine.mapHeader(bytes) as MapHeader | null);
        last = added.id;
        kept &&= added.kept;
        if (isUpload(last)) library.own(uploads.ids, last);
        /* loaded again: then its replay is watched (load) */
        if (current?.name === last) stale = true;
      } catch (error) {
        notice((error as Error).message, true);
      }
    }
    if (!last) return;
    if (!kept) notice('This browser keeps no files: the map is gone when the page closes', true);
    const kindOf = (f: File) => (/\.mp4$/i.test(f.name) ? 'video' : /\.replay\.gbx$/i.test(f.name) ? 'replay' : 'map');
    const kinds = [...new Set(files.map(kindOf))];
    track('upload', { kind: kinds.length === 1 ? kinds[0] : 'mixed', count: files.length });
    if (files.length === 1) race(last);
    else if (menus.top === picker) picker.refresh();
    else if (menus.top === home) home.update();
  }
  if (uploads) {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.gbx,.mp4,video/mp4';
    input.addEventListener('change', () => {
      const files = [...(input.files ?? [])];
      input.value = '';
      void addMaps(files);
    });
    picker.mine = {
      series: MY_MAPS,
      add() {
        /* browsers open the dialog only for a key or a click */
        if (navigator.userActivation && !navigator.userActivation.isActive) notice('Choosing a file takes a key or a click');
        else input.click();
      },
      remove(id) {
        void uploads.remove(id);
        library.own(uploads.ids, id);
        picker.refresh();
      },
    };
    const carries = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    window.addEventListener('dragover', (event) => {
      if (carries(event)) event.preventDefault();
    });
    window.addEventListener('drop', (event) => {
      if (!carries(event)) return;
      event.preventDefault();
      void addMaps([...(event.dataTransfer?.files ?? [])]);
    });
  }

  const panel = new SettingsPanel(settings, records, ownMusic, notice, () => menus.close(), () => {
    if (!current?.header) return;
    best = records.get(current.header.uid);
    showMapInfo(current);
  });
  const controls: Screen = { el: byId('controls') };
  byId('controls-back').addEventListener('click', () => menus.close());

  const game: Game = {
    menus,
    library,
    records,
    lastMap,
    race,
    openMap: (id) => picker.open(id),
    campaigns,
    mine: uploads && (() => menus.show(picker.aim('Campaigns', current?.name ?? lastMap(), race, MY_MAPS))),
    hotseat: () => menus.show(seats.setup),
    settings: () => menus.show(panel),
    controls: () => menus.show(controls),
    cars: () => (current ? { car: carOf(current), own: !!current.own, chosen: paintOf(current), paints: paintsOf(current) } : null),
    showCar(shown) {
      if (!current || loading) return;
      if (!shown) return void attract();
      replayInputs = null;
      restart();
      setPhase('showroom');
    },
    paint(name, keep) {
      if (!current) return;
      if (keep) localStorage.setItem(paintKey(current), name);
      void loader.applySkin(current, name);
    },
  };
  const home = new Home(game, () => menus.reset(title));
  const title = new Title(() => {
    audio.menu('accept');
    menus.reset(home);
  });
  library.onHeader = () => {
    if (menus.top === home) home.update();
  };

  /** Back to the home menu, the map going on behind it. */
  function goHome(): void {
    void behindCurtain(() => {
      hotseat = null;
      menus.reset(home);
      void attract();
    });
  }

  /* pausing: Esc, the pad's Start, or leaving the window, while the race runs */
  const pauseScreen: Screen = {
    el: byId('pause'),
    wrap: true,
    press(press) {
      if (press !== 'start') return false;
      menus.close();
      return true;
    },
    opened() {
      const given = hotseat !== null && state.raceTimeMs > FALSE_START_MS;
      byId('pause-restart').textContent = given ? 'Give up this try' : 'Restart';
      byId('pause-maps').hidden = hotseat !== null;
      byId('pause-home').textContent = hotseat ? 'End the hotseat' : 'Main menu';
    },
  };
  function pause(): void {
    if (current && !loading && !menus.open && phase === 'race' && !state.finished) menus.show(pauseScreen);
  }
  const on = (id: string, go: () => void) => byId(id).addEventListener('click', go);
  on('pause-resume', () => menus.close());
  on('pause-restart', () => {
    menus.reset();
    resetQueued = true;
  });
  on('pause-maps', campaigns);
  on('pause-settings', () => menus.show(panel));
  on('pause-controls', () => menus.show(controls));
  on('pause-home', goHome);
  /* the main menu's music button: off, and back on as loud as it was */
  const MUSIC_LEVEL_KEY = 'wasmtm:music-level';
  const musicButton = byId<HTMLButtonElement>('home-music');
  on('home-music', () => {
    if (settings.values.music > 0) {
      try {
        localStorage.setItem(MUSIC_LEVEL_KEY, String(settings.values.music));
      } catch {
        /* then the usual level */
      }
      settings.set({ music: 0 });
    } else {
      let level = MUSIC;
      try {
        level = Number(localStorage.getItem(MUSIC_LEVEL_KEY)) || MUSIC;
      } catch {
        /* the usual level */
      }
      settings.set({ music: Math.min(1, Math.max(0.05, level)) });
    }
    track('music', { on: settings.values.music > 0 });
  });
  settings.watch((v) => {
    musicButton.textContent = v.music > 0 ? 'Music: on' : 'Music: off';
    musicButton.setAttribute('aria-pressed', String(v.music > 0));
  });
  /* no music comes with the page: the button only with the player's own */
  ownMusic.watch((track) => (musicButton.hidden = !track));
  on('corner-menu', pause);
  /* away from the tab mid-race: wait there */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  /* Esc in fullscreen goes to the browser (it leaves fullscreen): pause too */
  document.addEventListener('fullscreenchange', () => {
    if (document.fullscreenElement === null) pause();
  });

  /* ---- after the finish ---- */

  const medalScreen: Screen = {
    el: byId('medal-popup'),
    live: true,
    back: showEnd,
    press(press) {
      if (press !== 'start') return false;
      showEnd();
      return true;
    },
  };
  on('medal-popup-ok', showEnd);
  function showMedal(medal: Exclude<Medal, null>, count: number): void {
    byId('medal-popup-title').textContent = `You won ${count} medal${count > 1 ? 's' : ''}!`;
    byId('medal-popup-coin').className = `coin big coin-${medal}`;
    menus.reset(medalScreen);
    setPhase('medal');
  }

  const improve = () => void behindCurtain(startRace);
  const endScreen: Screen = {
    el: byId('endscreen'),
    live: true,
    first: () => byId('end-improve'),
    back: improve,
    press(press) {
      if (press === 'next') byId('end-next').click();
      else if (press === 'prev') showRun(review.inputs);
      else if (press === 'other') byId('end-pause').click();
      else if (press === 'start') byId('end-menu').click();
      else if (press === 'view') campaigns();
      else return false;
      return true;
    },
  };
  on('end-improve', improve);
  on('end-next', () => race(nextMap()));
  on('end-menu', goHome);
  on('end-campaigns', campaigns);
  on('end-rewind', () => showRun(review.inputs));
  on('end-pause', () => (review.paused = !review.paused));

  /* ---- the run shown, saved: as the game's replay, or as a video ---- */

  const saveScreen: Screen = {
    el: byId('save'),
    live: true,
    wrap: true,
    first: () => byId('save-replay'),
    opened() {
      void Promise.all(([480, 720, 1080] as const).map(async (h) => [h, await import('./film').then((f) => f.canFilm(h))] as const)).then((sizes) => {
        for (const [h, can] of sizes) byId<HTMLButtonElement>(`save-video-${h}`).disabled = !can;
        byId('save-no-video').hidden = sizes.some(([, can]) => can);
        byId('save-video-note').hidden = !sizes.some(([, can]) => can);
      });
    },
  };
  on('end-save', () => menus.show(saveScreen));
  on('save-back', () => menus.close());
  on('save-replay', () => void saveReplay());
  for (const h of [480, 720, 1080] as const) on(`save-video-${h}`, () => void filmRun(h));

  const fileName = (map: LoadedMap, time: number) => `${plainName(map.header?.name || map.name)} ${formatTime(time).replace(':', 'm').replace('.', 's')}`;

  function saveBytes(bytes: Uint8Array, name: string, type: string): void {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }

  /* the run's inputs, a tick each (5 ints), from the run-length ones */
  function ticksOf(inputs: number[]): Int32Array {
    const ticks: number[] = [];
    for (let i = 0; i + 6 <= inputs.length; i += 6) for (let k = 0; k < inputs[i]; k++) ticks.push(inputs[i + 1], inputs[i + 2], inputs[i + 3], inputs[i + 4], inputs[i + 5]);
    return Int32Array.from(ticks);
  }

  /* the run as the game's replay (tmuf_web_write_replay), or why not */
  async function replayFile(map: LoadedMap, run: Run): Promise<Uint8Array | string> {
    if (map.header?.playMode === PLAY_STUNTS) return "Stunts runs can't be saved as the game's replay yet";
    /* a map's track holds its kit: the replay carries the map's own file */
    const mapBytes = await source.file(mapFile(map.name, 'Challenge.Gbx')).catch(() => null);
    const ticks = ticksOf(run.inputs);
    const ticksPtr = module._malloc(Math.max(4, ticks.length * 4));
    module.HEAP32.set(ticks, ticksPtr >> 2);
    const mapPtr = mapBytes ? module._malloc(mapBytes.length) : 0;
    if (mapBytes) module.HEAPU8.set(mapBytes, mapPtr);
    const out = module._malloc(8);
    try {
      const size = module.ccall(
        'tmuf_web_write_replay',
        'number',
        ['number', 'number', 'number', 'string', 'number', 'number', 'string', 'number', 'number'],
        [map.track, ticksPtr, ticks.length / 5, 'wasmtm', mapPtr, mapBytes?.length ?? 0, map.info.vehicle, out, out + 4],
      );
      if (size <= 0) return "This run couldn't be written as a replay";
      const bytesPtr = module.HEAP32[(out + 4) >> 2];
      const bytes = module.HEAPU8.slice(bytesPtr, bytesPtr + size);
      module.ccall('tmuf_web_free', null, ['number'], [bytesPtr]);
      /* the game's respawn sets the car down at rest, this app's keeps its speed */
      if (module.HEAP32[out >> 2] >>> 0 !== run.time) return 'This run used a respawn, which a .Replay.Gbx would play out differently';
      return bytes;
    } finally {
      module._free(ticksPtr);
      if (mapPtr) module._free(mapPtr);
      module._free(out);
    }
  }

  async function saveReplay(): Promise<void> {
    const map = current;
    const run = lastRun?.run;
    if (!map || !run) return;
    const replay = await replayFile(map, run);
    if (typeof replay === 'string') return notice(replay);
    saveBytes(replay, `${fileName(map, run.time)}.Replay.Gbx`, 'application/octet-stream');
    track('replay_save', { map: map.name });
    notice('Replay saved');
  }

  /*
   * A video of the run: the race stepped on the film's clock, a frame each
   * 1/60 s, drawn at the film's size with the time and speed over it. The
   * page's own loop and sound wait meanwhile.
   */
  let filmCancelled = false;
  let filmLoudness = 0;
  on('film-cancel', () => (filmCancelled = true));
  const filmScreen: Screen = { el: byId('film'), live: true, back: () => (filmCancelled = true) };

  async function filmRun(height: 480 | 720 | 1080): Promise<void> {
    const map = current;
    const run = lastRun?.run;
    if (!map || !run || filming) return;
    const { Film, FILM_FPS, FILM_RATE } = await import('./film');
    let film: Awaited<ReturnType<typeof Film.open>>;
    try {
      film = await Film.open(height);
    } catch (error) {
      return notice((error as Error).message);
    }
    const replay = await replayFile(map, run);
    menus.show(filmScreen);
    const bar = byId('film-bar');
    const label = byId('film-label');
    label.textContent = `${height}p`;
    const ms = 1000 / FILM_FPS;
    /* from the swoop down to the car (the countdown's end) to two seconds after the finish: one watching the car, one the card */
    const skip = Math.floor((RACE_START_MS - FILM_SWOOP_MS) / ms);
    const frames = Math.ceil((RACE_START_MS + run.time + 2000) / ms);
    /* the sound, mixed on the film's clock: the race's sounds on an offline
       context, stopped at each frame to be told where the car is */
    const offline = film.sound ? new OfflineAudioContext(2, Math.ceil(((frames + 1) * ms * FILM_RATE) / 1000), FILM_RATE) : null;
    const live = audio;
    const sound = offline ? await live.filmCopy(offline).catch((error: Error) => (console.warn('film sound', error), null)) : null;
    filming = true;
    filmShot = true;
    filmCancelled = false;
    const filmStarted = performance.now();
    let filmSaved = false;
    live.hold(true);
    if (sound) audio = sound;
    /* the picture: 2.39 to 1 between black bars, with motion blur */
    const ratio = renderer.getPixelRatio();
    const blur = post.settings.motionBlur;
    post.settings.motionBlur = Math.max(blur, POST_DEFAULTS.motionBlur);
    const wide = Math.round(film.width / 2.39 / 2) * 2;
    renderer.setPixelRatio(1);
    renderer.setSize(film.width, wide, false);
    camera.aspect = film.width / wide;
    camera.updateProjectionMatrix();
    const page = document.createElement('canvas');
    page.width = film.width;
    page.height = film.height;
    const pen = page.getContext('2d') as CanvasRenderingContext2D;
    const look = { font: getComputedStyle(document.documentElement).getPropertyValue('--num-font') || 'sans-serif', title: plainName(map.header?.name || map.name), wide, frames: frames - skip, time: run.time };
    let rendering: Promise<AudioBuffer> | null = null;
    try {
      showRun(run.inputs);
      let now = performance.now();
      lastFrame = now;
      for (let k = 0; k < frames && !filmCancelled; k++) {
        if (offline && k > 0) {
          /* the sound runs on to this frame and waits there */
          const reached = offline.suspend((k * ms) / 1000);
          if (rendering) void offline.resume();
          else rendering = offline.startRendering();
          await reached;
        }
        now += ms;
        step(now);
        if (k < skip) continue;
        drawFilmFrame(pen, look, k - skip);
        await film.add(page, k - skip);
        bar.style.transform = `scaleX(${(k + 1) / frames})`;
        if (k % 4 === 0) await new Promise((resolve) => setTimeout(resolve));
      }
      if (filmCancelled) {
        film.cancel();
        return;
      }
      label.textContent = 'Finishing';
      if (offline && rendering) {
        void offline.resume();
        const mixed = await rendering;
        /* for the tests: how loud the race is, from the start to the finish (the engine, mostly) */
        const samples = mixed.getChannelData(0);
        const from = Math.round((RACE_START_MS / 1000) * mixed.sampleRate);
        const to = Math.min(samples.length, Math.round(((RACE_START_MS + run.time) / 1000) * mixed.sampleRate));
        let sum = 0;
        for (let i = from; i < to; i += 16) sum += samples[i] * samples[i];
        filmLoudness = Math.sqrt(sum / Math.max(1, Math.ceil((to - from) / 16)));
        await film.addSound(mixed, (skip * ms) / 1000);
      }
      const mp4 = await film.finish({
        map: map.name,
        uid: map.header?.uid ?? '',
        time: run.time,
        inputs: run.inputs,
        replay: typeof replay === 'string' ? null : replay,
      });
      saveBytes(mp4, `${fileName(map, run.time)} ${height}p.mp4`, 'video/mp4');
      filmSaved = true;
      notice(sound ? 'Video saved' : 'Video saved, without sound: this browser cannot encode it');
    } catch (error) {
      film.cancel();
      console.warn('film failed', error);
      notice(`The video could not be made: ${(error as Error).message}`);
    } finally {
      /* a cancelled film's sound runs out unheard */
      if (offline && rendering && filmCancelled) void offline.resume().catch(() => undefined);
      audio = live;
      filming = false;
      filmShot = false;
      live.hold(false);
      track('video_export', { map: map.name, height, ms: performance.now() - filmStarted, outcome: filmSaved ? 'saved' : filmCancelled ? 'cancelled' : 'failed', sound: sound !== null });
      post.settings.motionBlur = blur;
      renderer.setPixelRatio(ratio);
      renderer.setSize(window.innerWidth, window.innerHeight);
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      lastFrame = performance.now();
      redraw = true;
      if (menus.top === filmScreen) menus.close();
    }
  }

  /*
   * A film's frame: the race between black bars (2.39 to 1), a little more
   * contrast and a darker edge; the map's name at the start, the race time
   * below, the speed above, arsh.zip/tm in the corner; in from black, and the
   * last second a card: the map and the time.
   */
  function drawFilmFrame(pen: CanvasRenderingContext2D, look: { font: string; title: string; wide: number; frames: number; time: number }, index: number): void {
    const { width, height } = pen.canvas;
    const unit = height / 720;
    const top = (height - look.wide) / 2;
    const seconds = index / 60;
    const left = (look.frames - 1 - index) / 60;
    pen.save();
    pen.fillStyle = '#000';
    pen.fillRect(0, 0, width, height);
    pen.filter = 'contrast(1.06) saturate(1.08)';
    pen.drawImage(renderer.domElement, 0, top, width, look.wide);
    pen.filter = 'none';
    const edge = pen.createRadialGradient(width / 2, height / 2, look.wide * 0.45, width / 2, height / 2, width * 0.62);
    edge.addColorStop(0, 'rgba(0, 0, 0, 0)');
    edge.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
    pen.fillStyle = edge;
    pen.fillRect(0, top, width, look.wide);
    /* the bars' words */
    const middle = top + look.wide + top / 2;
    pen.textBaseline = 'middle';
    pen.fillStyle = state.finished ? '#4fd864' : '#fff';
    pen.textAlign = 'center';
    pen.font = `italic 800 ${Math.round(34 * unit)}px ${look.font}`;
    pen.fillText(formatTime(state.finished ? look.time : Math.max(0, state.raceTimeMs)), width / 2, middle);
    pen.fillStyle = 'rgba(255, 255, 255, 0.55)';
    pen.font = `italic 700 ${Math.round(18 * unit)}px ${look.font}`;
    pen.textAlign = 'right';
    pen.fillText('arsh.zip/tm', width - 36 * unit, middle);
    pen.fillText(`${Math.round(state.speed * 3.6)} km/h`, width - 36 * unit, top / 2);
    /* the title: in and out over the first three seconds */
    const titled = Math.min(1, seconds / 0.4, Math.max(0, (3 - seconds) / 0.6));
    if (titled > 0) {
      pen.globalAlpha = titled;
      pen.fillStyle = '#fff';
      pen.textAlign = 'left';
      pen.font = `italic 800 ${Math.round(30 * unit)}px ${look.font}`;
      pen.fillText(look.title, 36 * unit, middle);
      pen.globalAlpha = 1;
    }
    /* in from black */
    if (seconds < 0.4) {
      pen.fillStyle = `rgba(0, 0, 0, ${1 - seconds / 0.4})`;
      pen.fillRect(0, 0, width, height);
    }
    /* the card: the last second, the picture dimmed under the map and the time */
    if (left < 1) {
      const k = Math.min(1, (1 - left) / 0.3);
      pen.fillStyle = `rgba(0, 0, 0, ${0.78 * k})`;
      pen.fillRect(0, 0, width, height);
      pen.globalAlpha = k;
      pen.textAlign = 'center';
      pen.fillStyle = '#fff';
      pen.font = `italic 800 ${Math.round(40 * unit)}px ${look.font}`;
      pen.fillText(look.title, width / 2, height / 2 - 34 * unit);
      pen.fillStyle = '#4fd864';
      pen.font = `italic 800 ${Math.round(64 * unit)}px ${look.font}`;
      pen.fillText(formatTime(look.time), width / 2, height / 2 + 26 * unit);
      pen.fillStyle = 'rgba(255, 255, 255, 0.6)';
      pen.font = `italic 700 ${Math.round(18 * unit)}px ${look.font}`;
      pen.fillText('arsh.zip/tm', width / 2, height / 2 + 82 * unit);
      pen.globalAlpha = 1;
    }
    pen.restore();
  }


  /* the end of the race: times, medals and the run replayed from beside the track */
  function showEnd(): void {
    const map = current;
    if (!map || !lastRun) return;
    const { run, record } = lastRun;
    byId('end-new').textContent = formatRun(map.header, run.time, run.respawns);
    byId('end-new').classList.toggle('record', record);
    byId('end-best').textContent = best ? formatRun(map.header, best.time, best.respawns ?? 0) : '–';
    const won = medalOn(map.name, library);
    const rank = (m: Medal) => (m ? ['bronze', 'silver', 'gold', 'author'].indexOf(m) : -1);
    /* every medal with its target, bronze to author, lit when won */
    byId('end-coins').innerHTML = map.header
      ? medalTargets(map.header)
          .reverse()
          .map(([k, text]) => `<div class="end-coin${rank(won) >= rank(k) ? '' : ' unwon'}">${coin(k, rank(won) >= rank(k))}<span>${text}</span></div>`)
          .join('')
      : '';
    byId('end-map-name').textContent = map.header?.name || map.info.name;
    byId('end-map-author').textContent = shownAuthor(map.header);
    setPhase('podium');
    menus.reset(endScreen);
    showRun(run.inputs);
  }

  /* ---- hotseat ---- */

  const seats = new HotseatScreens({
    menus,
    library,
    lastMap,
    nextMap,
    chooseMap: (now, choose) => menus.show(picker.aim('Choose a map', now, choose)),
    begin: (next, map) => go({ id: map, as: 'hotseat', seats: next }),
    drive: () => {
      audio.menu('start');
      void behindCurtain(startRace);
    },
    end: goHome,
  });

  function endTurn(run: Run | null): void {
    if (!hotseat || !current) return;
    const { player } = hotseat;
    const result = hotseat.finish(run);
    waitForTurn();
    seats.showTurn(hotseat, current.name, { player, run, ...result });
  }

  /* behind the hotseat's card: the next player's car at the start, no clock */
  function waitForTurn(): void {
    replayInputs = null;
    setPhase('race');
    touch.show(false);
    ui.hud.hidden = true;
    restart();
    redraw = true;
  }

  /* ---- going to a map ---- */

  /* what the player wants to see: a map to race (or to hand to the hotseat),
     or one behind the menus. A wish made while a map loads is met after it. */
  type Wish = { id: string; as: 'race' | 'attract' } | { id: string; as: 'hotseat'; seats: Hotseat };
  let wish: Wish = { id: lastMap(), as: 'attract' };
  let loading = false;
  /* the loaded map's file is another now */
  let stale = false;

  function race(id: string): void {
    audio.menu('start');
    go({ id, as: 'race' });
  }

  function go(next: Wish): void {
    wish = next;
    if (next.as !== 'attract') {
      builtInFirst = false;
      try {
        localStorage.setItem(LAST_MAP_KEY, next.id);
      } catch {
        /* the first map again next time */
      }
    }
    if (loading) showLoading(next);
    else if (current?.name === next.id && !stale) void behindCurtain(() => void arrive(false));
    else void load();
  }

  function showLoading(next: Wish): void {
    if (next.as === 'attract') return;
    menus.reset();
    loadingScreen.begin(library.name(next.id));
    loadingScreen.card(library.header(next.id), library.run(next.id), null);
    loadingScreen.el.hidden = false;
    void library.card(next.id, true).then((card) => {
      if (wish.id === next.id) loadingScreen.card(card.header, library.run(next.id), card.url, card.upright);
    });
  }

  /* analytics: the map's first press is told once */
  let raceStartTracked = false;

  /** As a map is left (another loads, the page goes): how it ran, for analytics. */
  function leaveMap(): void {
    const map = current;
    /* (frameTimes is set up further down main, before the first map) */
    if (!map || frameTimes.length < 120) return;
    const sorted = [...frameTimes].sort((a, b) => a - b);
    track('performance', {
      map: map.name,
      fps: 1000 / sorted[sorted.length >> 1],
      slow: frameTimes.filter((t) => t > 33.4).length / frameTimes.length,
      quality: settings.values.quality,
      pixel_ratio: renderer.getPixelRatio(),
      designed: map.look !== null,
    });
    frameTimes.length = 0;
  }
  window.addEventListener('pagehide', () => leaveMap());

  async function load(direct = false): Promise<void> {
    if (loading) return;
    loading = true;
    const wanted = wish;
    const { id } = wanted;
    clearError();
    if (wanted.as !== 'attract') setPhase('race'); // the end screen, the intro: over
    showLoading(wanted);
    const loadStarted = performance.now();
    leaveMap();
    try {
      const map = await loader.load(id);
      current = map;
      stale = false;
      library.learn(id, map.header);
      best = map.header ? records.get(map.header.uid) : null;
      replayGhost = null;
      if (settings.values.ghost === 'replay') await loadReplayGhost(false);
      audio.setSounds(map.sounds);
      if (map.scenes !== undefined) story.openPlain(map.info.environment, map.scenes);
      else void plainStory(map);
      mapCameras.set(map.clips);
      void loader.applySkin(map, paintOf(map));
      showMapInfo(map);
      document.title = `wasmtm — ${map.header?.name || map.info.name}`;
      /* the game has its own light, brighter than white and always the same */
      post.setHdr(!!map.look);
      post.autoExposure = !map.look;
      post.sun = map.look?.sun ?? null;
      Object.assign(post.settings, { ...POST_DEFAULTS, motionBlur: post.settings.motionBlur }, map.look?.post);
      post.resetExposure();
      replayInputs = null;
      restart();
      /* an uploaded replay's map: its run, once there (below) */
      const watch = watchOnLoad && otherRun?.map === id;
      watchOnLoad = false;
      if (otherRun && otherRun.map !== id) otherRun = null;
      if (raceAgainst && raceAgainst.map !== id) raceAgainst = null;
      /* the car reflects the map around its start */
      map.eye.copy(state.pos).addScaledVector(state.up, 1.5);
      loader.reflect(map);
      map.metrics.textureBytes = loader.bytes();
      console.info(`map ${id} ready`, map.metrics);
      raceStartTracked = false;
      if (wanted.as !== 'attract') track('map_load', { map: id, series: library.seriesOf(id)?.title, designed: map.look !== null, own: isUpload(id), ms: performance.now() - loadStarted });
      document.body.classList.add('has-scene');
      /* the wish may have changed meanwhile */
      /* (a replay to watch: straight to it, no intro) */
      if (wish.id === id) await arrive(!direct && !watch);
      if (watch && wish.id === id) replayRequested = true;
    } catch (error) {
      if (!debugCar.parent) scene.add(debugCar);
      loading = false;
      if (wanted.as !== 'attract') track('map_error', { map: id, reason: (error as Error).message });
      if (wish.id !== id) console.warn(`loading ${id} failed; going on to ${wish.id}`, error);
      else if (wish.as === 'attract') console.warn(`loading ${id} behind the menus failed`, error);
      else {
        const again = wish;
        const why = isUpload(id) ? 'It may be damaged, or made for another game.' : 'Check your connection and try again.';
        showError(new Error(`${mapLabel(id)} could not be loaded. ${why}\n\n${(error as Error).message}`), () => go(again), () => {
          loadingScreen.el.hidden = true;
          menus.reset(home);
          campaigns();
          void attract();
        });
        return;
      }
    }
    loading = false;
    if (wish.id !== id) return load();
    loadingScreen.el.hidden = true;
  }

  /** On the wished-for map, loaded: what it was wished for. */
  async function arrive(fresh: boolean): Promise<void> {
    const map = current;
    if (!map) return;
    if (wish.as === 'attract') return attract();
    hotseat = null;
    menus.reset();
    if (wish.as === 'hotseat') {
      hotseat = wish.seats;
      hotseat.playMode = map.header?.playMode ?? 0;
      waitForTurn();
      seats.showTurn(hotseat, map.name);
    } else if (fresh && settings.values.intro) await intro(map);
    else startRace();
  }

  /* ---- keys and buttons ---- */

  const buttons = new PadButtons();
  const rumble = new PadRumble();
  windowManners();

  /* a click of the mouse sounds like a press of the pad */
  document.addEventListener('click', (event) => {
    if (event.isTrusted && (event.target as Element | null)?.closest?.('.screen button, #endscreen button')) audio.menu('accept');
  });
  for (const type of ['keydown', 'pointerdown'] as const) {
    window.addEventListener(type, (event) => {
      music.wake();
      showPad(false, '');
      showTouch(event instanceof PointerEvent && event.pointerType === 'touch');
    });
  }
  window.addEventListener('gamepadconnected', (event) => showPad(true, event.gamepad.id));

  /* a pad's press lets no sound start (browsers want a key or a click): say so, once */
  let soundAsked = false;
  function padWakes(): void {
    music.wake();
    void audio.wake().then((running) => {
      if (running || soundAsked || settings.values.muted) return;
      soundAsked = true;
      notice(isPhone() ? 'Tap the screen once to turn the sound on' : 'Press a key or click once to turn the sound on');
    });
  }

  function skipIntro(): void {
    void behindCurtain(() => phase === 'intro' && startRace());
  }
  ui.intro.addEventListener('click', skipIntro);

  window.addEventListener('keydown', (event) => {
    if (hasError()) {
      if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') (document.activeElement === errorRetry && !errorMaps.hidden ? errorMaps : errorRetry).focus();
      return; // Enter and Space press the focused button
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!loadingScreen.el.hidden) return;
    const action = settings.actionOf(event.code);
    if (menus.open) {
      if (menus.top === title && /^(Shift|F\d|CapsLock|ContextMenu)/.test(event.code)) return;
      if (menus.top === endScreen && action === 'restart' && event.code !== 'Enter' && event.code !== 'NumpadEnter') return improve();
      const press = menus.top === title ? 'accept' : keyPress(event);
      if (!press) return;
      event.preventDefault();
      if (!event.repeat || ['up', 'down', 'left', 'right'].includes(press)) menus.press(press);
      return;
    }
    if (event.code === 'Tab' || action || ['Space', 'Enter', 'Backspace', 'F1', 'ArrowUp', 'ArrowDown'].includes(event.code)) event.preventDefault();
    if (phase === 'intro') {
      if (!event.repeat && !/^(Shift|F\d|CapsLock)/.test(event.code)) skipIntro();
      return;
    }
    driver.press(event.code);
    if (event.repeat) return;
    if (event.code === 'Escape') return pause();
    if (event.code === 'Tab') return campaigns();
    if (event.code === 'F1') return menus.show(controls);
    if (action === 'restart') resetQueued = true;
    if (action === 'respawn') respawnQueued = true;
    if (action === 'collision') showCollision = !showCollision;
    if (action === 'mouse') driver.mouseSteering = !driver.mouseSteering;
    if (action === 'replay') replayRequested = true;
    if (action === 'ghost') nextGhost();
    if (action === 'mute') settings.set({ muted: !settings.values.muted });
    if (action === 'horn') audio.horn();
    if (action === 'engine') console.info(`engine sound: ${audio.toggleEngine()}`);
    if (action === 'fps') showFps = !showFps;
  });

  /* the pad's presses this frame: the menus, then the race's actions */
  function padActions(pressed: Set<number>): void {
    if (pressed.size === 0) return;
    showPad(true, buttons.current?.id ?? '');
    padWakes();
    if (hasError()) {
      if (pressed.has(PAD.A)) leaveError('retry');
      else if (pressed.has(PAD.B)) leaveError('maps');
      return;
    }
    if (!loadingScreen.el.hidden || panel.chooseButton(pressed)) return;
    if (menus.open) {
      for (const press of menuPresses(pressed)) menus.press(press);
      return;
    }
    if (phase === 'intro') {
      if ([...pressed].some((b) => b < PAD.UP)) skipIntro();
      return;
    }
    if (!current || loading) return;
    if (pressed.has(PAD.START)) return pause();
    if (pressed.has(PAD.VIEW)) return campaigns();
    const did = (action: 'restart' | 'respawn' | 'ghost' | 'horn') => settings.values.padButtons[action].some((b) => pressed.has(b));
    if (did('restart')) resetQueued = true;
    if (did('respawn')) respawnQueued = true;
    if (did('ghost')) nextGhost();
    if (did('horn')) audio.horn();
  }

  let ghostShown = settings.values.ghost;
  settings.watch((v) => {
    if (v.ghost === ghostShown) return;
    ghostShown = v.ghost;
    /* another ghost chosen: no longer the run raced against */
    raceAgainst = null;
    const name = GHOSTS.find(([mode]) => mode === v.ghost)![1].toLowerCase();
    /* a ghost starts with the race: now if it has not begun */
    const other = v.ghost !== 'off' && v.ghost !== ghostKind && phase === 'race' && !hotseat;
    if (current && !ui.hud.hidden) notice(`${v.ghost === 'replay' ? 'Author ghost' : `Ghost: ${name}`}${other && state.worldTimeMs >= RACE_START_MS ? ', from the next start' : ''}`);
    const begin = () => {
      if (v.ghost !== 'off' && v.ghost !== ghostKind && phase === 'race' && state.worldTimeMs < RACE_START_MS && !replayInputs) resetQueued = true;
    };
    if (v.ghost === 'replay') void loadReplayGhost(true).then(begin);
    else begin();
  });

  /* ---- fixed-step loop ---- */

  let lastFrame = performance.now();
  let filming = false;
  let fps = 60;
  const frameTimes: number[] = [];

  function setInput(world: number, input: TickInput): void {
    module._tmuf_web_set_input_event(world, input[0], input[1], input[2], input[3], input[4]);
  }

  function tick(map: LoadedMap): void {
    const drive = showing() || menus.open ? NO_INPUT : driver.read();
    if (replayInputs && !showing() && (drive.accelerate || drive.brake || drive.steer !== 0)) replayInputs = null;
    let input: TickInput;
    if (replayInputs) {
      runTainted = true;
      const i = replayTick++;
      const r = replayInputs;
      input = i * 5 < r.length ? [r[i * 5], r[i * 5 + 1], r[i * 5 + 2], r[i * 5 + 3], r[i * 5 + 4]] : [0, 0, 0, 0, 0];
    } else {
      inputSource = drive.source;
      /* the map's first press (analytics) */
      if (!raceStartTracked && phase === 'race' && (drive.accelerate || drive.brake || drive.steer !== 0)) {
        raceStartTracked = true;
        track('race_start', { map: map.name, input: drive.source });
      }
      const respawn = respawnQueued;
      respawnQueued = false;
      /* a respawn once the race runs (before the start it is a restart) */
      if (respawn && state.worldTimeMs >= RACE_START_MS && !state.finished) {
        respawnHoldUntil = performance.now() + RESPAWN_HOLD_MS;
        respawnBeep = true;
        accumulator = 0;
      }
      /* respawn 2: the car as it took the last checkpoint (the shim) */
      input = [drive.accelerate ? 1 : 0, drive.brake ? 1 : 0, Math.max(-65536, Math.min(65536, drive.steer)), respawn ? 2 : 0, 0];
    }
    setInput(map.world, input);
    if (!state.finished) recorder.push(input);
    module._tmuf_web_tick(map.world);
    readState(map.world, input[3] !== 0);
    if (phase === 'race' && settings.values.stories) {
      if (input[3] !== 0) story.respawn();
      /* from the start on: the scenes keep to the race's time */
      if (state.worldTimeMs >= RACE_START_MS) story.step(STEP_MS / 1000, state.pos, state.raceTimeMs, state.speed);
    }
    if ((phase === 'race' || filmShot) && settings.values.stories) {
      if (input[3] !== 0) mapCameras.respawn();
      if (state.worldTimeMs >= RACE_START_MS) mapCameras.step(STEP_MS / 1000, state.pos, state.raceTimeMs, state.speed);
    }

    if (ghostPlayer) {
      const g = ghostPlayer.next();
      setInput(map.ghost.world, g ?? [0, 0, 0, 0, 0]);
      module._tmuf_web_tick(map.ghost.world);
      follow(ghost, map.ghost.world, !!g && g[3] !== 0);
      if (!g) ghostPlayer = null;
    }
  }

  function readAudio(world: number): { car: CarAudioState; triggerCorpus: number } {
    module._tmuf_web_get_audio(world, audioPtr);
    const a = module.HEAPF32.subarray(audioPtr >> 2, (audioPtr >> 2) + AUDIO_FLOATS);
    const wheels = [0, 1, 2, 3].map((i) => ({ contact: a[6 + i * 4] !== 0, material: a[7 + i * 4], slipping: a[8 + i * 4] !== 0 }));
    return {
      car: {
        rpm: a[0],
        gear: a[1],
        accelerate: a[2] !== 0,
        brake: a[3] !== 0,
        forwardSpeed: a[4],
        speed: state.speed,
        wheels,
        frontImpact: a[22],
        rearImpact: a[23],
        bodyImpact: a[24],
        impactMaterial: a[25],
        gearChanges: a[27],
        turboStarts: a[28],
      },
      triggerCorpus: a[26],
    };
  }

  function updateGhost(map: LoadedMap): void {
    const visible = ghostPlayer !== null && (ghostKind === settings.values.ghost || ghostKind === 'file') && !showCollision && phase === 'race';
    map.ghost.car.visible = visible;
    if (!visible) return;
    map.ghost.car.position.copy(ghost.pos);
    map.ghost.car.quaternion.copy(ghost.rotation);
    poseWheels(map.ghost.wheels, ghost.wheels, ghost.wheels[0] ?? 0, WHEEL_STEER_SIGN);
    /* gone when the camera is inside it */
    map.ghost.car.visible = camera.position.distanceTo(ghost.pos) >= 4;
  }

  /* the sun's shadow map covers only the car (its own shading: wheels and
     body over the underside), so it follows the car */
  const sunDirection = new THREE.Vector3();
  function updateSunShadow(map: LoadedMap): void {
    const sun = map.scene.sun;
    sunDirection.copy(sun.target.position).sub(sun.position).normalize();
    sun.target.position.copy(car.pos);
    sun.position.copy(car.pos).addScaledVector(sunDirection, -40);
    sun.target.updateMatrixWorld();
  }

  function updateShadow(map: LoadedMap): void {
    updateSunShadow(map);
    if (!map.shadow) return;
    const down = probe.copy(car.up).multiplyScalar(-6);
    const hit = segmentCast(module, map.track, car.pos, down);
    map.shadow.update(car.pos, map.scene.car.quaternion, car.up, hit < 1 ? hit * 6 : null);
    map.shadow.mesh.visible = map.shadow.mesh.visible && !showCollision;
  }

  /* a frame to draw although the race holds still (a resize, a setting) */
  let redraw = false;
  let contextLost = false;

  /* where a frame's time goes (ms, summed; frameStats reports the means) */
  const sections = { sim: 0, update: 0, sound: 0, render: 0, frames: 0, steps: 0 };

  /* what goes with the camera and the car: the sky, the shadow, the grass, the water */
  function followCamera(map: LoadedMap, now: number): void {
    updateShadow(map);
    map.scene.sky.position.copy(camera.position);
    if (map.scene.sunGlow) placeSunGlow(map.scene.sunGlow, camera);
    updateGrass(map);
    map.look?.update((now - map.loadedAt) / 1000, map.scene.car);
    for (const t of map.scene.waterTextures) {
      t.offset.set(((now - map.loadedAt) / 1000) * 0.02, ((now - map.loadedAt) / 1000) * 0.013);
    }
  }

  function draw(map: LoadedMap): void {
    if (map.look && map.scene.track.visible) {
      camera.updateMatrixWorld();
      map.look.reflect(scene, camera, [map.scene.car, map.ghost.car, map.effects.group, ...(map.shadow ? [map.shadow.mesh] : [])]);
    }
    /* what the paint shows: the world where the car is, a side of it a frame */
    if (map.scene.car.visible && map.scene.track.visible) map.around?.update(scene, car.pos, car.up, [map.scene.car, map.ghost.car, map.effects.group, ...(map.shadow ? [map.shadow.mesh] : [])]);
    post.render(scene, camera);
  }

  function frame(now: number): void {
    requestAnimationFrame(frame);
    /* a run being filmed steps the race itself, on the film's clock */
    if (filming) return;
    step(now);
  }

  function step(now: number): void {
    const delta = Math.min(now - lastFrame, 250);
    lastFrame = now;
    fps = fps * 0.9 + (1000 / Math.max(delta, 1)) * 0.1;
    frameTimes.push(delta);
    if (frameTimes.length > 600) frameTimes.shift();
    padActions(buttons.poll(now));
    const map = current;
    if (contextLost) return;
    if (!map || loading || menus.holds || hasError()) {
      /* the race holds still behind the menus, and is not drawn under them
         (the canvas keeps its last frame): a map loading behind them gets
         the time */
      audio.quietCar();
      story.silence();
      renderer.info.reset();
      if (redraw && map && !loading) {
        redraw = false;
        followCamera(map, now);
        draw(map);
      }
      return;
    }

    /* (after the intro, if there is one) */
    if (replayRequested && phase !== 'intro') {
      replayRequested = false;
      if (phase === 'race') void startReplay();
    }
    if (resetQueued) {
      resetQueued = false;
      if (phase === 'race' || phase === 'finished') {
        replayInputs = null;
        wantRestart();
        if (menus.holds) return; // the hotseat's next player
      }
    }

    const t0 = performance.now();
    updatePhases(now);
    if (menus.holds) return;
    if (viewer.seekTo >= 0) {
      if (viewing()) seekRun(viewer.seekTo);
      viewer.seekTo = -1;
    }
    const still = phase === 'intro' || phase === 'showroom' || (showing() && (review.paused || !replayInputs)) || (viewing() && viewer.paused);
    accumulator += still || now < respawnHoldUntil ? 0 : delta * (viewing() ? viewer.speed : 1);
    let steps = 0;
    while (accumulator >= STEP_MS && steps < MAX_STEPS && now >= respawnHoldUntil) {
      tick(map);
      accumulator -= STEP_MS;
      steps++;
    }
    if (accumulator > STEP_MS * MAX_STEPS) accumulator = STEP_MS * MAX_STEPS;

    const t1 = performance.now();
    /* how far the clock is into the next tick: that far past the one before
       the last is what is drawn (motion.ts) */
    const into = accumulator / STEP_MS;
    car.show(still ? 1 : into);
    ghost.show(into);
    updateCar(map);
    updateCamera(map, false, delta, now);
    updateSpeedFeel(delta);
    updateGhost(map);
    followCamera(map, now);

    const t2 = performance.now();
    const sound = readAudio(map.world);
    updateEffects(map, sound.car, delta, still);
    lightCar(map.scene, sound.car.brake, delta);
    if (still || phase === 'attract') audio.quietCar();
    else audio.updateCar(sound.car, delta);
    touch.show(document.body.classList.contains('touch') && phase === 'race' && !ui.hud.hidden && !menus.open && !showing() && !viewing());
    const padDrives = inputSource.startsWith('gamepad') && !replayInputs && phase === 'race';
    if (padDrives && steps > 0) showPad(true, buttons.current?.id ?? '');
    /* the pad rumbles with the crashes it drives into (not in replays) */
    if (padDrives && settings.values.rumble) rumble.impacts(buttons.current, sound.car.bodyImpact, sound.car.frontImpact, sound.car.rearImpact);
    audio.setListener(camera);
    if (!still) raceEvents(map, now, sound.triggerCorpus);

    map.scene.track.visible = !showCollision;
    map.scene.car.visible = !showCollision && ((phase !== 'race' && !filmShot) || (sceneCamera?.showCar ?? true));
    story.show();
    map.collision.visible = showCollision;
    debugCar.visible = showCollision;

    updateHud(fps);
    const t3 = performance.now();
    renderer.info.reset();
    draw(map);
    const t4 = performance.now();
    sections.sim += t1 - t0;
    sections.update += t2 - t1;
    sections.sound += t3 - t2;
    sections.render += t4 - t3;
    sections.steps += steps;
    sections.frames++;
    if (!filming) adaptResolution(delta);
  }

  /* skid marks and smoke: each wheel's ground point under its hub (the
     physics' ground probe), its contact, surface and slip */
  const contacts: WheelContact[] = [0, 1, 2, 3].map(() => ({
    ground: new THREE.Vector3(), normal: new THREE.Vector3(), across: new THREE.Vector3(), touching: false, slipping: false, material: 0,
  }));
  const hub = new THREE.Vector3();
  const down = new THREE.Vector3();
  function updateEffects(map: LoadedMap, sound: CarAudioState, dtMs: number, still: boolean): void {
    map.effects.group.visible = !showCollision;
    if (still) {
      map.effects.settle(dtMs / 1000);
      return;
    }
    const carObject = map.scene.car;
    carObject.updateMatrixWorld();
    down.copy(car.up).multiplyScalar(-1.6);
    for (let i = 0; i < contacts.length; i++) {
      const c = contacts[i];
      const rig = map.scene.wheels.find((w) => w.simWheel === i);
      const w = sound.wheels[i];
      c.touching = false;
      if (!rig || !w || !w.contact) continue;
      hub.copy(rig.rollingPivot).applyMatrix4(carObject.matrixWorld).addScaledVector(car.up, 0.3);
      const t = segmentCast(module, map.track, hub, down);
      if (t >= 1) continue;
      c.ground.copy(hub).addScaledVector(down, t);
      c.normal.copy(car.up);
      c.across.copy(car.right);
      c.touching = true;
      c.slipping = w.slipping;
      c.material = w.material;
    }
    map.effects.update(contacts, car.velocity, Math.min(dtMs, 100) / 1000);
  }

  /* the sense of speed: the camera's field of view and the speed blur,
     racing only (not in the end screen's trackside cameras or the tests') */
  const blurPoint = new THREE.Vector3();
  const blurGoal = new THREE.Vector2();
  let wasInScene = false;
  function updateSpeedFeel(dtMs: number): void {
    const kmh = state.speed * 3.6;
    const racing = ((phase === 'race' && !cameraOverride) || (filmShot && state.worldTimeMs >= RACE_START_MS && !state.finished)) && !showCollision;
    const fov = settings.values.fov + (racing ? SPEED_FOV.degrees * smoothstep(80, 650, kmh) : 0);
    const k = 1 - Math.exp(-dtMs / SPEED_FOV.lagMs);
    const inScene = racing && sceneCamera !== null;
    const next = inScene ? sceneCamera!.fov : wasInScene ? fov : camera.fov + (fov - camera.fov) * k;
    wasInScene = inScene;
    if (Math.abs(next - camera.fov) > 0.001) {
      camera.fov = next;
      camera.updateProjectionMatrix();
    }
    post.carPosition.copy(car.pos);
    const blur = racing && !inScene ? settings.values.motionBlur * SPEED_BLUR.max * smoothstep(SPEED_BLUR.from, SPEED_BLUR.to, kmh) : 0;
    post.speedBlur += (blur - post.speedBlur) * (1 - Math.exp(-dtMs / SPEED_BLUR.lagMs));
    if (post.speedBlur < 0.002) post.speedBlur = 0;
    if (post.speedBlur > 0 && state.speed > 1) {
      /* streaks away from where the car is heading, on screen */
      blurPoint.copy(car.velocity).normalize().multiplyScalar(60).add(car.pos).project(camera);
      const x = blurPoint.z < 1 ? THREE.MathUtils.clamp(blurPoint.x * 0.5 + 0.5, 0.25, 0.75) : 0.5;
      const y = blurPoint.z < 1 ? THREE.MathUtils.clamp(blurPoint.y * 0.5 + 0.5, 0.3, 0.75) : 0.55;
      post.blurCenter.lerp(blurGoal.set(x, y), k);
    }
  }

  const grassCentre = new THREE.Vector3();
  function updateGrass(map: LoadedMap): void {
    for (const mesh of map.scene.grass) {
      const sphere = mesh.geometry.boundingSphere;
      if (!sphere) continue;
      grassCentre.copy(sphere.center);
      mesh.visible = grassCentre.distanceTo(camera.position) < GRASS_DISTANCE * QUALITY[settings.values.quality].grass + sphere.radius;
    }
  }

  let slowWindow = 0;
  let windowFrames = 0;
  let quietUntil = 0;
  function adaptResolution(delta: number): void {
    const { ratio: wanted, minRatio } = QUALITY[settings.values.quality];
    if (minRatio === undefined || performance.now() < quietUntil) return;
    slowWindow += delta;
    if (++windowFrames < 90) return;
    const mean = slowWindow / windowFrames;
    slowWindow = 0;
    windowFrames = 0;
    const most = Math.min(window.devicePixelRatio, wanted);
    const least = Math.min(most, minRatio);
    const ratio = renderer.getPixelRatio();
    let next = ratio;
    if (mean > 22 && ratio > least) next = Math.max(least, ratio - 0.25);
    else if (mean < 17.5 && ratio < most) next = Math.min(most, ratio + 0.25);
    if (next !== ratio) {
      setResolution(next);
      quietUntil = performance.now() + 1500;
    }
  }

  function setResolution(ratio: number): void {
    renderer.setPixelRatio(ratio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    redraw = true;
  }

  /* the picture's settings; changed from the menu, where the race holds
     still: one frame shows them */
  let quality: Settings['quality'] | null = null;
  settings.watch((v) => {
    post.settings.motionBlur = POST_DEFAULTS.motionBlur * v.motionBlur;
    if (camera.fov !== v.fov && menus.holds) {
      camera.fov = v.fov;
      camera.updateProjectionMatrix();
      redraw = true;
    }
    if (v.quality === quality) return;
    quality = v.quality;
    const q = QUALITY[v.quality];
    post.setSamples(q.samples);
    post.occlusion = v.quality !== 'low';
    setResolution(Math.min(window.devicePixelRatio, q.ratio));
  });

  window.addEventListener('resize', () => {
    if (filming) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    redraw = true;
  });

  /* The browser can take the graphics away (a driver reset, a sleeping
     laptop) and usually gives them back: three.js uploads everything again,
     and the reflections, which were drawn here, are drawn again. */
  let contextTimer = 0;
  const canvas = renderer.domElement;
  canvas.addEventListener('webglcontextlost', () => {
    contextLost = true;
    audio.quietCar();
    pause();
    notice('The graphics stopped: waiting for the browser to bring them back', true);
    contextTimer = window.setTimeout(() => {
      track('graphics_lost');
      showError(new Error('The browser stopped the graphics and did not bring them back.'));
    }, 8000);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    clearTimeout(contextTimer);
    contextLost = false;
    clearNotice();
    if (hasError()) {
      clearError();
      loadingScreen.el.hidden = true;
    }
    post.contextRestored();
    loader.contextRestored();
    redraw = true;
  });

  /* Hooks for the browser tests (tests/browser.mjs, tests/page.mjs). */
  (window as unknown as { __wasmtm: unknown }).__wasmtm = {
    state,
    scene,
    camera,
    textures: loader.textures,
    setCamera(position: number[] | null, target?: number[]) {
      cameraOverride = position && target
        ? { position: new THREE.Vector3(...position), target: new THREE.Vector3(...target) }
        : null;
    },
    get map() {
      return current ? { name: current.name, info: current.info, metrics: current.metrics, designed: current.look !== null } : null;
    },
    get loading() {
      return loading;
    },
    get replaying() {
      return replayInputs !== null;
    },
    /** the game's own sounds on the map raced now (the stand-in game has none) */
    ownSounds: async () => audio.setSounds((await import('./look')).OWN_SOUNDS),
    /** the last video's sound, its RMS (0: silent or none) */
    get filmLoudness() {
      return filmLoudness;
    },
    /** what the player's input says now (keys, pad, fingers) */
    get drive() {
      return driver.read();
    },
    get hotseat() {
      return hotseat;
    },
    bootMs: 0,
    /* loads a map and races on it at once (no intro) */
    loadMap: async (id: string) => {
      while (loading) await new Promise((resolve) => setTimeout(resolve, 50));
      wish = { id, as: 'race' };
      menus.reset();
      if (current?.name === id) startRace();
      else await load(true);
    },
    playReplay: () => {
      replayRequested = true;
    },
    /* watches a replay file of the current map (bytes of a .Replay.Gbx); null goes back to the author's run */
    playReplayFile: (bytes: Uint8Array | null) => {
      otherRun = bytes && current ? { map: current.name, ...runOfReplay(bytes) } : null;
      if (otherRun) replayRequested = true;
      return otherRun ? otherRun.time : 0;
    },
    frameStats() {
      const sorted = [...frameTimes].sort((a, b) => a - b);
      const mean = sorted.reduce((s, v) => s + v, 0) / Math.max(1, sorted.length);
      const n = Math.max(1, sections.frames);
      const per = (v: number) => Math.round((v / n) * 100) / 100;
      const result = {
        frames: sorted.length,
        meanMs: mean,
        p95Ms: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
        cpuMs: { sim: per(sections.sim), update: per(sections.update), sound: per(sections.sound), render: per(sections.render), stepsPerFrame: per(sections.steps) },
        draws: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        programs: renderer.info.programs?.length ?? 0,
        pixelRatio: renderer.getPixelRatio(),
      };
      sections.sim = sections.update = sections.sound = sections.render = sections.frames = sections.steps = 0;
      frameTimes.length = 0;
      return result;
    },
    ghostFromReplay: async () => {
      await loadReplayGhost(false);
      settings.set({ ghost: 'replay' });
      resetQueued = true;
    },
    settings,
    records,
    library,
    menus,
    music,
    /* what is drawn of the car, between the ticks */
    drawn: car,
    textureStats: () => loader.textures.stats(),
    audio,
    ghost: () => {
      if (!current) return null;
      module._tmuf_web_get_state(current.ghost.world, statePtr);
      const g = Array.from(module.HEAPF32.subarray(statePtr >> 2, (statePtr >> 2) + STATE_FLOATS));
      return { pos: g.slice(0, 3), visible: current.ghost.car.visible, active: ghostPlayer !== null };
    },
    phase: () => phase,
    /* drives a run on a world of its own, without drawing: how it ends, and a
       sum over every number of every tick (two runs the same: the same sum).
       The map's replay, or made-up inputs from a seed. `path`: each tick's
       race time, place, forward, up and speed (tools/maps) */
    trace: async (seed?: number, path?: number[][]) => {
      const map = current;
      if (!map) return null;
      let inputs: Int32Array;
      if (seed === undefined) inputs = (await authorRun(map.name)).inputs;
      else {
        inputs = new Int32Array(4000 * 5);
        let r = seed;
        let held = [1, 0, 0];
        for (let i = 0; i < 4000; i++) {
          if (i % 37 === 0) {
            r = (Math.imul(r, 1103515245) + 12345) >>> 0;
            held = [(r >> 8) % 5 ? 1 : 0, (r >> 12) % 7 ? 0 : 1, ((r >> 4) % 131073) - 65536];
          }
          inputs.set(held, i * 5);
        }
      }
      const world = module.ccall('tmuf_web_new_world', 'number', ['number'], [map.track]);
      const at = module._malloc(STATE_FLOATS * 4);
      let sum = 0x811c9dc5;
      const ticks = inputs.length / 5;
      if (!path) {
        /* the whole run in one call (tmuf_web_run_inputs), the same sum */
        const buffer = module._malloc(Math.max(1, inputs.length) * 4);
        module.HEAP32.set(inputs, buffer >> 2);
        const sumAt = module._malloc(4);
        module.HEAP32[sumAt >> 2] = sum | 0;
        module._tmuf_web_run_inputs(world, buffer, ticks, sumAt);
        sum = module.HEAP32[sumAt >> 2] >>> 0;
        module._free(sumAt);
        module._free(buffer);
        module._tmuf_web_get_state(world, at);
      }
      for (let i = 0; path && i < ticks; i++) {
        setInput(world, [inputs[i * 5], inputs[i * 5 + 1], inputs[i * 5 + 2], inputs[i * 5 + 3], inputs[i * 5 + 4]]);
        module._tmuf_web_tick(world);
        module._tmuf_web_get_state(world, at);
        for (const bits of module.HEAP32.subarray(at >> 2, (at >> 2) + STATE_FLOATS)) sum = Math.imul(sum ^ bits, 0x01000193);
        const s = module.HEAPF32.subarray(at >> 2, (at >> 2) + STATE_FLOATS);
        path.push([s[14], ...s.subarray(0, 9), s[12]]);
      }
      const last = Array.from(module.HEAPF32.subarray(at >> 2, (at >> 2) + STATE_FLOATS));
      module._free(at);
      module.ccall('tmuf_web_free_world', null, ['number'], [world]);
      return { ticks, sum: (sum >>> 0).toString(16), last };
    },
    /* the loaded track's physics as a kit holds it (tmuf_web_kit.c), hashed:
       the original's and its own must be the same (tools/maps) */
    physicsSum: async () => {
      if (!current) return null;
      const size = module.ccall('tmuf_web_kit_write', 'number', ['number', 'number'], [current.track, 0]);
      const at = module._malloc(size);
      module.ccall('tmuf_web_kit_write', 'number', ['number', 'number'], [current.track, at]);
      const bytes = module.HEAPU8.slice(at, at + size);
      module._free(at);
      const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      return { size, sum: Array.from(sum, (b) => b.toString(16).padStart(2, '0')).join('') };
    },
    /* the map's kit (slop-docs/MAPS.md), from the game's files: opened without ?look */
    bake: async () => {
      if (!current?.header) throw new Error('no map with a header');
      const { bakeKit } = await import('./look/bake');
      return bakeKit(module, engine, current.track, current.name, current.header, await authorRun(current.name));
    },
    story,
    post,
    ...sceneHooks(() => current, state, camera),
    carLights: () => current?.scene.carLights ?? null,
    audioState: () => (current ? readAudio(current.world) : null),
    wheels: () => {
      if (!current) return [];
      module._tmuf_web_get_wheels(current.world, wheelsPtr);
      return Array.from(module.HEAPF32.subarray(wheelsPtr >> 2, (wheelsPtr >> 2) + WHEEL_FLOATS));
    },
  };

  requestAnimationFrame(frame);
  /* a map named in the address is raced at once; otherwise the title comes
     first, with the last map raced (or A01) loading behind it */
  const initial = new URLSearchParams(location.search).get('map');
  if (initial && library.has(initial)) {
    wish = { id: initial, as: 'race' };
    await load(true);
  } else {
    loadingScreen.el.hidden = true;
    menus.reset(title);
    await load();
  }
  (window as unknown as { __wasmtm: { bootMs: number } }).__wasmtm.bootMs = performance.now() - bootStart;
}

/* After a deploy, a page opened before it asks for code files the new one has
   replaced (each named by its hash): load the page again, which names the new
   ones, rather than showing the failure. Once a minute at most, so a file that
   is truly missing still shows its error. */
window.addEventListener('vite:preloadError', (event) => {
  const KEY = 'wasmtm-reloaded-for-code';
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return;
  }
  event.preventDefault();
  location.reload();
});

main().catch(showError);
