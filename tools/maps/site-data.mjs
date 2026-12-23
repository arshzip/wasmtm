#!/usr/bin/env node
// The page's data, put in the built site under data/, from the repository
// alone (it never needs the network):
//
//   <out>/data/kits/<name>.kit    each map's kit, made from tracks/ (tools/maps/kits.mjs),
//                                 Brotli (worker/site-files.js serves it so that the browser unpacks it)
//   <out>/data/shapes/<hash>.br   the chunks of the kits' shapes, which the kits share
//   <out>/data/maps.json          { kits: { <name>: <its map's header> } }, for the map list
//   <out>/data/library/<key>      the block library (blocks/, tools/blocks/library.mjs),
//                                 its packs deflated file by file (tools/blocks/deflate.mjs)
//                                 and in parts, with wasmtm-index.json naming them:
//                                 worker/index.js serves /tm/data/game/ from it, for the
//                                 player's own maps
//
//   node tools/maps/site-data.mjs site/tm
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { libraryRoot, pictureNames } from '../blocks/library.mjs';
import { makeKits } from './kits.mjs';
import { runFile, trackNames } from './tracks.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/* The library's packs in parts of partBytes, and the index naming them (worker/index.js
   reads both); its manifest is the names of the game's pictures, which the page makes
   empty files of (engine.ts installGameDataStubs): no file of GameData itself. */
export function layOutLibrary(dir) {
  const partBytes = 4 * 1024 * 1024;
  const files = {};
  let bytes = 0;
  /* the packs as the page downloads them: each file deflated on its own (tools/blocks/deflate.mjs) */
  const served = path.join(libraryRoot({ deflated: true }), 'Packs');
  for (const name of fs.readdirSync(served)) {
    const data = fs.readFileSync(path.join(served, name));
    const key = `packs/${name.toLowerCase()}`;
    const parts = Math.max(1, Math.ceil(data.length / partBytes));
    for (let n = 0; n < parts; n++) {
      const file = path.join(dir, '_parts', key, String(n));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data.subarray(n * partBytes, (n + 1) * partBytes));
    }
    files[key] = { size: data.length, parts };
    bytes += data.length;
  }
  fs.writeFileSync(path.join(dir, 'wasmtm-index.json'), JSON.stringify({ partBytes, manifest: pictureNames(), files }));
  return { files: Object.keys(files).length, bytes };
}

async function main() {
  const out = path.join(path.resolve(process.argv[2] ?? 'site/tm'), 'data');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'kits'), { recursive: true });
  fs.mkdirSync(path.join(out, 'shapes'), { recursive: true });
  /* the kits, made from tracks/ and the library (or as made before, if nothing changed) */
  const folder = await makeKits();
  const kits = {};
  let bytes = 0;
  for (const name of trackNames()) {
    const packed = fs.readFileSync(path.join(folder, `${name}.kit.br`));
    fs.writeFileSync(path.join(out, 'kits', `${name}.kit`), packed);
    kits[`${name}.kit`] = runFile(name).head.header ?? null;
    bytes += packed.length;
  }
  let shapes = 0;
  for (const chunk of fs.readdirSync(path.join(folder, 'shapes'))) {
    fs.copyFileSync(path.join(folder, 'shapes', chunk), path.join(out, 'shapes', chunk));
    shapes += fs.statSync(path.join(out, 'shapes', chunk)).size;
  }
  fs.writeFileSync(path.join(out, 'maps.json'), JSON.stringify({ kits }));
  const library = path.join(out, 'library');
  const game = layOutLibrary(library);
  console.log(`data: ${Object.keys(kits).length} kits (${(bytes / 1048576).toFixed(0)} MiB) and their shapes (${(shapes / 1048576).toFixed(0)} MiB); the block library's ${game.files} files (${(game.bytes / 1048576).toFixed(0)} MiB)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
