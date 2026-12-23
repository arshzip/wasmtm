/*
 * The music: in the menus only the player's own track, if they chose one
 * (own-music.ts); none comes with the page, and the races have none.
 * Streamed by the browser's own player (a track decoded whole takes 100 MB).
 */

import type { OwnTrack } from './own-music';

const FADE_MS = 700;
/* it comes up slowly the first time */
const FIRST_FADE_MS = 2500;
/* the slider's 65% plays at 88% of what the player can give (it was too quiet
   there), and the rest of its way up to all of it */
const KNEE = 0.65;
const BOOST = 1.35;
/** How loud a slider's setting (0..1) plays. */
export const loudness = (setting: number): number =>
  setting <= KNEE ? setting * BOOST : KNEE * BOOST + ((setting - KNEE) / (1 - KNEE)) * (1 - KNEE * BOOST);

/* a race's music plays under the car, the menus' by itself */
const RACE_LEVEL = 0.55;
/* under the pause menu the music steps back */
const DUCKED = 0.35;

export class Music {
  private player: HTMLAudioElement | null = null;
  private wanted: string | null = null;
  private playing: string | null = null;
  private volume = 0;
  private quiet = false;
  private timer = 0;
  private level = 0;
  private fadeMs = FIRST_FADE_MS;
  /* the player's own menu music, and how far the playing track is turned down */
  private own: { url: string; gain: number } | null = null;
  private gain = 1;
  /* a track that will not play here is not asked for again */
  private readonly broken = new Set<string>();

  /** What should play: 'menu' or nothing. */
  play(what: string | null): void {
    if (what === this.wanted) return;
    this.wanted = what;
    void this.start();
  }

  /** The player's own music for the menus; null: none. */
  setOwn(track: OwnTrack | null): void {
    const old = this.own;
    if (!old && !track) return;
    this.own = track ? { url: URL.createObjectURL(track.file), gain: track.gain } : null;
    if (this.playing === 'menu') {
      if (this.player) fadeOut(this.player);
      this.player = this.playing = null;
      void this.start();
    }
    if (old) setTimeout(() => URL.revokeObjectURL(old.url), 5000);
  }

  setVolume(volume: number): void {
    const was = this.volume;
    this.volume = loudness(volume);
    if (was === 0 && volume > 0) void this.start();
    this.fade();
  }

  duck(quiet: boolean): void {
    if (quiet === this.quiet) return;
    this.quiet = quiet;
    this.fade();
  }

  /** The player did something: browsers let sound start only then. */
  wake(): void {
    if (this.player?.paused && this.playing === this.wanted && this.volume > 0) void this.player.play().catch(() => undefined);
    else if (!this.playing) void this.start();
  }

  /** For the tests. */
  stats(): { wanted: string | null; playing: string | null; paused: boolean; level: number; at: number; own: boolean } {
    return { wanted: this.wanted, playing: this.playing, paused: this.player?.paused ?? true, level: this.level, at: this.player?.currentTime ?? 0, own: this.playing === 'menu' && this.own !== null };
  }

  private async start(): Promise<void> {
    const what = this.wanted;
    if (what === this.playing && this.player) return this.fade();
    const own = what === 'menu' ? this.own : null;
    if (!own || this.broken.has(own.url) || this.volume === 0) return this.fade(); // to silence
    const path = own.url;
    const url = own.url;
    if (this.wanted !== what || this.playing === what || (what === 'menu' && own !== this.own)) return;
    const old = this.player;
    if (old) fadeOut(old);
    const player = new Audio(url);
    this.player = player;
    this.playing = what;
    this.gain = own?.gain ?? 1;
    this.level = 0;
    player.volume = 0;
    player.addEventListener('ended', () => {
      if (this.player !== player) return;
      player.currentTime = 0;
      void player.play().catch(() => undefined);
    });
    player.addEventListener('error', () => {
      this.broken.add(path);
      if (this.player === player) this.player = this.playing = null;
    });
    await player.play().catch(() => undefined); // not allowed yet: wake()
    this.fade();
  }


  /* towards the volume it should have, in small steps */
  private fade(): void {
    clearInterval(this.timer);
    const goal = this.playing !== null && this.playing === this.wanted ? this.volume * (this.playing === 'menu' ? 1 : RACE_LEVEL) * (this.quiet ? DUCKED : 1) : 0;
    this.timer = window.setInterval(() => {
      const step = (40 / this.fadeMs) * Math.max(this.volume, this.level, 0.05);
      this.level += Math.max(-step, Math.min(step, goal - this.level));
      if (Math.abs(goal - this.level) < 1e-3) this.level = goal;
      const player = this.player;
      if (player) {
        player.volume = Math.max(0, Math.min(1, this.level * this.gain));
        if (this.level <= 0 && goal === 0) player.pause();
        else if (player.paused && goal > 0) void player.play().catch(() => undefined);
      }
      if (Math.abs(goal - this.level) >= 1e-3) return;
      clearInterval(this.timer);
      if (goal > 0) this.fadeMs = FADE_MS;
    }, 40);
  }
}

function fadeOut(player: HTMLAudioElement): void {
  const timer = window.setInterval(() => {
    player.volume = Math.max(0, player.volume - 40 / FADE_MS);
    if (player.volume > 0) return;
    clearInterval(timer);
    player.pause();
    player.removeAttribute('src');
  }, 40);
}
