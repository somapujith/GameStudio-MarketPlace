// Tiffin Centre on a SLOW CPU: main-thread JavaScript per frame in a busy shift, with Chrome's CPU throttling (Emulation.setCPUThrottlingRate) on the
// real GPU. The 30 fps floor (docs/people/PLAN.md "HARD REQUIREMENT") on an old laptop is a main-thread budget: this script says where it goes.
//
//   node scripts/perf/cpu-floor.mjs --base http://127.0.0.1:5816 --port 9819 --tier lite --cpus 4,6 [--level 12] [--warm 12] [--seconds 12]
//        [--profile 8] [--alloc 8] [--trace 4] [--cap 0] [--probe file.js] [--callers getParameters,renderBufferDirect] [--events rain,festival] [--bot 1500] [--full 1] [--refill 3000] [--shot out.jpg] [--label x] [--json out.json] [--no-lock] [--soft]
//
// One page, one shift (practice level 12 by default: six stations, six spots, the whole operations layer), played like a busy player:
//   * the HUD stays visible (tf-probe hides it; here it is half of what is measured), the audio is unlocked (as a player's first tap does),
//   * `--events` are forced on through the engine state (`state.events`), so the scene, the audio AND the HUD all see the rain / the festival,
//   * the queue is kept full (`--full 1`: every `--refill` ms the next scheduled arrival is pulled forward when a spot is free),
//   * the engine's bot (`__tiffin.bot`) acts every `--bot` ms (cook, serve, collect, tend, prep: the HUD, the action toasts and the people all move),
//   * the governor is held (no tier or scale change while measuring) and the tier's frame cap is lifted (`loop.setMaxFps(0)`): a cap hides headroom.
// Then, for every rate in --cpus (1 = no throttle):
//   timing window (--seconds): rAF frame times, scene.debug.profile sections (ms per frame), Performance.getMetrics deltas per frame (script, task,
//     style, layout), long tasks and long animation frames (LoAF: the scripts inside a frame > 50 ms, by invoker and source function), the session ticks;
//   profile window (--profile s, 0 = off): a V8 CPU profile. Every call frame is mapped through the build's source map (build with
//     `--sourcemap --minify false`; Node's own `module.SourceMap`, no dependency) to its SOURCE FILE, so self time is reported by area (hud, audio,
//     scene:<file>, people, engine, session, three, react, gfx, ...), by function, and inclusive for the session tick and the React commit;
// and once (at the first rate) an allocation window (--alloc s, 0 = off): the sampling heap profiler with the objects already collected by GC kept
//   (includeObjectsCollectedByMajorGC/MinorGC), i.e. ALL allocation, in bytes per frame by area and by function.
// Prints one JSON line (also appended to $PERF_OUT) and a readable summary. Takes the machine-wide bench lock (lock.mjs) like the other scripts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SourceMap } from 'node:module';
import { GPU_FLAGS, SOFT_FLAGS, launch } from './cdp.mjs';
import { withBenchLock } from './lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const base = String(args.base || 'http://127.0.0.1:5816');
const port = +(args.port || 9819);
const W = +(args.w || 1536);
const H = +(args.h || 864);
const DPR = +(args.dpr || 1.25);
const tier = args.tier && args.tier !== true ? String(args.tier) : 'lite';
const level = +(args.level ?? 12);
const WARM = +(args.warm ?? 12);
const SECONDS = +(args.seconds ?? 12);
const PROFILE = +(args.profile ?? 8);
const ALLOC = +(args.alloc ?? 8);
const CALLERS = String(args.callers || 'getParameters,renderBufferDirect,getBoundingClientRect,updateMatrixWorld').split(',').filter(Boolean);
const TRACE = +(args.trace ?? 0);
const PROBE = args.probe && args.probe !== true ? fs.readFileSync(String(args.probe), 'utf8') : ''; // an extra in-page experiment, run at the last rate
const CAP = +(args.cap ?? 0); // a frame cap while measuring (0 = none): two builds at the same frame rate do the same frames per second, so thread time per frame compares
const AB = args.ab && args.ab !== true ? String(args.ab) : '';
const AB_ROUNDS = +(args.rounds ?? 8);
const AB_LEG = +(args.leg ?? 3);
const SCALE = +(args.scale ?? 0); // --scale 0.5: the render scale held while measuring (machine B's Auto run sits at min@0.5); 0 = the tier's own
const CPUS = String(args.cpus || '4').split(',').map(Number).filter((x) => x >= 1);
const EVENTS = String(args.events ?? 'rain,festival').split(',').filter(Boolean);
const BOT_MS = +(args.bot ?? 1500);
const REFILL_MS = +(args.refill ?? 3000);
const FULL = args.full === undefined ? true : String(args.full) !== '0';
const ENDLESS = !!args.endless; // --endless: the counter never runs dry (copies of real schedule entries once the shift's own run out)
const label = args.label && args.label !== true ? String(args.label) : 'cpu-floor';
const out = process.env.PERF_OUT || path.join(os.tmpdir(), 'jalebi-perf.jsonl');

