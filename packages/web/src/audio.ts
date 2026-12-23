/*
 * The game's sounds, driven the way the library describes them
 * (tmuf_web_sounds): the engine's components mixed by rpm, the wheels'
 * rolling and skid sounds per ground material, impacts, gear changes, the
 * turbo, the race's interface sounds and the map's own looping sounds
 * (Stadium's turbines) placed in 3D.
 *
 * Samples are the install's .wav/.ogg files, fetched once and kept for the
 * session. The AudioContext starts on the first key press or click (the
 * browsers' autoplay rule).
 */
import * as THREE from 'three';

import { EngineSamples } from './engine-samples';
import { EngineSynth } from './engine-synth';

/* ---- the descriptions (tmuf_web_sounds) ---- */

export interface SoundCurve {
  step: boolean;
  keys: [number, number][];
}

export interface SoundComponent {
  file: string | null;
  volume: [number, number];
  fade: [number, number, number, number];
  pitch: [number, number, number, number];
  /* seconds it takes to come and go (30 ms) */
  ease?: number;
}

export interface SoundDesc {
  kind: number;
  file: string | null;
  mode: number;
  volume: number;
  looping: boolean;
  refDistance: number;
  maxDistance: number;
  maxRpm?: number;
  components?: SoundComponent[];
  volumeSpeed?: SoundCurve | null;
  volumeDistance?: SoundCurve | null;
  volumeRpm?: SoundCurve | null;
  volumeAccel?: SoundCurve | null;
  materials?: Record<string, { small: string | null; big: string | null; rolling: SoundComponent | null; skid: SoundComponent | null }>;
  variants?: (string | null)[];
  /* past the car's tone and compressor, as the menus' sounds are */
  plain?: boolean;
}

export interface SceneSoundDesc {
  sound: SoundDesc | null;
  position: [number, number, number];
  size: [number, number, number];
  volume: number;
  pitch: number;
  on: boolean;
  blockFirst: boolean;
  block: number;
}

export interface SoundSet {
  car: ({ slot: number; position: [number, number, number]; sound: SoundDesc } | null)[];
  interface: Record<string, SoundDesc | null>;
  scene: SceneSoundDesc[];
}

export const SOUND_ENGINE = 1;
const CAR_HORN = 0;
const CAR_WHEELS_REAR = 1;
const CAR_ENGINE = 2;
const CAR_TURBO = 3;
const CAR_WHEELS_FRONT = 4;
const CAR_BRAKES = 5;
const CAR_BODY = 6;
const CAR_GEAR = 7;
/* the engine's samples slowed down far (the idle's 0.5 at rest) growl:
   their pitch stays above this (by ear, not the game's) */
const MIN_ENGINE_PITCH = 0.7;

/** What the car does this frame (tmuf_web_get_audio). */
export interface CarAudioState {
  rpm: number;
  gear: number;
  accelerate: boolean;
  brake: boolean;
  forwardSpeed: number; // m/s, signed
  speed: number; // m/s
  wheels: { contact: boolean; material: number; slipping: boolean }[];
  frontImpact: number;
  rearImpact: number;
  bodyImpact: number;
  impactMaterial: number;
  gearChanges: number;
  turboStarts: number;
}

/* ---- helpers ---- */

/* An interface sound's sample: its descriptor's, or the file of its name
   (a few have no descriptor in the packs). */
function interfaceFile(sounds: SoundSet, name: string): string {
  return sounds.interface[name]?.file ?? `GameData/Interface/Media/Audio/Sound/Wav/${name}.wav`;
}

function ramp(x: number, a: number, b: number): number {
  if (a === b) return x >= a ? 1 : 0;
  return Math.min(1, Math.max(0, (x - a) / (b - a)));
}

/* CPlugSoundEngineComponent::ComputeValues: volume from MinVolume up to
   MaxVolume over FadeIn, back down over FadeOut; pitch from MinPitch to
   MaxPitch over PitchShift. Reverse components have negative thresholds. */
