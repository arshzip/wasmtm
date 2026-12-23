/*
 * What the browser app needs beyond driving and drawing: the map's header
 * (medal times, thumbnail), the race's checkpoint times, the sounds the
 * game plays and what drives them each frame, and the sky's clouds.
 *
 * JSON outputs follow tmuf_web_track_info's convention: at most cap bytes
 * are written (NUL-terminated) and the full length is returned, so a call
 * with cap 0 measures.
 */

#include <tmuf_physics/state.h>
#include <tmuf_physics/tmuf_physics.h>

#include "tmuf_web.h"
#include "common/api_common.h"

#include <math.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif

/* ---- a growable string ---- */

typedef struct sbuf {
  char *p;
  size_t len, cap;
} sbuf;

static void sb_grow(sbuf *b, size_t need) {
  if (b->len + need + 1 <= b->cap)
    return;
  size_t cap = b->cap ? b->cap * 2 : 1024;
  while (cap < b->len + need + 1)
    cap *= 2;
  char *p = realloc(b->p, cap);
  if (!p)
    abort();
  b->p = p;
  b->cap = cap;
}

static void sb_raw(sbuf *b, const char *s) {
  size_t n = strlen(s);
  sb_grow(b, n);
  memcpy(b->p + b->len, s, n);
  b->len += n;
  b->p[b->len] = 0;
}

static void sb_fmt(sbuf *b, const char *fmt, ...) {
  char tmp[512];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(tmp, sizeof tmp, fmt, ap);
  va_end(ap);
  sb_raw(b, tmp);
}

/* a JSON string (null for NULL) */
static void sb_str(sbuf *b, const char *s) {
  if (!s) {
    sb_raw(b, "null");
    return;
  }
  sb_raw(b, "\"");
  for (const unsigned char *c = (const unsigned char *)s; *c; c++) {
    char tmp[8];
    if (*c == '"' || *c == '\\') {
      tmp[0] = '\\';
      tmp[1] = (char)*c;
      tmp[2] = 0;
    } else if (*c < 0x20) {
      snprintf(tmp, sizeof tmp, "\\u%04x", *c);
    } else {
      tmp[0] = (char)*c;
      tmp[1] = 0;
    }
    sb_raw(b, tmp);
  }
  sb_raw(b, "\"");
}

/* a number JSON can hold (no NaN or infinities) */
static void sb_num(sbuf *b, double v) {
  if (!isfinite(v))
    v = 0;
  sb_fmt(b, "%.6g", v);
}

static int sb_finish(sbuf *b, char *out, int cap) {
  int len = (int)b->len;
  if (out && cap > 0) {
    int n = len < cap - 1 ? len : cap - 1;
    memcpy(out, b->p ? b->p : "", (size_t)n);
    out[n] = 0;
  }
  free(b->p);
  return len;
}

/* A disk path as the app asks the server for it: from "GameData/" on, with
   forward slashes; NULL when there is no file. */
static void sb_game_path(sbuf *b, const char *path) {
  if (!path) {
    sb_raw(b, "null");
    return;
  }
  char tmp[1024];
  snprintf(tmp, sizeof tmp, "%s", path);
  for (char *c = tmp; *c; c++)
    if (*c == '\\')
      *c = '/';
  const char *at = strstr(tmp, "GameData/");
  sb_str(b, at ? at : tmp);
}

/* ---- the map's header ---- */

static double time_or_null(uint32_t v) { return v == 0xffffffffu ? -1.0 : (double)v; }

