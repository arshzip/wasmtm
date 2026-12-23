/*
 * Makes the block library (blocks/<pack>.blk) from an install's packs: every
 * file the physics and the shapes need, in plain bytes, and none of the game's
 * pictures, sounds, music, fonts, shaders or menus. Those keep their names,
 * with no bytes: a material names its pictures, and our look tells the pieces
 * apart by those names (look/roles.ts).
 *
 *   tools/blocks/build.sh GAME_DIR      (GAME_DIR has Packs/)
 *
 * A pack file is decrypted with the game's own feedback: as the game reads it,
 * the archive parser mixes values into the cipher, so the file is read through
 * the library's GBX parser (with feedback on), and the bytes it pulls are kept.
 * Files that are not GBX need no feedback and are simply extracted.
 *
 * The format (read by native/shim/tmuf_web_blocks.c):
 *   "WTBLOCK1", u32 where the bytes start, u32 folders { u32 parent, u16
 *   length, name }, u32 files { u32 folder, u16 length, name, u32 class, u32
 *   size, u32 offset }, then the files' bytes (offsets from where they
 *   start). Little-endian.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "common/arena.h"
#include "common/gbx.h"
#include "common/pack.h"
#include "common/pack_classes.h"
#include "common/packset.h"

/* what is left out: what is seen or heard, never driven on */
static const char *const LEFT_OUT[] = {
    "CPlugFileDds", "CPlugFileTga", "CPlugFileJpg", "CPlugFilePng", "CPlugFileImg", "CPlugFileOggVorbis",
    "CPlugFileWav", "CPlugFileSnd", "CPlugFileFont", "CPlugFontBitmap", "CPlugFilePHlsl", "CPlugFileVHlsl",
    "CPlugFileFx", "CPlugFileBink", "CPlugFileVideo", "CPlugFileGen", "CPlugMusic", "CPlugSound",
    "CPlugSoundEngine", "CPlugSoundMood", "CPlugSoundSurface", "CPlugFileZip", "CGameMenu", "CGameMenuFrame",
    NULL,
};

/* but this one: the cars' materials' contact map, a picture the physics reads
   (vehicle.c, load_fake_texture), not one that is ever seen */
static const char *const KEPT = "Vehicles\\Media\\Texture\\C10BB241E673228CB9AB4AB83F53509ED2";

static int left_out(const tmuf_pack *pack, uint32_t index) {
  char path[1024];
  if (tmuf_pack_file_path(pack, index, path, sizeof path) && !strcmp(path, KEPT))
    return 0;
  const char *name = tmuf_class_name(pack->files[index].class_id);
  if (!name)
    return 0;
  for (int i = 0; LEFT_OUT[i]; i++)
    if (!strcmp(name, LEFT_OUT[i]))
      return 1;
  return 0;
}

/* the pack stream, and every byte it gives */
typedef struct tee {
  tmuf_source base;
  tmuf_source *inner;
  uint8_t *bytes;
  size_t size, cap;
  int failed;
} tee;

static int tee_read(tmuf_source *src, void *out, size_t n) {
  tee *t = (tee *)src;
  if (!t->inner->read(t->inner, out, n)) {
    t->failed = 1;
    return 0;
  }
  if (t->size + n > t->cap) {
    size_t cap = t->cap ? t->cap : 4096;
    while (cap < t->size + n)
      cap *= 2;
    uint8_t *grown = realloc(t->bytes, cap);
    if (!grown) {
      t->failed = 1;
      return 0;
    }
    t->bytes = grown;
    t->cap = cap;
  }
  memcpy(t->bytes + t->size, out, n);
  t->size += n;
  return 1;
}

static void tee_mix(tmuf_source *src, const uint8_t *bytes, size_t n) {
  tee *t = (tee *)src;
  if (t->inner->mix)
    t->inner->mix(t->inner, bytes, n);
}

/* the file's plain bytes, read as the game reads it; NULL if it cannot be */
static uint8_t *plain_bytes(const tmuf_pack *pack, uint32_t index, size_t *size) {
  const tmuf_pack_file *f = &pack->files[index];
  tmuf_pack_stream ps;
  if (tmuf_pack_stream_open(&ps, pack, index)) {
    tee t = {.base = {tee_read, tee_mix}, .inner = &ps.base};
    tmuf_arena arena;
    tmuf_arena_init(&arena);
    tmuf_gbx g;
    tmuf_gbx_init(&g, &t.base, &arena, tmuf_pack_classes, tmuf_pack_class_count);
    g.feedback = 1;
    int parsed = tmuf_gbx_read_header(&g) && tmuf_gbx_read_root(&g) && !g.error;
    tmuf_arena_free(&arena);
    /* the rest of the file, past what the parser needed */
    uint8_t chunk[4096];
    while (parsed && !t.failed && t.size < f->uncompressed_size) {
      size_t n = f->uncompressed_size - t.size;
      if (n > sizeof chunk)
        n = sizeof chunk;
      if (!tee_read(&t.base, chunk, n))
        break;
    }
    tmuf_pack_stream_close(&ps);
    if (parsed && !t.failed && t.size == f->uncompressed_size) {
      *size = t.size;
      return t.bytes;
    }
    free(t.bytes);
  }
  /* not GBX, or no feedback in it: as it is */
  uint8_t *out = NULL;
  size_t n = 0;
  if (!tmuf_pack_extract(pack, index, &out, &n))
    return NULL;
  *size = n;
  return out;
}

