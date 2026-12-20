// Eternal Wars: measures the controls in a real browser with real input events (CDP Input.dispatchKeyEvent / dispatchMouseEvent):
// press -> first motion frame, a 180-degree turn, the dash's distance and duration, Shift+WASD double dashes, the dash-strike, the
// combo cadence under a mashed mouse button.
//   node scripts/ew/feel-probe.mjs --port 5339 --cdp 9339 [--gpu] [--out <dir>]   (a vite dev server must be running)
// Prints a JSON report (and writes feel.json to --out). Timings are page performance.now() ms; frames are at 60 Hz.
import fs from 'node:fs';
import path from 'node:path';
import { launch, GPU_FLAGS, SOFT_FLAGS } from '../perf/cdp.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const port = Number(opt('port', 5339));
const out = path.resolve(opt('out', 'output/ew-feel'));
fs.mkdirSync(out, { recursive: true });
const c = await launch({ port: Number(opt('cdp', 9339)), w: 1280, h: 720, gl: args.includes('--gpu') ? GPU_FLAGS : SOFT_FLAGS });

const KEYS = {
  KeyW: ['w', 87], KeyA: ['a', 65], KeyS: ['s', 83], KeyD: ['d', 68], ShiftLeft: ['Shift', 16], Space: [' ', 32], KeyQ: ['q', 81],
};
const key = (type, code) => {
  const [k, vk] = KEYS[code];
  return c.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, location: code === 'ShiftLeft' ? 1 : 0 });
};
const down = (code) => key('keyDown', code);
const up = (code) => key('keyUp', code);
const mouse = (type, button = 'left') => c.send('Input.dispatchMouseEvent', { type, x: 900, y: 300, button, clickCount: 1 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  await c.goto(`http://127.0.0.1:${port}/play/eternal-wars?debug`);
  await c.waitFor('!!window.__eternalwars', 120000);
  await c.ev(`(async () => {
    const E = window.__eternalwars;
    E.ctx.run.toHall && E.ctx.run.toHall();
    // the hall's first-visit talk opens a moment after arrival: step through it, skipping whatever opens
    for (let i = 0; i < 50; i++) {
      E.debug.step(0.1);
      if (E.ctx.state.menu) { E.ctx.dialogue?.skip?.(); if (E.ctx.state.menu) E.ctx.closeMenu(); }
    }
    E.debug.god(true);
    return 1;
  })()`);
  await c.waitFor('!!window.__eternalwars.debug.actors && !!window.__eternalwars.debug.actors.inspect("player")', 30000);
  // the page-side recorder: every rendered frame (rAF) the prince's drawn position / yaw and the sim's; every input event; every sim event
  await c.ev(`(() => {
    const E = window.__eternalwars;
    const R = (window.__feel = { frames: [], inputs: [], events: [] });
    const t0 = performance.now();
    for (const type of ['keydown', 'keyup', 'mousedown', 'mouseup']) addEventListener(type, (e) => R.inputs.push({ t: performance.now() - t0, type, code: e.code || 'm' + e.button }), true);
    E.game.on((type, d) => { if (['swing', 'dash', 'special', 'slam', 'cast', 'dash-steer'].includes(type)) R.events.push({ t: performance.now() - t0, type, combo: d.combo, dash: d.dash, fx: d.fx, fz: d.fz, sim: E.ctx.sim.state.time }); });
    const loop = () => {
      const a = E.debug.actors.inspect('player');
      const p = E.ctx.sim.state.player;
      if (a) R.frames.push({ t: performance.now() - t0, x: a.x, z: a.z, yaw: a.yaw, sx: p.x, sz: p.z, vx: p.vx, vz: p.vz, act: p.action, fx: p.fx, fz: p.fz });
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    return 1;
  })()`);
  const res = {};
  // warm-up: one of everything first (the first dash / swing / special compile their effects: a one-off hitch), then forget it
  await down('KeyD');
  await sleep(200);
  await down('ShiftLeft');
  await up('ShiftLeft');
  await sleep(60);
  await mouse('mousePressed');
  await mouse('mouseReleased');
  await sleep(300);
  await up('KeyD');
  await mouse('mousePressed', 'right');
  await mouse('mouseReleased', 'right');
  await sleep(500);
  await down('KeyQ');
  await up('KeyQ');
  await down('KeyA');
  await sleep(250);
  await up('KeyA');
  await sleep(900);
  await c.ev('(window.__feel.frames.length = 0, window.__feel.inputs.length = 0, window.__feel.events.length = 0, 1)');

  // 1. press -> first motion: D from standing still
  await sleep(400);
  await down('KeyD');
  await sleep(350);
  // 2. a reversal: D -> A while running
  await up('KeyD');
  await down('KeyA');
  await sleep(350);
  await up('KeyA');
  await sleep(400);
  // 3. a dash while holding a direction, three times (D, A, D: the median is the number; a one-off render hitch shows as the max)
  for (const dir of ['KeyD', 'KeyA', 'KeyD']) {
    await down(dir);
    await sleep(150);
    await down('ShiftLeft');
    await up('ShiftLeft');
    await sleep(450);
    await up(dir);
    await sleep(500);
  }
  // 4. Shift+W then Shift+D: two dashes, two directions
  await down('KeyW');
  await down('ShiftLeft');
  await up('ShiftLeft');
  await sleep(120);
  await up('KeyW');
  await down('KeyD');
  await down('ShiftLeft');
  await up('ShiftLeft');
  await sleep(400);
  await up('KeyD');
  await sleep(800);
  // 5. Shift then a click 90 ms later: the dash-strike
  await down('ShiftLeft');
  await up('ShiftLeft');
  await sleep(90);
  await mouse('mousePressed');
  await mouse('mouseReleased');
  await sleep(900);
  // 6. mashing the left button (every 60 ms) for 1.6 s: the combo cadence
  for (let i = 0; i < 27; i++) {
    await mouse('mousePressed');
    await mouse('mouseReleased');
    await sleep(60);
  }
  await sleep(600);
  // 7. a right click (tap): the special
  await mouse('mousePressed', 'right');
  await mouse('mouseReleased', 'right');
  await sleep(800);
  const R = await c.ev('JSON.stringify(window.__feel)').then(JSON.parse);
  fs.writeFileSync(path.join(out, 'feel-raw.json'), JSON.stringify(R));

  const F = R.frames;
  const firstAfter = (t) => F.findIndex((f) => f.t >= t);
  const inputAt = (type, code, n = 0) => R.inputs.filter((i) => i.type === type && i.code === code)[n]?.t;
  const frameMs = (() => {
    const d = [];
    for (let i = 1; i < F.length; i++) d.push(F[i].t - F[i - 1].t);
    d.sort((a, b) => a - b);
    return d[Math.floor(d.length / 2)];
  })();
  res.frameMs = +frameMs.toFixed(2);
  // 1
  {
    const t = inputAt('keydown', 'KeyD', 0);
    const i0 = firstAfter(t);
    const moved = F.findIndex((f, i) => i >= i0 && Math.abs(f.x - F[i0 - 1].x) + Math.abs(f.z - F[i0 - 1].z) > 1e-3);
    res.pressToMotionMs = +(F[moved].t - t).toFixed(1);
    res.pressToMotionFrames = moved - i0 + 1;
    // full speed: the drawn speed reaches 95% of 6.5 m/s
    const fast = F.findIndex((f, i) => i > moved && Math.hypot(f.sx - F[i - 1].sx, f.sz - F[i - 1].sz) / ((f.t - F[i - 1].t) / 1000) > 6.5 * 0.9);
    res.pressToFullSpeedMs = fast > 0 ? +(F[fast].t - t).toFixed(1) : null;
  }
  // 2
  {
    const t = inputAt('keydown', 'KeyA', 0);
    const i0 = firstAfter(t);
    const target = F.slice(i0).find((f) => f.act === 'run' && f.fx < -0.5);
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const want = target ? Math.atan2(target.fx, target.fz) : null;
    const done = F.findIndex((f, i) => i >= i0 && want != null && Math.abs(wrap(f.yaw - want)) < 0.05);
    const rev = F.findIndex((f, i) => i >= i0 && f.vx * F[i0 - 1].vx + f.vz * F[i0 - 1].vz < 0);
    res.turn180Ms = done >= 0 ? +(F[done].t - t).toFixed(1) : null;
    res.turn180Frames = done >= 0 ? done - i0 + 1 : null;
    res.reverseVelocityMs = rev >= 0 ? +(F[rev].t - t).toFixed(1) : null;
  }
  // 3
  {
    const runs = [];
    for (let n = 0; n < 3; n++) {
      const t = inputAt('keydown', 'ShiftLeft', n);
      const i0 = firstAfter(t);
      const start = F[i0 - 1];
      const endI = F.findIndex((f, i) => i > i0 && f.act !== 'dash' && F[i - 1].act === 'dash');
      const ev = R.events.find((e) => e.type === 'dash' && e.t >= t - 1);
      // the first drawn frame faster than a run (a running frame moves 6.5 m/s x its time)
      const moved = F.findIndex((f, i) => i >= i0 && Math.hypot(f.x - F[i - 1].x, f.z - F[i - 1].z) / Math.max(1e-3, (f.t - F[i - 1].t) / 1000) > 9);
      let hitch = 0;
      for (let i = i0; i <= endI; i++) hitch = Math.max(hitch, F[i].t - F[i - 1].t);
      runs.push({
        pressToEventMs: ev ? +(ev.t - t).toFixed(1) : null,
        pressToFastFrameMs: moved >= 0 ? +(F[moved].t - t).toFixed(1) : null,
        simDistance: endI > 0 ? +Math.hypot(F[endI - 1].sx - start.sx, F[endI - 1].sz - start.sz).toFixed(2) : null,
        realDurationMs: endI > 0 && ev ? +(F[endI].t - ev.t).toFixed(1) : null,
        longestFrameMs: +hitch.toFixed(1),
      });
    }
    const med = (k) => runs.map((r) => r[k]).filter((v) => v != null).sort((a, b) => a - b)[1] ?? null;
    res.dash = { runs, median: { pressToEventMs: med('pressToEventMs'), pressToFastFrameMs: med('pressToFastFrameMs'), simDistance: med('simDistance'), realDurationMs: med('realDurationMs') } };
  }
  // 4
  {
    const t = inputAt('keydown', 'ShiftLeft', 3);
    const d = R.events.filter((e) => e.type === 'dash' && e.t >= t - 1).slice(0, 2);
    res.doubleDash = d.map((e) => ({ t: +(e.t - t).toFixed(1), fx: +e.fx.toFixed(2), fz: +e.fz.toFixed(2) }));
  }
  // 5
  {
    const t = inputAt('keydown', 'ShiftLeft', 5);
    const sw = R.events.find((e) => e.type === 'swing' && e.t >= t);
    const ds = R.events.find((e) => e.type === 'dash' && e.t >= t - 1);
    res.dashStrike = sw ? { dash: !!sw.dash, afterShiftMs: +(sw.t - t).toFixed(1), simAfterDash: ds ? +(sw.sim - ds.sim).toFixed(3) : null } : null;
  }
  // 6
  {
    const t = inputAt('mousedown', 'm0', 1);
    const sw = R.events.filter((e) => e.type === 'swing' && e.t >= t);
    res.firstClickToBladeMs = sw[0] ? +(sw[0].t - t).toFixed(1) : null;
    res.comboSim = sw.slice(0, 5).map((e) => [e.combo, +(e.sim - sw[0].sim).toFixed(3)]);
  }
  // 7
  {
    const t = inputAt('mousedown', 'm2', 0);
    const sp = R.events.find((e) => e.type === 'special' && e.t >= t);
    const sl = R.events.find((e) => e.type === 'slam' && e.t >= t);
    res.specialTap = { releaseMs: sp ? +(sp.t - t).toFixed(1) : null, slamMs: sl ? +(sl.t - t).toFixed(1) : null };
  }
  res.consoleErrors = c.logs.filter((l) => l.startsWith('[error]') || l.startsWith('[exception]'));
  fs.writeFileSync(path.join(out, 'feel.json'), JSON.stringify(res, null, 1));
  console.log(JSON.stringify(res, null, 1));
} finally {
  c.close();
}
