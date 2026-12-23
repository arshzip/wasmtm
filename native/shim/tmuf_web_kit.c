/*
 * Kits: a loaded track's physics as one block of bytes, and a track made from
 * it again without the game's packs or the map. Used by the maps
 * (slop-docs/MAPS.md): the simulation that comes out is the one that went in,
 * number for number, so the same inputs give the same run.
 *
 * What is kept is the track's template (the car at time 0 in its static
 * world, the struct every world is a copy of) with what its pointers lead to.
 * Pointers are stored as indices. The structs are written as they lie in
 * memory, so a kit fits only a build with the same layout: it starts with a
 * fingerprint of it (tmuf_web_kit_layout), and one that does not match is
 * refused.
 */
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif

#include <tmuf_physics/tmuf_physics.h>

#include "common/api_common.h"
#include "reference/sim.h"

#define KIT_MAGIC 0x314b4d52u /* "RMK1" */

tmuf_track *tmuf_web_track_get(int handle);
int tmuf_web_track_put(tmuf_track *track);

/* as reference/backend.c has it */
typedef struct kit_track {
  tmuf_track_base base;
  ref_sim tpl;
} kit_track;

/* ---- the layout ---- */

static uint32_t mix(uint32_t h, uint32_t v) {
  for (int i = 0; i < 4; i++) {
    h ^= (v >> (8 * i)) & 0xffu;
    h *= 16777619u;
  }
  return h;
}

EMSCRIPTEN_KEEPALIVE
uint32_t tmuf_web_kit_layout(void) {
  const size_t sizes[] = {
      sizeof(void *),
      sizeof(ref_sim),
      sizeof(tmuf_race),
      sizeof(tmuf_stunts),
      sizeof(tmuf_scene_water),
      sizeof(tmuf_car_def),
      sizeof(tmuf_vehicle_tuning),
      sizeof(tmuf_vt_curves),
      sizeof(tmuf_car),
      sizeof(tmuf_car_wheel),
      sizeof(tmuf_dyna),
      sizeof(tmuf_detect),
      sizeof(tmuf_collision_tree),
      sizeof(tmuf_surface),
      sizeof(tmuf_static_record),
      sizeof(tmuf_static_cell),
      sizeof(tmuf_iso4),
      offsetof(ref_sim, race),
      offsetof(ref_sim, water),
      offsetof(ref_sim, def),
      offsetof(ref_sim, car),
      offsetof(ref_sim, body),
      offsetof(ref_sim, trees),
      offsetof(ref_sim, gravity_y),
      offsetof(ref_sim, shared),
      offsetof(tmuf_car_def, wheels),
      offsetof(tmuf_car_def, materials),
      offsetof(tmuf_car_def, root),
      offsetof(tmuf_car, wheels),
      offsetof(tmuf_car, sound),
      offsetof(tmuf_car, water),
      offsetof(tmuf_car, frame),
      offsetof(tmuf_race, passed),
      offsetof(tmuf_race, spawn),
      offsetof(tmuf_surface, vertices),
      offsetof(tmuf_surface, material_ids),
  };
  uint32_t h = 2166136261u;
  for (size_t i = 0; i < sizeof sizes / sizeof *sizes; i++)
    h = mix(h, (uint32_t)sizes[i]);
  return h;
}

/* a simulation's own numbers only: nothing it points to, nothing it grows */
static void forget_pointers(ref_sim *c) {
  memset(&c->world, 0, sizeof c->world);
  memset(&c->triggers, 0, sizeof c->triggers);
  memset(&c->nonstatic, 0, sizeof c->nonstatic);
  c->race.checkpoint_times = c->race.checkpoint_scores = NULL;
  c->race.checkpoint_time_count = c->race.checkpoint_time_cap = 0;
  c->race.passed = c->race.role = c->race.respawn_current = NULL;
  c->race.slot = NULL;
  c->race.spawn = NULL;
  c->water.cells = NULL;
  for (uint32_t i = 0; i < TMUF_CAR_MAX_WHEELS; i++)
    c->def.wheels[i].tree = c->car.wheels[i].tree = NULL;
  c->def.fake_texture.pixels = NULL;
  c->def.root = NULL;
  c->car.def = NULL;
  c->car.t = NULL;
  c->car.body = NULL;
  c->car.water = NULL;
  c->body.replacements = NULL;
  c->body.replacement_count = c->body.replacement_cap = 0;
  memset(&c->buf, 0, sizeof c->buf);
  uint32_t pair = c->det.group_pair;
  memset(&c->det, 0, sizeof c->det);
  c->det.group_pair = pair;
  c->trees = NULL;
  c->child_ptrs = NULL;
  c->corpus_iso = NULL;
  c->shared = 0;
}

