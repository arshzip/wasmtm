// The block library as the page downloads it: each pack file deflated on its
// own (WTBLOCKZ), so that a range of files costs its deflated bytes and every
// browser unpacks it (DecompressionStream 'deflate-raw'; packages/web/src/deflated-packs.ts).
//
//   "WTBLOCKZ"  u32 head bytes (H)  u32 size of the plain pack  u32 entries (N)
//   N × { u32 plain start, u32 plain length, u32 deflated start, u32 deflated length }
//   the plain pack's first H bytes (its WTBLOCK1 header and file list), as they are
//   the deflated files, one after another
//
// Starts are from the start of each file (plain pack, this file). The entries
// are in order of their plain start and do not overlap; together with the head
// they cover every byte of the plain pack anyone reads.
import zlib from 'node:zlib';

const u32 = (b, at) => b.readUInt32LE(at);

/** The files of a WTBLOCK1 pack: [plain start, plain length], in order, one per distinct span. */
function spans(pack) {
  if (pack.subarray(0, 8).toString('latin1') !== 'WTBLOCK1') throw new Error('not a library pack (WTBLOCK1)');
  const start = u32(pack, 8);
  let at = 12;
  const folders = u32(pack, at);
  at += 4;
  for (let i = 0; i < folders; i++) at += 4 + 2 + pack.readUInt16LE(at + 4);
  const count = u32(pack, at);
  at += 4;
  const out = new Map();
  for (let i = 0; i < count; i++) {
    at += 4;
    at += 2 + pack.readUInt16LE(at);
    at += 4;
    const size = u32(pack, at);
    const offset = u32(pack, at + 4);
    at += 8;
    if (size) out.set(`${offset}:${size}`, [start + offset, size]);
  }
  if (at !== start) throw new Error(`the file list ends at ${at}, the data starts at ${start}`);
  const list = [...out.values()].sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < list.length; i++) {
    if (list[i][0] < list[i - 1][0] + list[i - 1][1]) throw new Error(`files overlap at ${list[i][0]}`);
  }
  return { head: start, list };
}

/** A WTBLOCK1 pack as WTBLOCKZ. */
export function deflatePack(pack, level = 9) {
  const { head, list } = spans(pack);
  return wtblockz(pack, head, list, level);
}

function wtblockz(pack, head, list, level) {
  const table = Buffer.alloc(20 + 16 * list.length);
  table.write('WTBLOCKZ', 0, 'latin1');
  table.writeUInt32LE(head, 8);
  table.writeUInt32LE(pack.length, 12);
  table.writeUInt32LE(list.length, 16);
  const pieces = [table, pack.subarray(0, head)];
  let at = table.length + head;
  list.forEach(([start, length], i) => {
    const deflated = zlib.deflateRawSync(pack.subarray(start, start + length), { level });
    table.writeUInt32LE(start, 20 + i * 16);
    table.writeUInt32LE(length, 24 + i * 16);
    table.writeUInt32LE(at, 28 + i * 16);
    table.writeUInt32LE(deflated.length, 32 + i * 16);
    pieces.push(deflated);
    at += deflated.length;
  });
  return Buffer.concat(pieces);
}
