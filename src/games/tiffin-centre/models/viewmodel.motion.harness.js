// Motion harness for the first-person viewmodel (tests and the before / after numbers in docs/people/hands.md): drives a REAL viewmodel the way
// scene/sync.js does (the action player turns a SEQ into (kind, t01) frames, `setAction(null, 0)` when it is done, then setLookDelta + update),
// with random frame times, and records per frame the world position of both wrists, the working end (`tip`) of every tool in a hand and the
// scale of the carried dishes. Pure three + the models: node-safe, no DOM. Works on any object that has the viewmodel's API and names its hands
// 'hand-R' / 'hand-L' (the old viewmodel too, for the before numbers).
import { Vector3 } from 'three';
import { createActionPlayer } from '../scene/vm.js';
import { SEQ } from '../scene/interp.js';

/** Deterministic PRNG (mulberry32). */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const _v = new Vector3();
const _s = new Vector3();
const visibleChain = (o) => {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};

/** A sampler for one viewmodel: sample() -> { R, L, tools: { 'R:tool-ladle': { tip, s } }, carry: [s, s] } in camera space. */
export function makeProbe(vm) {
  const hands = {};
  vm.group.traverse((o) => {
    if (o.name === 'hand-R') hands.R = o;
    if (o.name === 'hand-L') hands.L = o;
  });
  const grips = { R: hands.R.getObjectByName('hand-grip'), L: hands.L.getObjectByName('hand-grip') };
  const rig = vm.group.children[0]; // the node that sways with the head
  return function sample() {
    vm.group.updateMatrixWorld(true);
    const f = { R: null, L: null, tools: {}, carry: [], sway: [rig.rotation.x, rig.rotation.y, rig.position.x, rig.position.y] };
    for (const s of ['R', 'L']) {
      hands[s].getWorldPosition(_v);
      f[s] = [_v.x, _v.y, _v.z];
      for (const c of grips[s].children) {
        const on = visibleChain(c);
        if (c.name.startsWith('tool-')) {
          if (!on) continue;
          c.getWorldScale(_s);
          if (_s.x < 1e-4) continue;
          const tip = c.getObjectByName('tip') || c;
          tip.getWorldPosition(_v);
          f.tools[`${s}:${c.name}`] = { tip: [_v.x, _v.y, _v.z], s: _s.x };
        } else {
          c.getWorldScale(_s);
          f.carry.push(on && c.children.length ? _s.x : 0);
        }
      }
    }
    return f;
  };
}

/**
 * Run a script of steps on a viewmodel and record every frame.
 *   steps: ['idle', sec] | ['until', t] | ['hands', list] | ['seq', name, handsAfter?] (until it is done) | ['seqCut', name, frac, next] (start `next` when `name` is `frac`
 *          through) | ['kind', kind, sec] (setAction(kind) on its own timer) | ['look', fn(t) -> yaw, sec]
 *   dt: [lo, hi] seconds (uniform random, seeded) or a number (fixed)
 */
