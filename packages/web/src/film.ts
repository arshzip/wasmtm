/*
 * A run as a video file: frames the page draws on the film's own clock
 * (main.ts steps the race), encoded with the browser's WebCodecs into an MP4
 * (mp4-muxer), and its sound, mixed on the same clock (an OfflineAudioContext
 * the race's sound runs on, GameAudio.filmCopy), as AAC, else Opus. The run itself rides along at the end of the file, in a box of
 * its own (RUN_BOX): its .Replay.Gbx and its inputs, so the video carries
 * what it shows. Players skip a box they do not know.
 *
 * Loaded only when a video is asked for.
 */
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';

export const FILM_FPS = 60;
export const FILM_SIZES = { 480: [854, 480], 720: [1280, 720], 1080: [1920, 1080] } as const;
export type FilmHeight = keyof typeof FILM_SIZES;
const BITRATES: Record<FilmHeight, number> = { 480: 2_500_000, 720: 5_000_000, 1080: 8_000_000 };

/* the codecs to try, best supported first: H.264 plays everywhere */
const CODECS: { codec: string; mux: 'avc' | 'vp9' | 'av1' }[] = [
  { codec: 'avc1.64002A', mux: 'avc' }, // High, level 4.2: 1080p at 60
  { codec: 'avc1.4D402A', mux: 'avc' },
  { codec: 'vp09.00.41.08', mux: 'vp9' },
  { codec: 'av01.0.09M.08', mux: 'av1' },
];

export const FILM_RATE = 48000;
/* the sound's codecs, AAC first (it plays everywhere) */
const AUDIO_CODECS: { codec: string; mux: 'aac' | 'opus' }[] = [
  { codec: 'mp4a.40.2', mux: 'aac' },
  { codec: 'opus', mux: 'opus' },
];

async function pickAudio(): Promise<(AudioEncoderConfig & { mux: 'aac' | 'opus' }) | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined' || typeof OfflineAudioContext === 'undefined') return null;
  for (const { codec, mux } of AUDIO_CODECS) {
    const config: AudioEncoderConfig = { codec, sampleRate: FILM_RATE, numberOfChannels: 2, bitrate: 160_000 };
    try {
      if ((await AudioEncoder.isConfigSupported(config)).supported) return { ...config, mux };
    } catch {
      /* not this one */
    }
  }
  return null;
}

/* the run's box: a uuid box (ISO 14496-12), this app's id */
const RUN_BOX_ID = Uint8Array.from([0x77, 0x61, 0x73, 0x6d, 0x74, 0x6d, 0x2d, 0x72, 0x75, 0x6e, 0x2d, 0x62, 0x6f, 0x78, 0x2d, 0x31]); // "wasmtm-run-box-1"

/** What a film carries of its run: the inputs (run-length, as records keep them), the replay if there is one. */
export interface FilmRun {
  map: string;
  uid: string;
  time: number;
  inputs: number[];
  replay: Uint8Array | null;
}

/** Whether this browser can make a video at that size. */
export async function canFilm(height: FilmHeight): Promise<boolean> {
  return (await pickCodec(height)) !== null;
}

async function pickCodec(height: FilmHeight): Promise<(VideoEncoderConfig & { mux: 'avc' | 'vp9' | 'av1' }) | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  const [width] = FILM_SIZES[height];
  for (const { codec, mux } of CODECS) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      bitrate: BITRATES[height],
      framerate: FILM_FPS,
      latencyMode: 'quality',
      ...(mux === 'avc' ? { avc: { format: 'avc' as const } } : {}),
    };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return { ...config, mux };
    } catch {
      /* not this one */
    }
  }
  return null;
}

export class Film {
  readonly width: number;
  readonly height: number;
  /** whether the film has a sound track (the browser could encode one) */
  readonly sound: boolean;
  private readonly muxer: Muxer<ArrayBufferTarget>;
  private readonly encoder: VideoEncoder;
  private readonly audio: (AudioEncoderConfig & { mux: 'aac' | 'opus' }) | null;
  private failure: Error | null = null;

  private constructor(config: VideoEncoderConfig & { mux: 'avc' | 'vp9' | 'av1' }, audio: (AudioEncoderConfig & { mux: 'aac' | 'opus' }) | null) {
    this.width = config.width;
    this.height = config.height;
    this.audio = audio;
    this.sound = audio !== null;
    this.muxer = new Muxer({
      target: new ArrayBufferTarget(),
      video: { codec: config.mux, width: config.width, height: config.height, frameRate: FILM_FPS },
      ...(audio ? { audio: { codec: audio.mux, numberOfChannels: 2, sampleRate: FILM_RATE } } : {}),
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });
    this.encoder = new VideoEncoder({
      output: (chunk, meta) => this.muxer.addVideoChunk(chunk, meta),
      error: (error) => (this.failure = error),
    });
    const { mux: _, ...encoderConfig } = config;
    this.encoder.configure(encoderConfig);
  }

