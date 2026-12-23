// A stand-in for the WASM module (build/wasm/browser/tmuf.js) for the page's
// own tests (tests/page.mjs): the shim's functions over a flat field and a
// car that obeys, so that loading, menus, records, ghosts and the graphics
// can be tested without the game. Not the game's physics in any way.
//
// Its packs have forty files each; a map reads six of Stadium.pak's in three
// layers, as the real ones do, and its picture from another (A02 has its
// own).
const encoder = new TextEncoder();
const PACKS = ['Game', 'Resource', 'Stadium', 'Island', 'Bay', 'Coast', 'Alpine', 'Rally', 'Speed'];
const STADIUM = 2;
const FILES = 40;
const fileRange = (f) => [1000 + f * 20000, 500];
const LAYERS = [[0, 4], [5, 10], [26, 34]];
const PICTURE = 35;
const PICTURE_A02 = 36;
const FINISH_M = 300;
const CHECKPOINT_M = 150;
const NONE = 0xffffffff;

class Writer {
  parts = [];
  u32(...v) {
    this.parts.push(new Uint8Array(Uint32Array.from(v).buffer));
  }
  f32(...v) {
    this.parts.push(new Uint8Array(Float32Array.from(v).buffer));
  }
  text(s) {
    const b = encoder.encode(s);
    this.u32(b.length);
    this.parts.push(b, new Uint8Array((4 - (b.length & 3)) & 3));
  }
  bytes() {
    const out = new Uint8Array(this.parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of this.parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}

function box(w, [x0, y0, z0], [x1, y1, z1], uv) {
  const faces = [
    [[0, 1, 0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]],
    [[0, 0, -1], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]],
    [[0, 0, 1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    [[1, 0, 0], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
    [[-1, 0, 0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
  ];
  w.u32(faces.length * 4, faces.length * 6, 1, 1, 2);
  for (const [n, ...corners] of faces) corners.forEach((p, i) => w.f32(...p, ...n, i === 1 || i === 2 ? uv : 0, i >= 2 ? uv : 0));
  w.u32(...faces.flatMap((_, f) => [0, 1, 2, 0, 2, 3].map((i) => f * 4 + i)));
}

/* meshes: [lo, hi, uv, its material]; a material's textures: [sampler, file, uv set or GENERATED] */
const GENERATED = 31;
function visualSet(w, meshes, materials) {
  w.u32(meshes.length);
  for (const [lo, hi, uv] of meshes) box(w, lo, hi, uv);
  w.u32(materials.length);
  for (const { textures, flags = 0 } of materials) {
    w.text('Test');
    w.u32(textures.length);
    for (const [sampler, file, set = 0] of textures) {
      w.text(file);
      w.text(sampler);
      w.u32(set, set === GENERATED ? 4 : 0, 0, set === GENERATED ? 1 : 0);
      w.f32(...(set === GENERATED ? [0.01, 0, 0, 0.01, 0, 0] : [1, 0, 0, 0, 1, 0]));
    }
    w.u32(flags, 0, NONE, 0);
  }
  w.u32(meshes.length);
  meshes.forEach(([, , , material = 0], i) => {
    w.u32(i, material);
    w.f32(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0);
    w.u32(1, 0);
    w.f32(0, 0, 0, 0);
    w.u32(NONE, 0);
  });
}

/* a field with posts; Bay's maps lie by a sea under a sky dome, with a lamp's beam */
function visuals(texture) {
  const w = new Writer();
  w.u32(0x56494d54, 2, 0);
  const posts = Array.from({ length: 30 }, (_, i) => [[i % 2 ? 8 : -9, 0, i * 15], [i % 2 ? 9 : -8, 4, i * 15 + 1], 1]);
  const bay = texture.includes('Bay');
  visualSet(w, [
    [[-400, -1, -100], [400, 0, 700], 100],
    ...posts,
    ...(bay ? [[[400, -2, -15000], [15000, -0.5, 15000], 1, 1], [[-3, 3, 30], [3, 6, 31], 1, 2], [[-16000, -10, -16000], [16000, 4000, 16000], 1, 3]] : []),
  ], [
    { textures: [['Diffuse', texture]] },
    { textures: [['Normal', texture, GENERATED], ['Refrac', '', GENERATED]] },
    { textures: [['Diffuse', 'Test\\LightVolume.dds']], flags: 0x380 },
    { textures: [['Panorama', 'Test\\Sky.dds'], ['Clouds', 'Test\\Sky.dds']], flags: 0x400 },
  ]);
  w.u32(1);
  visualSet(w, [[[-0.9, 0.2, -2], [0.9, 1, 2], 1]], [{ textures: [['Diffuse', texture], ['SelfIllum', 'Test\\Lights.dds']] }]);
  w.u32(4);
  for (let i = 0; i < 4; i++) {
    w.u32(i, i < 2 ? 1 : 0, 1);
    w.f32(i % 2 ? 0.8 : -0.8, 0.3, i < 2 ? 1.3 : -1.3);
    w.u32(0);
    w.f32(0, 0, 0);
  }
  return w.bytes();
}

/* a DXT1 picture with all its mipmaps: 8 by 8 checks in two colours */
function picture(c0, c1) {
  const size = 256;
  const levels = 9;
  const blocks = Array.from({ length: levels }, (_, l) => Math.max(1, (size >> l) / 4) ** 2);
  const out = new Uint8Array(128 + blocks.reduce((a, b) => a + b * 8, 0));
  const view = new DataView(out.buffer);
  out.set([0x44, 0x44, 0x53, 0x20]);
  view.setUint32(8, 0x20000, true);
  view.setUint32(12, size, true);
  view.setUint32(16, size, true);
  view.setUint32(28, levels, true);
  out.set(encoder.encode('DXT1'), 84);
  /* where the checks are smaller than a block: their mean */
  const rgb = (c) => [(c >> 11) / 31, ((c >> 5) & 63) / 63, (c & 31) / 31];
  const [r, g, b] = rgb(c0).map((v, i) => (v + rgb(c1)[i]) / 2);
  const mean = (Math.round(r * 31) << 11) | (Math.round(g * 63) << 5) | Math.round(b * 31);
  let at = 128;
  blocks.forEach((n, l) => {
    const across = Math.max(1, (size >> l) / 4);
    for (let i = 0; i < n; i++, at += 8) {
      const check = ((i % across) >> (3 - l)) + (Math.floor(i / across) >> (3 - l));
      const c = l > 3 ? mean : check & 1 ? c0 : c1;
      view.setUint16(at, c, true);
      view.setUint16(at + 2, c - 1, true);
    }
  });
  return out;
}

export default async function createFakeModule() {
  const memory = new ArrayBuffer(64 * 1024 * 1024);
  const HEAPU8 = new Uint8Array(memory);
  const HEAP32 = new Int32Array(memory);
  const HEAPF32 = new Float32Array(memory);
  const HEAPF64 = new Float64Array(memory);
  let top = 1024;
  const free = new Map();
  const sizes = new Map();
  const malloc = (n) => {
    const size = (Math.max(1, n) + 15) & ~15;
    const ptr = free.get(size)?.pop() ?? top;
    if (ptr === top) top += size;
    if (top > memory.byteLength) throw new Error('the stand-in is out of memory');
    sizes.set(ptr, size);
    return ptr;
  };
  const release = (ptr) => {
    const size = sizes.get(ptr);
    if (!size) return;
    sizes.delete(ptr);
    if (!free.has(size)) free.set(size, []);
    free.get(size).push(ptr);
  };
  const text = (s) => {
    const b = encoder.encode(s);
    const ptr = malloc(b.length + 1);
    HEAPU8.set(b, ptr);
    HEAPU8[ptr + b.length] = 0;
    return ptr;
  };
  const answer = (s, out, cap) => {
    const b = encoder.encode(s);
    if (out && cap > b.length) {
      HEAPU8.set(b, out);
      HEAPU8[out + b.length] = 0;
    }
    return b.length;
  };
  const present = PACKS.map(() => new Set());
  const touched = PACKS.map(() => new Set());
  let missing = [];
  const need = (pack, f) => {
    touched[pack].add(f);
    if (present[pack].has(f)) return true;
    missing.push([pack, f]);
    return false;
  };
  const names = PACKS.map((n) => text(n.toLowerCase()));
  const tracks = new Map();
  const worlds = new Map();
  let next = 1;
  const mapOf = (ptr, size) => {
    try {
      return JSON.parse(new TextDecoder().decode(HEAPU8.slice(ptr, ptr + size)).replace(/^GBX/, ''));
    } catch {
      return null;
    }
  };
  const header = (name) => JSON.stringify({ name, uid: `uid-${name}`, author: 'Test', authorZone: '', bronze: 60000, silver: 40000, gold: 30000, authorTime: 5000, laps: 1, lapRace: 0, checkpoints: 1, playMode: 0, comments: '', thumbnail: 0 });
  const start = (track) => ({ track, input: [0, 0, 0, 0, 0], x: 0, z: 0, heading: 0, speed: 0, ms: 0, times: [], finish: -1, respawns: 0, at: null, spin: 0 });

  const api = {
    tmuf_web_pack_data_start: () => 100,
    tmuf_web_open_packs: () => 1,
    tmuf_web_packs_count: () => PACKS.length,
    tmuf_web_pack_name: (_, i) => names[i],
    tmuf_web_pack_make_partial: () => 1,
    tmuf_web_packs_missing_count: () => missing.length,
    tmuf_web_packs_missing: (i, ptr) => {
      const [pack, f] = missing[i];
      const [at, size] = fileRange(f);
      HEAPF64.set([pack, f, at, size], ptr >> 3);
      return 1;
    },
    tmuf_web_packs_clear_missing: () => (missing = []),
    tmuf_web_pack_file_present: (_, p, f) => (present[p].has(f) ? 1 : 0),
    tmuf_web_pack_file_range: (_, p, f, ptr) => {
      if (f >= FILES) return 0;
      HEAPF64.set(fileRange(f), ptr >> 3);
      return 1;
    },
    tmuf_web_pack_provide: (_, pack, at, ptr, size) => {
      for (let f = 0; f < FILES; f++) if (fileRange(f)[0] >= at && fileRange(f)[0] + 500 <= at + size) present[pack].add(f);
      return 1;
    },
    tmuf_web_load_map: (_, ptr, size) => {
      const map = mapOf(ptr, size);
      if (!map) return -2;
      for (const layer of LAYERS) if (!layer.map((f) => need(STADIUM, f)).every(Boolean)) return -2;
      tracks.set(next, map.name);
      return next++;
    },
    /* a kit's physics: the name, as a map's file here */
    tmuf_web_kit_load: (ptr, size) => {
      const map = mapOf(ptr, size);
      if (!map) return -2;
      tracks.set(next, map.name);
      return next++;
    },
    tmuf_web_free_track: (t) => tracks.delete(t),
    /* StarBayA2 has a loop's clips: the car's own view in the first cell, the race's camera again past it */
    tmuf_web_track_clips: (t, out, cap) =>
      answer(JSON.stringify({ size: [32, 8], clips: String(tracks.get(t)).includes('StarBayA2') ? [
        { cells: [[0, 0, 0]], condition: 0, value: 0, keep: true, end: 3, cameras: [{ kind: 0, start: 0, end: 3, keep: true, id: 'Internal', entity: 0, keys: [] }] },
        { cells: [[0, 0, 1], [0, 0, 2]], condition: 0, value: 0, keep: false, end: 0, cameras: [] },
      ] : [] }), out, cap),
    tmuf_web_track_info: (t, out, cap) => answer(JSON.stringify({ name: tracks.get(t), environment: 'Stadium', decoration: 'Day', vehicle: 'StadiumCar', checkpoints: 1, laps: 1 }), out, cap),
    tmuf_web_map_header: (ptr, size, out, cap) => {
      const map = mapOf(ptr, size);
      return map ? answer(header(map.name), out, cap) : -1;
    },
    tmuf_web_wheel_places: (_, ptr) => {
      HEAPF32.set([4, 0.86, 0.35, 1.78, 0.36, -0.86, 0.35, 1.78, 0.36, -0.88, 0.35, -1.2, 0.36, 0.88, 0.35, -1.2, 0.36], ptr >> 2);
      return 4;
    },
    tmuf_web_map_thumbnail: () => 0,
    tmuf_web_visuals_size: (t) => visuals(`Test\\${tracks.get(t)}.dds`).length,
    tmuf_web_write_visuals: (t, ptr) => HEAPU8.set(visuals(`Test\\${tracks.get(t)}.dds`), ptr),
    tmuf_web_weather_files: () => 0,
    tmuf_web_lighting: (_, t, ptr) => {
      const f = new Float32Array(48);
      f.set([-0.4, -0.8, 0.4, 1, 0.95, 0.85, 0.5, 0.55, 0.6, 0, 0, 0, 0.6, 0.75, 0.9, 200, 3000, 0]);
      f[23] = 8;
      for (let k = 0; k < 8; k++) f.set([0.6 - k * 0.04, 0.75 - k * 0.04, 0.95], 24 + k * 3);
      HEAPF32.set(f, ptr >> 2);
      return 1;
    },
    tmuf_web_read_pack_file: (_, path, sizePtr) => {
      if (!path.startsWith('Test\\')) return 0;
      const second = path.includes('A02');
      if (!need(STADIUM, second ? PICTURE_A02 : PICTURE)) return 0;
      const bytes = path.includes('Lights') ? picture(0xf800, 0xffff) : path.includes('Sky') ? picture(0xaefc, 0xa6db) : second ? picture(0xfd20, 0x7bef) : picture(0x8410, 0x4208);
      const ptr = malloc(bytes.length);
      HEAPU8.set(bytes, ptr);
      HEAP32[sizePtr >> 2] = bytes.length;
      return ptr;
    },
    tmuf_web_free: release,
    tmuf_web_trigger_sound: () => -1,
    tmuf_web_set_sound: () => 0,
    tmuf_web_get_triangle_count: () => 0,
    tmuf_web_segment_cast: (_, x, y, z, dx, dy) => (dy < 0 && y + dy < 0 ? Math.max(0, y / -dy) : 1),
    tmuf_web_new_world: (t) => {
      worlds.set(next, start(t));
      return next++;
    },
    tmuf_web_free_world: (w) => worlds.delete(w),
    tmuf_web_reset: (w) => worlds.set(w, start(worlds.get(w).track)),
    tmuf_web_set_input_event: (w, ...input) => (worlds.get(w).input = input),
    tmuf_web_tick: (id) => {
      const w = worlds.get(id);
      const [gas, brake, steer, respawn] = w.input;
      w.ms += 10;
      if (w.ms <= 2600) return;
      if (respawn) {
        Object.assign(w, w.at ?? { x: 0, z: 0, heading: 0, speed: 0 });
        w.respawns++;
      }
      w.speed = Math.max(0, w.speed + (gas ? 0.3 : -0.05) - (brake ? 0.6 : 0));
      w.heading -= (steer / 65536) * 0.012 * Math.min(1, w.speed / 5);
      w.x += Math.sin(w.heading) * w.speed * 0.01;
      w.z += Math.cos(w.heading) * w.speed * 0.01;
      w.spin += w.speed * 0.03;
      if (!w.times.length && w.z >= CHECKPOINT_M) {
        w.times.push(w.ms - 2600);
        w.at = { x: w.x, z: w.z, heading: w.heading, speed: w.speed };
      }
      if (w.times.length === 1 && w.z >= FINISH_M) {
        w.times.push(w.ms - 2600);
        w.finish = w.ms - 2600;
      }
    },
    tmuf_web_run_inputs: (id, inputs, count, sumPtr) => {
      for (let i = 0; i < count; i++) {
        const at = (inputs >> 2) + i * 5;
        api.tmuf_web_set_input_event(id, ...HEAP32.subarray(at, at + 5));
        api.tmuf_web_tick(id);
        if (sumPtr) {
          const state = malloc(20 * 4);
          api.tmuf_web_get_state(id, state);
          let sum = HEAP32[sumPtr >> 2] >>> 0;
          for (const bits of HEAP32.subarray(state >> 2, (state >> 2) + 20)) sum = Math.imul(sum ^ bits, 0x01000193) >>> 0;
          HEAP32[sumPtr >> 2] = sum | 0;
          release(state);
        }
      }
      return count;
    },
        tmuf_web_get_state: (id, ptr) => {
      const w = worlds.get(id);
      HEAPF32.set([w.x, 0, w.z, Math.sin(w.heading), 0, Math.cos(w.heading), 0, 1, 0, Math.sin(w.heading) * w.speed, 0, Math.cos(w.heading) * w.speed,
        w.speed, w.ms, Math.max(0, w.ms - 2600), w.times.length, w.finish, w.respawns, w.finish >= 0 ? 1 : 0, 4], ptr >> 2);
    },
    tmuf_web_get_wheels: (id, ptr) => {
      const w = worlds.get(id);
      HEAPF32.set([4, ...[0, 1, 2, 3].flatMap((i) => [i < 2 ? (-w.input[2] / 65536) * 0.3 : 0, w.spin, 0, 1])], ptr >> 2);
      return 4;
    },
    tmuf_web_get_audio: (id, ptr) => {
      const w = worlds.get(id);
      HEAPF32.fill(0, ptr >> 2, (ptr >> 2) + 32);
      /* the revs climb with the speed, as a car's do: so the engine is heard */
      HEAPF32[ptr >> 2] = Math.min(10000, 1500 + w.speed * 40);
      HEAPF32[(ptr >> 2) + 2] = w.input[0];
      HEAPF32[(ptr >> 2) + 3] = w.input[1];
      HEAPF32[(ptr >> 2) + 4] = w.speed;
    },
    tmuf_web_checkpoint_times: (id, ptr) => {
      HEAP32.set(worlds.get(id).times, ptr >> 2);
      return worlds.get(id).times.length;
    },
    /* the run as a replay: "GBX", then its ticks; its time is the stand-in's own finish */
    tmuf_web_write_replay: (t, ticksPtr, count, _login, _map, _mapSize, _vehicle, timePtr, outPtr) => {
      const id = next++;
      worlds.set(id, start(t));
      for (let i = 0; i < count && worlds.get(id).finish < 0; i++) {
        worlds.get(id).input = Array.from(HEAP32.subarray((ticksPtr >> 2) + i * 5, (ticksPtr >> 2) + i * 5 + 5));
        api.tmuf_web_tick(id);
      }
      const finish = worlds.get(id).finish;
      worlds.delete(id);
      const bytes = Uint8Array.from([0x47, 0x42, 0x58, 6, 0, count & 0xff, (count >> 8) & 0xff]);
      const ptr = malloc(bytes.length);
      HEAPU8.set(bytes, ptr);
      HEAP32[timePtr >> 2] = finish >= 0 ? finish : -1;
      HEAP32[outPtr >> 2] = ptr;
      return bytes.length;
    },
    /* the replay: full throttle, a little to the right and back */
    tmuf_web_load_replay: () => 1,
    tmuf_web_free_replay: () => 0,
    tmuf_web_replay_race_time: () => 4000,
    /* the map it carries */
    tmuf_web_replay_map: (_, ptr) => {
      const bytes = new TextEncoder().encode(`GBX${JSON.stringify({ name: 'Replayed' })}`);
      if (ptr) HEAPU8.set(bytes, ptr);
      return bytes.length;
    },
    tmuf_web_replay_inputs: (_, ptr) => {
      const ticks = 1500;
      if (ptr) for (let i = 0; i < ticks; i++) HEAP32.set([1, 0, i > 300 && i < 330 ? 20000 : i >= 330 && i < 360 ? -20000 : 0, 0, 0], (ptr >> 2) + i * 5);
      return ticks;
    },
  };
  const fs = { mkdir() {}, mkdirTree() {}, writeFile() {}, unlink() {}, analyzePath: () => ({ exists: false }) };
  return {
    FS: fs,
    HEAPU8,
    HEAP32,
    HEAPF32,
    HEAPF64,
    _malloc: malloc,
    _free: release,
    UTF8ToString: (ptr) => new TextDecoder().decode(HEAPU8.slice(ptr, HEAPU8.indexOf(0, ptr))),
    ccall: (name, _ret, _types, args) => {
      if (!api[name]) throw new Error(`the stand-in has no ${name}`);
      return api[name](...args) ?? 0;
    },
    /* as the module's own exports, called straight */
    ...Object.fromEntries(Object.entries(api).map(([name, fn]) => [`_${name}`, (...args) => fn(...args) ?? 0])),
  };
}
