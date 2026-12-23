// A minimal static server for the production build: serves
// packages/web/dist and the page's data (/data, tools/game-server.mjs). No
// dependencies beyond Node.
//
//   npm run build && node tools/serve.mjs [port]
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { dataMiddleware } from './game-server.mjs';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(project, 'packages/web/dist');
const port = Number(process.argv[2] ?? process.env.PORT ?? 8080);

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

const data = dataMiddleware();

function serveStatic(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  } catch {
    res.statusCode = 400;
    res.end();
    return;
  }
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const file = path.resolve(dist, `.${urlPath}`);
  if (!file.startsWith(dist + path.sep)) {
    res.statusCode = 403;
    res.end();
    return;
  }
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }
    res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
    res.setHeader('Content-Length', stat.size);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(file).pipe(res);
  });
}

if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error(`no build in ${dist}: run npm run build first`);
  process.exit(1);
}

http
  .createServer((req, res) => data(req, res, () => serveStatic(req, res)))
  .listen(port, () => console.log(`wasmtm: http://localhost:${port}`));
