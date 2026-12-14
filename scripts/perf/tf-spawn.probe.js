// Body of an async function for scripts/perf/tf-probe.mjs (scene, gfx, args, h in scope): what a real customer costs the main thread when they walk up
// and when they are removed (scene/sync.js builds one through people/actor.js createActor, a step of the build queue; removal = actor.dispose()).
//   node scripts/perf/tf-probe.mjs --base http://127.0.0.1:5883 --port 9883 --level 1 --warm 8 --js scripts/perf/tf-spawn.probe.js
// Per kind, three rounds: createActor, the first update (clip actions bound, brain's first decision), the first two frames drawn, dispose.
const pd = scene.debug.sync.peopleDebug;
if (!pd) return { error: 'procedural people (no library)' };
gfx.holdAdaptation(1e6);
const kinds = (args && args.kinds) || ['office', 'student', 'family', 'uncle', 'autowala', 'techie', 'delivery'];
const rows = [];
for (let r = 0; r < 3; r++) {
  for (const k of kinds) {
    const t0 = performance.now();
    const a = pd.createActor({ kind: k, role: k, seed: 11 + r * 7 + kinds.indexOf(k) });
    const t1 = performance.now();
    a.group.position.set(-1 + (rows.length % 5) * 0.5, 0, -2.2);
    pd.root.add(a.group);
    a.update(0.016, 1);
    const t2 = performance.now();
    await h.frames(3);
    const t3 = performance.now();
    a.dispose();
    const t4 = performance.now();
    rows.push({ kind: k, round: r, create: +(t1 - t0).toFixed(2), firstUpdate: +(t2 - t1).toFixed(2), dispose: +(t4 - t3).toFixed(2) });
  }
}
const med = (key) => {
  const v = rows.filter((x) => x.round > 0).map((x) => x[key]).sort((a, b) => a - b);
  return v[v.length >> 1];
};
return { median: { create: med('create'), firstUpdate: med('firstUpdate'), dispose: med('dispose') }, worst: { create: Math.max(...rows.map((x) => x.create)), firstUpdate: Math.max(...rows.map((x) => x.firstUpdate)), dispose: Math.max(...rows.map((x) => x.dispose)) }, rows };
