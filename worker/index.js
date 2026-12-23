// The site's data at /tm/data/: the block library the player's own maps are
// built from (/tm/data/game-manifest, and /tm/data/game/<path> for GET and
// HEAD, with HTTP Range requests, as tools/game-server.mjs serves it in dev),
// and the maps' kits (/tm/data/kits/<name>.kit, and their shapes' chunks at
// /tm/data/shapes/<hash>.br: site-files.js).
//
// The library is static files of the site (site/tm/data/library/, from
// tools/maps/site-data.mjs): each pack in parts of partBytes bytes, and
// wasmtm-index.json listing every file's size and number of parts. A part is
// kept in the edge cache (caches.default) once read. The copy itself is not
// served as it is: only through here.
//
// Only these paths reach this Worker (wrangler.jsonc: run_worker_first);
// every other request is a static asset.

import { kitFile, siteFiles } from './site-files.js';

const BASE = '/tm';
const INDEX_KEY = 'wasmtm-index.json';
/* a change of the index (new files or parts) also changes every part's
   edge-cache name, so no old part is ever served for a new file */
const PARTS = '_parts/';
/* the edge cache's names for the parts, under a path the app never asks
   for; the part size is in the name, so a change of part size never meets
   an old part at the same URL */
const PART_URL = `${BASE}/_parts/`;
const MAX_RANGES = 1000;
/* a range, or all the ranges of one request, are answered from memory: at
   most this many bytes */
const MAX_IN_MEMORY_BYTES = 32 * 1048576;
/* parts read at the same time (a Worker has six connections) */
const PARALLEL_PARTS = 6;
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

const contentTypes = {
  '.dat': 'application/octet-stream',
  '.pak': 'application/octet-stream',
  '.gbx': 'application/octet-stream',
  '.zip': 'application/zip',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.json': 'application/json',
};

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(`${BASE}/data/kits/`)) return kitFile(request, env);
    if (pathname.startsWith(`${BASE}/data/shapes/`)) return kitFile(request, env, { immutable: true });
    const data = { ...env, GAME: siteFiles(env, request.url) };
    if (pathname === `${BASE}/data/game-manifest`) return manifest(request, data);
    if (pathname.startsWith(`${BASE}/data/game/`)) return gameFile(request, data, ctx, pathname);
    /* the copy itself is read only through here */
    if (pathname.startsWith(`${BASE}/data/library/`)) return new Response('forbidden', { status: 403 });
    /* not one of the site's files either (those are served before this runs) */
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('not found', { status: 404 });
  },
};

/* The index, read once per isolate and refreshed after a minute. `version`
   names the files' bytes: the app puts it in the files' URLs, so a browser
   never reuses an old response for a changed file. A refresh that fails keeps
   the index there was. */
const INDEX_TTL = 60 * 1000;
const store = { indexPromise: null, indexReadAt: 0, lastIndex: null };
function loadIndex(env) {
  if (!store.indexPromise || Date.now() - store.indexReadAt > INDEX_TTL) {
    store.indexReadAt = Date.now();
    store.indexPromise = env.GAME.get(INDEX_KEY)
      .then(async (object) => {
        if (!object) throw new Error(`${INDEX_KEY} is not in the site`);
        /* the index file's ETag, as a URL-safe token */
        const version = (object.httpEtag ?? '').replace(/[^0-9a-zA-Z]/g, '').slice(0, 32) || 'v1';
        const index = JSON.parse(await object.text());
        store.lastIndex = { etag: object.httpEtag, version, index };
        return store.lastIndex;
      })
      .catch((error) => {
        if (store.lastIndex) {
          console.error(error);
          return store.lastIndex;
        }
        store.indexPromise = null;
        throw error;
      });
  }
  return store.indexPromise;
}

/* A whole file (one not in parts) */
const wholeFile = (env, key) => env.GAME.get(key);

/* the manifest: the GameData files there are (paths as on disk; the library has none) */
async function manifest(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('method not allowed', { status: 405 });
  }
  try {
    const { index, etag, version } = await loadIndex(env);
    const headers = {
      'Content-Type': 'application/json',
      /* the app checks this on every visit: a new index must reach it; the
         ETag makes that a 304 */
      'Cache-Control': 'no-cache',
      ETag: etag,
      /* the clients group their ranges so one request stays under the
         Worker's subrequest limit; this is the size of a part */
      'X-Wasmtm-Part-Bytes': String(index.partBytes),
      /* the game files' bytes, for the URLs the app asks for */
      'X-Wasmtm-Version': version,
    };
    if (request.headers.get('if-none-match')?.split(/\s*,\s*/).includes(etag)) {
      return new Response(null, { status: 304, headers });
    }
    const body = JSON.stringify(index.manifest);
    return new Response(request.method === 'HEAD' ? null : body, { headers: { ...headers, 'Content-Length': body.length } });
  } catch (error) {
    console.error(error);
    return new Response('manifest unavailable', { status: 500 });
  }
}

