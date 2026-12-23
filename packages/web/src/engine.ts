/*
 * The WASM module's handle API, wrapped: opening the packs with only their
 * headers downloaded, loading maps while downloading the pack files they
 * read, and reading files from the packs. Used by the web app and by the
 * Node tests, so both run the same loading code.
 *
 * Partial packs (native/shim/tmuf_web_packs.c): each .pak is first fetched up
 * to the end of its header. A map load that needs a file not downloaded yet
 * fails cleanly and lists the missing byte ranges; they are fetched with HTTP
 * Range requests and the load runs again, until nothing is missing.
 */
import type { MapClips } from './map-cameras';
import { plainName } from './race.ts';

export interface TmufFS {
  mkdir(path: string): void;
  mkdirTree(path: string): void;
  writeFile(path: string, data: Uint8Array): void;
  unlink(path: string): void;
  analyzePath(path: string): { exists: boolean };
}

export interface TmufModule {
  FS: TmufFS;
  HEAPU8: Uint8Array;
  HEAP32: Int32Array;
  HEAPF32: Float32Array;
  HEAPF64: Float64Array;
  _malloc(size: number): number;
  _free(ptr: number): void;
  ccall(name: string, returnType: string | null, argTypes: string[], args: unknown[]): number;
  UTF8ToString(ptr: number): string;
  /* called straight, without ccall's conversions: each tick of every world goes through these */
  _tmuf_web_tick(world: number): void;
  _tmuf_web_run_inputs(world: number, inputs: number, count: number, sum: number): number;
  _tmuf_web_set_input_event(world: number, accelerate: number, brake: number, steer: number, respawn: number, event: number): void;
  _tmuf_web_get_state(world: number, out: number): void;
  _tmuf_web_get_wheels(world: number, out: number): number;
  _tmuf_web_get_audio(world: number, out: number): number;
  _tmuf_web_reset(world: number): void;
}

/** Where the game files come from (the server's /game, or the disk in tests). */
export interface GameSource {
  /** The whole file. */
  file(path: string): Promise<Uint8Array>;
  /** Bytes [start, end) of a file and the file's total size. */
  range(path: string, start: number, end: number): Promise<{ bytes: Uint8Array; size: number }>;
  /** Several ranges [start, end) of a file in one request, in order (optional). */
  ranges?(path: string, ranges: [number, number][]): Promise<Uint8Array[]>;
}

export interface LoadProgress {
  phase: 'download' | 'prepare';
  label: string;
  /** Bytes downloaded so far in this load and the bytes known to be needed. */
  downloaded: number;
  needed: number;
}

export const TRACK_TRIANGLES = 1;
export const TRACK_VISUALS = 4;

/* Every environment's pack: with partial packs only their headers are read up
   front, and a map downloads the parts it needs. */
export const ALL_PACKS = ['Game', 'Resource', 'Stadium', 'Island', 'Bay', 'Coast', 'Alpine', 'Rally', 'Speed'];
/* what the Stadium maps need (the tests load these whole) */
export const STADIUM_PACKS = ['Game', 'Resource', 'Stadium'];
const HEAD_BYTES = 4096;
/* Ranges closer than this are fetched as one request. */
const MERGE_GAP = 64 * 1024;
const PARALLEL_REQUESTS = 6;
/* multi-range requests: at most this many ranges each, and split so that
   large rounds still use several connections */
const MAX_RANGES_PER_REQUEST = 200;
const BATCH_BYTES = 2 * 1024 * 1024;
const MAX_LOAD_ROUNDS = 64;

interface Range {
  pack: number;
  start: number;
  end: number;
}

function mergeRanges(ranges: Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a.pack - b.pack || a.start - b.start);
  const out: Range[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && last.pack === r.pack && r.start <= last.end + MERGE_GAP) {
      last.end = Math.max(last.end, r.end);
    } else {
      out.push({ ...r });
    }
  }
  return out;
}

async function inParallel<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

