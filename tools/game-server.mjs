// Serves the page's data in dev, as the published site's Worker does from
// site/tm/data/ (worker/index.js): /data/maps.json (the maps in tracks/),
// /data/kits/<name>.kit (from build/kits/ and its shapes' chunks at
// /data/shapes/<hash>.br, if `node tools/maps/kits.mjs` made them; else baked
// when asked, whole, into build/kits-dev/), and the block library at
// /data/game-manifest and /data/game/<path> (GET and HEAD, with HTTP Range
// requests; the packs deflated file by file, tools/blocks/deflate.mjs). Used by
// the Vite dev and preview servers and by tools/serve.mjs. Read-only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { libraryRoot, pictureNames } from './blocks/library.mjs';
import { trackNames, runFile } from './maps/tracks.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const contentTypes = {
  '.dat': 'application/octet-stream',
  '.pak': 'application/octet-stream',
  '.gbx': 'application/octet-stream',
  '.zip': 'application/zip',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

/**
 * Parses a Range header against a size: null if absent or malformed (serve
 * the whole file), false if unsatisfiable, else a list of {start, end}
 * (inclusive), in the order asked.
 */
function parseRanges(header, size) {
  if (!header) return null;
  const match = /^bytes=(.+)$/.exec(header.trim());
  if (!match) return null;
  const ranges = [];
  for (const part of match[1].split(',')) {
    const m = /^\s*(\d*)-(\d*)\s*$/.exec(part);
    if (!m || (m[1] === '' && m[2] === '')) return null;
    let start;
    let end;
    if (m[1] === '') {
      const suffix = Number(m[2]);
      if (!suffix) continue;
      start = Math.max(0, size - suffix);
      end = size - 1;
    } else {
      start = Number(m[1]);
      end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    }
    if (start <= end && start < size) ranges.push({ start, end });
  }
  if (ranges.length > MAX_RANGES) return null;
  return ranges.length ? ranges : false;
}

const MAX_RANGES = 1000;

/* Sends several ranges of a file as multipart/byteranges, one after another. */
function sendMultipart(res, filePath, ranges, size, type) {
  const boundary = `wasmtm${Math.random().toString(16).slice(2)}`;
  const heads = ranges.map(
    (r, i) => `${i ? '\r\n' : ''}--${boundary}\r\nContent-Type: ${type}\r\nContent-Range: bytes ${r.start}-${r.end}/${size}\r\n\r\n`,
  );
  const tail = `\r\n--${boundary}--\r\n`;
  let length = Buffer.byteLength(tail);
  ranges.forEach((r, i) => {
    length += Buffer.byteLength(heads[i]) + (r.end - r.start + 1);
  });
  res.statusCode = 206;
  res.setHeader('Content-Type', `multipart/byteranges; boundary=${boundary}`);
  res.setHeader('Content-Length', length);
  let i = 0;
  const next = () => {
    if (i === ranges.length) {
      res.end(tail);
      return;
    }
    const r = ranges[i];
    res.write(heads[i]);
    i++;
    fs.createReadStream(filePath, { start: r.start, end: r.end })
      .on('error', () => res.destroy())
      .on('end', next)
      .pipe(res, { end: false });
  };
  next();
}

/* maps.json from tracks/, as tools/maps/site-data.mjs makes it for the site */
let mapList = null;
async function listMaps() {
  return JSON.stringify({ kits: Object.fromEntries(trackNames().map((name) => [`${name}.kit`, runFile(name).head.header ?? null])) });
}

/* a kit's file: made with the others (build/kits/), or baked now, whole (version 1) */
let baker = null;
const baking = new Map();
async function kitFile(name) {
  const kit = /^([\w.-]+)\.kit$/.exec(name)?.[1];
  if (!kit || !trackNames().includes(kit)) return null;
  const made = path.join(projectRoot, 'build', 'kits', `${kit}.kit.br`);
  if (fs.existsSync(made)) return made;
  const file = path.join(projectRoot, 'build', 'kits-dev', `${kit}.kit.br`);
  if (fs.existsSync(file)) return file;
  if (!baking.has(kit)) {
    baking.set(
      kit,
      (async () => {
        const { makeBaker } = await import('./maps/kits.mjs');
        baker ??= makeBaker();
        const { kit: bytes } = await (await baker).bake(kit);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, zlib.brotliCompressSync(bytes, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }));
        return file;
      })().finally(() => baking.delete(kit)),
    );
  }
  return baking.get(kit);
}

