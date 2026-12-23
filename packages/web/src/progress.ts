/*
 * The campaigns and how far the player is in them, worked out from the maps'
 * medal times and the records (nothing is counted up and stored, so imported
 * records count at once).
 *
 * A series is a campaign's maps of one kind (Nations, StarTrack Bay, United
 * Platform); its levels are the folders White to Black. A map is worth up to
 * four medals: bronze, silver, gold and the author's.
 */
import { medalFor, PLAY_PLATFORM, PLAY_STUNTS, type MapHeader, type Medal, type Run } from './race';

export interface Level {
  /* White, Green, Blue, Red, Black, or '' where a series has no levels */
  name: string;
  folder: string;
  maps: string[];
}

export interface Series {
  id: string;
  /* "StarTrack" and "Bay"; "" and "Nations" */
  campaign: string;
  title: string;
  levels: Level[];
}

export const LEVELS = ['White', 'Green', 'Blue', 'Red', 'Black'];
export const MEDALS: Exclude<Medal, null>[] = ['bronze', 'silver', 'gold', 'author'];

/** Groups the maps' folders ("StarTrack/Bay/White" -> its map ids) into series. */
export function seriesOf(folders: Map<string, string[]>): Series[] {
  const out = new Map<string, Series>();
  for (const [folder, maps] of folders) {
    const parts = folder.split('/');
    const level = LEVELS.includes(parts[parts.length - 1]) ? parts.pop()! : '';
    const id = parts.join('/') || level;
    let series = out.get(id);
    if (!series) {
      const title = parts.length > 1 ? parts.slice(1).join(' ') : (parts[0] ?? level);
      out.set(id, (series = { id, campaign: parts.length > 1 ? parts[0] : '', title, levels: [] }));
    }
    series.levels.push({ name: level, folder, maps });
  }
  /* Nations first, the player's own maps (uploads.ts) last */
  const order = (s: Series) => (s.id === 'Nations' ? '0' : s.id.startsWith('Nations') ? '1' : s.id === 'My maps' ? '4' : '2') + s.id;
  const list = [...out.values()].sort((a, b) => order(a).localeCompare(order(b)));
  for (const s of list) s.levels.sort((a, b) => LEVELS.indexOf(a.name) - LEVELS.indexOf(b.name));
  return list;
}

/** What is known of a map: its header once its file was read, and the best run on it. */
export interface Known {
  header(id: string): MapHeader | null;
  run(id: string): Run | null;
}

/** Stunts maps have no medals here: their points are not scored. */
const scored = (id: string, known: Known) => known.header(id)?.playMode !== PLAY_STUNTS && !/(^|\/)Stunts(\/|$)/.test(id);

export function medalOn(id: string, known: Known): Medal {
  const run = known.run(id);
  return run ? medalFor(known.header(id), run.time, run.respawns ?? 0) : null;
}

/** How many medals a medal stands for (a gold run has won bronze and silver too). */
export const worth = (medal: Medal): number => (medal ? MEDALS.indexOf(medal) + 1 : 0);

export interface Progress {
  maps: number;
  finished: number;
  /* medals won of each kind, and how many there are of each */
  won: Record<Exclude<Medal, null>, number>;
  medals: number;
  possible: number;
}

export function progress(maps: string[], known: Known): Progress {
  const out: Progress = { maps: maps.length, finished: 0, won: { bronze: 0, silver: 0, gold: 0, author: 0 }, medals: 0, possible: 0 };
  for (const id of maps) {
    if (known.run(id)) out.finished++;
    if (!scored(id, known)) continue;
    out.possible += MEDALS.length;
    const n = worth(medalOn(id, known));
    out.medals += n;
    for (let i = 0; i < n; i++) out.won[MEDALS[i]]++;
  }
  return out;
}

export const seriesMaps = (series: Series): string[] => series.levels.flatMap((l) => l.maps);

/**
 * With the maps opening level by level: how many more maps of the level
 * before need a medal until this one opens (0: it is open). Two thirds of
 * them do. Finishing counts where there are no medals.
 */
export function stillLocked(series: Series, level: number, known: Known): number {
  const before = series.levels[level - 1];
  if (!before) return 0;
  const done = before.maps.filter((id) => (scored(id, known) ? medalOn(id, known) !== null : known.run(id) !== null)).length;
  const missing = Math.max(0, Math.ceil((before.maps.length * 2) / 3) - done);
  /* a level whose own before is locked is locked as well */
  return missing || (stillLocked(series, level - 1, known) ? Math.ceil((before.maps.length * 2) / 3) : 0);
}

/** The next medal within reach: the map whose run is closest to a better medal. */
export interface Chase {
  id: string;
  medal: Exclude<Medal, null>;
  /* what is missing: milliseconds, or respawns on Platform maps */
  gap: number;
  unit: 'ms' | 'respawns';
}

const TARGET: Record<Exclude<Medal, null>, keyof MapHeader> = { bronze: 'bronze', silver: 'silver', gold: 'gold', author: 'authorTime' };

export function nextChase(maps: string[], known: Known): Chase | null {
  let best: Chase | null = null;
  let bestShare = Infinity;
  for (const id of maps) {
    const header = known.header(id);
    const run = known.run(id);
    if (!header || !run || !scored(id, known)) continue;
    const medal = MEDALS[worth(medalFor(header, run.time, run.respawns ?? 0))];
    if (!medal) continue;
    const target = header[TARGET[medal]] as number;
    const platform = header.playMode === PLAY_PLATFORM && (medal !== 'author' || (run.respawns ?? 0) > 0);
    if (!platform && !(target > 0)) continue;
    const gap = platform ? (run.respawns ?? 0) - (medal === 'author' ? 0 : target) : run.time - target;
    if (gap < 0) continue;
    const share = platform ? gap * 0.05 : gap / target;
    if (share < bestShare) {
      bestShare = share;
      best = { id, medal, gap, unit: platform ? 'respawns' : 'ms' };
    }
  }
  return best;
}
