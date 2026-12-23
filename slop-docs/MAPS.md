# Making a map: everything needed to do the next one

wasmtm's 422 maps, shown at `arsh.zip/tm/`, are each a folder of their own.
Their layouts (and so their physics) are those of the Nations, StarTrack and
United campaigns; everything drawn and heard is this game's own. This note is for
whoever makes the next map. Read it first, then only the files it sends you
to; nothing else in the repository has to be read.

## Two rules before anything else

1. **The physics and TAS runs match the original exactly.** The same inputs
   give the same car state at every tick and the same finish time as the
   original game. "Nearly the same" is a failure. A map is not done until
   the `trace()` sums of both pages are equal for the map's replay and for at
   least five seeds (see "Proving it"). If they differ, the map has
   touched something it must not: find that, do not adjust the physics.
2. **Reuse the earlier maps; do not start from nothing.** Begin with the
   code in `packages/web/src/look/` and the tools in `tools/maps/`. Light,
   sky, shadows, haze, water, mirror, trees, noise, the road's edge map, the
   materials of each role, the car's light and the plug into the loader are
   there and work. Write new code only for what this map has and no earlier
   one had, and put it where the next map can use it too. A new mood is mostly new numbers (sun, sky
   colours, land, grading) in the same code. A01 must look as before
   afterwards: compare the same `shots.mjs` views from before and after.

## The contract

- **The physics never learn of it.** The WASM engine, the track's and car's
  physics, the 10 ms ticks and the inputs are the same, to the bit. Only what three.js draws is
  exchanged, in `packages/web/src/look/`. Never touch `vendor/`, `native/` or
  the map to make a look work.
- **A map loads no file of the game.** The checkpoints are a
  camera's shutter (CC0), limited and soft-clipped to be as loud over 100 ms as the game's
  checkpoint sound (about -10 dB; `tools/maps/checkpoint-sounds.py`).
  The tyres' roll, the wind and the synth engine's off-throttle hum are kept
  low: they drone on off the throttle.
  It has one file of its own, the kit (below), and its own car, sounds
  and picture.
- **What can be driven on or hit keeps its exact shape.** A map uses
  its layout's meshes, vertex for vertex, with new materials. It leaves out
  only what a car cannot reach, or what is replaced by ground at the same
  height (Stadium: y = 9). Additions (trees, houses, balloons) have no
  collision, so they stand away from the road: trees 42 m or more.
- **No game assets in the repository.** Every picture is made in code. The
  files captured for the workbench are the game's: keep them out of git. The
  maps' layouts are the exception (`tracks/`: each map's file, its thumbnail
  left out, and the author's run), with the block library (`blocks/`) their
  shapes and physics come from: no picture, sound or model of the game.
- This code is downloaded with the first map (`await import('./look')`).

## The kit: the one file a map loads

`kit.ts` (`writeKit`, `readKit`) describes it: the track's physics as the
engine has them in memory (`native/shim/tmuf_web_kit.c`), the
track's pieces by role, the wheels' places, the header (medal times, names) and
the author's inputs. A01's is 12 MB.

No kit is in git: `npm run build:kits` (`tools/maps/kits.mjs`) makes every one
in Node from `tracks/` and the block library, through the page's own WASM and
`look/bake.ts` (Vite's SSR), into `build/kits/`, and `build:site` puts them in
the site. All 422 take about five minutes on two cores; they are made again
only when `tracks/`, `blocks/`, `look/`, the WASM or the tool change. Made from
the map's file and the library, the physics is byte for byte the one baked from
the game's files before (all 422), and so are the pieces; 21 kits differ, only
in their clips, which now have what the code reads today (`anchorVis`, and
PlatformC1's and PuzzleA4's clips). `--check DIR` compares each with DIR's.

The physics is nearly all its surfaces' arrays (cells 48%, triangles 36%,
vertices 8%), and maps share blocks: of 2.5 GB of them over the 422 kits only
222 MB are distinct. So a kit (version 2) leaves them out, and they travel in
chunks the kits share (`data/shapes/<hash>.br`, Brotli; each kit's chunk holds
the arrays no kit before it had, by name). `kit.ts withShapes` puts them back:
the engine gets the physics as written. A chunk is named by its bytes, so a
browser keeps it for good. A01 costs 0.35 MB of kit and 1.9 MB of chunk (2.2 MB
before); the first 30 maps by name need 44 MB of arrays instead of 182 MB. A
build can take chunks of the same name from an earlier site instead of packing
them again (`WASMTM_REUSE=https://.../tm/data/shapes/`).

