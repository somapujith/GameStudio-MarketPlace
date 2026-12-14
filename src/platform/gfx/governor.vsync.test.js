// The 30 fps floor on REAL display timing (docs/people/gov-fix.md): the shared loop (loop.js) and the governor driven together by a simulated display. rAF fires on
// vsync edges whose timestamps jitter; a frame that is not done by the next edge waits for the one after (double buffering), so with vsync on a frame lasts a
// whole number of refresh intervals. A frame cap skips edges (loop.js). The governor's own decisions set the cost of the next frame (closed loop).
//
// What it pins: a healthy 40-55 fps machine mixing one- and two-interval frames (16.7 / 33.3 ms on 60 Hz, read 33.4 through the jitter; 33.37 on a 59.94 Hz panel)
// is AT 30 fps, never under it: it keeps its tier and nothing is marked failed, at 50 / 59.94 / 60 / 75 / 100 / 120 / 144 Hz, capped at 30 and uncapped. A machine
// truly under 30 fps still drops within 3 s and then holds the floor. A cap of 30 on a display whose rate is not a multiple of 30 is paced on whole intervals.
import { describe, expect, it } from 'vitest';
import { createGovernor } from './governor.js';
import { createLoop, paceFor } from './loop.js';

const rng = (seed = 1) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Tiffin's ladder and policy (scene/quality.js GOVERNOR_OPTIONS), restated so this file tests the shared pieces alone
const TIERS = ['min', 'lite', 'low', 'medium', 'high'];
const COST = { min: 0.85, lite: 1, low: 1.6, medium: 3.3, high: 3.9 };
const SCALE_MIN = { min: 0.5, lite: 0.7, low: 0.8, medium: 0.6, high: 0.6 };
const LADDER = [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.6, 0.5];
const FLOOR_MS = 1000 / 30;
const mkGov = (o = {}) =>
  createGovernor({ tiers: TIERS, tier: 'medium', tierCost: COST, scaleMin: SCALE_MIN, ladder: LADDER, downRatio: 1.04, tierDownRatio: 1.6, floorFps: 30, stableSaveMs: 30000, ...o });

/**
 * A display at `hz` with rAF timestamp jitter (+- jitterMs), the real loop (loop.js) with an optional frame cap, and the governor. work(tier, scale, tSec, rand) ->
 * { w: ms until the frame is presented (cpu + gpu), cpu: main-thread ms }. Returns { frames: [[tSec, dtMs]], tierChanges, loop }.
 */
function runDisplay({ hz, seconds, cap = 0, work, gov, jitterMs = 0.4, seed = 5 }) {
  const rand = rng(seed);
  const wr = rng(seed * 31 + 7);
  const R = 1000 / hz;
  let clock = 0;
  let cb = null;
  let lastWork = -1;
  const frames = [];
  const tierChanges = [];
  let lastRendered = -1;
  const loop = createLoop({
    raf: (fn) => {
      cb = fn;
      return 1;
    },
    caf: () => {
      cb = null;
    },
    now: () => clock,
    doc: null,
    win: null,
    governor: gov,
    maxFps: cap,
    render: () => {
      const { w, cpu } = work(gov.tier, gov.scale, clock / 1000, wr);
      lastWork = w;
      clock += cpu; // what the loop measures as the frame's main-thread time
    },
  });
  if (cap) gov.setHints({ capFps: cap });
  loop.start();
  let n = 0;
  while (n * R < seconds * 1000) {
    const ts = n * R + (rand() * 2 - 1) * jitterMs;
    clock = ts;
    lastWork = -1;
    const before = gov.tier;
    const f = cb;
    cb = null;
    f(ts);
    if (gov.tier !== before) tierChanges.push({ t: ts / 1000, from: before, to: gov.tier });
    if (lastWork >= 0) {
      if (lastRendered >= 0) frames.push([ts / 1000, ts - lastRendered]);
      lastRendered = ts;
      n += Math.max(1, Math.ceil((lastWork - 1e-9) / R)); // not done by the next edge: presented on the one after
    } else n++;
  }
  return { frames, tierChanges, loop };
}
const stats = (frames, from, to = Infinity) => {
  const d = frames.filter(([t]) => t >= from && t < to).map(([, dt]) => dt);
  const s = d.slice().sort((a, b) => a - b);
  const mean = d.reduce((a, b) => a + b, 0) / Math.max(1, d.length);
  return { n: d.length, fps: 1000 / mean, mean, p95: s[Math.floor(s.length * 0.95)] ?? 0 };
};
/** The floor holds (mean >= 30 fps, p95 at most one frame of the interval plus the timestamp jitter: a 2-interval 60 Hz frame IS 30 fps). */
const holds = (frames, from) => {
  const s = stats(frames, from);
  return s.n > 0 && s.fps >= 29.9 && s.p95 <= FLOOR_MS + 0.6;
};

