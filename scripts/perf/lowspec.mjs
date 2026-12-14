// The 30 fps floor harness (docs/people/PLAN.md, "HARD REQUIREMENT"): plays a BUSY shift on the low-spec machine matrix and says pass / fail.
//
//   node scripts/perf/lowspec.mjs --game tiffin|autowala --base http://127.0.0.1:5815 [--machine A,B,C,D | all] [--port 9815]
//        [--settle 10] [--seconds 60] [--level 9] [--pace rush] [--no-rain] [--no-bot] [--tier auto|min|lite|low|medium|high]
//        [--cap 0|30|60] [--label x] [--shot dir] [--profile] [--no-lock] [--out file.jsonl]
//
// Machines (one fresh Chrome profile each: no tier memory, the first-visit case):
//   A  the real GPU (Chrome picks the integrated AMD Radeon on the dev laptop, ANGLE / D3D11), 1536x864 @ 1.25
//   B  A + the page's CPU throttled 4x (Emulation.setCPUThrottlingRate): an old dual-core laptop
//   C  SwiftShader software GL (--soft), 1366x768 @ 1, CPU throttled 2x: the weakest GPUs (Intel HD 4000 class)
//   D  the real GPU at 2560x1440 @ 1: pixel bound
// Busy state. Tiffin: every level unlocked (the v0 progress format), the chosen level (default 9, Sunset Rush: dusk, six counter spots, five stations)
// at Rush hour pace, the engine's own bot plays (`__tiffin.bot`, a decision every 400 ms), the next arrival is pulled forward whenever a counter spot
// is free (the queue stays full and keeps churning), rain is forced on (scene.setState carries a rain event, as tf-events.probe.js does).
// Autowala: rain, 19:00, driven at full throttle from the Charminar.
// Measured: the game's RENDERED frames (gfx.render is wrapped: a capped or held frame is not a 1 ms rAF tick), from `settle` s after the reveal
// (window.__tiffin / window.__autowala appears) for `seconds` s. Pass = mean fps >= 30 AND p95 <= 33.3 ms AND no frame over 100 ms.
// Also printed: the first `settle` seconds (the start must not be a slideshow), the governor's decisions with their time after the reveal, the start /
// end tier and scale. One JSON line per machine is appended to --out (default $PERF_OUT or <tmp>/jalebi-lowspec.jsonl); a table at the end.
// --showfps: the Settings' Show FPS counter on (for a screenshot with --shot).
// --nohud: the HUD hidden for the whole run (a what-if for the HUD's share of the frame).
// --pics dir [--hours 13,19.5] [--scales 1,0.5]: fixed pictures of the running tier (HUD hidden) instead of the window.
// --profile: a V8 CPU profile of 6 s in the middle of the window (heaviest self-time functions, printed and kept in the JSON line).
// --ab variants.json [--rounds 3] [--leg 5]: instead of the passive window, an interleaved A/B in the SAME busy page (the machine drifts 20-40 % in a minute):
//   variants.json = [{ "name": "base" }, { "name": "nohud", "on": "<js>", "off": "<js>" }, ...]; each round runs every variant for `leg` s (after 1 s to settle)
//   and the median per variant is printed. `on` / `off` are evaluated in the page (window.__tiffin / window.__autowala, window.__ls are there).
// The machine-wide bench lock (lock.mjs) is taken PER MACHINE (a run is 2-4 minutes; a hold must stay under ~8), so other streams can interleave;
// --hold takes it once for all the machines asked for (A,B,D fit in one hold; C loads for ~100 s and goes alone).
// Ports: vite preview 5815, Chrome debug 9815-9818 (the perf-floor stream's; pass --port for another base port).
// --inject file.js: evaluated in the page right after the recorder (e.g. scripts/perf/tf-floor-hitch.probe.js, the long-frame attributor: its
//   window.__fh.report() is kept in the JSON line as `attrib` and every frame over 33 ms of the window is printed with its cause).
// --trace: a filtered Chrome trace of the whole run (main-thread / GPU-process tasks over 3 ms, every GC over 0.3 ms), merged into each long frame.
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
const str = (v, d) => (v && v !== true ? String(v) : d);
const game = str(args.game, 'tiffin');
const base = str(args.base, 'http://127.0.0.1:5815');
const basePort = +(args.port || 9815);
const SETTLE = +(args.settle || 10);
const SEC = +(args.seconds || 60);
const level = +(args.level || 9);
const pace = str(args.pace, 'rush');
const rain = !args['no-rain'];
const bot = !args['no-bot'];
const tier = str(args.tier, '');
const cap = args.cap === undefined ? null : +args.cap;
const label = str(args.label, `${game}-${tier || 'auto'}`);
const shotDir = str(args.shot, '');
const out = str(args.out, process.env.PERF_OUT || path.join(os.tmpdir(), 'jalebi-lowspec.jsonl'));
const injectSrc = args.inject ? fs.readFileSync(String(args.inject), 'utf8') : '';

