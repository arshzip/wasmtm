// The block library (blocks/<pack>.blk.br, tools/blocks/extract.c) as the page
// opens it: packs named as the game's (Stadium.pak, ...) and a packlist.dat
// that lists them (native/shim/tmuf_web_blocks.c reads both).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

import { deflatePack } from './deflate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/* the packs as the page opens them (engine.ts ALL_PACKS) */
export const PACK_NAMES = ['Game', 'Resource', 'Stadium', 'Island', 'Bay', 'Coast', 'Alpine', 'Rally', 'Speed'];

/** The library's packs, unpacked: { file name (Stadium.pak, packlist.dat): bytes }. */
export function libraryFiles() {
  const folder = path.join(root, 'blocks');
  const out = {};
  for (const name of PACK_NAMES) {
    const file = path.join(folder, `${name.toLowerCase()}.blk.br`);
    if (!fs.existsSync(file)) throw new Error(`blocks/${name.toLowerCase()}.blk.br is missing: tools/blocks/build.sh makes it`);
    out[`${name}.pak`] = zlib.brotliDecompressSync(fs.readFileSync(file));
  }
  out['packlist.dat'] = Buffer.from(`WTBLIST1\n${PACK_NAMES.map((n) => n.toLowerCase()).join('\n')}\n`);
  return out;
}

/** The names of the game's pictures under GameData (blocks/pictures.txt): names only, no
    bytes. A material names its pictures; the library resolves a name only if the file is
    there, so an empty one stands for each, and our look tells the pieces apart by them. */
export function pictureNames() {
  return fs.readFileSync(path.join(root, 'blocks', 'pictures.txt'), 'utf8').split('\n').filter(Boolean);
}

/** A folder laid out as an install (Packs/, and GameData/ with an empty file per picture
    name) holding the library, made once.
    deflated: its packs as the page downloads them (WTBLOCKZ, deflate.mjs); else plain, as
    native tools and the tests read them. */
export function libraryRoot({ deflated = false } = {}) {
  const dir = path.join(root, 'build', 'blocks', deflated ? 'served' : 'install');
  const stamp = path.join(dir, 'made');
  const sources = [...PACK_NAMES.map((n) => path.join(root, 'blocks', `${n.toLowerCase()}.blk.br`)), path.join(root, 'blocks', 'pictures.txt')];
  const newest = Math.max(...sources.map((f) => (fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0)));
  if (fs.existsSync(stamp) && fs.statSync(stamp).mtimeMs >= newest) return dir;
  fs.mkdirSync(path.join(dir, 'Packs'), { recursive: true });
  fs.rmSync(path.join(dir, 'GameData'), { recursive: true, force: true });
  for (const name of pictureNames()) {
    const file = path.join(dir, 'GameData', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '');
  }
  for (const [name, bytes] of Object.entries(libraryFiles())) {
    fs.writeFileSync(path.join(dir, 'Packs', name), deflated && name.endsWith('.pak') ? deflatePack(bytes) : bytes);
  }
  fs.writeFileSync(stamp, '');
  return dir;
}
