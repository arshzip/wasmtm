/*
 * Image decoders for the game's DDS and TGA textures, and a small loader that
 * turns material paths into three.js textures (the DDS's compressed blocks as
 * they are where the GPU takes them). No dependencies beyond three.
 */
import * as THREE from 'three';

export interface DecodedImage {
  width: number;
  height: number;
  data: Uint8Array; // RGBA, top-down
}

function rgba(width: number, height: number): DecodedImage {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

function u16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}

function u32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

function color565(v: number): [number, number, number] {
  const r = (v >> 11) & 31;
  const g = (v >> 5) & 63;
  const b = v & 31;
  return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
}

function decodeDxt1(b: Uint8Array, o: number, width: number, height: number): DecodedImage {
  const out = rgba(width, height);
  const bw = Math.ceil(width / 4);
  const bh = Math.ceil(height / 4);
  if (o + bw * bh * 8 > b.length) throw new Error('DDS: truncated DXT1 data');
  const colors: [number, number, number][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const alpha = [255, 255, 255, 255];
  let p = o;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++, p += 8) {
      const c0 = u16(b, p);
      const c1 = u16(b, p + 2);
      const bits = u32(b, p + 4);
      const a = color565(c0);
      const c = color565(c1);
      colors[0] = a;
      colors[1] = c;
      if (c0 > c1) {
        colors[2] = [
          Math.floor((2 * a[0] + c[0]) / 3),
          Math.floor((2 * a[1] + c[1]) / 3),
          Math.floor((2 * a[2] + c[2]) / 3),
        ];
        colors[3] = [
          Math.floor((a[0] + 2 * c[0]) / 3),
          Math.floor((a[1] + 2 * c[1]) / 3),
          Math.floor((a[2] + 2 * c[2]) / 3),
        ];
        alpha[2] = alpha[3] = 255;
      } else {
        colors[2] = [
          Math.floor((a[0] + c[0]) / 2),
          Math.floor((a[1] + c[1]) / 2),
          Math.floor((a[2] + c[2]) / 2),
        ];
        colors[3] = [0, 0, 0];
        alpha[2] = 255;
        alpha[3] = 0;
      }
      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) break;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) break;
          const index = (bits >> (2 * (py * 4 + px))) & 3;
          const target = (y * width + x) * 4;
          const col = colors[index];
          out.data[target] = col[0];
          out.data[target + 1] = col[1];
          out.data[target + 2] = col[2];
          out.data[target + 3] = alpha[index];
        }
      }
    }
  }
  return out;
}

function decodeDxt3(b: Uint8Array, o: number, width: number, height: number): DecodedImage {
  const out = rgba(width, height);
  const bw = Math.ceil(width / 4);
  const bh = Math.ceil(height / 4);
  if (o + bw * bh * 16 > b.length) throw new Error('DDS: truncated DXT3 data');
  const colors: [number, number, number][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  let p = o;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++, p += 16) {
      const c0 = u16(b, p + 8);
      const c1 = u16(b, p + 10);
      const bits = u32(b, p + 12);
      const c = color565(c0);
      const d = color565(c1);
      colors[0] = c;
      colors[1] = d;
      colors[2] = [
        Math.floor((2 * c[0] + d[0]) / 3),
        Math.floor((2 * c[1] + d[1]) / 3),
        Math.floor((2 * c[2] + d[2]) / 3),
      ];
      colors[3] = [
        Math.floor((c[0] + 2 * d[0]) / 3),
        Math.floor((c[1] + 2 * d[1]) / 3),
        Math.floor((c[2] + 2 * d[2]) / 3),
      ];
      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) break;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) break;
          const vi = py * 4 + px;
          const alpha = ((b[p + Math.floor(vi / 2)] >> (4 * (vi & 1))) & 0xf) * 17;
          const index = (bits >> (2 * vi)) & 3;
          const target = (y * width + x) * 4;
          const col = colors[index];
          out.data[target] = col[0];
          out.data[target + 1] = col[1];
          out.data[target + 2] = col[2];
          out.data[target + 3] = alpha;
        }
      }
    }
  }
  return out;
}

