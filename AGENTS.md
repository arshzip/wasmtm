# AGENTS.md

Working notes for anyone — human or agent — changing this repository. Read
this first, then `README.md` for the player-facing description and
`slop-docs/MAPS.md` for the maps.

## What this is

wasmtm, a racing game for the browser. It is a game of its own:
its 422 maps, car, sounds, menus and look are its own. What it keeps from
the original game is the physics, to the tick, and the maps' layouts, so
that its runs, replays and TAS runs are interchangeable with that game's.


- `vendor/tmuf_physics/` is a vendored, AGPL-3.0 C library that reproduces
  the game's vehicle physics, race rules, and the parsing of packs, maps,
  replays and their visual data.
- `native/shim/` is the C glue that compiles the library to WebAssembly
  (Emscripten) and exposes it to JavaScript.
- `packages/web/` is the Vite + TypeScript app: WebGL2 rendering with
  three.js, input, sound, menus, campaigns, ghosts; each map's look in
  `packages/web/src/look/`.
- `worker/index.js` serves the site's data (the maps' kits and the block
  library) from the site's own files.
- `tools/` contains the dev server, the site build and the map tools;
  `tests/` contains Node and real-Chrome checks.

Everything the game needs is in the repository, in forms of its own, so it
builds and runs from the repository alone (slop-docs/MAPS.md): each map's file
and author's run in `tracks/` (5 MB), and the block library in `blocks/` (the
shapes and physics of every block and car, none of the original's pictures,
sounds or music). Each map's kit is made from them (`npm run build:kits`, a few
minutes), as are the player's own maps in the page. `build:site` puts kits and
library in `site/tm/data/`, with no network. Never add the original's files (packs,
pictures, sounds) to the repository, the site, tests or fixtures.

## Quick start

Prerequisites:

- Node 20+ and npm (workspaces are in `package.json`).
- Emscripten (`emcc`, `emcmake`, `emmake`), CMake and a C compiler for
  `npm run build:wasm`.
- Chrome for `tests/browser.mjs` and the live diagnostics (`CHROME=...` to
  choose the binary).
- A Wrangler login (`npx wrangler login`) for deploys, or
  `CLOUDFLARE_API_TOKEN` (and optionally `CLOUDFLARE_ACCOUNT_ID`).
- For the physics tests only (replay parity, the replay corpus): an install of
  the original game, in `WASMTM_GAME` (default `game-install/app`). Nothing
  else needs it.

Common commands:

| Command | What it does |
|---|---|
| `npm install` | Install the web workspace dependencies. |
| `npm run build:wasm` | Build both WASM modules into `build/wasm/`. Needed before `npm test`, `npm run dev` and browser tests. |
| `npm run build:kits` | Make every map's kit from `tracks/` and `blocks/` into `build/kits/` (`tools/maps/kits.mjs`): about five minutes on two cores, then only when an input changes. `npm run dev` bakes a kit when it is first asked for without it. |
| `npm test` | Units, replay parity, browser-module replay, partial packs, visuals, and the Worker test. Replay parity and the next three need the original's install. |
| `npm run dev` | Vite dev server on port 5173; serves the page's data at `/data` through `tools/game-server.mjs`. |
| `npm run build` | Type-check and build the app into `packages/web/dist`. |
| `npm run serve` | Static server for `packages/web/dist` on port 8080, with the same `/data`. |
| `npm run test:units` | The app's own logic (times, records, settings, downloads, textures, motion). Needs neither the game nor the WASM. |
| `npm run test:tas` | 24 tool-assisted runs through the browser WASM, to the millisecond, on the block library. Not part of `npm test`: run it when the physics changes (see Tests). Needs the network the first time. |
| `npm run test:page` | The real page and Worker in Chrome over a stand-in engine (`tests/lib/fake-engine.js`). Needs no WASM. |
| `node tests/browser.mjs [URL]` | End-to-end Chrome test; without a URL it starts the Vite dev server. |
| `node tests/game-worker.mjs` | The Worker's ranges, caching and kits against a fake copy of the site's data. |
| `node tests/deflated-packs.mjs` | The block library as served (deflated file by file) reads back as the plain one. |
| `node tests/load-time.mjs URL` | Throttled cold/warm load timing. |
| `node tests/live-cache.mjs [URL]` | Two visits to a live page; shows what the second visit still fetches. |
| `node tests/live-diagnose.mjs [URL]` | Samples a live page's loading state and in-flight requests. |
| `npm run build:site` | Builds `site/tm/` from the current commit and creates `source.tar.xz`; refuses a dirty tracked tree. |
| `npm run deploy:site` | `build:site` followed by `npx wrangler@4 deploy`. |