/*
 * A map's header as JSON: {name, uid, environment, decoration, author,
 * authorZone, bronze, silver, gold, authorTime (ms, -1 when unset), laps,
 * lapRace, checkpoints, playMode, comments, thumbnail (bytes, 0: none)}.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_map_header(const void *bytes, int size, char *out, int cap) {
  char err[256];
  tmuf_challenge_info *info = tmuf_challenge_info_read(bytes, (size_t)size, err, sizeof err);
  if (!info)
    return -1;
  sbuf b = {0};
  sb_raw(&b, "{\"name\":");
  sb_str(&b, info->name);
  sb_raw(&b, ",\"uid\":");
  sb_str(&b, info->uid);
  sb_raw(&b, ",\"environment\":");
  sb_str(&b, info->environment);
  sb_raw(&b, ",\"decoration\":");
  sb_str(&b, info->decoration);
  sb_raw(&b, ",\"author\":");
  sb_str(&b, info->author_nickname && info->author_nickname[0] ? info->author_nickname : info->author_login);
  sb_raw(&b, ",\"authorZone\":");
  sb_str(&b, info->author_zone);
  sb_fmt(&b, ",\"bronze\":%.0f,\"silver\":%.0f,\"gold\":%.0f,\"authorTime\":%.0f", time_or_null(info->bronze),
         time_or_null(info->silver), time_or_null(info->gold), time_or_null(info->author_time));
  sb_fmt(&b, ",\"laps\":%u,\"lapRace\":%d,\"checkpoints\":%u,\"playMode\":%u", info->laps, info->lap_race,
         info->checkpoints, info->play_mode);
  sb_raw(&b, ",\"comments\":");
  sb_str(&b, info->comments);
  sb_fmt(&b, ",\"thumbnail\":%u}", (unsigned)info->thumbnail_size);
  tmuf_challenge_info_free(info);
  return sb_finish(&b, out, cap);
}

/* The map's thumbnail (a JPEG whose rows run bottom first): copies up to cap
   bytes, returns its size (0: none, -1: not a map). */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_map_thumbnail(const void *bytes, int size, uint8_t *out, int cap) {
  char err[256];
  tmuf_challenge_info *info = tmuf_challenge_info_read(bytes, (size_t)size, err, sizeof err);
  if (!info)
    return -1;
  int n = (int)info->thumbnail_size;
  if (out && cap > 0 && info->thumbnail)
    memcpy(out, info->thumbnail, (size_t)(n < cap ? n : cap));
  tmuf_challenge_info_free(info);
  return n;
}

/* ---- the race ---- */

/* The race time (ms) of every checkpoint taken so far, finish lines
   included; returns how many there are, writes up to cap. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_checkpoint_times(int world, uint32_t *out, int cap) {
  tmuf_world *w = tmuf_web_world_get(world);
  if (!w)
    return -1;
  const tmuf_race *race = &w->sim.race;
  int n = (int)race->checkpoint_time_count;
  for (int i = 0; i < n && i < cap; i++)
    out[i] = race->checkpoint_times[i];
  return n;
}

/* ---- what the sound needs, gathered over the ticks of a frame ---- */

#define MAX_TRACKED_WORLDS 16

typedef struct audio_events {
  int front_impact, rear_impact, body_impact; /* 0 none, 1 low, 2 high: the most severe since the last read */
  uint8_t impact_material;
  int32_t checkpoint_corpus;     /* the last trigger whose line was taken, -1 none */
  uint32_t gear_changes;         /* since the last read */
  int last_gear;
  uint32_t turbo_starts;         /* turbo pads taken since the last read */
  uint32_t last_turbo_tick;
  int sound_on;
} audio_events;

static audio_events events[MAX_TRACKED_WORLDS];

void tmuf_web_forget_world(int world) {
  if (world < 0 || world >= MAX_TRACKED_WORLDS)
    return;
  memset(&events[world], 0, sizeof events[world]);
  events[world].checkpoint_corpus = -1;
  events[world].last_gear = -1;
}

void tmuf_web_after_tick(int world, const tmuf_world *w) {
  if (world < 0 || world >= MAX_TRACKED_WORLDS)
    return;
  audio_events *e = &events[world];
  const tmuf_car *car = &w->sim.car;
  if (car->sound.enabled) {
    if (car->sound.front_impact > e->front_impact)
      e->front_impact = car->sound.front_impact;
    if (car->sound.rear_impact > e->rear_impact)
      e->rear_impact = car->sound.rear_impact;
    if (car->sound.body_impact > e->body_impact) {
      e->body_impact = car->sound.body_impact;
      e->impact_material = car->contacts.last_body_material;
    } else if (car->sound.front_impact || car->sound.rear_impact) {
      e->impact_material = car->contacts.last_wheel_material;
    }
    if (car->sound.checkpoint_corpus >= 0)
      e->checkpoint_corpus = car->sound.checkpoint_corpus;
  }
  if (e->last_gear >= 0 && car->engine.gear != e->last_gear)
    e->gear_changes++;
  e->last_gear = car->engine.gear;
  if (car->turbo.start_tick != e->last_turbo_tick && car->turbo.start_tick != 0) {
    e->turbo_starts++;
    e->last_turbo_tick = car->turbo.start_tick;
  }
}

