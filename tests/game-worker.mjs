// The site's data (worker/index.js) against a fake copy of it in the site's
// assets and a fake edge cache: a file in parts and a whole file, single and
// multiple ranges, ranges past the end, caching headers, HEAD, paths
// outside the files, the kits. The parts are 64 bytes of a 100-byte file, so
// the part size does not divide the file evenly (as with the real packs).
import { check, failures } from './lib/harness.mjs';

const worker = (await import('../worker/index.js')).default;

/* a file of 100 bytes (byte i is i) in parts of 64 and 36, and a whole file */
const content = Uint8Array.from({ length: 100 }, (_, i) => i);
const whole = Uint8Array.from({ length: 30 }, (_, i) => 200 + i);
const objects = new Map();
objects.set('_parts/packs/test.pak/0', content.subarray(0, 64));
objects.set('_parts/packs/test.pak/1', content.subarray(64, 100));
objects.set('gamedata/skin.dds', whole);
const index = {
  partBytes: 64,
  manifest: ['Tracks/A.Challenge.Gbx'],
  files: { 'packs/test.pak': { size: 100, parts: 2 }, 'gamedata/skin.dds': { size: 30, parts: 0 } },
};
objects.set('wasmtm-index.json', new TextEncoder().encode(JSON.stringify(index)));

/* the library's files as the site has them (tm/data/library/<key>): get */
const bucket = {
  async get(key) {
    const bytes = objects.get(key);
    if (!bytes) return null;
    return {
      key,
      size: bytes.length,
      httpEtag: '"etag-of-' + key + '"',
      body: new Blob([bytes]).stream(),
      async arrayBuffer() {
        return bytes.slice().buffer;
      },
      async text() {
        return new TextDecoder().decode(bytes);
      },
    };
  },
};

/* the edge cache: what was put is matched by its URL */
const cached = new Map();
globalThis.caches = {
  default: {
    async match(url) {
      return cached.has(url) ? new Response(cached.get(url)) : undefined;
    },
    async put(url, response) {
      cached.set(url, await response.arrayBuffer());
    },
  },
};
const waiting = [];
/* the site's assets: the library's copy, a kit, and the app's own files */
const assets = {
  async fetch(request) {
    const at = decodeURIComponent(new URL(request.url).pathname);
    if (at.startsWith('/tm/data/library/')) {
      const object = await bucket.get(at.slice('/tm/data/library/'.length));
      return object ? new Response(await object.arrayBuffer(), { headers: { ETag: object.httpEtag } }) : new Response('', { status: 404 });
    }
    if (at === '/tm/data/kits/a01.kit') return new Response('packed', { headers: { ETag: '"k1"' } });
    if (at === '/tm/data/shapes/abc.br') return new Response('shapes', { headers: { ETag: '"s1"' } });
    if (at.startsWith('/tm/data/kits/')) return new Response('', { status: 404 });
    return new Response('asset');
  },
};
const env = { ASSETS: assets };
const ctx = { waitUntil(promise) {
  waiting.push(promise);
} };

const call = (path, headers = {}, method = 'GET') =>
  worker.fetch(new Request(`https://arsh.zip${path}`, { method, headers }), env, ctx);
const settle = async () => {
  await Promise.all(waiting.splice(0));
};

check('manifest is the index\'s list', (await (await call('/tm/data/game-manifest')).text()) === '["Tracks/A.Challenge.Gbx"]');
const manifestHead = await call('/tm/data/game-manifest', {}, 'HEAD');
check('the manifest reports the part size', manifestHead.headers.get('x-wasmtm-part-bytes') === '64');
check('the manifest revalidates on every visit', manifestHead.headers.get('cache-control') === 'no-cache');
check('the manifest names the files\' version', manifestHead.headers.get('x-wasmtm-version') === 'etagofwasmtmindexjson');
check('a file there is not', (await worker.fetch(new Request('https://arsh.zip/tm/none.webp'), {}, ctx)).status === 404);
check('other paths go to the static assets', (await (await call('/tm/index.html')).text()) === 'asset');

let r = await call('/tm/data/game/Packs/Test.pak');
let body = new Uint8Array(await r.arrayBuffer());
check('a whole file in parts', r.status === 200 && body.length === 100 && body[0] === 0 && body[99] === 99 && r.headers.get('content-length') === '100');
await settle();
check('its parts are kept in the edge cache', cached.size === 2);
r = await call('/tm/data/game/GameData/Skin.dds');
check('a whole file in one object', r.status === 200 && new Uint8Array(await r.arrayBuffer())[29] === 229);
r = await call('/tm/data/game/packs/test.pak?v=etagofwasmtmindexjson', {}, 'HEAD');
check('a version in the URL is not part of the file name', r.status === 200 && r.headers.get('x-wasmtm-version') === 'etagofwasmtmindexjson');
r = await call('/tm/data/game/packs/test.pak', {}, 'HEAD');
check('caching headers', r.status === 200 && r.headers.get('accept-ranges') === 'bytes' && r.headers.get('cache-control')?.includes('immutable') && !!r.headers.get('etag'));

r = await call('/tm/data/game/packs/test.pak', { Range: 'bytes=10-19' });
body = new Uint8Array(await r.arrayBuffer());
check('a range inside one part', r.status === 206 && r.headers.get('content-range') === 'bytes 10-19/100' && body.length === 10 && body[0] === 10 && body[9] === 19);

