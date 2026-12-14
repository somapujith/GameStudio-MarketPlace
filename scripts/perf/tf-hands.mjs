// First-person hands proof (docs/people/hands.md): frame strips, wrist-speed traces and the viewmodel's CPU per frame, before / after, in ONE
// page of the real game. "before" is the old viewmodel (a copy of it served by the dev server, `--before`), swapped into the live sync layer
// in place of the current one: same scene, same camera, same events, only the hands differ.
//
//   node scripts/perf/tf-hands.mjs --base http://127.0.0.1:5812 --port 9812 --cmd strip|trace|cpu|all [--out docs/people/hands] [--throttle 4]
//        [--before /src/games/tiffin-centre/models/viewmodel.before.js] [--soft] [--no-lock] [--tier medium]
//
// strip  the loop is stopped and the scene stepped at exactly 1/30 s: a picture of the hands every frame of a tawa cook (oil, pour, spread),
//        a flip + take and a serve, before and after -> <out>/strip-<action>.jpg
// trace  the real frame loop (rAF): the same actions again and again, the wrists' camera-space positions every frame -> <out>/trace[-cpuN].json
// cpu    the trace's timing: performance.now() around vm.update, mean / p95 per frame, before and after interleaved (--throttle 4: the CPU
//        throttled through Emulation.setCPUThrottlingRate, an old dual-core laptop)
// Takes the machine-wide bench lock (lock.mjs) unless --no-lock.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { GPU_FLAGS, SOFT_FLAGS, launch } from './cdp.mjs';
import { withBenchLock } from './lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const base = args.base || 'http://127.0.0.1:5812';
const port = +(args.port || 9812);
const W = +(args.w || 1280);
const H = +(args.h || 720);
const out = String(args.out || 'docs/people/hands');
const cmd = String(args.cmd || 'all');
const tier = args.tier && args.tier !== true ? String(args.tier) : 'medium';
const throttle = +(args.throttle || 1);
const before = String(args.before || '/src/games/tiffin-centre/models/viewmodel.before.js');

// in-page kit: swap the hands, fire the work events of the local cook, record the wrists
const KIT = `(() => {
  const T = window.__tiffin; const scene = T.scene; const sync = scene.debug.sync; const cam = scene.debug.camera; const me = T.session.meId;
  const cur = sync.viewmodel;
  const KEYS = ['setAction', 'setHands', 'setLookDelta', 'update'];
  const impl = { after: Object.fromEntries(KEYS.map((k) => [k, cur[k]])) };
  impl.after.group = cur.group;
  let active = 'after';
  const times = [];
  const wrap = (fn) => (dt, t) => { const a = performance.now(); fn(dt, t); times.push(performance.now() - a); };
  // 'before' = the old viewmodel; 'after' = the current one with the procedural hands; 'real' = the current one with the real hands (phase 2)
  const use = async (name) => {
    const base = name === 'before' ? 'before' : 'after';
    if (!impl[base]) {
      const m = await import(${JSON.stringify(before)});
      const old = m.buildViewmodel();
      old.warmTools?.();
      impl[base] = Object.fromEntries(KEYS.map((k) => [k, old[k]]));
      impl[base].group = old.group;
    }
    cam.remove(impl[active].group);
    cam.add(impl[base].group);
    impl[base].group.visible = true;
    for (const k of KEYS) cur[k] = impl[base][k];
    cur.update = wrap(impl[base].update);
    if (base === 'after') cur.setRealHands?.(name === 'real');
    active = base;
  };
  const variants = cur.realHands && cur.realHands.loaded ? ['before', 'after', 'real'] : ['before', 'after'];
  cur.update = wrap(impl.after.update);
  const ev = (type, extra) => ({ type, by: me, ...extra });
  const EV = {
    cook: [ev('cook-start', { station: 'tawa1', slot: 0, dish: 'dosa' })],
    flip: [ev('take', { station: 'tawa1', slot: 0, dish: 'dosa' })],
    serve: [ev('serve', { customer: 'proof' })],
    chai: [ev('cook-start', { station: 'chai1', slot: 0, dish: 'irani_chai' })],
    kadai: [ev('cook-start', { station: 'kadai1', slot: 0, dish: 'punugulu' })],
  };
  const fire = (name) => {
    if (name === 'serve') cur.setHands([{ dish: 'masala_dosa', q: 'good' }]);
    sync.handleEvents(EV[name]);
  };
  const wrist = () => {
    const g = impl[active].group;
    g.updateWorldMatrix(true, true);
    const r = {};
    for (const s of ['R', 'L']) {
      const h = g.getObjectByName('hand-' + s);
      const v = h.getWorldPosition(h.position.clone());
      cam.worldToLocal(v);
      r[s] = [+v.x.toFixed(5), +v.y.toFixed(5), +v.z.toFixed(5)];
    }
    return r;
  };
  return { scene, sync, cur, use, fire, wrist, times, variants, get active() { return active; } };
})()`;

