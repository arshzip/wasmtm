/*
 * The site's own data (tools/maps/site-data.mjs puts it in site/tm/data/):
 * the block library under tm/data/library/, laid out in parts with its index,
 * read here as worker/index.js reads it; the maps' kits under tm/data/kits/ and
 * their shapes' chunks under tm/data/shapes/.
 */

/* a key's path among the site's files */
const assetPath = (key) => `/tm/data/library/${key.split('/').map(encodeURIComponent).join('/')}`;

/** The library's files, read from the site's assets: get(key) as worker/index.js uses it. */
export function siteFiles(env, origin) {
  return {
    async get(key) {
      if (!env.ASSETS) return null;
      const file = await env.ASSETS.fetch(new Request(new URL(assetPath(key), origin)));
      if (file.status !== 200) return null;
      return {
        key,
        size: Number(file.headers.get('content-length') ?? 0),
        httpEtag: file.headers.get('etag') ?? '"data"',
        body: file.body,
        arrayBuffer: () => file.arrayBuffer(),
        text: () => file.text(),
      };
    },
  };
}

/* The kits and their shapes' chunks are Brotli as packed: served through here
   only to say so (Content-Encoding), so that the browser unpacks them. A kit is
   asked about on each visit (a new build may have another); a chunk is named by
   its bytes, so it is kept for good. */
export async function kitFile(request, env, { immutable = false } = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  if (!env.ASSETS) return new Response('not found', { status: 404 });
  /* the file as it is: no Accept-Encoding, so it is not packed again on the way */
  const asked = new Headers();
  const match = request.headers.get('if-none-match');
  if (match) asked.set('If-None-Match', match);
  const file = await env.ASSETS.fetch(new Request(request.url, { method: request.method, headers: asked }));
  if (file.status !== 200 && file.status !== 304) return new Response('not found', { status: 404 });
  /* ?packed: as it is, for tools/maps/kits.mjs to take a chunk from an earlier build */
  const packed = new URL(request.url).searchParams.has('packed');
  const headers = new Headers({
    'Content-Type': 'application/octet-stream',
    ...(packed ? {} : { 'Content-Encoding': 'br' }),
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  const etag = file.headers.get('etag');
  if (etag) headers.set('ETag', etag);
  if (file.status === 304) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : file.body, packed ? { headers } : { headers, encodeBody: 'manual' });
}