function decodeDxt5(b: Uint8Array, o: number, width: number, height: number): DecodedImage {
  const out = rgba(width, height);
  const bw = Math.ceil(width / 4);
  const bh = Math.ceil(height / 4);
  if (o + bw * bh * 16 > b.length) throw new Error('DDS: truncated DXT5 data');
  const colors: [number, number, number][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const alphas = new Array<number>(8).fill(0);
  let p = o;
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++, p += 16) {
      const a0 = b[p];
      const a1 = b[p + 1];
      alphas[0] = a0;
      alphas[1] = a1;
      if (a0 > a1) {
        for (let i = 2; i < 8; i++) alphas[i] = Math.floor(((8 - i) * a0 + (i - 1) * a1) / 7);
      } else {
        for (let i = 2; i < 6; i++) alphas[i] = Math.floor(((6 - i) * a0 + (i - 1) * a1) / 5);
        alphas[6] = 0;
        alphas[7] = 255;
      }
      let alphaBits = 0;
      for (let i = 0; i < 6; i++) alphaBits += b[p + 2 + i] * 2 ** (8 * i);
      const c0 = u16(b, p + 8);
      const c1 = u16(b, p + 10);
      const bits = u32(b, p + 12);
      const c = color565(c0);
      const d = color565(c1);
      colors[0] = c;
      colors[1] = d;
      colors[2] = [
        Math.floor((2 * c[0] + d[0]) / 3),
        Math.floor((2 * c[1] + d[1]) / 3),
        Math.floor((2 * c[2] + d[2]) / 3),
      ];
      colors[3] = [
        Math.floor((c[0] + 2 * d[0]) / 3),
        Math.floor((c[1] + 2 * d[1]) / 3),
        Math.floor((c[2] + 2 * d[2]) / 3),
      ];
      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) break;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) break;
          const vi = py * 4 + px;
          const index = (bits >> (2 * vi)) & 3;
          const alpha = alphas[Math.floor(alphaBits / 2 ** (3 * vi)) % 8];
          const target = (y * width + x) * 4;
          const col = colors[index];
          out.data[target] = col[0];
          out.data[target + 1] = col[1];
          out.data[target + 2] = col[2];
          out.data[target + 3] = alpha;
        }
      }
    }
  }
  return out;
}

interface Channel {
  shift: number;
  bits: number;
  mask: number;
}

function channel(mask: number): Channel {
  let shift = 0;
  while (shift < 32 && ((mask >>> shift) & 1) === 0) shift++;
  let bits = 0;
  let m = mask >>> shift;
  while (m & 1) {
    bits++;
    m >>>= 1;
  }
  return { shift, bits, mask };
}

function extract(value: number, c: Channel): number {
  if (c.bits === 0) return 255;
  const v = (value & c.mask) >>> c.shift;
  return Math.round((v * 255) / ((1 << c.bits) - 1));
}

function decodeDdsRaw(b: Uint8Array, o: number, width: number, height: number): DecodedImage {
  const out = rgba(width, height);
  const bits = u32(b, 88);
  const bytesPerPixel = bits / 8;
  const headerFlags = u32(b, 8);
  const pitch = headerFlags & 0x8 ? u32(b, 20) : width * bytesPerPixel;
  const rMask = u32(b, 92);
  const gMask = u32(b, 96);
  const bMask = u32(b, 100);
  const aMask = u32(b, 104);
  const usingMasks = rMask !== 0 || gMask !== 0 || bMask !== 0;
  const r = channel(usingMasks ? rMask : bytesPerPixel >= 3 ? 0x00ff0000 : 0);
  const g = channel(usingMasks ? gMask : bytesPerPixel >= 3 ? 0x0000ff00 : 0);
  const bl = channel(usingMasks ? bMask : bytesPerPixel >= 3 ? 0x000000ff : 0);
  const a = channel(aMask);
  if (o + pitch * height > b.length) throw new Error('DDS: truncated raw data');
  for (let y = 0; y < height; y++) {
    let row = o + y * pitch;
    for (let x = 0; x < width; x++, row += bytesPerPixel) {
      let value = 0;
      for (let i = 0; i < bytesPerPixel; i++) value += b[row + i] * 2 ** (8 * i);
      const target = (y * width + x) * 4;
      out.data[target] = extract(value, r);
      out.data[target + 1] = extract(value, g);
      out.data[target + 2] = extract(value, bl);
      out.data[target + 3] = aMask === 0 ? 255 : extract(value, a);
    }
  }
  return out;
}

