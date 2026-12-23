/*
 * The game's sounds, described as the game's are (audio.ts). Files named
 * "own:..." are free recordings that come with the page (FILES, from
 * tools/maps/sounds.py) or noise made here (SOUNDS). The signals are blunt
 * thuds: no tunes, nothing that rings (and there is no music in the races).
 * The checkpoints click like a camera's shutter: a map asks for no sound of
 * the game.
 */
import type { SoundComponent, SoundDesc, SoundSet } from '../audio';
import { random } from './noise';

const RATE = 44100;
const TAU = Math.PI * 2;
const OWN = 'own:';
export const isOwnSound = (path: string): boolean => path.startsWith(OWN);

type Wave = Float32Array;

/* `seconds` of fn(time, index) */
function wave(seconds: number, fn: (t: number, i: number) => number): Wave {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i++) out[i] = fn(i / RATE, i);
  return out;
}

const hiss = (seed: number) => {
  const next = random(seed);
  return () => next() * 2 - 1;
};

/* a resonant filter (state variable): low, band and high */
function filter(hz: (t: number) => number, q: number, take: 'low' | 'band' | 'high') {
  let low = 0;
  let band = 0;
  return (x: number, t: number) => {
    const g = Math.tan((Math.PI * Math.min(hz(t), RATE * 0.45)) / RATE);
    const k = 1 / q;
    const high = (x - (g + k) * band - low) / (1 + g * (g + k));
    const b = band + g * high;
    band = b + g * high;
    const l = low + g * b;
    low = l + g * b;
    return take === 'low' ? l : take === 'band' ? b * k : high;
  };
}

const fall = (t: number, time: number) => Math.exp(-t / time);
const rise = (t: number, time: number) => Math.min(1, t / time);

/* as loud as `peak`, at its loudest */
function level(w: Wave, peak: number): Wave {
  let top = 1e-6;
  for (const x of w) top = Math.max(top, Math.abs(x));
  return w.map((x) => (x / top) * peak);
}

const SOUNDS: Record<string, () => Wave> = {
  /* tyres on asphalt: a wide rush, a little lower than the wind */
  roll: () => {
    const noise = hiss(1);
    const body = filter(() => 520, 0.7, 'low');
    const grain = filter(() => 1900, 1.1, 'band');
    return level(wave(3, (t) => { const n = noise(); return body(n, t) * 1.2 + grain(n, t) * 0.7; }), 0.5);
  },
  /* on grass: duller, uneven */
  grass: () => {
    const noise = hiss(2);
    const body = filter((t) => 420 + 120 * Math.sin(TAU * 3.1 * t) * Math.sin(TAU * 1.3 * t), 0.8, 'low');
    return level(wave(3, (t) => body(noise(), t) * (0.75 + 0.25 * Math.sin(TAU * 9 * t) * Math.sin(TAU * 4.3 * t))), 0.6);
  },
  wind: () => {
    const noise = hiss(5);
    const body = filter((t) => 650 + 240 * Math.sin(TAU * 0.5 * t) + 110 * Math.sin(TAU * 1.5 * t + 1), 0.9, 'band');
    return level(wave(4, (t) => body(noise(), t)), 0.8);
  },
  quiet: () => new Float32Array(RATE / 20),
  gear: () => {
    const noise = hiss(8);
    const click = filter(() => 2100, 1.6, 'band');
    return level(wave(0.16, (t) => click(noise(), t) * (fall(t, 0.008) + 0.6 * (t > 0.045 ? fall(t - 0.045, 0.010) : 0)) * 3 + 0.6 * Math.sin(TAU * 130 * t) * fall(t, 0.03)), 0.6);
  },
  turbo: () => {
    const noise = hiss(9);
    const sweep = filter((t) => 300 + 5200 * Math.min(1, t / 0.5) ** 2, 1.5, 'band');
    return level(wave(1.1, (t) => sweep(noise(), t) * rise(t, 0.12) * fall(Math.max(0, t - 0.35), 0.25)), 0.8);
  },
  horn: () => level(wave(0.7, (t) => {
    const tone = (hz: number) => [1, 2, 3, 4, 5, 6].reduce((sum, k) => sum + Math.sin(TAU * hz * k * t) / k, 0);
    return Math.tanh((tone(392) + tone(493.9)) * 0.9) * rise(t, 0.015) * (t > 0.6 ? Math.max(0, 1 - (t - 0.6) / 0.1) : 1);
  }), 0.7),
};