function componentValues(c: SoundComponent, x: number): { volume: number; pitch: number } {
  /* equal-power fades (sine), not linear: two layers crossing over keep
     their summed power, with no dip between rpm bands (web.dev's "Sounds
     of Racer" case study) */
  const fadeIn = Math.sin((ramp(x, c.fade[0], c.fade[1]) * Math.PI) / 2);
  const fadeOut = Math.cos((ramp(x, c.fade[2], c.fade[3]) * Math.PI) / 2);
  const level = fadeIn * fadeOut;
  return {
    volume: c.volume[0] + (c.volume[1] - c.volume[0]) * level,
    pitch: c.pitch[0] + (c.pitch[1] - c.pitch[0]) * ramp(x, c.pitch[2], c.pitch[3]),
  };
}

function curveAt(curve: SoundCurve | null | undefined, x: number): number {
  if (!curve || curve.keys.length === 0) return 1;
  const k = curve.keys;
  if (x <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (x <= k[i][0]) {
      if (curve.step) return k[i - 1][1];
      const t = (x - k[i - 1][0]) / Math.max(1e-6, k[i][0] - k[i - 1][0]);
      return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * t;
    }
  }
  return k[k.length - 1][1];
}

/*
 * A sample made to loop without a click: the engine and surface recordings
 * end far from where they start (SportCarEngineMid jumps 20780 of 32767 at
 * the wrap, a click on every turn, several a second at racing pitch). The
 * last CROSSFADE_S of the sample is faded into its start (equal power) and
 * the buffer shortened by as much, so its end runs on into its beginning.
 */
/* the menus' sounds: dull thuds made from Kenney's (public/vendor/kenney-interface-sounds).
   The game's own are clicks at full scale. */
const MENU_SOUNDS = ['move', 'accept', 'back', 'start'] as const;
type MenuSoundName = (typeof MENU_SOUNDS)[number];

const ENGINE_MODE_KEY = 'wasmtm-engine-sound';
const ENGINE_MODES = ['mono', 'synth', 'samples'] as const;
type EngineMode = (typeof ENGINE_MODES)[number];
/* the shortest time between two impact sounds of a slot (s); a big hit may follow a small one sooner */
const IMPACT_GAP_S = 0.18;
const IMPACT_BIG_GAP_S = 0.06;

const CROSSFADE_S = 0.06;

/*
 * The loops play up to about 1.8 times faster (the engine at racing rpm),
 * and the browser resamples with linear interpolation: whatever the sample
 * holds above output rate / (2 x pitch) folds back down as a gritty
 * aliasing ("bitcrushed"). The loops are low-passed once, at 10 kHz (two
 * Butterworth sections, 24 dB/octave), before they are ever pitched.
 */
const ANTI_ALIAS_HZ = 10000;
function lowpass(data: Float32Array, sampleRate: number, hz: number): void {
  const w = (2 * Math.PI * hz) / sampleRate;
  for (const q of [0.5412, 1.3066]) {
    const alpha = Math.sin(w) / (2 * q);
    const cos = Math.cos(w);
    const a0 = 1 + alpha;
    const b0 = (1 - cos) / 2 / a0;
    const b1 = (1 - cos) / a0;
    const b2 = b0;
    const a1 = (-2 * cos) / a0;
    const a2 = (1 - alpha) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < data.length; i++) {
      const x = data[i];
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      data[i] = y;
    }
  }
}
const loopables = new WeakMap<AudioBuffer, AudioBuffer>();
function loopable(ctx: AudioContext, buffer: AudioBuffer): AudioBuffer {
  const cached = loopables.get(buffer);
  if (cached) return cached;
  const fade = Math.min(Math.floor(CROSSFADE_S * buffer.sampleRate), Math.floor(buffer.length / 4));
  if (fade < 16) return buffer;
  const length = buffer.length - fade;
  const out = ctx.createBuffer(buffer.numberOfChannels, length, buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const src = buffer.getChannelData(c).slice();
    if (buffer.sampleRate > 2.2 * ANTI_ALIAS_HZ) lowpass(src, buffer.sampleRate, ANTI_ALIAS_HZ);
    const dst = out.getChannelData(c);
    dst.set(src.subarray(0, length));
    for (let i = 0; i < fade; i++) {
      const t = (i + 0.5) / fade;
      /* the start fades in while the tail (which would follow the end) fades out */
      dst[i] = src[i] * Math.sin((t * Math.PI) / 2) + src[length + i] * Math.cos((t * Math.PI) / 2);
    }
  }
  loopables.set(buffer, out);
  return out;
}

