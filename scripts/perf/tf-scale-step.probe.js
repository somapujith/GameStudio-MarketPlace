// Body of an async function for scripts/perf/tf-probe.mjs (scene, gfx, args, h in scope): what ONE render-scale step costs on the running tier.
//   node scripts/perf/tf-probe.mjs --base http://127.0.0.1:5881 --port 9883 --level 9 --warm 12 --js scripts/perf/tf-scale-step.probe.js --args '{"steps":16,"hi":1,"lo":0.85}'
// The governor is held; the scale alternates hi <-> lo every `every` ms. For each step: the length of the frame that applies it (a direct tier re-sizes
// the canvas's drawing buffer at the start of the next draw) and of the 3 frames after, against the median frame of a quiet stretch at each scale.
const steps = (args && args.steps) || 16;
const hi = (args && args.hi) || 1;
const lo = (args && args.lo) || 0.85;
const every = (args && args.every) || 1500;
gfx.holdAdaptation(1e6);
gfx.setScale(hi);
await h.sleep(1500);
const dts = [];
const at = [];
let last = performance.now();
let on = true;
const rec = (n) => {
  dts.push(n - last);
  at.push(n);
  last = n;
  if (on) requestAnimationFrame(rec);
};
requestAnimationFrame(rec);
await h.sleep(4000);
const quiet = dts.slice();
const marks = [];
for (let i = 0; i < steps; i++) {
  const s = i % 2 === 0 ? lo : hi;
  marks.push({ t: performance.now(), s, k: dts.length });
  gfx.setScale(s);
  await h.sleep(every);
}
on = false;
const med = (a) => {
  const s = a.slice().sort((x, y) => x - y);
  return s.length ? +s[s.length >> 1].toFixed(1) : -1;
};
const rows = marks.map((m) => {
  const after = dts.slice(m.k, m.k + 4).map((x) => +x.toFixed(1));
  return { to: m.s, frames: after, worst: Math.max(...after) };
});
const tail = [];
for (let i = 0; i < marks.length; i++) {
  const a = marks[i].k + 4;
  const b = i + 1 < marks.length ? marks[i + 1].k : dts.length;
  for (let k = a; k < b; k++) tail.push(dts[k]);
}
return {
  tier: gfx.quality, post: !!gfx.cfg.post, quietMedian: med(quiet), quietMax: +Math.max(...quiet).toFixed(1), steadyMedian: med(tail), steadyMax: +Math.max(...tail).toFixed(1),
  stepWorstMedian: med(rows.map((r) => r.worst)), stepWorstMax: Math.max(...rows.map((r) => r.worst)), rows,
};