export class Engine {
  readonly module: TmufModule;
  readonly source: GameSource;
  packs = -1;
  /** Index in the packs set -> pack file name (e.g. "Stadium.pak"). */
  private packFiles: string[] = [];
  private packSizes: number[] = [];
  /** Bytes of the packs downloaded so far, in total. */
  bytesDownloaded = 0;
  /** Runs the last withPackData call needed (1: nothing was missing). */
  lastRounds = 0;
  /** Per round of withPackData: time running fn, files missing, bytes and time fetching them. */
  roundLog: { runMs: number; missing: number; requests: number; bytes: number; fetchMs: number }[] = [];

  constructor(module: TmufModule, source: GameSource) {
    this.module = module;
    this.source = source;
  }

  private call(name: string, ret: string | null, types: string[], args: unknown[]): number {
    return this.module.ccall(name, ret, types, args);
  }

  /** Copies bytes into the module's heap for the duration of fn. */
  withBytes<T>(bytes: Uint8Array, fn: (ptr: number, size: number) => T): T {
    const ptr = this.module._malloc(Math.max(1, bytes.length));
    if (!ptr) throw new Error('out of memory');
    this.module.HEAPU8.set(bytes, ptr);
    try {
      return fn(ptr, bytes.length);
    } finally {
      this.module._free(ptr);
    }
  }

  /** A NUL-terminated string a shim function writes with (out, cap) -> length. */
  readString(name: string, handle: number): string {
    const length = this.call(name, 'number', ['number', 'number', 'number'], [handle, 0, 0]);
    if (length <= 0) return '';
    const ptr = this.module._malloc(length + 1);
    try {
      this.call(name, 'number', ['number', 'number', 'number'], [handle, ptr, length + 1]);
      return this.module.UTF8ToString(ptr);
    } finally {
      this.module._free(ptr);
    }
  }

  /**
   * Downloads packlist.dat and each pack's header, then opens the packs in
   * partial mode. With `whole`, downloads the whole packs instead (the
   * reference behaviour, used by tests to compare).
   */
  async openPacks(onProgress?: (p: LoadProgress) => void, whole = false, names = whole ? STADIUM_PACKS : ALL_PACKS): Promise<void> {
    const PACK_NAMES = names;
    const { module } = this;
    const report = (label: string) =>
      onProgress?.({ phase: 'download', label, downloaded: this.bytesDownloaded, needed: this.bytesDownloaded });
    module.FS.mkdirTree('/packs');
    report('Packs/packlist.dat');
    const packlist = await this.source.file('Packs/packlist.dat');
    module.FS.writeFile('/packs/packlist.dat', packlist);

    const sizes = new Map<string, number>();
    await Promise.all(
      PACK_NAMES.map(async (name) => {
        const path = `Packs/${name}.pak`;
        if (whole) {
          const bytes = await this.source.file(path);
          this.bytesDownloaded += bytes.length;
          sizes.set(name, bytes.length);
          module.FS.writeFile(`/packs/${name}.pak`, bytes);
          report(path);
          return;
        }
        const head = await this.source.range(path, 0, HEAD_BYTES);
        this.bytesDownloaded += head.bytes.length;
        const dataStart = this.withBytes(packlist, (listPtr, listSize) =>
          this.withBytes(head.bytes, (headPtr, headSize) =>
            this.call(
              'tmuf_web_pack_data_start',
              'number',
              ['number', 'number', 'string', 'number', 'number'],
              [listPtr, listSize, name.toLowerCase(), headPtr, headSize],
            ),
          ),
        );
        if (!dataStart) throw new Error(`${path}: cannot read the pack header`);
        let header = head.bytes;
        if (dataStart > header.length) {
          const rest = await this.source.range(path, header.length, dataStart);
          this.bytesDownloaded += rest.bytes.length;
          const joined = new Uint8Array(dataStart);
          joined.set(header);
          joined.set(rest.bytes, header.length);
          header = joined;
        } else {
          header = header.subarray(0, dataStart);
        }
        sizes.set(name, head.size);
        module.FS.writeFile(`/packs/${name}.pak`, header);
        report(path);
      }),
    );

    onProgress?.({ phase: 'prepare', label: 'opening packs', downloaded: this.bytesDownloaded, needed: 0 });
    this.packs = this.call('tmuf_web_open_packs', 'number', ['string'], ['/packs']);
    if (this.packs < 0) throw new Error(`tmuf_web_open_packs failed (${this.packs})`);

    /* The shim's copy is what counts from here; free the FS copies. */
    for (const name of PACK_NAMES) module.FS.writeFile(`/packs/${name}.pak`, new Uint8Array(0));

    const count = this.call('tmuf_web_packs_count', 'number', ['number'], [this.packs]);
    this.packFiles = [];
    this.packSizes = [];
    for (let i = 0; i < count; i++) {
      const lower = module.UTF8ToString(
        this.call('tmuf_web_pack_name', 'number', ['number', 'number'], [this.packs, i]),
      );
      const name = PACK_NAMES.find((n) => n.toLowerCase() === lower);
      if (!name) throw new Error(`unexpected pack ${lower}`);
      this.packFiles.push(`${name}.pak`);
      const size = sizes.get(name) ?? 0;
      this.packSizes.push(size);
      if (!whole) {
        const ok = this.call(
          'tmuf_web_pack_make_partial',
          'number',
          ['number', 'number', 'number'],
          [this.packs, i, size],
        );
        if (!ok) throw new Error(`${name}.pak: cannot switch to partial mode`);
      }
    }
  }

