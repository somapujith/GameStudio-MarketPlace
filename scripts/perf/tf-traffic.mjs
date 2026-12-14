// What the street traffic costs the main thread, in a live Tiffin Centre page on the real GPU, at normal speed and with the CPU throttled
// (Emulation.setCPUThrottlingRate: 4 = an old dual-core laptop). Takes the machine-wide bench lock like the other perf scripts.
//
//   node scripts/perf/tf-traffic.mjs --base http://127.0.0.1:5817 --port 9820 --tier medium --level 1 [--warm 12] [--seconds 8] [--throttle 1,4] [--label x] [--no-lock]
//
// Per throttle rate it reports:
//   frame      uncapped frame stats over `seconds` (fps, mean, p95, max)
//   street     ms per call of street.update (everything the street moves: traffic, walkers, umbrellas, birds, props, shadows), mean / p95, in the
//              running game (performance.now is coarse, the mean over hundreds of frames is what to read)
//   traffic    the same for street.traffic.update (the traffic alone; absent on builds before the traffic stream)
//   bench      a tight loop of 600 calls of street.update(1/60) (and traffic.update) in the page: the exact cost of one call, without the frame around it
//   counts     active vehicles, draw calls and programs at the end
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GPU_FLAGS, SOFT_FLAGS, launch } from './cdp.mjs';
import { withBenchLock } from './lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const base = args.base || 'http://127.0.0.1:5817';
const port = +(args.port || 9820);
const W = +(args.w || 1536);
const H = +(args.h || 864);
const DPR = +(args.dpr || 1.25);
const WARM = +(args.warm || 12);
const SECONDS = +(args.seconds || 8);
const level = +(args.level || 1);
const tier = args.tier && args.tier !== true ? String(args.tier) : 'medium';
const label = args.label && args.label !== true ? String(args.label) : 'traffic';
const rates = String(args.throttle || '1,4').split(',').map(Number);
const out = process.env.PERF_OUT || path.join(os.tmpdir(), 'jalebi-perf.jsonl');

const MEASURE = (sec) => `(async () => {
  const scene = window.__tiffin.scene; const street = scene.debug.street; const tr = street.traffic || null;
  const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(4) : null; };
  const mean = (a) => (a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(4) : null);
  const sS = []; const sT = []; const dts = [];
  const oS = street.update; street.update = function (dt, t) { const t0 = performance.now(); try { return oS.call(this, dt, t); } finally { sS.push(performance.now() - t0); } };
  let oT = null; if (tr) { oT = tr.update; tr.update = function (dt, t) { const t0 = performance.now(); try { return oT.call(this, dt, t); } finally { sT.push(performance.now() - t0); } }; }
  let last = performance.now(); const end = last + ${sec} * 1000;
  await new Promise((res) => { const f = (n) => { dts.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  street.update = oS; if (tr) tr.update = oT;
  dts.shift();
  const fm = dts.reduce((a, b) => a + b, 0) / dts.length;
  // the exact per-call cost: a tight loop (the clock keeps moving, so the traffic does too)
  const bench = (fn) => { let t = 1000; for (let i = 0; i < 60; i++) fn(1 / 60, (t += 1 / 60)); const t0 = performance.now(); for (let i = 0; i < 600; i++) fn(1 / 60, (t += 1 / 60)); return +((performance.now() - t0) / 600).toFixed(4); };
  const benchStreet = bench((dt, t) => street.update(dt, t));
  const benchTraffic = tr ? bench((dt, t) => tr.update(dt, t)) : null;
  const g = scene.debug.gfx; const info = g.renderer.info;
  // the street's BatchedMeshes: instances owned, and how many the last draw submitted (one multi-draw call each)
  const batches = []; street.root.traverse((o) => { if (o.isBatchedMesh) batches.push({ instances: o.instanceCount, drawn: o._multiDrawCount, geometries: o._geometryCount ?? null }); });
  return {
    frame: { fps: +(1000 / fm).toFixed(1), meanMs: +fm.toFixed(2), p95: q(dts, 0.95), maxMs: +Math.max(...dts).toFixed(1), frames: dts.length },
    street: { mean: mean(sS), p95: q(sS, 0.95), n: sS.length },
    traffic: tr ? { mean: mean(sT), p95: q(sT, 0.95), n: sT.length } : null,
    bench: { street: benchStreet, traffic: benchTraffic },
    counts: { active: tr && tr.sim ? tr.sim.vehicles.filter((v) => v.active).length : null, calls: info.render.calls, programs: info.programs ? info.programs.length : null, tier: g.quality, scale: g.scale, batches },
  };
})()`;

async function run() {
  const c = await launch({ port, w: W, h: H, gl: args.soft ? SOFT_FLAGS : GPU_FLAGS });
  try {
    await c.viewport(W, H, DPR, false);
    if (level > 0) await c.send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('jalebi.tutorial.v1.tiffin-centre', '1'); } catch {}" });
    await c.goto(`${base}/play/tiffin-centre?tcdebug=1`);
    await c.waitFor(level > 0 ? "!!document.querySelector('.tc-menu-lvl__btn')" : "[...document.querySelectorAll('button')].some((b) => /Start tutorial/.test(b.textContent))", 90000);
    await c.ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === '${tier.toLowerCase()}')?.click(); true`);
    await c.sleep(300);
    if (level > 0) {
      await c.ev("document.querySelector('.tc-menu-lvl__btn').click(); true");
      await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 30000);
      await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
    } else await c.ev("[...document.querySelectorAll('button')].filter((b) => /Start tutorial/.test(b.textContent)).pop().click(); true");
    await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug)', 240000);
    await c.sleep(WARM * 1000);
    // hold the tier and the render scale: the governor must not change the picture between the two rates
    await c.ev('(() => { const sc = window.__tiffin.scene; const g = sc.debug.gfx; g.holdAdaptation?.(1e9); try { sc.debug.governor.hold(1e9); } catch {} g.setScale?.(1); sc.debug.setHour(18); return true; })()');
    await c.sleep(1500);
    const res = {};
    for (const r of rates) {
      await c.send('Emulation.setCPUThrottlingRate', { rate: r });
      await c.sleep(1500);
      res['x' + r] = await c.ev(MEASURE(SECONDS));
    }
    await c.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    return { label, base, tier, viewport: `${W}x${H}@${DPR}`, result: res, errors: c.logs.filter((l) => !/GL Driver|GPU stall|ReadPixels|AudioContext|api\/(config|me)|Failed to load resource/.test(l)).slice(0, 8) };
  } finally {
    c.close();
  }
}

const row = args['no-lock'] ? await run() : await withBenchLock(run, { maxWaitMs: 90 * 60 * 1000 });
console.log(JSON.stringify(row));
fs.appendFileSync(out, JSON.stringify({ at: new Date().toISOString(), ...row }) + '\n');
process.exit(0);