/* ---- writing ---- */

typedef struct shape {
  const void *data;
  size_t size, at;
} shape;

typedef struct writer {
  uint8_t *out; /* NULL: only measure */
  size_t at;
  /* the surfaces' arrays written so far: many are the same */
  shape *shapes;
  uint32_t shape_count, shape_cap;
} writer;

/* Where the last kit written has each surface array it holds (the first of
   each kind): its place and size, for tools/maps/kits.mjs, which keeps them
   in one store for all maps (many maps have the same blocks). */
static uint32_t *last_spans;
static uint32_t last_span_count;

/* n bytes, then up to a multiple of four */
static void put(writer *w, const void *p, size_t n) {
  if (w->out && n)
    memcpy(w->out + w->at, p, n);
  w->at += n;
  while (w->at & 3u) {
    if (w->out)
      w->out[w->at] = 0;
    w->at++;
  }
}

static void put_u32(writer *w, uint32_t v) { put(w, &v, 4); }

/* A surface's array: where it is, if one like it was written before; else 0,
   and then it. Returns 0 when out of memory. */
static int put_shape(writer *w, const void *data, size_t size) {
  for (uint32_t i = 0; size && i < w->shape_count; i++)
    if (w->shapes[i].size == size && (w->shapes[i].data == data || !memcmp(w->shapes[i].data, data, size))) {
      put_u32(w, (uint32_t)w->shapes[i].at);
      return 1;
    }
  put_u32(w, 0);
  if (w->shape_count == w->shape_cap) {
    uint32_t cap = w->shape_cap ? w->shape_cap * 2 : 256;
    shape *more = realloc(w->shapes, sizeof *more * cap);
    if (!more)
      return 0;
    w->shapes = more;
    w->shape_cap = cap;
  }
  w->shapes[w->shape_count++] = (shape){data, size, w->at};
  put(w, data, size);
  return 1;
}

static uint32_t surface_index(const tmuf_static_world *w, const tmuf_surface *s) {
  for (uint32_t i = 0; s && i < w->surf_count; i++)
    if (w->surfs[i] == s)
      return i + 1;
  return 0;
}

static int put_world(writer *w, const tmuf_static_world *world) {
  put_u32(w, world->surf_count);
  put_u32(w, world->record_count);
  put_u32(w, world->cell_count);
  for (uint32_t i = 0; i < world->surf_count; i++) {
    tmuf_surface s = *world->surfs[i];
    s.key = NULL;
    s.vertices = NULL;
    s.triangles = s.cells = s.material_ids = NULL;
    s.tri_vertices = NULL;
    s.pylon_raise = 0; /* its raised copies are plain surfaces here */
    put(w, &s, sizeof s);
    const tmuf_surface *from = world->surfs[i];
    int mesh = from->type == TMUF_SURFACE_MESH;
    if (!put_shape(w, from->vertices, mesh ? (size_t)from->vertex_count * 12 : 0) ||
        !put_shape(w, from->triangles, mesh ? (size_t)from->triangle_count * 32 : 0) ||
        !put_shape(w, from->cells, mesh ? (size_t)from->cell_count * 32 : 0))
      return 0;
    put(w, from->material_ids, from->material_count);
  }
  for (uint32_t i = 0; i < world->record_count; i++) {
    tmuf_static_record r = world->records[i];
    uint32_t surf = surface_index(world, r.surf);
    if (!surf)
      return 0;
    r.surf = (const tmuf_surface *)(uintptr_t)surf;
    put(w, &r, sizeof r);
  }
  put(w, world->cells, sizeof *world->cells * world->cell_count);
  return 1;
}

static uint32_t tree_index(const ref_sim *s, const tmuf_collision_tree *t) { return t ? (uint32_t)(t - s->trees) + 1 : 0; }

