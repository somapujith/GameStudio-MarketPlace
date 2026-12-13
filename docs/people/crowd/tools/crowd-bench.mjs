// Crowd A/B bench for Tiffin Centre on the real GPU: a pinned tier, optional CPU throttling (Emulation.setCPUThrottlingRate), optional rain,
// a practice level (busy street + customers) or the tutorial. Prints one JSON line.
//   node crowd-bench.mjs --base http://127.0.0.1:5814 --port 9814 --tier medium [--level 1] [--throttle 4] [--rain] [--warm 12] [--seconds 30]
//        [--hold] [--soft] [--label x] [--no-lock] [--repo A:/Coding/Projects/GameHub-wt/people-crowd]
import { fileURLToPath } from 'node:url';
import nodePath from 'node:path';
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const repo = String(args.repo || nodePath.resolve(nodePath.dirname(fileURLToPath(import.meta.url)), '../../../..')).replace(/\\/g, '/');
const { GPU_FLAGS, SOFT_FLAGS, launch } = await import(`file:///${repo}/scripts/perf/cdp.mjs`);
const { withBenchLock } = await import(`file:///${repo}/scripts/perf/lock.mjs`);
const base = args.base || 'http://127.0.0.1:5814';
const port = +(args.port || 9814);
const W = +(args.w || 1536);
const H = +(args.h || 864);
const DPR = +(args.dpr || 1.25);
const WARM = +(args.warm || 12);
const SEC = +(args.seconds || 30);
const tier = args.tier && args.tier !== true ? String(args.tier) : '';
const level = +(args.level || 0);
const throttle = +(args.throttle || 1);
const label = String(args.label || 'crowd');

const MEASURE = (sec) => `(async () => {
  const dts = []; const longs = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) longs.push(e.duration); }).observe({ entryTypes: ['longtask'] }); } catch {}
  const PR = window.__tiffin.scene.debug.profile; try { PR.start(); } catch {}
  let last = performance.now(); const end = last + ${sec} * 1000;
  await new Promise((res) => { const f = (n) => { dts.push(n - last); last = n; if (n < end) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  dts.shift();
  let prof = null; try { prof = PR.stop(); } catch {}
  const s = dts.slice().sort((a, b) => a - b);
  const q = (p) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2);
  const mean = dts.reduce((a, b) => a + b, 0) / Math.max(1, dts.length);
  const g = window.__tiffin.scene.debug.gfx; const info = g.renderer.info;
  const sc0 = window.__tiffin.scene.debug.street; const cr = sc0 && sc0.crowd ? { state: sc0.crowd.state, knobs: sc0.crowd.knobs, stats: sc0.crowd.stats, sim: sc0.crowd.sim ? sc0.crowd.sim.stats() : null } : null;
  return { fps: +(1000 / mean).toFixed(1), meanMs: +mean.toFixed(2), p50: q(0.5), p95: q(0.95), p99: q(0.99), maxMs: +s[s.length - 1].toFixed(1), frames: dts.length,
    over33: dts.filter((d) => d > 33.4).length, over50: dts.filter((d) => d > 50).length, over100: dts.filter((d) => d > 100).length,
    longTasks: longs.length, longTaskMs: Math.round(longs.reduce((a, b) => a + b, 0)), worstLong: Math.round(Math.max(0, ...longs)),
    calls: info.render.calls, tris: info.render.triangles, programs: info.programs.length, geometries: info.memory.geometries, textures: info.memory.textures,
    tierEnd: g.quality, scaleEnd: +(+g.scale).toFixed(2), heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, sectionMs: prof && prof.ms, crowd: cr };
})()`;

async function run() {
  const c = await launch({ port, w: W, h: H, gl: args.soft ? SOFT_FLAGS : GPU_FLAGS });
  try {
    await c.viewport(W, H, DPR, false);
    if (throttle > 1) await c.send('Emulation.setCPUThrottlingRate', { rate: throttle });
    if (level > 0) await c.send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('jalebi.tutorial.v1.tiffin-centre', '1'); } catch {}" });
    const t0 = Date.now();
    await c.goto(`${base}/play/tiffin-centre?tcdebug=1`);
    await c.waitFor(level > 0 ? "!!document.querySelector('.tc-menu-lvl__btn')" : "[...document.querySelectorAll('button')].some((b) => /Start tutorial/.test(b.textContent))", 180000);
    if (tier) {
      await c.ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === '${tier.toLowerCase()}')?.click(); true`);
      await c.sleep(300);
    }
    const tClick = Date.now();
    if (level > 0) {
      await c.ev("document.querySelector('.tc-menu-lvl__btn').click(); true");
      await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 30000);
      await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
    } else {
      await c.ev("[...document.querySelectorAll('button')].filter((b) => /Start tutorial/.test(b.textContent)).pop().click(); true");
    }
    await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug)', 300000);
    const loadMs = Date.now() - tClick;
    if (args.rain || args.hold) {
      await c.ev(`(() => { const sc = window.__tiffin.scene; const g = sc.debug.gfx;
        ${args.hold ? 'g.holdAdaptation(1e9); try { sc.debug.governor.hold(1e9); } catch {} g.setScale(1);' : ''}
        ${args.rain ? "const orig = sc.setState.bind(sc); sc.setState = (s, t) => orig(s ? { ...s, events: [...(s.events || []).filter((e) => e.id !== 'rain'), { id: 'rain', until: 1e9 }] } : s, t);" : ''}
        return true; })()`);
    }
    if (args.hour) await c.ev(`window.__tiffin.scene.debug.setHour(${+args.hour}); true`);
    await c.sleep(WARM * 1000);
    const m = await c.ev(MEASURE(SEC));
    if (args.shot) await c.shot(String(args.shot), { jpeg: true, quality: 72 });
    return { label, tier: tier || 'auto', level, throttle, rain: !!args.rain, soft: !!args.soft, viewport: `${W}x${H}@${DPR}`, loadMs, ...m, errors: c.logs.filter((l) => /error|Error/.test(l) && !/GL Driver|GPU stall|ReadPixels|AudioContext|api\/(config|me)|Failed to load resource/.test(l)).slice(0, 6) };
  } finally {
    c.close();
  }
}
const row = args['no-lock'] ? await run() : await withBenchLock(run, { maxWaitMs: 120 * 60 * 1000 });
console.log(JSON.stringify(row));
process.exit(0);
