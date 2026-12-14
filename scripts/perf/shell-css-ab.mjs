// What the old root-anchored `:has()` rules cost in a running Tiffin Centre shift, measured in THREAD time (DevTools
// Performance.getMetrics, timeDomain threadTicks: the main thread's own CPU time, not the time it waits for a busy machine), A/B
// in ONE page, round robin, at a CPU throttle rate.
//
//   node scripts/perf/shell-css-ab.mjs --base http://127.0.0.1:5849 --port 9831 [--cpu 4] [--rounds 6] [--window 4] [--micro 200]
//        [--tier lite] [--level 12] [--events rain,festival] [--rule "html:has(.hub-app), body:has(.hub-app) { background: var(--cj-bg); }"]
//        [--label x] [--json out.json] [--no-lock] [--soft]
//
// Variant `old` adds `--rule` (default: the two rules from cine.css the shell-css stream replaced, the only ones that can match on
// the game route) as a <style> in <head>; variant `new` is the page as built. Run it on the AFTER build: on the before build both
// variants carry the rules. Per round and variant:
//   window: `--window` s of the game as it plays (the bot acts, the queue is kept full, rain and the festival on, HUD visible):
//           style recalcs per second, style thread ms per second, thread ms per recalc, frames per second;
//   micro:  `--micro` times "a HUD text node replaced + a forced style read": thread ms of style per mutation.
// `--mode micro` skips the windows and measures only the micro loop, at each throttle rate in `--cpus` (default 1,4) and with the
// document padded by each count in `--pad` (default 0,2500: that many extra elements in a hidden div, to show how the cost of the
// old rules grows with the size of the document while the new page's does not).
// Setup as scripts/perf/cpu-floor.mjs (the same page, practice level, bot and refill). Takes the bench lock unless --no-lock.
import fs from 'node:fs';
import { GPU_FLAGS, SOFT_FLAGS, launch } from './cdp.mjs';
import { withBenchLock } from './lock.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, []),
);
const base = String(args.base || 'http://127.0.0.1:5849');
const port = +(args.port || 9831);
const W = +(args.w || 1536);
const H = +(args.h || 864);
const DPR = +(args.dpr || 1.25);
const CPU = +(args.cpu || 4);
const ROUNDS = +(args.rounds || 6);
const WINDOW = +(args.window || 4);
const MICRO = +(args.micro || 200);
const tier = args.tier && args.tier !== true ? String(args.tier) : 'lite';
const level = +(args.level ?? 12);
const EVENTS = String(args.events ?? 'rain,festival').split(',').filter(Boolean);
const RULE = args.rule && args.rule !== true ? String(args.rule) : 'html:has(.hub-app), body:has(.hub-app) { background: var(--cj-bg); }';
const label = args.label && args.label !== true ? String(args.label) : 'shell-css-ab';
const MODE = String(args.mode || 'window');
const CPUS = String(args.cpus || '1,4').split(',').map(Number).filter((x) => x >= 1);
const PADS = String(args.pad ?? '0,2500').split(',').map(Number).filter((x) => x >= 0);
const WHERE = String(args.where || 'hud'); // where the micro loop's span lives: inside the HUD (.tc-hud) or straight under <body>

const PROGRESS = JSON.stringify({ best: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [String(i + 1), { stars: 3, earned: 2000 }])) });
const SETUP = `(() => {
  const T = window.__tiffin; const s = T.session; const g = T.scene.debug.gfx;
  g.holdAdaptation(1e6);
  try { T.scene.debug.loop.setMaxFps(0); } catch {}
  try { T.audio && T.audio.unlock(); T.audio && T.audio.startAmbience && T.audio.startAmbience(); } catch {}
  const EV = ${JSON.stringify(EVENTS)};
  window.__ab = { frames: 0, botActs: 0 };
  const tick = () => { window.__ab.frames++; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  setInterval(() => {
    const st = s.state; if (!st || s.status !== 'playing') return;
    if (Array.isArray(st.events)) for (const id of EV) if (!st.events.some((e) => e.id === id)) st.events.push({ id, until: 1e9 });
    if (Array.isArray(st.schedule) && st.schedule.length) {
      const active = st.customers.filter((c) => c.st !== 'left').length;
      if (active < st.cfg.spots && st.schedule[0].at > st.tick) st.schedule[0].at = st.tick;
    }
  }, 3000);
  setInterval(() => { try { const st = s.state; if (!st || s.status !== 'playing' || !T.bot) return; const a = T.bot(st, s.meId); if (a && s.dispatch(a) !== false) window.__ab.botActs++; } catch {} }, 1500);
  // the A/B switch and the micro loop's element
  const style = document.createElement('style'); style.textContent = ${JSON.stringify(RULE)};
  const span = document.createElement('span'); span.className = 'tc-hud-ab'; span.style.cssText = 'position:absolute;left:-9999px;top:0'; span.textContent = '0';
  (${JSON.stringify(WHERE)} === 'body' ? document.body : document.querySelector('.tc-hud') || document.body).appendChild(span);
  let n = 0;
  window.__abSet = (v) => { if (v === 'old') document.head.appendChild(style); else style.remove(); return document.documentElement.className; };
  window.__abMicro = (k) => { for (let i = 0; i < k; i++) { span.textContent = String(++n); void getComputedStyle(span).color; } return n; };
  const pad = document.createElement('div'); pad.style.display = 'none'; pad.className = 'tc-hud-ab-pad';
  window.__abPad = (k) => { pad.replaceChildren(...Array.from({ length: k }, () => document.createElement('i'))); if (k) document.body.appendChild(pad); else pad.remove(); return document.getElementsByTagName('*').length; };
  return { tier: g.quality, elements: document.getElementsByTagName('*').length };
})()`;