// a healthy machine: CPU-bound (the resolution does not help it), 10-19.5 ms a frame on medium: ~50-65 fps without vsync, 40-55 fps on a 60 Hz display (a third of
// its frames miss one edge and take two intervals); never a frame of WORK over 20 ms
const healthy = (tier, scale, ts, r) => {
  const w = (10 + 9.5 * r()) * (COST[tier] / COST.medium);
  return { w, cpu: w * 0.9 };
};
// a machine truly under the floor: 42 ms of work on medium (20-24 fps on any display), main-thread bound
const sub30 = (tier, scale, ts, r) => {
  const w = 42 * (COST[tier] / COST.medium) * (0.95 + 0.1 * r());
  return { w, cpu: w * 0.9 };
};

const RATES = [50, 59.94, 60, 75, 100, 120, 144];

describe('paceFor: a capped frame rate on whole refresh intervals when the floor needs it', () => {
  it('30 fps: every 2nd vsync at 60 and 75 Hz, every 3rd at 100, 4th at 120 / 144, every one at 50 (never fewer frames than the cap)', () => {
    const k = (hz) => paceFor(30, 1000 / hz, FLOOR_MS);
    expect([k(48), k(50), k(60), k(75), k(100), k(120), k(144), k(165), k(240)]).toEqual([1, 1, 2, 2, 3, 4, 4, 5, 8]);
    expect(paceFor(30, 16.683, FLOOR_MS)).toBe(2); // a 59.94 Hz panel
    for (const hz of [48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240]) {
      const iv = paceFor(30, 1000 / hz, FLOOR_MS) * (1000 / hz);
      expect(iv, `${hz} Hz`).toBeLessThanOrEqual(FLOOR_MS + 1e-6); // every frame at or above 30 fps
    }
  });
  it('a 60 cap keeps the exact average (its longer frames never reach the floor); no floor, no refresh known or no cap: the carried due-time', () => {
    for (const hz of [60, 75, 90, 100, 144]) expect(paceFor(60, 1000 / hz, FLOOR_MS), `${hz} Hz`).toBe(0);
    expect(paceFor(30, 1000 / 75, 0)).toBe(0); // no floor (Autowala): as before
    expect(paceFor(30, 0, FLOOR_MS)).toBe(0);
    expect(paceFor(0, 1000 / 75, FLOOR_MS)).toBe(0);
  });
  it('the loop measures the refresh from every rAF tick (also the ones the cap skips) and paces a 30 cap on a 75 Hz display at 37.5 fps, every frame 26.7 ms', () => {
    const gov = mkGov({ tier: 'low' });
    const r = runDisplay({ hz: 75, seconds: 20, cap: 30, gov, work: () => ({ w: 8, cpu: 3 }) });
    expect(r.loop.vsyncMs).toBeCloseTo(1000 / 75, 6);
    expect(r.loop.pace).toBe(2);
    expect(gov.vsyncMs).toBeCloseTo(1000 / 75, 6);
    const s = stats(r.frames, 3);
    expect(s.fps).toBeGreaterThan(37);
    expect(s.p95).toBeLessThan(27.5);
  });
});

