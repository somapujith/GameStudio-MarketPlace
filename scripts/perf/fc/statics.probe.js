// tf-probe body (floor-cpu): every drawn mesh of the stall and the street in one frame, with its material, map kind and flags; the batcher's stats.
const R = gfx.renderer; const sc = gfx.scene; const d = window.__tiffin.scene.debug;
await h.frames(10);
const hooked = [];
for (const root of [d.stall.root, d.street.root]) root.traverse((o) => { if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return; const prev = o.onBeforeRender; o.__n = 0; o.onBeforeRender = function (...a) { this.__n++; return prev.apply(this, a); }; hooked.push([o, prev]); });
gfx.render(0.016);
const rows = [];
const pathOf = (o) => { const n = []; for (let p = o; p && p !== sc; p = p.parent) n.unshift((p.name || p.type).replace(/#\d+/g, '')); return n.join('/'); };
for (const [o, prev] of hooked) {
  if (o.__n > 0) {
    const m = Array.isArray(o.material) ? o.material[0] : o.material; const g = o.geometry; const map = m && m.map;
    rows.push(`${o.__n}x ${pathOf(o)} | ${o.isBatchedMesh ? 'BATCH ' : o.isInstancedMesh ? 'INST ' : ''}${m.type}${m.name ? ':' + m.name : ''}${m.userData && m.userData.flat ? '(flat)' : ''}${m.userData && m.userData.uber ? '(uber)' : ''}${m.userData && m.userData.tint ? '(tint)' : ''} side${m.side}${m.transparent ? ' TR' : ''}${m.alphaTest ? ' AT' : ''}${map ? ' map:' + (map.isCanvasTexture ? 'canvas' : map.isDataTexture ? 'data' : map.constructor.name) + (map.name ? '(' + map.name + ')' : '') : ''}${m.vertexColors ? ' vc' : ''}${m.emissive && m.emissive.getHex() ? ' EM' : ''}${m.onBeforeCompile && String(m.onBeforeCompile).length > 60 ? ' OBC' : ''} ${g && g.attributes.position ? g.attributes.position.count : 0}v merged=${o.userData.merged || 0} mau=${o.matrixAutoUpdate}`);
  }
  o.onBeforeRender = prev; delete o.__n;
}
rows.sort();
return { tier: gfx.quality, calls: R.info.render.calls, batch: window.__tiffin.scene.getBatchStats(), n: rows.length, rows };
