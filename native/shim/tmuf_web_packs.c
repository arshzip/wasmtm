/*
 * Partial packs: lets the browser download only the parts of a .pak file a
 * map needs.
 *
 * The library reads a pack's payloads only through tmuf_pack_extract and
 * tmuf_pack_stream_open. The link wraps both (-Wl,--wrap=...) so that, for a
 * pack switched to partial mode, a file whose bytes have not been provided
 * yet is recorded as missing and reported as unreadable. The app then
 * downloads the missing byte ranges (HTTP Range), provides them and loads
 * again. A load that records nothing missing has read exactly the bytes it
 * would have read from the whole file, so the result is the same.
 *
 * Packs not switched to partial mode (the default) behave as before.
 * Uses the library's internal pack structures; it does not change them
 * beyond resizing a partial pack's buffer to the file's full size.
 */

#include "common/api_common.h"
#include "common/pack.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif

#include "tmuf_web.h"

#define MAX_PARTIAL 64
#define MAX_MISSING 8192

typedef struct partial_pack {
  const tmuf_pack *pack; /* NULL: free slot */
  int packs_handle, index;
  uint8_t *present; /* per file: 0 missing, 1 provided, 2 reported missing */
  uint8_t *touched; /* per file: read (or asked for) since the last reset */
  size_t full_size;  /* the pack file's size: its buffer grows to it on the first provide */
} partial_pack;

typedef struct missing_file {
  int packs_handle, pack, file;
} missing_file;

static partial_pack partials[MAX_PARTIAL];
static missing_file missing[MAX_MISSING];
static int missing_count;

static partial_pack *find_partial(const tmuf_pack *pack) {
  for (int i = 0; i < MAX_PARTIAL; i++)
    if (partials[i].pack == pack)
      return &partials[i];
  return NULL;
}

/* The byte range of a file's payload in its pack: the encrypted ones start
   with their 8-byte IV and are padded to whole Blowfish blocks. */
static int file_range(const tmuf_pack *pack, uint32_t index, size_t *start, size_t *length) {
  if (index >= pack->file_count)
    return 0;
  const tmuf_pack_file *f = &pack->files[index];
  size_t packed = tmuf_pack_file_compressed(f) ? f->compressed_size : f->uncompressed_size;
  *start = (size_t)pack->data_start + f->offset;
  *length = tmuf_pack_file_encrypted(f) ? 8 + ((packed + 7u) & ~(size_t)7u) : packed;
  return 1;
}

/* 1 when the file can be read; else records it as missing. */
static int available(const tmuf_pack *pack, uint32_t index) {
  partial_pack *p = find_partial(pack);
  if (!p || index >= pack->file_count)
    return 1;
  p->touched[index] = 1;
  if (p->present[index] == 1)
    return 1;
  if (p->present[index] == 0 && missing_count < MAX_MISSING) {
    missing[missing_count].packs_handle = p->packs_handle;
    missing[missing_count].pack = p->index;
    missing[missing_count].file = (int)index;
    missing_count++;
    p->present[index] = 2;
  }
  return 0;
}

int __real_tmuf_pack_extract(const tmuf_pack *pack, uint32_t index, uint8_t **out, size_t *out_size);
int __real_tmuf_pack_stream_open(tmuf_pack_stream *s, const tmuf_pack *pack, uint32_t index);

int __wrap_tmuf_pack_extract(const tmuf_pack *pack, uint32_t index, uint8_t **out, size_t *out_size) {
  if (!available(pack, index)) {
    *out = NULL;
    *out_size = 0;
    return 0;
  }
  return __real_tmuf_pack_extract(pack, index, out, out_size);
}

int __wrap_tmuf_pack_stream_open(tmuf_pack_stream *s, const tmuf_pack *pack, uint32_t index) {
  if (!available(pack, index)) {
    memset(s, 0, sizeof *s);
    return 0;
  }
  return __real_tmuf_pack_stream_open(s, pack, index);
}

static tmuf_pack *pack_at(int packs, int pack) {
  tmuf_packs *p = tmuf_web_packs_get(packs);
  if (!p || pack < 0 || pack >= p->set.pack_count)
    return NULL;
  return &p->set.packs[pack];
}