/** A Chrome trace of the run, filtered as it arrives: complete events of 3 ms or more on any thread, every GC event of 0.3 ms or more, the page's marks. */
async function startTrace(c) {
  const keep = [];
  const threads = new Map();
  let sync = null;
  let done;
  const ended = new Promise((r) => (done = r));
  let seen = 0;
  c.on((m) => {
    if (m.method === 'Tracing.dataCollected') {
      for (const e of m.params.value) {
        seen++;
        if (e.ph === 'M') {
          if (e.name === 'thread_name') threads.set(`${e.pid}:${e.tid}`, e.args && e.args.name);
          continue;
        }
        if (e.name === 'TimeStamp' && e.args && e.args.data && e.args.data.message === 'fh-sync') {
          sync = e.ts;
          continue;
        }
        const gc = /GC|Scavenge|Compactor|Sweep|MarkCompact/i.test(e.name);
        const mark = /user_timing/.test(e.cat || '') && /^tc:/.test(e.name);
        if (!((e.ph === 'X' && (e.dur >= 3000 || (gc && e.dur >= 300))) || mark)) continue;
        const a = e.args && (e.args.data || e.args.beginData || e.args);
        let x = '';
        if (a) {
          if (a.functionName || a.url) x = `${a.functionName || ''} ${String(a.url || '').replace(/^.*\//, '')}:${a.lineNumber ?? ''}`;
          else if (a.type) x = String(a.type);
          else if (a.src_func) x = `${a.src_file ? String(a.src_file).replace(/^.*[\\/]/, '') : ''}:${a.src_func}`;
          else if (a.usedHeapSizeBefore) x = `${((a.usedHeapSizeBefore - (a.usedHeapSizeAfter || 0)) / 1e6).toFixed(1)} MB freed`;
        }
        keep.push({ ts: e.ts, dur: e.dur || 0, name: e.name, cat: e.cat, th: `${e.pid}:${e.tid}`, x });
      }
    }
    if (m.method === 'Tracing.tracingComplete') done();
  });
  await c.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: { recordMode: 'recordAsMuchAsPossible', includedCategories: ['devtools.timeline', 'v8', 'toplevel', 'blink.user_timing'] },
  });
  return {
    async stop() {
      await c.send('Tracing.end');
      await Promise.race([ended, new Promise((r) => setTimeout(r, 120000))]);
      for (const k of keep) k.th = threads.get(k.th) || k.th;
      if (args['trace-out']) fs.writeFileSync(String(args['trace-out']), JSON.stringify({ sync, seen, keep }));
      return { keep, sync, seen };
    },
  };
}

/** Attach the trace's events (and GCs) to each long frame of the attributor's report (page ms <-> trace us through the fh-sync time stamp). */
function mergeTrace(attrib, tr) {
  if (!attrib || !tr || tr.sync == null) return { merged: false, seen: tr ? tr.seen : 0 };
  const off = tr.sync - attrib.syncPerf * 1000; // trace us = page ms * 1000 + off
  const toUs = (relMs) => (attrib.t0 + relMs) * 1000 + off;
  const ev = tr.keep.slice().sort((a, b) => a.ts - b.ts);
  for (const L of attrib.long) {
    const A = toUs(L.a);
    const B = toUs(L.b);
    const hits = ev.filter((e) => e.ts < B && e.ts + e.dur > A);
    L.trace = hits
      .filter((e) => !/user_timing/.test(e.cat || ''))
      .sort((x, y) => y.dur - x.dur)
      .slice(0, 12)
      .map((e) => `${String(e.th).replace(/^Cr/, '')} ${e.name}${e.x ? ` [${e.x.trim()}]` : ''} ${(e.dur / 1000).toFixed(1)}ms @${((e.ts - A) / 1000).toFixed(0)}`);
    L.gc = +hits.filter((e) => /GC|Scavenge|Compactor/i.test(e.name) && /RendererMain/.test(e.th)).reduce((s, e) => s + e.dur / 1000, 0).toFixed(1) || null;
    L.marks = hits.filter((e) => /user_timing/.test(e.cat || '')).map((e) => e.name).slice(0, 4);
  }
  const winA = toUs(SETTLE * 1000);
  const winB = toUs((SETTLE + SEC) * 1000);
  const gcs = ev.filter((e) => /GC|Scavenge|Compactor/i.test(e.name) && /RendererMain/.test(e.th) && e.ts >= winA && e.ts < winB && !/GC_|V8\.GC/.test(e.name));
  const byThread = {};
  for (const e of ev) byThread[e.th] = (byThread[e.th] || 0) + 1;
  return {
    merged: true, seen: tr.seen, kept: tr.keep.length, byThread,
    gcInWindow: { n: gcs.length, ms: +gcs.reduce((s, e) => s + e.dur / 1000, 0).toFixed(1), worst: gcs.sort((a, b) => b.dur - a.dur).slice(0, 6).map((e) => `${e.name} ${(e.dur / 1000).toFixed(1)}ms ${e.x}`) },
  };
}