static int put_sim(writer *w, const ref_sim *s) {
  ref_sim c = *s;
  forget_pointers(&c);
  put(w, &c, sizeof c);

  if (!put_world(w, &s->world) || !put_world(w, &s->triggers) || !put_world(w, &s->nonstatic))
    return 0;

  size_t n = s->corpus_count ? s->corpus_count : 1;
  put(w, s->race.passed, s->race.checkpoint_count + 1);
  put(w, s->race.slot, sizeof *s->race.slot * n);
  put(w, s->race.role, n);
  put(w, s->race.respawn_current, n);
  put(w, s->race.spawn, sizeof *s->race.spawn * n);
  put(w, s->corpus_iso, sizeof *s->corpus_iso * n);
  put(w, s->water.cells, s->water.enabled ? (size_t)s->water.dims[0] * s->water.dims[1] : 0);
  const tmuf_car_fake_texture *texture = &s->def.fake_texture;
  put_u32(w, texture->pixels != NULL);
  put(w, texture->pixels, texture->pixels ? (size_t)texture->stride * texture->height : 0);

  uint32_t children = 0;
  for (uint32_t i = 0; i < s->tree_count; i++) {
    tmuf_collision_tree t = s->trees[i];
    uint32_t surf = surface_index(&s->world, t.surf);
    if (t.surf && !surf)
      return 0;
    t.surf = (const tmuf_surface *)(uintptr_t)surf;
    /* the first of its children, counted over all trees */
    uint32_t first = t.children ? (uint32_t)(t.children - s->child_ptrs) : 0;
    t.children = (tmuf_collision_tree **)(uintptr_t)first;
    memset(&t.sphere, 0, sizeof t.sphere);
    t.queued = 0;
    put(w, &t, sizeof t);
    children += t.child_count;
  }
  put_u32(w, children);
  for (uint32_t i = 0; i < children; i++)
    put_u32(w, tree_index(s, s->child_ptrs[i]));
  put_u32(w, tree_index(s, s->def.root));
  for (uint32_t i = 0; i < TMUF_CAR_MAX_WHEELS; i++)
    put_u32(w, tree_index(s, s->def.wheels[i].tree));
  return 1;
}

/* Writes a track's kit to out (NULL: only measures). Returns its size, or 0. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_kit_write(int track, uint8_t *out) {
  tmuf_track *t = tmuf_web_track_get(track);
  if (!t || (const char *)tmuf_track_sim(t) - (const char *)t != (ptrdiff_t)offsetof(kit_track, tpl))
    return 0;
  writer w = {out, 0, NULL, 0, 0};
  put_u32(&w, KIT_MAGIC);
  put_u32(&w, tmuf_web_kit_layout());
  put_u32(&w, tmuf_track_laps(t));
  int whole = put_sim(&w, tmuf_track_sim(t));
  if (whole && out) {
    free(last_spans);
    last_span_count = 0;
    last_spans = malloc(sizeof *last_spans * 2 * (w.shape_count ? w.shape_count : 1));
    if (last_spans)
      for (uint32_t i = 0; i < w.shape_count; i++)
        if (w.shapes[i].size) {
          last_spans[last_span_count * 2] = (uint32_t)w.shapes[i].at;
          last_spans[last_span_count * 2 + 1] = (uint32_t)w.shapes[i].size;
          last_span_count++;
        }
  }
  free(w.shapes);
  return whole ? (int)w.at : 0;
}

/* The surface arrays of the last kit written (tmuf_web_kit_write with out): place and
   size, two numbers each, into out (NULL: only the count). Returns how many. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_kit_spans(uint32_t *out) {
  if (out && last_spans)
    memcpy(out, last_spans, sizeof *last_spans * 2 * last_span_count);
  return (int)last_span_count;
}

/* ---- reading ---- */

typedef struct reader {
  const uint8_t *in;
  size_t at, size;
  int bad;
} reader;

/* the next n bytes (in the kit's own memory), or NULL past its end */
static const void *take(reader *r, size_t n) {
  size_t padded = (n + 3u) & ~(size_t)3u;
  if (r->bad || padded < n || padded > r->size - r->at) {
    r->bad = 1;
    return NULL;
  }
  const void *p = r->in + r->at;
  r->at += padded;
  return p;
}

static uint32_t take_u32(reader *r) {
  const void *p = take(r, 4);
  uint32_t v = 0;
  if (p)
    memcpy(&v, p, 4);
  return v;
}

/* the next count items in memory of their own (at least one item, so never NULL but for an error) */
static void *take_copy(reader *r, size_t count, size_t size) {
  if (count > r->size / (size ? size : 1)) {
    r->bad = 1;
    return NULL;
  }
  const void *p = take(r, count * size);
  void *q = p ? calloc(count ? count : 1, size) : NULL;
  if (!q) {
    r->bad = 1;
    return NULL;
  }
  if (count)
    memcpy(q, p, count * size);
  return q;
}

/* a surface's array, which stays in the kit's memory (the track keeps it) */
static const void *take_shape(reader *r, size_t size) {
  uint32_t at = take_u32(r);
  if (!at)
    return take(r, size);
  if (r->bad || at > r->at || size > r->at - at || (at & 3u)) {
    r->bad = 1;
    return NULL;
  }
  return r->in + at;
}