/*
 * The data start (header size) of a pack, from its first bytes: the header's
 * third word, the first 24 decrypted bytes. head must hold at least the
 * first 256-byte page past the 20-byte preamble (4096 bytes is plenty).
 * Returns 0 when it cannot be read.
 */
EMSCRIPTEN_KEEPALIVE
double tmuf_web_blocks_data_start(const uint8_t *head, int head_size);

double tmuf_web_pack_data_start(const uint8_t *packlist, int packlist_size, const char *name, const uint8_t *head,
                                int head_size) {
  /* a pack of the block library (tmuf_web_blocks.c) says it */
  double blocks = tmuf_web_blocks_data_start(head, head_size);
  if (blocks)
    return blocks;
  tmuf_packlist list;
  if (!packlist || packlist_size <= 0 || !head || head_size < 20 + 256 + 8)
    return 0;
  if (!tmuf_packlist_parse(packlist, (size_t)packlist_size, "", &list))
    return 0;
  const tmuf_packlist_entry *entry = tmuf_packlist_find(&list, name);
  if (!entry || memcmp(head, PAK_MAGIC, 8) != 0)
    return 0;
  /* the key derivation of tmuf_pack_open */
  char seed[64];
  uint8_t digest[16], key[16];
  snprintf(seed, sizeof seed, "%s" PAK_MAGIC, entry->key);
  tmuf_md5_bytes(seed, strlen(seed), digest);
  for (int w = 0; w < 4; w++)
    for (int b = 0; b < 4; b++)
      key[w * 4 + b] = digest[w * 4 + 3 - b];
  tmuf_blowfish bf;
  tmuf_blowfish_init(&bf, key, 16);
  tmuf_crypt c;
  uint8_t first[24];
  if (!tmuf_crypt_init(&c, &bf, head, (size_t)head_size, 20) || !tmuf_crypt_read(&c, first, sizeof first))
    return 0;
  return (double)((uint32_t)first[20] | (uint32_t)first[21] << 8 | (uint32_t)first[22] << 16 |
                  (uint32_t)first[23] << 24);
}

/* Number of packs in the set. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_packs_count(int packs) {
  tmuf_packs *p = tmuf_web_packs_get(packs);
  return p ? p->set.pack_count : -1;
}

/* The pack's name as packlist.dat has it (lower case, no .pak). */
EMSCRIPTEN_KEEPALIVE
const char *tmuf_web_pack_name(int packs, int pack) {
  tmuf_pack *p = pack_at(packs, pack);
  return p ? p->name : "";
}

/*
 * Switches a pack to partial mode: its buffer (so far only the header, as
 * read from the virtual FS) grows to the file's full size, and every file
 * starts out missing. Returns 1, or 0 on failure.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_pack_make_partial(int packs, int pack, double full_size) {
  tmuf_pack *p = pack_at(packs, pack);
  if (!p || full_size < (double)p->size || full_size > 2147483647.0)
    return 0;
  if (find_partial(p))
    return 1;
  partial_pack *slot = find_partial(NULL);
  if (!slot)
    return 0;
  size_t size = (size_t)full_size;
  uint8_t *present = calloc(p->file_count ? p->file_count : 1, 1);
  uint8_t *touched = calloc(p->file_count ? p->file_count : 1, 1);
  if (!present || !touched) {
    free(present);
    free(touched);
    return 0;
  }
  /* files whose bytes were part of what was read stay readable; the buffer
     keeps only the header until a map needs bytes past it (an environment
     no map uses costs no memory) */
  for (uint32_t i = 0; i < p->file_count; i++) {
    size_t start, length;
    if (file_range(p, i, &start, &length) && start + length <= p->size)
      present[i] = 1;
  }
  slot->full_size = size;
  slot->pack = p;
  slot->packs_handle = packs;
  slot->index = pack;
  slot->present = present;
  slot->touched = touched;
  return 1;
}

/* Forgets the partial state of every pack of a packs handle; call before
   tmuf_web_close_packs. */
EMSCRIPTEN_KEEPALIVE
void tmuf_web_packs_forget_partial(int packs) {
  for (int i = 0; i < MAX_PARTIAL; i++) {
    if (partials[i].pack && partials[i].packs_handle == packs) {
      free(partials[i].present);
      free(partials[i].touched);
      memset(&partials[i], 0, sizeof partials[i]);
    }
  }
  int kept = 0;
  for (int i = 0; i < missing_count; i++)
    if (missing[i].packs_handle != packs)
      missing[kept++] = missing[i];
  missing_count = kept;
}

