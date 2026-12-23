/*
 * What the pieces of a Stadium map are called in a kit: by the original's
 * picture, so a kit fits any look its map may get.
 */
import type * as THREE from 'three';
import type { Role } from './roles';

/* the blocks stand in this square (m); the stadium is all outside it */
const FROM = -4;
const TO = 1028;

/** What a piece is, for maps that do not say so themselves (MapDesign.role). The gates' signs: word 0 START, 1 CHECKPOINT, 2 FINISH, 3 MULTILAP. */
export function stadiumRole(picture: string, box: () => THREE.Box3): { role: Role; word?: number } | null {
  if (/^(clouds|stadiumwarpflag|stadiumgrassfence)/.test(picture)) return null;
  const { min, max } = box();
  if (min.x < FROM || min.z < FROM || max.x > TO || max.z > TO) return null;
  /* a gate's board is bent over the road, 18 m by 4; the same picture is on walls along it, flat or in wide bends */
  const board = /^racead8x1([a-d])$/.exec(picture);
  const [short, long] = [max.x - min.x, max.z - min.z].sort((a, b) => a - b);
  if (board && short > 2.5 && short < 8 && long > 15 && long < 23) return { role: 'sign', word: 'abcd'.indexOf(board[1]) };
  return { role: picture.replace(/^stadium/, '') };
}