  private takeMissing(): Range[] {
    const { module } = this;
    const count = this.call('tmuf_web_packs_missing_count', 'number', [], []);
    const out: Range[] = [];
    const ptr = module._malloc(4 * 8);
    try {
      for (let i = 0; i < count; i++) {
        if (!this.call('tmuf_web_packs_missing', 'number', ['number', 'number'], [i, ptr])) continue;
        const v = new Float64Array(module.HEAPU8.buffer, ptr, 4);
        out.push({ pack: v[0], start: v[2], end: v[2] + v[3] });
      }
    } finally {
      module._free(ptr);
    }
    this.call('tmuf_web_packs_clear_missing', null, [], []);
    return out;
  }

  /** Downloads ranges of the packs and hands them to the shim. */
  private async provide(ranges: Range[], onProgress?: (p: LoadProgress) => void, label = 'pack data'): Promise<void> {
    const merged = mergeRanges(ranges);
    const needed = merged.reduce((sum, r) => sum + (r.end - r.start), 0);
    let done = 0;
    const startBytes = this.bytesDownloaded;
    onProgress?.({ phase: 'download', label, downloaded: 0, needed });
    const deliver = (r: Range, bytes: Uint8Array) => {
      if (bytes.length !== r.end - r.start) {
        throw new Error(`${this.packFiles[r.pack]}: got ${bytes.length} of ${r.end - r.start} bytes`);
      }
      this.withBytes(bytes, (ptr, size) =>
        this.call(
          'tmuf_web_pack_provide',
          'number',
          ['number', 'number', 'number', 'number', 'number'],
          [this.packs, r.pack, r.start, ptr, size],
        ),
      );
      done += bytes.length;
      this.bytesDownloaded = startBytes + done;
      onProgress?.({ phase: 'download', label, downloaded: done, needed });
    };
    const source = this.source;
    if (source.ranges) {
      /* several ranges per request (multipart/byteranges): a few requests per round */
      const batches: Range[][] = [];
      for (let p = 0; p < this.packFiles.length; p++) {
        const list = merged.filter((r) => r.pack === p);
        if (!list.length) continue;
        const bytes = list.reduce((sum, r) => sum + r.end - r.start, 0);
        const count = Math.min(
          list.length,
          Math.max(Math.ceil(list.length / MAX_RANGES_PER_REQUEST), Math.min(PARALLEL_REQUESTS, Math.ceil(bytes / BATCH_BYTES))),
        );
        for (let b = 0; b < count; b++) {
          batches.push(list.slice(Math.floor((b * list.length) / count), Math.floor(((b + 1) * list.length) / count)));
        }
      }
      await inParallel(batches, PARALLEL_REQUESTS, async (batch) => {
        const parts = await source.ranges!(
          `Packs/${this.packFiles[batch[0].pack]}`,
          batch.map((r) => [r.start, r.end] as [number, number]),
        );
        batch.forEach((r, i) => deliver(r, parts[i]));
      });
      return;
    }
    await inParallel(merged, PARALLEL_REQUESTS, async (r) => {
      const { bytes } = await source.range(`Packs/${this.packFiles[r.pack]}`, r.start, r.end);
      deliver(r, bytes);
    });
  }

