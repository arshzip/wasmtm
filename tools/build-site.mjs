// Builds the published site (arsh.zip/tm) into site/tm/: the web app with
// its base at /tm/, plus source.tar.xz, the source of the deployed commit
// (the AGPL-3.0 offer to everyone using it over the network; the page links
// to it). Refuses uncommitted changes, so the archive is what was built.
// The page's data (kits, the block library) goes in site/tm/data/
// (tools/maps/site-data.mjs).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts });

const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { cwd: root, encoding: 'utf8' }).trim();
if (dirty && !process.argv.includes('--allow-dirty')) {
  console.error('build-site: commit first (the source archive must match the build):\n' + dirty);
  process.exit(1);
}
const out = path.join(root, 'site');
fs.rmSync(out, { recursive: true, force: true });
run('npm', ['--workspace', 'packages/web', 'exec', '--', 'tsc', '--noEmit']);
run('npm', ['--workspace', 'packages/web', 'exec', '--', 'vite', 'build', '--base=/tm/', '--outDir', '../../site/tm', '--emptyOutDir']);
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
/* xz, not gzip: each map's folder is a copy of another (slop-docs/MAPS.md), which gzip's
   32 KiB window cannot see and xz's does */
/* the block library (blocks/, 150 MB) is left out: it is data, served beside it at /tm/data/ */
const tar = execFileSync('git', ['archive', '--format=tar', `--prefix=wasmtm-${commit.slice(0, 7)}/`, commit, '--', '.', ':(exclude)blocks'], { cwd: root, maxBuffer: 1 << 30 });
fs.writeFileSync(path.join(out, 'tm', 'source.tar.xz'), execFileSync('xz', ['-9', '-T0', '-c'], { input: tar, maxBuffer: 1 << 30 }));
/* the page's data, in the site (slop-docs/MAPS.md): the kits, made from tracks/ and the block library (blocks/), and the library */
run('node', ['tools/maps/site-data.mjs', path.join(out, 'tm')]);
/* Cloudflare refuses a static asset over 25 MiB, and with it the whole deploy */
for (const file of fs.readdirSync(path.join(out, 'tm'), { recursive: true })) {
  const size = fs.statSync(path.join(out, 'tm', String(file))).size;
  if (size > 25 * 1024 * 1024) {
    console.error(`build-site: ${file} is ${(size / 1048576).toFixed(1)} MiB, over the 25 MiB Cloudflare serves`);
    process.exit(1);
  }
}
console.log(`site/tm built from ${commit}`);