export function decodeDds(b: Uint8Array): DecodedImage {
  if (b.length < 128 || b[0] !== 0x44 || b[1] !== 0x44 || b[2] !== 0x53 || b[3] !== 0x20) {
    throw new Error('DDS: bad magic');
  }
  const height = u32(b, 12);
  const width = u32(b, 16);
  if (!width || !height) throw new Error('DDS: empty image');
  const fourcc = String.fromCharCode(b[84], b[85], b[86], b[87]);
  if (fourcc === 'DXT1') return decodeDxt1(b, 128, width, height);
  if (fourcc === 'DXT3') return decodeDxt3(b, 128, width, height);
  if (fourcc === 'DXT5') return decodeDxt5(b, 128, width, height);
  const bits = u32(b, 88);
  if ((fourcc === '\0\0\0\0' || fourcc === 'ATI1') && (bits === 24 || bits === 32)) {
    return decodeDdsRaw(b, 128, width, height);
  }
  throw new Error(`DDS: unsupported format ${JSON.stringify(fourcc)} ${bits}bpp`);
}

export function decodeTga(b: Uint8Array): DecodedImage {
  if (b.length < 18) throw new Error('TGA: truncated header');
  const idLength = b[0];
  const colorMapType = b[1];
  const imageType = b[2];
  /* 2 / 10: true colour (raw / RLE), 3 / 11: greyscale (raw / RLE) */
  if (colorMapType !== 0 || (imageType !== 2 && imageType !== 10 && imageType !== 3 && imageType !== 11)) {
    throw new Error(`TGA: unsupported type ${imageType} (color map ${colorMapType})`);
  }
  const width = u16(b, 12);
  const height = u16(b, 14);
  const depth = b[16];
  const grey = imageType === 3 || imageType === 11;
  if ((grey ? depth !== 8 : depth !== 24 && depth !== 32) || !width || !height) {
    throw new Error(`TGA: unsupported ${width}x${height} ${depth}bpp`);
  }
  const bytesPerPixel = depth / 8;
  const topDown = (b[17] & 0x20) !== 0;
  const out = rgba(width, height);
  let p = 18 + idLength;
  /* one pixel's channels at b[at]: blue, green, red, alpha (grey: one byte for all) */
  const pixel = (at: number): [number, number, number, number] =>
    grey ? [b[at], b[at], b[at], 255] : [b[at], b[at + 1], b[at + 2], depth === 32 ? b[at + 3] : 255];
  const put = (x: number, y: number, blue: number, green: number, red: number, alpha: number) => {
    const row = topDown ? y : height - 1 - y;
    const target = (row * width + x) * 4;
    out.data[target] = red;
    out.data[target + 1] = green;
    out.data[target + 2] = blue;
    out.data[target + 3] = alpha;
  };
  const count = width * height;
  let written = 0;
  while (written < count) {
    if (imageType === 2 || imageType === 3) {
      if (p + bytesPerPixel > b.length) throw new Error('TGA: truncated data');
      put(written % width, Math.floor(written / width), ...pixel(p));
      p += bytesPerPixel;
      written++;
    } else {
      if (p >= b.length) throw new Error('TGA: truncated RLE data');
      const packet = b[p++];
      const run = (packet & 0x7f) + 1;
      if (packet & 0x80) {
        if (p + bytesPerPixel > b.length) throw new Error('TGA: truncated RLE pixel');
        const [blue, green, red, alpha] = pixel(p);
        p += bytesPerPixel;
        for (let i = 0; i < run && written < count; i++, written++) {
          put(written % width, Math.floor(written / width), blue, green, red, alpha);
        }
      } else {
        for (let i = 0; i < run && written < count; i++, written++) {
          if (p + bytesPerPixel > b.length) throw new Error('TGA: truncated raw pixel');
          put(written % width, Math.floor(written / width), ...pixel(p));
          p += bytesPerPixel;
        }
      }
    }
  }
  return out;
}