  /**
   * Runs fn until it no longer reads a pack file that is not downloaded,
   * downloading what each run reports missing. Returns fn's last result.
   */
  async withPackData<T>(fn: () => T, onProgress?: (p: LoadProgress) => void, label?: string): Promise<T> {
    this.takeMissing();
    this.roundLog = [];
    for (let round = 0; round < MAX_LOAD_ROUNDS; round++) {
      const t0 = performance.now();
      const result = fn();
      const runMs = performance.now() - t0;
      this.lastRounds = round + 1;
      const missing = this.takeMissing();
      const merged = mergeRanges(missing);
      this.roundLog.push({
        runMs,
        missing: missing.length,
        requests: merged.length,
        bytes: merged.reduce((sum, r) => sum + r.end - r.start, 0),
        fetchMs: 0,
      });
      if (missing.length === 0) return result;
      const t1 = performance.now();
      await this.provide(missing, onProgress, label);
      this.roundLog[this.roundLog.length - 1].fetchMs = performance.now() - t1;
      this.releaseResult?.(result);
    }
    throw new Error('pack data still missing after many rounds');
  }

  /** Set by callers whose fn allocates (e.g. a track handle to free on retry). */
  private releaseResult?: (result: unknown) => void;

  /** Loads a map, downloading the pack files it reads. Returns the track handle. */
  async loadMap(mapBytes: Uint8Array, flags: number, onProgress?: (p: LoadProgress) => void): Promise<number> {
    this.releaseResult = (track) => {
      if (typeof track === 'number' && track >= 0) {
        this.call('tmuf_web_free_track', null, ['number'], [track]);
      }
    };
    try {
      const track = await this.withPackData(
        () =>
          this.withBytes(mapBytes, (ptr, size) =>
            this.call(
              'tmuf_web_load_map',
              'number',
              ['number', 'number', 'number', 'number'],
              [this.packs, ptr, size, flags],
            ),
          ),
        onProgress,
        'map data',
      );
      if (track < 0) throw new Error(`tmuf_web_load_map failed (${track})`);
      return track;
    } finally {
      this.releaseResult = undefined;
    }
  }

  /** A file inside the packs, or null. Downloads it first if needed. */
  async readPackFile(path: string, onProgress?: (p: LoadProgress) => void): Promise<Uint8Array | null> {
    const { module } = this;
    this.releaseResult = (ptr) => {
      if (typeof ptr === 'number' && ptr) this.call('tmuf_web_free', null, ['number'], [ptr]);
    };
    const sizePtr = module._malloc(4);
    try {
      const dataPtr = await this.withPackData(
        () =>
          this.call(
            'tmuf_web_read_pack_file',
            'number',
            ['number', 'string', 'number'],
            [this.packs, path, sizePtr],
          ),
        onProgress,
        path,
      );
      if (!dataPtr) return null;
      const size = module.HEAP32[sizePtr >> 2];
      const bytes = new Uint8Array(size);
      bytes.set(module.HEAPU8.subarray(dataPtr, dataPtr + size));
      this.call('tmuf_web_free', null, ['number'], [dataPtr]);
      return bytes;
    } finally {
      this.releaseResult = undefined;
      module._free(sizePtr);
    }
  }

