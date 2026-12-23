#!/bin/bash
# Build command for Cloudflare Workers Builds (the Git integration that
# deploys arshzip-tm on every push to main). It installs what the build
# image lacks (Emscripten, and CMake if missing), builds both WASM modules,
# then builds site/tm/ with its source archive. The deploy command that runs
# after it is `npx wrangler deploy`, which reads wrangler.jsonc.
set -euo pipefail

cd "$(dirname "$0")/.."

# The Emscripten release the WASM was built and parity-tested with.
EMSDK_VERSION=7.0.3
EMSDK_DIR="${EMSDK_DIR:-$HOME/emsdk}"

if ! command -v emcc >/dev/null; then
  if [ ! -x "$EMSDK_DIR/emsdk" ]; then
    git clone --depth 1 https://github.com/emscripten-core/emsdk.git "$EMSDK_DIR"
  fi
  "$EMSDK_DIR/emsdk" install "$EMSDK_VERSION"
  "$EMSDK_DIR/emsdk" activate "$EMSDK_VERSION"
  # shellcheck disable=SC1091
  source "$EMSDK_DIR/emsdk_env.sh"
fi

if ! command -v cmake >/dev/null; then
  python3 -m pip install --user --quiet cmake
  export PATH="$HOME/.local/bin:$PATH"
fi

npm run build:wasm
# the kits' chunks of shapes as the site has them already, where they are the same
# (packing them again takes minutes); packed here if the site cannot be reached
export WASMTM_REUSE="${WASMTM_REUSE:-https://arsh.zip/tm/data/shapes/}"
# chunks it has not: packed a little less well, in half the time (the build has 20 minutes)
export WASMTM_CHUNK_QUALITY="${WASMTM_CHUNK_QUALITY:-10}"
npm run build:site