// ---- source attribution ----------------------------------------------------------------------------------------------------------------------
const maps = new Map(); // url -> { map: SourceMap | null, text: string | null, lineStarts: number[] }
async function mapFor(url) {
  if (maps.has(url)) return maps.get(url);
  const rec = { map: null, text: null, lineStarts: null };
  maps.set(url, rec);
  if (!/^https?:/.test(url)) return rec;
  try {
    const r = await fetch(url + '.map');
    if (r.ok) rec.map = new SourceMap(await r.json());
  } catch {
    /* no map: the bundle name is the area */
  }
  return rec;
}
async function textFor(url) {
  const rec = await mapFor(url);
  if (rec.text === null) {
    try {
      rec.text = await (await fetch(url)).text();
    } catch {
      rec.text = '';
    }
    rec.lineStarts = [0];
    for (let i = 0; i < rec.text.length; i++) if (rec.text.charCodeAt(i) === 10) rec.lineStarts.push(i + 1);
  }
  return rec;
}
const normSrc = (s) => {
  if (!s) return '';
  let p = String(s).replace(/\\/g, '/').replace(/^webpack:\/\/|^\/@fs\//, '');
  const i = p.lastIndexOf('/node_modules/');
  if (i >= 0) return p.slice(i + 1);
  for (const root of ['src/', 'shared/', 'worker/']) {
    const j = p.lastIndexOf('/' + root);
    if (j >= 0) return p.slice(j + 1);
    if (p.startsWith(root)) return p;
  }
  return p.replace(/^(\.\.\/)+/, '');
};
/** The area a source file belongs to (the ownership map of docs/people/PLAN.md, coarse). */
export function areaOf(src) {
  if (!src) return '(native)';
  const s = src;
  const tc = s.match(/src\/games\/tiffin-centre\/(.*)$/);
  if (tc) {
    const p = tc[1];
    if (p.startsWith('ui/hud/')) return 'hud';
    if (p.startsWith('ui/')) return 'ui';
    if (p.startsWith('audio/')) return 'audio';
    if (p.startsWith('session/')) return 'session';
    if (p.startsWith('people/')) return 'people';
    if (p.startsWith('scene/')) return 'scene:' + p.slice(6).replace(/\.jsx?$/, '');
    if (p.startsWith('models/')) return 'models:' + p.slice(7).replace(/\.jsx?$/, '');
    return 'tiffin:' + p.replace(/\.jsx?$/, '');
  }
  if (s.startsWith('shared/tiffin-centre/')) return 'engine';
  if (s.startsWith('shared/')) return 'shared';
  if (s.includes('node_modules/three/')) return 'three';
  if (/node_modules\/(react|react-dom|scheduler)\//.test(s)) return 'react';
  if (s.startsWith('src/platform/gfx/')) return 'gfx';
  if (s.startsWith('src/')) return 'app';
  if (s.includes('node_modules/')) return 'lib';
  return s;
}
const posCache = new Map();
async function originAt(url, line, col) {
  const k = `${url}:${line}:${col}`;
  if (posCache.has(k)) return posCache.get(k);
  let src = '';
  let oline = line + 1;
  if (url) {
    const rec = await mapFor(url);
    if (rec.map) {
      try {
        const e = rec.map.findEntry(line, col);
        src = normSrc(e && (e.originalSource || e.fileName));
        if (e && Number.isFinite(e.originalLine)) oline = e.originalLine + 1;
      } catch {
        /* outside the map */
      }
    }
    if (!src) src = url.replace(/^.*\/(assets)\//, '$1/');
  }
  const r = { src, line: oline };
  posCache.set(k, r);
  return r;
}
const origin = async (url, line, col) => (await originAt(url, line, col)).src;

/** V8 CPU profile -> self ms by area and by function, inclusive ms by function, GC ms. */
const OWN_AREA = (a) => !!a && !/^\(|^(three|react|lib)$/.test(a);
async function summariseProfile(profile, { frames = 1, ticks = 1, top = 30, callers = [] } = {}) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  const keyOf = new Map(); // node id -> { area, fn }
  // a native call (getBoundingClientRect, a GL call, fillText ...) is charged to the area of the JS function that made it
  const order = [];
  const visit = (id) => {
    order.push(id);
    for (const c of byId.get(id).children || []) visit(c);
  };
  visit(profile.nodes[0].id);
  for (const id of order) {
    const n = byId.get(id);
    const cf = n.callFrame;
    const pseudo = !cf.url && (!cf.functionName || cf.functionName.startsWith('('));
    if (cf.url) {
      const o = await originAt(cf.url, cf.lineNumber, cf.columnNumber);
      keyOf.set(id, { area: areaOf(o.src), fn: `${cf.functionName || '(anon)'}  ${o.src}:${o.line}` });
    } else if (pseudo) keyOf.set(id, { area: cf.functionName || '(native)', fn: cf.functionName || '(native)' });
    else {
      const up = keyOf.get(parent.get(id));
      const area = up && !/^\(/.test(up.area) ? up.area : '(native)';
      keyOf.set(id, { area, fn: `${cf.functionName} <- ${up ? up.fn : '?'}` });
    }
  }
  const selfArea = new Map();
  const selfFn = new Map();
  const incl = new Map();
  const dt = profile.timeDeltas || [];
  let total = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    const d = (dt[i + 1] ?? dt[i] ?? 0) / 1000; // the delta AFTER a sample is the time it stands for
    const id = profile.samples[i];
    const k = keyOf.get(id);
    total += d;
    selfArea.set(k.area, (selfArea.get(k.area) || 0) + d);
    selfFn.set(k.fn, (selfFn.get(k.fn) || 0) + d);
    const seen = new Set();
    for (let p = id; p !== undefined; p = parent.get(p)) {
      const kk = keyOf.get(p);
      if (!kk || seen.has(kk.fn)) continue;
      seen.add(kk.fn);
      incl.set(kk.fn, (incl.get(kk.fn) || 0) + d);
    }
  }
  // who triggers a library function: for every sample with a frame named in `callers` on its stack, the nearest game-code frame ABOVE it
  const byCaller = {};
  if (callers.length) {
    for (let i = 0; i < profile.samples.length; i++) {
      const d = (dt[i + 1] ?? dt[i] ?? 0) / 1000;
      const chain = [];
      for (let p = profile.samples[i]; p !== undefined; p = parent.get(p)) chain.push(p);
      for (const name of callers) {
        const at = chain.findIndex((id) => byId.get(id).callFrame.functionName === name);
        if (at < 0) continue;
        let owner = '(none)';
        for (let j = at + 1; j < chain.length; j++) {
          const kk = keyOf.get(chain[j]);
          if (kk && OWN_AREA(kk.area)) {
            owner = kk.fn;
            break;
          }
        }
        const m = (byCaller[name] ||= new Map());
        m.set(owner, (m.get(owner) || 0) + d);
      }
    }
  }
  const per = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);
  const idle = (selfArea.get('(idle)') || 0) + (selfArea.get('(program)') || 0);
  const busy = total - idle;
  const r = (x) => +x.toFixed(3);
  return {
    totalMs: r(total),
    busyMs: r(busy),
    frames,
    ticks,
    busyPerFrame: r(busy / Math.max(1, frames)),
    gcPerFrame: r((selfArea.get('(garbage collector)') || 0) / Math.max(1, frames)),
    areaPerFrame: Object.fromEntries(per(selfArea).map(([k, v]) => [k, r(v / Math.max(1, frames))])),
    topSelf: per(selfFn).slice(0, top).map(([k, v]) => ({ fn: k, msPerFrame: r(v / Math.max(1, frames)), ms: r(v) })),
    callers: Object.fromEntries(Object.entries(byCaller).map(([k, m]) => [k, per(m).slice(0, 8).map(([f, v]) => ({ fn: f, msPerFrame: +(v / Math.max(1, frames)).toFixed(3) }))])),
    topInclusive: per(incl)
      .filter(([k]) => !/^\((root|program|idle)\)/.test(k))
      .slice(0, top * 6)
      .map(([k, v]) => ({ fn: k, msPerFrame: r(v / Math.max(1, frames)), ms: r(v) })),
  };
}

/** Sampling heap profile (all allocation) -> bytes per frame by area and by function. */
async function summariseAlloc(profile, frames, top = 25) {
  const byArea = new Map();
  const byFn = new Map();
  let total = 0;
  const walk = async (n) => {
    const cf = n.callFrame;
    const o = cf.url ? await originAt(cf.url, cf.lineNumber, cf.columnNumber) : { src: '', line: cf.lineNumber + 1 };
    const area = cf.url ? areaOf(o.src) : cf.functionName || '(native)';
    const fn = `${cf.functionName || '(anon)'}  ${o.src || ''}:${o.line}`;
    if (n.selfSize) {
      total += n.selfSize;
      byArea.set(area, (byArea.get(area) || 0) + n.selfSize);
      byFn.set(fn, (byFn.get(fn) || 0) + n.selfSize);
    }
    for (const c of n.children || []) await walk(c);
  };
  await walk(profile.head);
  const kb = (x) => +(x / 1024 / Math.max(1, frames)).toFixed(2);
  return {
    frames,
    kbPerFrame: kb(total),
    byArea: Object.fromEntries([...byArea.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, kb(v)])),
    topFn: [...byFn.entries()].sort((a, b) => b[1] - a[1]).slice(0, top).map(([k, v]) => ({ fn: k, kbPerFrame: kb(v) })),
  };
}

/** LoAF scripts -> by invoker / source function (mapped to source), total and count. */
async function summariseLoaf(entries) {
  const by = new Map();
  for (const f of entries) {
    for (const s of f.scripts || []) {
      let where = '';
      if (s.sourceURL && s.sourceCharPosition >= 0) {
        const rec = await textFor(s.sourceURL);
        let lo = 0;
        let hi = rec.lineStarts.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (rec.lineStarts[mid] <= s.sourceCharPosition) lo = mid;
          else hi = mid - 1;
        }
        const o = await originAt(s.sourceURL, lo, s.sourceCharPosition - rec.lineStarts[lo]);
        where = `${o.src}:${o.line}`;
      }
      const k = `${s.invokerType}:${s.invoker || ''} ${s.sourceFunctionName || ''} ${where}`.replace(/\s+/g, ' ').trim();
      const e = by.get(k) || { ms: 0, n: 0, layout: 0 };
      e.ms += s.duration;
      e.n++;
      e.layout += s.forcedStyleAndLayoutDuration || 0;
      by.set(k, e);
    }
  }
  return [...by.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 15).map(([k, v]) => ({ script: k, ms: Math.round(v.ms), n: v.n, forcedLayoutMs: Math.round(v.layout) }));
}

