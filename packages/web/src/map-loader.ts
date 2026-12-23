/*
 * Loads a map: from its kit (look/kit.ts), or a player's own from its file and the
 * block library; its light, our car and sounds, and the three.js objects; and
 * frees it again. main.ts decides when.
 */
import type { Story } from './story-file';
import type { MapClips } from './map-cameras';
import * as THREE from 'three';

import type { SoundSet } from './audio';
import { TyreEffects } from './effects';
import { Engine, TRACK_TRIANGLES, TRACK_VISUALS, type TmufModule, type TrackInfo } from './engine';
import type { HttpSource } from './http-source';
import { mapFile } from './library';
import { download } from './net';
import type { MapHeader } from './race';
import { buildScene, CarShadow, ghostCar, setHorizon, setSoftReflections, type MapScene, type WheelRig } from './scene';
import { TextureCache } from './textures';
import { loadingScreen } from './ui';
import type { Look, LookOptions } from './look';
import { Around, type LiveUniforms } from './look/around';
import type { Kit } from './look/kit';
import { hasDesign, kitUrl, shapesUrl, uploadLook } from './look/maps';
import { parseVisuals, type VisualSet } from './visuals';


/* lets the page draw; a tab in the background draws nothing, and loading goes on there */
const nextFrame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
    setTimeout(resolve, 100);
  });

/* Longest main-thread blocks, for the loading measurements. */
const longTasks: number[] = [];
try {
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) longTasks.push(entry.duration);
  }).observe({ type: 'longtask', buffered: true });
} catch {
  /* not supported */
}

export interface Ghost {
  world: number;
  car: THREE.Group;
  wheels: WheelRig[];
  dispose(): void;
}

export interface LoadedMap {
  name: string;
  info: TrackInfo;
  header: MapHeader | null;
  track: number;
  world: number;
  scene: MapScene;
  collision: THREE.Mesh;
  shadow: CarShadow | null;
  effects: TyreEffects;
  loadedAt: number;
  ghost: Ghost;
  /* our own car (look/car.ts), on a map or one of the player's: painted with look/liveries.ts */
  own?: { paint(name: string): void };
  /* the world round the car as it drives, for its paint (look/around.ts) */
  around?: Around | null;
  envMap: THREE.WebGLRenderTarget | null;
  /* where the reflections are taken from: above the start */
  eye: THREE.Vector3;
  /* the baked blocks' soft reflection: a small cube map from the same point */
  softEnv: THREE.WebGLCubeRenderTarget | null;
  /* the sky alone, for what the far sea reflects */
  horizon: THREE.WebGLCubeRenderTarget | null;
  sounds: SoundSet | null;
  /* the game's look, if it has one (look/) */
  look: Look | null;
  /* the author's run, for a map from its kit: it has no replay file */
  run: { inputs: Int32Array; time: number } | null;
  /* its in-game clips, for the cameras they change to (map-cameras.ts) */
  clips: MapClips | null;
  /* a kit's map: its in-race clips' texts, fades and shakes (story.ts); undefined: read from the map's file */
  scenes?: Story['race'] | null;
  metrics: Record<string, number>;
}

export class MapLoader {
  readonly textures = new TextureCache();
  private pmrem: THREE.PMREMGenerator;
  /** the map there is */
  current: LoadedMap | null = null;
  /* opens the game's packs, if they are not yet: not before a map needs them */
  openPacks: () => Promise<void> = () => Promise.resolve();
  /* false once a kit did not fit */
  private useKits = true;
  /* bytes of kits */
  received = 0;
  /* a run to show on a map about to load (an uploaded replay's): its arrows go its way */
  runFor: { map: string; inputs: Int32Array } | null = null;
  /* how finely a design is made (main.ts: the quality set) */
  lookOptions: () => LookOptions = () => ({ shadow: 4096, sky: 1024, trees: 1, mirror: 1024, around: 0, aroundEvery: 1 });
  /* the last map goes: its sounds too */
  onUnload: () => void = () => undefined;

  constructor(
    private readonly module: TmufModule,
    private readonly engine: Engine,
    private readonly source: HttpSource,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
  }

