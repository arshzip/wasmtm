/* Shared between the shim's translation units. */
#ifndef TMUF_WEB_H
#define TMUF_WEB_H

#include <tmuf_physics/tmuf_physics.h>

/* The packs behind a handle, NULL if none. */
tmuf_packs *tmuf_web_packs_get(int handle);
/* The track and world behind a handle, NULL if none. */
tmuf_track *tmuf_web_track_get(int handle);
tmuf_world *tmuf_web_world_get(int handle);

/* tmuf_web_extras.c: called after every tick of a world (what the sound and
   the HUD need from inside a frame's ticks), and when a world is reset or
   freed. */
void tmuf_web_after_tick(int world, const tmuf_world *w);
void tmuf_web_forget_world(int world);

#endif