/* 60-70 crosses from part 0 (0-63) into part 1 (64-99), which a part size
   computed as ceil(100 / 2) = 50 would get wrong */
r = await call('/tm/data/game/packs/test.pak', { Range: 'bytes=60-70' });
body = new Uint8Array(await r.arrayBuffer());
check(
  'a range over the true part boundary',
  r.status === 206 && r.headers.get('content-range') === 'bytes 60-70/100' && body.length === 11 && body[0] === 60 && body[3] === 63 && body[4] === 64 && body[10] === 70,
);

r = await call('/tm/data/game/packs/test.pak', { Range: 'bytes=90-' });
body = new Uint8Array(await r.arrayBuffer());
check('open-ended range', r.status === 206 && body.length === 10 && body[0] === 90 && r.headers.get('content-range') === 'bytes 90-99/100');

r = await call('/tm/data/game/packs/test.pak', { Range: 'bytes=-5' });
body = new Uint8Array(await r.arrayBuffer());
check('suffix range', r.status === 206 && body.length === 5 && body[0] === 95);

r = await call('/tm/data/game/packs/test.pak', { Range: 'bytes=500-600' });
check('range past the end is unsatisfiable', r.status === 416 && r.headers.get('content-range') === 'bytes */100');

/* several ranges in one request: a multipart/byteranges answer */
r = await call('/tm/data/game/packs/test.pak', { Range: 'bytes=0-4,60-64,70-74' });
const type = r.headers.get('content-type') ?? '';
const multi = new Uint8Array(await r.arrayBuffer());
const text = new TextDecoder('latin1').decode(multi);
const boundary = /boundary=wasmtm[0-9a-f]+/.exec(type)?.[0].slice(9);
const parts = text.split(`--${boundary}`).slice(1, -1).map((p) => p.slice(p.indexOf('\r\n\r\n') + 4, -2));
check('multi-range is multipart', r.status === 206 && type.startsWith('multipart/byteranges;') && !!boundary);
check('multi-range has each range', parts.length === 3 && parts.map((p) => p.length).join() === '5,5,5' && parts[1].charCodeAt(0) === 60 && parts[2].charCodeAt(0) === 70);
check('multi-range content-length is right', r.headers.get('content-length') === String(multi.length));

/* many small ranges in one part (a cold load asks for over a hundred): the
   part is read once for the whole request, not once per range (the Worker
   has 50 subrequests per request) */
{
  const lookups = { bucket: 0, cache: 0 };
  const get = bucket.get;
  const match = caches.default.match;
  bucket.get = (key) => (lookups.bucket++, get(key));
  caches.default.match = (url) => (lookups.cache++, match(url));
  cached.clear();
  const many = Array.from({ length: 30 }, (_, i) => `${i * 2}-${i * 2}`).join(',');
  r = await call('/tm/data/game/packs/test.pak', { Range: `bytes=${many}` });
  const text = await r.text();
  check('many ranges in one part are answered', r.status === 206 && text.split('Content-Range:').length === 31);
  check('a part is read once however many ranges fall in it', lookups.bucket === 1 && lookups.cache === 1);
  await settle();
  bucket.get = get;
  caches.default.match = match;
}

r = await call('/tm/data/game/packs/test.pak', { Range: 'bytes=60-70' }, 'HEAD');
check('HEAD of a range', r.status === 206 && r.headers.get('content-range') === 'bytes 60-70/100' && (await r.text()) === '');

const etag = (await call('/tm/data/game/packs/test.pak', {}, 'HEAD')).headers.get('etag');
r = await call('/tm/data/game/packs/test.pak', { 'If-None-Match': etag });
check('an unchanged file is not sent again', r.status === 304);

r = await call('/tm/data/game/packs/none.pak');
check('missing file', r.status === 404);
r = await call('/tm/data/game/..%2fwasmtm-index.json');
check('a path out of the files is refused', r.status === 403);
r = await call('/tm/data/game/wasmtm-index.json');
check('the index is not a game file', r.status === 403);
r = await call('/tm/data/game/_parts/packs/test.pak/0');
check('the parts are not game files', r.status === 403);
r = await call('/tm/data/game/packs/test.pak', {}, 'POST');
check('only GET and HEAD', r.status === 405);

/* the kits: the site's own files, said to be Brotli so the browser unpacks them */
r = await call('/tm/data/kits/a01.kit', { 'Accept-Encoding': 'br' });
check('a kit is the site\'s file, as Brotli', r.status === 200 && r.headers.get('content-encoding') === 'br' && r.headers.get('etag') === '"k1"' && (await r.text()) === 'packed');
r = await call('/tm/data/shapes/abc.br');
check('a chunk of shapes too, kept for good', r.status === 200 && r.headers.get('content-encoding') === 'br' && /immutable/.test(r.headers.get('cache-control') ?? '') && (await r.text()) === 'shapes');
r = await call('/tm/data/kits/none.kit');
check('one the site has not is not found', r.status === 404);
r = await call('/tm/data/library/wasmtm-index.json');
check('the library\'s copy itself is not served', r.status === 403);

process.exit(failures() ? 1 : 0);