  /** Loads a map and puts it in the scene in place of the last one, which stays if this fails. */
  async load(name: string): Promise<LoadedMap> {
    if (this.useKits && hasDesign(name)) {
      const kit = await this.kit(name);
      if (kit) return this.loadKit(name, kit);
    }
    /* from here on the game's own files are needed */
    await this.openPacks();
    const { engine, source, module, scene, renderer, camera, textures } = this;
    const t0 = performance.now();
    const received0 = source.received;
    const longTasks0 = longTasks.length;
    const metrics: Record<string, number> = {};
    /* what to free if the load fails half way */
    let track = -1;
    let built: MapScene | null = null;
    try {
      loadingScreen.prepare(0, 'Map file');
      const mapBytes = await source.file(mapFile(name, 'Challenge.Gbx'));
      const header = engine.mapHeader(mapBytes) as MapHeader | null;

      metrics.prefetchMs = performance.now() - t0;
      loadingScreen.prepare(1, 'Map');
      await nextFrame();
      const tLoad = performance.now();
      track = await engine.loadMap(mapBytes, TRACK_TRIANGLES | TRACK_VISUALS, loadingScreen.download);
      metrics.mapLoadMs = performance.now() - tLoad;
      metrics.mapLoadRounds = engine.lastRounds;
      console.debug('map load rounds [run ms, files missing, requests, bytes, fetch ms]', JSON.stringify(engine.roundLog.map((r) => [Math.round(r.runMs), r.missing, r.requests, r.bytes, Math.round(r.fetchMs)])));
      const info = engine.trackInfo(track);

      loadingScreen.prepare(2, 'Shapes');
      await nextFrame();
      const visuals = parseVisuals(engine.visualBlob(track));
      /* of the track only its shape is used, and none of its pictures: a map of the
         player's looks as one of its environment's does (look/maps.ts uploadLook),
         with our car and our sounds */
      const lookOf = hasDesign(name) ? name : uploadLook(info.environment);
      if (!lookOf) throw new Error(`Maps of the ${info.environment} environment cannot be raced here yet.`);
      const design = await import('./look');
      const shapes: VisualSet = visuals.track;
      visuals.track = { meshes: [], materials: [], instances: [] };
      visuals.vehicle = null;
      visuals.wheels = [];

      loadingScreen.prepare(3, 'Light');
      const lighting = await engine.lighting(track);
      metrics.lightMs = performance.now() - tLoad - metrics.mapLoadMs;

      loadingScreen.prepare(5, 'Building the scene');
      await nextFrame();
      const tBuild = performance.now();
      const mapScene = buildScene(visuals, textures, null, lighting);
      built = mapScene;
      /* the arrows go the way of a run if one came with the map (an uploaded replay) */
      const run = this.runFor?.map === name ? this.runFor.inputs : null;
      const look = await design.buildLook(renderer, lookOf, await design.partsOf(shapes, lookOf), { ...this.lookOptions(), path: run ? this.pathOf(track, run) : undefined }, nextFrame);
      design.dress(mapScene, look);
      const shade = look.shadow;
      const car = design.makeCar(mapScene.car, engine.wheelPlaces(track), (material, key, extra) => design.inTheLight(material, shade, key, extra), mapScene.carLights);
      mapScene.wheels.push(...car.wheels);
      mapScene.reflective.push(...car.reflective);
      const around = this.aroundFor(car.live);
      const { dispose } = mapScene;
      mapScene.dispose = () => {
        dispose();
        car.dispose();
        around?.dispose();
      };
      const collision = this.collisionMesh(track);
      metrics.buildMs = performance.now() - tBuild;

      const world = module.ccall('tmuf_web_new_world', 'number', ['number'], [track]);
      if (world < 0) throw new Error(`tmuf_web_new_world failed (${world})`);
      module.ccall('tmuf_web_set_sound', null, ['number', 'number'], [world, 1]);
      const ghostWorld = module.ccall('tmuf_web_new_world', 'number', ['number'], [track]);
      if (ghostWorld < 0) throw new Error(`tmuf_web_new_world failed (${ghostWorld})`);
      const ghostVisual = ghostCar(mapScene);
      ghostVisual.car.visible = false;
      const effects = new TyreEffects(mapScene.sun.color, mapScene.ambient.color);

      loadingScreen.prepare(6, 'Sending it to the graphics card');
      if (this.current) this.unloadMap(this.current);
      this.current = null;
      textures.keep([]);
      this.show(mapScene, collision, ghostVisual.car, effects);
      const tCompile = performance.now();
      await renderer.compileAsync(scene, camera);
      metrics.compileMs = performance.now() - tCompile;
      this.current = {
        name,
        info,
        header,
        track,
        world,
        scene: mapScene,
        collision,
        shadow: null,
        effects,
        loadedAt: performance.now(),
        own: car,
        around,
        ghost: { world: ghostWorld, car: ghostVisual.car, wheels: ghostVisual.wheels, dispose: ghostVisual.dispose },
        envMap: null,
        eye: new THREE.Vector3(),
        softEnv: null,
        horizon: null,
        sounds: design.OWN_SOUNDS,
        look,
        run: null,
        clips: engine.clips(track),
        metrics,
      };
      metrics.totalMs = performance.now() - t0;
      metrics.downloadedBytes = source.received - received0;
      metrics.longestBlockMs = Math.max(0, ...longTasks.slice(longTasks0));
      return this.current;
    } catch (error) {
      /* the last map is gone and this one half there: an empty scene */
      if (!this.current) scene.clear();
      built?.dispose();
      if (track >= 0) engine.freeTrack(track);
      throw error;
    }
  }

