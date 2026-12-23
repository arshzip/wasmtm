/*
 * A map's own look: the pictures its author chose for its signs, and the
 * changes a story's map makes to the road's pictures (its mod).
 *
 * The game's arrow signs (Skins\Island\Signs\RightYellow.zip and so on) are
 * not among the install's files: they are drawn here. Anything else keeps
 * the block's own picture.
 */
import { readSigns, type Sign } from './story-file';
import { decodeDds, type DecodedImage } from './textures';
import { NONE, type VisualBlob, type VisualMaterial } from './visuals';

/* a block's cell in metres: across, up */
export const CELLS: Record<string, [number, number]> = {
  Island: [64, 8], Stadium: [32, 8], Bay: [32, 8], Rally: [32, 8], Coast: [16, 4], Speed: [32, 16], Desert: [32, 16], Alpine: [32, 16], Snow: [32, 16],
};

/* the pictures a sign block shows until its map gives it one */
const BLANK = /[\\/](?:Island|Bay|Coast|Speed|Rally|Alpine|Stadium)Signs\.dds$|[\\/]Advertisement\.dds$/i;
/** Textures made here: lit by themselves (signs), or the game's with a mod's changes. */
export const SIGN = 'sign:';
const MOD = 'mod:';
/** The name of a game's picture with a mod's changes: not one of a .dds, since it is none any more. */
export const modded = (folder: string, file: string) => `${MOD}${folder}|${file}|tga`;

const COLORS: Record<string, [number, number, number]> = {
  yellow: [250, 205, 30], blue: [35, 80, 190], red: [200, 30, 25], green: [30, 140, 60], white: [235, 235, 235], orange: [240, 130, 25],
};
const ARROW = /(left|right|up|down)(yellow|blue|red|green|white|orange)/i;

const fileName = (path: string) => path.slice(Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1).toLowerCase();

/** A picture as a TGA file, which the texture cache reads like the game's own. */
export function toTga({ width, height, data }: DecodedImage): Uint8Array {
  const out = new Uint8Array(18 + width * height * 4);
  out.set([0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, width & 255, width >> 8, height & 255, height >> 8, 32, 0x28]);
  for (let i = 0; i < width * height * 4; i += 4) {
    out[18 + i] = data[i + 2];
    out[19 + i] = data[i + 1];
    out[20 + i] = data[i];
    out[21 + i] = data[i + 3];
  }
  return out;
}

/** The game's arrow signs: a black arrow on yellow or white, a white one on the rest. */
export function arrowPicture(skin: string): DecodedImage | null {
  const m = ARROW.exec(fileName(skin));
  if (!m) return null;
  const way = m[1].toLowerCase();
  const color = COLORS[m[2].toLowerCase()];
  const ink = /yellow|white/i.test(m[2]) ? [15, 15, 15] : [240, 240, 240];
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const inArrow = (a: number, b: number) => (a > -0.6 && a < 0.1 && Math.abs(b) < 0.17) || (a >= 0.05 && a < 0.65 && Math.abs(b) < (0.65 - a) * 0.85);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let cover = 0;
      for (const sx of [0.25, 0.75]) {
        for (const sy of [0.25, 0.75]) {
          const u = ((x + sx) / size) * 2 - 1;
          const v = ((y + sy) / size) * 2 - 1;
          const edge = Math.max(Math.abs(u), Math.abs(v)) > 0.94;
          if (edge || (way === 'right' ? inArrow(u, v) : way === 'left' ? inArrow(-u, v) : way === 'up' ? inArrow(-v, u) : inArrow(v, u))) cover += 0.25;
        }
      }
      for (let k = 0; k < 3; k++) data[(y * size + x) * 4 + k] = color[k] + (ink[k] - color[k]) * cover;
      data[(y * size + x) * 4 + 3] = 255;
    }
  }
  return { width: size, height: size, data };
}

interface Piece {
  width: number;
  height: number;
  /* where its pixels are; -1: nothing there (clear) */
  at: number;
}

/** What a story's map brings along (look.data): its own sign pictures, and pieces to put over the game's. */
export interface Look {
  size: Record<string, number>;
  patches: Record<string, (Piece & { x: number; y: number })[]>;
  pictures: Record<string, Piece>;
  pixels: Uint8Array;
}

export function readLook(file: Uint8Array): Look {
  const length = new DataView(file.buffer, file.byteOffset).getUint32(0, true);
  return { ...(JSON.parse(new TextDecoder().decode(file.subarray(4, 4 + length))) as Omit<Look, 'pixels'>), pixels: file.subarray(4 + length) };
}