/* Records what the sound needs inside the steps (tmuf_world_set_sound). */
EMSCRIPTEN_KEEPALIVE
void tmuf_web_set_sound(int world, int on) {
  tmuf_world *w = tmuf_web_world_get(world);
  if (!w)
    return;
  tmuf_world_set_sound(w, on);
}

/*
 * The car's sound inputs now, and the events since the last call (cleared
 * by it). Writes 32 floats:
 *   0  engine rpm (the engine's input memory, 0 .. 11000 on StadiumCar)
 *   1  gear
 *   2  accelerate input (0/1)   3  brake input (0/1)
 *   4  forward speed (m/s, signed)   5  side speed (m/s)
 *   6..21  per wheel (4): contact (0/1), ground material
 *          (EPlugSurfaceMaterialId), slipping (0/1), angular speed (rad/s)
 *   22 front impact  23 rear impact  24 body impact (0 none, 1 low, 2 high)
 *   25 the impact's material
 *   26 the trigger corpus of the last checkpoint taken (-1 none)
 *   27 gear changes  28 turbo pads taken
 *   29 in water (0/1)   30 turbo active (0/1)   31 wheels touching
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_get_audio(int world, float *out) {
  tmuf_world *w = tmuf_web_world_get(world);
  if (!w || world < 0 || world >= MAX_TRACKED_WORLDS)
    return 0;
  const tmuf_car *car = &w->sim.car;
  audio_events *e = &events[world];
  memset(out, 0, 32 * sizeof(float));
  out[0] = car->engine.input_memory;
  out[1] = (float)car->engine.gear;
  out[2] = w->input.accelerate ? 1.0f : 0.0f;
  out[3] = w->input.brake ? 1.0f : 0.0f;
  out[4] = car->frame.forward_speed;
  out[5] = car->frame.side_speed;
  uint32_t touching = 0;
  for (uint32_t i = 0; i < car->wheel_count && i < 4; i++) {
    const tmuf_car_wheel *wh = &car->wheels[i];
    out[6 + i * 4 + 0] = wh->contact ? 1.0f : 0.0f;
    out[6 + i * 4 + 1] = (float)wh->contact_material;
    out[6 + i * 4 + 2] = wh->slipping ? 1.0f : 0.0f;
    out[6 + i * 4 + 3] = wh->angular_speed;
    if (wh->contact)
      touching++;
  }
  out[22] = (float)e->front_impact;
  out[23] = (float)e->rear_impact;
  out[24] = (float)e->body_impact;
  out[25] = (float)e->impact_material;
  out[26] = (float)e->checkpoint_corpus;
  out[27] = (float)e->gear_changes;
  out[28] = (float)e->turbo_starts;
  out[29] = car->frame.in_water ? 1.0f : 0.0f;
  uint32_t now = w->tick;
  out[30] = (car->turbo.end_tick > now && car->turbo.start_tick <= now) ? 1.0f : 0.0f;
  out[31] = (float)touching;
  e->front_impact = e->rear_impact = e->body_impact = 0;
  e->checkpoint_corpus = -1;
  e->gear_changes = 0;
  e->turbo_starts = 0;
  return 1;
}

/* ---- the sounds' descriptions ---- */

static void sb_curve(sbuf *b, const tmuf_curve *c) {
  if (!c->present || c->count == 0) {
    sb_raw(b, "null");
    return;
  }
  sb_fmt(b, "{\"step\":%s,\"keys\":[", c->constant ? "true" : "false");
  for (uint32_t i = 0; i < c->count; i++) {
    sb_raw(b, i ? ",[" : "[");
    sb_num(b, c->x[i]);
    sb_raw(b, ",");
    sb_num(b, c->y[i]);
    sb_raw(b, "]");
  }
  sb_raw(b, "]}");
}

