// A/B frame cost of the painted surfaces (WORLD/surfaces) on the real GPU: one scene, one tier, then the same with one feature switched off
// at a time. Frame time = the real cost (vsync off). Run on the dev server or a preview build.
//   node scripts/ew/surf/ab.mjs --port 5335 --cdp 9337 [--tier medium] [--scene combat3] [--seconds 4] [--w 1536 --h 864 --dpr 1.25]
import { GPU_FLAGS, launch } from '../../perf/cdp.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : d;
};
const port = +opt('port', 5335);
const tier = opt('tier', 'medium');
const scene = opt('scene', 'combat3');
const sec = +opt('seconds', 4);
const W = +opt('w', 1536);
const H = +opt('h', 864);
const DPR = +opt('dpr', 1.25);

const MEASURE = `(async () => {
  const dts = []; let last = performance.now(); const end = last + ${sec} * 1000;
  await new Promise((res) => { const f = (n) => { dts.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  dts.shift(); const s = dts.slice().sort((a, b) => a - b); const q = (p) => +s[Math.floor(s.length * p)].toFixed(2);
  return { mean: +(dts.reduce((a, b) => a + b, 0) / dts.length).toFixed(2), p50: q(0.5), p95: q(0.95), calls: __eternalwars.debug.world.stats().calls };
})()`;
// each case: JS run in the page before measuring (and undone by reloading the scene)
const find = `const a = __eternalwars.ctx.view.scene.getObjectByName('arena'); const hide = (n) => a.traverse((o) => { if (o.name === n) o.visible = false; });`;
const PAIRS = process.argv.includes('--pairs'); // alternate 'all on' with each case (cancels the drift of a shared, warming GPU)
const BASE_CASES = [
  ['all on', ''],
  ['no floor group (tiles, band, ornaments, decals)', `${find} hide('floor');`],
  ['no decals + ornaments', `${find} hide('decals'); hide('ornaments'); hide('medallion');`],
  ['no cliff', `${find} hide('cliff');`],
  ['no framing crags', `${find} hide('framing');`],
  ['no banded pools', `__eternalwars.ctx.view.materials.shared.uPool.value.x = 0;`],
  ['no point lights', `__eternalwars.ctx.view.materials.shared.uPointCol.value.forEach((c) => c.setRGB(0, 0, 0)); __eternalwars.ctx.view.materials.shared.uPointPos.value.forEach((p) => p.set(0, -100, 0, 0.001));`],
];
const CASES = PAIRS ? BASE_CASES.slice(1).flatMap((c) => [BASE_CASES[0], c]) : BASE_CASES;

const c = await launch({ port: +opt('cdp', 9337), w: W, h: H, gl: GPU_FLAGS });
try {
  await c.viewport(W, H, DPR, false);
  await c.goto(`http://127.0.0.1:${port}/play/eternal-wars?debug`);
  await c.waitFor('!!window.__eternalwars', 120000);
  await c.ev(`__eternalwars.ctx.run.toHall && __eternalwars.ctx.run.toHall(), __eternalwars.ctx.dialogue && __eternalwars.ctx.dialogue.skip(), 1`);
  await c.ev(`__eternalwars.debug.world.quality('${tier}'), __eternalwars.debug.world.lock(true), 1`);
  for (const [name, js] of CASES) {
    await c.ev(`__eternalwars.debug.world.preview('${scene}'), __eternalwars.debug.world.wave(12), __eternalwars.debug.god && __eternalwars.debug.god(true), 1`);
    await new Promise((r) => setTimeout(r, 2500));
    if (js) await c.ev(`(() => { ${js} return 1; })()`);
    await new Promise((r) => setTimeout(r, 400));
    const r = await c.ev(MEASURE);
    console.log(JSON.stringify({ case: name, tier, ...r }));
  }
} finally {
  c.close();
}
