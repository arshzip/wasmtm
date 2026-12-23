<p align="center">
  <a href="https://arsh.zip/tm/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/readme/logo-dark.svg">
      <img alt="wasmtm" src=".github/readme/logo-light.svg" width="300">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://arsh.zip/tm/"><img alt="Play" src=".github/readme/play.svg" height="40"></a>
  &nbsp;
  <a href="https://arsh.zip/tm/about"><img alt="About" src=".github/readme/about.svg" height="40"></a>
  &nbsp;
  <a href="https://www.youtube.com/watch?v=VJxMDuB2VZA"><img alt="Trailer" src=".github/readme/trailer.svg" height="40"></a>
</p>

<br>

<p align="center"><a href="https://arsh.zip/tm/"><img alt="A car leaving the start line" src=".github/readme/hero.webp" width="720"></a></p>

<br>

<h3 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/h-physics-dark.svg">
    <img alt="Physics" src=".github/readme/h-physics-light.svg" height="44">
  </picture>
</h3>
<p align="center"><b>Accurate physics,<br>checked against 264 author runs and 24 TAS runs. Your muscle memory works here.</b></p>
<p align="center"><img alt="A finish, with the medal times" src=".github/readme/finish.jpg" width="720"></p>
<br>

<h3 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/h-maps-dark.svg">
    <img alt="Maps" src=".github/readme/h-maps-light.svg" height="44">
  </picture>
</h3>
<p align="center"><b>Familiar layouts with a fresh coat of paint, plus new skies (!)</b></p>
<p align="center"><img alt="Eight environments: Stadium, Desert, Coast, Snow, Island, Bay, Rally and a night map" src=".github/readme/maps.webp" width="720"></p>
<br>

<h3 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/h-ghosts-dark.svg">
    <img alt="Ghosts" src=".github/readme/h-ghosts-light.svg" height="44">
  </picture>
</h3>
<p align="center"><b>Race against your best or upload a Replay.Gbx to race against another run</b></p>
<p align="center"><img alt="Racing the author's ghost" src=".github/readme/ghost.webp" width="720"></p>
<br>

<h3 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/h-video-dark.svg">
    <img alt="Video exports" src=".github/readme/h-video-light.svg" height="44">
  </picture>
</h3>
<p align="center"><b>Up to 1080p at 60 fps, and driveable: drop one back in, watch it from any camera,<br>pause anywhere and hit <i>Drive from here</i>.</b></p>
<p align="center"><img alt="The replay viewer" src=".github/readme/viewer.jpg" width="720"></p>
<br>

<h3 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/h-byoram-dark.svg">
    <img alt="BYORAM" src=".github/readme/h-byoram-light.svg" height="44">
  </picture>
</h3>
<p align="center"><b>Bring your own replays and maps. Drop a <code>.Challenge.Gbx</code> to race it,<br>or a <code>.Replay.Gbx</code> to watch it. Export as <code>.Replay.Gbx</code></b></p>
<p align="center"><img alt="The main menu, with My maps" src=".github/readme/menu.jpg" width="720"></p>
<br>

<h3 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/h-goals-dark.svg">
    <img alt="Goals" src=".github/readme/h-goals-light.svg" height="44">
  </picture>
</h3>
<p align="center"><b>Short loading times + fast performance on a wide range of devices.<br>Accurate gameplay (TAS times must match to the millisecond).</b></p>
<br>

<h3 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/h-issues-dark.svg">
    <img alt="Known issues" src=".github/readme/h-issues-light.svg" height="44">
  </picture>
</h3>
<p align="center"><b>Stunt maps are not supported (yet).<br>Puzzle maps are not supported (yet).</b></p>
<br>

<h3 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/h-planned-dark.svg">
    <img alt="Planned" src=".github/readme/h-planned-light.svg" height="44">
  </picture>
</h3>
<p align="center"><b>A track editor.<br>Multiplayer.</b></p>
<br>

<h3 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/h-build-dark.svg">
    <img alt="Build" src=".github/readme/h-build-light.svg" height="44">
  </picture>
</h3>

```sh
npm install
npm run build:wasm   # needs Emscripten
npm run dev          # http://localhost:5173
```

Everything it needs is in the repo: each map in `tracks/`, and the block
shapes all maps are built from in `blocks/`. The first `npm run build:kits`
makes each map's kit from them (a few minutes); `npm run dev` also makes a
map's kit when you first open it.

<br>

<h3 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/h-credits-dark.svg">
    <img alt="Credits" src=".github/readme/h-credits-light.svg" height="44">
  </picture>
</h3>

- [Teero888/tmuf_physics](https://github.com/Teero888/tmuf_physics): the
  physics, vendored in `vendor/tmuf_physics` (AGPL-3.0).
- [adonis-singh/TMNF-C](https://github.com/adonis-singh/TMNF-C): a reference
  for the physics.
- [three.js](https://threejs.org) and [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) (MIT).
- [markeasting/engine-audio](https://github.com/markeasting/engine-audio): the
  engine's BAC Mono loops (MIT).
- [Antonio-R1/engine-sound-generator](https://github.com/Antonio-R1/engine-sound-generator):
  the synthesized engine (MIT).
- [Car tire squeal skid loop](https://opengameart.org/content/car-tire-squeal-skid-loop)
  by Tom Haigh (audible-edge), looped by qubodup: the skids
  ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), filtered).
- [Camera Shutter](https://freesound.org/s/170229/) by roachpowder: the
  checkpoints (CC0).
- Kenney's [Interface Sounds](https://kenney.nl/assets/interface-sounds) and
  [Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing): the
  menus, countdown, finish and crashes (CC0).

<br>

<h3 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/h-license-dark.svg">
    <img alt="License" src=".github/readme/h-license-light.svg" height="44">
  </picture>
</h3>

[AGPL-3.0](LICENSE).