/**
 * A DevTools trace of `sec` seconds with style-invalidation tracking: per frame, how many style recalcs / layouts ran, how many elements each restyled, which
 * were FORCED from script (a layout read after a style write) and by which function, and what invalidated the styles (element, attribute / class / property,
 * and the script that did it).
 */
async function traceStyle(c, sec) {
  const events = [];
  const onData = (m) => {
    if (m.method === 'Tracing.dataCollected') for (const e of m.params.value) events.push(e);
  };
  c.on(onData);
  const done = new Promise((res) => c.on((m) => m.method === 'Tracing.tracingComplete' && res()));
  await c.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.invalidationTracking', 'blink.user_timing', 'v8.execute'], recordMode: 'recordAsMuchAsPossible' },
  });
  await c.sleep(sec * 1000);
  await c.send('Tracing.end');
  await done;
  const frames = events.filter((e) => e.name === 'BeginMainThreadFrame' || e.name === 'Animation Frame Fired' || e.name === 'FireAnimationFrame').length;
  const rafs = Math.max(1, events.filter((e) => e.name === 'BeginMainThreadFrame').length);
  const top = async (frame) => {
    const cf = frame && frame.url ? await originAt(frame.url, frame.lineNumber ?? 0, frame.columnNumber ?? 0) : null;
    return frame ? `${frame.functionName || '(anon)'} ${cf ? `${cf.src}:${cf.line}` : ''}`.trim() : '(rendering)';
  };
  const firstGameFrame = async (st) => {
    if (!Array.isArray(st) || !st.length) return '(rendering)';
    for (const f of st) {
      const o = f.url ? await originAt(f.url, f.lineNumber ?? 0, f.columnNumber ?? 0) : null;
      if (o && OWN_AREA(areaOf(o.src))) return `${f.functionName || '(anon)'} ${o.src}:${o.line}`;
    }
    return top(st[0]);
  };
  const recalcs = events.filter((e) => e.name === 'UpdateLayoutTree' && e.ph === 'X');
  const layouts = events.filter((e) => e.name === 'Layout' && e.ph === 'X');
  const sum = (a, f) => a.reduce((x, e) => x + f(e), 0);
  const byForcer = new Map();
  for (const e of [...recalcs, ...layouts]) {
    const st = e.args?.beginData?.stackTrace;
    const k = `${e.name} <- ${await firstGameFrame(st)}`;
    const v = byForcer.get(k) || { n: 0, ms: 0, elements: 0 };
    v.n++;
    v.ms += (e.dur || 0) / 1000;
    v.elements += e.args?.elementCount || 0;
    byForcer.set(k, v);
  }
  // what invalidated: element + reason (attribute, class, inline style, custom property...), and who wrote it
  const byWhy = new Map();
  for (const e of events) {
    if (!/InvalidationTracking$/.test(e.name)) continue;
    const d = e.args?.data || {};
    const what = d.changedAttribute ? `attr ${d.changedAttribute}` : d.changedClass ? `class ${d.changedClass}` : d.changedId ? 'id' : d.changedPseudo ? `pseudo ${d.changedPseudo}` : d.reason || d.extraData || '';
    const el = (d.nodeName || '').replace(/ class='([^']{0,40})[^']*'/, '.$1').replace(/ id='[^']*'/, '');
    const who = d.stackTrace ? await firstGameFrame(d.stackTrace) : '';
    const k = `${e.name.replace('InvalidationTracking', '')}: ${el} ${what} ${who}`.replace(/\s+/g, ' ').trim();
    byWhy.set(k, (byWhy.get(k) || 0) + 1);
  }
  // every complete event of the renderer's MAIN thread by name (thread ms per frame): where the frame goes besides script / style / layout (paint, pre-paint,
  // layerize, commit, hit tests ...); nested events are counted inside their parents too, so read the list, not the sum
  const mainTid = (events.find((e) => e.ph === 'M' && e.name === 'thread_name' && e.args?.name === 'CrRendererMain') || {}).tid;
  const byName = new Map();
  for (const e of events) {
    if (e.ph !== 'X' || e.tid !== mainTid) continue;
    const v = byName.get(e.name) || { n: 0, ms: 0 };
    v.n++;
    v.ms += (e.tdur ?? e.dur ?? 0) / 1000;
    byName.set(e.name, v);
  }
  const r = (x) => +x.toFixed(2);
  return {
    mainByName: [...byName.entries()].sort((x, y) => y[1].ms - x[1].ms).slice(0, 28).map(([k, v]) => ({ name: k, perFrame: r(v.n / rafs), msPerFrame: r(v.ms / rafs) })),
    seconds: sec,
    frames: rafs,
    animationFrames: frames,
    recalcPerFrame: r(recalcs.length / rafs),
    recalcMsPerFrame: r(sum(recalcs, (e) => (e.dur || 0) / 1000) / rafs),
    recalcThreadMs: r(sum(recalcs, (e) => (e.tdur ?? e.dur ?? 0) / 1000)), // thread time (tdur): what the recalcs cost the CPU, waits excluded
    recalcThreadMsEach: r(sum(recalcs, (e) => (e.tdur ?? e.dur ?? 0) / 1000) / Math.max(1, recalcs.length)),
    layoutThreadMs: r(sum(layouts, (e) => (e.tdur ?? e.dur ?? 0) / 1000)),
    elementsPerFrame: r(sum(recalcs, (e) => e.args?.elementCount || 0) / rafs),
    layoutPerFrame: r(layouts.length / rafs),
    layoutMsPerFrame: r(sum(layouts, (e) => (e.dur || 0) / 1000) / rafs),
    byForcer: [...byForcer.entries()].sort((a, b) => b[1].ms - a[1].ms).slice(0, 14).map(([k, v]) => ({ what: k, perFrame: r(v.n / rafs), msPerFrame: r(v.ms / rafs), elementsPerCall: Math.round(v.elements / Math.max(1, v.n)) })),
    // every recalc's element count and thread ms (is a recalc a fixed cost, or a cost per element?)
    recalcList: recalcs.slice(0, 400).map((e) => [e.args?.elementCount || 0, +((e.tdur ?? e.dur ?? 0) / 1000).toFixed(3)]),
    invalidations: [...byWhy.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, n]) => ({ why: k, perFrame: r(n / rafs) })),
  };
}

