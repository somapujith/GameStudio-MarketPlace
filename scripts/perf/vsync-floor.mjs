// The 30 fps floor WITH VSYNC ON (docs/people/gov-fix.md): lowspec.mjs's busy shift on the real GPU, but Chrome keeps its frame pacing (no
// --disable-gpu-vsync / --disable-frame-rate-limit), so a frame that misses an edge lasts two intervals and the governor sees real quantised timing. The
// questions: does Auto drop a tier or mark one failed on a machine that holds 30 fps (the false-breach storm the review found), and does the Settings'
// 30 fps cap pace on whole intervals with no breach?
//
//   node scripts/perf/vsync-floor.mjs --base http://127.0.0.1:5895 [--port 9895] [--caps 0,30] [--hz 60] [--seconds 60] [--settle 10] [--level 9] [--label x]
//        [--out file.jsonl] [--headful] [--no-lock] [--bases name=url,name=url] [--hold]
// --bases runs every cap on each build in turn (e.g. after=http://127.0.0.1:5895,before=http://127.0.0.1:5896: the same minute, interleaved); --hold takes the
// bench lock once for all the runs (keep it under ~8 minutes: a run is ~1.5 min with --seconds 45).
//
// One fresh Chrome profile per run (no tier memory: the first visit), machine A of lowspec.mjs (1536x864 @ 1.25, Auto graphics), level 9 Sunset Rush at
// Rush hour pace, the engine's bot playing, the queue kept full, rain forced on. Printed per cap: the rendered frames from `settle` s after the reveal for
// `seconds` s, the rAF tick interval (the display's / the compositor's pace), the governor's floor counters (and when the breaches came, per 10 s), its
// decisions, the loop's measured refresh and capped pace, and the tier failures written to tier memory (the 7-day bans). Headless Chrome follows the
// panel's rate (144 Hz on the dev laptop; --frame-throttle-fps does not change rAF). --hz N EMULATES an N Hz display in the page: requestAnimationFrame
// callbacks are held until the next virtual vsync edge (k x 1000/N ms) and get that edge (+-0.4 ms of jitter) as their timestamp, so a frame that misses an
// edge lasts two virtual intervals, exactly as on a real N Hz panel for the main thread (the GPU still presents on the real panel). Frame times are the rAF
// timestamps of the rendered frames (what the loop and the governor see).
// Takes the machine-wide bench lock per run (lock.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './cdp.mjs';
import { withBenchLock } from './lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const str = (v, d) => (v && v !== true ? String(v) : d);
const bases = args.bases
  ? str(args.bases, '').split(',').map((x) => { const i = x.indexOf('='); return { name: x.slice(0, i), url: x.slice(i + 1) }; })
  : [{ name: '', url: str(args.base, 'http://127.0.0.1:5895') }];
const port = +(args.port || 9895);
const SETTLE = +(args.settle || 10);
const SEC = +(args.seconds || 60);
const level = +(args.level || 9);
const caps = str(args.caps, '0,30').split(',').map(Number);
const label = str(args.label, 'vsync');
const out = str(args.out, path.join(os.tmpdir(), 'jalebi-vsync-floor.jsonl'));
/** The real GPU as lowspec.mjs runs it, minus the two flags that turn the frame pacing off. */
const VSYNC_FLAGS = ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
const HZ = args.hz ? +args.hz : 0;
const hzLabel = HZ ? `an emulated ${HZ} Hz display` : 'the panel rate';
/** rAF on virtual vsync edges (HZ > 0) or passed through; either way the timestamp handed to the frame is kept in window.__vsTs for the recorder. */
const SHIM = `(() => {
  const real = window.requestAnimationFrame.bind(window);
  const hz = ${HZ}; const iv = hz ? 1000 / hz : 0; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  if (!hz) { window.requestAnimationFrame = (cb) => real((t) => { window.__vsTs = t; cb(t); }); return; }
  let q = new Map(); let id = 0; let pending = false; let lastEdge = -1;
  const pump = (t) => {
    pending = false;
    const edge = Math.floor(t / iv) * iv;
    if (edge <= lastEdge) { pending = true; real(pump); return; }
    lastEdge = edge;
    const cbs = q; q = new Map();
    const ts = edge + (rnd() * 2 - 1) * 0.4;
    window.__vsTs = ts;
    for (const cb of cbs.values()) { try { cb(ts); } catch (e) { setTimeout(() => { throw e; }); } }
  };
  window.requestAnimationFrame = (cb) => { const k = ++id; q.set(k, cb); if (!pending) { pending = true; real(pump); } return k; };
  window.cancelAnimationFrame = (k) => { q.delete(k); };
})();`;
const M = { w: 1536, h: 864, dpr: 1.25 };

const PRE = (cap) => `(() => { try {
  localStorage.setItem('jalebi.tutorial.v1.tiffin-centre', '1');
  const best = {}; for (let n = 1; n <= 11; n++) best[n] = { stars: 3, earned: 1000 };
  localStorage.setItem('jalebi.progress.v1.tiffin-centre', JSON.stringify({ best }));
  for (const k of Object.keys(localStorage)) if (k.startsWith('jalebi.gfx') || k.startsWith('jalebi.tiffin.fpscap')) localStorage.removeItem(k);
  ${cap ? `localStorage.setItem('jalebi.tiffin.fpscap.v1', '${cap}');` : ''}
} catch {} })();`;

