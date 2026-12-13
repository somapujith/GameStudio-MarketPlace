// The first-person hands must never teleport, must move the same at 30 and 144 fps, and must start on the frame the local cook acts.
// Drives the REAL viewmodel through every sequence the game plays (scene/interp.js SEQ, which is everything actionSeqFor returns) with random
// frame times of 6-50 ms; see viewmodel.motion.harness.js for the recording and docs/people/hands.md for the numbers.
import fs from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { buildViewmodel, VIEW_ACTIONS } from './viewmodel.js';
import { disposeModelCache } from './util.js';
import { fullScript, headTurn, motionMetrics, runScenario, swayTrace, traceAt } from './viewmodel.motion.harness.js';
import { SEQ, actionSeqFor } from '../scene/interp.js';
import { STATIONS } from '../../../../shared/tiffin-centre/catalog.js';

afterAll(() => disposeModelCache());

// The fastest legitimate move. A cook's quickest moves here are the reach to the customer's note, the slide of a plate across the counter and
// the spatula's lift for the flip, each 15-35 cm in 0.1-0.2 s. Fast human reaching peaks at about 2-3.5 m/s at the wrist; the actions are
// timed to stay near 2.2 m/s on their own and a jump being absorbed adds at most V_LIM (1.7 m/s) on top, and only for a moment. The working end
// of a tool adds the wrist's rotation (a 0.3 m spatula turning 10 rad/s adds 3 m/s). The old hands reached 30-60 m/s on a jump (a teleport:
// the whole hand in one frame), so these limits are far above anything smooth and far below any jump.
const V_HAND = 3.5; // m/s at the wrist
const V_TIP = 6; // m/s at the working end of a tool

