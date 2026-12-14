// in-page: which object makes each program created after this point (main pass or shadow pass)
const R = gfx.renderer; const sc = gfx.scene;
let cur = null;
const path = (o) => { const n = []; for (let p = o; p && n.length < 7; p = p.parent) n.push(p.name || p.type); return n.join(' < '); };
const hook = () => sc.traverse((o) => {
  if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || o.userData.__h) return;
  o.userData.__h = 1;
  const b = o.onBeforeRender; const s = o.onBeforeShadow;
  o.onBeforeRender = function (...a) { cur = { o: this, pass: 'main', m: a[4] }; return b.apply(this, a); };
  o.onBeforeShadow = function (...a) { cur = { o: this, pass: 'shadow', m: a[5] }; return s.apply(this, a); };
});
hook();
const arr = R.info.programs; const orig = arr.push; const found = [];
arr.push = function (p) { found.push({ t: Math.round(performance.now()), key: String(p.cacheKey).slice(0, 60) + ' ... ' + String(p.cacheKey).slice(-60), name: p.name, by: cur ? path(cur.o) : '?', pass: cur && cur.pass, skinned: !!(cur && cur.o.isSkinnedMesh), mat: cur && cur.m ? cur.m.type + ':' + (cur.m.name || '') : null }); return orig.apply(this, arguments); };
const t0 = performance.now();
while (performance.now() - t0 < ((args && args.sec) || 50) * 1000) { hook(); await h.sleep(250); }
arr.push = orig;
return { reveal: scene.debug.reveal.count, found };