static void take_world(reader *r, tmuf_static_world *w) {
  uint32_t surfs = take_u32(r), records = take_u32(r), cells = take_u32(r);
  if (r->bad || surfs > r->size / sizeof(tmuf_surface)) {
    r->bad = 1;
    return;
  }
  w->surfs = calloc(surfs ? surfs : 1, sizeof *w->surfs);
  if (!w->surfs) {
    r->bad = 1;
    return;
  }
  w->surf_cap = surfs;
  for (uint32_t i = 0; i < surfs; i++) {
    tmuf_surface *s = take_copy(r, 1, sizeof *s);
    if (!s)
      return;
    s->material_ids = NULL;
    w->surfs[w->surf_count++] = s; /* from here ref_world_free frees it */
    int mesh = s->type == TMUF_SURFACE_MESH;
    s->vertices = take_shape(r, mesh ? (size_t)s->vertex_count * 12 : 0);
    s->triangles = take_shape(r, mesh ? (size_t)s->triangle_count * 32 : 0);
    s->cells = take_shape(r, mesh ? (size_t)s->cell_count * 32 : 0);
    s->material_ids = take_copy(r, s->material_count, 1);
    if (r->bad)
      return;
  }
  w->records = take_copy(r, records, sizeof *w->records);
  for (uint32_t i = 0; !r->bad && i < records; i++) {
    uintptr_t surf = (uintptr_t)w->records[i].surf;
    if (surf < 1 || surf > surfs)
      r->bad = 1;
    else
      w->records[i].surf = w->surfs[surf - 1];
  }
  w->record_count = w->record_cap = r->bad ? 0 : records;
  w->cells = take_copy(r, cells, sizeof *w->cells);
  w->cell_count = w->cell_cap = r->bad ? 0 : cells;
}

static tmuf_collision_tree *tree_at(reader *r, ref_sim *s) {
  uint32_t i = take_u32(r);
  if (i > s->tree_count)
    r->bad = 1;
  return !r->bad && i ? s->trees + (i - 1) : NULL;
}

static void take_sim(reader *r, ref_sim *s) {
  const void *head = take(r, sizeof *s);
  if (!head)
    return;
  memcpy(s, head, sizeof *s);
  forget_pointers(s);
  uint32_t trees = s->tree_count;
  s->tree_count = 0; /* until they are there (ref_sim_free) */
  take_world(r, &s->world);
  take_world(r, &s->triggers);
  take_world(r, &s->nonstatic);
  size_t n = s->corpus_count ? s->corpus_count : 1;
  s->race.passed = take_copy(r, (size_t)s->race.checkpoint_count + 1, 1);
  s->race.slot = take_copy(r, n, sizeof *s->race.slot);
  s->race.role = take_copy(r, n, 1);
  s->race.respawn_current = take_copy(r, n, 1);
  s->race.spawn = take_copy(r, n, sizeof *s->race.spawn);
  s->corpus_iso = take_copy(r, n, sizeof *s->corpus_iso);
  s->water.cells = take_copy(r, s->water.enabled ? (size_t)s->water.dims[0] * s->water.dims[1] : 0, 1);
  tmuf_car_fake_texture *texture = &s->def.fake_texture;
  int pictured = take_u32(r) != 0;
  const uint8_t *pixels = take(r, pictured ? (size_t)texture->stride * texture->height : 0);
  texture->pixels = pictured ? pixels : NULL;
  s->trees = take_copy(r, trees, sizeof *s->trees);
  uint32_t children = take_u32(r);
  if (r->bad || children > r->size / 4) {
    r->bad = 1;
    return;
  }
  s->tree_count = trees;
  s->child_ptrs = calloc(children ? children : 1, sizeof *s->child_ptrs);
  if (!s->child_ptrs) {
    r->bad = 1;
    return;
  }
  for (uint32_t i = 0; i < children; i++)
    s->child_ptrs[i] = tree_at(r, s);
  for (uint32_t i = 0; !r->bad && i < trees; i++) {
    tmuf_collision_tree *t = &s->trees[i];
    uintptr_t surf = (uintptr_t)t->surf, first = (uintptr_t)t->children;
    if (surf > s->world.surf_count || first > children || t->child_count > children - first) {
      r->bad = 1;
      memset(&t->sphere, 0, sizeof t->sphere);
      return;
    }
    t->surf = surf ? s->world.surfs[surf - 1] : NULL;
    t->children = s->child_ptrs + first;
  }
  s->def.root = tree_at(r, s);
  for (uint32_t i = 0; i < TMUF_CAR_MAX_WHEELS; i++)
    s->def.wheels[i].tree = s->car.wheels[i].tree = tree_at(r, s);
  if (!s->def.root)
    r->bad = 1;
  s->car.def = &s->def;
  s->car.t = &s->def.tuning;
  s->car.body = &s->body;
  s->car.water = s->water.enabled ? &s->water : NULL;
  s->det.world = &s->world;
  s->det.out = &s->buf;
}