  /* the author's run driven once on track: the car's place every tenth of a second (the arrows' way, look/way.ts) */
  private pathOf(track: number, inputs: Int32Array): Float32Array | undefined {
    const { module } = this;
    const ticks = Math.floor(inputs.length / 5);
    if (ticks === 0) return undefined;
    const world = module.ccall('tmuf_web_new_world', 'number', ['number'], [track]);
    if (world < 0) return undefined;
    const state = module._malloc(20 * 4);
    /* the inputs in the module's memory once, run ten ticks a call (tmuf_web_run_inputs) */
    const buffer = module._malloc(ticks * 5 * 4);
    module.HEAP32.set(inputs.subarray(0, ticks * 5), buffer >> 2);
    const points: number[] = [];
    try {
      for (let i = 0; i + 10 <= ticks; i += 10) {
        module._tmuf_web_run_inputs(world, buffer + i * 5 * 4, 10, 0);
        module._tmuf_web_get_state(world, state);
        const s = module.HEAPF32.subarray(state >> 2, (state >> 2) + 20);
        points.push(s[0], s[1], s[2]);
        if (s[18] !== 0) break;
      }
    } finally {
      module._free(buffer);
      module._free(state);
      module.ccall('tmuf_web_free_world', null, ['number'], [world]);
    }
    return Float32Array.from(points);
  }

  /* a map's own file (look/kit.ts), or null: then it is made from the game's files */
  private async kit(name: string): Promise<Kit | null> {
    loadingScreen.prepare(0, 'Map');
    try {
      const [{ readKit, withShapes }, { body }] = await Promise.all([import('./look'), download(kitUrl(name), 'the map')]);
      this.received += body.length;
      const kit = readKit(body);
      /* its surfaces' arrays from the chunks the maps share (look/kit.ts): named by their bytes, kept by the browser */
      if (kit.shapeSpans) {
        kit.physicsBytes = await withShapes(kit, async (chunk) => {
          const { body } = await download(shapesUrl(chunk), 'the map');
          this.received += body.length;
          return body;
        });
      }
      return kit;
    } catch (error) {
      console.info(`no kit for ${name} (${(error as Error).message}): from the game's files`);
      return null;
    }
  }

