// in-page: wait for >= args.customers (default 3) customers standing, then measure frames for args.sec (default 20) s; people cost if exposed
const want = (args && args.customers) || 3;
const sec = (args && args.sec) || 20;
const sync = scene.debug.sync;
if (args && args.hold) { gfx.holdAdaptation(1e9); try { scene.debug.governor.hold(1e9); } catch {} }
const t0 = performance.now();
const count = () => { let n = 0; for (const e of sync.actors.customers.values()) if (e.phase === 'stand') n++; return n; };
while (count() < want && performance.now() - t0 < 120000) await h.sleep(500);
const waited = Math.round((performance.now() - t0) / 1000);
sync.peopleStats?.reset?.();
scene.debug.profile.start();
const dts = []; let last = performance.now(); const end = last + sec * 1000;
await new Promise((res) => { const f = (n) => { dts.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
dts.shift();
const prof = scene.debug.profile.stop();
const st = h.stats(dts);
st.over33 = dts.filter((d) => d > 33.4).length; st.over100 = dts.filter((d) => d > 100).length;
const ps = sync.peopleStats?.read?.() || null;
const wp = gfx.scene.getObjectByName('warm-people'); let wpDraw = 0; if (wp) wp.traverse((o) => { if (o.isMesh) { let v = true; for (let q = o; q; q = q.parent) if (!q.visible) v = false; if (v) wpDraw++; } });
return { warmPeople: wp ? { visible: wp.visible, drawnMeshes: wpDraw } : null, tierEnd: gfx.quality, switches: scene.debug.tierSwitches, ...h.info(), waited, customers: count(), people: sync.actors.customers.size, frame: st, sections: prof && prof.ms, peopleStats: ps, real: !!sync.peopleLib };
