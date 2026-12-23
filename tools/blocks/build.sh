#!/bin/sh
# Builds the block library (blocks/*.blk.br) from an install of the game:
#   tools/blocks/build.sh GAME_DIR      (GAME_DIR has Packs/)
# Needs CMake, a C compiler and Node.
set -e
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
GAME=${1:?usage: tools/blocks/build.sh GAME_DIR}
OUT="$ROOT/build/blocks"
mkdir -p "$OUT" "$ROOT/blocks"
cmake -S "$ROOT/vendor/tmuf_physics" -B "$OUT/lib" -DCMAKE_BUILD_TYPE=Release -DTMUF_PHYSICS_BACKEND=optimized >/dev/null
cmake --build "$OUT/lib" --target tmuf_physics -j >/dev/null
cc -O2 -std=c11 -I"$ROOT/vendor/tmuf_physics/src" -I"$ROOT/vendor/tmuf_physics/include" \
  "$ROOT/tools/blocks/extract.c" "$OUT/lib/libtmuf_physics.a" -lm -o "$OUT/extract"
"$OUT/extract" "$GAME/Packs" "$OUT" || echo "some files could not be read: left out"
node "$ROOT/tools/blocks/pack.mjs"
# the names of the pictures under GameData (no bytes): what the materials name
(cd "$GAME/GameData" && find . -type f | sed 's|^\./||' | grep -iE '\.(dds|tga|png|jpe?g|bmp)$' | LC_ALL=C sort) > "$ROOT/blocks/pictures.txt"
