// Eternal Wars painted-effects stress bench (vfx agent), on the machine's real GPU (vsync and the frame cap off).
//   node scripts/ew/fx/fx-bench.mjs --port 5334 --cdp 9334 [--tiers low,medium,high] [--enemies 12] [--seconds 6] [--warm 2] [--lock-scale]
//        [--room hall|pa-arrival-d1|...: a painted plate room with its flames instead of the combat preview]
// Per tier: the combat preview (debug.world.preview / doors / wave, as scripts/ew/bench.mjs), measured twice: QUIET (the fight as it is)
// and STORM (a much heavier effect load than real play: every 100 ms a swing + 3 hits, every 250 ms a heavy impact, a kill + ink splat
// every 400 ms, a cast + its blast in a random element every 300 ms, a last-kill burst every 2.5 s, all enemies telegraphing).
// One JSON line per tier and mode: fps, mean / p95 / p99 frame ms, frames over 33.4 ms, draw calls, live painted instances.
import { GPU_FLAGS, launch } from '../../perf/cdp.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);
const port = Number(opt('port', 5334));
const cdp = Number(opt('cdp', 9334));
const tiers = String(opt('tiers', 'low,medium,high')).split(',');
const enemies = Number(opt('enemies', 12));
const seconds = Number(opt('seconds', 6));
const warm = Number(opt('warm', 2));
const room = opt('room', null); // a painted plate room (debug.plate.load) instead of the combat preview

const MEASURE = (sec) => `(async () => {
  const dts = []; let peakLive = 0;
  let last = performance.now(); const end = last + ${sec} * 1000;
  await new Promise((res) => { const f = (n) => { dts.push(n - last); last = n; const s = __eternalwars.debug.vfx.stats(); peakLive = Math.max(peakLive, s.painted.air + s.painted.floor); if (n < end) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  dts.shift();
  const s = dts.slice().sort((a, b) => a - b);
  const q = (p) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2);
  const mean = dts.reduce((a, b) => a + b, 0) / Math.max(1, dts.length);
  const st = __eternalwars.debug.world.stats();
  const gl = __eternalwars.ctx.view.renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return { gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?', fps: +(1000 / mean).toFixed(1), meanMs: +mean.toFixed(2), p95: q(0.95), p99: q(0.99), maxMs: +s[s.length - 1].toFixed(1),
    frames: dts.length, over33: dts.filter((d) => d > 33.4).length, tier: st.tier, scale: st.scale, calls: st.calls, fxCalls: __eternalwars.debug.vfx.stats().drawCalls, peakLive };
})()`;

const STORM_ON = `(() => {
  const W = __eternalwars; const V = W.debug.vfx; const st = W.ctx.sim.state; let k = 0; let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const EL = ['lightning', 'fire', 'wave', 'shadow', 'bolt'];
  window.__storm = setInterval(() => {
    k++;
    const p = st.player; const x = p.x; const z = p.z;
    const fx = Math.cos(k * 0.7); const fz = Math.sin(k * 0.7);
    V.fire('swing', { combo: (k % 3) + 1, heavy: k % 3 === 2, x, z, fx, fz, range: 2.2 });
    for (let i = 0; i < 3; i++) V.fire('hit', { target: 'enemy', id: 'b' + i, x: x + fx * 2 + (r() - 0.5) * 2, z: z + fz * 2 + (r() - 0.5) * 2, amount: 12, element: EL[(k + i) % 4] === 'wave' ? 'water' : EL[(k + i) % 4], heavy: i === 0 && k % 3 === 2, source: 'strike' });
    if (k % 2 === 0) V.fire('impact', { weight: k % 4 === 0 ? 'veryHeavy' : 'heavy', x: x + fx * 2, z: z + fz * 2 });
    if (k % 4 === 0) V.fire('kill', { id: 'k' + k, kind: 'spear', x: x + (r() - 0.5) * 8, z: z + (r() - 0.5) * 6 });
    if (k % 3 === 0) { const e = EL[k % 5]; V.fire('cast', { kind: e, x, z, fx, fz }); V.fire('projectile-end', { id: 'q' + k, kind: e, x: x + fx * 5, z: z + fz * 5 }); }
    if (k % 25 === 0) V.fire('last-kill', { id: 'l' + k, kind: 'brute', x: x + fx * 3, z: z + fz * 3 });
    if (k % 5 === 0) V.fire('dash', { x, z, fx, fz });
    for (const e of st.enemies) if (e.alive) e.telegraph = { shape: ['circle', 'line', 'cone'][e.id.length % 3], x: e.x, z: e.z, fx: 0, fz: 1, r: 2.5, len: 10, w: 0.6, arc: 1.7, t: (k % 10) / 10 };
  }, 100);
  return 1;
})()`;
const STORM_OFF = 'clearInterval(window.__storm), 1';

const c = await launch({ port: cdp, w: 1280, h: 720, gl: GPU_FLAGS });
try {
  await c.viewport(1280, 720, 1, false);
  await c.goto(`http://127.0.0.1:${port}/play/eternal-wars?debug`);
  await c.waitFor('!!(window.__eternalwars && window.__eternalwars.debug.world)', 120000);
  await c.ev('__eternalwars.ctx.run.toHall && __eternalwars.ctx.run.toHall(), __eternalwars.debug.step(0.1), 1');
  await c.sleep(500);
  for (const t of tiers) {
    await c.ev(`(() => { const d = __eternalwars; const D = d.debug; D.world.quality('${t}'); ${room ? `D.plate.load('${room}'); for (let i = 0; i < 5; i++) if (d.ctx.state.menu === 'dialogue') d.ctx.emit('menu:back', { name: 'dialogue' });` : `D.world.preview('combat3'); D.world.doors('combat3');`} D.world.wave(${enemies}); D.teleport(0, 1); D.god(true); ${flag('lock-scale') ? `D.world.view.governor.setTier('${t}', { lock: true, scale: 1 });` : ''} return 1; })()`);
    await c.sleep(warm * 1000);
    for (const mode of ['quiet', 'storm']) {
      if (mode === 'storm') {
        await c.ev(STORM_ON);
        await c.sleep(1500);
      }
      const m = await c.ev(MEASURE(seconds));
      if (mode === 'storm') await c.ev(STORM_OFF);
      console.log(JSON.stringify({ tierAsked: t, mode, enemies, ...m }));
    }
  }
  const errs = c.logs.filter((l) => !/GL Driver|GPU stall|ReadPixels|AudioContext|api\/(config|me)|Failed to load resource/.test(l));
  console.log(errs.length ? `console: ${errs.length}\n${errs.slice(0, 8).join('\n')}` : 'console errors: none');
} finally {
  c.close();
}
process.exit(0);