export const MACHINES = {
  A: { id: 'A', w: 1536, h: 864, dpr: 1.25, soft: false, throttle: 1, what: 'real iGPU 1536x864@1.25' },
  B: { id: 'B', w: 1536, h: 864, dpr: 1.25, soft: false, throttle: 4, what: 'A + CPU 4x slower' },
  C: { id: 'C', w: 1366, h: 768, dpr: 1, soft: true, throttle: 2, what: 'SwiftShader 1366x768@1 + CPU 2x' },
  D: { id: 'D', w: 2560, h: 1440, dpr: 1, soft: false, throttle: 1, what: 'real iGPU 2560x1440@1' },
};
const wanted = str(args.machine, 'all') === 'all' ? Object.keys(MACHINES) : str(args.machine, 'A').toUpperCase().split(',').map((s) => s.trim()).filter(Boolean);
for (const m of wanted) if (!MACHINES[m]) throw new Error(`unknown machine ${m} (A B C D)`);

// ---- in-page pieces -------------------------------------------------------------------------------------------------------------------------
/** localStorage before the app boots: tutorial done, every practice level open (the v0 progress format needs no checksum), the graphics pref, no tier memory. */
const PRE_TIFFIN = (t, fpsCap) => `(() => { try {
  localStorage.setItem('jalebi.tutorial.v1.tiffin-centre', '1');
  const best = {}; for (let n = 1; n <= 11; n++) best[n] = { stars: 3, earned: 1000 };
  localStorage.setItem('jalebi.progress.v1.tiffin-centre', JSON.stringify({ best }));
  for (const k of Object.keys(localStorage)) if (k.startsWith('jalebi.gfx')) localStorage.removeItem(k);
  ${t ? `localStorage.setItem('jalebi.tiffin.gfx.v1', ${JSON.stringify(t)});` : ''}
  ${fpsCap != null ? `localStorage.setItem('jalebi.tiffin.fpscap.v1', ${JSON.stringify(String(fpsCap))});` : ''}
  ${args.showfps ? "localStorage.setItem('jalebi.tiffin.showfps.v1', '1');" : ''}
} catch {} })();`;
const PRE_AUTOWALA = (t) => (t ? `(() => { const g = Storage.prototype.getItem; Storage.prototype.getItem = function (k) { const v = g.call(this, k); if (String(k).startsWith('jalebi.autowala.v')) { try { const d = JSON.parse(v || '{}'); d.settings = { ...(d.settings || {}), quality: '${t}' }; return JSON.stringify(d); } catch { return v; } } return v; }; })();` : '');

