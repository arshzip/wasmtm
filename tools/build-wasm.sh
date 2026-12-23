#!/bin/sh
# Builds tmuf_physics with Emscripten and links the shim twice:
#  - build/wasm/tmuf_web.js          Node + NODERAWFS, for the parity test
#  - build/wasm/browser/tmuf.js      web/worker ES module, for the web app
set -eu

cd "$(dirname "$0")/.."

mkdir -p build/wasm/browser

emcmake cmake -S vendor/tmuf_physics -B build/wasm/lib \
  -DCMAKE_BUILD_TYPE=Release \
  -DTMUF_PHYSICS_BACKEND=reference \
  -DBUILD_TESTING=OFF
emmake cmake --build build/wasm/lib -j8

test -f build/wasm/lib/libtmuf_physics.a

SHIM="native/shim/tmuf_web.c native/shim/tmuf_web_packs.c native/shim/tmuf_web_extras.c native/shim/tmuf_web_kit.c native/shim/tmuf_web_blocks.c"
LIB=build/wasm/lib/libtmuf_physics.a
# The partial-pack shim uses the library's internal pack structures.
INC="-Ivendor/tmuf_physics/include -Ivendor/tmuf_physics/src"
# Every read of a pack payload goes through these two; the shim wraps them
# (see native/shim/tmuf_web_packs.c). Opening a pack and its list go through
# the next two, so that the block library opens as packs do
# (native/shim/tmuf_web_blocks.c). The library's sources are unchanged.
WRAP="-Wl,--wrap=tmuf_pack_extract -Wl,--wrap=tmuf_pack_stream_open -Wl,--wrap=tmuf_pack_open -Wl,--wrap=tmuf_packlist_parse"

emcc -O2 $SHIM "$LIB" $INC $WRAP \
  -sNODERAWFS \
  -sALLOW_MEMORY_GROWTH=1 \
  -sINITIAL_MEMORY=256MB \
  -sMAXIMUM_MEMORY=4GB \
  -sENVIRONMENT=node \
  -sMODULARIZE=1 \
  -sEXPORT_NAME=createTmufModule \
  -sEXPORTED_RUNTIME_METHODS=ccall,cwrap,FS,UTF8ToString \
  -o build/wasm/tmuf_web.js

# The project is ESM ("type": "module"), while this output is CommonJS.
# This marker makes Node load the generated module as CommonJS.
printf '{"type":"commonjs"}\n' > build/wasm/package.json

# Browser build. ES module output so Vite can import it directly; the
# exported functions are the shim's handle API plus malloc/free.
EXPORTS=_tmuf_web_run_replay,_tmuf_web_open_packs,_tmuf_web_close_packs,_tmuf_web_load_map,_tmuf_web_free_track,_tmuf_web_new_world,_tmuf_web_free_world,_tmuf_web_reset,_tmuf_web_set_input,_tmuf_web_set_input_event,_tmuf_web_tick,_tmuf_web_run_inputs,_tmuf_web_get_state,_tmuf_web_get_wheels,_tmuf_web_get_triangle_count,_tmuf_web_get_triangles,_tmuf_web_run_replay_handle,_tmuf_web_visuals_size,_tmuf_web_write_visuals,_tmuf_web_read_pack_file,_tmuf_web_free,_tmuf_web_track_info,_tmuf_web_weather_files,_tmuf_web_lighting,_tmuf_web_segment_cast,_tmuf_web_load_replay,_tmuf_web_free_replay,_tmuf_web_replay_inputs,_tmuf_web_replay_race_time,_tmuf_web_replay_map,_tmuf_web_track_clips,_tmuf_web_pack_data_start,_tmuf_web_packs_count,_tmuf_web_pack_name,_tmuf_web_pack_make_partial,_tmuf_web_packs_forget_partial,_tmuf_web_packs_missing_count,_tmuf_web_packs_missing,_tmuf_web_packs_clear_missing,_tmuf_web_pack_file_range,_tmuf_web_pack_file_present,_tmuf_web_pack_provide,_tmuf_web_map_header,_tmuf_web_map_thumbnail,_tmuf_web_checkpoint_times,_tmuf_web_set_sound,_tmuf_web_get_audio,_tmuf_web_trigger_sound,_tmuf_web_kit_layout,_tmuf_web_kit_write,_tmuf_web_kit_spans,_tmuf_web_kit_load,_tmuf_web_wheel_places,_tmuf_web_write_replay,_malloc,_free

emcc -O2 $SHIM "$LIB" $INC $WRAP \
  -sALLOW_MEMORY_GROWTH=1 \
  -sINITIAL_MEMORY=256MB \
  -sMAXIMUM_MEMORY=4GB \
  -sENVIRONMENT=web,worker \
  -sMODULARIZE=1 \
  -sEXPORT_ES6=1 \
  -sEXPORT_NAME=createTmufModule \
  -sEXPORTED_RUNTIME_METHODS=FS,ccall,cwrap,UTF8ToString,stringToUTF8,lengthBytesUTF8,HEAPF32,HEAPU8,HEAP32,HEAPF64 \
  -sEXPORTED_FUNCTIONS="$EXPORTS" \
  -o build/wasm/browser/tmuf.js

# The Node build's package.json above marks build/wasm as CommonJS; override
# it here: this output is an ES module.
printf '{"type":"module"}\n' > build/wasm/browser/package.json