  /**
   * Several files inside the packs: downloads every missing one in one go,
   * then reads them. Missing files are absent from the result.
   */
  async readPackFiles(paths: string[], onProgress?: (p: LoadProgress) => void): Promise<Map<string, Uint8Array>> {
    const { module } = this;
    const sizePtr = module._malloc(4);
    const out = new Map<string, Uint8Array>();
    try {
      await this.withPackData(
        () => {
          for (const path of paths) {
            if (out.has(path)) continue;
            const ptr = this.call('tmuf_web_read_pack_file', 'number', ['number', 'string', 'number'], [this.packs, path, sizePtr]);
            if (!ptr) continue;
            const size = module.HEAP32[sizePtr >> 2];
            out.set(path, module.HEAPU8.slice(ptr, ptr + size));
            this.call('tmuf_web_free', null, ['number'], [ptr]);
          }
          return 0;
        },
        onProgress,
        'textures',
      );
    } finally {
      module._free(sizePtr);
    }
    return out;
  }

  /** The visual blob of a track loaded with TRACK_VISUALS. */
  visualBlob(track: number): Uint8Array {
    const size = this.call('tmuf_web_visuals_size', 'number', ['number'], [track]);
    if (size <= 0) throw new Error('tmuf_web_visuals_size returned no visual data');
    const ptr = this.module._malloc(size);
    if (!ptr) throw new Error('out of memory for visual data');
    try {
      this.call('tmuf_web_write_visuals', null, ['number', 'number'], [track, ptr]);
      return this.module.HEAPU8.slice(ptr, ptr + size);
    } finally {
      this.module._free(ptr);
    }
  }

  /**
   * The library resolves textures outside the packs to files under
   * <packs>/../GameData, but only when those files exist. Empty placeholders
   * in the virtual FS let it record their paths; the app then downloads the
   * real files it needs. `files` are paths relative to GameData.
   */
  installGameDataStubs(files: string[]): void {
    const { FS } = this.module;
    FS.mkdirTree('/GameData');
    const dirs = new Set<string>();
    for (const relative of files) {
      if (!/\.(dds|tga|png|jpe?g|bmp|wav|ogg)$/i.test(relative)) continue;
      const target = `/GameData/${relative}`;
      const slash = target.lastIndexOf('/');
      const dir = target.slice(0, slash);
      if (!dirs.has(dir)) {
        FS.mkdirTree(dir);
        dirs.add(dir);
      }
      FS.writeFile(target, new Uint8Array(0));
    }
  }

  /** A path the library reports (pack path, or /GameData/... on disk) as a source path. */
  static diskPath(file: string): string | null {
    const normal = file.replace(/\\/g, '/');
    const at = normal.indexOf('/GameData/');
    if (at >= 0) return normal.slice(at + 1);
    if (normal.startsWith('GameData/')) return normal;
    return null;
  }

  /** The light at the map's mood (see tmuf_web_lighting), or null without weather. */
  async lighting(track: number): Promise<Lighting | null> {
    const list = this.readString('tmuf_web_weather_files', track);
    const pictures: Record<string, string> = {};
    for (const line of list.split('\n')) {
      const [key, file, where] = line.split('\t');
      if (key === 'panorama' || key === 'ceiling') {
        if (file) pictures[key] = file;
        continue;
      }
      if (where !== 'disk' || !file) continue;
      const relative = Engine.diskPath(file);
      if (!relative) continue;
      try {
        this.module.FS.writeFile(`/${relative}`, await this.source.file(relative));
      } catch (error) {
        console.warn(`weather picture ${relative}: ${(error as Error).message}`);
      }
    }
    const ptr = this.module._malloc(48 * 4);
    try {
      const ok = await this.withPackData(() =>
        this.call('tmuf_web_lighting', 'number', ['number', 'number', 'number'], [this.packs, track, ptr]),
      );
      if (!ok) return null;
      const f = Array.from(this.module.HEAPF32.subarray(ptr >> 2, (ptr >> 2) + 48));
      const rgb = (o: number): [number, number, number] => [f[o], f[o + 1], f[o + 2]];
      const sky: [number, number, number][] = [];
      if (f[23] > 0) for (let k = 0; k < 8; k++) sky.push(rgb(24 + k * 3));
      return {
        direction: rgb(0),
        light: rgb(3),
        ambient: rgb(6),
        doubleSided: rgb(9),
        fog: { color: rgb(12), start: f[15], end: f[16], density: f[17] },
        isMoon: f[18] !== 0,
        isNight: f[19] !== 0,
        dayTime: f[20],
        specular: { intensity: f[21], power: f[22] },
        sky,
        panorama: pictures.panorama ?? null,
        ceiling: pictures.ceiling ?? null,
      };
    } finally {
      this.module._free(ptr);
    }
  }

