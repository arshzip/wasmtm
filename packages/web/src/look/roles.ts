/* The pieces a track is made of. */
import * as THREE from 'three';

/** What a piece is in the game: each map has its own names (its role()), so a kit fits only its map. */
export type Role = string;

/** A piece of the track: its shape, and what it is made of. */
export interface Part {
  role: Role;
  /* a sign's: START, CHECKPOINT or FINISH (0, 1, 2) */
  word?: number;
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
}

/** A picture of the game, without its folder and kind, in small letters. */
export const nameOf = (picture: string): string => picture.toLowerCase().replace(/^.*[\\/]/, '').replace(/\.\w+$/, '');