describe('a healthy 40-55 fps machine keeps its tier on a vsync display (frames of two intervals are AT 30 fps)', () => {
  for (const hz of RATES) {
    for (const cap of [0, 30]) {
      it(`${hz} Hz, ${cap ? 'capped at 30' : 'uncapped'}: no floor breach, no tier change, nothing marked failed (60 s)`, () => {
        const failed = [];
        const gov = mkGov({ onTierFailed: (t, info) => failed.push([t, info]) });
        const r = runDisplay({ hz, seconds: 60, cap, gov, work: healthy, seed: Math.round(hz * 10) + cap });
        expect(gov.stats().counts.floorBreaches).toBe(0);
        expect(r.tierChanges).toEqual([]);
        expect(failed).toEqual([]);
        expect(gov.tier).toBe('medium');
        expect(holds(r.frames, 2)).toBe(true);
        if (!cap && hz <= 75 && hz > 50) {
          // (it really mixes one- and two-interval frames: the case that used to breach)
          const long = r.frames.filter(([t, dt]) => t > 2 && dt > 1.5 * (1000 / hz)).length;
          expect(long).toBeGreaterThan(r.frames.length * 0.15);
        }
      });
    }
  }
});

describe('a tier the player locked (Graphics: Medium) under the 30 cap', () => {
  for (const hz of [48, 50, 75, 100]) {
    it(`${hz} Hz: its resolution is not sunk to the floor by the cap's own pace (no breach, full resolution after 60 s)`, () => {
      const gov = mkGov({ lockTier: true });
      // pixel bound this time (the scale WOULD move if the governor believed a breach): 6 + 12 s^2 ms
      const r = runDisplay({ hz, seconds: 60, cap: 30, gov, work: (tier, s, ts, rr) => ({ w: (6 + 12 * s * s) * (0.9 + 0.2 * rr()), cpu: 4 }), seed: hz });
      expect(gov.stats().counts.floorBreaches).toBe(0);
      expect(gov.scale).toBe(1);
      expect(holds(r.frames, 3)).toBe(true);
    });
  }
});

describe('a machine truly under 30 fps still drops fast and then holds the floor', () => {
  for (const hz of RATES) {
    for (const cap of [0, 30]) {
      it(`${hz} Hz, ${cap ? 'capped at 30' : 'uncapped'}: a tier step within 3 s, then >= 30 fps (a drop in the first seconds is not written to tier memory)`, () => {
        const failed = [];
        const gov = mkGov({ onTierFailed: (t, info) => failed.push([t, info]) });
        const r = runDisplay({ hz, seconds: 30, cap, gov, work: sub30, seed: Math.round(hz * 7) + cap });
        expect(r.tierChanges.length).toBeGreaterThan(0);
        expect(r.tierChanges[0].t).toBeLessThan(3);
        expect(TIERS.indexOf(gov.tier)).toBeLessThan(TIERS.indexOf('medium'));
        expect(holds(r.frames, 6)).toBe(true);
        // the session never re-enters medium; the next sessions are not told (floorSettleMs: the start's own work; under the cap: capped frames)
        expect(gov.stats().tierFailures[TIERS.indexOf('medium')]).toBeGreaterThan(0);
        expect(failed.filter(([, info]) => info?.floor)).toEqual([]);
      });
    }
  }
});