/**
 * A Range header against a size: null if absent or malformed (the whole
 * file), false if unsatisfiable, else the ranges [start, end) asked for.
 */
function parseRange(header, size) {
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
      end = size;
    } else {
      start = Number(m[1]);
      end = m[2] === '' ? size : Math.min(Number(m[2]) + 1, size);
    }
    if (start < end && start < size) ranges.push([start, end]);
  }
  if (ranges.length > MAX_RANGES) return false;
  return ranges.length ? ranges : false;
}

async function gameFile(request, env, ctx, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('method not allowed', { status: 405 });
  }
  let key;
  try {
    key = decodeURIComponent(pathname.slice(`${BASE}/data/game/`.length)).toLowerCase();
  } catch {
    return new Response('bad request', { status: 400 });
  }
  /* only files of the index are served: not the index or the parts */
  if (key.includes('\0') || key.split('/').includes('..') || key.startsWith('_') || key === INDEX_KEY) {
    return new Response('forbidden', { status: 403 });
  }
  /* how long the site's files took and how many parts were read (Server-Timing) */
  let filesMs = 0;
  let parts = 0;
  let loader = null;
  const timing = (headers) => headers.set('Server-Timing', `files;dur=${filesMs + (loader?.ms ?? 0)}, parts;count=${parts + (loader?.count ?? 0)}`);
  try {
    const { index, version } = await loadIndex(env);
    const file = index.files[key];
    if (!file) return new Response('not found', { status: 404 });
    const headers = new Headers({
      'Content-Type': contentTypes[key.slice(key.lastIndexOf('.'))] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      /* the app asks for these bytes with ?v=<version>, so this answer is
         never reused for different bytes */
      'Cache-Control': CACHE_CONTROL,
      ETag: `"${file.size.toString(16)}-${file.parts}"`,
      'X-Wasmtm-Version': version,
    });
    /* a file in parts: the client groups its ranges so one request reads
       at most a safe number of parts (Worker subrequest limit) */
    if (file.parts) headers.set('X-Wasmtm-Part-Bytes', String(index.partBytes));
    if (request.headers.get('if-none-match')?.split(/\s*,\s*/).includes(headers.get('ETag'))) {
      return new Response(null, { status: 304, headers });
    }
    const ranges = parseRange(request.headers.get('range'), file.size);
    const range = ranges?.length === 1 ? ranges[0] : null;
    if (ranges === false) {
      headers.set('Content-Range', `bytes */${file.size}`);
      timing(headers);
      return new Response(null, { status: 416, headers });
    }
    if (range) {
      headers.set('Content-Range', `bytes ${range[0]}-${range[1] - 1}/${file.size}`);
      headers.set('Content-Length', range[1] - range[0]);
    } else {
      headers.set('Content-Length', file.size);
    }
    if (request.method === 'HEAD') {
      timing(headers);
      return new Response(null, { status: range ? 206 : 200, headers });
    }
    /* what is answered from memory: at most so many bytes in one request
       (a whole pack streams its parts instead) */
    const inMemory = (ranges ?? [[0, file.size]]).reduce((sum, [start, end]) => sum + end - start, 0);
    if ((ranges?.length > 1 || range) && inMemory > MAX_IN_MEMORY_BYTES) {
      timing(headers);
      return new Response('too many bytes asked for at once', { status: 413, headers });
    }
    const read = {
      env,
      ctx,
      origin: new URL(request.url).origin,
      version,
      /* the size of a part as tools/maps/site-data.mjs wrote them (the
         last part may be shorter), from the index, not computed from the
         file's size: it need not divide evenly */
      partBytes: index.partBytes,
      /* one loader per request, shared by all its ranges: each part is read
         once however many ranges fall in it. A loader per range read the
         same part again for every range, one cache lookup each, and a cold
         load's request of ~60 or more small ranges went over the Worker's
         50 subrequests and failed (500). */
      partLoader() {
        loader ??= partLoader(this, key, file);
        return loader;
      },
      /* a whole file, read once for all its ranges */
      object: null,
      whole() {
        this.object ??= (async () => {
          const start = Date.now();
          const object = await wholeFile(env, key);
          filesMs += Date.now() - start;
          parts++;
          if (!object) throw new Error(`${key}: not in the site`);
          return new Uint8Array(await object.arrayBuffer());
        })();
        return this.object;
      },
    };
    let body;
    if (ranges?.length > 1) {
      /* several ranges: a multipart/byteranges answer */
      body = await multipart(file, ranges, headers, read);
    } else if (range) {
      body = await readBytes(read, file, range[0], range[1]);
    } else if (file.parts === 0) {
      /* a whole file streams as it is */
      const start = Date.now();
      const object = await wholeFile(env, key);
      filesMs += Date.now() - start;
      if (!object) return new Response('not found', { status: 404 });
      timing(headers);
      return new Response(object.body, { headers });
    } else {
      /* a whole pack streams its parts one after another */
      const pack = read.partLoader();
      let n = 0;
      const stream = new ReadableStream({
        async pull(controller) {
          if (n === file.parts) {
            controller.close();
            return;
          }
          const at = n++;
          const bytes = await pack.load(at);
          /* sent: a whole pack does not fit in the Worker's memory */
          pack.forget(at);
          controller.enqueue(bytes);
        },
      });
      timing(headers);
      return new Response(stream, { headers });
    }
    timing(headers);
    return new Response(body, { status: range || ranges ? 206 : 200, headers });
  } catch (error) {
    console.error(error);
    return new Response('game file unavailable', { status: 500 });
  }
}

