/*
 * The car's engine from Antonio-R1's engine-sound-generator (MIT,
 * public/vendor/engine-sound-generator): an AudioWorklet that models the
 * engine physically (each cylinder's valves and firing, the exhaust, the
 * muffler and the outlet as waveguides) and sounds it at a given rpm. Its
 * three outputs (intake, engine block vibrations, outlet) are mixed here;
 * the game's rpm drives it.
 */

const WORKLET_URL = `${import.meta.env.BASE_URL}vendor/engine-sound-generator/engine_sound_generator_worklet.js`;

/* the demo's engine (sounds_worklet.htm, waveguide lengths in samples)
   with 6 cylinders: a 4-cylinder at these revs fires at about 230 Hz, a
   low drone; the game's car whines higher */
const ENGINE_PARAMETERS = {
  cylinders: 6,
  intakeWaveguideLength: 100,
  exhaustWaveguideLength: 100,
  extractorWaveguideLength: 100,
  intakeOpenReflectionFactor: 0.01,
  intakeClosedReflectionFactor: 0.95,
  exhaustOpenReflectionFactor: 0.01,
  exhaustClosedReflectionFactor: 0.95,
  ignitionTime: 0.016,
  straightPipeWaveguideLength: 128,
  straightPipeReflectionFactor: 0.01,
  mufflerElementsLength: [10, 15, 20, 25],
  action: 0.1,
  outletWaveguideLength: 5,
  outletReflectionFactor: 0.01,
};

/* the game's rpm (the car's input_memory: 0..11000) onto the model's:
   firing at rpm / 120 x cylinders, so about 450 Hz at the top */
const GAME_MAX_RPM = 11000;
const SYNTH_IDLE_RPM = 1000;
const SYNTH_MAX_RPM = 9000;

export interface EngineSynthMix {
  intake: number;
  block: number;
  outlet: number;
  /* the whole engine: on the throttle; off it at high revs; idling */
  onThrottle: number;
  offThrottle: number;
  idle: number;
}

/* the intake channel is mostly filtered noise (hiss in a car): kept low */
export const ENGINE_SYNTH_MIX: EngineSynthMix = { intake: 0.12, block: 1, outlet: 1, onThrottle: 0.5, offThrottle: 0.12, idle: 0.04 };

export class EngineSynth {
  readonly output: GainNode;
  private readonly node: AudioWorkletNode;
  private readonly rpm: AudioParam;

  private constructor(
    private readonly ctx: AudioContext,
    readonly mix: EngineSynthMix,
  ) {
    this.node = new AudioWorkletNode(ctx, 'engine-sound-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 3,
      outputChannelCount: [1, 1, 1],
      processorOptions: ENGINE_PARAMETERS,
    });
    this.rpm = this.node.parameters.get('rpm')!;
    this.output = ctx.createGain();
    this.output.gain.value = 0;
    /* no hiss above the engine's harmonics */
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 5000;
    tone.Q.value = 0.5;
    const body = ctx.createBiquadFilter();
    body.type = 'highpass';
    body.frequency.value = 120;
    tone.connect(body).connect(this.output);
    const gains = [mix.intake, mix.block, mix.outlet];
    gains.forEach((value, i) => {
      const g = ctx.createGain();
      g.gain.value = value;
      this.node.connect(g, i).connect(tone);
    });
  }

  /** Loads the worklet module (once per context) and makes the engine. */
  static async create(ctx: AudioContext, mix: EngineSynthMix = ENGINE_SYNTH_MIX): Promise<EngineSynth> {
    await ctx.audioWorklet.addModule(WORKLET_URL);
    return new EngineSynth(ctx, mix);
  }

  /** This frame's engine: the game's rpm and whether the throttle is down. */
  set(gameRpm: number, throttle: boolean, volume = 1): void {
    const t = this.ctx.currentTime;
    const r = Math.min(1, Math.max(0, Math.abs(gameRpm) / GAME_MAX_RPM));
    this.rpm.setTargetAtTime(SYNTH_IDLE_RPM + (SYNTH_MAX_RPM - SYNTH_IDLE_RPM) * r, t, 0.03);
    /* off the throttle the engine quietens with the revs, down to a low idle hum */
    const off = this.mix.idle + (this.mix.offThrottle - this.mix.idle) * Math.min(1, r * 1.6);
    const level = (throttle ? this.mix.onThrottle : off) * volume;
    this.output.gain.setTargetAtTime(level, t, 0.08);
  }

  quiet(): void {
    this.output.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
  }

  dispose(): void {
    this.node.disconnect();
    this.output.disconnect();
  }
}
