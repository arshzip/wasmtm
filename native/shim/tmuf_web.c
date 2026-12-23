/*
 * C entry point for the browser build of tmuf_physics.
 *
 * Two use cases share this shim:
 *
 *  - tmuf_web_run_replay: runs a replay from disk (Node, NODERAWFS) for the
 *    parity test.
 *  - the handle API below: the browser app opens the packs, loads a map and
 *    drives a world tick by tick. Handles are small integers indexing
 *    fixed-size static tables; no struct is passed across the boundary.
 *
 * The state float layout is documented below.
 */

#include <tmuf_physics/tmuf_physics.h>

#include "tmuf_web.h"

#include <limits.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif

#define TMUF_WEB_MAX_PACKS 16
#define TMUF_WEB_MAX_TRACKS 16
#define TMUF_WEB_MAX_WORLDS 16
#define TMUF_WEB_MAX_REPLAYS 16

/* Handle tables: a handle is an index into one of these; -1 / NULL is free. */
static tmuf_packs *web_packs[TMUF_WEB_MAX_PACKS];
static tmuf_track *web_tracks[TMUF_WEB_MAX_TRACKS];
static tmuf_world *web_worlds[TMUF_WEB_MAX_WORLDS];
static tmuf_replay *web_replays[TMUF_WEB_MAX_REPLAYS];

static int alloc_slot(void **table, int count) {
  for (int i = 0; i < count; i++) {
    if (!table[i])
      return i;
  }
  return -1;
}

static tmuf_packs *get_packs(int handle) {
  if (handle < 0 || handle >= TMUF_WEB_MAX_PACKS)
    return NULL;
  return web_packs[handle];
}

tmuf_packs *tmuf_web_packs_get(int handle) { return get_packs(handle); }

static tmuf_track *get_track(int handle) {
  if (handle < 0 || handle >= TMUF_WEB_MAX_TRACKS)
    return NULL;
  return web_tracks[handle];
}

static tmuf_world *get_world(int handle) {
  if (handle < 0 || handle >= TMUF_WEB_MAX_WORLDS)
    return NULL;
  return web_worlds[handle];
}

tmuf_track *tmuf_web_track_get(int handle) { return get_track(handle); }
tmuf_world *tmuf_web_world_get(int handle) { return get_world(handle); }

/* tmuf_web_kit.c */
int tmuf_web_static_triangles(const tmuf_track *t, float *out);

/* a track made elsewhere (tmuf_web_kit.c) gets a handle; -1 without room */
int tmuf_web_track_put(tmuf_track *track) {
  int slot = alloc_slot((void **)web_tracks, TMUF_WEB_MAX_TRACKS);
  if (slot >= 0)
    web_tracks[slot] = track;
  return slot;
}

static unsigned char *read_file(const char *path, size_t *size) {
  FILE *f = fopen(path, "rb");
  if (!f)
    return NULL;
  if (fseek(f, 0, SEEK_END) != 0) {
    fclose(f);
    return NULL;
  }
  long n = ftell(f);
  if (n < 0) {
    fclose(f);
    return NULL;
  }
  if (fseek(f, 0, SEEK_SET) != 0) {
    fclose(f);
    return NULL;
  }
  unsigned char *data = malloc(n > 0 ? (size_t)n : 1);
  if (data && n > 0 && fread(data, 1, (size_t)n, f) != (size_t)n) {
    free(data);
    data = NULL;
  }
  fclose(f);
  if (data)
    *size = (size_t)n;
  return data;
}

/* Loads a replay from memory, loads its map, simulates the recorded inputs
   and returns the finish race time, -1 if the race did not finish, or -2 on
   a load failure. Does not close the packs. */
static int simulate_replay(tmuf_packs *packs, const void *replay_data, size_t replay_size) {
  char err[600];

  tmuf_replay *replay = tmuf_replay_load(replay_data, replay_size, err, sizeof err);
  if (!replay) {
    fprintf(stderr, "tmuf_web: replay: %s\n", err);
    return -2;
  }

  size_t map_size = 0;
  const void *map = tmuf_replay_map(replay, &map_size);
  tmuf_track_options options = {
      tmuf_replay_vehicle(replay),
      tmuf_replay_seed(replay),
      tmuf_replay_laps(replay),
      0,
  };
  tmuf_track *track = tmuf_track_load(packs, map, map_size, &options, err, sizeof err);
  if (!track) {
    fprintf(stderr, "tmuf_web: track: %s\n", err);
    tmuf_replay_free(replay);
    return -2;
  }

  tmuf_world world = tmuf_world_empty();
  if (!tmuf_world_init(&world, track)) {
    fprintf(stderr, "tmuf_web: world: init failed\n");
    tmuf_world_free(&world);
    tmuf_track_free(track);
    tmuf_replay_free(replay);
    return -2;
  }

  const tmuf_input *inputs = NULL;
  uint32_t input_count = tmuf_replay_inputs(replay, &inputs);
  int finished = 0;
  for (uint32_t i = 0; i < input_count; i++) {
    world.input = inputs[i];
    tmuf_world_tick(&world);
    if (world.sim.race.completed) {
      finished = 1;
      break;
    }
  }

  int result = finished ? (int)world.sim.race.finish_time : -1;

  tmuf_world_free(&world);
  tmuf_track_free(track);
  tmuf_replay_free(replay);
  return result;
}

/*
 * Runs one recorded replay from disk. Returns the simulated finish race time
 * in milliseconds, -1 if the race did not finish, or -2 on a load failure
 * (the library's error text goes to stderr).
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_run_replay(const char *packs_dir, const char *replay_path) {
  char err[600];
  int result = -2;

  tmuf_packs *packs = tmuf_packs_open(packs_dir, err, sizeof err);
  if (!packs) {
    fprintf(stderr, "tmuf_web: packs: %s\n", err);
    return -2;
  }

  size_t replay_size = 0;
  unsigned char *replay_data = read_file(replay_path, &replay_size);
  if (!replay_data) {
    fprintf(stderr, "tmuf_web: cannot read replay '%s'\n", replay_path);
    tmuf_packs_close(packs);
    return -2;
  }

  result = simulate_replay(packs, replay_data, replay_size);
  free(replay_data);
  tmuf_packs_close(packs);
  return result;
}

/* ---- handle API (used by the web app) ---- */

