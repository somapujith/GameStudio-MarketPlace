// floor-cpu who-draws (sync body): every drawn object of one frame, by owner path (3 levels) and material; visible node count (projectObject's walk).
(() => {
  const T = window.__tiffin; const d = T.scene.debug; const g = d.gfx; const R = g.renderer; const sc = g.scene;
  const hooked = [];
  sc.traverse((o) => { if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return; const prev = o.onBeforeRender; o.__n = 0; o.onBeforeRender = function (...a) { this.__n++; return prev.apply(this, a); }; hooked.push([o, prev]); });
  R.info.reset();
  g.render(0.016);
  const calls = R.info.render.calls;
  const pathOf = (o) => { const n = []; for (let p = o; p && p !== sc; p = p.parent) n.unshift((p.name || p.type).replace(/#\d+/g, '')); return n; };
  const agg = new Map(); let total = 0;
  for (const [o, prev] of hooked) {
    if (o.__n > 0) {
      total += o.__n;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      const k = `${pathOf(o).slice(0, 3).join('/')} | ${o.isBatchedMesh ? 'batch ' : o.isInstancedMesh ? 'inst ' : ''}${m ? (m.name || m.type) : '?'}${m && m.transparent ? ' TR' : ''}`;
      const e = agg.get(k) || { n: 0, tris: 0 }; e.n += o.__n; const gg = o.geometry; e.tris += gg && gg.attributes.position ? Math.round((gg.index ? gg.index.count : gg.attributes.position.count) / 3) : 0; agg.set(k, e);
    }
    o.onBeforeRender = prev; delete o.__n;
  }
  let vis = 0; const walk = (o) => { if (!o.visible) return; vis++; for (const c of o.children) walk(c); }; walk(sc);
  const list = [...agg.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `${v.n}x ${k} (${v.tris}t)`);
  window.__lsExtra = Object.assign(window.__lsExtra || {}, { who: { tier: g.quality, calls, hooked: total, visibleNodes: vis, list } });
})();