EMSCRIPTEN_KEEPALIVE
int tmuf_web_packs_missing_count(void) { return missing_count; }

/* Missing file i: writes pack index, file index, byte start, byte length
   (4 doubles). Returns 1, or 0 when i is out of range. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_packs_missing(int i, double *out) {
  if (i < 0 || i >= missing_count || !out)
    return 0;
  tmuf_pack *p = pack_at(missing[i].packs_handle, missing[i].pack);
  size_t start = 0, length = 0;
  if (!p || !file_range(p, (uint32_t)missing[i].file, &start, &length))
    return 0;
  out[0] = missing[i].pack;
  out[1] = missing[i].file;
  out[2] = (double)start;
  out[3] = (double)length;
  return 1;
}

/* Empties the missing list. Files still not provided are reported again the
   next time something reads them. */
EMSCRIPTEN_KEEPALIVE
void tmuf_web_packs_clear_missing(void) {
  for (int i = 0; i < MAX_PARTIAL; i++) {
    if (!partials[i].pack)
      continue;
    for (uint32_t f = 0; f < partials[i].pack->file_count; f++)
      if (partials[i].present[f] == 2)
        partials[i].present[f] = 0;
  }
  missing_count = 0;
}

/* The byte range of a file (2 doubles: start, length); 1 on success. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_pack_file_range(int packs, int pack, int file, double *out) {
  tmuf_pack *p = pack_at(packs, pack);
  size_t start, length;
  if (!p || file < 0 || !out || !file_range(p, (uint32_t)file, &start, &length))
    return 0;
  out[0] = (double)start;
  out[1] = (double)length;
  return 1;
}

/* 1 when the file's bytes are there (or the pack is not partial). */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_pack_file_present(int packs, int pack, int file) {
  tmuf_pack *p = pack_at(packs, pack);
  if (!p || file < 0 || (uint32_t)file >= p->file_count)
    return 0;
  partial_pack *pp = find_partial(p);
  return !pp || pp->present[file] == 1;
}

/*
 * Copies bytes downloaded for the range [start, start + length) of a pack
 * into its buffer and marks every file wholly inside it present. Returns
 * the number of files marked, or -1 on a bad range.
 */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_pack_provide(int packs, int pack, double start, const uint8_t *bytes, int length) {
  tmuf_pack *p = pack_at(packs, pack);
  partial_pack *pp = p ? find_partial(p) : NULL;
  if (!pp || !bytes || length < 0 || start < 0 || start + length > (double)pp->full_size)
    return -1;
  if (p->size < pp->full_size) {
    uint8_t *data = realloc(p->data, pp->full_size);
    if (!data)
      return -1;
    memset(data + p->size, 0, pp->full_size - p->size);
    p->data = data;
    p->size = pp->full_size;
  }
  size_t s = (size_t)start, e = s + (size_t)length;
  memcpy(p->data + s, bytes, (size_t)length);
  int marked = 0;
  for (uint32_t i = 0; i < p->file_count; i++) {
    size_t fs, fl;
    if (pp->present[i] != 1 && file_range(p, i, &fs, &fl) && fs >= s && fs + fl <= e) {
      pp->present[i] = 1;
      marked++;
    }
  }
  return marked;
}

/* Whether the file was read (or asked for) since the last
   tmuf_web_packs_reset_touched: what a map load needs, to fetch it up
   front the next time. */
EMSCRIPTEN_KEEPALIVE
int tmuf_web_pack_file_touched(int packs, int pack, int file) {
  tmuf_pack *p = pack_at(packs, pack);
  partial_pack *pp = p ? find_partial(p) : NULL;
  if (!pp || file < 0 || (uint32_t)file >= p->file_count)
    return 0;
  return pp->touched[file];
}

EMSCRIPTEN_KEEPALIVE
void tmuf_web_packs_reset_touched(void) {
  for (int i = 0; i < MAX_PARTIAL; i++)
    if (partials[i].pack)
      memset(partials[i].touched, 0, partials[i].pack->file_count ? partials[i].pack->file_count : 1);
}