/* A track from a kit's bytes (which it copies): its handle, -1 without room,
   -2 for a kit of another layout, -3 for a broken one. It has the physics
   only: no visuals, sounds or names. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_kit_load(const uint8_t *bytes, int size) {
  if (!bytes || size < 12)
    return -3;
  kit_track *t = calloc(1, sizeof *t);
  uint8_t *own = malloc((size_t)size);
  if (!t || !own) {
    free(t);
    free(own);
    return -1;
  }
  memcpy(own, bytes, (size_t)size);
  t->base.map_data = own; /* tmuf_track_base_free frees it */
  t->base.map_size = (size_t)size;
  reader r = {own, 0, (size_t)size, 0};
  int result = -3;
  if (take_u32(&r) == KIT_MAGIC) {
    if (take_u32(&r) != tmuf_web_kit_layout()) {
      result = -2;
    } else {
      t->base.laps = take_u32(&r);
      take_sim(&r, &t->tpl);
      if (!r.bad && r.at == r.size)
        result = tmuf_web_track_put((tmuf_track *)t);
    }
  }
  if (result < 0)
    tmuf_track_free((tmuf_track *)t);
  return result;
}

/* The collision's triangles in the world, 9 floats each (NULL: only counted):
   a kit's track has no list of them. */
int tmuf_web_static_triangles(const tmuf_track *t, float *out) {
  const ref_sim *s = tmuf_track_sim(t);
  const tmuf_static_world *worlds[2] = {&s->world, &s->nonstatic};
  int count = 0;
  for (int k = 0; k < 2; k++)
    for (uint32_t i = 0; i < worlds[k]->record_count; i++) {
      const tmuf_static_record *rec = &worlds[k]->records[i];
      const tmuf_surface *sf = rec->surf;
      if (sf->type != TMUF_SURFACE_MESH)
        continue;
      for (uint32_t f = 0; f < sf->triangle_count; f++, count++) {
        if (!out)
          continue;
        uint32_t idx[3];
        memcpy(idx, sf->triangles + (size_t)f * 32 + 16, 12);
        for (int v = 0; v < 3; v++) {
          const float *p = sf->vertices + (size_t)(idx[v] < sf->vertex_count ? idx[v] : 0) * 3;
          const gm_vec3 at = {p[0], p[1], p[2]};
          const float (*m)[3] = rec->iso.r.m;
          float *q = out + (size_t)count * 9 + v * 3;
          q[0] = m[0][0] * at.x + m[0][1] * at.y + m[0][2] * at.z + rec->iso.t.x;
          q[1] = m[1][0] * at.x + m[1][1] * at.y + m[1][2] * at.z + rec->iso.t.y;
          q[2] = m[2][0] * at.x + m[2][1] * at.y + m[2][2] * at.z + rec->iso.t.z;
        }
      }
    }
  return count;
}

/*
 * Where the car's wheels are and how large, for a model made for it: 1 + 4 *
 * TMUF_CAR_MAX_WHEELS floats: the count, then each wheel's centre in the car's
 * frame (x, y, z) and radius. Returns the count.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_wheel_places(int track, float *out) {
  tmuf_track *t = tmuf_web_track_get(track);
  const ref_sim *s = t ? tmuf_track_sim(t) : NULL;
  if (!s || !out)
    return 0;
  uint32_t count = s->car.wheel_count;
  if (count > TMUF_CAR_MAX_WHEELS)
    count = TMUF_CAR_MAX_WHEELS;
  out[0] = (float)count;
  for (uint32_t i = 0; i < count; i++) {
    const tmuf_car_wheel *w = &s->car.wheels[i];
    out[1 + i * 4 + 0] = w->rest_iso.t.x;
    out[1 + i * 4 + 1] = w->rest_iso.t.y;
    out[1 + i * 4 + 2] = w->rest_iso.t.z;
    out[1 + i * 4 + 3] = w->rolling_radius;
  }
  return (int)count;
}