  static async open(height: FilmHeight): Promise<Film> {
    const config = await pickCodec(height);
    if (!config) throw new Error('This browser cannot make videos');
    return new Film(config, await pickAudio());
  }

  /** The sound track: buffer from `from` seconds on (the film's first frame), encoded whole. */
  async addSound(buffer: AudioBuffer, from: number): Promise<void> {
    if (!this.audio) return;
    const { mux: _, ...config } = this.audio;
    const encoder = new AudioEncoder({
      output: (chunk, meta) => this.muxer.addAudioChunk(chunk, meta),
      error: (error) => (this.failure = error),
    });
    encoder.configure(config);
    const start = Math.round(from * buffer.sampleRate);
    const left = buffer.getChannelData(0);
    const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
    const block = 4800;
    for (let at = start; at < buffer.length; at += block) {
      const n = Math.min(block, buffer.length - at);
      const planes = new Float32Array(n * 2);
      planes.set(left.subarray(at, at + n), 0);
      planes.set(right.subarray(at, at + n), n);
      const data = new AudioData({ format: 'f32-planar', sampleRate: buffer.sampleRate, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(((at - start) / buffer.sampleRate) * 1e6), data: planes });
      encoder.encode(data);
      data.close();
      while (encoder.encodeQueueSize > 8) await new Promise((resolve) => setTimeout(resolve, 1));
    }
    await encoder.flush();
    encoder.close();
    if (this.failure) throw this.failure;
  }

  /** Frame number index, drawn on canvas; waits while the encoder is behind. */
  async add(canvas: HTMLCanvasElement | OffscreenCanvas, index: number): Promise<void> {
    if (this.failure) throw this.failure;
    const frame = new VideoFrame(canvas, { timestamp: Math.round((index * 1e6) / FILM_FPS), duration: Math.round(1e6 / FILM_FPS) });
    this.encoder.encode(frame, { keyFrame: index % (FILM_FPS * 2) === 0 });
    frame.close();
    while (this.encoder.encodeQueueSize > 4) await new Promise((resolve) => setTimeout(resolve, 1));
  }

  /** The finished MP4, the run in its box at the end. */
  async finish(run: FilmRun): Promise<Uint8Array> {
    await this.encoder.flush();
    if (this.failure) throw this.failure;
    this.encoder.close();
    this.muxer.finalize();
    const video = new Uint8Array(this.muxer.target.buffer);
    const box = runBox(run);
    const out = new Uint8Array(video.length + box.length);
    out.set(video);
    out.set(box, video.length);
    return out;
  }

  cancel(): void {
    if (this.encoder.state !== 'closed') this.encoder.close();
  }
}

/* size, "uuid", the id; then the run: its JSON (length first) and the replay's bytes after it */
export function runBox(run: FilmRun): Uint8Array {
  const json = new TextEncoder().encode(
    JSON.stringify({ app: 'wasmtm', map: run.map, uid: run.uid, time: run.time, inputs: run.inputs, replay: run.replay ? run.replay.length : 0 }),
  );
  const replay = run.replay ?? new Uint8Array(0);
  const size = 8 + 16 + 4 + json.length + replay.length;
  const box = new Uint8Array(size);
  const view = new DataView(box.buffer);
  view.setUint32(0, size);
  box.set([0x75, 0x75, 0x69, 0x64], 4); // uuid
  box.set(RUN_BOX_ID, 8);
  view.setUint32(24, json.length);
  box.set(json, 28);
  box.set(replay, 28 + json.length);
  return box;
}

/** The run a film of this app carries, or null: its top-level boxes, walked. */
export function runOfFilm(file: Uint8Array): (Omit<FilmRun, 'replay'> & { replay: Uint8Array | null }) | null {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let at = 0;
  while (at + 8 <= file.length) {
    let size = view.getUint32(at);
    const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
    let head = 8;
    if (size === 1 && at + 16 <= file.length) {
      size = Number(view.getBigUint64(at + 8));
      head = 16;
    } else if (size === 0) size = file.length - at;
    if (size < head || at + size > file.length) return null;
    if (type === 'uuid' && RUN_BOX_ID.every((v, i) => file[at + head + i] === v)) {
      const start = at + head + 16;
      const length = view.getUint32(start);
      const meta = JSON.parse(new TextDecoder().decode(file.subarray(start + 4, start + 4 + length))) as Omit<FilmRun, 'replay'> & { replay: number };
      const from = start + 4 + length;
      return { ...meta, replay: meta.replay > 0 ? file.slice(from, from + meta.replay) : null };
    }
    at += size;
  }
  return null;
}