const metric = (m, k) => (m.metrics.find((x) => x.name === k) || { value: 0 }).value;

// ---- the page --------------------------------------------------------------------------------------------------------------------------------
const PROGRESS = JSON.stringify({ best: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [String(i + 1), { stars: 3, earned: 2000 }])) });
const SETUP = `(() => {
  const T = window.__tiffin; const s = T.session; const g = T.scene.debug.gfx;
  g.holdAdaptation(1e6);
  if (${SCALE} > 0) g.setScale(${SCALE});
  try { T.scene.debug.loop.setMaxFps(${CAP}); } catch {}
  const W = window.__cf = { lt: [], loaf: [], botErr: null, refills: 0, botActs: 0 };
  // a player's first tap unlocks the audio (Chrome runs with --autoplay-policy=no-user-gesture-required and --mute-audio: the graph runs, nothing is heard)
  let audio = false;
  try { audio = !!(T.audio && T.audio.unlock()); T.audio && T.audio.startAmbience && T.audio.startAmbience(); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) W.lt.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: false }); } catch {}
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) W.loaf.push(W.loafJson ? W.loafJson(e) : e); }).observe({ type: 'long-animation-frame', buffered: false }); } catch {}
  W.loafJson = (e) => ({ startTime: e.startTime, duration: e.duration, blockingDuration: e.blockingDuration, scripts: [...(e.scripts || [])].map((x) => ({ invoker: x.invoker, invokerType: x.invokerType, sourceURL: x.sourceURL, sourceFunctionName: x.sourceFunctionName, sourceCharPosition: x.sourceCharPosition, duration: x.duration, forcedStyleAndLayoutDuration: x.forcedStyleAndLayoutDuration })) });
  const EV = ${JSON.stringify(EVENTS)};
  const FULL = ${FULL ? 'true' : 'false'};
  const ENDLESS = ${ENDLESS ? 'true' : 'false'};
  W.busy = setInterval(() => {
    const st = s.state; if (!st || s.status !== 'playing') return;
    if (Array.isArray(st.events)) for (const id of EV) if (!st.events.some((e) => e.id === id)) st.events.push({ id, until: 1e9 });
    if (ENDLESS && Array.isArray(st.schedule)) {
      // --endless: remember real schedule entries; once the shift's schedule has run dry (the refill pulls arrivals forward), queue a copy of one
      W.saved = W.saved || [];
      for (const e of st.schedule) if (W.saved.length < 16 && !W.saved.includes(e)) W.saved.push(e);
      if (!st.schedule.length && W.saved.length && st.tick < st.shiftTicks - 5) { st.schedule.push({ ...JSON.parse(JSON.stringify(W.saved[W.refills % W.saved.length])), at: st.tick + 1 }); st.nextArrival = st.tick + 1; }
    }
    if (FULL && Array.isArray(st.schedule) && st.schedule.length) {
      const active = st.customers.filter((c) => c.st !== 'left').length;
      if (active < st.cfg.spots && st.schedule[0].at > st.tick) { st.schedule[0].at = st.tick; st.nextArrival = st.tick; W.refills++; }
    }
  }, ${REFILL_MS});
  ${BOT_MS > 0 ? `W.bot = setInterval(() => { try { const st = s.state; if (!st || s.status !== 'playing' || !T.bot) return; const a = T.bot(st, s.meId); if (a && s.dispatch(a) !== false) W.botActs++; } catch (e) { W.botErr = String(e); } }, ${BOT_MS});` : ''}
  return { tier: g.quality, scale: g.scale, cap: g.cfg.fpsCap || 0, audio };
})()`;
const WINDOW = (sec) => `(async () => {
  const T = window.__tiffin; const s = T.session; const W = window.__cf;
  const n = Math.ceil(${sec} * 400) + 16; const dts = new Float64Array(n); const tk = new Uint8Array(n); let k = 0;
  const t0 = performance.now(); let last = t0; let tick = s.state ? s.state.tick : 0; const tick0 = tick;
  const lt0 = W.lt.length; const lf0 = W.loaf.length;
  T.scene.debug.profile.start();
  await new Promise((res) => { const f = (now) => { if (k < n) { dts[k] = now - last; const tt = s.state ? s.state.tick : tick; tk[k] = tt !== tick ? 1 : 0; tick = tt; k++; } last = now; if (now - t0 < ${sec} * 1000) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  const prof = T.scene.debug.profile.stop();
  const a = Array.from(dts.subarray(1, k)); const ticked = Array.from(tk.subarray(1, k));
  const sorted = a.slice().sort((x, y) => x - y); const q = (p) => +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(2);
  const mean = a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const tickD = a.filter((_, i) => ticked[i]); const after = a.filter((_, i) => i > 0 && ticked[i - 1]); const other = a.filter((_, i) => !ticked[i] && !(i > 0 && ticked[i - 1]));
  const avg = (v) => +(v.reduce((x, y) => x + y, 0) / Math.max(1, v.length)).toFixed(2);
  const st = s.state;
  return {
    frames: a.length, fps: +(1000 / mean).toFixed(1), meanMs: +mean.toFixed(2), p50: q(0.5), p95: q(0.95), p99: q(0.99), maxMs: +sorted[sorted.length - 1].toFixed(1),
    over33: a.filter((d) => d > 33.4).length, over50: a.filter((d) => d > 50).length, over100: a.filter((d) => d > 100).length,
    ticks: (st ? st.tick : tick0) - tick0, tickFrameMs: avg(tickD), afterTickMs: avg(after), otherFrameMs: avg(other),
    sections: prof && prof.ms, sectionFrames: prof && prof.frames,
    longTasks: W.lt.slice(lt0).map((x) => Math.round(x[1])), loaf: W.loaf.slice(lf0).map((e) => (e.scripts ? e : W.loafJson(e))),
    state: st && { tick: st.tick, customers: st.customers.filter((c) => c.st !== 'left').length, spots: st.cfg.spots, events: (st.events || []).map((e) => e.id), status: s.status, money: st.money },
    botActs: W.botActs, refills: W.refills, botErr: W.botErr, tier: T.scene.debug.gfx.quality, scale: T.scene.debug.gfx.scale,
  };
})()`;
const COUNT = (sec) => `(async () => { let n = 0; const t0 = performance.now(); await new Promise((res) => { const f = (now) => { n++; if (now - t0 < ${sec} * 1000) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); }); return n; })()`;

