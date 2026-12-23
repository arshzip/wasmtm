// Packs each build/blocks/<pack>.blk as it travels (Brotli) into blocks/<pack>.blk.br.
//   node tools/blocks/pack.mjs [QUALITY]   (9 by default; 11 is a little smaller, many times slower)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const from = path.join(root, 'build', 'blocks');
const to = path.join(root, 'blocks');
fs.mkdirSync(to, { recursive: true });
const quality = Number(process.argv[2] ?? 9);
const { constants: c } = zlib;
for (const name of fs.readdirSync(from).filter((f) => f.endsWith('.blk')).sort()) {
  const bytes = fs.readFileSync(path.join(from, name));
  const packed = zlib.brotliCompressSync(bytes, { params: { [c.BROTLI_PARAM_QUALITY]: quality, [c.BROTLI_PARAM_LGWIN]: 24, [c.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
  fs.writeFileSync(path.join(to, `${name}.br`), packed);
  console.log(`blocks/${name}.br: ${(bytes.length / 1e6).toFixed(1)} MB, packed ${(packed.length / 1e6).toFixed(1)} MB`);
}