## Repository map

```
native/shim/                 C shim compiled into the WASM modules
vendor/tmuf_physics/         vendored physics/format library (do not edit without need)
packages/web/src/
  main.ts                    boot, the race and its loop, what is shown when
  map-loader.ts              loads a map into the scene (its kit, or a player's own map) and frees it
  look/                      each map's look: one folder per map (look/maps/), the car, the light, kits (look/kit.ts)
  cameras.ts                 chase, trackside, finish, the flight over a new map
  nav.ts                     the menus: a stack of screens, one focus for keys, pads and mouse
  ui.ts                      page elements, notices, loading and errors, names of keys and buttons
  home.ts, picker.ts         title, home menu, cars, records; the campaigns
  hotseat.ts, hotseat-ui.ts  hotseat's rules, and its screens
  story-file.ts, story.ts    a map's own scenes: read from its file; their texts, fades and shakes during the race (plainScenes)
  map-cameras.ts             the cameras a map's in-game clips change to (B13's loops: the car's own view), every map
  signs.ts                   the pictures on a map's signs, and a story map's changed road signs
  library.ts, progress.ts    the maps and their headers; medals, levels, what is next
  input.ts, pad.ts           driving input; gamepads (buttons, names, rumble)
  touch.ts                   driving with a finger, shown while the last input was a touch (body.touch)
  audio.ts, music.ts         the car's, race's and menus' sounds; the music
  own-music.ts               the player's own menu music, kept in the browser
  uploads.ts                 the player's own map files, kept in the browser
  engine.ts                  WASM engine wrapper and GameSource interface
  http-source.ts             the block library over HTTP: ranges, grouping, device-cache use
  deflated-packs.ts          the library's packs, deflated file by file, read as plain packs
  net.ts                     downloads with retries and a stall timeout
  game-cache.ts              IndexedDB device cache (files, sizes, ranges, ends, epoch)
  motion.ts                  the drawn car, blended between physics ticks
  records.ts                 best runs (IndexedDB), export and import
  film.ts                    a run as a video (WebCodecs, MP4), its run in a box at the end
  analytics.ts               Google Analytics from arsh.zip's /analytics.js (the arshdotzip repo has the ID): the events and what they carry
  settings.ts, settings-ui.ts  the player's settings and key bindings, and their page
  scene.ts, visuals.ts, ...  rendering, parsing, audio, UI
worker/index.js              Cloudflare Worker for /tm/data/: the library's manifest and files, the kits
worker/site-files.js         reads the site's own data for it
tools/game-server.mjs        the same /data for the dev and static servers
tools/blocks/                the block library: extract.c makes it from an install, deflate.mjs packs it as served, library.mjs opens it
tools/maps/                  making maps: tracks/ (tracks.mjs, add-track.mjs), kits (kits.mjs), the site's data (site-data.mjs), captures
blocks/                      the block library, packed (blocks/<pack>.blk.br)
tracks/                      each map's file (without its thumbnail) and author's run, which its kit is made from
tools/build-site.mjs         site build + AGPL source archive
tools/serve.mjs              production-build static server
wrangler.jsonc               Worker name, routes, asset directory
tests/                       Node and Chrome checks
slop-docs/MAPS.md            how a map is made, drawn and packed
```