async function boot(c) {
  await c.viewport(W, H, 1, false);
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('jalebi.tutorial.v1.tiffin-centre', '1'); } catch {}" });
  await c.goto(`${base}/play/tiffin-centre?tcdebug=1`);
  await c.waitFor("!!document.querySelector('.tc-menu-lvl__btn')", 120000);
  await c.ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === '${tier}')?.click(); true`);
  await c.sleep(300);
  await c.ev("document.querySelector('.tc-menu-lvl__btn').click(); true");
  await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 60000);
  await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
  await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug && window.__tiffin.scene.debug.sync.viewmodel)', 240000);
  await c.sleep(4000);
  await c.ev("document.querySelectorAll('.tc > *:not(canvas)').forEach((e) => { e.style.visibility = 'hidden'; }); true");
  // stand at the tawa, a fixed look, full resolution
  await c.ev("(() => { const T = window.__tiffin; T.session.dispatch({ type: 'move', to: 'tawa1' }); const g = T.scene.debug.gfx; g.holdAdaptation(1e6); g.setScale(1); return true; })()");
  await c.sleep(2500);
  await c.ev(`window.__hk = ${KIT}; true`);
}

const ALL_ACTIONS = { cook: 26, flip: 22, serve: 20 }; // frames of 1/30 s to show (the sequence plus the settle)
const ACTIONS = args.actions && args.actions !== true ? Object.fromEntries(String(args.actions).split(',').map((a) => [a, ALL_ACTIONS[a]])) : ALL_ACTIONS;

async function strip(c) {
  const tmp = fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'tf-hands-'));
  // the shift is paused (a slow software render would otherwise run it out and the results card would cover the stall), the loop stopped
  await c.ev('(() => { window.__tiffin.session.pause?.(); window.__hk.scene.stop(); return true; })()');
  const hide = "document.querySelectorAll('.tc > *:not(canvas)').forEach((e) => { e.style.visibility = 'hidden'; }); true";
  const clip = { x: Math.round(W * 0.1), y: Math.round(H * 0.32), width: Math.round(W * 0.8), height: Math.round(H * 0.68), scale: 0.5 };
  const files = {};
  const variants = await c.ev('window.__hk.variants');
  for (const [act, n] of Object.entries(ACTIONS)) {
    for (const variant of variants) {
      await c.ev(`window.__hk.use('${variant}').then(() => true)`);
      await c.ev(hide);
      await c.ev('(() => { for (let i = 0; i < 45; i++) window.__hk.scene.debug.step(1 / 30); return true; })()');
      await c.ev(`(() => { window.__hk.fire('${act}'); if ('${act}' === 'serve') { window.__hk.scene.debug.step(1 / 30); window.__hk.cur.setHands([]); } return true; })()`);
      for (let i = 0; i < n; i++) {
        await c.ev('(() => { window.__hk.scene.debug.step(1 / 30); return true; })()');
        const r = await c.send('Page.captureScreenshot', { format: 'jpeg', quality: 80, clip });
        const f = path.join(tmp, `${variant}-${act}-${String(i).padStart(2, '0')}.jpg`);
        fs.writeFileSync(f, Buffer.from(r.data, 'base64'));
        (files[`${variant}-${act}`] ||= []).push(f);
      }
    }
  }
  await c.ev('window.__hk.use("after").then(() => { window.__tiffin.session.resume?.(); window.__hk.scene.start(); return true; })');
  // per action: an animated side-by-side (before | after) at real time (1/30 s a frame) and 4x slower, and a contact sheet of every frame
  const made = [];
  const fw = Math.round(clip.width * clip.scale);
  const fh = Math.round(clip.height * clip.scale);
  const bar = 28;
  const label = (w, text) => Buffer.from(`<svg width="${w}" height="${bar}"><rect width="100%" height="100%" fill="#111"/><text x="10" y="19" font-family="Segoe UI, Arial" font-size="16" fill="#fff">${text}</text></svg>`);
  for (const act of Object.keys(ACTIONS)) {
    const pairs = [];
    for (let i = 0; i < ACTIONS[act]; i++) {
      const comps = [];
      variants.forEach((v, k) => {
        comps.push({ input: label(fw, `${v === 'real' ? 'AFTER, REAL HANDS' : v.toUpperCase()}  ${act}  frame ${i + 1} (1/30 s)`), left: k * (fw + 6), top: 0 });
        comps.push({ input: files[`${v}-${act}`][i], left: k * (fw + 6), top: bar });
      });
      pairs.push(await sharp({ create: { width: variants.length * (fw + 6) - 6, height: fh + bar, channels: 3, background: '#222' } }).composite(comps).png().toBuffer());
    }
    for (const [suffix, delay] of [['', 33], ['-slow', 133]]) {
      const file = path.join(out, `hands-${act}${suffix}.webp`);
      const hold = Array(pairs.length).fill(delay);
      hold[hold.length - 1] = 900; // a beat at the end before it loops
      await sharp(pairs, { join: { animated: true } }).webp({ quality: 70, delay: hold, loop: 0 }).toFile(file);
      made.push(file);
    }
    // contact sheet: 8 frames a row, before on top, after below
    const cols = 8;
    const tw = 300;
    const th = Math.round((fh * tw) / fw);
    const rowsPer = Math.ceil(ACTIONS[act] / cols);
    const Wd = cols * tw;
    const comps = [];
    let y = 0;
    for (const variant of variants) {
      comps.push({ input: label(Wd, `${variant === 'real' ? 'AFTER, REAL HANDS' : variant.toUpperCase()}  ${act}: every frame at 1/30 s, left to right, top to bottom`), left: 0, top: y });
      y += bar;
      for (let i = 0; i < files[`${variant}-${act}`].length; i++) {
        comps.push({ input: await sharp(files[`${variant}-${act}`][i]).resize(tw, th).toBuffer(), left: (i % cols) * tw, top: y + Math.floor(i / cols) * th });
      }
      y += rowsPer * th;
    }
    const file = path.join(out, `strip-${act}.jpg`);
    await sharp({ create: { width: Wd, height: y, channels: 3, background: '#222' } }).composite(comps).jpeg({ quality: 70 }).toFile(file);
    made.push(file);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  return made;
}

/** The real loop: rounds of [cook, flip, serve, chai] per variant, before / after interleaved; wrists and vm.update time every frame. */
async function trace(c, label) {
  if (throttle > 1) await c.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  const variants = await c.ev('window.__hk.variants');
  const res = { cpu: {} };
  for (const v of variants) {
    res[v] = [];
    res.cpu[v] = [];
  }
  for (let round = 0; round < 4; round++) {
    const order = variants.slice(round % variants.length).concat(variants.slice(0, round % variants.length));
    for (const variant of order) {
      await c.ev(`window.__hk.use('${variant}').then(() => true)`);
      await c.sleep(600);
      const r = await c.ev(`(async () => {
        const hk = window.__hk; hk.times.length = 0;
        const rec = []; const t0 = performance.now(); let last = t0; let next = 0; const order = ['cook', 'flip', 'serve', 'chai'];
        await new Promise((done) => {
          const f = (now) => {
            const t = (now - t0) / 1000;
            if (next < order.length && t >= 0.3 + next * 1.4) { hk.fire(order[next]); if (order[next] === 'serve') setTimeout(() => hk.cur.setHands([]), 0); next++; }
            rec.push({ t: +t.toFixed(4), dt: +((now - last) / 1000).toFixed(4), ...hk.wrist() });
            last = now;
            if (t < 6) requestAnimationFrame(f); else done();
          };
          requestAnimationFrame(f);
        });
        return { rec, times: hk.times.slice() };
      })()`);
      if (round < 2) res[variant].push(r.rec);
      res.cpu[variant].push(...r.times);
    }
  }
  if (throttle > 1) await c.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const stat = (a) => {
    const s = a.slice().sort((x, y) => x - y);
    return { frames: s.length, mean: +(s.reduce((x, y) => x + y, 0) / Math.max(1, s.length)).toFixed(4), p50: +s[s.length >> 1].toFixed(4), p95: +s[Math.floor(s.length * 0.95)].toFixed(4), max: +s[s.length - 1].toFixed(3) };
  };
  const summary = { throttle };
  for (const v of variants) summary[v] = stat(res.cpu[v]);
  const file = path.join(out, `trace${label}.json`);
  const rec = {};
  for (const v of variants) rec[v] = res[v];
  fs.writeFileSync(file, JSON.stringify({ summary, ...rec }));
  return { file, summary };
}

/** An SVG chart of wrist speed (m/s) over time for before / after series of [t, v]. */
function speedSvg(series, { title, tmax, marks = [] }) {
  const Wd = 1200;
  const Hd = 440;
  const L = 60;
  const B = 40;
  const vmax = 12;
  const X = (t) => L + (t / tmax) * (Wd - L - 20);
  const Y = (v) => Hd - B - (Math.min(v, vmax) / vmax) * (Hd - B - 30);
  const line = (s, col) => `<polyline fill="none" stroke="${col}" stroke-width="1.6" points="${s.map(([t, v]) => `${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}"/>`;
  const mk = marks.map(([t, n]) => `<line x1="${X(t)}" x2="${X(t)}" y1="30" y2="${Hd - B}" stroke="#999" stroke-dasharray="3 4"/><text x="${X(t) + 4}" y="44" font-size="13" fill="#555">${n}</text>`).join('');
  const yt = [0, 2, 4, 6, 8, 10, 12].map((v) => `<line x1="${L}" x2="${Wd - 20}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eee"/><text x="${L - 8}" y="${Y(v) + 4}" font-size="12" text-anchor="end" fill="#555">${v}${v === 12 ? '+' : ''}</text>`).join('');
  const xt = [];
  for (let t = 0; t <= tmax + 1e-9; t += 1) xt.push(`<text x="${X(t)}" y="${Hd - B + 18}" font-size="12" text-anchor="middle" fill="#555">${t} s</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Wd}" height="${Hd}" font-family="Segoe UI, Arial"><rect width="100%" height="100%" fill="#fff"/>${yt}${xt.join('')}${mk}