/* 16-bit WAV */
function wav(samples: Wave): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
  return out;
}

/* recorded (public/vendor/sounds) */
const FILES = ['skid', 'knock', 'crash', 'count', 'go', 'finish', 'medal', 'checkpoint', 'checkpoint-ahead', 'checkpoint-late', 'lap'];

/** The sound named by "own:...", as a WAV file. */
export async function ownSound(path: string): Promise<Uint8Array> {
  const name = path.slice(OWN.length);
  const make = SOUNDS[name];
  if (make) return wav(make());
  if (!FILES.includes(name)) throw new Error(`no such sound: ${path}`);
  const response = await fetch(`${import.meta.env.BASE_URL}vendor/sounds/${name}.wav`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

const desc = (file: string | null, volume: number, more: Partial<SoundDesc> = {}): SoundDesc => ({ kind: 0, file: file && OWN + file, mode: 0, volume, looping: false, refDistance: 10, maxDistance: 100, ...more });
const component = (file: string, volume: [number, number], fade: [number, number, number, number], pitch: [number, number, number, number]): SoundComponent => ({ file: OWN + file, volume, fade, pitch });

/* the grounds there are (EPlugSurfaceMaterialId): grass, sand, dirt, dirt roads, water, mud, snow; all others are hard */
const SOFT = [2, 5, 6, 8, 13, 17, 20, 21];
const HARD = Array.from({ length: 31 }, (_, i) => i).filter((i) => !SOFT.includes(i));

function tyres(volume: number): SoundDesc {
  const ground = (soft: boolean) => ({
    /* a wheel's light knocks are not heard, only landings */
    small: `${OWN}quiet`,
    big: `${OWN}knock`,
    /* louder and higher with the speed (km/h), and half what it was: it hummed on under
       everything off the throttle; the skid with how many wheels slip */
    rolling: component(soft ? 'grass' : 'roll', [0, soft ? 0.25 : 0.12], [5, 320, 2000, 2001], [0.6, 1.5, 0, 500]),
    skid: { ...component(soft ? 'grass' : 'skid', [0, soft ? 0.5 : 0.6], [0.3, 0.9, 2, 3], soft ? [0.92, 1.08, 0.2, 1] : [0.85, 0.95, 0.3, 1]), ease: 0.08 },
  });
  return desc(null, volume, { materials: Object.fromEntries([...HARD.map((m) => [m, ground(false)]), ...SOFT.map((m) => [m, ground(true)])]) });
}

export const OWN_SOUNDS: SoundSet = (() => {
  const car = (slot: number, sound: SoundDesc) => ({ slot, position: [0, 0, 0] as [number, number, number], sound });
  const knocks = { small: `${OWN}knock`, big: `${OWN}crash`, rolling: null, skid: null };
  const slots: SoundSet['car'] = [
    car(0, desc('horn', 0.6)),
    car(1, tyres(0.8)),
    null,
    car(3, desc('turbo', 0.6)),
    car(4, tyres(0.7)),
    null,
    car(6, desc(null, 0.8, { materials: Object.fromEntries([...HARD, ...SOFT].map((m) => [m, knocks])) })),
    car(7, desc(null, 0.25, { variants: [`${OWN}gear`] })),
  ];
  const signals: Record<string, [string, number]> = {
    Race3: ['count', 1],
    Race2: ['count', 1],
    Race1: ['count', 1],
    RaceGo: ['go', 1],
    RaceFinish: ['finish', 1],
    RaceNewRecord: ['medal', 1],
    RaceBronze: ['medal', 1],
    RaceSilver: ['medal', 1],
    RaceGold: ['medal', 1],
    RaceAuthor: ['medal', 1],
    /* the shutter: as it is, a little higher ahead of the best, lower behind it, twice for a lap;
       made as loud as the game's checkpoint sound (tools/maps/checkpoint-sounds.py) */
    RaceCheckPoint: ['checkpoint', 1],
    RaceCheckPointAhead: ['checkpoint-ahead', 1],
    RaceCheckPointLate: ['checkpoint-late', 1],
    RaceLap: ['lap', 1],
  };
  const interfaceSounds = {
    ...Object.fromEntries(Object.entries(signals).map(([name, [file, volume]]) => [name, desc(file, volume, { plain: true })])),
    /* half what it was, with the tyres' roll */
    RaceListenerWind: desc('wind', 0.12),
  };
  return { car: slots, interface: interfaceSounds, scene: [] };
})();