const metric = (m, k) => (m.metrics.find((x) => x.name === k) || { value: 0 }).value;
const med = (a) => {
  const s = a.slice().sort((x, y) => x - y);
  return s.length ? +s[Math.floor(s.length / 2)].toFixed(3) : null;
};

/** Thread ms of style per "text node replaced + forced style read", per throttle rate x document padding x variant (medians over rounds). */
async function microOnly(c) {
  const cells = [];
  for (const cpu of CPUS) {
    await c.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    for (const pad of PADS) {
      const elements = await c.ev(`window.__abPad(${pad})`);
      const v = { old: [], new: [] };
      for (let r = 0; r < ROUNDS; r++) {
        for (const k of r % 2 ? ['new', 'old'] : ['old', 'new']) {
          await c.ev(`window.__abSet(${JSON.stringify(k)})`);
          await c.sleep(300);
          await c.ev('window.__abMicro(20)'); // the first recalcs after the switch (the stylesheet's own) stay out
          const u0 = await c.send('Performance.getMetrics');
          await c.ev(`window.__abMicro(${MICRO})`);
          const u1 = await c.send('Performance.getMetrics');
          v[k].push(((metric(u1, 'RecalcStyleDuration') - metric(u0, 'RecalcStyleDuration')) * 1e6) / MICRO); // microseconds
        }
      }
      cells.push({ cpu, pad, elements, usPerMutation: { old: med(v.old), new: med(v.new) }, all: { old: v.old.map((x) => +x.toFixed(1)), new: v.new.map((x) => +x.toFixed(1)) } });
    }
    await c.ev('window.__abPad(0)');
  }
  await c.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  return cells;
}

