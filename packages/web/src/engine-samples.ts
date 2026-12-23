/*
 * The car's engine from recordings: markeasting's engine-audio "BAC Mono"
 * preset (MIT, public/vendor/engine-audio). Two loops, recorded at about
 * 1000 rpm on the throttle, low and high revs, mixed as the original's
 * Engine.applySounds mixes them: an equal-power crossfade from the low to
 * the high loop between 3000 and 6500 rpm, each pitched up by 0.2 cents per
 * rpm above its own. Off the throttle the engine fades out: the preset's
 * off-load loops droned under everything (by ear), so they are not used.
 */

const BASE = `${import.meta.env.BASE_URL}vendor/engine-audio/`;
const SAMPLE_RPM = 1000;
const CENTS_PER_RPM = 0.2;
const LOOP_VOLUME = 0.35;

/* the game's rpm (input_memory: 0..11000) onto the Mono's idle..limiter */
const GAME_MAX_RPM = 11000;
const IDLE_RPM = 1000;
const MAX_RPM = 9000;
/* the throttle is on or off in the game: it moves between them over this (s) */
const THROTTLE_TIME = 0.08;

type Key = 'onLow' | 'onHigh';
const FILES: Record<Key, string> = {
  onLow: 'bac-mono-onlow.mp3',
  onHigh: 'bac-mono-onhigh.mp3',
};

function crossFade(value: number, start: number, end: number): { to: number; from: number } {
  const x = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return { to: Math.cos((1 - x) * 0.5 * Math.PI), from: Math.cos(x * 0.5 * Math.PI) };
}

export class EngineSamples {
  readonly output: GainNode;
  private readonly loops: Record<Key, { source: AudioBufferSourceNode; gain: GainNode }>;
  private throttle = 0;
  private lastTime = 0;

  private constructor(
    private readonly ctx: AudioContext,
    buffers: Record<Key, AudioBuffer>,
  ) {
    this.output = ctx.createGain();
    this.output.gain.value = 0;
    const loop = (buffer: AudioBuffer) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(gain).connect(this.output);
      /* each from a different point, so the two do not phase together */
      source.start(0, Math.random() * buffer.duration);
      return { source, gain };
    };
    this.loops = {
      onLow: loop(buffers.onLow),
      onHigh: loop(buffers.onHigh),
    };
  }

  /** Fetches and decodes the loops and starts them (silent). */
  static async create(ctx: AudioContext): Promise<EngineSamples> {
    const entries = await Promise.all(
      (Object.keys(FILES) as Key[]).map(async (key) => {
        const response = await fetch(BASE + FILES[key]);
        if (!response.ok) throw new Error(`${FILES[key]}: HTTP ${response.status}`);
        return [key, await ctx.decodeAudioData(await response.arrayBuffer())] as const;
      }),
    );
    return new EngineSamples(ctx, Object.fromEntries(entries) as Record<Key, AudioBuffer>);
  }

  /** This frame's engine: the game's rpm and whether the throttle is down. */
  set(gameRpm: number, accelerate: boolean, volume = 1): void {
    const t = this.ctx.currentTime;
    const dt = Math.min(0.1, Math.max(0, t - this.lastTime));
    this.lastTime = t;
    const step = dt / THROTTLE_TIME;
    this.throttle = accelerate ? Math.min(1, this.throttle + step) : Math.max(0, this.throttle - step);

    const rpm = IDLE_RPM + (MAX_RPM - IDLE_RPM) * Math.min(1, Math.max(0, Math.abs(gameRpm) / GAME_MAX_RPM));
    const { to: high, from: low } = crossFade(rpm, 3000, 6500);
    const { to: on } = crossFade(this.throttle, 0, 1);
    const detune = (rpm - SAMPLE_RPM) * CENTS_PER_RPM;
    const gains: Record<Key, number> = { onLow: on * low, onHigh: on * high };
    for (const key of Object.keys(gains) as Key[]) {
      const { source, gain } = this.loops[key];
      source.detune.setTargetAtTime(detune, t, 0.02);
      gain.gain.setTargetAtTime(gains[key] * LOOP_VOLUME, t, 0.02);
    }
    this.output.gain.setTargetAtTime(volume, t, 0.05);
  }

  quiet(): void {
    this.output.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
  }

  dispose(): void {
    for (const { source, gain } of Object.values(this.loops)) {
      source.stop();
      source.disconnect();
      gain.disconnect();
    }
    this.output.disconnect();
  }
}