/** A picture of the game with the look's pieces over it; as it was where its size is another. */
export function patched(picture: DecodedImage, name: string, look: Look): DecodedImage {
  if (picture.width !== look.size[name] || picture.height !== look.size[name]) return picture;
  const data = picture.data.slice();
  for (const piece of look.patches[name] ?? []) {
    for (let y = 0; y < piece.height; y++) {
      const to = ((piece.y + y) * picture.width + piece.x) * 4;
      if (piece.at < 0) data.fill(0, to, to + piece.width * 4);
      else data.set(look.pixels.subarray(piece.at + y * piece.width * 4, piece.at + (y + 1) * piece.width * 4), to);
    }
  }
  return { ...picture, data };
}

/* the middle of an instance's mesh on the map, between the corners of its bounds */
function middle(visuals: VisualBlob, index: number): [number, number, number] {
  const instance = visuals.track.instances[index];
  const { positions } = visuals.track.meshes[instance.mesh];
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = instance.r[k * 3] * positions[i] + instance.r[k * 3 + 1] * positions[i + 1] + instance.r[k * 3 + 2] * positions[i + 2] + instance.t[k];
      low[k] = Math.min(low[k], v);
      high[k] = Math.max(high[k], v);
    }
  }
  return [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, (low[2] + high[2]) / 2];
}

/** Gives the map's sign panels materials of their own; `has` says which pictures there are. */
export function placeSigns(visuals: VisualBlob, signs: Sign[], [across, up]: [number, number], has: (skin: string) => boolean): void {
  const { materials, instances } = visuals.track;
  const columns = new Map<string, Sign[]>();
  for (const sign of signs) {
    if (!has(sign.skin)) continue;
    const key = `${sign.x},${sign.z}`;
    columns.set(key, [...(columns.get(key) ?? []), sign]);
  }
  if (!columns.size) return;
  const blank = new Set(materials.flatMap((m, i) => (m.textures.some((t) => BLANK.test(t.file)) ? [i] : [])));
  const made = new Map<string, number>();
  instances.forEach((instance, i) => {
    if (instance.material === NONE || !blank.has(instance.material)) return;
    const [x, y, z] = middle(visuals, i);
    const level = y / up;
    /* a panel is in its block's cell or up to two above */
    const sign = (columns.get(`${Math.floor(x / across)},${Math.floor(z / across)}`) ?? [])
      .filter((s) => level >= s.y && level < s.y + 3)
      .sort((a, b) => b.y - a.y)[0];
    if (!sign) return;
    const key = `${instance.material}|${fileName(sign.skin)}`;
    let own = made.get(key);
    if (own === undefined) {
      const material = materials[instance.material];
      own = materials.length;
      materials.push({ ...material, textures: material.textures.map((t) => (BLANK.test(t.file) ? { ...t, file: SIGN + sign.skin } : t)) });
      made.set(key, own);
    }
    instance.material = own;
  });
}

/** The map's own look, put on what will be drawn; `read` then has the pictures it names. */
export class MapLook {
  private constructor(private readonly look: Look | null) {}

  static async of(visuals: VisualBlob, map: Uint8Array, environment: string): Promise<MapLook> {
    const own = new MapLook(null);
    try {
      const size = CELLS[environment];
      if (size) placeSigns(visuals, readSigns(map), size, (skin) => own.picture(skin) !== null);
    } catch (error) {
      /* an older map, or one not understood: its signs stay blank */
      console.debug(`signs: ${(error as Error).message}`);
    }
    return own;
  }

  private picture(skin: string): DecodedImage | null {
    const piece = this.look?.pictures[fileName(skin)];
    if (piece) return { width: piece.width, height: piece.height, data: this.look!.pixels.slice(piece.at, piece.at + piece.width * piece.height * 4) };
    return arrowPicture(skin);
  }

  /** Whether a picture is made here, and the game's own file it needs for that. */
  static made(path: string): boolean {
    return path.startsWith(SIGN) || path.startsWith(MOD);
  }

  async read(path: string, game: (path: string) => Promise<Uint8Array | null>): Promise<Uint8Array | null> {
    if (path.startsWith(SIGN)) {
      const picture = this.picture(path.slice(SIGN.length));
      return picture && toTga(picture);
    }
    const file = path.split('|')[1];
    const bytes = await game(file);
    return bytes && this.look ? toTga(patched(decodeDds(bytes), fileName(file), this.look)) : bytes;
  }
}