/**
 * Reads the parts of a file in parts: each whole, from the edge cache once
 * read, and once however many ranges ask for it. `ms` sums the time spent
 * on the site's files.
 */
function partLoader(read, key, file) {
  const { env, ctx, origin, version } = read;
  const cache = caches.default;
  const partBytes = read.partBytes;
  const loading = new Map();
  let running = 0;
  const queue = [];
  /* at most PARALLEL_PARTS at a time; the others wait their turn */
  const turn = async (fn) => {
    if (running >= PARALLEL_PARTS) await new Promise((resolve) => queue.push(resolve));
    else running++;
    try {
      return await fn();
    } finally {
      const next = queue.shift();
      if (next) next();
      else running--;
    }
  };
  const loader = {
    partBytes,
    /* time spent reading the site's files, and parts loaded (Server-Timing) */
    ms: 0,
    count: 0,
    load(n) {
      if (!loading.has(n)) {
        loader.count++;
        loading.set(
          n,
          turn(async () => {
            const url = `${origin}${PART_URL}${version}/${partBytes}/${key}/${n}`;
            const hit = await cache.match(url);
            if (hit) return new Uint8Array(await hit.arrayBuffer());
            const start = Date.now();
            const object = await env.GAME.get(`${PARTS}${key}/${n}`);
            if (!object) throw new Error(`${key}: part ${n} is not in the site`);
            const bytes = new Uint8Array(await object.arrayBuffer());
            loader.ms += Date.now() - start;
            ctx.waitUntil(
              cache.put(url, new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': CACHE_CONTROL } })),
            );
            return bytes;
          }),
        );
      }
      return loading.get(n);
    },
    forget(n) {
      loading.delete(n);
    },
  };
  return loader;
}

/** The bytes [start, end) of a file. */
async function readBytes(read, file, start, end) {
  if (file.parts === 0) return (await read.whole()).subarray(start, end);
  const loader = read.partLoader();
  const first = Math.floor(start / loader.partBytes);
  const last = Math.floor((end - 1) / loader.partBytes);
  const list = await Promise.all(Array.from({ length: last - first + 1 }, (_, i) => loader.load(first + i)));
  const out = new Uint8Array(end - start);
  let at = 0;
  list.forEach((bytes, i) => {
    const from = Math.max(start, (first + i) * loader.partBytes) - (first + i) * loader.partBytes;
    const to = Math.min(bytes.length, from + (end - start) - at);
    out.set(bytes.subarray(from, to), at);
    at += to - from;
  });
  return out;
}

/** A multipart/byteranges body with each range. */
async function multipart(file, ranges, headers, read) {
  const { size } = file;
  /* all at once: the parts they need are read side by side (partLoader) */
  const pieces = await Promise.all(ranges.map(([start, end]) => readBytes(read, file, start, end)));
  const boundary = `wasmtm${Math.random().toString(16).slice(2)}`;
  const type = headers.get('Content-Type');
  const encoder = new TextEncoder();
  const out = [];
  ranges.forEach((_, i) => {
    out.push(
      encoder.encode(
        `${i ? '\r\n' : ''}--${boundary}\r\nContent-Type: ${type}\r\nContent-Range: bytes ${ranges[i][0]}-${ranges[i][1] - 1}/${size}\r\n\r\n`,
      ),
      pieces[i],
    );
  });
  out.push(encoder.encode(`\r\n--${boundary}--\r\n`));
  const body = new Uint8Array(out.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const piece of out) {
    body.set(piece, at);
    at += piece.length;
  }
  headers.set('Content-Type', `multipart/byteranges; boundary=${boundary}`);
  headers.set('Content-Length', body.length);
  return body;
}