static void sb_component(sbuf *b, const tmuf_sound_component *c) {
  if (!c) {
    sb_raw(b, "null");
    return;
  }
  sb_raw(b, "{\"file\":");
  sb_game_path(b, c->file);
  sb_raw(b, ",\"volume\":[");
  sb_num(b, c->min_volume);
  sb_raw(b, ",");
  sb_num(b, c->max_volume);
  sb_raw(b, "],\"fade\":[");
  sb_num(b, c->fade_in_start);
  sb_raw(b, ",");
  sb_num(b, c->fade_in_end);
  sb_raw(b, ",");
  sb_num(b, c->fade_out_start);
  sb_raw(b, ",");
  sb_num(b, c->fade_out_end);
  sb_raw(b, "],\"pitch\":[");
  sb_num(b, c->min_pitch);
  sb_raw(b, ",");
  sb_num(b, c->max_pitch);
  sb_raw(b, ",");
  sb_num(b, c->pitch_shift_start);
  sb_raw(b, ",");
  sb_num(b, c->pitch_shift_end);
  sb_raw(b, "]}");
}

static void sb_sound(sbuf *b, const tmuf_sound *s) {
  if (!s) {
    sb_raw(b, "null");
    return;
  }
  sb_fmt(b, "{\"kind\":%u,\"file\":", s->kind);
  sb_game_path(b, s->file);
  sb_fmt(b, ",\"mode\":%u,\"volume\":", s->mode);
  sb_num(b, s->volume);
  sb_fmt(b, ",\"looping\":%s,\"refDistance\":", s->looping ? "true" : "false");
  sb_num(b, s->ref_distance);
  sb_raw(b, ",\"maxDistance\":");
  sb_num(b, s->max_distance_omni);
  if (s->kind == TMUF_SOUND_ENGINE) {
    sb_raw(b, ",\"maxRpm\":");
    sb_num(b, s->max_rpm);
    sb_raw(b, ",\"components\":[");
    for (uint32_t i = 0; i < s->component_count; i++) {
      if (i)
        sb_raw(b, ",");
      sb_component(b, &s->components[i]);
    }
    sb_raw(b, "],\"volumeSpeed\":");
    sb_curve(b, &s->volume_speed);
    sb_raw(b, ",\"volumeDistance\":");
    sb_curve(b, &s->volume_distance);
    sb_raw(b, ",\"volumeRpm\":");
    sb_curve(b, &s->volume_rpm);
    sb_raw(b, ",\"volumeAccel\":");
    sb_curve(b, &s->volume_accel);
  }
  if (s->kind == TMUF_SOUND_SURFACE) {
    sb_raw(b, ",\"materials\":{");
    int first = 1;
    for (int i = 0; i < TMUF_SOUND_MATERIALS; i++) {
      const typeof(s->materials[0]) *m = &s->materials[i];
      if (!m->small_impact && !m->big_impact && !m->texture && !m->skid)
        continue;
      sb_fmt(b, "%s\"%d\":{\"small\":", first ? "" : ",", i);
      first = 0;
      sb_game_path(b, m->small_impact);
      sb_raw(b, ",\"big\":");
      sb_game_path(b, m->big_impact);
      sb_raw(b, ",\"rolling\":");
      sb_component(b, m->texture);
      sb_raw(b, ",\"skid\":");
      sb_component(b, m->skid);
      sb_raw(b, "}");
    }
    sb_raw(b, "}");
  }
  if (s->kind == TMUF_SOUND_MULTI) {
    sb_raw(b, ",\"variants\":[");
    for (uint32_t i = 0; i < s->variant_count; i++) {
      if (i)
        sb_raw(b, ",");
      sb_game_path(b, s->variants[i]);
    }
    sb_raw(b, "]");
  }
  sb_raw(b, "}");
}

static void sb_iso_pos(sbuf *b, const tmuf_iso4 *iso) {
  sb_raw(b, "[");
  sb_num(b, iso->t.x);
  sb_raw(b, ",");
  sb_num(b, iso->t.y);
  sb_raw(b, ",");
  sb_num(b, iso->t.z);
  sb_raw(b, "]");
}

