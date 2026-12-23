// Visual data check: maps loaded with visuals must produce a parseable blob
// with meshes, materials and instances, the car, its wheels, and the light
// of the map's mood. Loads A01-Race and two more Nations White maps through
// the same Engine the web app uses (partial packs).
// Run: node tests/visuals.mjs [A01-Race,A02-Race,...]
import fs from 'node:fs';
import path from 'node:path';

import { Engine, TRACK_TRIANGLES, TRACK_VISUALS } from '../packages/web/src/engine.ts';
import { decodeImage } from '../packages/web/src/textures.ts';
import { diffuseTexture, parseVisuals } from '../packages/web/src/visuals.ts';
import { check, closeServer, createModule, diskSource, failures, game, nationsWhite } from './lib/harness.mjs';

const maps = (process.argv[2] ?? 'A01-Race,A02-Race,A05-Race').split(',');

function listImages(dir, relative = '', out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) listImages(path.join(dir, entry.name), rel, out);
    else if (/\.(dds|tga|png|jpe?g|bmp)$/i.test(entry.name)) out.push(rel);
  }
  return out;
}

const module = await createModule();
const engine = new Engine(module, diskSource());
engine.installGameDataStubs(listImages(path.join(game, 'GameData')));
await engine.openPacks();

function maxIndex(set) {
  let indices = 0;
  let tooBig = 0;
  for (const mesh of set.meshes) {
    indices += mesh.indices.length;
    for (const index of mesh.indices) if (index >= mesh.vertexCount) tooBig++;
  }
  return { indices, tooBig };
}

for (const name of maps) {
  const mapBytes = fs.readFileSync(path.join(game, nationsWhite, `${name}.Challenge.Gbx`));
  const track = await engine.loadMap(mapBytes, TRACK_TRIANGLES | TRACK_VISUALS);
  const info = engine.trackInfo(track);
  const blob = engine.visualBlob(track);
  const visuals = parseVisuals(blob);
  const lighting = await engine.lighting(track);

  const trackIndices = maxIndex(visuals.track);
  const vehicleIndices = visuals.vehicle ? maxIndex(visuals.vehicle) : { indices: 0, tooBig: 0 };
  const drawn = visuals.track.instances.filter((i) => i.draw).length;
  const lightmapped = visuals.track.instances.filter((i) => i.draw && i.lightmap).length;
  const withTexture = visuals.track.materials.some((m) => diffuseTexture(m) !== null);
  const steering = visuals.wheels.filter((w) => w.steers).length;

  check(`${name} info`, info.name.length > 0 && info.environment === 'Stadium',
    `${info.name} ${info.environment} ${info.decoration} ${info.checkpoints} cp ${info.laps} lap`);
  check(`${name} version`, visuals.version === 2, `${visuals.version}`);
  check(`${name} meshes`, visuals.track.meshes.length > 0, `${visuals.track.meshes.length}`);
  check(`${name} instances`, drawn > 0, `${visuals.track.instances.length} (${drawn} drawn, ${lightmapped} lightmapped)`);
  check(`${name} textured materials`, withTexture, `${visuals.track.materials.length}`);
  check(`${name} vehicle`, visuals.vehicle !== null && visuals.vehicle.instances.some((i) => i.draw));
  check(`${name} wheels`, visuals.wheels.length === 4 && steering >= 2, `${visuals.wheels.length} wheels, ${steering} steer`);
  check(`${name} indices in range`, trackIndices.tooBig === 0 && vehicleIndices.tooBig === 0,
    `${trackIndices.indices + vehicleIndices.indices}`);
  check(`${name} lighting`, lighting !== null && Math.hypot(...lighting.direction) > 0.5 && lighting.sky.length === 8,
    lighting ? `light ${lighting.light.map((c) => c.toFixed(2))} ambient ${lighting.ambient.map((c) => c.toFixed(2))} ` +
      `night ${lighting.isNight} fog ${lighting.fog.start.toFixed(0)}..${lighting.fog.end.toFixed(0)}` : 'none');
  engine.freeTrack(track);
}

/* a texture inside the packs and one on disk decode */
let packTexture = null;
for (const file of ['Techno\\Media\\Texture\\Image\\DefaultClouds.dds']) {
  packTexture = await engine.readPackFile(file);
}
check('pack texture', packTexture !== null && packTexture.length > 100, packTexture ? `${packTexture.length} bytes` : 'none');
const decoded = decodeImage(
  fs.readFileSync(`${game}/GameData/Stadium/Media/Texture/Image/StadiumWarpParvisD.dds`),
  'StadiumWarpParvisD.dds',
);
check('texture decodes', decoded.width > 0, `${decoded.width}x${decoded.height}`);

closeServer();
if (failures()) process.exit(1);
