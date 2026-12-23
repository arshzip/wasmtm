// Shared setup for the Node tests that use the browser module: serves the
// .wasm over a local HTTP server (the module fetches it) and reads the packs
// from WASMTM_GAME, an install of the original game; without one, from the
// block library (blocks/), laid out as an install. Tests that need the
// original's own maps and replays need the install.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const project = path.resolve(here, '../..');
const install = path.join(project, 'game-install/app');
const { libraryRoot } = await import('../../tools/blocks/library.mjs');
export const game = process.env.WASMTM_GAME ?? (fs.existsSync(install) ? install : libraryRoot());
export const nationsWhite = 'GameData/Tracks/Campaigns/Nations/White';

let server = null;

export async function createModule(options = {}) {
  if (!server) {
    const wasmBinary = fs.readFileSync(path.join(project, 'build/wasm/browser/tmuf.wasm'));
    server = http.createServer((req, res) => {
      if (req.url === '/tmuf.wasm') {
        res.setHeader('Content-Type', 'application/wasm');
        res.setHeader('Content-Length', wasmBinary.length);
        res.end(wasmBinary);
      } else {
        res.statusCode = 404;
        res.end();
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  }
  const port = server.address().port;
  globalThis.window ??= globalThis;
  const { default: createTmufModule } = await import('../../build/wasm/browser/tmuf.js');
  return createTmufModule({ locateFile: (file) => `http://127.0.0.1:${port}/${file}`, ...options });
}

export function closeServer() {
  server?.close();
  server = null;
}

/** A GameSource reading the local install, counting requests and bytes. */
export function diskSource() {
  const stats = { requests: 0, bytes: 0 };
  const source = {
    stats,
    async file(relative) {
      const bytes = new Uint8Array(fs.readFileSync(path.join(game, relative)));
      stats.requests++;
      stats.bytes += bytes.length;
      return bytes;
    },
    async range(relative, start, end) {
      const file = path.join(game, relative);
      const size = fs.statSync(file).size;
      const length = Math.max(0, Math.min(end, size) - start);
      const bytes = new Uint8Array(length);
      const fd = fs.openSync(file, 'r');
      try {
        fs.readSync(fd, bytes, 0, length, start);
      } finally {
        fs.closeSync(fd);
      }
      stats.requests++;
      stats.bytes += length;
      return { bytes, size };
    },
    async ranges(relative, list) {
      const file = path.join(game, relative);
      const fd = fs.openSync(file, 'r');
      try {
        stats.requests++;
        return list.map(([start, end]) => {
          const bytes = new Uint8Array(end - start);
          fs.readSync(fd, bytes, 0, end - start, start);
          stats.bytes += bytes.length;
          return bytes;
        });
      } finally {
        fs.closeSync(fd);
      }
    },
  };
  return source;
}

let failed = 0;
export function check(label, ok, detail = '') {
  console.log(`${label} ${detail} ${ok ? 'PASS' : 'FAIL'}`);
  if (!ok) failed++;
}
export function failures() {
  return failed;
}