  /* A map without any file of the game: the physics, the shape and
     the author's run from its kit; its car, sounds and pictures made here. */
  private async loadKit(name: string, kit: Kit): Promise<LoadedMap> {
    const { module, engine, scene, renderer, camera } = this;
    const t0 = performance.now();
    const metrics: Record<string, number> = { mapLoadRounds: 0 };
    let track = -1;
    let built: MapScene | null = null;
    try {
      track = engine.withBytes(kit.physicsBytes, (ptr, size) => module.ccall('tmuf_web_kit_load', 'number', ['number', 'number'], [ptr, size]));
      if (track < 0) {
        /* made for another build of the physics: the game's files still do */
        console.warn(`the kit does not fit (${track})`);
        this.useKits = false;
        return await this.load(name);
      }
      metrics.mapLoadMs = performance.now() - t0;
      loadingScreen.prepare(2, 'Shapes');
      await nextFrame();
      const { buildLook, dress, inTheLight, makeCar, OWN_SOUNDS } = await import('./look');
      const empty = { meshes: [], materials: [], instances: [] };
      const mapScene = buildScene({ version: 0, lightmapSize: 0, track: empty, vehicle: null, wheels: [] }, this.textures, null, null);
      built = mapScene;
      loadingScreen.prepare(4, 'Building the scene');
      const tBuild = performance.now();
      const look = await buildLook(renderer, name, kit.pieces, { ...this.lookOptions(), path: this.pathOf(track, kit.inputs) }, nextFrame);
      const car = makeCar(mapScene.car, kit.wheels, (material, key, extra) => inTheLight(material, look.shadow, key, extra), mapScene.carLights);
      mapScene.wheels.push(...car.wheels);
      mapScene.reflective.push(...car.reflective);
      const around = this.aroundFor(car.live);
      dress(mapScene, look);
      const { dispose } = mapScene;
      mapScene.dispose = () => {
        dispose();
        car.dispose();
        around?.dispose();
      };
      metrics.buildMs = performance.now() - tBuild;
      const collision = this.collisionMesh(track);
      const worlds = [0, 1].map(() => module.ccall('tmuf_web_new_world', 'number', ['number'], [track]));
      if (worlds.some((w) => w < 0)) throw new Error('tmuf_web_new_world failed');
      module.ccall('tmuf_web_set_sound', null, ['number', 'number'], [worlds[0], 1]);
      const ghost = ghostCar(mapScene);
      ghost.car.visible = false;
      const effects = new TyreEffects(mapScene.sun.color, mapScene.ambient.color);
      loadingScreen.prepare(6, 'Sending it to the graphics card');
      if (this.current) this.unloadMap(this.current);
      this.current = null;
      this.textures.keep([]);
      this.show(mapScene, collision, ghost.car, effects);
      const tCompile = performance.now();
      await renderer.compileAsync(scene, camera);
      metrics.compileMs = performance.now() - tCompile;
      metrics.totalMs = performance.now() - t0;
      this.current = {
        name,
        info: kit.info,
        header: kit.header,
        track,
        world: worlds[0],
        scene: mapScene,
        collision,
        shadow: null,
        effects,
        loadedAt: performance.now(),
        own: car,
        around,
        ghost: { world: worlds[1], car: ghost.car, wheels: ghost.wheels, dispose: ghost.dispose },
        envMap: null,
        eye: new THREE.Vector3(),
        softEnv: null,
        horizon: null,
        sounds: OWN_SOUNDS,
        look,
        run: { inputs: kit.inputs, time: kit.time },
        /* (an older kit has none) */
        clips: kit.clips ?? null,
        scenes: kit.scenes ?? null,
        metrics,
      };
      return this.current;
    } catch (error) {
      if (!this.current) scene.clear();
      built?.dispose();
      if (track >= 0) engine.freeTrack(track);
      throw error;
    }
  }

  private show(map: MapScene, collision: THREE.Mesh, ghost: THREE.Group, effects: TyreEffects): void {
    const { scene } = this;
    if (map.sunGlow) scene.add(map.sunGlow);
    scene.add(map.sky, map.track, map.car, map.sun, map.sun.target, map.ambient, collision, ghost);
    scene.add(effects.group);
    scene.fog = map.fog;
    scene.background = map.background;
  }

  /** Our car's paint (look/liveries.ts). */
  applySkin(map: LoadedMap, name: string): void {
    map.own?.paint(name);
  }