static const char *const interface_sounds[] = {
    "RaceGo", "Race3", "Race2", "Race1", "RaceCheckPoint", "RaceCheckPointAhead", "RaceCheckPointLate",
    "RaceFinish", "RaceLap", "RaceNewRecord", "RaceGold", "RaceSilver", "RaceBronze", "RaceAuthor",
    "RaceListenerWind", "RaceRaceDefeat", NULL};

/*
 * The sounds as JSON: {car: [11 slots (TMUF_CAR_SOUND_*): {slot, position,
 * sound} or null], interface: {name: sound or null}, scene: [{sound,
 * position, size, volume, pitch, on, blockFirst, block}], triggers:
 * {corpus: scene index}}. Reads sound descriptors from the packs (run it
 * under the partial-pack loop). Each sound: {kind, file, mode, volume,
 * looping, refDistance, maxDistance, and for engines maxRpm, components,
 * volumeSpeed/Distance/Rpm/Accel curves, for surfaces materials {id:
 * {small, big, rolling, skid}}, for multis variants}.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_sounds(int track, char *out, int cap) {
  tmuf_track *t = tmuf_web_track_get(track);
  if (!t)
    return -1;
  const tmuf_vehicle_visuals *car = tmuf_track_vehicle_visuals(t);
  sbuf b = {0};
  sb_raw(&b, "{\"car\":[");
  for (int i = 0; i < TMUF_CAR_SOUND_COUNT; i++) {
    if (i)
      sb_raw(&b, ",");
    if (!car || !car->sounds[i].sound) {
      sb_raw(&b, "null");
      continue;
    }
    sb_fmt(&b, "{\"slot\":%d,\"position\":", i);
    sb_iso_pos(&b, &car->sounds[i].location);
    sb_raw(&b, ",\"sound\":");
    sb_sound(&b, car->sounds[i].sound);
    sb_raw(&b, "}");
  }
  sb_raw(&b, "],\"interface\":{");
  for (int i = 0; interface_sounds[i]; i++) {
    char path[256];
    snprintf(path, sizeof path, "Interface\\Media\\Audio\\Sound\\%s.Sound.gbx", interface_sounds[i]);
    const tmuf_sound *s = tmuf_track_sound(t, path);
    sb_fmt(&b, "%s\"%s\":", i ? "," : "", interface_sounds[i]);
    sb_sound(&b, s);
  }
  sb_raw(&b, "},\"scene\":[");
  const tmuf_scene_sound *scene = NULL;
  uint32_t count = tmuf_track_scene_sounds(t, &scene);
  for (uint32_t i = 0; i < count; i++) {
    const tmuf_scene_sound *s = &scene[i];
    sb_raw(&b, i ? ",{\"sound\":" : "{\"sound\":");
    sb_sound(&b, s->sound);
    sb_raw(&b, ",\"position\":");
    sb_iso_pos(&b, &s->location);
    sb_raw(&b, ",\"size\":[");
    sb_num(&b, s->volumic_size[0]);
    sb_raw(&b, ",");
    sb_num(&b, s->volumic_size[1]);
    sb_raw(&b, ",");
    sb_num(&b, s->volumic_size[2]);
    sb_raw(&b, "],\"volume\":");
    sb_num(&b, s->volume);
    sb_raw(&b, ",\"pitch\":");
    sb_num(&b, s->pitch);
    sb_fmt(&b, ",\"on\":%s,\"blockFirst\":%s,\"block\":%u}", s->on ? "true" : "false",
           s->block_first ? "true" : "false", s->block);
  }
  sb_raw(&b, "]}");
  return sb_finish(&b, out, cap);
}

/* The scene sound (index into tmuf_web_sounds' scene list) a race trigger's
   block plays when its line is taken, -1 for the interface's. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_trigger_sound(int track, int corpus) {
  tmuf_track *t = tmuf_web_track_get(track);
  if (!t || corpus < 0)
    return -1;
  const tmuf_scene_sound *s = tmuf_track_trigger_sound(t, corpus);
  if (!s)
    return -1;
  const tmuf_scene_sound *scene = NULL;
  uint32_t count = tmuf_track_scene_sounds(t, &scene);
  for (uint32_t i = 0; i < count; i++)
    if (&scene[i] == s)
      return (int)i;
  return -1;
}

/* ---- the run as the game's replay ---- */