/* A looping sample whose volume and pitch change every frame. */
class Loop {
  readonly gain: GainNode;
  private source: AudioBufferSourceNode | null = null;
  private readonly ctx: AudioContext;

  constructor(ctx: AudioContext, destination: AudioNode, buffer: AudioBuffer | null) {
    this.ctx = ctx;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(destination);
    if (buffer) {
      this.source = ctx.createBufferSource();
      this.source.buffer = loopable(ctx, buffer);
      this.source.loop = true;
      this.source.connect(this.gain);
      /* start at a random point so that several loops of one sample do not phase */
      this.source.start(0, Math.random() * buffer.duration);
    }
  }

  pitch = 1;
  ease = 0.03;

  set(volume: number, pitch = 1): void {
    const t = this.ctx.currentTime;
    this.pitch = pitch;
    this.gain.gain.setTargetAtTime(Math.max(0, volume), t, this.ease);
    if (this.source) this.source.playbackRate.setTargetAtTime(Math.max(0.05, pitch), t, 0.03);
  }

  stop(): void {
    try {
      this.source?.stop();
    } catch {
      /* not started */
    }
    this.source?.disconnect();
    this.gain.disconnect();
  }
}

/* ---- the system ---- */

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /* what reaches the speakers (for recording in the tests) */
  limiterOut: AudioNode | null = null;
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  private readonly loaded = new Map<string, AudioBuffer | null>();
  private readonly fetchFile: (path: string) => Promise<Uint8Array>;
  private sounds: SoundSet | null = null;
  private loops: Loop[] = [];
  private engineLoops: { loop: Loop; component: SoundComponent; sound: SoundDesc }[] = [];
  private rollingLoops = new Map<string, Loop>();
  private brakeLoop: Loop | null = null;
  private windLoop: Loop | null = null;
  private sceneLoops: { loop: Loop; panner: PannerNode }[] = [];
  private ambience: Loop | null = null;
  private smoothedRpm = 0;
  private readonly impactVoices = new Map<number, { stop(): void; at: number; big: boolean }>();
  /* the engine: the BAC Mono recordings (engine-samples.ts, the default),
     Antonio-R1's physical model (engine-synth.ts), or the game's own
     recordings mixed by rpm */
  private mono: EngineSamples | null = null;
  private synth: EngineSynth | null = null;
  engineMode: EngineMode = ENGINE_MODES.find((m) => m === localStorage.getItem(ENGINE_MODE_KEY)) ?? 'mono';
  private silent = false;
  private level = 0.7;

  private readonly menuSounds = new Map<MenuSoundName, AudioBuffer>();
  /* past the car's tone, compressor and clipper, which made them punch */
  private menuOut: GainNode | null = null;

  constructor(fetchFile: (path: string) => Promise<Uint8Array>, listen = true) {
    this.fetchFile = fetchFile;
    if (!listen) return;
    const start = () => {
      void this.start();
    };
    window.addEventListener('keydown', start);
    window.addEventListener('pointerdown', start);
  }

  /* a copy made for a video: on an offline context, which runs when told */
  private film = false;

  /**
   * A copy of this sound for a video (film.ts): the same map's sounds on ctx,
   * every sample loaded before it returns. It is driven as this one is (car,
   * listener, signals), on ctx's clock, which the caller stops at each frame.
   */
  async filmCopy(ctx: OfflineAudioContext): Promise<GameAudio> {
    const copy = new GameAudio(this.fetchFile, false);
    copy.film = true;
    copy.engineMode = this.engineMode;
    copy.level = this.level;
    /* the offline context has all an AudioContext's nodes; it is never suspended or resumed through here */
    await copy.wire(ctx as unknown as AudioContext);
    copy.setSounds(this.sounds);
    await Promise.all(copy.buffers.values());
    /* the loops swap their samples in once loaded */
    await new Promise((resolve) => setTimeout(resolve));
    return copy;
  }

  /** For the tests: samples decoded and failed. */
  stats(): { loaded: number; failed: number; menu: number; state: string } {
    let loaded = 0;
    let failed = 0;
    for (const b of this.loaded.values()) {
      if (b) loaded++;
      else failed++;
    }
    return { loaded, failed, menu: this.menuSounds.size, state: this.ctx?.state ?? 'none' };
  }

  /** For the tests and tuning: every audible loop's gain and pitch now. */
  mix(): { name: string; gain: number; pitch: number }[] {
    const out: { name: string; gain: number; pitch: number }[] = [];
    const name = (f: string | null | undefined) => (f ?? '?').split(/[\\/]/).pop() ?? '?';
    if (this.mono) out.push({ name: 'engine mono', gain: this.mono.output.gain.value, pitch: 1 });
    if (this.synth) out.push({ name: 'engine synth', gain: this.synth.output.gain.value, pitch: 1 });
    for (const e of this.engineLoops) out.push({ name: name(e.component.file), gain: e.loop.gain.gain.value, pitch: e.loop.pitch });
    for (const [key, l] of this.rollingLoops) out.push({ name: key, gain: l.gain.gain.value, pitch: l.pitch });
    if (this.brakeLoop) out.push({ name: 'brakes', gain: this.brakeLoop.gain.gain.value, pitch: 1 });
    if (this.windLoop) out.push({ name: 'wind', gain: this.windLoop.gain.gain.value, pitch: 1 });
    return out.filter((m) => m.gain > 0.001).map((m) => ({ ...m, gain: Math.round(m.gain * 1000) / 1000, pitch: Math.round(m.pitch * 100) / 100 }));
  }

  /** Holds the sound still (a video being made), or lets it go on. */
  hold(on: boolean): void {
    if (on && this.ctx?.state === 'running') {
      this.held = true;
      void this.ctx.suspend().catch(() => undefined);
    } else if (!on && this.held) {
      this.held = false;
      void this.ctx?.resume().catch(() => undefined);
    }
  }
  private held = false;

  get running(): boolean {
    return this.film || this.ctx?.state === 'running';
  }

  private async start(): Promise<void> {
    if (!this.ctx) void this.wire(new AudioContext());
    if (this.ctx!.state === 'suspended') await this.ctx!.resume();
  }

  /* the chain to ctx's speakers; done when the engines are ready */
  private async wire(context: AudioContext): Promise<void> {
    {
      this.ctx = context;
      this.master = this.ctx.createGain();
      this.master.gain.value = this.silent ? 0 : this.level;
      /* tone: lighter than a recording of the game measured (players found
         that boomy): no rumble below 60 Hz, 14 dB less below 250 Hz, 6 dB
         more above 1.5 kHz */
      const rumble = this.ctx.createBiquadFilter();
      rumble.type = 'highpass';
      rumble.frequency.value = 60;
      const low = this.ctx.createBiquadFilter();
      low.type = 'lowshelf';
      low.frequency.value = 250;
      low.gain.value = -14;
      const high = this.ctx.createBiquadFilter();
      high.type = 'highshelf';
      high.frequency.value = 1500;
      high.gain.value = 6;
      /* the loops add up: a compressor evens them out, then make-up gain
         (loud, as the game is) and a soft clipper against clipping */
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -20;
      compressor.knee.value = 8;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.15;
      const makeup = this.ctx.createGain();
      makeup.gain.value = 1.8;
      /* the last stage: a soft clipper (tanh, oversampled) instead of a
         limiter: the browser's compressor lets peaks through, and hard
         clipping crackles */
      /* the shaper's curve spans inputs of -1..1: scale by a quarter first,
         so the curve is tanh over -4..4 (unity gain for quiet sound, full
         scale only approached) */
      const headroom = this.ctx.createGain();
      headroom.gain.value = 0.25;
      const limiter = this.ctx.createWaveShaper();
      const curve = new Float32Array(4097);
      for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / (curve.length - 1)) * 2 - 1) * 4);
      limiter.curve = curve;
      limiter.oversample = '4x';
      this.master
        .connect(rumble)
        .connect(low)
        .connect(high)
        .connect(compressor)
        .connect(makeup)
        .connect(headroom)
        .connect(limiter)
        .connect(this.ctx.destination);
      this.limiterOut = limiter;
      if (this.sounds) this.build();
      this.menuOut = this.ctx.createGain();
      this.menuOut.gain.value = this.silent ? 0 : this.level;
      this.menuOut.connect(this.ctx.destination);
      if (!this.film) void this.loadMenuSounds(this.ctx);
      const ctx = this.ctx;
      await Promise.all([
        EngineSynth.create(ctx)
          .then((synth) => {
            if (this.ctx !== ctx || !this.master) return synth.dispose();
            synth.output.connect(this.master);
            this.synth = synth;
          })
          .catch((error) => console.warn(`engine synth unavailable: ${(error as Error).message}`)),
        EngineSamples.create(ctx)
          .then((mono) => {
            if (this.ctx !== ctx || !this.master) return mono.dispose();
            mono.output.connect(this.master);
            this.mono = mono;
          })
          .catch((error) => console.warn(`engine recordings unavailable: ${(error as Error).message}`)),
      ]);
    }
  }

  /** Starts the sound if the browser lets it; whether it runs. */
  async wake(): Promise<boolean> {
    if (this.running) return true;
    await Promise.race([this.start(), new Promise((resolve) => setTimeout(resolve, 400))]);
    return this.running;
  }

  private async loadMenuSounds(ctx: AudioContext): Promise<void> {
    await Promise.all(MENU_SOUNDS.map(async (name) => {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}vendor/kenney-interface-sounds/${name}.wav`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        this.menuSounds.set(name, await ctx.decodeAudioData(await response.arrayBuffer()));
      } catch (error) {
        console.warn(`menu sound ${name}: ${(error as Error).message}`);
      }
    }));
  }

  /** A menu's sound: moving, choosing, going back, off to a race. */
  menu(name: MenuSoundName): void {
    const buffer = this.menuSounds.get(name);
    if (!buffer || !this.ctx || !this.running) return;
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.menuOut!);
    source.start();
  }

  /** Where a map's story plays its sounds: past the car's tone; null until there is sound. */
  storyOutput(): { context: AudioContext; out: AudioNode } | null {
    return this.ctx && this.menuOut && this.running ? { context: this.ctx, out: this.menuOut } : null;
  }

  get muted(): boolean {
    return this.silent;
  }

  /** The player's volume (0..1) and whether the sound is off. */
  setVolume(volume: number, muted: boolean): void {
    this.level = volume;
    this.silent = muted;
    for (const out of [this.master, this.menuOut]) if (out && this.ctx) out.gain.setTargetAtTime(muted ? 0 : volume, this.ctx.currentTime, 0.05);
  }

  private buffer(path: string | null | undefined): Promise<AudioBuffer | null> {
    if (!path || !this.ctx) return Promise.resolve(null);
    let p = this.buffers.get(path);
    if (!p) {
      const ctx = this.ctx;
      p = this.fetchFile(path)
        .catch((error) => {
          /* not to be had now: asked for again by the next map */
          this.buffers.delete(path);
          throw error;
        })
        .then((bytes) => ctx.decodeAudioData(bytes.slice().buffer))
        .catch((error) => {
          console.warn(`sound ${path}: ${(error as Error).message}`);
          return null;
        });
      p.then((b) => this.loaded.set(path, b));
      this.buffers.set(path, p);
    }
    return p;
  }

  /** The map's sounds; replaces the previous map's. */
  setSounds(sounds: SoundSet | null): void {
    this.teardown();
    this.sounds = sounds;
    if (this.ctx) this.build();
  }

  private teardown(): void {
    for (const l of this.loops) l.stop();
    this.loops = [];
    this.engineLoops = [];
    this.rollingLoops.clear();
    this.brakeLoop = null;
    this.windLoop = null;
    this.ambience = null;
    for (const s of this.sceneLoops) s.panner.disconnect();
    this.sceneLoops = [];
  }

  private loop(path: string | null | undefined, destination?: AudioNode): Loop {
    const loop = new Loop(this.ctx!, destination ?? this.master!, null);
    this.loops.push(loop);
    void this.buffer(path).then((buffer) => {
      if (!buffer || !this.loops.includes(loop)) return;
      /* swap in a playing loop on the same gain */
      const playing = new Loop(this.ctx!, loop.gain, buffer);
      playing.gain.gain.value = 1;
      this.loops.push(playing);
    });
    return loop;
  }

  /* Creates the loops once the context exists, and starts loading every sample. */
  private build(): void {
    const s = this.sounds;
    if (!s || !this.ctx) return;
    /* the engine only: the vibrations slot (another car's rumble sample on
       Stadium) played as a constant low drone under it */
    for (const slot of [CAR_ENGINE]) {
      const sound = s.car[slot]?.sound;
      if (!sound || sound.kind !== SOUND_ENGINE) continue;
      for (const component of sound.components ?? []) {
        if (!component.file) continue;
        this.engineLoops.push({ loop: this.loop(component.file), component, sound });
      }
    }
    for (const slot of [CAR_WHEELS_REAR, CAR_WHEELS_FRONT]) {
      const sound = s.car[slot]?.sound;
      /* one for each file, however many grounds sound so */
      const known = new Map<string, Loop>();
      const loopOf = (kind: string, file: string) => {
        const loop = known.get(kind + file) ?? this.loop(file);
        known.set(kind + file, loop);
        return loop;
      };
      for (const [id, m] of Object.entries(sound?.materials ?? {})) {
        if (m.rolling?.file) this.rollingLoops.set(`${slot}:${id}:rolling`, loopOf('rolling', m.rolling.file));
        if (m.skid?.file) {
          const skid = loopOf('skid', m.skid.file);
          skid.ease = m.skid.ease ?? skid.ease;
          this.rollingLoops.set(`${slot}:${id}:skid`, skid);
        }
        void this.buffer(m.small);
        void this.buffer(m.big);
      }
    }
    for (const m of Object.values(s.car[CAR_BODY]?.sound.materials ?? {})) {
      void this.buffer(m.small);
      void this.buffer(m.big);
    }
    if (s.car[CAR_BRAKES]?.sound.file) this.brakeLoop = this.loop(s.car[CAR_BRAKES].sound.file);
    for (const slot of [CAR_TURBO, CAR_HORN]) void this.buffer(s.car[slot]?.sound.file);
    for (const v of s.car[CAR_GEAR]?.sound.variants ?? []) void this.buffer(v);
    for (const name of Object.keys(s.interface)) void this.buffer(interfaceFile(s, name));
    this.windLoop = this.loop(interfaceFile(s, 'RaceListenerWind'));

    /* the map's looping sounds, in 3D */
    for (const scene of s.scene) {
      if (!scene.on || !scene.sound?.file || !scene.sound.looping) continue;
      const panner = this.ctx.createPanner();
      /* a map has many (Stadium: 24 turbines, maximum distance 100 km in
         their descriptions): an inverse-square fall-off keeps each one to
         its surroundings instead of a drone everywhere (by ear) */
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'exponential';
      panner.refDistance = Math.max(1, scene.sound.refDistance || 10);
      panner.rolloffFactor = 2;
      panner.positionX.value = scene.position[0];
      panner.positionY.value = scene.position[1];
      panner.positionZ.value = scene.position[2];
      panner.connect(this.master!);
      const loop = this.loop(scene.sound.file, panner);
      loop.set(scene.volume * scene.sound.volume, scene.pitch || 1);
      this.sceneLoops.push({ loop, panner });
    }
  }

  /** Stadium's crowd and wind, when the map has none of its own. */
  setAmbience(path: string | null, volume = 0.25): void {
    if (!this.ctx || !path) return;
    if (!this.ambience) this.ambience = this.loop(path);
    this.ambience.set(volume);
  }

  /** A one-shot sample (interface sounds and car events). */
  play(path: string | null | undefined, volume = 1, rate = 1, plain = false): void {
    if (!path || !this.ctx || !this.running || this.muted) return;
    const buffer = this.loaded.get(path);
    if (!buffer) {
      void this.buffer(path);
      return;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(plain && this.menuOut ? this.menuOut : this.master!);
    source.start();
  }

  /* a one-shot with a short fade in, that can be faded out early */
  private voice(path: string | null | undefined, volume: number, rate: number): { stop(): void } | null {
    if (!path || !this.ctx || !this.running || this.muted) return null;
    const buffer = this.loaded.get(path);
    if (!buffer) {
      void this.buffer(path);
      return null;
    }
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.003);
    source.connect(gain).connect(this.master!);
    source.start(t);
    return {
      stop: () => {
        const at = ctx.currentTime;
        gain.gain.cancelScheduledValues(at);
        gain.gain.setValueAtTime(gain.gain.value, at);
        gain.gain.linearRampToValueAtTime(0, at + 0.03);
        source.stop(at + 0.04);
      },
    };
  }

  /** An interface sound by name (RaceGo, RaceCheckPoint, ...). */
  playInterface(name: string, volume = 1): void {
    const sound = this.sounds?.interface[name];
    this.play(this.sounds ? interfaceFile(this.sounds, name) : null, (sound?.volume ?? 1) * volume, 1, sound?.plain);
  }

  /** A scene sound (a block's checkpoint sound) by its index. */
  playScene(index: number): void {
    const scene = this.sounds?.scene[index];
    if (!scene?.sound?.file) return;
    this.play(scene.sound.file, scene.volume * scene.sound.volume, scene.pitch || 1);
  }

  /** The listener follows the camera. */
  setListener(camera: THREE.Camera): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const p = camera.getWorldPosition(tmpP);
    const f = camera.getWorldDirection(tmpF);
    const u = tmpU.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(tmpQ));
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, t, 0.02);
      l.positionY.setTargetAtTime(p.y, t, 0.02);
      l.positionZ.setTargetAtTime(p.z, t, 0.02);
      l.forwardX.setTargetAtTime(f.x, t, 0.02);
      l.forwardY.setTargetAtTime(f.y, t, 0.02);
      l.forwardZ.setTargetAtTime(f.z, t, 0.02);
      l.upX.setTargetAtTime(u.x, t, 0.02);
      l.upY.setTargetAtTime(u.y, t, 0.02);
      l.upZ.setTargetAtTime(u.z, t, 0.02);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
  }

  /** Switches the engine: BAC Mono recordings, synthesized, the game's samples. */
  toggleEngine(): EngineMode {
    this.engineMode = ENGINE_MODES[(ENGINE_MODES.indexOf(this.engineMode) + 1) % ENGINE_MODES.length];
    localStorage.setItem(ENGINE_MODE_KEY, this.engineMode);
    return this.engineMode;
  }

  /** Silences the car (loading, menus). */
  quietCar(): void {
    this.mono?.quiet();
    this.synth?.quiet();
    for (const e of this.engineLoops) e.loop.set(0);
    for (const l of this.rollingLoops.values()) l.set(0);
    this.brakeLoop?.set(0);
    this.windLoop?.set(0);
  }

  /** The car's sounds for this frame. */
  updateCar(car: CarAudioState, dtMs: number): void {
    const s = this.sounds;
    if (!s || !this.ctx) return;
    const kmh = car.speed * 3.6;
    /* the rpm moves smoothly; reversing drives the reverse components (negative input) */
    const k = 1 - Math.exp(-dtMs / 60);
    this.smoothedRpm += (car.rpm - this.smoothedRpm) * k;
    const reversing = car.forwardSpeed < -1 && car.brake && !car.accelerate;
    const x = reversing ? -this.smoothedRpm : this.smoothedRpm;
    /* the game's own samples also stand in while another engine is loading */
    /* (a map has none of the game's) */
    const mode = this.engineMode === 'samples' && !s.car[CAR_ENGINE] ? 'mono' : this.engineMode;
    const mono = mode === 'mono' ? this.mono : null;
    const synth = mode === 'synth' ? this.synth : null;
    if (mono) mono.set(this.smoothedRpm, car.accelerate);
    else this.mono?.quiet();
    if (synth) synth.set(this.smoothedRpm, car.accelerate);
    else this.synth?.quiet();
    const synthesized = mono !== null || synth !== null;
    for (const e of this.engineLoops) {
      if (synthesized) {
        e.loop.set(0);
        continue;
      }
      const v = componentValues(e.component, x);
      const overall =
        e.sound.volume *
        curveAt(e.sound.volumeSpeed, kmh) *
        curveAt(e.sound.volumeRpm, Math.abs(x)) *
        curveAt(e.sound.volumeAccel, car.accelerate || car.brake ? 1 : 0);
      e.loop.set(v.volume * overall, Math.max(MIN_ENGINE_PITCH, v.pitch));
    }

    /* rolling and skidding, per axle and ground material */
    const axles: [number, number[]][] = [
      [CAR_WHEELS_FRONT, [0, 1]],
      [CAR_WHEELS_REAR, [2, 3]],
    ];
    const wanted = new Map<Loop, { volume: number; pitch: number }>();
    for (const [slot, indices] of axles) {
      const sound = s.car[slot]?.sound;
      if (!sound) continue;
      const touching = indices.map((i) => car.wheels[i]).filter((w) => w?.contact);
      if (!touching.length) continue;
      const material = String(touching[0].material);
      const m = sound.materials?.[material];
      if (!m) continue;
      const slipping = touching.filter((w) => w.slipping).length / indices.length;
      if (m.rolling) {
        const loop = this.rollingLoops.get(`${slot}:${material}:rolling`);
        if (loop) {
          const v = componentValues(m.rolling, kmh);
          wanted.set(loop, { volume: v.volume * sound.volume, pitch: v.pitch });
        }
      }
      if (m.skid && car.speed > 2) {
        const loop = this.rollingLoops.get(`${slot}:${material}:skid`);
        if (loop) {
          const v = componentValues(m.skid, slipping);
          wanted.set(loop, { volume: v.volume * sound.volume, pitch: v.pitch });
        }
      }
    }
    for (const loop of this.rollingLoops.values()) {
      const w = wanted.get(loop);
      loop.set(w?.volume ?? 0, w?.pitch ?? 1);
    }

    const brakes = s.car[CAR_BRAKES]?.sound;
    this.brakeLoop?.set(car.brake && car.forwardSpeed > 3 && car.wheels.some((w) => w.contact) ? (brakes?.volume ?? 0.1) * 3 : 0);
    const wind = s.interface.RaceListenerWind;
    /* the listener's wind: broadband noise, kept well under the engine (by ear) */
    this.windLoop?.set((wind?.volume ?? 1) * 0.15 * ramp(kmh, 250, 600));

    /* events */
    /* Impacts: the physics reports one nearly every tick while the car
       scrapes a wall; restarting the sample each time stutters into a
       crushed buzz. Per slot: at most one voice, a new hit only after a
       gap (a big one may cut a small one short), the old voice faded
       out, the new one faded in, a little pitch variation. */
    const now = this.ctx.currentTime;
    const impact = (slot: number, level: number, material: number) => {
      if (!level) return;
      const big = level >= 2;
      const last = this.impactVoices.get(slot);
      if (last && now - last.at < (big && !last.big ? IMPACT_BIG_GAP_S : IMPACT_GAP_S)) return;
      const sound = s.car[slot]?.sound;
      const m = sound?.materials?.[String(material)] ?? sound?.materials?.['0'];
      const voice = this.voice(big ? (m?.big ?? m?.small) : (m?.small ?? m?.big), (sound?.volume ?? 0.6) * (big ? 1 : 0.7), 0.94 + Math.random() * 0.12);
      if (!voice) return;
      last?.stop();
      this.impactVoices.set(slot, { ...voice, at: now, big });
    };
    impact(CAR_BODY, car.bodyImpact, car.impactMaterial);
    impact(CAR_WHEELS_FRONT, car.frontImpact, car.wheels[0]?.material ?? 0);
    impact(CAR_WHEELS_REAR, car.rearImpact, car.wheels[2]?.material ?? 0);
    if (car.gearChanges > 0 && car.wheels.some((w) => w.contact)) {
      const gear = s.car[CAR_GEAR]?.sound;
      const variants = (gear?.variants ?? []).filter(Boolean) as string[];
      if (variants.length) this.play(variants[Math.floor(Math.random() * variants.length)], (gear?.volume ?? 0.3) * 1.5);
    }
    if (car.turboStarts > 0) this.play(s.car[CAR_TURBO]?.sound.file, s.car[CAR_TURBO]?.sound.volume ?? 0.8);
  }

  horn(): void {
    const horn = this.sounds?.car[CAR_HORN]?.sound;
    this.play(horn?.file, horn?.volume ?? 1);
  }
}

const tmpP = new THREE.Vector3();
const tmpF = new THREE.Vector3();
const tmpU = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();
