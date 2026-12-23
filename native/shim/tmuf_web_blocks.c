/*
 * The block library (blocks/<pack>.blk, made by tools/blocks/extract.c): the
 * files the physics and the shapes need, in plain bytes, without any of the
 * game's pictures, sounds or music. The library opens it as it opens a pack:
 * tmuf_pack_open and tmuf_packlist_parse are wrapped here (-Wl,--wrap) and
 * take our formats as well; everything after (the file table, streams, the
 * maps) is the library's own, unchanged. Its files are marked not encrypted
 * and not compressed, so they are read as they are.
 *
 *   packlist.dat   "WTBLIST1\n" and one pack name a line (lower case)
 *   <pack>.pak     "WTBLOCK1", where the bytes start, folders, files, bytes
 *                  (see extract.c)
 *
 * Like a game pack it may be opened from its table alone and its files given
 * later in parts (tmuf_web_packs.c, partial packs): a file's bytes are checked
 * when it is read, not here.
 */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "common/pack.h"

int __real_tmuf_pack_open(tmuf_pack *pack, uint8_t *data, size_t size, const tmuf_packlist *list, const char *pack_name);
int __real_tmuf_packlist_parse(const uint8_t *data, size_t size, const char *product, tmuf_packlist *out);

typedef struct cursor {
  const uint8_t *p, *end;
  int bad;
} cursor;

static uint32_t take32(cursor *c) {
  if (c->end - c->p < 4) {
    c->bad = 1;
    return 0;
  }
  uint32_t v = c->p[0] | c->p[1] << 8 | c->p[2] << 16 | (uint32_t)c->p[3] << 24;
  c->p += 4;
  return v;
}

static char *take_name(cursor *c) {
  if (c->end - c->p < 2) {
    c->bad = 1;
    return NULL;
  }
  size_t n = c->p[0] | c->p[1] << 8;
  c->p += 2;
  if ((size_t)(c->end - c->p) < n) {
    c->bad = 1;
    return NULL;
  }
  char *s = malloc(n + 1);
  if (!s) {
    c->bad = 1;
    return NULL;
  }
  memcpy(s, c->p, n);
  s[n] = 0;
  c->p += n;
  return s;
}

int __wrap_tmuf_pack_open(tmuf_pack *pack, uint8_t *data, size_t size, const tmuf_packlist *list, const char *pack_name) {
  if (size < 8 || memcmp(data, "WTBLOCK1", 8))
    return __real_tmuf_pack_open(pack, data, size, list, pack_name);
  memset(pack, 0, sizeof *pack);
  strncpy(pack->name, pack_name, sizeof pack->name - 1);
  pack->data = data;
  pack->size = size;
  cursor c = {data + 8, data + size, 0};
  uint32_t start = take32(&c);
  pack->folder_count = take32(&c);
  if (c.bad || pack->folder_count > size / 6)
    goto fail;
  pack->folders = calloc(pack->folder_count ? pack->folder_count : 1, sizeof *pack->folders);
  if (!pack->folders)
    goto fail;
  for (uint32_t i = 0; i < pack->folder_count && !c.bad; i++) {
    pack->folders[i].parent = take32(&c);
    pack->folders[i].name = take_name(&c);
  }
  pack->file_count = c.bad ? 0 : take32(&c);
  if (c.bad || pack->file_count > size / 18)
    goto fail;
  pack->files = calloc(pack->file_count ? pack->file_count : 1, sizeof *pack->files);
  if (!pack->files)
    goto fail;
  for (uint32_t i = 0; i < pack->file_count && !c.bad; i++) {
    tmuf_pack_file *f = &pack->files[i];
    f->folder = take32(&c);
    f->name = take_name(&c);
    f->class_id = take32(&c);
    f->uncompressed_size = f->compressed_size = take32(&c);
    f->offset = take32(&c);
    f->flags = TMUF_PACK_FLAG_NO_CRYPT;
  }
  if (c.bad)
    goto fail;
  if (start != (uint32_t)(c.p - data))
    goto fail;
  pack->data_start = start;
  for (uint32_t i = 0; i < pack->file_count; i++) {
    const tmuf_pack_file *f = &pack->files[i];
    if (f->folder >= pack->folder_count && f->folder != 0xffffffffu)
      goto fail;
  }
  return 1;
fail:
  tmuf_pack_close(pack);
  return 0;
}

/* Where a library pack's bytes start, from its first 12 bytes; 0 if it is not one. */
double tmuf_web_blocks_data_start(const uint8_t *head, int head_size) {
  if (!head || head_size < 12 || memcmp(head, "WTBLOCK1", 8))
    return 0;
  return (double)((uint32_t)head[8] | (uint32_t)head[9] << 8 | (uint32_t)head[10] << 16 | (uint32_t)head[11] << 24);
}

int __wrap_tmuf_packlist_parse(const uint8_t *data, size_t size, const char *product, tmuf_packlist *out) {
  if (size < 9 || memcmp(data, "WTBLIST1\n", 9))
    return __real_tmuf_packlist_parse(data, size, product, out);
  memset(out, 0, sizeof *out);
  const uint8_t *p = data + 9, *end = data + size;
  while (p < end && out->count < TMUF_PACKLIST_MAX) {
    const uint8_t *line = p;
    while (p < end && *p != '\n')
      p++;
    size_t n = (size_t)(p - line);
    if (p < end)
      p++;
    if (!n)
      continue;
    if (n >= sizeof out->entries[0].name)
      return 0;
    memcpy(out->entries[out->count].name, line, n);
    out->count++;
  }
  return out->count > 0;
}
