// cpu-floor.mjs --probe: what one refresh of the sky's image-based light costs (scene/sky.js updateEnv: a PMREM of the sky dome, re-rendered whenever the
// clock hour has moved by the tier's envInterval). Marks the env dirty a few times, 1.5 s apart, and returns the frame times of the frames that follow
// (the first one does the refresh) next to the same number of frames without one.
const sky = gfx.sky;
if (!sky || !sky.markEnvDirty) return { error: 'no sky' };
const run = async (dirty) => {
  let last = await frame();
  if (dirty) sky.markEnvDirty();
  const dts = [];
  for (let k = 0; k < 5; k++) {
    const n = await frame();
    dts.push(Math.round(n - last));
    last = n;
  }
  return dts;
};
const out = { refresh: [], plain: [] };
for (let i = 0; i < 4; i++) {
  await sleep(1200);
  out.plain.push(await run(false));
  await sleep(1200);
  out.refresh.push(await run(true));
}
const first = (rows) => rows.map((r) => r[0]);
const rest = (rows) => rows.flatMap((r) => r.slice(1));
const avg = (a) => Math.round(a.reduce((x, y) => x + y, 0) / Math.max(1, a.length));
return { refreshFirst: first(out.refresh), plainFirst: first(out.plain), refreshRestAvg: avg(rest(out.refresh)), plainRestAvg: avg(rest(out.plain)), rows: out };
