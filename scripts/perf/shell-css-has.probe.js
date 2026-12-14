// Probe for cpu-floor.mjs (--probe scripts/perf/shell-css-has.probe.js): what the old root-anchored `:has()` rules cost in a running
// Tiffin Centre shift, A/B in ONE page (same GPU clocks, same machine load, same game state), at the throttle rate of the last row.
// Variant `old` adds the rules the shell-css stream removed (`html:has(.hub-app), body:has(.hub-app)`, the only ones that can match on
// the game route: every other one is anchored on `.hub-app`, absent here, or behind `:root[data-route='hub' | 'lobby']`); variant `new`
// is the page as built. Run it on the AFTER build (on the before build `new` already has the rules: both variants are then `old`).
//   micro:  a HUD counter's text replaced + a forced style read, `MICRO` times per round: ms per mutation + recalc
//   frames: rAF frame times and the style + layout time of long animation frames, `FRAME_S` seconds per round, the bot playing
// Scope: async function body with T (window.__tiffin), gfx, sleep(ms), frame() (cpu-floor.mjs).
const OLD = 'html:has(.hub-app), body:has(.hub-app) { background: var(--cj-bg); }';
const ROUNDS = 4;
const MICRO = 120;
const FRAME_S = 3;
const hud = document.querySelector('.tc-hud') || document.body;
const span = document.createElement('span');
span.className = 'tc-hud-probe';
span.style.cssText = 'position:absolute;left:-9999px;top:0';
span.textContent = '0';
hud.appendChild(span);
const style = document.createElement('style');
style.textContent = OLD;
const set = (v) => {
  if (v === 'old') document.head.appendChild(style);
  else style.remove();
};
const med = (a) => {
  const s = a.slice().sort((x, y) => x - y);
  return +s[Math.floor(s.length / 2)].toFixed(2);
};
const micro = { old: [], new: [] };
const frames = { old: [], new: [] };
const loafStyle = { old: [], new: [] };
let loafs = [];
const po = new PerformanceObserver((l) => {
  for (const e of l.getEntries()) loafs.push(e);
});
try {
  po.observe({ type: 'long-animation-frame', buffered: false });
} catch {
  /* no LoAF: the frame rows still come */
}
let n = 0;
for (let r = 0; r < ROUNDS; r++) {
  for (const v of r % 2 ? ['new', 'old'] : ['old', 'new']) {
    set(v);
    await frame();
    await frame();
    // micro: each write replaces the span's text node (a removal + an insertion), the read forces the style recalc it caused
    const t0 = performance.now();
    for (let i = 0; i < MICRO; i++) {
      span.textContent = String(++n);
      void getComputedStyle(span).color;
    }
    micro[v].push((performance.now() - t0) / MICRO);
    // frames: the game as it runs (the HUD's own counters do the mutations), plus the long frames' style + layout share
    loafs = [];
    const dts = [];
    let last = await frame();
    const end = last + FRAME_S * 1000;
    while (last < end) {
      const now = await frame();
      dts.push(now - last);
      last = now;
    }
    const secs = dts.reduce((a, b) => a + b, 0) / 1000;
    const sl = loafs.reduce((a, e) => a + (e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0), 0);
    frames[v].push(dts.reduce((a, b) => a + b, 0) / Math.max(1, dts.length));
    loafStyle[v].push(sl / Math.max(0.001, secs));
  }
}
set('new');
po.disconnect();
span.remove();
return {
  elements: document.getElementsByTagName('*').length,
  rounds: ROUNDS,
  microIterations: MICRO,
  microMsPerMutation: { old: med(micro.old), new: med(micro.new), all: { old: micro.old.map((x) => +x.toFixed(2)), new: micro.new.map((x) => +x.toFixed(2)) } },
  frameMeanMs: { old: med(frames.old), new: med(frames.new), all: { old: frames.old.map((x) => +x.toFixed(1)), new: frames.new.map((x) => +x.toFixed(1)) } },
  loafStyleLayoutMsPerSecond: { old: med(loafStyle.old), new: med(loafStyle.new), all: { old: loafStyle.old.map((x) => +x.toFixed(1)), new: loafStyle.new.map((x) => +x.toFixed(1)) } },
};
