/*
 * GameSource over HTTP: the server's /game endpoint (the dev server, or the
 * published site's Worker), with Range requests for the parts of the packs.
 * With a GameCache, what was downloaded once is kept on the device and
 * later asked for there first.
 */
import type { GameSource } from './engine';
import type { GameCache, Span } from './game-cache';
import { download } from './net';

/* A request reads at most this many parts and this many part bytes, so the
   Worker stays under the 50 subrequests a free invocation allows (each part
   is one read of the site's files) and under its memory limit while it holds them. */
const MAX_PARTS_PER_REQUEST = 12;
const MAX_PART_BYTES_PER_REQUEST = 48 * 1024 * 1024;
/* before the server reports its part size: a conservative request size */
const MAX_UNKNOWN_BYTES = 4 * 1024 * 1024;
/* requests of one read at the same time */
const PARALLEL_RANGE_REQUESTS = 4;

/** Bytes of a file from `start`, and the file's size. */
interface Answer {
  start: number;
  bytes: Uint8Array;
  size: number;
}

function url(base: string, path: string): string {
  return `${base}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/* The ranges sorted, and merged where they touch or overlap. */
function merged(ranges: Span[]): Span[] {
  const out: Span[] = [];
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

/* The parts of [start, end) no span covers; the spans are in order of their start. */
function gaps([start, end]: Span, spans: Span[]): Span[] {
  const out: Span[] = [];
  let at = start;
  for (const [from, to] of spans) {
    if (from >= end) break;
    if (to <= at) continue;
    if (from > at) out.push([at, from]);
    at = to;
  }
  if (at < end) out.push([at, end]);
  return out;
}

export class HttpSource implements GameSource {
  readonly base: string;
  private readonly cache: GameCache | null;
  /** The server's name for this version of the files (may be empty). */
  private readonly version: string;
  /** The size of a stored part, as the server reports it (0 until it has). */
  private partBytes = 0;
  /** Bytes received from the network, over all requests. */
  received = 0;
  requests = 0;
  /** Files the player gave (uploads.ts); null: ask the server. */
  given: (path: string) => Uint8Array | null = () => null;
  /** Bytes answered from the device's copy (with a GameCache). */
  cached = 0;

  constructor(base = '/game', cache: GameCache | null = null, version = '') {
    this.base = base;
    this.cache = cache;
    this.version = version;
  }

  /**
   * A network URL: the version is in the query, so the browser's own cache
   * never answers with bytes of another version of the file. The device
   * cache still keeps the bytes under the plain path.
   */
  private netUrl(path: string): string {
    const link = url(this.base, path);
    return this.version ? `${link}?v=${encodeURIComponent(this.version)}` : link;
  }

  async file(path: string): Promise<Uint8Array> {
    const given = this.given(path);
    if (given) return given;
    const kept = await this.cache?.file(path);
    if (kept) {
      this.cached += kept.length;
      return kept;
    }
    const bytes = await this.fetchFile(path);
    await this.cache?.putFile(path, bytes);
    return bytes;
  }

  async range(path: string, start: number, end: number): Promise<{ bytes: Uint8Array; size: number }> {
    const { size, bytes } = await this.read(path, [[start, end]]);
    return { bytes: bytes[0], size };
  }

  async ranges(path: string, ranges: Span[]): Promise<Uint8Array[]> {
    return (await this.read(path, ranges)).bytes;
  }

  /**
   * The bytes of each range [start, end) of a file, and the file's size.
   * What the device's copy keeps is taken from there; the rest is fetched
   * and kept. The requests are grouped so each one reads at most so many
   * parts: a free Worker invocation allows 50 subrequests, and every part
   * the Worker reads is one.
   */
  private async read(path: string, asked: Span[]): Promise<{ size: number; bytes: Uint8Array[] }> {
    const cache = this.cache;
    let size = cache ? await cache.size(path) : null;
    /* what is past the end is not asked for, once the size is known: a range ends there, shorter */
    const within = (list: Span[]): Span[] => (size === null ? list : list.map(([start, end]): Span => [Math.min(start, size!), Math.min(end, size!)]));
    let ranges = within(asked);
    const kept = cache ? await cache.spans(path) : [];
    const fetch = merged(ranges.flatMap((r) => gaps(r, kept)));
    const answers: Answer[] = [];
    /* the file's size comes with the first answer about it */
    if (fetch.length || size === null) {
      answers.push(...(await this.fetchAll(path, fetch.length ? fetch : [ranges[0]])));
      size = answers[0].size;
      ranges = within(ranges);
      if (cache) {
        await cache.putSize(path, size);
        await cache.putRanges(path, answers);
      }
    }
    /* each range out of what was just fetched and the device's copy of the rest */
    const whole = (start: number, end: number) => answers.find((a) => a.start <= start && a.start + a.bytes.length >= end);
    const stored = new Map<number, Uint8Array>();
    if (cache) {
      const rest = ranges.filter(([start, end]) => !whole(start, end));
      const starts = kept.filter(([from, to]) => rest.some(([start, end]) => from < end && to > start)).map(([from]) => from);
      for (const [start, bytes] of await cache.load(path, starts)) stored.set(start, bytes);
    }
    const out: Uint8Array[] = [];
    for (const [start, end] of ranges) {
      const answer = whole(start, end);
      if (answer) {
        out.push(answer.bytes.subarray(start - answer.start, end - answer.start));
        continue;
      }
      const bytes = new Uint8Array(end - start);
      const filled: Span[] = [];
      const fill = (from: number, piece: Uint8Array): number => {
        const a = Math.max(start, from);
        const b = Math.min(end, from + piece.length);
        if (a >= b) return 0;
        bytes.set(piece.subarray(a - from, b - from), a - start);
        filled.push([a, b]);
        return b - a;
      };
      for (const [from, piece] of stored) this.cached += fill(from, piece);
      for (const a of answers) fill(a.start, a.bytes);
      /* the device's copy went meanwhile (another tab, the browser): fetch it after all */
      for (const gap of gaps([start, end], merged(filled))) {
        for (const a of await this.fetchAll(path, [gap])) fill(a.start, a.bytes);
      }
      if (gaps([start, end], merged(filled)).length) throw new Error(`${path}: range ${start}-${end} is not available`);
      out.push(bytes);
    }
    return { size, bytes: out };
  }

  /** The spans from the network, grouped into requests, a few at a time. */
  private async fetchAll(path: string, spans: Span[]): Promise<Answer[]> {
    const groups = this.group(spans);
    const got: Answer[][] = new Array(groups.length);
    let next = 0;
    const worker = async () => {
      while (next < groups.length) {
        const i = next++;
        const group = groups[i];
        got[i] = group.length === 1 ? [await this.fetchRange(path, group[0][0], group[0][1])] : await this.fetchRanges(path, group);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL_RANGE_REQUESTS, groups.length) }, worker));
    return got.flat();
  }

  /**
   * The spans grouped for the network: each span is cut at part boundaries
   * so it covers at most MAX_PARTS_PER_REQUEST parts, and spans are packed
   * together while that total holds. Before the server has told us its
   * part size, a conservative byte cap keeps a request small.
   */
  private group(spans: Span[]): Span[][] {
    const partBytes = this.partBytes;
    /* how many parts one request may read: fewer when the parts are big,
       so the Worker holds at most MAX_PART_BYTES_PER_REQUEST of them */
    const partLimit = partBytes ? Math.max(1, Math.min(MAX_PARTS_PER_REQUEST, Math.floor(MAX_PART_BYTES_PER_REQUEST / partBytes))) : 0;
    const groups: Span[][] = [];
    let group: Span[] = [];
    let used = 0;
    const flush = () => {
      if (group.length) groups.push(group);
      group = [];
      used = 0;
    };
    for (const [start, end] of spans) {
      if (!partBytes) {
        for (let at = start; at < end; ) {
          const to = Math.min(end, at + MAX_UNKNOWN_BYTES);
          if (group.length && used + (to - at) > MAX_UNKNOWN_BYTES) flush();
          group.push([at, to]);
          used += to - at;
          at = to;
        }
        continue;
      }
      let at = start;
      while (at < end) {
        const part = Math.floor(at / partBytes);
        const to = Math.min(end, (part + partLimit) * partBytes);
        const parts = Math.floor((to - 1) / partBytes) - part + 1;
        if (group.length && used + parts > partLimit) flush();
        group.push([at, to]);
        used += parts;
        at = to;
      }
    }
    flush();
    return groups;
  }

  /* ---- the network ---- */

  /** The part size the server reports, once it has. */
  private learnPartBytes(response: Response): void {
    const value = Number(response.headers.get('x-wasmtm-part-bytes'));
    if (value > 0) this.partBytes = value;
  }

  private async fetchFile(path: string): Promise<Uint8Array> {
    const { body: bytes } = await download(this.netUrl(path), path);
    this.received += bytes.length;
    this.requests++;
    return bytes;
  }

  /** One range [start, end) of a file. */
  private async fetchRange(path: string, start: number, end: number): Promise<Answer> {
    const { response, body } = await download(this.netUrl(path), `${path} [${start}, ${end})`, { Range: `bytes=${start}-${end - 1}` });
    this.learnPartBytes(response);
    this.requests++;
    this.received += body.length;
    if (response.status === 206) {
      const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') ?? '');
      if (!m) throw new Error(`${path}: no total size in Content-Range`);
      return { start: Number(m[1]), bytes: body, size: Number(m[3]) };
    }
    /* the server ignored the range and sent the whole file */
    return { start: 0, bytes: body, size: body.length };
  }

  /**
   * Several ranges in one request (Range: bytes=a-b,c-d,...). Handles a
   * multipart/byteranges answer, a single range, or the whole file.
   */
  private async fetchRanges(path: string, ranges: Span[]): Promise<Answer[]> {
    const header = `bytes=${ranges.map(([s, e]) => `${s}-${e - 1}`).join(',')}`;
    const { response, body } = await download(this.netUrl(path), path, { Range: header });
    this.learnPartBytes(response);
    this.requests++;
    this.received += body.length;
    const type = response.headers.get('content-type') ?? '';
    let parts: { start: number; bytes: Uint8Array }[];
    let size: number;
    if (response.status === 200) {
      parts = [{ start: 0, bytes: body }];
      size = body.length;
    } else if (type.startsWith('multipart/byteranges')) {
      const parsed = parseMultipart(body, /boundary=("?)([^";]+)\1/.exec(type)?.[2] ?? '');
      parts = parsed.parts;
      size = parsed.size;
    } else {
      const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range') ?? '');
      if (!m) throw new Error(`${path}: no Content-Range`);
      parts = [{ start: Number(m[1]), bytes: body }];
      size = Number(m[3]);
    }
    return ranges.map(([start, end]) => {
      const part = parts.find((p) => p.start <= start && p.start + p.bytes.length >= end);
      if (!part) throw new Error(`${path}: range ${start}-${end} missing from the answer`);
      return { start, bytes: part.bytes.subarray(start - part.start, end - part.start), size };
    });
  }
}

/* The parts of a multipart/byteranges body, by their Content-Range, and the
   file's size. */
function parseMultipart(body: Uint8Array, boundary: string): { parts: { start: number; bytes: Uint8Array }[]; size: number } {
  if (!boundary) throw new Error('multipart answer without a boundary');
  const decoder = new TextDecoder('latin1');
  const parts: { start: number; bytes: Uint8Array }[] = [];
  let size = -1;
  const delimiter = `--${boundary}`;
  let pos = 0;
  for (;;) {
    /* find the next delimiter line */
    const head = decoder.decode(body.subarray(pos, Math.min(body.length, pos + 1024)));
    const at = head.indexOf(delimiter);
    if (at < 0) throw new Error('multipart: delimiter not found');
    pos += at + delimiter.length;
    if (body[pos] === 0x2d && body[pos + 1] === 0x2d) break; // closing "--"
    const headers = decoder.decode(body.subarray(pos, Math.min(body.length, pos + 1024)));
    const end = headers.indexOf('\r\n\r\n');
    if (end < 0) throw new Error('multipart: unterminated part headers');
    const m = /content-range:\s*bytes (\d+)-(\d+)\/(\d+)/i.exec(headers.slice(0, end));
    if (!m) throw new Error('multipart: part without Content-Range');
    const start = Number(m[1]);
    const length = Number(m[2]) - start + 1;
    size = Number(m[3]);
    pos += end + 4;
    parts.push({ start, bytes: body.subarray(pos, pos + length) });
    pos += length;
  }
  return { parts, size };
}
