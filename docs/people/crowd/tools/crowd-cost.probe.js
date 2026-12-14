// Body of an async function for scripts/perf/tf-probe.mjs (scene, gfx, args, h in scope): what the crowd costs, measured in ONE page.
//   node scripts/perf/tf-probe.mjs --base http://127.0.0.1:5814 --port 9814 --tier medium --level 1 --warm 25 --js docs/people/crowd/tools/crowd-cost.probe.js
// Round-robin, `rounds` times: the crowd drawn and simulated as in play ('on'), the crowd's mesh hidden and its update skipped ('off').
// Per variant: frame stats (uncapped rAF), the GPU ms of whole frames (timer queries), the main-thread ms of the street section.
const cr = scene.debug.street.crowd;
const t0 = performance.now();
while (cr.state !== 'ready' && performance.now() - t0 < 60000) await h.sleep(500);
if (cr.state !== 'ready') return { error: 'crowd not ready: ' + cr.state };
const g = gfx;
g.holdAdaptation(1e9);
try { scene.debug.governor.hold(1e9); } catch { /* no governor */ }
g.setScale(1);
const rounds = (args && args.rounds) || 4;
const sec = (args && args.seconds) || 5;
const upd = cr.update;
const set = (on) => {
  cr.mesh.visible = on;
  cr.update = on ? upd : () => {};
};
const out = { on: [], off: [] };
for (let r = 0; r < rounds; r++) {
  for (const v of r % 2 ? ['off', 'on'] : ['on', 'off']) {
    set(v === 'on');
    await h.frames(20);
    scene.debug.profile.start();
    const m = await h.measure(sec);
    const p = scene.debug.profile.stop();
    const gpu = await h.gpu(2);
    out[v].push({ meanMs: m.meanMs, p95: m.p95, gpuMs: gpu && gpu.gpuMedian, streetMs: p && p.ms && p.ms.street, renderMs: p && p.ms && p.ms.render });
  }
}
set(true);
const med = (a) => {
  const s = a.filter((x) => typeof x === 'number').sort((x, y) => x - y);
  return s.length ? +s[s.length >> 1].toFixed(2) : null;
};
const sum = (v) => ({ meanMs: med(out[v].map((x) => x.meanMs)), p95: med(out[v].map((x) => x.p95)), gpuMs: med(out[v].map((x) => x.gpuMs)), streetMs: med(out[v].map((x) => x.streetMs)), renderMs: med(out[v].map((x) => x.renderMs)) });
return { tier: g.quality, people: cr.sim.agents.filter((a) => a.on).length, on: sum('on'), off: sum('off'), rounds: out };