/* A .Replay.Gbx of a run on track (tmuf_replay_write): ticks holds 5 ints a
   tick from the world's start (accelerate, brake, steer, respawn, input
   event), as the page records them. Its race time goes in *time (UINT32_MAX:
   the run does not finish as the game plays it); the bytes in *out, free them
   with tmuf_web_free. Returns their count, or -1. The game's respawn sets the
   car down at rest: a run that took this app's respawn after a checkpoint
   comes out otherwise, which *time shows.
   A map's track (tmuf_web_kit_load) holds its kit, not the map:
   map (its .Challenge.Gbx) and vehicle name what the replay names and
   carries, lent to the track while it is written. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_write_replay(int track, const int32_t *ticks, int count, const char *login, const uint8_t *map, int map_size,
                          const char *vehicle, uint32_t *time, uint8_t **out) {
  tmuf_track *t = tmuf_web_track_get(track);
  if (out)
    *out = NULL;
  if (!t || !ticks || count <= 0 || !out)
    return -1;
  tmuf_track_base *base = (tmuf_track_base *)tmuf_track_base_of(t);
  const int lend = base->map_size < 3 || memcmp(base->map_data, "GBX", 3) != 0;
  tmuf_challenge_info *info = NULL;
  if (lend) {
    char err[256];
    info = map && map_size > 0 ? tmuf_challenge_info_read(map, (size_t)map_size, err, sizeof err) : NULL;
    if (!info || !vehicle || !vehicle[0])
      return -1;
  }
  tmuf_input *inputs = calloc((size_t)count, sizeof *inputs);
  if (!inputs) {
    tmuf_challenge_info_free(info);
    return -1;
  }
  for (int i = 0; i < count; i++) {
    const int32_t *k = ticks + (size_t)i * 5;
    inputs[i].accelerate = k[0] ? 1 : 0;
    inputs[i].brake = k[1] ? 1 : 0;
    inputs[i].steer = k[2] < -65536 ? -65536 : k[2] > 65536 ? 65536 : k[2];
    inputs[i].respawn = k[3] ? 1 : 0;
    inputs[i].input_event = k[4] ? 1 : 0;
  }
  /* what the kit's track lends for this replay, put back after */
  uint8_t *const kept_data = base->map_data;
  const size_t kept_size = base->map_size;
  const tmuf_challenge kept_map = base->map;
  const char *const kept_vehicle = base->vehicle_name;
  if (lend) {
    base->map_data = (uint8_t *)map;
    base->map_size = (size_t)map_size;
    base->map.map[0] = info->uid;
    base->map.map[1] = info->environment;
    base->map.map[2] = info->author_login;
    base->map.vehicle[0] = vehicle;
    base->map.vehicle[1] = info->environment;
    base->map.vehicle[2] = STOCK_AUTHOR;
    base->vehicle_name = vehicle;
  }
  const tmuf_replay_write_options options = {login, NULL};
  size_t size = 0;
  char err[256];
  void *bytes = tmuf_replay_write(t, inputs, (uint32_t)count, &options, &size, err, sizeof err);
  if (lend) {
    base->map_data = kept_data;
    base->map_size = kept_size;
    base->map = kept_map;
    base->vehicle_name = kept_vehicle;
  }
  free(inputs);
  tmuf_challenge_info_free(info);
  if (!bytes) {
    fprintf(stderr, "tmuf_web: replay: %s\n", err);
    return -1;
  }
  if (size > INT32_MAX) {
    tmuf_free(bytes);
    return -1;
  }
  /* its race time, read back the way the page reads any replay */
  tmuf_replay *replay = tmuf_replay_load(bytes, size, err, sizeof err);
  if (time)
    *time = replay ? tmuf_replay_race_time(replay) : UINT32_MAX;
  if (replay)
    tmuf_replay_free(replay);
  *out = bytes;
  return (int)size;
}