To add a map: `node tools/maps/add-track.mjs <name> <map.Challenge.Gbx>
[<author.Replay.Gbx>]` puts its file (without the thumbnail) and run in
`tracks/`; its look is a folder (below). `npm run dev` bakes a kit when it is
first asked for (whole, version 1, in `build/kits-dev/`).

A kit also carries the map's in-game clips (`clips` in its
head: the cameras they change to, map-cameras.ts; B13's loops go to the car's
own view) and their texts, fades and shakes (`scenes`: story.ts `plainScenes`,
played on every map; D02, StarCoastD4, StarRallyA1, StarIslandC1, kept in their
runs). A kit without them races with the race's camera only.

A kit carries a fingerprint of the structs' layout: one that does not fit the
engine is refused, and the console says so.

## One folder for each map

`packages/web/src/look/maps/<map's name>/` is a whole map:

- `index.ts`: gives a `MapDesign` by default (`design.ts`): its `place` and
  its `build()` (the things to draw). It is a chunk of its own, loaded when the
  map is raced.
- `picture.jpg`: 768x432, for the menu.
- whatever else it needs. Nothing outside the folder knows of it.

**Put a folder there and the map is in the game; take it away and it is not;
swap the folder for another and it looks different.** `maps.ts` finds the
folders by itself. The only other thing is its map in `tracks/`.

**Maps never import from each other, and what makes up a look is copied, not
shared**: each folder has its own track materials, land,
trees and props, so a change to one map cannot touch another. Do not "tidy up"
the copies into a common file. Shared is only what has no look: the loader,
light and shadows, noise, the car.

Kits name the pieces by the original's pictures (`stadium.ts`: `roadd`,
`roadborderd`, `dirt1`...; the gates' boards are `sign` with a `word`), so any
look fits any of them and **a new look needs no new kit**. Only A01 and A02 are
older: they have a `role()` of their own, and a kit that fits only that.