  trackInfo(track: number): TrackInfo {
    return JSON.parse(this.readString('tmuf_web_track_info', track)) as TrackInfo;
  }

  /** The map's in-game MediaTracker clips, for the cameras they change to (map-cameras.ts); null if this build cannot say. */
  clips(track: number): MapClips | null {
    try {
      return JSON.parse(this.readString('tmuf_web_track_clips', track)) as MapClips;
    } catch {
      return null;
    }
  }

  /** Where the car's wheels are, in its frame, and their radius. */
  wheelPlaces(track: number): [number, number, number, number][] {
    const at = this.module._malloc(17 * 4);
    const count = this.call('tmuf_web_wheel_places', 'number', ['number', 'number'], [track, at]);
    const p = Array.from(this.module.HEAPF32.subarray(at >> 2, (at >> 2) + 17));
    this.module._free(at);
    return Array.from({ length: count }, (_, i) => p.slice(1 + i * 4, 5 + i * 4) as [number, number, number, number]);
  }

  /** A map file's header: medal times, author, laps (tmuf_web_map_header); null if not a map. */
  mapHeader(mapBytes: Uint8Array): Record<string, unknown> | null {
    return this.withBytes(mapBytes, (ptr, size) => {
      const length = this.call('tmuf_web_map_header', 'number', ['number', 'number', 'number', 'number'], [ptr, size, 0, 0]);
      if (length < 0) return null;
      const out = this.module._malloc(length + 1);
      try {
        this.call('tmuf_web_map_header', 'number', ['number', 'number', 'number', 'number'], [ptr, size, out, length + 1]);
        const header = JSON.parse(this.module.UTF8ToString(out)) as Record<string, unknown>;
        if (typeof header.name === 'string') header.name = plainName(header.name);
        return header;
      } finally {
        this.module._free(out);
      }
    });
  }

  /** A map file's thumbnail as a JPEG (rows bottom first), or null. */
  mapThumbnail(mapBytes: Uint8Array): Uint8Array | null {
    return this.withBytes(mapBytes, (ptr, size) => {
      const length = this.call('tmuf_web_map_thumbnail', 'number', ['number', 'number', 'number', 'number'], [ptr, size, 0, 0]);
      if (length <= 0) return null;
      const out = this.module._malloc(length);
      try {
        this.call('tmuf_web_map_thumbnail', 'number', ['number', 'number', 'number', 'number'], [ptr, size, out, length]);
        return this.module.HEAPU8.slice(out, out + length);
      } finally {
        this.module._free(out);
      }
    });
  }

  freeTrack(track: number): void {
    this.call('tmuf_web_free_track', null, ['number'], [track]);
  }
}

export interface TrackInfo {
  name: string;
  environment: string;
  decoration: string;
  vehicle: string;
  checkpoints: number;
  laps: number;
}

export interface Lighting {
  /** Direction the directional light travels (world). */
  direction: [number, number, number];
  light: [number, number, number];
  ambient: [number, number, number];
  doubleSided: [number, number, number];
  fog: { color: [number, number, number]; start: number; end: number; density: number };
  isMoon: boolean;
  isNight: boolean;
  dayTime: number;
  specular: { intensity: number; power: number };
  /** The sky picture's column at the day time, v = 0 .. 7/8 (empty: none). */
  sky: [number, number, number][];
  /** The mood's 360-degree sky picture and its ceiling (environments without a sky gradient). */
  panorama: string | null;
  ceiling: string | null;
}
