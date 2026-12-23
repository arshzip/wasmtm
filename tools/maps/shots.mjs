// Draws the game without the game and puts the views on one sheet.
//
//   node tools/maps/shots.mjs SHAPE.data RUN.json OUT.png [--map A01-Race] [--size 960x540] [--columns 2] "ride(8500)" "view([300,260,900],[600,60,400])" ...
//
// Each view is JavaScript for bench.html: ride(ms into the race) or
// view(from, to, fov). A kit knows its map; with a captured shape, say --map.
// Needs Chrome (CHROME=... as for tests/page.mjs); it
// draws in software, about five seconds a view.
//
//   node tools/maps/shots.mjs --batch JOBS.json [--size 800x450]
//
// draws many maps with one server and one browser: JOBS.json is a list of
// { shape, run, out, map, views }, each drawn as above with one column.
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
const [width, height] = option('size', '960x540').split('x').map(Number);
const map = option('map', '');
const columns = Number(option('columns', 2));
const batch = option('batch', '');
let [shape, run, out, ...views] = args;
const web = path.join(here, '../../packages/web');
const server = await createServer({
  root: web,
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
let page = await launchChrome({ width, height });
/* the views of the page there is, as a sheet of PNG bytes */
async function draw(list, across) {
  const pictures = [];
  for (const view of list) {
    await page.eval(`(() => { ${view}; })()`);
    const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
    pictures.push(data);
  }
  /* the sheet, put together by the browser */
  const sheet = await page.eval(`(async () => {
    const images = await Promise.all(${JSON.stringify(pictures)}.map(async (d) => createImageBitmap(await (await fetch('data:image/png;base64,' + d)).blob())));
    const c = new OffscreenCanvas(${width} * ${across}, ${height} * Math.ceil(images.length / ${across}));
    const x = c.getContext('2d');
    images.forEach((image, i) => x.drawImage(image, (i % ${across}) * ${width}, Math.floor(i / ${across}) * ${height}));
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  })()`);
  return Buffer.from(sheet, 'base64');
}
const open = async (name) => {
  await page.goto(`http://localhost:${server.config.server.port}/bench.html${name ? `?map=${name}` : ''}`);
  await page.waitFor('window.ready === true', 120000, 200);
};
try {
  if (batch) {
    let drawn = 0;
    for (const job of JSON.parse(fs.readFileSync(batch, 'utf8'))) {
      ({ shape, run } = job);
      /* a browser gives one page only so many WebGL contexts: a new one every eight maps */
      if (drawn && drawn % 8 === 0) {
        await page.close();
        page = await launchChrome({ width, height });
      }
      drawn++;
      try {
        await open(job.map);
        fs.writeFileSync(job.out, await draw(job.views, 1));
        console.log(`${job.map} drawn`);
      } catch (error) {
        console.log(`${job.map} FAILED ${error.message}`);
      }
      page.console.length = 0;
    }
  } else {
    await open(map);
    fs.writeFileSync(out, await draw(views, columns));
  }
} catch (error) {
  console.error(error.message);
} finally {
  for (const line of page.console.filter((l) => !/connect|GPU stall|parallel_shader/.test(l)).slice(0, 12)) console.log(line.slice(0, 900));
  await page.close();
  await server.close();
}
process.exit(0);