/* ---- the map's in-game clips' cameras ---- */

/*
 * The map's in-game MediaTracker clips as JSON, for the cameras they change
 * to (the loops of B13 go to the car's own view): {"size": [xz, y],
 * "clips": [{"cells": [[x, y, z], ...], "condition", "value", "keep", "end",
 * "cameras": [{"kind": 0 game | 1 custom, "start", "end", "keep", "id",
 * "entity", "keys": [{"time", "interp", "pos", "pitch", "yaw", "roll", "fov",
 * "anchor", "anchorRot", "target", "targetPos"}]}]}]}. Clips without a camera
 * are kept (empty "cameras"): the triggers and the "already triggered"
 * conditions count them. Same convention as tmuf_web_track_info.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_track_clips(int track, char *out, int cap) {
  tmuf_track *t = tmuf_web_track_get(track);
  if (!t)
    return -1;
  float xz = 0, y = 0;
  tmuf_track_trigger_cell_size(t, &xz, &y);
  const tmuf_ingame_clip *clips = NULL;
  const uint32_t count = tmuf_track_ingame_clips(t, &clips);
  sbuf b = {0};
  sb_raw(&b, "{\"size\":[");
  sb_num(&b, xz);
  sb_raw(&b, ",");
  sb_num(&b, y);
  sb_raw(&b, "],\"clips\":[");
  for (uint32_t i = 0; i < count; i++) {
    const tmuf_ingame_clip *c = &clips[i];
    sb_raw(&b, i ? ",{\"cells\":[" : "{\"cells\":[");
    for (uint32_t k = 0; k < c->cell_count; k++)
      sb_fmt(&b, "%s[%u,%u,%u]", k ? "," : "", c->cells[k][0], c->cells[k][1], c->cells[k][2]);
    sb_fmt(&b, "],\"condition\":%u,\"value\":", c->condition);
    sb_num(&b, c->condition_value);
    sb_fmt(&b, ",\"keep\":%s,\"end\":", c->keep_playing ? "true" : "false");
    sb_num(&b, c->end);
    sb_raw(&b, ",\"cameras\":[");
    for (uint32_t k = 0; k < c->camera_count; k++) {
      const tmuf_clip_camera *m = &c->cameras[k];
      sb_fmt(&b, "%s{\"kind\":%u,\"start\":", k ? "," : "", m->kind);
      sb_num(&b, m->start);
      sb_raw(&b, ",\"end\":");
      sb_num(&b, m->end);
      sb_fmt(&b, ",\"keep\":%s,\"id\":", m->keep ? "true" : "false");
      sb_str(&b, m->id ? m->id : "");
      sb_fmt(&b, ",\"entity\":%d,\"keys\":[", m->entity);
      for (uint32_t j = 0; j < m->key_count; j++) {
        const tmuf_clip_custom_key *key = &m->keys[j];
        sb_raw(&b, j ? ",{\"time\":" : "{\"time\":");
        sb_num(&b, key->time);
        sb_fmt(&b, ",\"interp\":%u,\"pos\":[", key->interp);
        for (int a = 0; a < 3; a++) {
          if (a)
            sb_raw(&b, ",");
          sb_num(&b, key->pos[a]);
        }
        sb_raw(&b, "],\"pitch\":");
        sb_num(&b, key->pitch);
        sb_raw(&b, ",\"yaw\":");
        sb_num(&b, key->yaw);
        sb_raw(&b, ",\"roll\":");
        sb_num(&b, key->roll);
        sb_raw(&b, ",\"fov\":");
        sb_num(&b, key->fov);
        sb_fmt(&b, ",\"anchor\":%d,\"anchorRot\":%u,\"anchorVis\":%u,\"target\":%d,\"targetPos\":[", key->anchor, key->anchor_rot, key->anchor_vis, key->target);
        for (int a = 0; a < 3; a++) {
          if (a)
            sb_raw(&b, ",");
          sb_num(&b, key->target_pos[a]);
        }
        sb_raw(&b, "]}");
      }
      sb_raw(&b, "]}");
    }
    sb_raw(&b, "]}");
  }
  sb_raw(&b, "]}");
  return sb_finish(&b, out, cap);
}