/** Connect-style middleware: (req, res, next). */
export function dataMiddleware() {
  const library = folderMiddleware(libraryRoot({ deflated: true }));
  return async (req, res, next) => {
    const url = (req.originalUrl ?? req.url ?? '').split('?')[0];
    if (/^(?:\/tm)?\/data\/maps\.json$/.test(url)) {
      try {
        mapList ??= listMaps();
        const body = await mapList;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(body);
      } catch (error) {
        mapList = null;
        res.statusCode = 500;
        res.end(String(error));
      }
      return;
    }
    /* the block library, laid out as an install (tools/blocks/library.mjs) */
    const game = /^(?:\/tm)?\/data\/(game-manifest|game\/.*)$/.exec(url)?.[1];
    if (game) {
      const query = (req.originalUrl ?? req.url ?? '').slice(url.length);
      req.url = req.originalUrl = `/${game}${query}`;
      return library(req, res, next);
    }
    /* the maps' kits, and their shapes' chunks (tools/maps/kits.mjs) */
    const kit = /^(?:\/tm)?\/data\/kits\/([\w.-]+)$/.exec(url)?.[1];
    const chunk = /^(?:\/tm)?\/data\/shapes\/([\w]+\.br)$/.exec(url)?.[1];
    if (kit || chunk) {
      let file = null;
      try {
        file = kit ? await kitFile(kit) : path.join(projectRoot, 'build', 'kits', 'shapes', chunk);
      } catch (error) {
        res.statusCode = 500;
        res.end(String(error));
        return;
      }
      if (!file || !fs.existsSync(file)) {
        res.statusCode = 404;
        res.end('not found');
        return;
      }
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Encoding', 'br');
      res.setHeader('Cache-Control', kit ? 'no-cache' : 'public, max-age=31536000, immutable');
      fs.createReadStream(file).pipe(res);
      return;
    }
    next();
  };
}

/* A folder laid out as an install: /game-manifest (the names of the game's pictures, as
   the site's index lists them) and /game/<path> from it. */
function folderMiddleware(gameRoot) {
  return (req, res, next) => {
    const url = (req.originalUrl ?? req.url ?? '').split('?')[0];
    if (url === '/game-manifest') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-cache');
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(pictureNames()));
      return;
    }
    if (!url.startsWith('/game/')) {
      next();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405;
      res.end('method not allowed');
      return;
    }
    let urlPath;
    try {
      urlPath = decodeURIComponent(url.slice('/game'.length));
    } catch {
      res.statusCode = 400;
      res.end('bad request');
      return;
    }
    if (urlPath.includes('\0') || urlPath.split('/').includes('..')) {
      res.statusCode = 403;
      res.end('forbidden');
      return;
    }
    const filePath = path.resolve(gameRoot, `.${urlPath}`);
    if (filePath !== gameRoot && !filePath.startsWith(gameRoot + path.sep)) {
      res.statusCode = 403;
      res.end('forbidden');
      return;
    }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.statusCode = 404;
        res.end('not found');
        return;
      }
      res.setHeader('Accept-Ranges', 'bytes');
      /* revalidated on each use: the install can change; unchanged files cost a 304 */
      const etag = `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('ETag', etag);
      res.setHeader('Last-Modified', stat.mtime.toUTCString());
      const ifNoneMatch = req.headers['if-none-match'];
      if (ifNoneMatch && ifNoneMatch.split(/\s*,\s*/).includes(etag)) {
        res.statusCode = 304;
        res.end();
        return;
      }
      const type = contentTypes[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
      const ranges = parseRanges(req.headers.range, stat.size);
      if (ranges === false) {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${stat.size}`);
        res.end();
        return;
      }
      if (ranges && ranges.length > 1) {
        if (req.method === 'HEAD') {
          res.statusCode = 206;
          res.end();
          return;
        }
        sendMultipart(res, filePath, ranges, stat.size, type);
        return;
      }
      res.setHeader('Content-Type', type);
      const range = ranges ? ranges[0] : null;
      const start = range ? range.start : 0;
      const end = range ? range.end : stat.size - 1;
      if (range) {
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      }
      res.setHeader('Content-Length', stat.size === 0 ? 0 : end - start + 1);
      if (req.method === 'HEAD' || stat.size === 0) {
        res.end();
        return;
      }
      fs.createReadStream(filePath, { start, end })
        .on('error', () => res.destroy())
        .pipe(res);
    });
  };
}