/** Installed at the reveal: wraps the game's render to time RENDERED frames, polls the governor, and (Tiffin) keeps the shift busy. */
const RECORDER = (g, opts) => `(() => {
  const G = ${g === 'tiffin' ? 'window.__tiffin.scene.debug.gfx' : 'window.__autowala.gfx'};
  const gov = ${g === 'tiffin' ? 'window.__tiffin.scene.debug.governor' : 'window.__autowala.adaptive.governor'};
  const L = window.__ls = { t0: performance.now(), rt: [], raf: [], log: [], live: [], err: null };
  const orig = G.render;
  G.render = function (...a) { L.rt.push(performance.now() - L.t0); return orig.apply(this, a); };
  let lastF = performance.now(); const f = (n) => { L.raf.push(n - lastF); lastF = n; if (!L.stop) requestAnimationFrame(f); }; requestAnimationFrame(f);
  let prev = '';
  const poll = () => { try {
    const q = G.quality, s = +(+G.scale).toFixed(3), c = gov.fpsCap || 0, r = gov.lastReason || '';
    const key = q + '|' + s + '|' + c + '|' + r;
    if (key !== prev) { prev = key; L.log.push({ t: +((performance.now() - L.t0) / 1000).toFixed(2), tier: q, scale: s, cap: c, reason: r }); }
    ${g === 'tiffin' ? "const st = window.__tiffin.session && window.__tiffin.session.state; if (st) L.live.push(st.customers.filter((x) => x.st !== 'left').length);" : ''}
  } catch (e) { L.err = String(e); } };
  poll(); L.pollT = setInterval(poll, 250);
  ${g === 'tiffin' ? `
  const sc = window.__tiffin.scene;
  if (${opts.rain}) { const o = sc.setState.bind(sc); L.origSetState = o; sc.setState = (st, at) => o(st && !window.__lsNoRain ? { ...st, events: [...(Array.isArray(st.events) ? st.events.filter((e) => e && e.id !== 'rain') : []), { id: 'rain', until: 1e9 }] } : st, at); }
  if (${opts.bot}) { L.botT = setInterval(() => { try {
    const se = window.__tiffin.session; const m = window.__tiffin.bot; if (!se || !se.state || se.status !== 'playing' || window.__lsNoBot) return;
    const st = se.state; const live = st.customers.filter((x) => x.st !== 'left').length;
    if (live < st.cfg.spots && st.schedule && st.schedule.length && st.schedule[0].at > st.tick + 1) st.schedule[0].at = st.tick + 1; // keep the queue full
    if (m) { const a = m(st, se.meId); if (a) se.dispatch(a); }
  } catch (e) { L.err = String(e); } }, 400); }` : `
  try { const A = window.__autowala; const p = A.world.city.poiById.charminar; const fr = (p && (p.front || p)); if (fr) A.debug.teleport(fr.x, fr.z, 0); A.debug.weather(${opts.rain ? 1 : 0}); A.debug.hour(19); A.debug.drive({ throttle: 1 }); L.hourT = setInterval(() => A.debug.hour(19), 500); } catch (e) { L.err = String(e); }`}
  return true;
})()`;

/** Stats of the rendered-frame intervals in [from, to) seconds after the reveal. */
const SUMMARY = (from, to) => `(() => {
  const L = window.__ls; L.stop = true; clearInterval(L.pollT); clearInterval(L.botT); clearInterval(L.hourT);
  const win = (a, b) => { const d = []; for (let i = 1; i < L.rt.length; i++) { const t = L.rt[i] / 1000; if (t >= a && t < b) d.push(L.rt[i] - L.rt[i - 1]); } return d; };
  const stats = (d) => { if (!d.length) return null; const s = d.slice().sort((x, y) => x - y); const q = (p) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2);
    const mean = d.reduce((x, y) => x + y, 0) / d.length; const span = d.reduce((x, y) => x + y, 0);
    return { fps: +(1000 / mean).toFixed(1), meanMs: +mean.toFixed(2), p50: q(0.5), p95: q(0.95), p99: q(0.99), maxMs: +s[s.length - 1].toFixed(1), frames: d.length,
      over33: d.filter((x) => x > 33.4).length, over50: d.filter((x) => x > 50).length, over100: d.filter((x) => x > 100).length, sec: +(span / 1000).toFixed(1) }; };
  const live = L.live.length ? { min: Math.min(...L.live), mean: +(L.live.reduce((a, b) => a + b, 0) / L.live.length).toFixed(1), max: Math.max(...L.live) } : null;
  return { window: stats(win(${from}, ${to})), first: stats(win(0, ${from})), log: L.log.slice(0, 60), live, err: L.err };
})()`;