/*
 * The game flips pictures at load: its texture space has row 0 at the bottom
 * of the image file (see the lightmap comment in tmuf_physics.h). Decode the
 * file as usual (top-down), then flip once here so v = 0 samples that bottom
 * row. THREE.DataTexture keeps flipY = false; do not flip twice.
 */
function flipVertical(image: DecodedImage): DecodedImage {
  const { width, height, data } = image;
  const out = new Uint8Array(data.length);
  const rowBytes = width * 4;
  for (let y = 0; y < height; y++) {
    out.set(data.subarray((height - 1 - y) * rowBytes, (height - y) * rowBytes), y * rowBytes);
  }
  return { width, height, data: out };
}

export function decodeImage(bytes: Uint8Array, name: string): DecodedImage {
  const lower = name.toLowerCase();
  if (lower.endsWith('.dds') || (bytes[0] === 0x44 && bytes[1] === 0x44 && bytes[2] === 0x53)) {
    return flipVertical(decodeDds(bytes));
  }
  if (lower.endsWith('.tga') || bytes.length >= 18) return flipVertical(decodeTga(bytes));
  throw new Error(`texture: unknown format ${name}`);
}

/*
 * The DDS's own blocks for the GPU, which samples DXT as it is: a quarter to
 * an eighth of the decoded picture's memory, and no decoding. Null when the
 * file has no use as it is (not DXT, no mipmaps, an odd size): decode it.
 *
 * Flipped like decodeImage's pictures (see flipVertical): the rows of blocks,
 * and the four rows of texels inside each block.
 */
const DXT_FORMATS: Record<string, { format: THREE.CompressedPixelFormat; bytes: number }> = {
  DXT1: { format: THREE.RGBA_S3TC_DXT1_Format, bytes: 8 },
  DXT3: { format: THREE.RGBA_S3TC_DXT3_Format, bytes: 16 },
  DXT5: { format: THREE.RGBA_S3TC_DXT5_Format, bytes: 16 },
};

const powerOfTwo = (n: number) => n > 0 && (n & (n - 1)) === 0;

/* One block with its first `rows` rows of texels in the opposite order, from b[o] to out[p]. */
function flipBlock(b: Uint8Array, o: number, out: Uint8Array, p: number, kind: string, rows: number): void {
  let c = 0; // where the colours start
  if (kind === 'DXT3') {
    for (let y = 0; y < 4; y++) {
      const from = y < rows ? rows - 1 - y : y;
      out[p + y * 2] = b[o + from * 2];
      out[p + y * 2 + 1] = b[o + from * 2 + 1];
    }
    c = 8;
  } else if (kind === 'DXT5') {
    out[p] = b[o];
    out[p + 1] = b[o + 1];
    /* twelve bits a row: two rows in three bytes */
    const row = (y: number) => {
      const at = o + 2 + (y >> 1) * 3;
      return y & 1 ? (b[at + 1] >> 4) | (b[at + 2] << 4) : b[at] | ((b[at + 1] & 15) << 8);
    };
    for (let y = 0; y < 4; y += 2) {
      const r0 = row(y < rows ? rows - 1 - y : y);
      const r1 = row(y + 1 < rows ? rows - 2 - y : y + 1);
      const at = p + 2 + (y >> 1) * 3;
      out[at] = r0 & 255;
      out[at + 1] = (r0 >> 8) | ((r1 & 15) << 4);
      out[at + 2] = r1 >> 4;
    }
    c = 8;
  }
  for (let i = 0; i < 4; i++) out[p + c + i] = b[o + c + i];
  for (let y = 0; y < 4; y++) out[p + c + 4 + y] = b[o + c + 4 + (y < rows ? rows - 1 - y : y)];
}

