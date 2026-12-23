import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

// @ts-expect-error plain JS module shared with tools/serve.mjs
import { dataMiddleware } from '../../tools/game-server.mjs';

const webRoot = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(webRoot, '../..');

/** Serves the page's data under /data (kits/ and blocks/, see tools/game-server.mjs) in the dev and preview servers. */
function data(): Plugin {
  return {
    name: 'wasmtm-data',
    configureServer(server) {
      server.middlewares.use(dataMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(dataMiddleware());
    },
  };
}

export default defineConfig({
  root: webRoot,
  server: {
    port: 5173,
    fs: {
      // The app imports the generated module from the repository's build/.
      allow: [projectRoot],
    },
  },
  plugins: [data()],
});