async function run() {
  const c = await launch({ port, w: W, h: H, gl: args.soft ? SOFT_FLAGS : GPU_FLAGS });
  try {
    await c.viewport(W, H, DPR, false);
    await c.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { localStorage.setItem('jalebi.tutorial.v1.tiffin-centre', '1'); localStorage.setItem('jalebi.progress.v1.tiffin-centre', ${JSON.stringify(PROGRESS)}); for (const k of Object.keys(localStorage)) if (k.startsWith('jalebi.gfx')) localStorage.removeItem(k); } catch {}`,
    });
    const t0 = Date.now();
    await c.goto(`${base}/play/tiffin-centre?tcdebug=1`);
    await c.waitFor("!!document.querySelector('.tc-menu-lvl__btn')", 90000);
    await c.ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === '${tier.toLowerCase()}')?.click(); true`);
    await c.sleep(300);
    const picked = await c.ev(`(() => { const b = document.querySelector('[aria-describedby="tc-lvl-${level}-d"]') || document.querySelectorAll('.tc-menu-lvl__btn')[${level - 1}]; if (!b || b.getAttribute('aria-disabled')) return false; b.click(); return true; })()`);
    if (!picked) throw new Error(`level ${level} is not open on the start screen`);
    await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 30000);
    await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
    await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug && window.__tiffin.session && window.__tiffin.session.status === "playing")', 240000);
    const loadMs = Date.now() - t0;
    await c.sleep(1500); // the bot handle arrives with the engine chunk
    const setup = await c.ev(SETUP);
    await c.sleep(WARM * 1000);
    await c.send('Performance.enable', { timeDomain: 'threadTicks' }).catch(() => c.send('Performance.enable'));
    const rows = [];
    let alloc = null;
    for (const rate of CPUS) {
      await c.send('Emulation.setCPUThrottlingRate', { rate });
      await c.sleep(2500);
      const m0 = await c.send('Performance.getMetrics');
      const w = await c.ev(WINDOW(SECONDS));
      const m1 = await c.send('Performance.getMetrics');
      const d = (k) => +((metric(m1, k) - metric(m0, k)) * 1000 / Math.max(1, w.frames)).toFixed(2);
      const row = {
        cpu: rate, ...w,
        perFrame: { taskMs: d('TaskDuration'), scriptMs: d('ScriptDuration'), styleMs: d('RecalcStyleDuration'), layoutMs: d('LayoutDuration'), styleCount: +((metric(m1, 'RecalcStyleCount') - metric(m0, 'RecalcStyleCount')) / Math.max(1, w.frames)).toFixed(2), layoutCount: +((metric(m1, 'LayoutCount') - metric(m0, 'LayoutCount')) / Math.max(1, w.frames)).toFixed(2) },
        // thread time (timeDomain threadTicks: CPU time of the main thread, UNthrottled, not counting the time it waits for a busy machine) per second of wall time
        perSecond: Object.fromEntries(['TaskDuration', 'ScriptDuration', 'RecalcStyleDuration', 'LayoutDuration'].map((k) => [k.replace('Duration', '').replace('RecalcStyle', 'style').toLowerCase() + 'Ms', +(((metric(m1, k) - metric(m0, k)) * 1000) / SECONDS).toFixed(1)])),
        heapMB: +(metric(m1, 'JSHeapUsedSize') / 1048576).toFixed(1), nodes: metric(m1, 'Nodes'), listeners: metric(m1, 'JSEventListeners'),
      };
      row.loafTop = await summariseLoaf(w.loaf);
      row.loafCount = w.loaf.length;
      delete row.loaf;
      if (PROFILE > 0) {
        await c.send('Profiler.enable');
        await c.send('Profiler.setSamplingInterval', { interval: 250 });
        const tk0 = await c.ev('window.__tiffin.session.state ? window.__tiffin.session.state.tick : 0');
        await c.send('Profiler.start');
        const frames = await c.ev(COUNT(PROFILE));
        const { profile } = await c.send('Profiler.stop');
        const tk1 = await c.ev('window.__tiffin.session.state ? window.__tiffin.session.state.tick : 0');
        row.profile = await summariseProfile(profile, { frames, ticks: tk1 - tk0, callers: CALLERS });
      }
      if (ALLOC > 0 && !alloc) {
        await c.send('HeapProfiler.enable');
        await c.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
        const frames = await c.ev(COUNT(ALLOC));
        const { profile } = await c.send('HeapProfiler.stopSampling');
        alloc = { cpu: rate, ...(await summariseAlloc(profile, frames)) };
      }
      rows.push(row);
    }
    // --ab variants.json [--rounds 8] [--leg 3]: an interleaved A/B in this busy page at the last CPU rate. Each variant { name, on?, off? } (page JS) runs for
    // `leg` s per round (after 0.5 s to settle); per leg the frames and the main thread's THREAD time per frame (task / script / style / layout: unthrottled CPU
    // time, insensitive to a busy machine) and the live customers; the median per variant is printed. Short legs over many rounds average the shift's phases.
    let ab = null;
    if (AB) {
      const variants = JSON.parse(fs.readFileSync(AB, 'utf8'));
      const per = {};
      for (let r = 0; r < AB_ROUNDS; r++) {
        for (const v of variants) {
          if (v.on) await c.ev(`(() => { ${v.on}; return true; })()`);
          await c.sleep(500);
          const m0 = await c.send('Performance.getMetrics');
          const frames = await c.ev(COUNT(AB_LEG));
          const m1 = await c.send('Performance.getMetrics');
          const cust = await c.ev("(() => { const st = window.__tiffin.session.state; return st ? st.customers.filter((x) => x.st !== 'left').length : -1; })()");
          if (v.off) await c.ev(`(() => { ${v.off}; return true; })()`);
          const d = (k) => +(((metric(m1, k) - metric(m0, k)) * 1000) / Math.max(1, frames)).toFixed(2);
          (per[v.name] ||= []).push({ frames, fps: +(frames / AB_LEG).toFixed(1), task: d('TaskDuration'), script: d('ScriptDuration'), style: d('RecalcStyleDuration'), layout: d('LayoutDuration'), cust });
        }
      }
      const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
      ab = Object.fromEntries(Object.entries(per).map(([k, a]) => [k, { fps: med(a.map((x) => x.fps)), task: med(a.map((x) => x.task)), script: med(a.map((x) => x.script)), style: med(a.map((x) => x.style)), layout: med(a.map((x) => x.layout)), cust: med(a.map((x) => x.cust)), legs: a }]));
    }
    let trace = null;
    if (TRACE > 0) trace = await traceStyle(c, TRACE);
    let probe = null;
    if (PROBE) {
      // the body of an async function with `T` (window.__tiffin), `gfx`, `sleep(ms)`, `frame()` (the next rAF) in scope; still throttled
      probe = await c.ev(`(async () => { const T = window.__tiffin; const gfx = T.scene.debug.gfx; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const frame = () => new Promise((r) => requestAnimationFrame(() => r(performance.now()))); ${PROBE}\n })()`);
    }
    await c.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    if (args.shot) await c.shot(String(args.shot));
    return { label, viewport: `${W}x${H}@${DPR}`, tierAsked: tier, level, events: EVENTS, loadMs, setup, rows, alloc, ab, trace, probe, errors: c.logs.filter((l) => !/GL Driver|GPU stall|ReadPixels|AudioContext|api\/(config|me)|Failed to load resource/.test(l)).slice(0, 8) };
  } finally {
    c.close();
  }
}