describe('the floor test on its own (the governor without the loop)', () => {
  it('a 30 cap the loop could not pace (no refresh known: 40 / 26.7 ms alternating, mean 33.3) is judged on the mean: no breach', () => {
    const gov = mkGov({ tier: 'low' });
    gov.setHints({ capFps: 30 });
    expect(gov.floorMs).toBeCloseTo(FLOOR_MS, 9); // the floor itself is not loosened by the cap
    for (let i = 0; i < 1800; i++) gov.frame(i % 2 ? 40 : 1000 / 75 * 2, 3);
    expect(gov.stats().counts.floorBreaches).toBe(0);
    expect(gov.stats().floorOverMs).toBeNull(); // mean only
    expect(gov.tier).toBe('low');
  });
  it('... but a capped frame really under the floor (50 ms) is still a breach', () => {
    const gov = mkGov({ tier: 'low' });
    gov.setHints({ capFps: 30 });
    for (let i = 0; i < 300; i++) gov.frame(50, 45);
    expect(gov.stats().counts.floorBreaches).toBeGreaterThan(0);
  });
  it('the over-the-floor line: 37.5 ms on 60 Hz (two intervals are AT the floor), 34.3 ms on 144 Hz (five intervals, 34.7 ms, are under 30 fps), 34.3 ms with no refresh known', () => {
    const at = (hz) => {
      const gov = mkGov();
      if (hz) gov.vsync(1000 / hz);
      return gov.stats().floorOverMs;
    };
    expect(at(60)).toBeCloseTo(37.5, 6);
    expect(at(144)).toBeCloseTo(FLOOR_MS + 1, 6);
    expect(at(144)).toBeLessThan(5 * (1000 / 144));
    expect(at(0)).toBeCloseTo(FLOOR_MS + 1, 6);
    expect(at(75)).toBeGreaterThan(FLOOR_MS + 1);
    expect(at(75)).toBeLessThan(40); // three 75 Hz intervals (25 fps) are over
    expect(at(50)).toBeLessThan(40);
  });
  it('a 59.94 Hz panel at exactly two intervals a frame (33.37 ms, 29.97 fps) is AT the floor: no breach, nothing marked failed', () => {
    const failed = [];
    const gov = mkGov({ tier: 'low', onTierFailed: (t, info) => failed.push([t, info]) });
    gov.vsync(1000 / 59.94);
    const r = rng(9);
    // the jitter is on the TIMESTAMPS (+-0.4 ms): consecutive frame times are anti-correlated, a window's mean is off by at most 0.8 ms / its frames
    let prev = 0;
    for (let i = 1; i < 1800; i++) {
      const ts = (i * 2000) / 59.94 + (r() * 2 - 1) * 0.4;
      gov.frame(ts - prev, 22);
      prev = ts;
    }
    expect(gov.stats().counts.floorBreaches).toBe(0);
    expect(failed).toEqual([]); // (the 60 fps target may still trade tiers for a 30 fps frame of a main-thread-bound load: that is not the floor's doing)
  });
});

describe('which floor failures reach tier memory (the 7-day bans)', () => {
  // fine on medium (12 ms of main thread) until `at` s, then 42 ms (a heavier scene, a hot laptop): a real, lasting breach
  const late = (at) => (tier, s, ts, r) => {
    const w = (ts < at ? 12 : 42) * (COST[tier] / COST.medium) * (0.95 + 0.1 * r());
    return { w, cpu: w * 0.9 };
  };
  it('a breach after the start has settled (floorSettleMs) is written; uncapped 60 Hz', () => {
    const failed = [];
    const gov = mkGov({ onTierFailed: (t, info) => failed.push([t, info]) });
    runDisplay({ hz: 60, seconds: 40, gov, work: late(20), seed: 11 });
    expect(TIERS.indexOf(gov.tier)).toBeLessThan(TIERS.indexOf('medium'));
    expect(failed.some(([t, info]) => t === 'medium' && info?.floor)).toBe(true);
  });
  it('the same breach under the 30 cap is not written (capped frames), nor one in the first seconds (the load\'s own work)', () => {
    const capped = [];
    const g1 = mkGov({ onTierFailed: (t, info) => capped.push([t, info]) });
    runDisplay({ hz: 60, seconds: 40, cap: 30, gov: g1, work: late(20), seed: 12 });
    expect(TIERS.indexOf(g1.tier)).toBeLessThan(TIERS.indexOf('medium'));
    expect(capped).toEqual([]);
    const early = [];
    const g2 = mkGov({ onTierFailed: (t, info) => early.push([t, info]) });
    runDisplay({ hz: 60, seconds: 40, gov: g2, work: late(0), seed: 13 });
    expect(TIERS.indexOf(g2.tier)).toBeLessThan(TIERS.indexOf('medium'));
    expect(early).toEqual([]);
  });
});
