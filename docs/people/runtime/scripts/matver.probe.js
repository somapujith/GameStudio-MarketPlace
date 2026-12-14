// cpu-floor.mjs --probe: which materials make three.js re-evaluate their shader program every frame. A material whose `version` moves (needsUpdate = true)
// sends the renderer through getParameters + getProgramCacheKey on its next draw (an object of ~100 fields each time: allocation and CPU). Samples every
// material in the scene over N frames and lists the ones whose version changed, by owner (the nearest named ancestor) and material type, and
// how many draw calls a frame has (for scale).
const scene = gfx.scene;
const N = 20;
const seen = new Map(); // material -> { v0, owner, type, name, changes }
const owner = (o) => {
  for (let p = o; p; p = p.parent) if (p.name) return p.name;
  return '(unnamed)';
};
const collect = () => {
  scene.traverse((o) => {
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) {
      if (!m) continue;
      const r = seen.get(m);
      if (!r) seen.set(m, { last: m.version, owner: owner(o), type: m.type, name: m.name || '', changes: 0 });
      else if (r.last !== m.version) {
        r.changes++;
        r.last = m.version;
      }
    }
  });
};
const R = gfx.renderer;
collect();
const calls0 = R.info.render.calls;
for (let i = 0; i < N; i++) {
  await h.frames(1);
  collect();
}
const rows = [...seen.values()].filter((r) => r.changes > 0).sort((a, b) => b.changes - a.changes);
const byOwner = {};
for (const r of rows) {
  const k = `${r.owner} / ${r.type}${r.name ? ` (${r.name})` : ''}`;
  byOwner[k] = (byOwner[k] || 0) + r.changes;
}
return { frames: N, materials: seen.size, changingMaterials: rows.length, changesPerFrame: +(rows.reduce((a, r) => a + r.changes, 0) / N).toFixed(1), byOwner: Object.entries(byOwner).sort((a, b) => b[1] - a[1]).slice(0, 25), calls: calls0 };
