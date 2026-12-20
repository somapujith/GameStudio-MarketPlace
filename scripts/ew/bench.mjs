// Eternal Wars frame-time bench (WORLD agent) on the machine's real GPU (vsync and the frame cap off: frame time = the real cost of a frame).
//   node scripts/ew/bench.mjs --port 5313 --cdp 9313 [--tiers low,medium,high] [--scene combat3|hall|arrival] [--enemies 12] [--seconds 6]
//        [--warm 3] [--w 1280 --h 720 --dpr 1] [--shots <dir>] [--soft]
// For each tier: loads the scene (debug.world.preview), opens the gates, spawns the enemies, pins the tier (the governor then only may change
// the render scale: --lock-scale keeps it at 1 too), warms up, then measures requestAnimationFrame deltas. One JSON line per tier.
import fs from 'node:fs';
import path from 'node:path';
import { GPU_FLAGS, SOFT_FLAGS, launch } from '../perf/cdp.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);
const port = Number(opt('port', 5313));
const cdp = Number(opt('cdp', 9313));
const tiers = String(opt('tiers', 'low,medium,high')).split(',');
const scene = opt('scene', 'combat3');
const enemies = Number(opt('enemies', 12));
const seconds = Number(opt('seconds', 6));
const warm = Number(opt('warm', 3));
const W = Number(opt('w', 1280));
const H = Number(opt('h', 720));
const DPR = Number(opt('dpr', 1));
const shots = opt('shots', null);

const MEASURE = (sec) => `(async () => {
  const dts = [];
  let last = performance.now(); const end = last + ${sec} * 1000;
  await new Promise((res) => { const f = (n) => { dts.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  dts.shift();
  const s = dts.slice().sort((a, b) => a - b);
  const q = (p) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2);
  const mean = dts.reduce((a, b) => a + b, 0) / Math.max(1, dts.length);
  const st = __eternalwars.debug.world.stats();
  const gl = __eternalwars.ctx.view.renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return { gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?', fps: +(1000 / mean).toFixed(1), meanMs: +mean.toFixed(2), p50: q(0.5), p95: q(0.95), p99: q(0.99), maxMs: +s[s.length - 1].toFixed(1),
    frames: dts.length, over33: dts.filter((d) => d > 33.4).length, tier: st.tier, scale: st.scale, pixelRatio: st.pixelRatio, path: st.path, samples: st.samples, calls: st.calls, triangles: st.triangles, programs: st.programs,
    enemies: __eternalwars.ctx.sim.state.enemies.length };
})()`;

// --vsync: the display's pace (as a player sees it): fps tops out at the refresh rate and 'over33' counts the frames that broke the 30 fps floor
const VSYNC_FLAGS = GPU_FLAGS.filter((f) => f !== '--disable-gpu-vsync' && f !== '--disable-frame-rate-limit');
const c = await launch({ port: cdp, w: W, h: H, gl: flag('soft') ? SOFT_FLAGS : flag('vsync') ? VSYNC_FLAGS : GPU_FLAGS });
const rows = [];
try {
  await c.viewport(W, H, DPR, false);
  await c.goto(`http://127.0.0.1:${port}/play/eternal-wars?debug`);
  await c.waitFor('!!(window.__eternalwars && window.__eternalwars.debug.world)', 120000);
  await c.ev('__eternalwars.ctx.run.toHall && __eternalwars.ctx.run.toHall(), __eternalwars.debug.step(0.1), 1'); // (the run loads its hall on the next step: before the previews)
  await c.sleep(500);
  for (const t of tiers) {
    await c.ev(`(() => { const d = __eternalwars.debug; d.world.quality('${t}'); d.world.preview('${scene}'); ${scene.startsWith('combat') ? `d.world.doors('${scene}'); d.world.wave(${enemies});` : ''} d.teleport(${scene === 'hall' ? '0, 2' : '0, 1'}); ${flag('lock-scale') ? "d.world.view.governor.setTier('" + t + "', { lock: true, scale: 1 });" : ''} return 1; })()`);
    await c.sleep(warm * 1000);
    const m = await c.ev(MEASURE(seconds));
    const row = { scene, tierAsked: t, viewport: `${W}x${H}@${DPR}`, vsync: flag('vsync'), ...m };
    rows.push(row);
    console.log(JSON.stringify(row));
    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      await c.shot(path.join(shots, `${scene}-${t}.jpg`));
    }
  }
  const errs = c.logs.filter((l) => !/GL Driver|GPU stall|ReadPixels|AudioContext|api\/(config|me)|Failed to load resource/.test(l));
  console.log(errs.length ? `console: ${errs.length}\n${errs.slice(0, 8).join('\n')}` : 'console errors: none');
  await c.ev("__eternalwars.debug.world.quality('auto'), 1").catch(() => {});
} finally {
  c.close();
}
process.exit(0);