const TF_STATE = `(() => { const d = window.__tiffin.scene.debug; const g = d.governor; const st = g.stats(); const i = d.gfx.renderer.info;
  const ti = window.__tiffin.scene.getTierInfo ? window.__tiffin.scene.getTierInfo() : {};
  return { tier: d.gfx.quality, scale: d.gfx.scale, start: ti.start, describe: d.aq && d.aq.describe(), budgetMs: +st.budgetMs.toFixed(2), fpsCap: st.fpsCap, counts: st.counts,
    history: st.history.map((h) => h.kind + ' ' + h.from + '->' + h.to + ' @' + (h.t / 1000).toFixed(1) + 's: ' + h.reason), calls: i.render.calls, programs: i.programs ? i.programs.length : null,
    reveal: d.reveal ? { count: d.reveal.count, late: (d.reveal.late || []).slice(0, 12).map((p) => (p.name || '?') + ' | ' + String(p.key || '').slice(0, 900)) } : null, tierSwitches: d.tierSwitches, cpu: d.cpu || null, promotions: d.promotions || null,
    calib: d.calibration ? { units: d.calibration.units, rec: d.calibration.recommended && { tier: d.calibration.recommended.tier, scale: d.calibration.recommended.scale, reasons: d.calibration.recommended.reasons } } : null }; })()`;
const AW_STATE = `(() => { const A = window.__autowala; const a = A.adaptive; const st = a.governor.stats(); const i = A.gfx.renderer.info;
  return { tier: A.gfx.quality, scale: A.gfx.scale, describe: a.describe(), budgetMs: +st.budgetMs.toFixed(2), fpsCap: st.fpsCap, counts: st.counts,
    history: st.history.map((h) => h.kind + ' ' + h.from + '->' + h.to + ' @' + (h.t / 1000).toFixed(1) + 's: ' + h.reason), calls: i.render.calls, programs: i.programs ? i.programs.length : null }; })()`;

/** Performance.getMetrics as { name: value } (or null). */
async function metrics(c) {
  try {
    const r = await c.send('Performance.getMetrics');
    return Object.fromEntries(r.metrics.map((m) => [m.name, m.value]));
  } catch {
    return null;
  }
}