async function run() {
  const c = await launch({ port, w: W, h: H, gl: args.soft ? SOFT_FLAGS : GPU_FLAGS });
  try {
    await c.viewport(W, H, DPR, false);
    await c.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `try { localStorage.setItem('jalebi.tutorial.v1.tiffin-centre', '1'); localStorage.setItem('jalebi.progress.v1.tiffin-centre', ${JSON.stringify(PROGRESS)}); for (const k of Object.keys(localStorage)) if (k.startsWith('jalebi.gfx')) localStorage.removeItem(k); } catch {}`,
    });
    await c.goto(`${base}/play/tiffin-centre?tcdebug=1`);
    await c.waitFor("!!document.querySelector('.tc-menu-lvl__btn')", 90000);
    await c.ev(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === '${tier.toLowerCase()}')?.click(); true`);
    await c.sleep(300);
    const picked = await c.ev(`(() => { const b = document.querySelector('[aria-describedby="tc-lvl-${level}-d"]') || document.querySelectorAll('.tc-menu-lvl__btn')[${level - 1}]; if (!b || b.getAttribute('aria-disabled')) return false; b.click(); return true; })()`);
    if (!picked) throw new Error(`level ${level} is not open on the start screen`);
    await c.waitFor("[...document.querySelectorAll('button')].some((b) => /Open the stall/.test(b.textContent))", 30000);
    await c.ev("[...document.querySelectorAll('button')].find((b) => /Open the stall/.test(b.textContent)).click(); true");
    await c.waitFor('!!(window.__tiffin && window.__tiffin.scene && window.__tiffin.scene.debug && window.__tiffin.session && window.__tiffin.session.status === "playing")', 240000);
    await c.sleep(1500);
    const setup = await c.ev(SETUP);
    await c.sleep(8000);
    await c.send('Performance.enable', { timeDomain: 'threadTicks' });
    if (MODE === 'micro') return { label, base, mode: MODE, where: WHERE, micro: MICRO, rounds: ROUNDS, rule: RULE, setup, cells: await microOnly(c) };
    await c.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    await c.sleep(2500);
    const rows = { old: [], new: [] };
    for (let r = 0; r < ROUNDS; r++) {
      for (const v of r % 2 ? ['new', 'old'] : ['old', 'new']) {
        const html = await c.ev(`window.__abSet(${JSON.stringify(v)})`);
        await c.sleep(600); // the stylesheet change's own full recalc lands outside the window
        // window: the game as it plays
        const f0 = await c.ev('window.__ab.frames');
        const m0 = await c.send('Performance.getMetrics');
        const t0 = Date.now();
        await c.sleep(WINDOW * 1000);
        const m1 = await c.send('Performance.getMetrics');
        const f1 = await c.ev('window.__ab.frames');
        const secs = (Date.now() - t0) / 1000;
        const n = metric(m1, 'RecalcStyleCount') - metric(m0, 'RecalcStyleCount');
        const ms = (metric(m1, 'RecalcStyleDuration') - metric(m0, 'RecalcStyleDuration')) * 1000;
        const task = (metric(m1, 'TaskDuration') - metric(m0, 'TaskDuration')) * 1000;
        // micro: a HUD text node replaced + a forced style read, MICRO times
        const u0 = await c.send('Performance.getMetrics');
        await c.ev(`window.__abMicro(${MICRO})`);
        const u1 = await c.send('Performance.getMetrics');
        const un = metric(u1, 'RecalcStyleCount') - metric(u0, 'RecalcStyleCount');
        const ums = (metric(u1, 'RecalcStyleDuration') - metric(u0, 'RecalcStyleDuration')) * 1000;
        rows[v].push({ recalcPerS: n / secs, styleMsPerS: ms / secs, msPerRecalc: n ? ms / n : 0, taskMsPerS: task / secs, fps: (f1 - f0) / secs, microMsPerMutation: ums / MICRO, microRecalcs: un, html });
      }
    }
    await c.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const sum = (v) => ({
      recalcPerS: med(rows[v].map((x) => x.recalcPerS)),
      styleThreadMsPerS: med(rows[v].map((x) => x.styleMsPerS)),
      threadMsPerRecalc: med(rows[v].map((x) => x.msPerRecalc)),
      taskThreadMsPerS: med(rows[v].map((x) => x.taskMsPerS)),
      fps: med(rows[v].map((x) => x.fps)),
      microStyleMsPerMutation: med(rows[v].map((x) => x.microMsPerMutation)),
    });
    const elements = await c.ev('document.getElementsByTagName("*").length');
    return { label, base, cpu: CPU, rounds: ROUNDS, window: WINDOW, micro: MICRO, rule: RULE, setup, elements, old: sum('old'), new: sum('new'), rows };
  } finally {
    c.close();
  }
}

const res = args['no-lock'] ? await run() : await withBenchLock(run, { maxWaitMs: 90 * 60 * 1000 });
if (args.json) fs.writeFileSync(String(args.json), JSON.stringify(res, null, 1));
if (res.mode === 'micro') {
  console.log(`${res.label} (${res.base}, span in ${res.where}, micro ${res.micro} x ${res.rounds} rounds per cell; thread microseconds of style per mutation + forced read)`);
  for (const x of res.cells) console.log(`  cpu x${x.cpu} ${String(x.elements).padStart(5)} elements: old ${x.usPerMutation.old} us, new ${x.usPerMutation.new} us  (old ${x.all.old.join(' ')} | new ${x.all.new.join(' ')})`);
  process.exit(0);
}
const f = (o) => `recalcs ${o.recalcPerS}/s, style ${o.styleThreadMsPerS} ms/s, ${o.threadMsPerRecalc} ms/recalc, task ${o.taskThreadMsPerS} ms/s, ${o.fps} fps; micro ${o.microStyleMsPerMutation} ms style per mutation`;
console.log(`${res.label} (${res.base}, cpu x${res.cpu}, ${res.rounds} rounds x ${res.window} s, ${res.elements} elements, tier ${res.setup.tier})`);
console.log(`  old (+ ${res.rule.split('{')[0].trim()}): ${f(res.old)}`);
console.log(`  new (as built):                ${f(res.new)}`);
process.exit(0);