export interface DxtImage {
  width: number;
  height: number;
  format: THREE.CompressedPixelFormat;
  mipmaps: { data: Uint8Array; width: number; height: number }[];
}

export function dxtBlocks(b: Uint8Array): DxtImage | null {
  if (b.length < 128 || b[0] !== 0x44 || b[1] !== 0x44 || b[2] !== 0x53 || b[3] !== 0x20) return null;
  const height = u32(b, 12);
  const width = u32(b, 16);
  const kind = String.fromCharCode(b[84], b[85], b[86], b[87]);
  const dxt = DXT_FORMATS[kind];
  /* WebGL takes blocks only where every mipmap's size fits them */
  if (!dxt || !powerOfTwo(width) || !powerOfTwo(height) || width < 4 || height < 4) return null;
  const count = Math.max(1, u32(b, 8) & 0x20000 ? u32(b, 28) : 1);
  const full = Math.log2(Math.max(width, height)) + 1;
  const mipmaps: DxtImage['mipmaps'] = [];
  let at = 128;
  for (let level = 0; level < Math.min(count, full); level++) {
    const w = Math.max(1, width >> level);
    const h = Math.max(1, height >> level);
    const across = Math.ceil(w / 4);
    const down = Math.ceil(h / 4);
    const size = across * down * dxt.bytes;
    if (at + size > b.length) break;
    const data = new Uint8Array(size);
    for (let y = 0; y < down; y++) {
      for (let x = 0; x < across; x++) {
        flipBlock(b, at + (y * across + x) * dxt.bytes, data, ((down - 1 - y) * across + x) * dxt.bytes, kind, Math.min(4, h));
      }
    }
    mipmaps.push({ data, width: w, height: h });
    at += size;
  }
  /* too few mipmaps to shrink without shimmering: the GPU cannot make them
     from blocks (three missing at the small end do not show) */
  if (mipmaps.length < full - 3 || mipmaps.length === 0) return null;
  return { width, height, format: dxt.format, mipmaps };
}

/*
 * Whether a picture's own mipmaps are just the picture made smaller. Some of
 * the game's are not: the LED screens' masks darken with every level (the
 * screens across the stadium went dim), the grass blades fade out. Those are
 * decoded, and the GPU makes their mipmaps. Compared is the mean of some of
 * the full picture's blocks with that of the smallest mipmap that is a whole
 * block, as stored values: that is how the game's mipmaps were averaged. Of
 * A01's 81 pictures the plain ones are within 12, the LED masks 62 and 75 off.
 */
const MEAN_TOLERANCE = 14; // of 255
const SAMPLED_BLOCKS = 1024;

function meanOfBlocks(data: Uint8Array, format: THREE.CompressedPixelFormat): number[] {
  const bytes = format === THREE.RGBA_S3TC_DXT1_Format ? 8 : 16;
  const decode = format === THREE.RGBA_S3TC_DXT1_Format ? decodeDxt1 : format === THREE.RGBA_S3TC_DXT3_Format ? decodeDxt3 : decodeDxt5;
  const count = data.length / bytes;
  const taken = Math.min(count, SAMPLED_BLOCKS);
  const blocks = new Uint8Array(taken * bytes);
  for (let i = 0; i < taken; i++) {
    const at = Math.floor(((i + 0.5) * count) / taken) * bytes;
    blocks.set(data.subarray(at, at + bytes), i * bytes);
  }
  const texels = decode(blocks, 0, taken * 4, 4).data;
  const sum = [0, 0, 0, 0];
  for (let i = 0; i < texels.length; i++) sum[i & 3] += texels[i];
  return sum.map((v) => v / (texels.length / 4));
}

export function faithfulMipmaps(image: DxtImage): boolean {
  const small = image.mipmaps.filter((m) => Math.min(m.width, m.height) >= 4).pop();
  if (!small) return false;
  const full = meanOfBlocks(image.mipmaps[0].data, image.format);
  return meanOfBlocks(small.data, image.format).every((v, c) => Math.abs(v - full[c]) <= MEAN_TOLERANCE);
}