// ---- one machine --------------------------------------------------------------------------------------------------------------------------
async function runMachine(M, port) {
  const c = await launch({ port, w: M.w, h: M.h, gl: [...(M.soft ? SOFT_FLAGS : GPU_FLAGS), ...(injectSrc ? ['--enable-precise-memory-info'] : [])] });
  try {
    await c.viewport(M.w, M.h, M.dpr, false);
    if (M.throttle > 1) await c.send('Emulation.setCPUThrottlingRate', { rate: M.throttle });
    const pre = game === 'tiffin' ? PRE_TIFFIN(tier, cap) : PRE_AUTOWALA(tier);
    if (pre) await c.send('Page.addScriptToEvaluateOnNewDocument', { source: pre });
    const t0 = Date.now();
    if (game === 'tiffin') {
      await c.goto(`${base}/play/tiffin-centre?tcdebug=1`);
      await c.waitFor("document.querySelectorAll('.tc-menu-lvl__btn').length >= 2", 240000);
      await c.ev(`(() => { const o = [...document.querySelectorAll('.tc-menu-pace__opt')].find((b) => /${pace === 'rush' ? 'rush' : pace}/i.test(b.textContent)); o && o.click(); return true; })()`);
      await c.sleep(200);
      await c.ev(`(() => { const b = document.querySelectorAll('.tc-menu-lvl__btn'); (b[${level - 1}] || b[0]).click(); return true; })()`);
      await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 60000);
      await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
      await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug && window.__tiffin.session)', 420000);
    } else {
      await c.goto(`${base}/play/autowala`);
      await c.waitFor("!!document.querySelector('.aw-go')", 240000);
      await c.ev("document.querySelector('.aw-go').click()");
      await c.waitFor('!!(window.__autowala && window.__autowala.adaptive)', 420000);
    }
    const loadMs = Date.now() - t0;
    const tracer = args.trace ? await startTrace(c) : null;
    await c.ev(RECORDER(game, { rain, bot }));
    if (injectSrc) await c.ev(injectSrc);
    // --nohud: everything over the canvas display:none (what-if: the frame without the DOM HUD's per-frame work)
    if (args.nohud) await c.ev("(() => { document.querySelectorAll('.tc > *:not(canvas), .aw-hud').forEach((e) => { e.style.display = 'none'; }); return true; })()");
    const startState = await c.ev(game === 'tiffin' ? TF_STATE : AW_STATE);
    let ab = null;
    if (args.ab) {
      const variants = JSON.parse(fs.readFileSync(String(args.ab), 'utf8'));
      await c.send('Performance.enable').catch(() => {});
      const rounds = +(args.rounds || 3);
      const leg = +(args.leg || 5);
      await c.sleep(SETTLE * 1000);
      const per = {};
      for (let r = 0; r < rounds; r++) {
        for (const v of variants) {
          if (v.on) await c.ev(`(() => { ${v.on}; return true; })()`);
          await c.sleep(1000);
          const from = await c.ev('performance.now() - window.__ls.t0');
          const m0 = await metrics(c);
          await c.sleep(leg * 1000);
          const m1 = await metrics(c);
          const st = await c.ev(`(() => { const L = window.__ls; const to = performance.now() - L.t0; const d = []; for (let i = 1; i < L.rt.length; i++) if (L.rt[i] >= ${'${from}'} && L.rt[i] < to) d.push(L.rt[i] - L.rt[i - 1]);
            const s = d.slice().sort((a, b) => a - b); const mean = d.reduce((a, b) => a + b, 0) / Math.max(1, d.length);
            return { fps: +(1000 / mean).toFixed(1), meanMs: +mean.toFixed(2), p95: s.length ? +s[Math.floor(s.length * 0.95)].toFixed(1) : null, over33: d.filter((x) => x > 33.4).length, frames: d.length }; })()`.replace('${from}', String(from)));
          if (v.off) await c.ev(`(() => { ${v.off}; return true; })()`);
          // main-thread ms per second of the leg, by kind (Performance.getMetrics): where a CPU-bound frame goes (script, style, layout, the whole task)
          if (m0 && m1) {
            const span = (m1.Timestamp - m0.Timestamp) || leg;
            st.mainMsPerSec = Object.fromEntries(['TaskDuration', 'ScriptDuration', 'RecalcStyleDuration', 'LayoutDuration'].map((k) => [k.replace('Duration', ''), Math.round(((m1[k] - m0[k]) / span) * 1000)]));
          }
          (per[v.name] ||= []).push(st);
        }
      }
      const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
      const medMain = (a) => (a[0].mainMsPerSec ? Object.fromEntries(Object.keys(a[0].mainMsPerSec).map((k) => [k, med(a.map((x) => x.mainMsPerSec?.[k] ?? 0))])) : null);
      ab = Object.fromEntries(Object.entries(per).map(([k, a]) => [k, { fps: med(a.map((x) => x.fps)), meanMs: med(a.map((x) => x.meanMs)), p95: med(a.map((x) => x.p95)), main: medMain(a), rounds: a }]));
      ab.__extra = await c.ev('window.__lsExtra || null'); // a variant may leave data there (e.g. scene.debug.profile results)
    }
    let pics = null;
    if (args.pics && game === 'tiffin') {
      // fixed pictures of the running tier for the report: HUD hidden, each hour x render scale, the governor held
      pics = [];
      await c.sleep(SETTLE * 1000);
      await c.ev("(() => { window.__tiffin.scene.debug.gfx.holdAdaptation(1e6); document.querySelectorAll('.tc > *:not(canvas)').forEach((e) => { e.style.visibility = 'hidden'; }); return true; })()");
      for (const hour of String(args.hours || '13,19.5').split(',').map(Number)) {
        for (const sc of String(args.scales || '1').split(',').map(Number)) {
          await c.ev(`(() => { const d = window.__tiffin.scene.debug; d.setHour(${hour}); d.gfx.setScale(${sc}); return true; })()`);
          await c.sleep(2500);
          const f = path.join(String(args.pics), `${label}-${M.id}-h${String(hour).replace('.', '_')}-s${String(sc).replace('.', '_')}.jpg`);
          await c.shot(f);
          pics.push(f);
        }
      }
    }
    let profile = null;
    if (args.pics) {
      /* the pictures replaced the window */
    } else if (args.ab) {
      /* the A/B replaced the window */
    } else if (args.profile) {
      await c.sleep((SETTLE + Math.max(0, SEC / 2 - 3)) * 1000);
      profile = await c.cpuProfile(6000, 30);
      await c.sleep(Math.max(0, (SEC / 2 - 3) * 1000) + 300);
    } else await c.sleep((SETTLE + SEC) * 1000 + 300);
    const sum = await c.ev(args.ab || args.pics ? SUMMARY(0, SETTLE) : SUMMARY(SETTLE, SETTLE + SEC));
    const end = await c.ev(game === 'tiffin' ? TF_STATE : AW_STATE);
    const attrib = injectSrc ? await c.ev(`window.__fh ? window.__fh.report(${SETTLE}, ${SETTLE + SEC}) : null`) : null;
    // the first `settle` seconds after the reveal too (not in the pass / fail window, but a player sees them): frames over 100 ms only
    const attribFirst = injectSrc ? await c.ev(`window.__fh ? (() => { const r = window.__fh.report(0, ${SETTLE}, 100); return { long: r.long, programs: r.programs, totals: r.totals }; })() : null`) : null;
    const traced = tracer ? await tracer.stop() : null;
    const traceInfo = attrib && traced ? mergeTrace(attrib, traced) : traced ? { merged: false, seen: traced.seen } : null;
    let shot = null;
    if (shotDir) shot = await c.shot(path.join(shotDir, `${label}-${M.id}.jpg`));
    const w = sum.window;
    const pass = !!w && w.fps >= 30 && w.p95 <= 33.3 && w.over100 === 0;
    return {
      label, game, machine: M.id, what: M.what, viewport: `${M.w}x${M.h}@${M.dpr}`, soft: M.soft, throttle: M.throttle, tierAsked: tier || 'auto', cap, nohud: !!args.nohud, level: game === 'tiffin' ? level : null, pace, rain, bot,
      loadMs, pass, window: w, first: sum.first, live: sum.live, startTier: startState.tier, startScale: startState.scale, describe: startState.describe, calib: startState.calib, cpu: startState.cpu, promotions: end.promotions,
      endTier: end.tier, endScale: end.scale, budgetMs: end.budgetMs, fpsCap: end.fpsCap, counts: end.counts, history: end.history, calls: end.calls, programs: end.programs,
      lateProgramsAfterReveal: end.reveal ? end.reveal.count : null, latePrograms: end.reveal ? end.reveal.late : null, tierSwitches: end.tierSwitches, changes: sum.log, pageErr: sum.err, shot, profile, ab, pics, attrib, attribFirst, traceInfo,
      errors: c.logs.filter((l) => !/GL Driver|GPU stall|ReadPixels|AudioContext|api\/(config|me)|Failed to load resource|swiftshader|SwiftShader/.test(l)).slice(0, 8),
    };
  } finally {
    c.close();
  }
}