/** lowspec.mjs's recorder (rendered frames, a busy shift: bot, full queue, rain) plus the raw rAF tick intervals. */
const RECORDER = `(() => {
  const G = window.__tiffin.scene.debug.gfx;
  const L = window.__vs = { t0: performance.now(), rt: [], raf: [], err: null };
  const orig = G.render;
  G.render = function (...a) { L.rt.push((window.__vsTs ?? performance.now()) - L.t0); return orig.apply(this, a); };
  let last = -1; const f = (ts) => { if (last >= 0) L.raf.push(ts - last); last = ts; if (!L.stop) requestAnimationFrame(f); }; requestAnimationFrame(f);
  const gov = window.__tiffin.scene.debug.governor; L.br = []; let nb = -1;
  L.brT = setInterval(() => { try { const c = gov.stats().counts.floorBreaches; if (c !== nb) { L.br.push([+((performance.now() - L.t0) / 1000).toFixed(2), c]); nb = c; } } catch (e) { L.err = String(e); } }, 250);
  const sc = window.__tiffin.scene; const o = sc.setState.bind(sc);
  sc.setState = (st, at) => o(st ? { ...st, events: [...(Array.isArray(st.events) ? st.events.filter((e) => e && e.id !== 'rain') : []), { id: 'rain', until: 1e9 }] } : st, at);
  L.botT = setInterval(() => { try {
    const se = window.__tiffin.session; const m = window.__tiffin.bot; if (!se || !se.state || se.status !== 'playing') return;
    const st = se.state; const live = st.customers.filter((x) => x.st !== 'left').length;
    if (live < st.cfg.spots && st.schedule && st.schedule.length && st.schedule[0].at > st.tick + 1) st.schedule[0].at = st.tick + 1;
    if (m) { const a = m(st, se.meId); if (a) se.dispatch(a); }
  } catch (e) { L.err = String(e); } }, 400);
  return true;
})()`;

const STATE = `(() => { const d = window.__tiffin.scene.debug; const g = d.governor; const st = g.stats(); const lp = d.loop;
  let mem = null; try { mem = JSON.parse(localStorage.getItem('jalebi.gfx.v1.tiffin-centre-v2') || 'null'); } catch {}
  const failed = []; if (mem && mem.e) for (const [k, v] of Object.entries(mem.e)) if (v.f) for (const t of Object.keys(v.f)) failed.push(t);
  return { tier: d.gfx.quality, scale: d.gfx.scale, budgetMs: +st.budgetMs.toFixed(2), fpsCap: st.fpsCap, floorMs: st.floorMs && +st.floorMs.toFixed(2),
    floorOverMs: st.floorOverMs == null ? null : +st.floorOverMs.toFixed(2), vsyncMs: st.vsyncMs && +st.vsyncMs.toFixed(3), refreshHz: st.refreshHz, refreshKnown: st.refreshKnown,
    loopVsyncMs: lp && lp.vsyncMs != null ? +lp.vsyncMs.toFixed(3) : null, loopPace: lp ? lp.pace : null, loopMaxFps: lp ? lp.maxFps : null,
    counts: st.counts, history: st.history.map((h) => h.kind + ' ' + h.from + '->' + h.to + ' @' + (h.t / 1000).toFixed(1) + 's: ' + h.reason),
    memory: mem && mem.e ? Object.values(mem.e).map((v) => ({ t: v.t, s: v.s, f: v.f ? Object.keys(v.f) : [] })) : [], failedInMemory: failed,
    describe: d.aq && d.aq.describe() }; })()`;

const SUMMARY = (from, to) => `(() => {
  const L = window.__vs; L.stop = true; clearInterval(L.botT); clearInterval(L.brT);
  const per10 = {}; let prevC = 0; for (const [t, c] of L.br) { const k = Math.floor(t / 10) * 10; per10[k] = (per10[k] || 0) + (c - prevC); prevC = c; }
  const d = []; for (let i = 1; i < L.rt.length; i++) { const t = L.rt[i] / 1000; if (t >= ${from} && t < ${to}) d.push(L.rt[i] - L.rt[i - 1]); }
  const s = d.slice().sort((x, y) => x - y); const q = (p) => (s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2) : null);
  const mean = d.reduce((x, y) => x + y, 0) / Math.max(1, d.length);
  const r = L.raf.slice().sort((x, y) => x - y); const rq = (p) => (r.length ? +r[Math.min(r.length - 1, Math.floor(r.length * p))].toFixed(2) : null);
  const hist = {}; for (const v of d) { const k = Math.round(v / 4.1667) * 4.1667; hist[k.toFixed(1)] = (hist[k.toFixed(1)] || 0) + 1; }
  return { frames: d.length, fps: +(1000 / mean).toFixed(1), meanMs: +mean.toFixed(2), p50: q(0.5), p95: q(0.95), p99: q(0.99), maxMs: s.length ? +s[s.length - 1].toFixed(1) : null,
    over33_4: d.filter((x) => x > 33.4).length, over37_5: d.filter((x) => x > 37.5).length, over50: d.filter((x) => x > 50).length, over100: d.filter((x) => x > 100).length,
    raf: { n: r.length, p10: rq(0.1), p50: rq(0.5), p90: rq(0.9) }, hist, breachesPer10s: per10, err: L.err };
})()`;