static void put32(FILE *out, uint32_t v) {
  uint8_t b[4] = {v, v >> 8, v >> 16, v >> 24};
  fwrite(b, 1, 4, out);
}
static void put16(FILE *out, uint16_t v) {
  uint8_t b[2] = {v, v >> 8};
  fwrite(b, 1, 2, out);
}

int main(int argc, char **argv) {
  if (argc != 3) {
    fprintf(stderr, "usage: %s PACKS_DIR OUT_DIR\n", argv[0]);
    return 2;
  }
  tmuf_packset set;
  char err[512];
  if (!tmuf_packset_open(&set, argv[1], err, sizeof err)) {
    fprintf(stderr, "%s\n", err);
    return 1;
  }
  int status = 0;
  for (int p = 0; p < set.pack_count; p++) {
    const tmuf_pack *pack = &set.packs[p];
    uint8_t **bytes = calloc(pack->file_count, sizeof *bytes);
    size_t *sizes = calloc(pack->file_count, sizeof *sizes);
    /* written: with its bytes, or (left out) its name alone */
    uint8_t *listed = calloc(pack->file_count, 1);
    uint32_t kept = 0, failed = 0;
    size_t total = 0, dropped = 0;
    for (uint32_t i = 0; i < pack->file_count; i++) {
      if (left_out(pack, i)) {
        dropped += pack->files[i].uncompressed_size;
        listed[i] = 1;
        continue;
      }
      bytes[i] = plain_bytes(pack, i, &sizes[i]);
      if (!bytes[i]) {
        char path[1024];
        tmuf_pack_file_path(pack, i, path, sizeof path);
        fprintf(stderr, "%s: cannot read %s\n", pack->name, path);
        failed++;
        continue;
      }
      kept++;
      listed[i] = 1;
      total += sizes[i];
    }
    char name[1100];
    snprintf(name, sizeof name, "%s/%s.blk", argv[2], pack->name);
    FILE *out = fopen(name, "wb");
    if (!out) {
      perror(name);
      return 1;
    }
    /* where the bytes start: after the magic, itself and the two tables */
    size_t start = 8 + 4 + 4 + 4;
    for (uint32_t i = 0; i < pack->folder_count; i++)
      start += 4 + 2 + strlen(pack->folders[i].name);
    uint32_t entries = 0;
    for (uint32_t i = 0; i < pack->file_count; i++)
      if (listed[i]) {
        start += 4 + 2 + strlen(pack->files[i].name) + 4 + 4 + 4;
        entries++;
      }
    fwrite("WTBLOCK1", 1, 8, out);
    put32(out, (uint32_t)start);
    put32(out, pack->folder_count);
    for (uint32_t i = 0; i < pack->folder_count; i++) {
      put32(out, pack->folders[i].parent);
      size_t n = strlen(pack->folders[i].name);
      put16(out, (uint16_t)n);
      fwrite(pack->folders[i].name, 1, n, out);
    }
    put32(out, entries);
    uint32_t offset = 0;
    for (uint32_t i = 0; i < pack->file_count; i++) {
      if (!listed[i])
        continue;
      const tmuf_pack_file *f = &pack->files[i];
      put32(out, f->folder);
      size_t n = strlen(f->name);
      put16(out, (uint16_t)n);
      fwrite(f->name, 1, n, out);
      put32(out, f->class_id);
      put32(out, (uint32_t)sizes[i]);
      put32(out, offset);
      offset += (uint32_t)sizes[i];
    }
    for (uint32_t i = 0; i < pack->file_count; i++)
      if (bytes[i]) {
        fwrite(bytes[i], 1, sizes[i], out);
        free(bytes[i]);
      }
    fclose(out);
    free(bytes);
    free(sizes);
    free(listed);
    printf("%-10s %5u files, %7.1f MB kept, %7.1f MB left out%s\n", pack->name, kept, total / 1e6, dropped / 1e6,
           failed ? " (some unreadable)" : "");
    if (failed)
      status = 1;
  }
  tmuf_packset_close(&set);
  return status;
}