const rows = [];
const report = (row, id) => {
  rows.push(row);
  console.log(JSON.stringify({ ...row, profile: undefined, attrib: undefined, attribFirst: undefined }));
  if (row.attrib) {
    const A = row.attrib;
    console.log(`  frames over 33 ms in the window (${A.long.length}); per frame on average: render ${A.totals.renderMs} ms, update ${A.totals.preMs}, gap ${A.totals.gapMs}, GL in render ${A.totals.glInMs} / outside ${A.totals.glOutMs}; sections ${JSON.stringify(A.totals.sections)}`);
    if (row.traceInfo) console.log(`  trace: ${JSON.stringify(row.traceInfo)}`);
    for (const p of A.programs || []) console.log(`  program after the reveal @${p.t}s "${p.name}" used by ${JSON.stringify(p.users)}\n    key ${p.key.slice(0, 220)} ... ${p.key.slice(-160)}`);
    for (const L of A.long) {
      const parts = [`t ${L.t}s`, `dt ${L.dt}`, `render ${L.prevRender}`, `gap ${L.gap}`, `upd ${L.pre}`];
      if (Object.keys(L.secs).length) parts.push(`secs ${JSON.stringify(L.secs)}`);
      if (Object.keys(L.gl).length) parts.push(`gl ${JSON.stringify(L.gl)} (in ${L.glIn} / out ${L.glOut})`);
      if (L.dProgs || L.dGeo || L.dTex) parts.push(`dP ${L.dProgs} dG ${L.dGeo} dT ${L.dTex}`);
      if (L.scale) parts.push(`SCALE ${L.scale}`);
      if (L.dCust) parts.push(`cust ${L.dCust > 0 ? '+' : ''}${L.dCust}`);
      if (L.tick) parts.push(`tick ${L.tick}`);
      if (L.heapDropMB) parts.push(`heap -${L.heapDropMB} MB`);
      if (L.gc) parts.push(`GC ${L.gc} ms`);
      if (L.switching) parts.push('SWITCHING');
      parts.push(`crowd ${L.crowd}`);
      console.log('   - ' + parts.join(' | '));
      for (const g of L.bigGl) console.log(`       gl ${JSON.stringify(g)}`);
      for (const g of L.misc) console.log(`       misc ${JSON.stringify(g)}`);
      for (const f of L.loaf) console.log(`       loaf d${f.d} block${f.block} render@${f.render} style@${f.style} ${f.scripts.map((s) => `${s.type}:${s.inv} ${s.fn || ''}@${s.url}:${s.pos} ${s.d}ms forced ${s.forced}`).join(' ; ')}`);
      if (L.longTasks.length) console.log(`       longtasks ${JSON.stringify(L.longTasks)}`);
      for (const tline of L.trace || []) console.log(`       tr ${tline}`);
      if (L.marks && L.marks.length) console.log(`       marks ${L.marks.join(', ')}`);
    }
    if (A.misc.length) console.log(`  misc (slow storage writes, speech, decodes): ${JSON.stringify(A.misc.slice(0, 20))}`);
  }
  if (row.ab?.__extra) console.log(`  ab ${id} extra ${JSON.stringify(row.ab.__extra)}`);
  if (row.ab) for (const [k, v] of Object.entries(row.ab)) if (k !== '__extra') console.log(`  ab ${id} ${k.padEnd(14)} fps ${String(v.fps).padStart(6)}  mean ${String(v.meanMs).padStart(7)} ms  p95 ${String(v.p95).padStart(7)} ms   (${v.rounds.map((x) => x.fps).join(' / ')})${v.main ? `  main ms/s ${JSON.stringify(v.main)}` : ''}`);
  if (row.profile) console.log(`CPU self-time ${id}, heaviest first:\n` + row.profile.map((p) => `  ${String(p.ms).padStart(7)} ms ${String(p.pct).padStart(5)}%  ${p.fn}`).join('\n'));
  fs.appendFileSync(out, JSON.stringify({ at: new Date().toISOString(), ...row }) + '\n');
};
const one = async (id, i) => {
  const M = MACHINES[id];
  const port = basePort + (i % 2); // two ports alternate (a Chrome that is still closing holds the previous one)
  try {
    return await runMachine(M, port);
  } catch (e) {
    return { label, game, machine: id, what: M.what, error: String(e && e.message ? e.message : e) };
  } finally {
    await new Promise((r) => setTimeout(r, 1500)); // the last Chrome lets go of its port and the GPU
  }
};
if (args.hold && !args['no-lock']) {
  // --hold: ONE lock hold for every machine asked for (keep it under ~8 minutes: A, B, D take ~2-3 minutes each, C ~4)
  await withBenchLock(async () => {
    for (const [i, id] of wanted.entries()) report(await one(id, i), id);
  }, { maxWaitMs: 120 * 60 * 1000 });
} else {
  for (const [i, id] of wanted.entries()) {
    const row = args['no-lock'] ? await one(id, i) : await withBenchLock(() => one(id, i), { maxWaitMs: 120 * 60 * 1000 });
    report(row, id);
  }
}