async function run(cap, b) {
  const base = b.url;
  const c = await launch({ port, w: M.w, h: M.h, gl: VSYNC_FLAGS, headless: !args.headful });
  try {
    await c.viewport(M.w, M.h, M.dpr, false);
    await c.send('Page.addScriptToEvaluateOnNewDocument', { source: SHIM });
    await c.send('Page.addScriptToEvaluateOnNewDocument', { source: PRE(cap) });
    const t0 = Date.now();
    await c.goto(`${base}/play/tiffin-centre?tcdebug=1`);
    await c.waitFor("document.querySelectorAll('.tc-menu-lvl__btn').length >= 2", 240000);
    await c.ev("(() => { const o = [...document.querySelectorAll('.tc-menu-pace__opt')].find((b) => /rush/i.test(b.textContent)); o && o.click(); return true; })()");
    await c.sleep(200);
    await c.ev(`(() => { const b = document.querySelectorAll('.tc-menu-lvl__btn'); (b[${level - 1}] || b[0]).click(); return true; })()`);
    await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 60000);
    await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
    await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug && window.__tiffin.session)', 420000);
    const loadMs = Date.now() - t0;
    await c.ev(RECORDER);
    const start = await c.ev(STATE);
    await c.sleep((SETTLE + SEC) * 1000 + 300);
    const w = await c.ev(SUMMARY(SETTLE, SETTLE + SEC));
    const first = await c.ev(`(() => { const L = window.__vs; const d = []; for (let i = 1; i < L.rt.length; i++) if (L.rt[i] / 1000 < ${SETTLE}) d.push(L.rt[i] - L.rt[i - 1]);
      const m = d.reduce((x, y) => x + y, 0) / Math.max(1, d.length); return { frames: d.length, fps: +(1000 / m).toFixed(1) }; })()`);
    const end = await c.ev(STATE);
    return { label: b.name ? `${label}-${b.name}` : label, base, cap, hz: args.hz ? +args.hz : null, loadMs, window: w, first, start: { tier: start.tier, scale: start.scale, describe: start.describe }, end,
      pass: w.fps >= 30 && w.p95 <= 33.4 && w.over100 === 0,
      errors: c.logs.filter((l) => !/GL Driver|GPU stall|ReadPixels|AudioContext|api\/(config|me)|Failed to load resource/.test(l)).slice(0, 6) };
  } finally {
    c.close();
  }
}

const rows = [];
const one = async (cap, b) => {
  let row;
  try {
    row = args['no-lock'] || args.hold ? await run(cap, b) : await withBenchLock(() => run(cap, b), { maxWaitMs: 60 * 60 * 1000 });
  } catch (e) {
    row = { label: b.name ? `${label}-${b.name}` : label, cap, error: String(e && e.message ? e.message : e) };
  }
  rows.push(row);
  console.log(JSON.stringify(row));
  fs.appendFileSync(out, JSON.stringify({ at: new Date().toISOString(), ...row }) + '\n');
  await new Promise((r) => setTimeout(r, 1500));
};
const all = async () => {
  for (const cap of caps) for (const b of bases) await one(cap, b);
};
if (args.hold && !args['no-lock']) await withBenchLock(all, { maxWaitMs: 60 * 60 * 1000 });
else await all();
console.log(`\n${label}: Tiffin level ${level} Rush, rain, bot, Auto, vsync ON at ${hzLabel}, ${SEC} s from ${SETTLE} s after the reveal`);
for (const r of rows) {
  if (r.error) {
    console.log(`cap ${r.cap}: ERROR ${r.error}`);
    continue;
  }
  const w = r.window;
  const e = r.end;
  console.log(`${String(r.label).padEnd(22)} cap ${String(r.cap || 'none').padEnd(4)} fps ${w.fps}  p50 ${w.p50}  p95 ${w.p95}  max ${w.maxMs}  >33.4 ${w.over33_4}  >37.5 ${w.over37_5}  >100 ${w.over100}  rAF p50 ${w.raf.p50} ms`
    + `  | ${r.start.tier}@${r.start.scale} -> ${e.tier}@${e.scale}  breaches ${e.counts.floorBreaches}  tierDown ${e.counts.tierDown}  slideshows ${e.counts.slideshows}`
    + `  loop vsync ${e.loopVsyncMs} pace ${e.loopPace}  failed in memory [${e.failedInMemory.join(',')}]  breaches/10 s ${JSON.stringify(w.breachesPer10s)}  ${r.pass ? 'PASS' : 'FAIL'}`);
}
process.exit(0);
