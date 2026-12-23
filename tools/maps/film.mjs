// Films the game without the game: frames of JavaScript camera moves (bench.html's ride and view), as JPEGs.
//
//   node tools/maps/film.mjs JOBS.json [--size 1280x720]
//
// JOBS.json is a list of { shape, run, map, dir, frames: [JavaScript, ...] }; frame i of a job is written
// as dir/0000.jpg, dir/0001.jpg ... A fresh browser for each job (one page gets only so many WebGL contexts).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

import { launchChrome } from '../../tests/lib/chrome.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name, or) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? or : args.splice(i, 2)[1];
};
const [width, height] = option('size', '1280x720').split('x').map(Number);
const jobs = JSON.parse(fs.readFileSync(args[0], 'utf8'));
let shape = '';
let run = '';
const server = await createServer({
  root: path.join(here, '../../packages/web'),
  configFile: false,
  logLevel: 'error',
  cacheDir: path.join(here, '../../node_modules/.vite-maps'),
  server: { port: Number(process.env.SHOTS_PORT ?? 5203), strictPort: true, fs: { strict: false } },
  plugins: [
    {
      name: 'bench',
      configureServer(s) {
        s.middlewares.use((request, response, next) => {
          const url = request.url.split('?')[0];
          if (url === '/bench.html') {
            void s.transformIndexHtml(url, fs.readFileSync(path.join(here, 'bench.html'), 'utf8')).then((html) => {
              response.setHeader('content-type', 'text/html');
              response.end(html);
            });
          } else if (url === '/shape.data') fs.createReadStream(shape).pipe(response);
          else if (url === '/run.json') fs.createReadStream(run).pipe(response);
          else next();
        });
      },
    },
  ],
});
await server.listen();
for (const job of jobs) {
  ({ shape, run } = job);
  fs.mkdirSync(job.dir, { recursive: true });
  const page = await launchChrome({ width, height });
  try {
    await page.goto(`http://localhost:${server.config.server.port}/bench.html?map=${job.map}`);
    await page.waitFor('window.ready === true', 180000, 200);
    for (let i = 0; i < job.frames.length; i++) {
      const file = path.join(job.dir, `${String(i).padStart(4, '0')}.jpg`);
      if (fs.existsSync(file)) continue;
      await page.eval(`(() => { ${job.frames[i]}; })()`);
      const { data } = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 92 });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
    }
    console.log(`${job.dir} filmed`);
  } catch (error) {
    console.log(`${job.dir} FAILED ${error.message}`);
  } finally {
    await page.close();
  }
}
await server.close();
process.exit(0);