  private ghostMaterials(map: LoadedMap): THREE.Material[] {
    const out = new Set<THREE.Material>();
    map.ghost.car.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) out.add(mesh.material as THREE.Material);
    });
    return [...out];
  }

  private collisionMesh(track: number): THREE.Mesh {
    const count = this.module.ccall('tmuf_web_get_triangle_count', 'number', ['number'], [track]);
    const geometry = new THREE.BufferGeometry();
    if (count > 0) {
      const floats = count * 9;
      const ptr = this.module._malloc(floats * 4);
      this.module.ccall('tmuf_web_get_triangles', null, ['number', 'number'], [track, ptr]);
      geometry.setAttribute('position', new THREE.BufferAttribute(this.module.HEAPF32.slice(ptr >> 2, (ptr >> 2) + floats), 3));
      this.module._free(ptr);
      geometry.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: 0xd8d8d8, side: THREE.DoubleSide }));
    mesh.visible = false;
    return mesh;
  }

  /* The blocks' soft reflection: a 16 px cube map from the point the car's
     environment map is made at. So small that its bilinear texels are the
     blur: mipmaps of a rendered cube are not made everywhere (SwiftShader
     leaves them black). */
  private softReflections(map: LoadedMap): THREE.WebGLCubeRenderTarget | null {
    if (map.scene.softReflective.length === 0) return null;
    try {
      const target = new THREE.WebGLCubeRenderTarget(16, {
        type: THREE.HalfFloatType,
        generateMipmaps: false,
        minFilter: THREE.LinearFilter,
      });
      const cubeCamera = new THREE.CubeCamera(0.5, 40000, target);
      cubeCamera.position.copy(map.eye);
      /* nor the sun's glow: placed for the last frame's camera, its bright
         sprites would fill whole faces of so small a cube */
      const hidden = [map.scene.car, map.ghost.car, ...(map.shadow ? [map.shadow.mesh] : []), ...(map.scene.sunGlow ? [map.scene.sunGlow] : [])].filter((o) => o.visible);
      for (const o of hidden) o.visible = false;
      map.scene.sky.position.copy(cubeCamera.position);
      cubeCamera.update(this.renderer, this.scene);
      for (const o of hidden) o.visible = true;
      setSoftReflections(map.scene, target.texture);
      return target;
    } catch (error) {
      console.warn('soft reflections unavailable', error);
      return null;
    }
  }

  /* The sky alone as a cube map: what the far sea reflects (scene.ts). */
  private horizon(map: LoadedMap): THREE.WebGLCubeRenderTarget | null {
    if (map.scene.seas.length === 0) return null;
    const hidden: THREE.Object3D[] = [];
    try {
      const target = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter });
      const cubeCamera = new THREE.CubeCamera(0.5, 60000, target);
      cubeCamera.position.copy(map.eye);
      const sky = new Set<THREE.Object3D>([map.scene.sky, map.scene.track, ...map.scene.skyMeshes]);
      for (const o of [...this.scene.children, ...map.scene.track.children]) {
        if (!o.visible || sky.has(o) || (o as THREE.Light).isLight) continue;
        o.visible = false;
        hidden.push(o);
      }
      map.scene.sky.position.copy(cubeCamera.position);
      cubeCamera.update(this.renderer, this.scene);
      setHorizon(map.scene, target.texture);
      return target;
    } catch (error) {
      console.warn('the sea reflects no sky', error);
      return null;
    } finally {
      for (const o of hidden) o.visible = true;
    }
  }

  /* what draws the world round the car for its paint, if the quality has it */
  private aroundFor(live: LiveUniforms): Around | null {
    const { around, aroundEvery } = this.lookOptions();
    return around > 0 ? new Around(this.renderer, live, around, aroundEvery) : null;
  }

  /** The reflections, which are drawn here: from above the start (`eye`). */
  reflect(map: LoadedMap): void {
    for (const old of [map.envMap, map.softEnv, map.horizon]) old?.dispose();
    map.horizon = this.horizon(map);
    map.envMap = this.reflections(map);
    map.softEnv = this.softReflections(map);
  }

  /** After a lost graphics context: draws again what was drawn here. */
  contextRestored(): void {
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    if (!this.current) return;
    this.current.look?.restore();
    this.reflect(this.current);
  }

  /** What the map's pictures take. */
  bytes(): number {
    return this.textures.stats().bytes;
  }

  /* An environment map from a point above the start, for the car's paint. */
  private reflections(map: LoadedMap): THREE.WebGLRenderTarget | null {
    try {
      const wasVisible = [map.scene.car.visible, map.ghost.car.visible, map.shadow?.mesh.visible ?? false];
      map.scene.car.visible = false;
      map.ghost.car.visible = false;
      if (map.shadow) map.shadow.mesh.visible = false;
      map.scene.sky.position.copy(map.eye);
      const target = this.pmrem.fromScene(this.scene, 0, 0.5, 40000, { size: 256, position: map.eye });
      map.scene.car.visible = wasVisible[0];
      map.ghost.car.visible = wasVisible[1];
      if (map.shadow) map.shadow.mesh.visible = wasVisible[2];
      for (const m of map.scene.reflective) {
        m.envMap = target.texture;
        m.needsUpdate = true;
      }
      for (const m of this.ghostMaterials(map)) {
        if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          (m as THREE.MeshStandardMaterial).envMap = target.texture;
          m.needsUpdate = true;
        }
      }
      return target;
    } catch (error) {
      console.warn('reflections unavailable', error);
      return null;
    }
  }

  private unloadMap(map: LoadedMap): void {
    if (map.scene.sunGlow) this.scene.remove(map.scene.sunGlow);
    this.scene.remove(map.scene.sky, map.scene.track, map.scene.car, map.scene.sun, map.scene.sun.target, map.scene.ambient, map.collision, map.ghost.car);
    if (map.shadow) {
      this.scene.remove(map.shadow.mesh);
      map.shadow.dispose();
    }
    this.scene.remove(map.effects.group);
    map.effects.dispose();
    map.envMap?.dispose();
    map.softEnv?.dispose();
    map.horizon?.dispose();
    map.ghost.dispose();
    this.module.ccall('tmuf_web_free_world', null, ['number'], [map.ghost.world]);
    this.onUnload();
    map.scene.dispose();
    map.collision.geometry.dispose();
    (map.collision.material as THREE.Material).dispose();
    this.module.ccall('tmuf_web_free_world', null, ['number'], [map.world]);
    this.module.ccall('tmuf_web_free_track', null, ['number'], [map.track]);
  }
}