Generated or ignored (never commit): `game-install/`, `build/`, `site/`,
`packages/web/dist/`, `.wrangler/`, `*.pak`, `*.bin`, `*.exe`, `*.dll`,
`*.Challenge.Gbx` (but the maps in `tracks/`, put there by `add-track.mjs`),
`*.Replay.Gbx`.

## How the page gets its data

On startup `packages/web/src/main.ts` reads `<base>data/maps.json` (the kits
the site has, each with its map's header) and `<base>data/game-manifest`. A
map of the game loads from its kit alone (`<base>data/kits/<name>.kit`, Brotli,
served with `Content-Encoding: br`), and the chunks of shapes it names
(`<base>data/shapes/<hash>.br`, shared by the kits, kept for good). A player's own map (a `.Challenge.Gbx`, or
the map inside a replay or a video) needs the block library: its packs are read
in byte ranges from `<base>data/game/Packs/<name>.pak` (`http-source.ts`),
deflated file by file (`deflated-packs.ts` unpacks them, so the engine reads
plain packs), and kept on the device.

## Published site

### Cloudflare resources

`wrangler.jsonc` is the source of truth:

- Worker name: `arshzip-tm`; entry `worker/index.js`.
- Routes: `arsh.zip/tm*` (the star: `/tm?map=...` too) and `arsh.zip/tm/*`
  (zone `arsh.zip`).
- Static assets: `site/` (the app under `site/tm/`, its data under
  `site/tm/data/`), read by the Worker as `ASSETS`.
- `run_worker_first`: only `/tm/data/game-manifest`, `/tm/data/game/*`,
  `/tm/data/kits/*`, `/tm/data/shapes/*` and `/tm/data/library/*` (refused: the library's copy is read
  only through the Worker) reach the Worker; every other path is a static asset.
- No bucket, no other binding: everything comes from the site.

### The site's data

`tools/maps/site-data.mjs` (run by `build:site`) writes `site/tm/data/`:

| Path | Contents |
|---|---|
| `kits/<name>.kit` | Each map's kit (version 2: its physics without its surfaces' arrays), made from `tracks/` (`tools/maps/kits.mjs`), Brotli. |
| `shapes/<hash>.br` | The kits' surface arrays in chunks they share, Brotli, named by their bytes: `Cache-Control: immutable`. |
| `maps.json` | `{ kits: { <name>: <its map's header> } }`, for the map list. |
| `library/_parts/packs/<pack>.pak/<n>` | The block library's packs, deflated file by file (`tools/blocks/deflate.mjs`), in parts of 4 MiB; the last part may be shorter. About 230 MB. |
| `library/wasmtm-index.json` | The index: part size, and each file's size and part count (`packlist.dat` is one part). |

The Worker serves `/tm/data/game/<path>` from the parts: GET and HEAD,
single ranges, multi-range `multipart/byteranges`, 416, 403 for `_`/index/`..`
paths, 404 for files not in the index. One part loader serves a whole
request, so a part is read once however many ranges fall in it (a cold load
asks for over a hundred ranges at once), up to six side by side, and kept in
the edge cache under `/tm/_parts/<version>/<partBytes>/<key>/<n>`.
`X-Wasmtm-Version` is the index file's ETag, made URL-safe: it names the
bytes, and the page puts it in every library URL.

### Cache and versioning contract

1. **The manifest revalidates on every visit.** It is `no-cache` and has an
   ETag; the page asks for it under `game-manifest?v=<GAME_CACHE_EPOCH>`.
2. **Library URLs carry `?v=<X-Wasmtm-Version>`.** A browser's HTTP cache
   can never answer a request for one version with another version's bytes.
   The device cache keys files by their plain path.