describe('viewmodel motion: no teleports, the same at any frame rate', () => {
  it('plays every sequence actionSeqFor can return (the harness covers them all)', () => {
    const seqs = new Set(Object.values(SEQ));
    const types = ['cook-start', 'take', 'burnt-cleared', 'prep-start', 'prep-collect', 'tend', 'gas-swap', 'serve', 'collect', 'discard'];
    let n = 0;
    for (const type of types) {
      for (const station of Object.keys(STATIONS)) {
        for (const dish of ['dosa', 'masala_dosa', 'idly']) {
          const s = actionSeqFor({ type, station, dish, phase: 'start', by: 'me' });
          if (s) {
            expect(seqs.has(s)).toBe(true);
            n++;
          }
        }
      }
    }
    expect(n).toBeGreaterThan(20);
    const played = new Set(fullScript().filter((s) => s[0] === 'seq' || s[0] === 'seqCut').map((s) => s[1]));
    expect([...played].sort()).toEqual(Object.keys(SEQ).sort());
    const kinds = new Set(Object.values(SEQ).flatMap((s) => s.map((x) => x[0])));
    expect([...kinds].sort()).toEqual([...VIEW_ACTIONS].sort());
  });

  for (const seed of [1, 2, 3]) {
    it(`never teleports a wrist or a tool, nothing pops (random frames of 6-50 ms, seed ${seed})`, () => {
      const vm = buildViewmodel();
      const fr = runScenario(vm, fullScript(), { seed });
      const m = motionMetrics(fr, { hand: V_HAND, tip: V_TIP });
      vm.dispose();
      expect(m.frames).toBeGreaterThan(800);
      expect(m.hand.over, m.hand.overAt.join('; ')).toBe(0);
      expect(m.hand.max).toBeLessThan(V_HAND);
      expect(m.hand.boundaryMax).toBeLessThan(V_HAND); // kind changes, sequence starts and ends
      expect(m.tip.over, m.tip.at).toBe(0);
      expect(m.pops, m.popsAt.join('; ')).toBe(0);
    });
  }

  it('sequences play the same at 30 and at 144 fps (the wrists follow the same path within 2 cm, give or take the frame a segment lands in)', () => {
    // every sequence starts at the same instant at both rates (multiples of 1/6 s); inside a sequence the next segment is seen on the frame it
    // lands in, so at 30 fps it can show up to 33 ms later than at 144
    const script = [['until', 2 / 6], ['seq', 'tawaCook'], ['seq', 'tawaFlipTake'], ['until', 11 / 6], ['seq', 'chai'], ['seq', 'collect'], ['until', 22 / 6], ['seq', 'serve'], ['idle', 0.6]];
    const rec = (dt) => {
      const vm = buildViewmodel();
      const fr = runScenario(vm, script, { dt });
      vm.dispose();
      return fr;
    };
    const a = rec(1 / 30);
    const b = rec(1 / 144);
    // compare each 30 fps pose with the 144 fps poses within one 30 fps frame of it. Smoothing that depended on the frame rate would show as a
    // different path (the old hands: their sway alone was 3.8 times larger at 30 fps). What is left (< 2 cm, for a frame or two after a
    // segment boundary) is the hand's velocity measured over a 33 ms frame instead of a 7 ms one when the next segment takes over.
    for (const s of ['R', 'L']) {
      let worst = 0;
      let at = 0;
      const tEnd = b[b.length - 1].t;
      for (const f of a) {
        if (f.t > tEnd) break;
        let best = Infinity;
        for (const g of b) {
          if (Math.abs(g.t - f.t) > 1 / 30 + 1e-6) continue;
          best = Math.min(best, Math.hypot(g[s][0] - f[s][0], g[s][1] - f[s][1], g[s][2] - f[s][2]));
        }
        if (best > worst) {
          worst = best;
          at = f.t;
        }
      }
      expect(worst, `${s} at ${at.toFixed(3)} s`).toBeLessThan(0.02);
    }
    // and with no sequence boundary in play (one action driven by time) the poses agree at the same instant
    const one = (dt) => {
      const vm = buildViewmodel();
      const out = [];
      let t = 0;
      for (let i = 0; t < 1.2; i++) {
        t += dt;
        vm.setAction(t < 0.65 ? 'chai-pour' : null, Math.min(1, t / 0.65));
        vm.update(dt, t);
        out.push([t, vm.probe().R.pos.clone()]);
      }
      vm.dispose();
      return out;
    };
    const p30 = one(1 / 30);
    const p144 = one(1 / 144);
    for (const [t, p] of p30) {
      const q = p144.reduce((m, x) => (Math.abs(x[0] - t) < Math.abs(m[0] - t) ? x : m));
      expect(p.distanceTo(q[1]), `t=${t.toFixed(3)}`).toBeLessThan(0.01 + 2.2 * Math.abs(q[0] - t));
    }
  });

  it('the head-turn sway is the same at 30, 144 fps and random frame times, lags the turn and overshoots a little', () => {
    const tr = {};
    for (const dt of [1 / 30, 1 / 144, [0.006, 0.05]]) {
      const vm = buildViewmodel();
      tr[String(dt)] = swayTrace(vm, headTurn, 3, dt);
      vm.dispose();
    }
    const ref = tr[String(1 / 144)];
    const peak = Math.max(...ref.map((x) => Math.abs(x[1])));
    expect(peak).toBeGreaterThan(0.02); // a visible lag (radians of the hands' rig)
    expect(peak).toBeLessThan(0.07); // never a lurch
    for (const k of [String(1 / 30), String([0.006, 0.05])]) {
      let diff = 0;
      for (const [t, v] of tr[k]) diff = Math.max(diff, Math.abs(v - traceAt(ref, t)));
      expect(diff, k).toBeLessThan(0.1 * peak);
    }
    // turning right (yaw > 0) swings the hands left (rig yaw > 0) while the head moves; after the stop they come back past centre and settle
    expect(traceAt(ref, 0.4)).toBeGreaterThan(0.01);
    const afterStop = ref.filter(([t]) => t > 0.5 && t < 0.9).map((x) => x[1]);
    expect(Math.min(...afterStop)).toBeLessThan(0);
    expect(Math.abs(traceAt(ref, 2.9))).toBeLessThan(0.002);
  });

  it('moves on the very frame an action starts, and the action is exact once the jump is absorbed (contacts land)', () => {
    const vm = buildViewmodel();
    for (let i = 0; i < 60; i++) vm.update(1 / 60, i / 60);
    const p0 = vm.probe().R.pos.clone();
    vm.setAction('tawa-oil', 0.03);
    vm.update(1 / 60, 1.01);
    const p1 = vm.probe().R.pos.clone();
    expect(p1.distanceTo(p0)).toBeGreaterThan(0.004); // visibly on the same frame
    // a whole sequence at 60 fps: from rest the first segment closes most of the gap within its 0.22 s, the later segments land exactly
    const offs = {};
    let t = 1.01;
    const play = (k, dur, u0 = 0) => {
      for (let el = u0 * dur; el < dur; el += 1 / 60) {
        const u = el / dur;
        vm.setAction(k, u);
        vm.update(1 / 60, (t += 1 / 60));
        if (u >= 0.45 && u < 0.45 + 1 / 60 / dur) offs[k] = vm.probe().R.off;
      }
    };
    play('tawa-oil', 0.22, 1 / 60 / 0.22);
    play('tawa-pour', 0.22);
    play('tawa-spread', 0.3);
    expect(offs['tawa-oil']).toBeLessThan(0.1); // halfway through its first 0.22 s, two thirds of the 26 cm from rest are closed
    expect(offs['tawa-pour']).toBeLessThan(0.01); // the ladle tips over the tawa where the pour puts it
    expect(offs['tawa-spread']).toBeLessThan(0.005);
    // back to rest: it holds the last pose a moment (a sequence that follows at once flows on), then glides there, never a snap
    const start = vm.probe().R.pos.clone();
    let prev = start.clone();
    vm.setAction(null, 0);
    for (let i = 0; i < 12; i++) {
      vm.update(1 / 60, (t += 1 / 60));
      const p = vm.probe().R.pos;
      expect(p.distanceTo(prev)).toBeLessThan(V_HAND / 60);
      prev = p.clone();
    }
    expect(prev.distanceTo(start)).toBeGreaterThan(0.03); // on its way within 0.2 s
    vm.dispose();
  });

  it('grows the tool into the palm and the carried dish away instead of popping them', () => {
    const vm = buildViewmodel();
    vm.setHands([{ dish: 'dosa', q: 'good' }]);
    for (let i = 0; i < 30; i++) vm.update(1 / 60, i / 60);
    const carry = vm.group.getObjectByName('carry-R');
    expect(carry.visible).toBe(true);
    const full = carry.scale.x;
    vm.setAction('tawa-flip', 0.05);
    vm.update(1 / 60, 0.6);
    expect(carry.scale.x).toBeGreaterThan(full * 0.5); // still shrinking
    let tool = null;
    vm.group.traverse((o) => {
      if (o.name === 'tool-spatula') tool = o;
    });
    expect(tool.visible).toBe(true);
    expect(tool.scale.x).toBeLessThan(0.5); // just starting to grow
    for (let i = 0; i < 12; i++) {
      vm.setAction('tawa-flip', 0.05 + i * 0.05);
      vm.update(1 / 60, 0.6 + i / 60);
    }
    expect(carry.visible).toBe(false);
    expect(tool.scale.x).toBeGreaterThan(1);
    vm.dispose();
  });
});

