// floor-cpu census (sync body): the scene graph a frame walks, per top-level group and one level down, and what scene.updateMatrixWorld() costs.
(() => {
  const T = window.__tiffin; const d = T.scene.debug; const sc = d.gfx.scene;
  const cnt = (root) => { let n = 0, auto = 0, wauto = 0, mesh = 0, hidden = 0, bones = 0, skinned = 0;
    root.traverse((o) => { n++; if (o.matrixAutoUpdate) auto++; if (o.matrixWorldAutoUpdate) wauto++; if (o.isMesh || o.isPoints || o.isLine || o.isSprite) mesh++; if (o.isBone) bones++; if (o.isSkinnedMesh) skinned++; });
    let p = root; while (p) { if (!p.visible) { hidden = 1; break; } p = p.parent; }
    return { n, auto, wauto, mesh, bones, skinned, hidden }; };
  const nm = (o) => (o.name || o.type) + (o.userData && o.userData.merged ? '#m' : '');
  const top = sc.children.map((k) => ({ name: nm(k), mau: k.matrixAutoUpdate, ...cnt(k) })).sort((a, b) => b.n - a.n);
  const sub = {};
  for (const k of sc.children) { const c = cnt(k); if (c.n > 40) sub[nm(k)] = k.children.map((ch) => ({ name: nm(ch), mau: ch.matrixAutoUpdate, ...cnt(ch) })).sort((a, b) => b.n - a.n).slice(0, 14); }
  const N = 60; let t0 = performance.now(); for (let i = 0; i < N; i++) sc.updateMatrixWorld(); const umw = (performance.now() - t0) / N;
  const tot = cnt(sc);
  const i = d.gfx.renderer.info;
  window.__lsExtra = Object.assign(window.__lsExtra || {}, { census: { tier: d.gfx.quality, scale: d.gfx.scale, total: tot, sceneMAU: sc.matrixAutoUpdate, umwMs: +umw.toFixed(3), calls: i.render.calls, top, sub } });
})();