function sampling(texture: THREE.Texture, colorSpace: THREE.ColorSpace): void {
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  texture.flipY = false;
  texture.needsUpdate = true;
}

export function dataTexture(image: DecodedImage, colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace): THREE.DataTexture {
  const texture = new THREE.DataTexture(image.data, image.width, image.height, THREE.RGBAFormat);
  texture.generateMipmaps = true;
  sampling(texture, colorSpace);
  return texture;
}

/* whether this GPU samples DXT, in both colour spaces (phones mostly do not) */
let dxtSupported = false;
export function detectDxt(renderer: THREE.WebGLRenderer): boolean {
  const gl = renderer.getContext();
  dxtSupported = !!gl.getExtension('WEBGL_compressed_texture_s3tc') && !!gl.getExtension('WEBGL_compressed_texture_s3tc_srgb');
  return dxtSupported;
}

/** A picture file as a texture: its blocks as they are where possible, else decoded. */
export function pictureTexture(bytes: Uint8Array, name: string, colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace): THREE.Texture {
  const blocks = dxtSupported ? dxtBlocks(bytes) : null;
  if (!blocks || !faithfulMipmaps(blocks)) return dataTexture(decodeImage(bytes, name), colorSpace);
  const texture = new THREE.CompressedTexture(blocks.mipmaps, blocks.width, blocks.height, blocks.format);
  sampling(texture, colorSpace);
  return texture;
}

/** The bytes a texture holds (each on the page and on the GPU). */
export function textureBytes(texture: THREE.Texture): number {
  if ((texture as THREE.CompressedTexture).isCompressedTexture) {
    return (texture.mipmaps as { data: Uint8Array }[]).reduce((sum, m) => sum + m.data.length, 0);
  }
  /* decoded: a third more on the GPU, for the mipmaps it makes */
  return (((texture.image as { data?: Uint8Array } | undefined)?.data?.length ?? 0) * 4) / 3;
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Textures by path, kept while the maps use them: going from one map to the
 * next loads only what is new, and drops what the new one does not use. A
 * picture that is not there or cannot be read is remembered as null; one
 * whose download failed is asked for again next time.
 */
export class TextureCache {
  private readonly textures = new Map<string, THREE.Texture | null>();

  get(path: string): THREE.Texture | undefined {
    return this.textures.get(path) ?? undefined;
  }

  /** Drops every texture but these (once nothing draws the others). */
  keep(paths: Iterable<string>): void {
    const used = new Set(paths);
    for (const [path, texture] of this.textures) {
      if (used.has(path)) continue;
      texture?.dispose();
      this.textures.delete(path);
    }
  }

  stats(): { count: number; bytes: number } {
    let count = 0;
    let bytes = 0;
    for (const t of this.textures.values()) {
      if (!t) continue;
      count++;
      bytes += textureBytes(t);
    }
    return { count, bytes };
  }

  /**
   * Loads the paths not loaded yet: downloads several at a time and prepares
   * each as it arrives, yielding to the browser in between. `read` gives null
   * for a picture that does not exist and throws when it could not be had.
   */
  async load(
    paths: string[],
    read: (path: string) => Promise<Uint8Array | null>,
    onProgress: (done: number, total: number) => void,
    concurrency = 8,
  ): Promise<void> {
    const todo = paths.filter((p) => !this.textures.has(p));
    let done = 0;
    let next = 0;
    let lastYield = performance.now();
    onProgress(0, todo.length);
    const worker = async () => {
      while (next < todo.length) {
        const path = todo[next++];
        try {
          const bytes = await read(path);
          try {
            this.textures.set(path, bytes && bytes.length > 0 ? pictureTexture(bytes, path) : null);
          } catch (error) {
            this.textures.set(path, null);
            console.warn(`texture ${path}: ${(error as Error).message}`);
          }
        } catch (error) {
          console.warn(`texture ${path}: ${(error as Error).message}`);
        }
        done++;
        onProgress(done, todo.length);
        if (performance.now() - lastYield > 12) {
          await nextTask();
          lastYield = performance.now();
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, todo.length)) }, worker));
  }
}
