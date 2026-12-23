/*
 * Hotseat: two to eight players take turns on one map with the same
 * controls; everyone has the same number of tries, and the best run counts.
 * The rules only: the screens are in hotseat-ui.ts. These runs are not the
 * player's own records.
 */
import { beats, type Run } from './race';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const MAX_TRIES = 10;
/* a restart this early is a false start, not a try */
export const FALSE_START_MS = 5000;

export interface Player {
  name: string;
  best: Run | null;
  /* each try's time, null for one that was given up */
  tries: (number | null)[];
}

export class Hotseat {
  readonly players: Player[];
  private turn = 0;

  constructor(names: string[], readonly tries: number, public playMode = 0) {
    this.players = names.map((name, i) => ({ name: name.trim() || `Player ${i + 1}`, best: null, tries: [] }));
  }

  get over(): boolean {
    return this.turn >= this.players.length * this.tries;
  }

  /** Whose turn it is. */
  get player(): Player {
    return this.players[this.turn % this.players.length];
  }

  /** The round being driven, from 1. */
  get round(): number {
    return Math.min(this.tries, Math.floor(this.turn / this.players.length) + 1);
  }

  /** Ends the turn: with a run, or given up. Returns whether it took the lead. */
  finish(run: Run | null): { better: boolean; leads: boolean } {
    const player = this.player;
    const leader = this.leader;
    player.tries.push(run?.time ?? null);
    const better = run !== null && beats(this.playMode, run.time, run.respawns ?? 0, player.best);
    if (better) player.best = run;
    this.turn++;
    return { better, leads: better && (leader === null || beats(this.playMode, run!.time, run!.respawns ?? 0, leader.best)) };
  }

  get leader(): Player | null {
    const [first] = this.standings();
    return first?.best ? first : null;
  }

  /** The players, best first; who has no run yet comes last, in seat order. */
  standings(): Player[] {
    return [...this.players].sort((a, b) => {
      if (!a.best || !b.best) return (a.best ? 0 : 1) - (b.best ? 0 : 1);
      if (beats(this.playMode, a.best.time, a.best.respawns ?? 0, b.best)) return -1;
      return beats(this.playMode, b.best.time, b.best.respawns ?? 0, a.best) ? 1 : 0;
    });
  }

  /** The same players again, from the start. */
  again(playMode = this.playMode): Hotseat {
    return new Hotseat(this.players.map((p) => p.name), this.tries, playMode);
  }
}
