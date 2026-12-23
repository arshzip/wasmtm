// The maps as the repository keeps them (tracks/), from which the kits are
// made (tools/maps/kits.mjs): each map's file, without its thumbnail (a picture
// of the original's look), and its author's run.
//
//   tracks/<name>.Challenge.Gbx   the map file, its thumbnail left out
//   tracks/<name>.run.br          Brotli of: u32 head length, the head (JSON:
//                                 the kit's header, time and scenes), then the
//                                 run's inputs (kit.ts pack: differences, apart)
//
// The kit's name is the map's (look/maps.ts kitFile): a01 for A01-Race.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const tracksDir = path.join(root, 'tracks');

/* the header chunk that holds the thumbnail (and the comments) */
const THUMBNAIL_CHUNK = 0x03043007;

/** A map file without its thumbnail: the same file, its thumbnail 0 bytes long. */
export function withoutThumbnail(file) {
  const b = Buffer.from(file);
  if (b.toString('latin1', 0, 3) !== 'GBX' || b.readUInt16LE(3) !== 6) throw new Error('not a version 6 GBX file');
  const sizeAt = 13;
  const count = b.readUInt32LE(17);
  let at = 21 + count * 8;
  for (let i = 0; i < count; i++) {
    const id = b.readUInt32LE(21 + i * 8);
    const raw = b.readUInt32LE(25 + i * 8);
    const size = raw & 0x7fffffff;
    if (id === THUMBNAIL_CHUNK) {
      /* u32 version, u32 thumbnail size, "<Thumbnail.jpg>", the picture, "</Thumbnail.jpg>", ... */
      const thumb = b.readUInt32LE(at + 4);
      if (b.toString('latin1', at + 8, at + 23) !== '<Thumbnail.jpg>') throw new Error('an unknown thumbnail chunk');
      const out = Buffer.concat([b.subarray(0, at + 4), Buffer.alloc(4), b.subarray(at + 8, at + 23), b.subarray(at + 23 + thumb)]);
      out.writeUInt32LE(((raw & 0x80000000) | (size - thumb)) >>> 0, 25 + i * 8);
      out.writeUInt32LE(b.readUInt32LE(sizeAt) - thumb, sizeAt);
      return out;
    }
    at += size;
  }
  return b;
}

/* kit.ts pack/unpack of the inputs: differences five apart, then all firsts, all seconds... */
function pack(values) {
  const d = new Int32Array(values.length);
  for (let i = 0; i < values.length; i++) d[i] = values[i] - (i >= 5 ? values[i - 5] : 0);
  const n = d.length / 5;
  const out = new Int32Array(d.length);
  for (let i = 0; i < n; i++) for (let k = 0; k < 5; k++) out[k * n + i] = d[i * 5 + k];
  return out;
}
function unpack(values) {
  const n = values.length / 5;
  const out = new Int32Array(values.length);
  for (let i = 0; i < n; i++) for (let k = 0; k < 5; k++) out[i * 5 + k] = values[k * n + i];
  for (let i = 5; i < out.length; i++) out[i] += out[i - 5];
  return out;
}

/** The run file's bytes: head { header, time, scenes? } and the inputs. */
export function writeRun(head, inputs) {
  const json = Buffer.from(JSON.stringify(head));
  const pad = -json.length & 3;
  const data = pack(inputs);
  const out = Buffer.concat([Buffer.alloc(4), json, Buffer.alloc(pad), Buffer.from(data.buffer, data.byteOffset, data.byteLength)]);
  out.writeUInt32LE(json.length, 0);
  const { constants: c } = zlib;
  return zlib.brotliCompressSync(out, { params: { [c.BROTLI_PARAM_QUALITY]: 11, [c.BROTLI_PARAM_SIZE_HINT]: out.length } });
}

export function readRun(packed) {
  const b = zlib.brotliDecompressSync(packed);
  const length = b.readUInt32LE(0);
  const head = JSON.parse(b.toString('utf8', 4, 4 + length));
  const from = (4 + length + 3) & ~3;
  const data = new Int32Array(b.buffer.slice(b.byteOffset + from, b.byteOffset + b.length));
  return { head, inputs: unpack(data) };
}

/** The maps there are: their kits' names. */
export const trackNames = () =>
  fs.existsSync(tracksDir)
    ? fs.readdirSync(tracksDir).filter((f) => f.endsWith('.Challenge.Gbx')).map((f) => f.slice(0, -'.Challenge.Gbx'.length)).sort()
    : [];

export const mapFile = (name) => fs.readFileSync(path.join(tracksDir, `${name}.Challenge.Gbx`));
export const runFile = (name) => readRun(fs.readFileSync(path.join(tracksDir, `${name}.run.br`)));