const res = args['no-lock'] ? await run() : await withBenchLock(run, { maxWaitMs: 90 * 60 * 1000 });
fs.appendFileSync(out, JSON.stringify({ at: new Date().toISOString(), ...res }) + '\n');
if (args.json) fs.writeFileSync(String(args.json), JSON.stringify(res, null, 1));
const NL = '\n';
const lines = [`${res.label}  tier ${res.rows[0]?.tier} scale ${res.rows[0]?.scale}  level ${res.level}  events ${res.events.join('+')}  load ${res.loadMs} ms`];
for (const r of res.rows) {
  lines.push(`-- cpu x${r.cpu}: ${r.frames} frames, ${r.fps} fps, mean ${r.meanMs} p50 ${r.p50} p95 ${r.p95} p99 ${r.p99} max ${r.maxMs} ms; >33 ${r.over33} >50 ${r.over50} >100 ${r.over100}; ticks ${r.ticks} (tick frame ${r.tickFrameMs}, next ${r.afterTickMs}, other ${r.otherFrameMs} ms)`);
  lines.push(`   thread ms per second (unthrottled CPU): ${Object.entries(r.perSecond).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  lines.push(`   per frame: task ${r.perFrame.taskMs} script ${r.perFrame.scriptMs} style ${r.perFrame.styleMs} (${r.perFrame.styleCount}x) layout ${r.perFrame.layoutMs} (${r.perFrame.layoutCount}x) ms; heap ${r.heapMB} MB, nodes ${r.nodes}`);
  lines.push(`   scene sections (ms/frame): ${Object.entries(r.sections || {}).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  lines.push(`   long tasks ${r.longTasks.length} (${r.longTasks.filter((x) => x > 50).length} > 50 ms, worst ${Math.max(0, ...r.longTasks)} ms); LoAF ${r.loafCount}; state ${JSON.stringify(r.state)}; bot ${r.botActs} refills ${r.refills}${r.botErr ? ' botErr ' + r.botErr : ''}`);
  for (const l of r.loafTop.slice(0, 8)) lines.push(`     loaf ${String(l.ms).padStart(6)} ms x${l.n}${l.forcedLayoutMs ? ` (forced layout ${l.forcedLayoutMs})` : ''}  ${l.script}`);
  if (r.profile) {
    const p = r.profile;
    lines.push(`   profile: busy ${p.busyPerFrame} ms/frame (GC ${p.gcPerFrame}), ${p.frames} frames, ${p.ticks} ticks`);
    lines.push('   by area (ms/frame): ' + Object.entries(p.areaPerFrame).filter(([k]) => !/^\((idle|program)\)$/.test(k)).slice(0, 22).map(([k, v]) => `${k} ${v}`).join(', '));
    for (const x of p.topSelf.slice(0, 22)) lines.push(`     self ${String(x.msPerFrame).padStart(7)}  ${x.fn}`);
    for (const [k, v] of Object.entries(p.callers || {})) lines.push(`   callers of ${k}: ` + v.slice(0, 5).map((x) => `${x.fn} ${x.msPerFrame}`).join(' | '));
  }
}
if (res.alloc) {
  lines.push(`-- allocation (cpu x${res.alloc.cpu}): ${res.alloc.kbPerFrame} kB/frame over ${res.alloc.frames} frames`);
  lines.push('   by area (kB/frame): ' + Object.entries(res.alloc.byArea).slice(0, 16).map(([k, v]) => `${k} ${v}`).join(', '));
  for (const x of res.alloc.topFn.slice(0, 18)) lines.push(`     ${String(x.kbPerFrame).padStart(7)} kB  ${x.fn}`);
}
if (res.trace) {
  const t = res.trace;
  lines.push(`-- style trace (${t.seconds} s): ${t.recalcPerFrame} recalcs, ${t.recalcMsPerFrame} ms wall / ${t.recalcThreadMs} ms thread (${t.recalcThreadMsEach} ms each), ${t.elementsPerFrame} elements; ${t.layoutPerFrame} layouts, ${t.layoutMsPerFrame} ms wall / ${t.layoutThreadMs} ms thread`);
  for (const x of t.byForcer) lines.push(`     ${String(x.msPerFrame).padStart(6)} ms ${String(x.perFrame).padStart(5)}x ${String(x.elementsPerCall).padStart(5)} el  ${x.what}`);
  for (const x of t.invalidations.slice(0, 24)) lines.push(`     inval ${String(x.perFrame).padStart(6)}/frame  ${x.why}`);
  for (const x of t.mainByName || []) lines.push(`     main ${String(x.msPerFrame).padStart(7)} ms ${String(x.perFrame).padStart(6)}x  ${x.name}`);
}
if (res.ab) {
  lines.push(`-- A/B (cpu x${res.rows[res.rows.length - 1]?.cpu}, medians of ${AB_ROUNDS} legs of ${AB_LEG} s; thread ms per frame, unthrottled)`);
  for (const [k, v] of Object.entries(res.ab)) lines.push(`   ${k.padEnd(16)} fps ${String(v.fps).padStart(5)}  task ${String(v.task).padStart(6)}  script ${String(v.script).padStart(6)}  style ${String(v.style).padStart(5)}  layout ${String(v.layout).padStart(5)}  cust ${v.cust}   (task ${v.legs.map((x) => x.task).join(' / ')})`);
}
if (res.probe) lines.push('-- probe: ' + JSON.stringify(res.probe));
if (res.errors.length) lines.push('errors: ' + res.errors.join(' | '));
console.log(lines.join(NL));
process.exit(0);