const REPORT = process.env.VM_METRICS || '';

describe.runIf(!!REPORT)('viewmodel motion report (VM_METRICS=<file.json> [VM_BEFORE=<module>])', () => {
  it('writes the metrics of the current (and the old) viewmodel', async () => {
    const res = {};
    const mods = { after: { buildViewmodel } };
    if (process.env.VM_BEFORE) mods.before = await import(/* @vite-ignore */ process.env.VM_BEFORE);
    for (const [name, mod] of Object.entries(mods)) {
      const runs = [];
      for (const seed of [1, 2, 3]) {
        const vm = mod.buildViewmodel();
        const fr = runScenario(vm, fullScript(), { seed });
        runs.push(motionMetrics(fr, { hand: V_HAND, tip: V_TIP }));
        vm.dispose();
      }
      const sway = {};
      for (const fps of [30, 60, 144]) {
        const vm = mod.buildViewmodel();
        sway[fps] = swayTrace(vm, headTurn, 3, 1 / fps);
        vm.dispose();
      }
      const vmr = mod.buildViewmodel();
      sway.random = swayTrace(vmr, headTurn, 3, [0.006, 0.05]);
      vmr.dispose();
      let diff = 0;
      let peak = 0;
      for (const [t, v] of sway[30]) {
        diff = Math.max(diff, Math.abs(v - traceAt(sway[144], t)));
        peak = Math.max(peak, Math.abs(traceAt(sway[144], t)));
      }
      let diffR = 0;
      for (const [t, v] of sway.random) diffR = Math.max(diffR, Math.abs(v - traceAt(sway[144], t)));
      res[name] = { runs, sway: { peak144: +peak.toFixed(4), maxDiff30vs144: +diff.toFixed(4), maxDiffRandomVs144: +diffR.toFixed(4) } };
      // one recording for the plots (hand speed over time)
      const vm = mod.buildViewmodel();
      const fr = runScenario(vm, [['idle', 0.4], ['seq', 'tawaCook'], ['seq', 'tawaFlipTake'], ['idle', 0.3], ['hands', [{ dish: 'masala_dosa', q: 'good' }]], ['idle', 0.3], ['seq', 'serve'], ['hands', []], ['idle', 0.5]], { seed: 5 });
      res[name].trace = fr.map((f) => ({ t: +f.t.toFixed(4), dt: +f.dt.toFixed(4), kind: f.kind, R: f.R.map((x) => +x.toFixed(5)), L: f.L.map((x) => +x.toFixed(5)), tools: Object.fromEntries(Object.entries(f.tools).map(([k, v]) => [k, { tip: v.tip.map((x) => +x.toFixed(5)), s: +v.s.toFixed(4) }])) }));
      res[name].swayTraces = { 30: sway[30], 144: sway[144], random: sway.random };
      vm.dispose();
    }
    fs.writeFileSync(REPORT, JSON.stringify(res));
    for (const [name, r] of Object.entries(res)) console.log(name, JSON.stringify({ runs: r.runs, sway: r.sway }, null, 1));
  }, 120000);
});
