// Body of an async function for scripts/perf/tf-probe.mjs (scene, gfx, args, h in scope): the steady cost of the running tier at fixed render scales: frame
// time (rAF, uncapped) and GPU time of the whole frame (timer queries), per scale, two passes (the second in reverse order: drift shows as a difference).
//   node scripts/perf/tf-probe.mjs --base http://127.0.0.1:5883 --port 9883 --tier lite --level 1 --warm 10 --js scripts/perf/tf-scale-cost.probe.js --args '{"scales":[1,0.7,0.5]}'
// Compare two builds by running it once per build, back to back (base = the canvas re-sized per step; after = the sub-rect + upscale of scene/renderer.js).
const scales = (args && args.scales) || [1, 0.7, 0.5];
const sec = (args && args.seconds) || 4;
gfx.holdAdaptation(1e6);
const out = {};
for (const pass of [scales, scales.slice().reverse()]) {
  for (const s of pass) {
    gfx.setScale(s);
    await h.sleep(1500);
    const m = await h.measure(sec);
    const g = await h.gpu(3);
    (out[s] ||= []).push({ ms: m.meanMs, p50: m.p50, p95: m.p95, gpu: g.gpuMedian });
  }
}
const med = (a) => {
  const v = a.slice().sort((x, y) => x - y);
  return +v[v.length >> 1].toFixed(2);
};
return {
  tier: gfx.quality,
  post: !!gfx.cfg.post,
  canvas: [gfx.renderer.getContext().drawingBufferWidth, gfx.renderer.getContext().drawingBufferHeight],
  byScale: Object.fromEntries(Object.entries(out).map(([s, r]) => [s, { meanMs: med(r.map((x) => x.ms)), p50: med(r.map((x) => x.p50)), gpuMs: med(r.map((x) => x.gpu)), runs: r }])),
};