EMSCRIPTEN_KEEPALIVE
int tmuf_web_open_packs(const char *dir) {
  char err[600];
  int slot = alloc_slot((void **)web_packs, TMUF_WEB_MAX_PACKS);
  if (slot < 0)
    return -1;
  tmuf_packs *packs = tmuf_packs_open(dir, err, sizeof err);
  if (!packs) {
    fprintf(stderr, "tmuf_web: packs: %s\n", err);
    return -2;
  }
  web_packs[slot] = packs;
  return slot;
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_close_packs(int packs) {
  tmuf_packs *p = get_packs(packs);
  if (!p)
    return;
  tmuf_packs_close(p);
  web_packs[packs] = NULL;
}

EMSCRIPTEN_KEEPALIVE
int tmuf_web_load_map(int packs, const void *bytes, int size, int flags) {
  char err[600];
  tmuf_packs *p = get_packs(packs);
  if (!p || !bytes || size < 0)
    return -1;
  int slot = alloc_slot((void **)web_tracks, TMUF_WEB_MAX_TRACKS);
  if (slot < 0)
    return -1;
  tmuf_track_options options = {NULL, 0, 0, (uint32_t)flags};
  tmuf_track *track = tmuf_track_load(p, bytes, (size_t)size, &options, err, sizeof err);
  if (!track) {
    fprintf(stderr, "tmuf_web: track: %s\n", err);
    return -2;
  }
  web_tracks[slot] = track;
  return slot;
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_free_track(int track) {
  tmuf_track *t = get_track(track);
  if (!t)
    return;
  tmuf_track_free(t);
  web_tracks[track] = NULL;
}

EMSCRIPTEN_KEEPALIVE
int tmuf_web_new_world(int track) {
  tmuf_track *t = get_track(track);
  if (!t)
    return -1;
  int slot = alloc_slot((void **)web_worlds, TMUF_WEB_MAX_WORLDS);
  if (slot < 0)
    return -1;
  tmuf_world *world = malloc(sizeof *world);
  if (!world)
    return -1;
  *world = tmuf_world_empty();
  if (!tmuf_world_init(world, t)) {
    fprintf(stderr, "tmuf_web: world: init failed\n");
    free(world);
    return -2;
  }
  web_worlds[slot] = world;
  tmuf_web_forget_world(slot);
  return slot;
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_free_world(int world) {
  tmuf_world *w = get_world(world);
  if (!w)
    return;
  tmuf_world_free(w);
  free(w);
  web_worlds[world] = NULL;
  tmuf_web_forget_world(world);
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_reset(int world) {
  tmuf_world *w = get_world(world);
  if (!w)
    return;
  const tmuf_track *track = w->track;
  int sound = w->sim.car.sound.enabled;
  tmuf_world_free(w);
  if (!tmuf_world_init(w, track))
    fprintf(stderr, "tmuf_web: world: reset failed\n");
  else if (sound)
    tmuf_world_set_sound(w, 1);
  tmuf_web_forget_world(world);
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_set_input(int world, int accelerate, int brake, int steer, int respawn) {
  tmuf_world *w = get_world(world);
  if (!w)
    return;
  if (steer < -65536)
    steer = -65536;
  if (steer > 65536)
    steer = 65536;
  tmuf_input input;
  memset(&input, 0, sizeof input);
  input.accelerate = accelerate ? 1 : 0;
  input.brake = brake ? 1 : 0;
  input.steer = steer;
  input.respawn = respawn ? 1 : 0;
  w->input = input;
}

/*
 * The app's respawn keeps the car's whole state (speed, spin, wheels,
 * engine) from the tick it took the last checkpoint, where the game's
 * respawn sets it down at rest. The race (clock, checkpoints) runs on; only
 * the car and its rigid body go back. Both hold pointers only into their
 * own world, which a snapshot of the same world keeps, except the body's
 * grown replacement buffer: that stays the current one, emptied as the
 * game's respawn does.
 */
typedef struct {
  int valid;
  uint32_t checkpoints; /* race.checkpoints_passed when taken */
  tmuf_car car;
  tmuf_dyna body;
} checkpoint_car;

static checkpoint_car *checkpoint_cars[TMUF_WEB_MAX_WORLDS];

static void keep_checkpoint_car(int world, const tmuf_world *w) {
  if (world < 0 || world >= TMUF_WEB_MAX_WORLDS)
    return;
  checkpoint_car *c = checkpoint_cars[world];
  uint32_t passed = w->sim.race.checkpoints_passed;
  if (c && passed < c->checkpoints)
    c->valid = 0; /* a reset world, or another in the slot */
  if (passed == 0 || w->sim.race.completed || (c && c->valid && passed == c->checkpoints))
    return;
  if (!c && !(c = checkpoint_cars[world] = calloc(1, sizeof *c)))
    return;
  c->valid = 1;
  c->checkpoints = passed;
  c->car = w->sim.car;
  c->body = w->sim.body;
}

static int restore_checkpoint_car(int world, tmuf_world *w) {
  if (world < 0 || world >= TMUF_WEB_MAX_WORLDS)
    return 0;
  checkpoint_car *c = checkpoint_cars[world];
  if (!c || !c->valid || c->checkpoints != w->sim.race.checkpoints_passed || w->sim.race.completed)
    return 0;
  uint32_t cap = w->sim.body.replacement_cap;
  tmuf_vec3 *replacements = w->sim.body.replacements;
  w->sim.car = c->car;
  w->sim.body = c->body;
  w->sim.body.replacement_cap = cap;
  w->sim.body.replacements = replacements;
  w->sim.body.replacement_count = 0;
  w->sim.race.respawns++;
  return 1;
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_tick(int world) {
  tmuf_world *w = get_world(world);
  if (w) {
    tmuf_world_tick(w);
    tmuf_web_after_tick(world, w);
    keep_checkpoint_car(world, w);
  }
}

/*
 * Writes exactly 20 floats to out:
 *   0-2   car position x y z
 *   3-5   car forward direction (unit vector, local +Z in world space)
 *   6-8   car up direction (unit vector, local +Y in world space)
 *   9-11  car velocity x y z (world units/s)
 *   12    speed magnitude (length of velocity)
 *   13    world time, ms
 *   14    race time, ms (world time - 2600, clamped to 0 before the start)
 *   15    checkpoints passed this run
 *   16    finish race time, ms, or -1 if not finished
 *   17    respawns so far
 *   18    1 if the race is finished, else 0
 *   19    wheels touching the ground
 */
EMSCRIPTEN_KEEPALIVE
void tmuf_web_get_state(int world, float *out) {
  tmuf_world *w = get_world(world);
  if (!w || !out)
    return;

  const tmuf_dyna_state *st = &w->sim.body.state;
  const tmuf_mat3 *rot = &st->rot;

  out[0] = st->pos.x;
  out[1] = st->pos.y;
  out[2] = st->pos.z;

  /* columns are the local axes in world space (see mat3_from_quat) */
  float fx = rot->m[0][2], fy = rot->m[1][2], fz = rot->m[2][2];
  float ux = rot->m[0][1], uy = rot->m[1][1], uz = rot->m[2][1];
  float flen = sqrtf(fx * fx + fy * fy + fz * fz);
  if (flen > 0.0f) {
    fx /= flen;
    fy /= flen;
    fz /= flen;
  }
  float ulen = sqrtf(ux * ux + uy * uy + uz * uz);
  if (ulen > 0.0f) {
    ux /= ulen;
    uy /= ulen;
    uz /= ulen;
  }
  out[3] = fx;
  out[4] = fy;
  out[5] = fz;
  out[6] = ux;
  out[7] = uy;
  out[8] = uz;

  out[9] = st->lin.x;
  out[10] = st->lin.y;
  out[11] = st->lin.z;
  out[12] = sqrtf(st->lin.x * st->lin.x + st->lin.y * st->lin.y + st->lin.z * st->lin.z);

  int time_ms = (int)(w->tick * TMUF_TICK_MS);
  int race_ms = time_ms - (int)TMUF_RACE_START_MS;
  out[13] = (float)time_ms;
  out[14] = (float)(race_ms > 0 ? race_ms : 0);

  const tmuf_race *race = &w->sim.race;
  out[15] = (float)race->checkpoints_passed;
  out[16] = race->completed ? (float)race->finish_time : -1.0f;
  out[17] = (float)race->respawns;
  out[18] = race->completed ? 1.0f : 0.0f;

  uint32_t contacts = 0;
  for (uint32_t i = 0; i < w->sim.car.wheel_count; i++) {
    if (w->sim.car.wheels[i].contact)
      contacts++;
  }
  out[19] = (float)contacts;
}

EMSCRIPTEN_KEEPALIVE
int tmuf_web_get_triangle_count(int track) {
  tmuf_track *t = get_track(track);
  if (!t)
    return -1;
  const tmuf_triangle *triangles = NULL;
  uint32_t count = tmuf_track_triangles(t, &triangles);
  return count ? (int)count : tmuf_web_static_triangles(t, NULL);
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_get_triangles(int track, float *out) {
  tmuf_track *t = get_track(track);
  if (!t || !out)
    return;
  const tmuf_triangle *triangles = NULL;
  uint32_t count = tmuf_track_triangles(t, &triangles);
  if (!count)
    tmuf_web_static_triangles(t, out);
  for (uint32_t i = 0; i < count; i++) {
    for (int v = 0; v < 3; v++) {
      out[i * 9 + v * 3 + 0] = triangles[i].v[v][0];
      out[i * 9 + v * 3 + 1] = triangles[i].v[v][1];
      out[i * 9 + v * 3 + 2] = triangles[i].v[v][2];
    }
  }
}

/* ---- renderable visuals as one little-endian blob (packages/web/src/visuals.ts reads it) ---- */

typedef struct blob_writer {
  uint8_t *out; /* NULL: only measure */
  size_t pos;
} blob_writer;

static void bw_bytes(blob_writer *w, const void *p, size_t n) {
  if (w->out && n)
    memcpy(w->out + w->pos, p, n);
  w->pos += n;
}

static void bw_u32(blob_writer *w, uint32_t v) { bw_bytes(w, &v, sizeof v); }

static void bw_f32(blob_writer *w, float v) { bw_bytes(w, &v, sizeof v); }

static void bw_string(blob_writer *w, const char *s) {
  static const uint8_t zeros[4] = {0, 0, 0, 0};
  size_t n = s ? strlen(s) : 0;
  bw_u32(w, (uint32_t)n);
  if (n)
    bw_bytes(w, s, n);
  bw_bytes(w, zeros, (4 - (n & 3u)) & 3u);
}

/* A mesh is emitted unless it is a sprite mesh. Returns a mesh_count-sized
   table mapping old mesh indices to new ones (UINT32_MAX: skipped). */
static uint32_t *build_mesh_remap(const tmuf_visuals *v, uint32_t *out_count) {
  uint32_t *remap = malloc(sizeof *remap * (v->mesh_count ? v->mesh_count : 1));
  if (!remap)
    return NULL;
  uint32_t count = 0;
  for (uint32_t i = 0; i < v->mesh_count; i++) {
    if (v->meshes[i].flags & TMUF_VISUAL_SPRITES) {
      remap[i] = UINT32_MAX;
    } else {
      remap[i] = count++;
    }
  }
  *out_count = count;
  return remap;
}

/* The game draws a placed mesh at its most detailed level: no mip at all, or
   level 0 with every parent mip at its parent level too. Hidden mips are
   never drawn. */
static int instance_draw(const tmuf_visuals *v, const tmuf_visual_instance *in) {
  if (in->mip == UINT32_MAX)
    return 1;
  if (in->mip_level != 0 || in->mip >= v->mip_count)
    return 0;
  uint32_t mip = in->mip;
  for (int depth = 0; mip != UINT32_MAX && depth < 64; depth++) {
    const tmuf_visual_mip *m = &v->mips[mip];
    if (m->rule == TMUF_VISUAL_MIP_HIDDEN)
      return 0;
    if (m->parent == UINT32_MAX)
      break;
    if (m->parent_level != 0)
      return 0;
    mip = m->parent;
  }
  return 1;
}

static void mat3_identity9(float m[9]) {
  memset(m, 0, sizeof(float) * 9);
  m[0] = m[4] = m[8] = 1.0f;
}

/* out = a * b (row-major 3x3, math convention) */
static void mat3_mul9(float out[9], const float a[9], const float b[9]) {
  for (int r = 0; r < 3; r++)
    for (int c = 0; c < 3; c++)
      out[r * 3 + c] = a[r * 3 + 0] * b[0 * 3 + c] + a[r * 3 + 1] * b[1 * 3 + c] +
                       a[r * 3 + 2] * b[2 * 3 + c];
}

/* The car-frame transform of a vehicle part: compose its location with its
   parents' up to the root. */
static void vehicle_part_transform(const tmuf_vehicle_visuals *car, uint32_t part, float r[9], float t[3]) {
  mat3_identity9(r);
  t[0] = t[1] = t[2] = 0.0f;
  for (int guard = 0; part != TMUF_VEHICLE_NO_PART && part < car->part_count && guard < 256; guard++) {
    const tmuf_vehicle_part *p = &car->parts[part];
    float pr[9];
    memcpy(pr, p->location.r.m, sizeof pr);
    float nr[9];
    mat3_mul9(nr, pr, r);
    float nt[3];
    const float ptx = p->location.t.x, pty = p->location.t.y, ptz = p->location.t.z;
    for (int k = 0; k < 3; k++)
      nt[k] = pr[k * 3 + 0] * t[0] + pr[k * 3 + 1] * t[1] + pr[k * 3 + 2] * t[2] +
              (k == 0 ? ptx : k == 1 ? pty : ptz);
    memcpy(r, nr, sizeof nr);
    t[0] = nt[0];
    t[1] = nt[1];
    t[2] = nt[2];
    part = p->parent;
  }
}

static int is_descendant_of(const tmuf_vehicle_visuals *car, uint32_t part, uint32_t root) {
  for (int guard = 0; part != TMUF_VEHICLE_NO_PART && part < car->part_count && guard < 256; guard++) {
    if (part == root)
      return 1;
    part = car->parts[part].parent;
  }
  return 0;
}

/* The highest-quality vehicle level the game shows (the player's car). */
static uint32_t vehicle_level_root(const tmuf_vehicle_visuals *car) {
  uint32_t root = TMUF_VEHICLE_NO_PART;
  uint32_t best = 0;
  for (uint32_t i = 0; i < car->level_count; i++) {
    const tmuf_vehicle_visual_level *l = &car->levels[i];
    if (l->root == TMUF_VEHICLE_NO_PART || l->root >= car->part_count)
      continue;
    if (root == TMUF_VEHICLE_NO_PART || l->quality > best) {
      root = l->root;
      best = l->quality;
    }
  }
  return root;
}

static void bw_meshes(blob_writer *w, const tmuf_visuals *v, const uint32_t *remap, uint32_t mesh_count) {
  bw_u32(w, mesh_count);
  for (uint32_t i = 0; i < v->mesh_count; i++) {
    if (remap[i] == UINT32_MAX)
      continue;
    const tmuf_visual_mesh *m = &v->meshes[i];
    uint32_t sets = m->uv_set_count < TMUF_VISUAL_MAX_UV_SETS ? m->uv_set_count : TMUF_VISUAL_MAX_UV_SETS;
    uint32_t dims[TMUF_VISUAL_MAX_UV_SETS];
    for (uint32_t k = 0; k < sets; k++)
      dims[k] = m->uv_sets[k] ? m->uv_dims[k] : 0;
    bw_u32(w, m->vertex_count);
    bw_u32(w, m->index_count);
    bw_u32(w, sets);
    bw_u32(w, m->flags);
    for (uint32_t k = 0; k < sets; k++)
      bw_u32(w, dims[k]);
    for (uint32_t k = 0; k < m->vertex_count; k++) {
      const uint8_t *vx = m->vertices + (size_t)k * m->vertex_stride;
      float pos[3], normal[3] = {0.0f, 0.0f, 1.0f};
      memcpy(pos, vx, sizeof pos);
      if (m->flags & TMUF_VISUAL_NORMAL) {
        uint32_t pn;
        memcpy(&pn, vx + 12, sizeof pn);
        for (int c = 0; c < 3; c++) {
          const int32_t q = (int32_t)(pn << (22 - 10 * c)) >> 22;
          normal[c] = (float)q / 511.0f;
        }
      }
      bw_bytes(w, pos, sizeof pos);
      bw_bytes(w, normal, sizeof normal);
      for (uint32_t set = 0; set < sets; set++)
        if (dims[set])
          bw_bytes(w, m->uv_sets[set] + (size_t)k * dims[set], sizeof(float) * dims[set]);
    }
    for (uint32_t k = 0; k < m->index_count; k++)
      bw_u32(w, m->indices[k]);
  }
}

static void bw_materials(blob_writer *w, const tmuf_visuals *v) {
  bw_u32(w, v->material_count);
  for (uint32_t i = 0; i < v->material_count; i++) {
    const tmuf_visual_material *m = &v->materials[i];
    bw_string(w, m->name ? m->name : "");
    bw_u32(w, m->texture_count);
    for (uint32_t k = 0; k < m->texture_count; k++) {
      const tmuf_visual_texture *t = &m->textures[k];
      bw_string(w, t->file ? t->file : t->pack_file ? t->pack_file : "");
      bw_string(w, t->sampler ? t->sampler : "");
      bw_u32(w, t->texcoord);
      bw_u32(w, t->generate);
      bw_u32(w, t->unbound ? 1u : 0u);
      bw_u32(w, t->has_transform ? 1u : 0u);
      for (int c = 0; c < 6; c++)
        bw_f32(w, t->has_transform ? t->transform[c] : 0.0f);
    }
    bw_u32(w, m->draw_flags);
    bw_u32(w, m->hidden ? 1u : 0u);
    bw_u32(w, m->lightmap_uv);
    bw_u32(w, m->visible_id);
  }
}

/* The wheel parts of the shown vehicle level: for an instance, the visual
   wheel it turns with and how (1: spins and steers, 2: steers only). */
enum { WHEEL_ROLE_NONE = 0, WHEEL_ROLE_ROLLING = 1, WHEEL_ROLE_STEERING = 2 };

static const tmuf_vehicle_visual_level *shown_level(const tmuf_vehicle_visuals *car) {
  const tmuf_vehicle_visual_level *level = NULL;
  uint32_t root = vehicle_level_root(car);
  for (uint32_t i = 0; i < car->level_count; i++)
    if (car->levels[i].root == root)
      level = &car->levels[i];
  return root == TMUF_VEHICLE_NO_PART ? NULL : level;
}

static void instance_wheel(const tmuf_vehicle_visuals *car, const tmuf_vehicle_visual_level *level, uint32_t part,
                           uint32_t *wheel, uint32_t *role) {
  *wheel = UINT32_MAX;
  *role = WHEEL_ROLE_NONE;
  if (!level)
    return;
  /* the nearest ancestor that is a rolling or steering part */
  for (int guard = 0; part != TMUF_VEHICLE_NO_PART && part < car->part_count && guard < 256; guard++) {
    for (uint32_t k = 0; k < level->wheel_count; k++) {
      const tmuf_vehicle_visual_wheel *vw = &level->wheels[k];
      if (vw->rolling == part) {
        *wheel = k;
        *role = WHEEL_ROLE_ROLLING;
        return;
      }
      if (vw->steering == part) {
        *wheel = k;
        *role = WHEEL_ROLE_STEERING;
        return;
      }
    }
    part = car->parts[part].parent;
  }
}

static void bw_instances(blob_writer *w, const tmuf_visuals *v, const uint32_t *remap, int is_vehicle,
                         const tmuf_vehicle_visuals *car, const tmuf_lightmap *lightmap) {
  uint32_t count = 0;
  for (uint32_t i = 0; i < v->instance_count; i++) {
    const tmuf_visual_instance *in = &v->instances[i];
    if (in->mesh < v->mesh_count && remap[in->mesh] != UINT32_MAX)
      count++;
  }
  bw_u32(w, count);

  uint32_t level_root = is_vehicle ? vehicle_level_root(car) : TMUF_VEHICLE_NO_PART;
  const tmuf_vehicle_visual_level *level = is_vehicle ? shown_level(car) : NULL;
  for (uint32_t i = 0; i < v->instance_count; i++) {
    const tmuf_visual_instance *in = &v->instances[i];
    if (in->mesh >= v->mesh_count || remap[in->mesh] == UINT32_MAX)
      continue;
    uint32_t draw = instance_draw(v, in);
    float r[9], t[3];
    memcpy(r, in->location.r.m, sizeof r);
    t[0] = in->location.t.x;
    t[1] = in->location.t.y;
    t[2] = in->location.t.z;
    uint32_t wheel = UINT32_MAX, role = WHEEL_ROLE_NONE;
    if (is_vehicle) {
      /* instances sit in their part's frame: bake the part hierarchy so the
         blob's transforms are in the car's frame */
      float pr[9], pt[3];
      vehicle_part_transform(car, in->block, pr, pt);
      float nr[9];
      mat3_mul9(nr, r, pr);
      float nt[3];
      for (int k = 0; k < 3; k++)
        nt[k] = r[k * 3 + 0] * pt[0] + r[k * 3 + 1] * pt[1] + r[k * 3 + 2] * pt[2] + t[k];
      memcpy(r, nr, sizeof nr);
      t[0] = nt[0];
      t[1] = nt[1];
      t[2] = nt[2];
      if (level_root == TMUF_VEHICLE_NO_PART || !is_descendant_of(car, in->block, level_root))
        draw = 0;
      instance_wheel(car, level, in->block, &wheel, &role);
    }
    bw_u32(w, remap[in->mesh]);
    bw_u32(w, in->material);
    bw_bytes(w, r, sizeof r);
    bw_bytes(w, t, sizeof t);
    bw_u32(w, draw ? 1u : 0u);

    /* placement in the lightmap atlas: atlas uv = scale * uv + offset */
    const tmuf_lightmap_corpus *corpus = NULL;
    if (!is_vehicle && lightmap && in->lightmap < lightmap->corpus_count &&
        lightmap->corpora[in->lightmap].column != UINT32_MAX)
      corpus = &lightmap->corpora[in->lightmap];
    bw_u32(w, corpus ? 1u : 0u);
    bw_f32(w, corpus ? corpus->scale[0] : 0.0f);
    bw_f32(w, corpus ? corpus->scale[1] : 0.0f);
    bw_f32(w, corpus ? corpus->offset[0] : 0.0f);
    bw_f32(w, corpus ? corpus->offset[1] : 0.0f);
    bw_u32(w, wheel);
    bw_u32(w, role);
  }
}

/* The shown level's visual wheels: the simulation wheel each follows, whether
   it steers, and the pivot (car frame) of its rolling and steering parts. */
static void bw_wheels(blob_writer *w, const tmuf_vehicle_visuals *car) {
  const tmuf_vehicle_visual_level *level = shown_level(car);
  uint32_t count = level ? level->wheel_count : 0;
  bw_u32(w, count);
  for (uint32_t k = 0; k < count; k++) {
    const tmuf_vehicle_visual_wheel *vw = &level->wheels[k];
    bw_u32(w, vw->wheel);
    bw_u32(w, vw->steers ? 1u : 0u);
    const uint32_t parts[2] = {vw->rolling, vw->steering};
    for (int p = 0; p < 2; p++) {
      float r[9], t[3];
      vehicle_part_transform(car, parts[p], r, t);
      bw_u32(w, parts[p] != TMUF_VEHICLE_NO_PART && parts[p] < car->part_count ? 1u : 0u);
      bw_bytes(w, t, sizeof t);
    }
  }
}

static int write_visual_blob(blob_writer *w, const tmuf_track *track) {
  const tmuf_visuals *v = tmuf_track_visuals(track);
  if (!v)
    return 0;

  uint32_t mesh_count = 0;
  uint32_t *remap = build_mesh_remap(v, &mesh_count);
  if (!remap)
    return 0;

  const tmuf_lightmap *lightmap = tmuf_track_lightmap(track);

  bw_u32(w, 0x56494D54u); /* "TMIV" */
  bw_u32(w, 2u);
  bw_u32(w, lightmap ? lightmap->size : 0u);
  bw_meshes(w, v, remap, mesh_count);
  bw_materials(w, v);
  bw_instances(w, v, remap, 0, NULL, lightmap);
  free(remap);

  const tmuf_vehicle_visuals *car = tmuf_track_vehicle_visuals(track);
  if (car && car->visuals.mesh_count) {
    bw_u32(w, 1u);
    uint32_t car_mesh_count = 0;
    uint32_t *car_remap = build_mesh_remap(&car->visuals, &car_mesh_count);
    if (!car_remap)
      return 0;
    bw_meshes(w, &car->visuals, car_remap, car_mesh_count);
    bw_materials(w, &car->visuals);
    bw_instances(w, &car->visuals, car_remap, 1, car, NULL);
    free(car_remap);
    bw_wheels(w, car);
  } else {
    bw_u32(w, 0u);
  }
  return 1;
}

EMSCRIPTEN_KEEPALIVE
int tmuf_web_visuals_size(int track) {
  tmuf_track *t = get_track(track);
  if (!t)
    return 0;
  blob_writer w = {NULL, 0};
  if (!write_visual_blob(&w, t) || w.pos > INT_MAX)
    return 0;
  return (int)w.pos;
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_write_visuals(int track, uint8_t *out) {
  tmuf_track *t = get_track(track);
  if (!t || !out)
    return;
  blob_writer w = {out, 0};
  write_visual_blob(&w, t);
}

EMSCRIPTEN_KEEPALIVE
void *tmuf_web_read_pack_file(int packs, const char *path, int *size) {
  tmuf_packs *p = get_packs(packs);
  if (size)
    *size = 0;
  if (!p || !path)
    return NULL;
  size_t n = 0;
  void *data = tmuf_packs_read(p, path, &n);
  if (!data)
    return NULL;
  if (n > INT_MAX) {
    tmuf_free(data);
    return NULL;
  }
  if (size)
    *size = (int)n;
  return data;
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_free(void *p) { tmuf_free(p); }

/*
 * Same as tmuf_web_run_replay, but takes a packs handle and the replay bytes
 * from memory. Returns the finish race time, -1 if the race did not finish,
 * or -2 on a load failure.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_run_replay_handle(int packs, const void *bytes, int size) {
  tmuf_packs *p = get_packs(packs);
  if (!p || !bytes || size < 0)
    return -1;
  return simulate_replay(p, bytes, (size_t)size);
}

/* ---- track information ---- */

static int json_put(char *out, int cap, int pos, const char *s) {
  for (; s && *s; s++) {
    char esc[8];
    const unsigned char c = (unsigned char)*s;
    if (c == '"' || c == '\\')
      snprintf(esc, sizeof esc, "\\%c", c);
    else if (c < 0x20)
      snprintf(esc, sizeof esc, "\\u%04x", c);
    else {
      esc[0] = (char)c;
      esc[1] = 0;
    }
    for (const char *e = esc; *e; e++) {
      if (pos + 1 < cap)
        out[pos] = *e;
      pos++;
    }
  }
  if (cap > 0)
    out[pos + 1 < cap ? pos : cap - 1] = 0;
  return pos;
}

static int json_raw(char *out, int cap, int pos, const char *s) {
  for (; *s; s++) {
    if (pos + 1 < cap)
      out[pos] = *s;
    pos++;
  }
  if (cap > 0)
    out[pos + 1 < cap ? pos : cap - 1] = 0;
  return pos;
}

/*
 * The track as JSON: {"name", "environment", "decoration", "vehicle",
 * "checkpoints", "laps"}. Writes at most cap bytes (NUL-terminated) and
 * returns the full length, so a call with cap 0 measures.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_track_info(int track, char *out, int cap) {
  tmuf_track *t = get_track(track);
  if (!t)
    return -1;
  char num[64];
  int pos = 0;
  pos = json_raw(out, cap, pos, "{\"name\":\"");
  pos = json_put(out, cap, pos, tmuf_track_name(t));
  pos = json_raw(out, cap, pos, "\",\"environment\":\"");
  pos = json_put(out, cap, pos, tmuf_track_environment(t));
  pos = json_raw(out, cap, pos, "\",\"decoration\":\"");
  pos = json_put(out, cap, pos, tmuf_track_decoration(t));
  pos = json_raw(out, cap, pos, "\",\"vehicle\":\"");
  pos = json_put(out, cap, pos, tmuf_track_vehicle(t));
  snprintf(num, sizeof num, "\",\"checkpoints\":%u,\"laps\":%u}", tmuf_track_checkpoints(t), tmuf_track_laps(t));
  pos = json_raw(out, cap, pos, num);
  return pos;
}

/* ---- the map's weather: the light it gives ---- */

/* A weather picture the browser must place in the virtual FS (the disk
   files are empty placeholders there), or NULL when it is inside the packs
   or there is none. */
static const char *disk_file(const tmuf_weather_file *f) { return f && !f->pack_file ? f->file : NULL; }

static const tmuf_weather_skin_entry *skin_entry(const tmuf_weather *w, const char *name) {
  for (uint32_t i = 0; i < w->skin_entry_count; i++)
    if (w->skin_entries[i].name && strcmp(w->skin_entries[i].name, name) == 0)
      return &w->skin_entries[i];
  return NULL;
}

/* The sky's colour picture: the skin's SkyColor (a vertical gradient over
   the time of day), else the weather's sky gradient. */
static const tmuf_weather_file *sky_picture(const tmuf_weather *w) {
  const tmuf_weather_skin_entry *e = skin_entry(w, "SkyColor");
  if (e && (e->file.file || e->file.pack_file))
    return &e->file;
  if (w->sky_gradient.file || w->sky_gradient.pack_file)
    return &w->sky_gradient;
  return NULL;
}

/* The used file of the mood skin's entry with this name, or NULL. */
static const tmuf_weather_file *skin_picture(const tmuf_weather *w, const char *name) {
  for (uint32_t i = 0; i < w->skin_entry_count; i++)
    if (w->skin_entries[i].name && !strcmp(w->skin_entries[i].name, name))
      return &w->skin_entries[i].file;
  return NULL;
}

/*
 * The files the lighting reads, one per line as "key<TAB>path<TAB>where",
 * where is "disk" (a path in the virtual FS that must hold the real file
 * before tmuf_web_lighting) or "pack". Keys: sun, moon, ambient, double,
 * fog, sky, cloudsmin, cloudsmax; and panorama and ceiling, pictures for
 * the page (not read by the lighting). Same size convention as
 * tmuf_web_track_info.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_weather_files(int track, char *out, int cap) {
  tmuf_track *t = get_track(track);
  if (!t)
    return -1;
  const tmuf_weather *w = tmuf_track_weather(t);
  if (cap > 0)
    out[0] = 0;
  if (!w)
    return 0;
  const struct {
    const char *key;
    const tmuf_weather_file *file;
  } files[] = {
      {"sun", &w->light_sun},     {"moon", &w->light_moon}, {"ambient", &w->light_ambient},
      {"double", &w->light_double_sided}, {"fog", &w->fog_color}, {"sky", sky_picture(w)},
      {"cloudsmin", &w->clouds_min}, {"cloudsmax", &w->clouds_max},
      /* the mood's sky pictures where the environment has no sky gradient
         (all but Stadium): a 360-degree panorama and its ceiling */
      {"panorama", skin_picture(w, "SkyPanoramic")}, {"ceiling", skin_picture(w, "SkyCeiling")},
  };
  int pos = 0;
  for (size_t i = 0; i < sizeof files / sizeof files[0]; i++) {
    const tmuf_weather_file *f = files[i].file;
    if (!f || (!f->file && !f->pack_file))
      continue;
    pos = json_raw(out, cap, pos, files[i].key);
    pos = json_raw(out, cap, pos, "\t");
    pos = json_raw(out, cap, pos, f->pack_file ? f->pack_file : f->file);
    pos = json_raw(out, cap, pos, disk_file(f) ? "\tdisk\n" : "\tpack\n");
  }
  return pos;
}

/* A TGA picture's pixels (BGR or BGRA), rows as stored: the order
   tmuf_picture_sample takes. Adapted from the library's tmuf_weather tool. */
typedef struct picture {
  uint32_t w, h, bytes;
  uint8_t *pixels;
} picture;

static int load_tga(const tmuf_packs *packs, const tmuf_weather_file *f, picture *p) {
  memset(p, 0, sizeof *p);
  size_t n = 0;
  uint8_t *d = NULL;
  if (f->pack_file) {
    d = tmuf_packs_read(packs, f->pack_file, &n);
  } else if (f->file) {
    d = read_file(f->file, &n);
  }
  if (!d || n < 18) {
    if (f->pack_file)
      tmuf_free(d);
    else
      free(d);
    return 0;
  }
  const uint32_t type = d[2], w = d[12] | (uint32_t)d[13] << 8, h = d[14] | (uint32_t)d[15] << 8, bpp = d[16];
  const size_t px = bpp / 8u;
  size_t o = 18u + d[0], need = (size_t)w * h * px;
  int ok = 0;
  if ((type == 2 || type == 10) && (px == 3 || px == 4) && (p->pixels = malloc(need ? need : 1))) {
    if (type == 2) {
      if (o + need <= n) {
        memcpy(p->pixels, d + o, need);
        ok = 1;
      }
    } else {
      size_t got = 0;
      while (got < need && o < n) {
        const uint8_t c = d[o++];
        const size_t count = (size_t)(c & 0x7f) + 1;
        for (size_t k = 0; k < count && got < need; k++) {
          if (o + px > n)
            break;
          memcpy(p->pixels + got, d + o, px);
          got += px;
          if (!(c & 0x80))
            o += px;
        }
        if (c & 0x80)
          o += px;
      }
      ok = got == need;
    }
  }
  if (f->pack_file)
    tmuf_free(d);
  else
    free(d);
  if (!ok) {
    free(p->pixels);
    p->pixels = NULL;
    return 0;
  }
  p->w = w;
  p->h = h;
  p->bytes = (uint32_t)px;
  return 1;
}

/* rgb (0..255) of a picture at (u, v); 0 if it cannot be read */
static int sample_rgb(const tmuf_packs *packs, const tmuf_weather_file *f, float u, float v, uint8_t rgb[3]) {
  rgb[0] = rgb[1] = rgb[2] = 0;
  if (!f || (!f->file && !f->pack_file))
    return 0;
  picture p;
  if (!load_tga(packs, f, &p))
    return 0;
  uint8_t px[4] = {0, 0, 0, 0};
  tmuf_picture_sample(p.pixels, p.w, p.h, p.bytes, u, v, px);
  free(p.pixels);
  rgb[0] = px[2]; /* BGR(A) */
  rgb[1] = px[1];
  rgb[2] = px[0];
  return 1;
}

/*
 * The light at the mood's start time, as the game's weather sets it. Writes
 * 48 floats:
 *   0-2   direction the directional light travels (world)
 *   3-5   its colour (0..1): light_sun, or light_moon when the moon is used
 *   6-8   ambient colour       9-11  double-sided light colour
 *   12-14 fog colour           15    fog start   16 fog end   17 fog density
 *   18    1 when the light is the moon        19 1 when the map is night
 *   20    remapped day time    21 specular intensity   22 specular power
 *   23    sky picture height (0: none); then 24 sky colours below
 *   24-47 the sky picture's column at the day time: 8 samples x rgb, from
 *         v = 0 to v = 7/8
 * Returns 1, or 0 when the track has no weather.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_lighting(int packs, int track, float *out) {
  tmuf_packs *p = get_packs(packs);
  tmuf_track *t = get_track(track);
  if (!p || !t || !out)
    return 0;
  memset(out, 0, sizeof(float) * 48);
  const tmuf_weather *w = tmuf_track_weather(t);
  if (!w)
    return 0;
  const tmuf_day_time *time = &w->start;
  const float u = time->remapped;
  uint8_t sun[3], moon[3], amb[3], dbl[3];
  sample_rgb(p, &w->light_sun, u, 0.0f, sun);
  sample_rgb(p, &w->light_moon, u, 0.0f, moon);
  sample_rgb(p, &w->light_ambient, u, 0.0f, amb);
  if (!sample_rgb(p, &w->light_double_sided, u, 0.0f, dbl))
    memcpy(dbl, sun, 3);
  float dir[3] = {0.0f, -1.0f, 0.0f};
  const int is_moon = tmuf_day_time_light(time, sun, moon, dir);
  const uint8_t *light = is_moon ? moon : sun;
  tmuf_weather_fog fog;
  float spec_intensity = 0.0f, spec_power = 0.0f;
  tmuf_weather_at(w, time, &fog, &spec_intensity, &spec_power);
  uint8_t fog_rgb[3];
  if (sample_rgb(p, &w->fog_color, u, 0.0f, fog_rgb)) {
    for (int c = 0; c < 3; c++)
      fog.rgb[c] = fog_rgb[c] / 255.0f;
  }
  for (int c = 0; c < 3; c++) {
    out[0 + c] = dir[c];
    out[3 + c] = light[c] / 255.0f;
    out[6 + c] = amb[c] / 255.0f;
    out[9 + c] = dbl[c] / 255.0f;
    out[12 + c] = fog.rgb[c];
  }
  out[15] = fog.start;
  out[16] = fog.end;
  out[17] = fog.density;
  out[18] = (float)is_moon;
  out[19] = (float)w->is_night;
  out[20] = time->remapped;
  out[21] = spec_intensity;
  out[22] = spec_power;
  const tmuf_weather_file *sky = sky_picture(w);
  picture sp;
  if (sky && load_tga(p, sky, &sp)) {
    out[23] = (float)sp.h;
    for (int k = 0; k < 8; k++) {
      uint8_t px[4] = {0, 0, 0, 0};
      tmuf_picture_sample(sp.pixels, sp.w, sp.h, sp.bytes, u, (float)k / 8.0f, px);
      out[24 + k * 3 + 0] = px[2] / 255.0f;
      out[24 + k * 3 + 1] = px[1] / 255.0f;
      out[24 + k * 3 + 2] = px[0] / 255.0f;
    }
    free(sp.pixels);
  }
  return 1;
}

/* ---- per-frame extras ---- */

/*
 * The car's wheels: writes 1 + 4 * TMUF_CAR_MAX_WHEELS floats: the wheel
 * count, then per wheel its visual steer angle (radians), spin angle
 * (radians), suspension offset (car-frame y from its rest position) and 1
 * when it touches the ground. Returns the wheel count.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_get_wheels(int world, float *out) {
  tmuf_world *w = get_world(world);
  if (!w || !out)
    return 0;
  uint32_t count = w->sim.car.wheel_count;
  if (count > TMUF_CAR_MAX_WHEELS)
    count = TMUF_CAR_MAX_WHEELS;
  out[0] = (float)count;
  for (uint32_t i = 0; i < count; i++) {
    const tmuf_car_wheel *wh = &w->sim.car.wheels[i];
    out[1 + i * 4 + 0] = wh->steer_angle;
    out[1 + i * 4 + 1] = wh->spin_angle;
    out[1 + i * 4 + 2] = wh->cur_iso.t.y - wh->rest_iso.t.y;
    out[1 + i * 4 + 3] = wh->contact ? 1.0f : 0.0f;
  }
  return (int)count;
}

/*
 * The camera's ground probe: the fraction t in [0, 1] of the segment from
 * (x, y, z) by (dx, dy, dz) where it first meets the track's collision, or
 * 1 when it meets nothing.
 */
EMSCRIPTEN_KEEPALIVE
float tmuf_web_segment_cast(int track, float x, float y, float z, float dx, float dy, float dz) {
  tmuf_track *t = get_track(track);
  if (!t)
    return 1.0f;
  const float start[3] = {x, y, z}, seg[3] = {dx, dy, dz};
  float hit = 1.0f;
  if (!tmuf_track_segment_cast(t, start, seg, &hit))
    return 1.0f;
  return hit < 0.0f ? 0.0f : hit > 1.0f ? 1.0f : hit;
}

/* Sets the next tick's input with the input-event flag (replays). */
EMSCRIPTEN_KEEPALIVE
void tmuf_web_set_input_event(int world, int accelerate, int brake, int steer, int respawn, int input_event);

/*
 * n ticks of a world in one call, as tmuf_web_set_input_event and
 * tmuf_web_tick one at a time would: inputs holds 5 ints a tick (accelerate,
 * brake, steer, respawn, event). With sum, each tick's state (tmuf_web_get_state's
 * 20 floats, as their bits) is folded into it (FNV-1a), as the page's trace()
 * did tick by tick. Returns the ticks run.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_run_inputs(int world, const int32_t *inputs, int n, uint32_t *sum) {
  if (!get_world(world) || !inputs || n < 0)
    return 0;
  float state[20];
  uint32_t h = sum ? *sum : 0;
  for (int i = 0; i < n; i++) {
    const int32_t *in = inputs + (size_t)i * 5;
    tmuf_web_set_input_event(world, in[0], in[1], in[2], in[3], in[4]);
    tmuf_web_tick(world);
    if (sum) {
      tmuf_web_get_state(world, state);
      for (int k = 0; k < 20; k++) {
        uint32_t bits;
        memcpy(&bits, &state[k], 4);
        h = (h ^ bits) * 0x01000193u;
      }
    }
  }
  if (sum)
    *sum = h;
  return n;
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_set_input_event(int world, int accelerate, int brake, int steer, int respawn, int input_event) {
  /* respawn 2: back to the car as it took the last checkpoint (the app's
     respawn); before any checkpoint, the game's respawn at the start */
  if (respawn == 2) {
    tmuf_world *cw = get_world(world);
    respawn = cw && restore_checkpoint_car(world, cw) ? 0 : 1;
  }
  tmuf_web_set_input(world, accelerate, brake, steer, respawn);
  tmuf_world *w = get_world(world);
  if (w)
    w->input.input_event = input_event ? 1 : 0;
}

/* ---- replays: their inputs, to drive a world tick by tick ---- */

EMSCRIPTEN_KEEPALIVE
int tmuf_web_load_replay(const void *bytes, int size) {
  char err[600];
  if (!bytes || size <= 0)
    return -1;
  int slot = alloc_slot((void **)web_replays, TMUF_WEB_MAX_REPLAYS);
  if (slot < 0)
    return -1;
  tmuf_replay *r = tmuf_replay_load(bytes, (size_t)size, err, sizeof err);
  if (!r) {
    fprintf(stderr, "tmuf_web: replay: %s\n", err);
    return -2;
  }
  web_replays[slot] = r;
  return slot;
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_free_replay(int replay) {
  if (replay < 0 || replay >= TMUF_WEB_MAX_REPLAYS || !web_replays[replay])
    return;
  tmuf_replay_free(web_replays[replay]);
  web_replays[replay] = NULL;
}

/* Number of ticks of input; with out (5 ints per tick: accelerate, brake,
   steer, respawn, input_event) set, copies them. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_replay_inputs(int replay, int32_t *out) {
  if (replay < 0 || replay >= TMUF_WEB_MAX_REPLAYS || !web_replays[replay])
    return -1;
  const tmuf_input *inputs = NULL;
  uint32_t count = tmuf_replay_inputs(web_replays[replay], &inputs);
  if (out) {
    for (uint32_t i = 0; i < count; i++) {
      out[i * 5 + 0] = inputs[i].accelerate;
      out[i * 5 + 1] = inputs[i].brake;
      out[i * 5 + 2] = inputs[i].steer;
      out[i * 5 + 3] = inputs[i].respawn;
      out[i * 5 + 4] = inputs[i].input_event;
    }
  }
  return (int)count;
}

/* The replay's recorded finish race time (ms). */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_replay_race_time(int replay) {
  if (replay < 0 || replay >= TMUF_WEB_MAX_REPLAYS || !web_replays[replay])
    return -1;
  return (int)tmuf_replay_race_time(web_replays[replay]);
}

/* The map a loaded replay carries (its Challenge.Gbx bytes): copied to out
   when out is not NULL. Returns the size, 0 without one, -1 for a bad handle. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_replay_map(int replay, void *out) {
  if (replay < 0 || replay >= TMUF_WEB_MAX_REPLAYS || !web_replays[replay])
    return -1;
  size_t size = 0;
  const void *map = tmuf_replay_map(web_replays[replay], &size);
  if (!map || size == 0 || size > 0x7fffffff)
    return 0;
  if (out)
    memcpy(out, map, size);
  return (int)size;
}

/* ---- the sky's 3D clouds ---- */

/*
 * The clouds' sprites as floats (tmuf_web_clouds with out NULL measures):
 *   piece_count, then per piece:
 *     sprite_count, then per sprite 11 floats: centre (3, in the piece
 *     mesh's frame), the quad's corners relative to the centre for a camera
 *     with right = +x and up = +y (left, right, bottom, top), and its atlas
 *     cell (u0, v0, u1, v1; (u0, v0) at the bottom left)
 * Returns the float count, 0 when the weather has no clouds.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_clouds(int track, float *out) {
  tmuf_track *t = get_track(track);
  const tmuf_weather *w = t ? tmuf_track_weather(t) : NULL;
  if (!w || !w->sky_clouds.piece_count)
    return 0;
  const tmuf_weather_sky_clouds *c = &w->sky_clouds;
  int n = 0;
#define PUT(v)            \
  do {                    \
    if (out)              \
      out[n] = (float)(v); \
    n++;                  \
  } while (0)
  PUT(c->piece_count);
  const float right[3] = {1, 0, 0}, up[3] = {0, 1, 0};
  for (uint32_t i = 0; i < c->piece_count; i++) {
    const tmuf_weather_cloud_piece *piece = &c->pieces[i];
    const tmuf_visual_instance *in = &c->visuals.instances[piece->instance];
    const tmuf_visual_mesh *mesh = in->mesh < c->visuals.mesh_count ? &c->visuals.meshes[in->mesh] : NULL;
    const uint32_t count = mesh && (mesh->flags & TMUF_VISUAL_SPRITES) ? mesh->vertex_count : 0;
    PUT(count);
    for (uint32_t k = 0; k < count; k++) {
      const float *v = (const float *)(mesh->vertices + (size_t)k * mesh->vertex_stride);
      float corners[4][3], uv[4][2];
      tmuf_cloud_sprite_quad(mesh, k, right, up, corners, uv);
      PUT(v[0]);
      PUT(v[1]);
      PUT(v[2]);
      PUT(corners[0][0] - v[0]);
      PUT(corners[1][0] - v[0]);
      PUT(corners[0][1] - v[1]);
      PUT(corners[2][1] - v[1]);
      PUT(uv[0][0]);
      PUT(uv[0][1]);
      PUT(uv[3][0]);
      PUT(uv[3][1]);
    }
  }
#undef PUT
  return n;
}

/*
 * Where the clouds are for a camera at (x, y, z) at a clock time (ms): up
 * to cap draws, 13 floats each: the piece, then its location (rotation r[9]
 * row-major, translation t[3]) from the piece mesh's frame to the world.
 * Returns the draw count.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_clouds_place(int track, float x, float y, float z, float far_distance, int time_ms, float *out, int cap) {
  tmuf_track *t = get_track(track);
  const tmuf_weather *w = t ? tmuf_track_weather(t) : NULL;
  if (!w || !w->sky_clouds.piece_count || cap <= 0)
    return 0;
  tmuf_cloud_draw *draws = malloc(sizeof *draws * (size_t)cap);
  if (!draws)
    return 0;
  const float eye[3] = {x, y, z};
  uint32_t count = tmuf_weather_clouds_place(w, eye, far_distance, (uint32_t)time_ms, draws, (uint32_t)cap);
  if (count > (uint32_t)cap)
    count = (uint32_t)cap;
  for (uint32_t i = 0; i < count; i++) {
    float *o = out + i * 13;
    const tmuf_iso4 *l = &draws[i].location;
    o[0] = (float)draws[i].piece;
    for (int r = 0; r < 3; r++)
      for (int c = 0; c < 3; c++)
        o[1 + r * 3 + c] = l->r.m[r][c];
    o[10] = l->t.x;
    o[11] = l->t.y;
    o[12] = l->t.z;
  }
  free(draws);
  return (int)count;
}

/* The clouds' colours at the mood's start time: min rgb then max rgb
   (GbxCloudsRgbMin / Max, 0..1), and the clouds' picture (its path, as the
   visual materials give theirs) via tmuf_web_clouds_texture. Returns 1 when
   the weather has the colour pictures. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_clouds_colors(int packs, int track, float *out) {
  tmuf_packs *p = get_packs(packs);
  tmuf_track *t = get_track(track);
  const tmuf_weather *w = t ? tmuf_track_weather(t) : NULL;
  if (!p || !w)
    return 0;
  uint8_t lo[3], hi[3];
  int ok = sample_rgb(p, &w->clouds_min, w->start.remapped, 0.0f, lo);
  ok &= sample_rgb(p, &w->clouds_max, w->start.remapped, 0.0f, hi);
  for (int c = 0; c < 3; c++) {
    out[c] = lo[c] / 255.0f;
    out[3 + c] = hi[c] / 255.0f;
  }
  return ok;
}

/* The clouds' picture: the first texture of their material (a path on disk
   or in the packs), "" when there is none. */
EMSCRIPTEN_KEEPALIVE
const char *tmuf_web_clouds_texture(int track) {
  tmuf_track *t = get_track(track);
  const tmuf_weather *w = t ? tmuf_track_weather(t) : NULL;
  if (!w || !w->sky_clouds.visuals.material_count)
    return "";
  const tmuf_visual_material *m = &w->sky_clouds.visuals.materials[0];
  for (uint32_t i = 0; i < m->texture_count; i++) {
    const tmuf_visual_texture *tx = &m->textures[i];
    if (tx->file)
      return tx->file;
    if (tx->pack_file)
      return tx->pack_file;
  }
  return "";
}