export function runScenario(vm, steps, { seed = 7, dt = [0.006, 0.05], t0 = 0 } = {}) {
  const rnd = rng(seed);
  const actions = createActionPlayer();
  const sample = makeProbe(vm);
  let cur = null; // the kind the action player last handed to the viewmodel (null = rest)
  const onFrame = (p, kind, t01, done) => {
    if (done) {
      vm.setAction(null, 0);
      cur = null;
    } else {
      vm.setAction(kind, t01);
      cur = kind;
    }
  };
  const nextDt = () => (Array.isArray(dt) ? dt[0] + (dt[1] - dt[0]) * rnd() : dt);
  const frames = [];
  let t = t0;
  let yawPrev = 0;
  let lookFn = null;
  let lookT0 = 0;
  const frame = (label, before = null) => {
    const d = nextDt();
    t += d;
    const prevKind = cur;
    actions.update(d, onFrame);
    if (before) before(); // what scene/sync.js does between the action player and vm.update (setHands from the new state)
    let dy = 0;
    if (lookFn) {
      const y = lookFn(t - lookT0);
      dy = y - yawPrev;
      yawPrev = y;
    }
    vm.setLookDelta(dy, 0);
    const w0 = typeof performance !== 'undefined' ? performance.now() : 0;
    vm.update(d, t);
    const ms = typeof performance !== 'undefined' ? performance.now() - w0 : 0;
    const f = sample();
    f.t = t;
    f.dt = d;
    f.ms = ms;
    f.label = label;
    f.kind = cur;
    f.boundary = prevKind !== cur; // the viewmodel was handed a new kind (or rest) this frame
    frames.push(f);
    return f;
  };
  for (const st of steps) {
    const [op] = st;
    if (op === 'idle') {
      const end = t + st[1];
      while (t < end) frame('idle');
    } else if (op === 'until') {
      // idle until an absolute time (a multiple of 1/6 s is a frame boundary at 30, 60 and 144 fps: runs at those rates then start the
      // next step at the very same instant)
      while (t < st[1] - 1e-9) frame('idle');
    } else if (op === 'hands') vm.setHands(st[1]);
    else if (op === 'seq') {
      actions.start(SEQ[st[1]], 'me', null, 0);
      frame(st[1]);
      while (actions.active('me')) frame(st[1]);
    } else if (op === 'seqCut') {
      const [, name, frac, next] = st;
      const dur = SEQ[name].reduce((a, s) => a + s[1], 0);
      actions.start(SEQ[name], 'me', null, 0);
      const end = t + dur * frac;
      while (t < end) frame(name);
      actions.start(SEQ[next], 'me', null, 0);
      while (actions.active('me')) frame(next);
    } else if (op === 'kind') {
      vm.setAction(st[1]);
      cur = st[1];
      const end = t + st[2];
      while (t < end) {
        frame(st[1]);
        cur = vm.action;
      }
    } else if (op === 'look') {
      lookFn = st[1];
      lookT0 = t;
      yawPrev = lookFn(0);
      const end = t + st[2];
      while (t < end) frame('look');
      lookFn = null;
    }
  }
  return frames;
}

/** Every sequence the game plays, from idle with empty hands, while carrying, back to back, and cut short by the next one. */
export function fullScript() {
  const names = Object.keys(SEQ);
  const steps = [['idle', 0.6]];
  for (const n of names) steps.push(['seq', n], ['idle', 0.5]);
  steps.push(['hands', [{ dish: 'masala_dosa', q: 'good' }]], ['idle', 0.4]);
  for (const n of ['tawaFlipTake', 'collect', 'discard', 'chai']) steps.push(['seq', n], ['idle', 0.45]);
  steps.push(['seq', 'serve', []], ['idle', 0.45]);
  steps.push(['hands', [{ dish: 'idly', q: 'good' }, { dish: 'irani_chai', q: 'perfect' }]], ['idle', 0.4], ['seq', 'serve', [{ dish: 'irani_chai', q: 'perfect' }]], ['idle', 0.3]);
  steps.push(['seq', 'serve', []], ['idle', 0.4]);
  // back to back: the next sequence starts on the frame the last one ended
  for (const n of names) steps.push(['seq', n]);
  steps.push(['idle', 0.5]);
  // interrupted: a new tap while the hands are busy
  for (let i = 0; i < names.length; i++) steps.push(['seqCut', names[i], 0.45, names[(i + 3) % names.length]]);
  steps.push(['idle', 0.6]);
  return steps;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);

/**
 * Motion metrics of a recording. vmax: { hand, tip } in m/s. A "teleport" is a frame whose displacement exceeds vmax * dt + eps.
 * Tool tips count only while the tool is at full size in both frames (a tool that is fading in or out grows from the palm, see `pops`).
 * pops: a tool or a carried dish that appears or vanishes at once (its size jumps by 90 % of its full size in one frame).
 */
