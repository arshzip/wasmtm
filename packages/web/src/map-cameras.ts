/*
 * The cameras a map's own MediaTracker clips change to as the car comes by
 * (its in-game clip group: CGameRace::MediaClipCheckInGameTriggers). The
 * loops of B13 go to the car's own view ("Internal") and, a cell further on,
 * back behind it: a clip with no camera, which the game plays as its own
 * camera. 83 of the campaigns' maps have such clips. The engine reads them
 * (tmuf_web_track_clips); a map's kit carries them (look/kit.ts). Only the
 * cameras: what else a clip shows is story.ts's, for the maps it knows.
 */
import * as THREE from 'three';

import { FOV } from './settings';
import { cameraAt, Director, type StoryCamera } from './story';
import type { CameraKey, Story } from './story-file';

type Vector = [number, number, number];

export interface ClipCameraKey {
  time: number;
  interp: number;
  pos: Vector;
  pitch: number;
  yaw: number;
  roll: number;
  fov: number;
  anchor: number;
  anchorRot: number;
  anchorVis?: number;
  target: number;
  targetPos: Vector;
}

export interface ClipCamera {
  /* 0 one of the game's (`id`), 1 the clip's own keys */
  kind: number;
  start: number;
  end: number;
  keep: boolean;
  id: string;
  entity: number;
  keys: ClipCameraKey[];
}

export interface MapClip {
  cells: Vector[];
  /* as StoryTrigger's */
  condition: number;
  value: number;
  keep: boolean;
  end: number;
  cameras: ClipCamera[];
}

/** A map's in-game clips: a trigger cell's size (x and z, y) and the clips. */
export interface MapClips {
  size: [number, number];
  clips: MapClip[];
}

type Car = { pos: THREE.Vector3; forward: THREE.Vector3; up: THREE.Vector3 };

/* the driver's eyes, from the car's middle (m): up and ahead */
const EYE = { up: 0.95, ahead: 0.25 };
/* its lens (degrees, up and down): far wider than the race camera's, so more
   of a loop is seen and a jolt crosses less of the picture. Measured on the
   game's own B13; the player's setting moves it as it does the race's. It is
   the same at every speed. */
const EYE_FOV = { usual: 84, max: 110 };
/* "Close": nearer behind than the race's camera */
const CLOSE = { behind: 3.6, above: 1.4, lookAhead: 4, lookAbove: 0.5 };
/* three's cameras look along -z */
const BACK = new THREE.Quaternion(0, 1, 0, 0);

const right = new THREE.Vector3();
const up = new THREE.Vector3();
const forward = new THREE.Vector3();
const basis = new THREE.Matrix4();
const look = new THREE.Vector3();

const keyOf = (k: ClipCameraKey): CameraKey => ({
  time: k.time,
  interpolation: k.interp,
  position: k.pos,
  pitch: k.pitch,
  yaw: k.yaw,
  roll: k.roll,
  fov: k.fov,
  anchor: k.anchor,
  turns: k.anchorRot !== 0,
  anchorVisible: (k.anchorVis ?? 0) !== 0,
  target: k.target,
  targetPosition: k.targetPos,
  left: [0, 0, 0],
  right: [0, 0, 0],
});

/** The car's own view's field of view, for the one the player set. */
export const eyeFov = (setting: number): number => Math.min(EYE_FOV.max, EYE_FOV.usual + setting - FOV.default);

export class MapCameras {
  private director: Director | null = null;
  private clips: MapClip[] = [];
  private keys = new Map<ClipCamera, CameraKey[]>();
  private readonly out: StoryCamera = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 70, showCar: true };

  /** The map's clips (null: none). Only those that change the camera, or end another's, matter; all are kept for their triggers. */
  set(clips: MapClips | null | undefined): void {
    const list = clips?.clips ?? [];
    this.clips = list;
    this.keys = new Map(list.flatMap((c) => c.cameras).map((m) => [m, m.keys.map(keyOf)]));
    this.director = list.some((c) => c.cameras.length)
      ? new Director(
          list.map((c) => ({ clip: { name: '', tracks: [], end: c.end, keep: c.keep }, trigger: { cells: c.cells, condition: c.condition, value: c.value } })) as Story['race'],
          clips!.size,
        )
      : null;
  }

  get any(): boolean {
    return this.director !== null;
  }

  reset(): void {
    this.director?.reset();
  }

  respawn(): void {
    this.director?.respawn();
  }

  step(dt: number, position: THREE.Vector3, raceTimeMs: number, speed: number): void {
    this.director?.step(dt, position.x, position.y, position.z, raceTimeMs / 1000, speed * 3.6);
  }

  /** The car's own view: fixed to it, the car not drawn (a clip's "Internal", the replay viewer's "In the car"). */
  eye(car: Car, fov: number): StoryCamera {
    const out = this.out;
    forward.copy(car.forward).normalize();
    right.crossVectors(car.up, forward).normalize();
    up.crossVectors(forward, right);
    out.position.copy(car.pos).addScaledVector(up, EYE.up).addScaledVector(forward, EYE.ahead);
    out.quaternion.setFromRotationMatrix(basis.makeBasis(right, up, forward)).multiply(BACK);
    out.fov = fov;
    out.showCar = false;
    return out;
  }

  /** The camera now, if a clip has one of its own; `fov`: the race camera's, `own`: the car's own view's. */
  camera(car: Car, fov: number, own: number): StoryCamera | null {
    const d = this.director;
    if (!d || d.playing < 0) return null;
    const at = d.at;
    const cam = this.clips[d.playing].cameras.filter((c) => at >= c.start && (c.keep || at < c.end)).at(-1);
    if (!cam) return null;
    const out = this.out;
    if (cam.kind === 1) {
      const keys = this.keys.get(cam)!;
      if (!keys.length) return null;
      cameraAt(keys, at, car, out);
      return out;
    }
    if (cam.id === 'Internal') return this.eye(car, own);
    forward.copy(car.forward).normalize();
    right.crossVectors(car.up, forward).normalize();
    up.crossVectors(forward, right);
    if (cam.id === 'Close') {
      out.position.copy(car.pos).addScaledVector(forward, -CLOSE.behind).addScaledVector(up, CLOSE.above);
      look.copy(car.pos).addScaledVector(forward, CLOSE.lookAhead).addScaledVector(up, CLOSE.lookAbove);
      out.quaternion.setFromRotationMatrix(basis.lookAt(out.position, look, up));
      out.fov = fov;
      out.showCar = true;
      return out;
    }
    /* "<Default>", "Behind" and the like: the race's own */
    return null;
  }
}