3. **The device cache is epoch-scoped.** `game-cache.ts` keeps ranges in
   IndexedDB database `wasmtm-library`, under the epoch `main.ts` passes
   (`GAME_CACHE_EPOCH` and the library's form, `-z1` for deflated); another
   epoch wipes it once. Store only bytes that own their buffer: IndexedDB
   keeps the whole buffer behind a view. Change the epoch when the library's
   form changes or a deployment may have stored bad bytes.
4. **The client groups ranges by the server's part size** (`X-Wasmtm-Part-Bytes`):
   at most 12 parts and 48 MiB per Worker request, 32 MiB assembled in the
   Worker, 4 range requests in parallel, to stay under a free invocation's
   50-subrequest and memory limits. Keep these in step with the part size in
   `site-data.mjs` and the Worker's `MAX_IN_MEMORY_BYTES`.

Kits are served `no-cache` with an ETag: a map opened again costs a 304.

### Deploying

`npm run deploy:site`:

1. Refuses if tracked files are modified (the source archive must match the
   deployed commit). Use `--allow-dirty` only for a local experiment.
2. Runs the TypeScript check and Vite build with `--base=/tm/` into
   `site/tm/`.
3. Creates `site/tm/source.tar.xz` from the current commit (AGPL offer;
   without `blocks/`, which is data).
4. Puts the data in `site/tm/data/` (`tools/maps/site-data.mjs`, above: the
   kits made first if they are not), and refuses any file over Cloudflare's 25 MiB.
5. Runs `npx wrangler@4 deploy`.

`tools/cloudflare-build.sh` is the same for Cloudflare's Git integration
(Workers Builds): it installs Emscripten 7.0.3 and CMake if missing, then runs
`build:wasm` and `build:site`. Keep its Emscripten version in step with the one
used for replay parity.

## Menus

A screen is an object with its element (`Screen` in `nav.ts`); `Menus` shows
one at a time and moves the focus, so a new screen needs no key or pad code of
its own: real `button`, `select` and `input` elements are enough. Say what is
special in `press()`. `live: true` keeps the map going behind it; otherwise
the race holds still and is not drawn. Name keys with `data-keys="action"` and
pad buttons with `data-pad="index"` or `data-pad-action="action"`, never with
fixed letters: both can be rebound, and pads differ.

## Tests

- `tests/units.mjs` — the app's own logic, module by module, in Node.
- `tests/page.mjs` — the page in Chrome with the published site's Worker and a
  stand-in game: loading and its failures, the device cache, records, ghosts,
  settings, the menus with keys and a gamepad, campaigns, a map's intro,
  hotseat, a lost graphics context. `--shots DIR` saves pictures. The stand-in
  has a sea, a lamp's beam and car lights, so their shaders are compiled too.
- `tests/replay-parity.mjs` — the Node WASM build reproduces native finish
  times for several replays.
- `tests/memfs-replay.mjs` — the browser WASM module loads A01-Race from
  in-memory packs.
- `tests/tas.mjs [ID ...]` — the tool-assisted runs listed in
  `tests/tas-runs.json` (24, all seven cars) through the browser WASM build;
  each must finish on its recorded time. Not part of `npm test`; run it only
  for physics changes (below). Replays embed whole maps, so only
  ids and checksums are committed: runs are downloaded from tmtas.exchange
  once (one a second) into `.cache/tas`. To add one, put its id, time and
  sha256 in the list.
- `tests/replay-corpus.mjs [FOLDER ...]` — every replay in the install (or
  the folders given, e.g. TAS runs fetched with the library's
  `tools/corpus/fetch_corpus.py --source tmtas`) through the browser WASM
  build, compared with the recorded race time. Not part of `npm test`
  (about two minutes). It sets aside replays that other game versions
  recorded (exever not 2.11.x). Last run: 264 of 267 match. B08-Endurance,
  CoastA1 and RallyA1 do not finish; the game itself may reject them,
  which is unverified. Tool-assisted runs on those three maps do match, as
  do all 69 Forever TAS runs last tried (through the live site's WASM).
- `tests/partial-packs.mjs` — partial-pack loading matches whole-pack
  loading for visuals and finish times.
- `tests/visuals.mjs` — maps produce parseable visual blobs.
- `tests/game-worker.mjs` — the Worker against a fake copy of the site's data:
  whole files, parts, single/multi ranges, 416, headers, HEAD, path safety,
  the manifest version, the kits.
- `tests/deflated-packs.mjs` — the block library as served (deflated file by
  file) reads back as the plain one: every pack, and three TAS maps' visuals
  and finishes. Needs `.cache/tas` (`npm run test:tas` fills it).
- `tests/browser.mjs` — real Chrome: replay-driven finish, checkpoints,
  respawn, restart, end screen, steering, ghost, several maps, and the
  later-visit "nothing requested again" check. Without a URL it starts Vite.
- `tests/load-time.mjs` — throttled cold/warm load timing.
- `tests/live-cache.mjs` / `tests/live-diagnose.mjs` — live-site cache and
  loading diagnostics.

Before committing a change that touches TypeScript or the Worker, run at
least:

```sh
npm --workspace packages/web exec -- tsc --noEmit
node tests/game-worker.mjs
npm run test:page
npm test
```

When a change can affect the physics, also rebuild the WASM and run the
tool-assisted runs; all of them must match before committing. That means
any change to `vendor/tmuf_physics/`, `native/`, `tools/build-wasm.sh`, the
Emscripten version or the compiler flags. Other changes do not need it.

```sh
npm run build:wasm
npm run test:tas
```

For a live deployment, also run `node tests/browser.mjs https://arsh.zip/tm/`
and inspect `node tests/live-cache.mjs https://arsh.zip/tm/` (the first
visit is cold and slow; the second should mostly come from IndexedDB).

## Troubleshooting

- **`tmuf_web_load_map failed (-2)`**: `tmuf_track_load` failed. Look at the
  preceding `tmuf_web: track:` line in the console for the real cause. A
  fresh Chrome profile loading fine while an existing one fails points at
  stale cached bytes: clear site data for `arsh.zip`, or raise
  `GAME_CACHE_EPOCH` and redeploy (the new URLs and epoch make old bytes
  unreachable).
- **The player's own maps do not load**: the manifest request failed or the
  site has no `data/library/wasmtm-index.json` (`blocks/` missing at build
  time). Check `curl -sI https://arsh.zip/tm/data/game-manifest` for 200,
  `X-Wasmtm-Version` and `no-cache`.
- **Manifest changes do not appear**: the isolate may hold the old index for
  up to 60 s. Do not redeploy just for that.
- **`Too many subrequests`**: a request covered too many parts. Lower the
  client's `MAX_PARTS_PER_REQUEST` / `MAX_PART_BYTES_PER_REQUEST`.
- **Live Worker logs**: `npx wrangler tail arshzip-tm`.

## Editing guidelines

- Keep the original's files out of git and out of `site/`. Never use `git add -f` on
  the ignored patterns.
- Do not modify `vendor/tmuf_physics/` casually; it is a vendored upstream
  (see `vendor/tmuf_physics/UPSTREAM.md`). Changes to the shim or WASM flags
  need a full replay-parity run.
- If you change the part size, the library's form, the Worker or the cache
  format, update this file and the relevant docs in the same change.
- `build-site` only checks tracked changes. Commit your work before
  deploying, so `source.tar.xz` matches what is served.
- The repository is AGPL-3.0 because it combines with `tmuf_physics`.
  Keep the source offer (`source.tar.xz`) working.
- Match the surrounding code style: small modules, direct names, comments
  that explain the reason for a choice, no unnecessary dependencies.
- When changing what the site serves, think through old browsers: change the
  cache epoch if stored bytes may be stale, and keep the version token in the
  library's URLs.

## Further reading

- [slop-docs/MAPS.md](slop-docs/MAPS.md): the maps, one folder each in `packages/web/src/look/maps/`, and how to make another (reuse what is there; physics and TAS runs must match exactly).
- `README.md` — what it is, how to build it, credits.
- `native/shim/*.c` — the WebAssembly shim's interface, in its comments.
- `vendor/tmuf_physics/UPSTREAM.md` — upstream provenance and pin.