export function motionMetrics(frames, { hand = 2.5, tip = 5, eps = 1e-4 } = {}) {
  const out = {
    frames: frames.length,
    hand: { max: 0, at: '', over: 0, overAt: [], boundaryMax: 0, accMax: 0, accP99: 0 },
    tip: { max: 0, at: '', over: 0 },
    pops: 0,
    popsAt: [],
    ms: { mean: 0, p95: 0, max: 0 },
  };
  const full = {};
  for (const f of frames) for (const k of Object.keys(f.tools)) full[k] = Math.max(full[k] || 0, f.tools[k].s);
  let carryFull = 0;
  for (const f of frames) for (const s of f.carry) carryFull = Math.max(carryFull, s);
  const accs = [];
  const vPrev = { R: null, L: null };
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1];
    const b = frames[i];
    for (const s of ['R', 'L']) {
      const d = sub(b[s], a[s]);
      const dist = len(d);
      const v = dist / b.dt;
      if (v > out.hand.max) {
        out.hand.max = v;
        out.hand.at = `${b.label}/${b.kind || 'rest'}/${s}@${b.t.toFixed(3)}`;
      }
      if (dist > hand * b.dt + eps) {
        out.hand.over++;
        if (out.hand.overAt.length < 10) out.hand.overAt.push(`${b.label}/${b.kind || 'rest'}/${s}@${b.t.toFixed(3)} ${v.toFixed(2)}`);
      }
      if (b.boundary || a.boundary) out.hand.boundaryMax = Math.max(out.hand.boundaryMax, v);
      const vv = [d[0] / b.dt, d[1] / b.dt, d[2] / b.dt];
      if (vPrev[s]) {
        const acc = len(sub(vv, vPrev[s])) / (0.5 * (a.dt + b.dt));
        accs.push(acc);
        out.hand.accMax = Math.max(out.hand.accMax, acc);
      }
      vPrev[s] = vv;
    }
    const keys = new Set([...Object.keys(a.tools), ...Object.keys(b.tools)]);
    for (const k of keys) {
      const sa = a.tools[k]?.s || 0;
      const sb = b.tools[k]?.s || 0;
      if (Math.abs(sb - sa) > 0.9 * full[k]) {
        out.pops++;
        if (out.popsAt.length < 12) out.popsAt.push(`${k} ${sa > sb ? 'out' : 'in'} ${b.label}/${b.kind || 'rest'}@${b.t.toFixed(3)}`);
      }
      if (sa >= 0.98 * full[k] && sb >= 0.98 * full[k]) {
        const dist = len(sub(b.tools[k].tip, a.tools[k].tip));
        const v = dist / b.dt;
        if (v > out.tip.max) {
          out.tip.max = v;
          out.tip.at = `${k} ${b.label}/${b.kind || 'rest'}@${b.t.toFixed(3)}`;
        }
        if (dist > tip * b.dt + eps) out.tip.over++;
      }
    }
    for (let c = 0; c < Math.max(a.carry.length, b.carry.length); c++) {
      if (Math.abs((b.carry[c] || 0) - (a.carry[c] || 0)) > 0.9 * carryFull) {
        out.pops++;
        if (out.popsAt.length < 12) out.popsAt.push(`carry${c} ${b.label}/${b.kind || 'rest'}@${b.t.toFixed(3)}`);
      }
    }
  }
  accs.sort((x, y) => x - y);
  out.hand.accP99 = accs.length ? accs[Math.floor(accs.length * 0.99)] : 0;
  const ms = frames.map((f) => f.ms).sort((x, y) => x - y);
  out.ms.mean = ms.reduce((x, y) => x + y, 0) / Math.max(1, ms.length);
  out.ms.p95 = ms[Math.floor(ms.length * 0.95)] || 0;
  out.ms.max = ms[ms.length - 1] || 0;
  for (const k of ['max', 'boundaryMax', 'accMax', 'accP99']) out.hand[k] = +out.hand[k].toFixed(3);
  out.tip.max = +out.tip.max.toFixed(3);
  for (const k of ['mean', 'p95', 'max']) out.ms[k] = +out.ms[k].toFixed(4);
  return out;
}

/** The sway (rig yaw, the first child of vm.group) over a head turn `yawOf(t)` fed at a fixed frame time or random ones: [[t, yaw], ...]. */
export function swayTrace(vm, yawOf, seconds, dt, seed = 11) {
  return runScenario(vm, [['look', yawOf, seconds]], { dt, seed }).map((f) => [f.t, f.sway[1]]);
}

/** Linear interpolation of a [[t, v], ...] trace at time t. */
export function traceAt(tr, t) {
  if (t <= tr[0][0]) return tr[0][1];
  for (let i = 1; i < tr.length; i++) {
    if (tr[i][0] >= t) {
      const [t0, v0] = tr[i - 1];
      const [t1, v1] = tr[i];
      return v0 + ((v1 - v0) * (t - t0)) / Math.max(1e-9, t1 - t0);
    }
  }
  return tr[tr.length - 1][1];
}

/** A quick head turn: rest, 0.7 rad to the right in 0.3 s, hold, back past centre, hold (smoothstep segments). */
export function headTurn(t) {
  const ss = (a, b, x) => {
    const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return k * k * (3 - 2 * k);
  };
  return 0.7 * ss(0.2, 0.5, t) - 1.0 * ss(1.4, 1.9, t);
}
