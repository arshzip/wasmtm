/*
 * The block library's packs as they are downloaded (WTBLOCKZ,
 * tools/blocks/deflate.mjs): each pack file deflated on its own. The engine
 * still asks for plain bytes [start, end) of Packs/<name>.pak; this asks the
 * source underneath for the deflated files that hold them, unpacks them
 * (DecompressionStream 'deflate-raw', in every browser) and cuts the range out.
 * Packs not in that form, and every other file, pass through as they are.
 */
import type { GameSource } from './engine';

type Span = [number, number];

/* the start of a pack, asked for first: its table and head are usually within it */
const FIRST_BYTES = 256 * 1024;

interface Table {
  /** The plain pack's size. */
  size: number;
  /** Its first bytes (header and file list), kept as they are. */
  head: Uint8Array;
  /** Per file: plain start, plain length, deflated start, deflated length. */
  files: Uint32Array;
}

const isPack = (path: string) => /^Packs\/[^/]+\.pak$/i.test(path);

async function inflate(bytes: Uint8Array, length: number): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const out = new Uint8Array(await new Response(stream).arrayBuffer());
  if (out.length !== length) throw new Error(`a library file unpacked to ${out.length} bytes, not ${length}`);
  return out;
}

export class DeflatedPacks implements GameSource {
  /* per pack: its table, or null when it is not deflated */
  private readonly tables = new Map<string, Promise<Table | null>>();

  private readonly source: GameSource;

  constructor(source: GameSource) {
    this.source = source;
  }

  async file(path: string): Promise<Uint8Array> {
    const table = isPack(path) ? await this.table(path) : null;
    if (!table) return this.source.file(path);
    return (await this.plain(path, table, [[0, table.size]]))[0];
  }

  private async read(path: string, list: Span[]): Promise<Uint8Array[]> {
    return this.source.ranges ? this.source.ranges(path, list) : Promise.all(list.map(async ([s, e]) => (await this.source.range(path, s, e)).bytes));
  }

  private table(path: string): Promise<Table | null> {
    let table = this.tables.get(path);
    if (!table) {
      table = this.readTable(path);
      table.catch(() => this.tables.delete(path));
      this.tables.set(path, table);
    }
    return table;
  }

  private async readTable(path: string): Promise<Table | null> {
    const first = await this.source.range(path, 0, FIRST_BYTES);
    let bytes = first.bytes;
    if (bytes.length < 20 || new TextDecoder('latin1').decode(bytes.subarray(0, 8)) !== 'WTBLOCKZ') return null;
    const view = () => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const headBytes = view().getUint32(8, true);
    const size = view().getUint32(12, true);
    const count = view().getUint32(16, true);
    const headAt = 20 + count * 16;
    const end = headAt + headBytes;
    if (bytes.length < end) {
      const rest = (await this.read(path, [[bytes.length, end]]))[0];
      const whole = new Uint8Array(end);
      whole.set(bytes);
      whole.set(rest, bytes.length);
      bytes = whole;
    }
    const files = new Uint32Array(count * 4);
    const v = view();
    for (let i = 0; i < files.length; i++) files[i] = v.getUint32(20 + i * 4, true);
    return { size, head: bytes.slice(headAt, end), files };
  }

  async range(path: string, start: number, end: number): Promise<{ bytes: Uint8Array; size: number }> {
    const table = isPack(path) ? await this.table(path) : null;
    if (!table) return this.source.range(path, start, end);
    return { bytes: (await this.plain(path, table, [[start, end]]))[0], size: table.size };
  }

  async ranges(path: string, list: Span[]): Promise<Uint8Array[]> {
    const table = isPack(path) ? await this.table(path) : null;
    if (!table) return this.read(path, list);
    return this.plain(path, table, list);
  }

  /* the plain bytes of each range: the head as kept, the rest from the files that hold it */
  private async plain(path: string, table: Table, list: Span[]): Promise<Uint8Array[]> {
    const { files, head } = table;
    const count = files.length / 4;
    /* the first file ending after `at` */
    const firstAfter = (at: number) => {
      let lo = 0;
      let hi = count;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (files[mid * 4] + files[mid * 4 + 1] <= at) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    const wanted = new Set<number>();
    for (const [start, end] of list) {
      for (let i = firstAfter(Math.max(start, head.length)); i < count && files[i * 4] < end; i++) wanted.add(i);
    }
    const order = [...wanted].sort((a, b) => a - b);
    /* the deflated files in as few spans as they sit */
    const spans: Span[] = [];
    for (const i of order) {
      const from = files[i * 4 + 2];
      const to = from + files[i * 4 + 3];
      const last = spans[spans.length - 1];
      if (last && last[1] === from) last[1] = to;
      else spans.push([from, to]);
    }
    const got = spans.length ? await this.read(path, spans) : [];
    const plain = new Map<number, Uint8Array>();
    let s = 0;
    await Promise.all(
      order.map((i) => {
        const from = files[i * 4 + 2];
        while (from >= spans[s][1]) s++;
        const bytes = got[s].subarray(from - spans[s][0], from - spans[s][0] + files[i * 4 + 3]);
        return inflate(bytes, files[i * 4 + 1]).then((out) => plain.set(i, out));
      }),
    );
    return list.map(([start, end]) => {
      const out = new Uint8Array(Math.max(0, Math.min(end, table.size) - start));
      let covered = 0;
      const put = (from: number, piece: Uint8Array) => {
        const a = Math.max(start, from);
        const b = Math.min(start + out.length, from + piece.length);
        if (a >= b) return;
        out.set(piece.subarray(a - from, b - from), a - start);
        covered += b - a;
      };
      put(0, head);
      for (let i = firstAfter(Math.max(start, head.length)); i < count && files[i * 4] < end; i++) put(files[i * 4], plain.get(i)!);
      if (covered !== out.length) throw new Error(`${path}: bytes ${start}-${end} are in no library file`);
      return out;
    });
  }
}