const pad = (s, n) => String(s ?? '-').padEnd(n);
const lpad = (s, n) => String(s ?? '-').padStart(n);
console.log(`\n${label}: ${game}${game === 'tiffin' ? ` level ${level} ${pace}` : ''}${rain ? ' rain' : ''}, ${SEC} s from ${SETTLE} s after the reveal (rendered frames)`);
console.log(`${pad('M', 2)} ${pad('machine', 34)} ${lpad('fps', 6)} ${lpad('p50', 6)} ${lpad('p95', 6)} ${lpad('p99', 6)} ${lpad('max', 7)} ${lpad('>33', 5)} ${lpad('>50', 4)} ${lpad('>100', 4)}  ${pad('start->end tier@scale', 26)} ${lpad('1st fps', 7)} ${lpad('1st p95', 7)} ${lpad('cust', 5)}  verdict`);
for (const r of rows) {
  if (r.error) {
    console.log(`${pad(r.machine, 2)} ${pad(r.what, 34)} ERROR ${r.error}`);
    continue;
  }
  const w = r.window || {};
  const f = r.first || {};
  console.log(`${pad(r.machine, 2)} ${pad(r.what, 34)} ${lpad(w.fps, 6)} ${lpad(w.p50, 6)} ${lpad(w.p95, 6)} ${lpad(w.p99, 6)} ${lpad(w.maxMs, 7)} ${lpad(w.over33, 5)} ${lpad(w.over50, 4)} ${lpad(w.over100, 4)}  ${pad(`${r.startTier}@${r.startScale} -> ${r.endTier}@${r.endScale}`, 26)} ${lpad(f.fps, 7)} ${lpad(f.p95, 7)} ${lpad(r.live ? r.live.mean : '-', 5)}  ${r.pass ? 'PASS' : 'FAIL'}`);
}
process.exit(0);