<line x1="${L}" x2="${Wd - 20}" y1="${Y(3.5)}" y2="${Y(3.5)}" stroke="#7a5" stroke-dasharray="6 4"/><text x="${Wd - 24}" y="${Y(3.5) - 5}" font-size="12" text-anchor="end" fill="#7a5">3.5 m/s: the fastest legitimate wrist move (test limit)</text>
${line(series.before, '#d9480f')}${line(series.after, '#0b7285')}${series.real ? line(series.real, '#5f3dc4') : ''}
<text x="${L}" y="20" font-size="15" fill="#222">${title}</text>
<rect x="${Wd - 300}" y="58" width="14" height="4" fill="#d9480f"/><text x="${Wd - 280}" y="64" font-size="13">before (old viewmodel)</text>
<rect x="${Wd - 300}" y="78" width="14" height="4" fill="#0b7285"/><text x="${Wd - 280}" y="84" font-size="13">after</text>${series.real ? `<rect x="${Wd - 300}" y="98" width="14" height="4" fill="#5f3dc4"/><text x="${Wd - 280}" y="104" font-size="13">after, real hands (phase 2)</text>` : ''}
<text x="14" y="${Hd / 2}" font-size="12" fill="#555" transform="rotate(-90 14 ${Hd / 2})" text-anchor="middle">m/s (clipped at 12)</text></svg>`;
}

/** <out>/speed.svg and a markdown table from <out>/trace.json: the right wrist's speed every frame of the real loop, before and after. */
function plot() {
  const made = {};
  const hz = path.join(out, 'motion.json');
  if (fs.existsSync(hz)) {
    // the node harness (viewmodel.motion.test.js, VM_METRICS): random frames of 6-50 ms, cook, flip + take, serve
    const m = JSON.parse(fs.readFileSync(hz, 'utf8'));
    const sp = (rec) => rec.slice(1).map((b, i) => {
      const a = rec[i];
      return [b.t, Math.max(...['R', 'L'].map((k) => Math.hypot(b[k][0] - a[k][0], b[k][1] - a[k][1], b[k][2] - a[k][2]) / b.dt))];
    });
    const series = { before: sp(m.before.trace), after: sp(m.after.trace) };
    const tmax = Math.ceil(Math.max(...series.after.map((x) => x[0])));
    fs.writeFileSync(path.join(out, 'speed-harness.svg'), speedSvg(series, { title: 'Wrist speed (m/s, the faster hand), node harness, random frames of 6-50 ms: tawa cook, flip + take, serve', tmax, marks: [[0.4, 'cook'], [1.14, 'flip + take'], [2.4, 'serve']] }));
    made.harness = path.join(out, 'speed-harness.svg');
  }
  if (!fs.existsSync(path.join(out, 'trace.json'))) return made;
  const tr = JSON.parse(fs.readFileSync(path.join(out, 'trace.json'), 'utf8'));
  const speeds = (rec) => {
    const s = [];
    for (let i = 1; i < rec.length; i++) {
      const a = rec[i - 1];
      const b = rec[i];
      const dt = Math.max(1e-4, b.t - a.t);
      const v = Math.max(...['R', 'L'].map((k) => Math.hypot(b[k][0] - a[k][0], b[k][1] - a[k][1], b[k][2] - a[k][2]) / dt));
      s.push([b.t, v, dt]);
    }
    return s;
  };
  const rows = [];
  const series = {};
  for (const variant of ['before', 'after', 'real']) {
    if (!tr[variant]) continue;
    tr[variant].forEach((rec, i) => {
      const s = speeds(rec);
      if (i === 0) series[variant] = s;
      const v = s.map((x) => x[1]).sort((x, y) => x - y);
      const dts = s.map((x) => x[2] * 1000).sort((x, y) => x - y);
      rows.push({ variant, round: i + 1, frames: s.length, fpsMedian: +(1000 / dts[dts.length >> 1]).toFixed(0), peak: +v[v.length - 1].toFixed(2), p99: +v[Math.floor(v.length * 0.99)].toFixed(2), over35: s.filter((x) => x[1] > 3.5).length, over10: s.filter((x) => x[1] > 10).length });
    });
  }
  const svg = speedSvg(series, { title: 'Wrist speed (m/s, the faster hand) every frame of the real game loop, same page, same events', tmax: 6, marks: ['cook (oil, pour, spread)', 'flip + take', 'serve', 'chai'].map((n, i) => [0.3 + i * 1.4, n]) });
  fs.writeFileSync(path.join(out, 'speed.svg'), svg);
  const table = ['| variant | round | frames | median fps | peak wrist m/s | p99 m/s | frames > 3.5 m/s | frames > 10 m/s |', '|---|---|---|---|---|---|---|---|', ...rows.map((r) => `| ${r.variant} | ${r.round} | ${r.frames} | ${r.fpsMedian} | ${r.peak} | ${r.p99} | ${r.over35} | ${r.over10} |`)].join('\n');
  fs.writeFileSync(path.join(out, 'speed.md'), table + '\n');
  return { ...made, svg: path.join(out, 'speed.svg'), table, cpu: tr.summary };
}

async function run() {
  const c = await launch({ port, w: W, h: H, gl: args.soft ? SOFT_FLAGS : GPU_FLAGS });
  try {
    await boot(c);
    const res = {};
    if (cmd === 'strip' || cmd === 'all') res.strip = await strip(c);
    if (cmd === 'trace' || cmd === 'cpu' || cmd === 'all') res.trace = await trace(c, throttle > 1 ? `-cpu${throttle}` : '');
    res.errors = c.logs.filter((l) => !/GL Driver|GPU stall|ReadPixels|AudioContext|api\/(config|me)|Failed to load resource/.test(l)).slice(0, 8);
    return res;
  } finally {
    c.close();
  }
}

fs.mkdirSync(out, { recursive: true });
const res = cmd === 'plot' ? plot() : args['no-lock'] ? await run() : await withBenchLock(run, { maxWaitMs: 60 * 60 * 1000 });
console.log(JSON.stringify(res, null, 1));
process.exit(0);
