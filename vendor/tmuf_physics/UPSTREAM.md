# Vendored `tmuf_physics`

- Source: https://github.com/Teero888/tmuf_physics
- Commit: `9227640bc0089ad61c980a8ccf8caf8ee03e40c7`
- Date copied: 2026-12-05
- License: AGPL-3.0 (see `LICENSE` in this directory)

Only the upstream tracked files `src/`, `include/`, `tools/`, `tests/`,
`docs/`, `CMakeLists.txt`, `LICENSE` and `README.md` were copied. The `.git`
directory and GitHub workflow files were not. Since then upstream's working notes,
`docs/status.md` and `docs/performance.md`, were removed.

## Local modification

In `CMakeLists.txt` the x86 floating-point flags are guarded against
Emscripten, which reports an x86 `CMAKE_SYSTEM_PROCESSOR`:

```diff
-if(CMAKE_SYSTEM_PROCESSOR MATCHES "^(i.86|x86)$")
+if(NOT EMSCRIPTEN AND CMAKE_SYSTEM_PROCESSOR MATCHES "^(i.86|x86)$")
```

Two names written out in the sources are now constants with the same bytes,
so the build is unchanged: `PAK_MAGIC` (`src/common/pack.h`, used by
`pack.c`, and `docs/pack-format.md`) and `STOCK_AUTHOR`
(`src/common/api_common.h`, used by `replay_write.c`). No other source file or
compile flag was changed. The Markdown files here no longer name the
original game; the code is as upstream wrote it. The floating-point flags
(`-ffp-contract=off`, `-fno-fast-math`, ...) are kept exactly as upstream sets
them: they are what keeps the simulation bit-exact.