| Shared (`look/`) | What it does |
| --- | --- |
| `maps.ts` | finds the folders; kits' names |
| `index.ts`, `design.ts` | `buildLook`: light, then the map's `build()`, then the still shadows |
| `place.ts` | `Place`: line, sun, sky's colours, haze, shadow's box, grading |
| `light.ts` | sun, sky, shadow of all that stands still, sky occlusion, haze, and `inTheLight()` |
| `clouds.ts` | heaped clouds, marched through once as the sky is painted into its cube map: a frame pays nothing for them. How much cloud, and its colours, are `place.ts`'s `sky.cloud` (`from` 2: none, as in space) |
| `grass.ts` | grass that stands on a map's land, in a square that goes with the camera (one drawing; `Terrain.grass`), and blades cut out of the original's cards (Rally's fields) |
| `line.ts` | the driven line: a point every 9 m; `nearest(x, z)` gives distance, across, along and direction |
| `ground-map.ts` | two pictures from above: distance to the road's edge (exact, negative outside), place along the line. **Assumes the road never crosses over itself** |
| `pieces.ts`, `road-paint.ts` | many pieces as one mesh; the gates' words; chequers, grid and checkpoint lines |
| `noise.ts`, `mirror.ts` | noise as numbers and as tiling pictures, `random(seed)`; the scene from below a water's surface |
| `around.ts` | what the car's paint shows of the world around it as it drives: three small cubes, one side drawn at a time |
| `roles.ts`, `kit.ts`, `bake.ts` | the pieces; the kit read and written |
| `car.ts`, `sounds.ts` | our own car, on the wheels' places the physics have; skids, hits and signals from free recordings (`public/vendor/sounds`, `tools/maps/sounds.py`). **Signals are blunt: a dull thud, no tune, nothing that rings, and there is no music in races**. The checkpoints click like a camera's shutter: a map asks for no sound of the original's |
| `dress.ts` | puts it all in the place of the game's own |

### What is in a folder (A03 and later)

| File | |
| --- | --- |
| `theme.ts` | the track's colours and how much it glows: begin here |
| `land.ts` | what the land is like: its colours, how many trees, where the lake is |
| `place.ts` | the sun, the sky's colours, stars, moon, aurora or planet (`sky.extra`), `fill` and `lamps` (the car's) for the dark, haze, grading |
| `track.ts` | a material for every picture of Stadium. Markings follow the uvs, so they are right in loops and on walls |
| `scenery.ts` | the setting itself |
| `ground.ts` | where the land has holes (from the kit's own `grass1`), how far the track is |
| `terrain.ts`, `sea.ts`, `scatter.ts`, `rocks.ts`, `props.ts`, `signs.ts` | what the setting is made of |
| `trees.ts` | broad trees, spruces, cypresses, palms: a dark heart, and small cards round it with leaves cut out of them (one picture, made there). Their normals are the crown's, not the card's. A plain shape for those far from the road and from where the author drove (`scatter.ts`) |
| `walls.ts` | walls as a shader: windows that lie in them, a room behind each, the sky in the glass (`v2Window`, `v2Building`). `wholes()` says which building a wall is of, so it is of one kind |
| `houses.ts`, `towers.ts` | a village's houses; a city's towers |

### Which setting is where, to copy from

| Setting | `scenery.ts` like | Examples |
| --- | --- | --- |
| valley with mountains, lake, woods, village | A08 | summer A08 C06, autumn A15 C15, blossom B02 C01, fields and windmills B03 D01, snow A12 B08 |
| island in the sea: palms, rocks, sails, lighthouse | A03 | green A03 A06, dry with white houses A04 B07 |
| city round a park | A07 | night A07 B14, dusk A09 C12 |
| desert | A11 | red rock A11 B01, dunes and an oasis A14 C02, white C04 D02 |
| ash and lava | A05 | A05 C07 D13 |
| no air, a planet in the sky | A13 | grey A13 C08, red B04 D09 |
| older, each by hand | | A01 (evening in the mountains, water with reflections), A02 (red desert, a train) |

StarTrack's Stadium maps (`StarStadiumA1`...) are made the same way, from the
same settings.

### The other environments: the original's shapes, our own materials

Desert, Coast, Rally, Snow, Island and Bay (StarTrack's other 126 maps) are not
an empty square to build a world round: their hills, cliffs, houses and docks
are the track. So their folders keep every shape of the original (the kit names
each piece by its picture, as `role()` in `index.ts` says, and leaves out only
the original's sky and painted shadows) and draw it with materials of their own:

| File | |
| --- | --- |
| `track.ts` | `KINDS`: what each of the environment's pictures is here (road, stone, facade...); `LOOKS`: how each kind is drawn |
| `theme.ts` | the colours |
| `foliage.ts` | the original's trees were flat pictures; here each is a tree of ours (`trees.ts`) where it stood and as tall (`TREES` in `track.ts` says which pictures) |
| `index.ts` | the kit's names, where shadows are sharp, and for Rally and Snow land beyond the map |
| `place.ts`, `signs.ts` | the sky and light; the words on the boards |

Where the original had something at a place in its picture (a road's lines, a
board's word, an arrow), the material draws ours at that place of the uvs; the
rest is drawn from where the piece stands and which way it faces (asphalt on
top, a wall below). To see what a picture had where, render it from a local
copy of the game in the page (never into the repository or the site): its
textures are on the original's materials (`userData.textures`).

Each environment's folders are copies of one another; a new map of one is its
neighbour's folder with its own `place.ts` and `theme.ts`. Examples: Desert
`StarDesertA2`, Coast `StarCoastC4`, Rally `StarRallyA3`, Snow `StarSnowA2`,
Island `StarIslandD3`, Bay `StarBayE`.

Skies to copy from `place.ts`: morning A03, noon A04, evening A01/B06, mist B11,
storm B12, night A07, space A13.

Look rules, the bar being A01 and A02:
- no purple, golden or burning skies: they read violet or "piss yellow". The
  low orange sun washes the whole map one colour. Evening means A01's sky.
- no wet road (`WET` in `theme.ts`) except A07's: its patches of shine look
  like spots. The road is dark asphalt (Stadium `ROAD` 0.075 to 0.15, near
  A01's), so the white lines, blue zones and edges stand out on it.
- after a change of look, draw `picture.jpg` again.

**A new look for a map**: copy another map's folder over it, change `id` in
`place.ts`, then `theme.ts`, `land.ts` and `place.ts`; no kit, no capture, no
upload. Draw it with `shots.mjs` and replace `picture.jpg`.

### The site's own files

Every file the page asks for is the site's own, which `build:site` puts in
`site/tm/data/` (`tools/maps/site-data.mjs`) from the repository alone: the kits
(`data/kits/<name>.kit`) and their shapes' chunks (`data/shapes/`), made from
`tracks/` (above), `maps.json` (which kits there are), and the block library
(below) in `data/library/`, which `worker/index.js` serves at
`/tm/data/game-manifest` and `/tm/data/game/`. The dev server answers the same
paths from `build/kits/` (or baking a kit when asked) and `blocks/`. Files are
asked for one map at a time.

### The block library: the player's own maps

A map file names its blocks and where they stand, nothing of their shapes;
those, and the cars' physics, are in the game's packs. `blocks/<pack>.blk.br`
holds every file of them the physics and the shapes need, in plain bytes, and
none of the game's pictures, sounds, music, fonts, shaders or menus (the one
picture kept, the cars' contact map, is one the physics reads). The library
opens it as it opens a pack: `native/shim/tmuf_web_blocks.c` wraps
`tmuf_pack_open` and `tmuf_packlist_parse` (`-Wl,--wrap`, as the other pack
wraps), and the library's code is unchanged. Made from an install with
`tools/blocks/build.sh GAME_DIR` (`extract.c` reads each file through the
library's own parser, which the packs' cipher needs, then `pack.mjs` packs them).

Checked against the packs themselves: all 404 replays of the install and the
TAS runs give the same result tick for tick (`tmuf_sim` built both ways), and
`tests/replay-corpus.mjs` and `tests/tas.mjs` with `WASMTM_GAME` set to a folder
whose `Packs/` is the library (`build/blocks/install`, `tools/blocks/library.mjs`)
give the same as with the game: 264 replays match, the same three differ, and all
24 TAS runs finish on time.
Without `WASMTM_GAME` the tests read the library (`tests/lib/harness.mjs`): the
TAS runs need nothing but the repository.

The pictures, sounds and music are left out but keep their names, with no bytes,
and `blocks/pictures.txt` lists the names of the game's pictures under GameData
(the index's manifest: the page makes an empty file of each). A material names
its pictures, the library resolves a name only if the file is there, and our look
tells the pieces apart by those names (`look/roles.ts`): without them a player's
map had no pieces at all, only the ground. With them its visual blob is the
game's (5347 to the byte; A01 and 5876 differ in 5 bytes of one material).

The site serves it deflated file by file (`tools/blocks/deflate.mjs`, WTBLOCKZ:
a table of each file's plain and deflated place, the plain head, then each file
deflated on its own, 241 MB for the 528 MB library), and the page reads it
through `deflated-packs.ts`, which asks for the deflated files a range lies in
and unpacks them (`DecompressionStream('deflate-raw')`), so the engine still
sees plain bytes. A map reads scattered files, so whole compressed parts would
fetch more than the plain ranges (5347: 8.8 MB plain, 17 MB in 256 KiB Brotli
parts); file by file it is 3.1 MB. `tests/deflated-packs.mjs` checks every pack
whole and three TAS maps' visuals and finishes against the plain library (51 MB
read plain, 23 MB deflated, for the three).

### Colours, and showing the way

The stadium maps (`theme.ts`) give each colour one job, the same on every map,
and keep the build neutral (subtle and sober, the track's path clear): light road, graphite barriers with a white top, the zones blue, START
green, FINISH black and white, turbo orange, the map's own colour on its trims,
checkpoints and blown-up shapes only. `restyle.py` in the workbench made them so.
The barriers carry a thin row of small chevrons; one stretch in three, and the
boards (`screen`), carry our own lettering instead (`panelsPicture` in
`signs.ts`: WASMTM, the map's name, the campaign's), never the original's logos.
They point the way the race goes, not the way the original's lettering read
(an original block set down backwards read against the race): `look/way.ts`
asks each stretch of barrier (what hangs together in one block) which way the
author's run (`LookOptions.path`, driven once as the kit loads) goes on its road:
the one in its block and at its height, not another beside or below it. It gives
the `v2Way` attribute: +1, -1 (the picture's rows 4 to 7, arrows the other way,
words still readable), or 0 where the race crosses the barrier, stays away from it
(40 m) or goes by it both ways: there no arrows, as they would lead nowhere (B07's
water channels). A map without a run has none either. A board (`screen`) is one
picture and one way all over (`boardsOf`), and gets whole rows of the picture: the
original's boards take half of theirs, or from the middle of one to the middle of
the next, which cut our words and turned the arrows into strokes. Road signs
(Desert, Coast, Island) point where the race goes in the next 50 m (`signsOf`), and
boosters' chevrons run the way they push (`pushGlsl`; which of u and v that is was
checked against every author's run). Rows 8 to 11 of the picture
have no arrows, for boards the race does not run along, and from behind a board
reads the right way round.

### United

United's maps are made as StarTrack's are: a Race map's folder is a copy of
StarTrack's for its environment (`BayB1` of `StarBayB1`'s kind, `StadiumA1` of
`StarStadiumA1`'s), and Platform, Puzzle and Stunts maps take the folder of the
environment each is in. `maps.ts` turns the folder's name into the map's id.
Most Platform and Puzzle maps, and a few others, have no author's replay: the
tools (`trace`, `bake`) take that as an empty run, the kit has no ticks, and the
physics is checked by the five seeded drives alone.

### Pictures

`picture.jpg` is 512 by 288 and top first (the map files' own pictures are
bottom first, which is why the stylesheet turns those over and not these:
`upright` on the card). The site's `source.tar.xz` must stay under the 25 MiB a
Cloudflare asset may be; `build:site` refuses to build it larger.

### The zones beside the road

The kerbs (`stadiumroadcircuitborderd`, KERB in `theme.ts`) are the original's
blue and white on every map, and no other colour of a map comes within 40
degrees of hue of that blue: a player must tell them from screens and lights at
a glance. They are KERB's only use. A new map's theme is checked with
`zones.py` (in the workbench, not the repository); its colours are moved, never
the zones'.

## The player's own maps

The player's own maps (`uploads.ts`, "My maps") are
dressed the same way: their shapes, from the game's files, dressed as one
map of their environment dresses its own (`uploadLook` in
`look/maps.ts`: A03-Race for Stadium, SnowA1, DesertA1, RallyA1, BayA1, CoastA1,
IslandA1), with this car and these sounds. Those maps' looks are built from the
parts they are given, so they fit any map of the environment; changing one of
them changes the uploads too. A dropped `.Replay.Gbx` is watched:
its map is the library's of the same uid if there is one, else the map it
carries (`tmuf_web_replay_map`), kept with the others; the run's way gives the
arrows theirs (`MapLoader.runFor`). `car.ts` knows nothing of a map's
light: it gets a `CarLight`, `inTheLight` on one of our maps and `plainLight`
(`plain-light.ts`) on any other; `shadowOf` there draws the car's shadow from
above. Under another environment's wheels the body is stretched to fit (`fit`).

## How it plugs in

`map-loader.ts`, in `load()`:

1. `hasDesign(name)` (`look/maps.ts`) and the kit is there: `loadKit()`. The
   engine makes its track from the kit, `makeCar()` the car and `sounds.ts` the
   sounds (`own:...` names). No pack is opened.
2. Without a kit: `openPacks()`, the engine loads the map, and the track's set
   is put aside so that only the car is built from the game. `partsOf(set, map)`
   (`dress.ts`) gives the pieces as `Part { role, word?, geometry, matrix }`, in
   world coordinates. `bake.ts` writes these same parts into a kit.
3. `buildLook(renderer, map, parts, options, rest)` gives a `Look`: `group`, `dome`,
   `environment`, `sun`, `post`, `update(seconds, car)`, `reflect(...)`,
   `restore()`, `dispose()`.
4. `dress(mapScene, look)` puts them into the `MapScene`, gives a car of the game
   our maps' light (our own has it: its materials' keys start with `v2-`),
   and widens the sun's shadow camera so that the car throws a real shadow.

`main.ts`: after a load `post.setHdr`, `post.autoExposure = false` and
`map.look.post`; each frame `look.update` (in `followCamera`) and `look.reflect` (in
`draw`); `QUALITY[...].look` says how finely it is built.

## The road to a new map

(For a Nations map see "A new look for a map" above. This is for one that has no
kit yet.)

1. **Capture the original.** This needs the original's own files and its
   look, which this repository does not serve: open the map on a page that has
   them (the original game's look, with its packs and pictures), wait until
   `__wasmtm.map && !__wasmtm.loading`, and run `tools/maps/capture.js` in the
   page: it saves `<map>-shape.data` and `<map>-run.json`. Also note `trace()`
   and `trace(1..5)`: the sums to match. Baking a kit (`__wasmtm.bake()`, above)
   needs such a page too.
2. **Look at it**: a picture from above and six along the track. Then
   `python3 tools/maps/survey.py SHAPE RUN` lists each picture with its area,
   how level it lies, its bounds and its uv range, and draws `top.png`.
3. **Choose a setting** that suits what cannot be changed (a dirt road, a
   castle) and is unlike the other maps. Every solid thing needs a meaning in
   it: A02's inflatable trees became spires of layered rock.
4. **The folder**: `place.ts` with the points `python3 tools/maps/line.py RUN`
   gives and the sun where it lights the best moments; `role()` for every
   picture of the survey. Ask: can a car touch it? Then it stays. A picture
   can be on things by the road *and* on the stadium: use `box()`.
5. **Draw without the game**, again and again:

   ```
   CHROME=... node tools/maps/shots.mjs SHAPE RUN out.png --map A02-Race "ride(1200)" "ride(8500)" "view([300,260,900],[600,60,400])"
   ```

   `ride(ms)` is the player's view that far into the author's run. Eight views on
   one sheet cost far less than the same views one by one. Shader errors are
   printed. Holes in the track are pieces without a role.
6. **Its picture and its map** (`add-track.mjs`, "The kit" above); run the app
   and compare the sums.
7. **Push** (a push to `main` deploys in a few minutes), and
   look at it live. If the other maps' shared code changed, compare the same
   `shots.mjs` views of them from before and after.

## The shader pieces

All materials go through `inTheLight(material, shadow, key, extra)`. It adds
the still shadow, sky occlusion, the dark under the car and haze to a
`MeshStandardMaterial`. `extra.surface` is GLSL that runs once the surface's
values are known. It may read `v2World`, `v2Up` (world normal), `cameraPosition`
and may change `diffuseColor.rgb`, `roughnessFactor`, `metalnessFactor`,
`normal` (view space), `v2Glow` (added light), `v2Direct` (sun, 0..1), `v2Sky`
(sky, 0..1), `v2Tint` (the sun's colour on it). `cheap: true` is for rough
things that cover much of the screen (no `envMap`, four shadow samples). Every
different shader needs its own `key`.

In the track's shaders: `v2Edge` (metres to the road's edge, positive inside),
`v2Way` (across, along, direction x, z), `v2Noise` (rgba: broad, finer, grain,
streaks), `v2Band(x, from, to)`, an antialiased band. For a band in `fract(s)`
use `v2Bands(..., fwidth(s))`, or a dotted line shows at each wrap.

Useful facts of Stadium's uvs: the flat kerb (`StadiumRoadCircuitBorderD`) has
v 0.5 at the road to 0.76 outside and u = 1 per 16 m; the walls (`RaceAd8x1A`)
v 0.5..1 from bottom to top and u = 1 per 32 m; the gates' signs use 0..1.

## What went wrong once (do not do it again)

- **GLSL**: `flat` is a keyword; `smoothstep(a, b)` with a > b is undefined;
  `pow` of a slightly negative number is NaN, and the bloom turns one NaN
  pixel into a black square; `gl_FragColor[i]` needs a constant index.
- `THREE.MathUtils.smoothstep(x, min, max)` returns 0 or 1 for min > max: write
  `1 - smoothstep(x, small, large)`. Trees stood in the lake.
- A cube map drawn by `CubeCamera` is sampled with the direction as it is.
  Flipping x put the sunset's glow on the wrong side.
- Half floats are 1 to 2 m coarse at 2000: "along" needs a whole float texture
  (`OES_texture_float_linear`), or painted arrows get saw teeth.
- Road edges from a raster are never clean. `ground-map.ts` takes the
  triangles' sides that have road on one side only, tested 6 cm to each side.
- The girders end level with the road and glint through it as white dots;
  they are drawn 0.2 m lower.
- `buildGeometries` calls `key` twice for each instance: it must not count.
- Black rubber in a yellow light looks green: `dress.ts` takes care of it.
- Sky occlusion with a few random samples is noisy on walls; blurred heights
  and their squares (`StillShadow.roofs`) are smooth and cheaper.
- Cloudflare: a route without a star does not match an address with a query
  (`/tm?v2` was the blog's 404), hence `arsh.zip/tm*`.
- A piece of the map may lie lower than the ground round it (A02's road): the
  land must have a hole there.
- Vite locks its folder: a second dev server in the same clone ends at once. And an
  edit to the sources reloads every page that a script has open there: run long
  jobs from a second clone.
- A local WASM build must wrap the two pack readers (`tools/build-wasm.sh`), or
  files it lacks are not reported and a map loads without its blocks.
- `git` ignores `*.bin`: never name an asset so.

## Proving it, and tests

In the page:

```js
await __wasmtm.trace()      // the map's replay, every tick, nothing drawn
await __wasmtm.trace(1)     // made-up inputs from a seed
```

Compare the replay and seeds 1 to 5. `sum` covers every number of the car's state at every tick: equal sums, equal
runs. A01: `61ad3113` for the author's run (finish 24540 ms), `aca361a1` for
seed 1. A02: `cf0932b9` (16250 ms) and `952a17a2`. `last[16]` is the finish time.

```
npm --workspace packages/web exec -- tsc --noEmit
npm run -s test:units
CHROME=... node tests/page.mjs      # about four minutes; run it in the background
```

`tests/page.mjs` runs with a stand-in for the game and checks that it shows
our map, with a kit and without, that a kit asks for nothing of the game,
and that it is drawn.
`npm run build` needs the WASM build, which a fresh clone does not have: the
deploy makes it.

## Speed

At 1920x1080 with 4x MSAA on an M2 the original A01 takes about 28 ms to draw
from the start line and ours 9 to 18 (timings there are noisy; take the
best of several). Building takes 2 to 4 s. What costs most: the fragment
shaders of land and road, the number of tree triangles (about 0.7 million), the
shadow samples (four, a smooth tent, no noise), and the water's mirror (a second, half-size drawing; off at
low quality). Measure by hiding one object at a time and timing
`post.render` followed by a one-pixel `readPixels`.

A browser pane that is hidden runs the page at about two frames a second. That
is not the map: pause the race, place `__wasmtm.camera` yourself and call
`__wasmtm.post.render(scene, camera)`.

After the scene (`post.ts`): the glow is a chain of ever smaller pictures, whose
alpha carries how bright a pixel's surroundings are; the exposure can lean on that
(`local`), but does not (0): at 0.22 it lifted every shadow, and days looked washed out. Corners are darkened
from the depth at half size (`occlusion`; off at low quality). Both are set for
every map in `look/index.ts` and may be set in a map's `place.ts`.

The sun's light in the air (`shafts`) is worked out at an eighth of the size, only
with the sun in the picture and an open sky (`look/index.ts shaftsOf`), and grows
with the distance: nothing is laid over the car. The asphalt picture's alpha is a
lawn, for all that is grass.

What keeps it cheap: the land is in tiles and the trees in squares, so those out
of sight are not drawn, and trees far off are plain shapes (`foliage.ts`,
`scatter.ts`); land, sea and sky are drawn last (`renderOrder`), where nothing
else is; the noise pictures are made once for all maps. Nothing here reads back
from the graphics card.

## Looks: what made the difference

In this order: one strong low sun with real shadows; a sky, haze and
reflections that all come from the same function (`v2Air`); crisp painted lines;
complementary colours (warm light, cyan lamps); large things far away for
depth; a light range above white (`setHdr`) with a fixed exposure; and small
life (village, boats, balloons) only at the end.
