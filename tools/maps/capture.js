// Run in the page of a map (the game's own look, without ?v2): saves what the
// workbench needs, <map>-shape.data and <map>-run.json. They are the game's:
// never commit them.
//
//   in the console:  paste this file
//   from an agent:   page.evaluate(<this file's text>)
(async () => {
  const W = window.__wasmtm;
  const name = W.map.name.split('/').pop();
  const save = (data, file) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(data));
    a.download = file;
    a.click();
  };
  const meta = [];
  const chunks = [];
  let at = 0;
  const put = (array) => {
    const from = at;
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength).slice();
    chunks.push(bytes);
    at += bytes.length;
    return from;
  };
  const path = [];
  await W.trace(undefined, path);
  const reach = (k) => path.reduce(([a, b], p) => [Math.min(a, p[k] - 250), Math.max(b, p[k] + 250)], [Infinity, -Infinity]);
  const [x0, x1, z0, z1] = [...reach(1), ...reach(3)];
  W.scene.getObjectByName('track').traverse((o) => {
    const base = o.userData?.textures?.base;
    /* the blades of grass and the sky are never used */
    if (!o.isMesh || !base || o.userData.textures.sky || o.userData.textures.baseSampler === 'fencea') return;
    const g = o.geometry;
    /* nor the stadium round it all, but its pictures are on things by the road too */
    if (/warp/i.test(base)) {
      g.computeBoundingBox();
      const box = g.boundingBox.clone().applyMatrix4(o.matrixWorld);
      if (box.min.x < x0 || box.max.x > x1 || box.min.z < z0 || box.max.z > z1) return;
    }
    const uv = g.getAttribute('uv');
    o.updateWorldMatrix(true, false);
    meta.push({
      kind: 'visual',
      base,
      sampler: o.userData.textures.baseSampler ?? '',
      matrix: o.matrixWorld.toArray(),
      count: g.getAttribute('position').count,
      pos: put(Float32Array.from(g.getAttribute('position').array)),
      nor: put(Float32Array.from(g.getAttribute('normal').array)),
      uv: uv ? put(Float32Array.from(uv.array)) : -1,
      uvSize: uv?.itemSize ?? 0,
      idx: put(Uint32Array.from(g.index.array)),
      tris: g.index.count / 3,
    });
  });
  let json = new TextEncoder().encode(JSON.stringify(meta));
  /* the arrays start at a multiple of four */
  const pad = (4 - (json.length % 4)) % 4;
  json = new TextEncoder().encode(JSON.stringify(meta) + ' '.repeat(pad));
  save([new Uint32Array([json.length]), json, ...chunks], `${name}-shape.data`);

  save([JSON.stringify(path.map((p) => p.map((v) => Math.round(v * 1000) / 1000)))], `${name}-run.json`);
  return { name, meshes: meta.length, bytes: at, ticks: path.length };
})();
