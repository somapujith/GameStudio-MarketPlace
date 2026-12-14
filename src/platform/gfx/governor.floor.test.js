// The 30 fps floor (docs/people/perf-floor.md): closed-loop simulations of a slow CPU, a slow GPU, software GL and a laptop that heats up mid-shift. The governor's
// own decisions change the cost of the next frame, as in the game. Pass = the frames hold >= 30 fps within 3 s of the start and stay there, and nothing oscillates.
import { describe, expect, it } from 'vitest';
import { CHANGE_NONE, CHANGE_SCALE, CHANGE_TIER, createGovernor } from './governor.js';

const rng = (seed = 1) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// Tiffin's ladder and policy (scene/quality.js), restated so this file tests the shared governor alone
const TIERS = ['min', 'lite', 'low', 'medium', 'high'];
const COST = { min: 0.85, lite: 1, low: 1.6, medium: 3.3, high: 3.9 };
const SCALE_MIN = { min: 0.5, lite: 0.7, low: 0.8, medium: 0.6, high: 0.6 };
const LADDER = [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.6, 0.5];
const FLOOR_MS = 1000 / 30;
const mk = (o = {}) =>
  createGovernor({ tiers: TIERS, tier: 'medium', tierCost: COST, scaleMin: SCALE_MIN, ladder: LADDER, downRatio: 1.04, tierDownRatio: 1.6, floorFps: 30, ...o });

/**
 * Feeds the governor frames whose cost follows its own decisions. work(tier, scale, tSec) -> ms; cpu(...) -> main-thread ms (default: the CPU is not the limit).
 * vsync false = an uncapped loop (the low-spec harness measures that way); `cap` > 0 = the loop's frame cap (frames sit at the cap interval when they fit).
 */
function simulate(gov, { seconds = 30, work, cpu = null, vsync = false, refreshHz = 60, cap = 0, noise = 0, seed = 3, t0 = 0, holdAt = null }) {
  const rand = rng(seed);
  const interval = 1000 / refreshHz;
  const changes = [];
  const frames = []; // [tSec, dt]
  let t = t0;
  while (t < t0 + seconds * 1000) {
    const ts = t / 1000;
    if (holdAt && Math.abs(ts - holdAt.at) < 1e-9) gov.hold(holdAt.ms);
    const w = Math.max(0.5, work(gov.tier, gov.scale, ts) * (1 + (noise ? (rand() * 2 - 1) * noise : 0)));
    let dt = vsync ? Math.max(interval, Math.ceil((w - 1e-9) / interval) * interval) : Math.max(w, 1);
    if (cap > 0) dt = Math.max(dt, 1000 / cap + (rand() - 0.5) * 1.5);
    const c = cpu ? cpu(gov.tier, gov.scale, ts) : Math.min(w * 0.25, 4);
    const code = gov.frame(dt, c, -1, -1);
    t += dt;
    frames.push([t / 1000, dt]);
    if (code !== CHANGE_NONE) changes.push({ t: t / 1000, code, scale: gov.scale, tier: gov.tier });
  }
  return { changes, frames };
}
/** Frame stats of the frames that END in [from, to) seconds. */
function stats(frames, from, to = Infinity) {
  const d = frames.filter(([t]) => t >= from && t < to).map(([, dt]) => dt);
  const s = d.slice().sort((a, b) => a - b);
  const mean = d.reduce((a, b) => a + b, 0) / Math.max(1, d.length);
  return { n: d.length, mean, fps: 1000 / mean, p95: s[Math.floor(s.length * 0.95)] ?? 0, max: s[s.length - 1] ?? 0 };
}
const tierUps = (changes) => {
  let n = 0;
  for (let i = 1; i < changes.length; i++) if (changes[i].code === CHANGE_TIER && TIERS.indexOf(changes[i].tier) > TIERS.indexOf(changes[i - 1].tier)) n++;
  return n;
};
const lastChange = (r) => (r.changes.length ? r.changes[r.changes.length - 1].t : 0);
/** The floor holds over [from, to): mean >= 30 fps AND p95 <= 33.3 ms (the low-spec harness's pass criterion, without the 100 ms rule: the simulator has no hitches). */
const holds = (r, from, to = Infinity) => {
  const s = stats(r.frames, from, to);
  return s.n > 0 && s.fps >= 30 && s.p95 <= FLOOR_MS + 1e-6;
};

describe('the floor: a slow CPU (an old dual-core laptop)', () => {
  // main-thread bound: the frame does not move with the render scale, it moves with the tier (draw calls, materials, people)
  const work = (tier) => 12 * COST[tier]; // medium 39.6 ms = 25 fps, low 19.2 ms
  const cpu = (tier) => 12 * COST[tier] * 0.95;
  it('starts on medium at 25 fps, takes the tier down within 3 s and holds >= 30 fps for a minute without another change', () => {
    const gov = mk();
    const r = simulate(gov, { seconds: 60, work, cpu });
    expect(gov.tier).toBe('low');
    expect(r.changes.filter((c) => c.code === CHANGE_TIER)[0].t).toBeLessThan(3);
    expect(holds(r, 3)).toBe(true);
    expect(tierUps(r.changes)).toBe(0);
    expect(gov.stats().counts.floorBreaches).toBeGreaterThan(0);
  });
  it('a spiky 41 fps medium (every 5th frame 40 ms: p95 over 33 ms): the floor takes the tier down; without it tierDownRatio keeps the picture and a fifth of the frames miss 30 fps', () => {
    const spiky = () => {
      let i = 0;
      return (tier) => (++i % 5 === 0 ? 40 : 20) * (COST[tier] / COST.medium);
    };
    const withFloor = mk();
    const wa = spiky();
    const a = simulate(withFloor, { seconds: 40, work: wa, cpu: (tier) => 20 * (COST[tier] / COST.medium) });
    expect(withFloor.tier).toBe('low');
    expect(holds(a, 3)).toBe(true);
    const without = mk({ floorFps: 0 });
    const wb = spiky();
    const b = simulate(without, { seconds: 40, work: wb, cpu: (tier) => 20 * (COST[tier] / COST.medium) });
    expect(without.tier).toBe('medium');
    expect(holds(b, 3)).toBe(false);
  });
  it('a CPU four times slower than that (8 fps on medium) jumps straight to the tier that fits instead of one switch at a time', () => {
    const gov = mk();
    const slow = (tier) => 48 * COST[tier]; // medium 158 ms; min 40.8 ms (still slow), lite 48
    const r = simulate(gov, { seconds: 30, work: slow, cpu: (t) => slow(t) * 0.95 });
    const tierSteps = r.changes.filter((c) => c.code === CHANGE_TIER);
    expect(tierSteps[0].tier).toBe('min'); // one switch, not three
    expect(tierSteps.length).toBe(1);
  });
});

describe('the floor: a slow GPU (pixel bound: a 1440p panel on an iGPU)', () => {
  const work = (tier, s) => 3 + 57 * s * s * (COST[tier] / COST.medium); // medium@1 60 ms = 16 fps, medium@0.6 23.5 ms
  it('settles >= 30 fps within 3 s through the resolution, keeps the tier, and stays (60 s)', () => {
    const gov = mk();
    const r = simulate(gov, { seconds: 60, work, cpu: () => 3 });
    expect(gov.tier).toBe('medium');
    expect(gov.scale).toBeLessThan(1);
    expect(lastChange(r)).toBeLessThan(3);
    expect(holds(r, 3)).toBe(true);
  });
  it('software GL (a slideshow on the starting tier) goes to the floor tier at its lowest scale at once, then holds 30 fps', () => {
    const gov = mk();
    const soft = (tier, s) => 3 + 300 * s * s * (COST[tier] / COST.medium); // medium@1 303 ms: every frame is over maxDtMs (250)
    const r = simulate(gov, { seconds: 30, work: soft, cpu: () => 3 });
    expect(gov.tier).toBe('min');
    expect(gov.stats().counts.slideshows).toBe(1);
    expect(r.changes[0].t).toBeLessThan(3);
    expect(holds(r, 3)).toBe(true);
    expect(gov.scale).toBeLessThanOrEqual(0.6);
  });
  it('three long frames right after a tab resume / a resize (discontinuity) are not a slideshow; a slideshow that goes on after it still is', () => {
    const failed = [];
    const g2 = mk({ tier: 'low', onTierFailed: (t) => failed.push(t) });
    simulate(g2, { seconds: 10, work: () => 12, cpu: () => 3 }); // settled and fine
    g2.discontinuity(500); // the loop: the tab was shown again (or the canvas re-allocated)
    for (let i = 0; i < 3; i++) expect(g2.frame(300, 3)).toBe(CHANGE_NONE); // the first frames after a resume re-upload and re-link: long
    expect(g2.tier).toBe('low');
    expect(g2.stats().counts.slideshows).toBe(0);
    expect(failed).toEqual([]);
    // ... back to normal: nothing happened
    simulate(g2, { seconds: 5, work: () => 12, cpu: () => 3, t0: 20000 });
    expect(g2.tier).toBe('low');
    // a real slideshow (frames keep coming at 300 ms well past the hold) is still acted on
    g2.discontinuity(500);
    let code = CHANGE_NONE;
    for (let i = 0; i < 8 && code === CHANGE_NONE; i++) code = g2.frame(300, 3);
    expect(code).toBe(CHANGE_TIER);
    expect(g2.tier).toBe('min');
  });
  it('a slideshow inside a hold (the load, a tier switch compiling) is not acted on', () => {
    const gov = mk({ warmupMs: 5000 });
    const r = simulate(gov, { seconds: 1.5, work: () => 300, cpu: () => 3 });
    expect(r.changes).toEqual([]);
    expect(gov.tier).toBe('medium');
  });
});

describe('the floor: thermal throttling (a laptop that heats up mid-shift)', () => {
  // fine on low at first (11 ms), then the clocks fall over 40 s until every frame costs 4x as much, and stay there
  const heat = (ts) => 1 + 3 * Math.min(1, Math.max(0, (ts - 10) / 40));
  const work = (tier, s, ts) => (4 + 7 * s * s) * (COST[tier] / COST.low) * heat(ts);
  it('follows the drift down, never drops under 30 fps for more than a moment, never climbs back into a tier it left', () => {
    const gov = mk({ tier: 'low' });
    const r = simulate(gov, { seconds: 120, work, cpu: (tier, s, ts) => 3 * heat(ts), noise: 0.05 });
    // second by second after the start: at most a few seconds in two minutes where the floor was missed (the moments the drift crosses a rung)
    let missed = 0;
    for (let a = 3; a < 120; a += 1) if (!holds(r, a, a + 1)) missed++;
    expect(missed).toBeLessThanOrEqual(4);
    expect(holds(r, 60)).toBe(true); // hot and settled
    expect(tierUps(r.changes)).toBe(0);
    expect(TIERS.indexOf(gov.tier)).toBeLessThan(TIERS.indexOf('low'));
  });
});

describe('the floor: no oscillation', () => {
  it('a noisy load sitting right at 30 fps is pushed clearly under the floor once and left there (60 s)', () => {
    const gov = mk({ tier: 'low' });
    const work = (tier, s) => (6 + 26 * s * s) * (COST[tier] / COST.low); // low@1 32 ms +-12 %: mean ~31 fps, many frames over 33.3
    const r = simulate(gov, { seconds: 60, work, noise: 0.12, cpu: () => 4 });
    expect(holds(r, 5)).toBe(true);
    expect(r.changes.length).toBeLessThanOrEqual(3);
    expect(tierUps(r.changes)).toBe(0);
  });
  it('a tier left because of the floor is never re-entered in the session, even when the load drops back (no ping-pong)', () => {
    const gov = mk({ tier: 'low', tierUpHoldMs: 5000, floorQuietMs: 10000 });
    const work = (tier, s, ts) => (ts < 20 ? 40 : 6) * (COST[tier] / COST.low);
    const r = simulate(gov, { seconds: 120, work, cpu: (tier, s, ts) => (ts < 20 ? 38 : 5) * (COST[tier] / COST.low) });
    const downs = r.changes.filter((c) => c.code === CHANGE_TIER);
    expect(downs[0].tier).toBe('lite');
    expect(r.changes.some((c) => c.code === CHANGE_TIER && c.tier === 'low' && c.t > downs[0].t)).toBe(false);
    expect(gov.stats().tierFailures[TIERS.indexOf('low')]).toBeGreaterThan(0);
  });
  it('no tier up for floorQuietMs after a breach, and a tier up must be predicted well under the floor interval', () => {
    const gov = mk({ tier: 'lite', tierUpHoldMs: 3000, floorQuietMs: 30000 });
    // lite breaches at first (40 ms), then the load collapses to 3 ms: an up is predicted, but not before 30 s after the last breach
    const work = (tier, s, ts) => (ts < 4 ? 40 : 3) * (COST[tier] / COST.lite);
    const r = simulate(gov, { seconds: 60, work, cpu: (tier, s, ts) => (ts < 4 ? 38 : 2) });
    const ups = r.changes.filter((c, i) => c.code === CHANGE_TIER && i > 0 && TIERS.indexOf(c.tier) > TIERS.indexOf(r.changes[i - 1].tier));
    for (const u of ups) expect(u.t).toBeGreaterThan(4 + 30);
  });
});

describe('the floor: nothing left to give', () => {
  it('on the floor tier, CPU bound under 30 fps: the sharpness comes back (the main thread fills the frame), one scale step down is tried and restored, then the resolution is left alone (no pumping; 60 s)', () => {
    const gov = mk({ tier: 'min', scale: 0.85 });
    const r = simulate(gov, { seconds: 60, work: () => 40, cpu: () => 38 });
    expect(gov.tier).toBe('min');
    const scaleSteps = r.changes.filter((c) => c.code === CHANGE_SCALE);
    expect(scaleSteps.length).toBeLessThanOrEqual(5); // 0.85 -> 0.9 -> 0.95 -> 1 (sharpened), down once, restored once
    expect(r.changes.filter((c) => c.t > 15)).toEqual([]);
    expect(gov.scale).toBe(1);
    expect(gov.stats().counts.floorBreaches).toBeGreaterThan(10); // it keeps seeing the breach ...
  });
  it('two hitches among the first frames of a fresh record (after a change) are not a breach; the same share kept up for a second is', () => {
    const gov = mk({ tier: 'low', warmupMs: 0 });
    gov.vsync(1000 / 60); // (the first 100 ms after a new refresh interval are skipped)
    for (let i = 0; i < 6; i++) gov.frame(1000 / 60, 12);
    for (let i = 0; i < 12; i++) gov.frame(1000 / 60, 12);
    gov.frame(60, 12);
    gov.frame(60, 12); // 2 of the window's 20 frames over (10 %), its mean 21 ms: "breached" before (a 47 fps machine dropped its tier cold on the real GPU)
    for (let i = 0; i < 6; i++) gov.frame(1000 / 60, 12);
    expect(gov.stats().counts.windows).toBe(1);
    expect(gov.stats().counts.floorBreaches).toBe(0);
    // a real spiky load: every 6th frame 50 ms (17 %), for two seconds
    for (let i = 0; i < 120; i++) gov.frame(i % 6 === 0 ? 50 : 1000 / 60, 12);
    expect(gov.stats().counts.floorBreaches).toBeGreaterThan(0);
  });
  it('... and a spiky, mostly-fine floor tier (p50 14 ms, every 4th frame 45 ms) is not pumped either', () => {
    const gov = mk({ tier: 'min', scale: 0.85 });
    let i = 0;
    const r = simulate(gov, { seconds: 60, work: () => (++i % 4 === 0 ? 45 : 14), cpu: () => 12 });
    // (two tries and the restore in the first 3 s: the slow-frame share needs a second of frames before it speaks, so the 60 fps target tries first; then
    // nothing for the rest of the minute)
    expect(r.changes.filter((c) => c.code === CHANGE_SCALE).length).toBeLessThanOrEqual(3);
    expect(r.changes.filter((c) => c.t > 5)).toEqual([]);
    expect(gov.scale).toBe(0.85);
  });
});

describe('a frame bound by the main thread: the resolution comes back, and the settled rung is remembered', () => {
  // machine B (a CPU 4x slower): 40 ms of main thread whatever the resolution; the GPU part is small. vsync 60 Hz: 50 ms frames (the frame minus the main thread
  // is the wait for the edge, not GPU work)
  const work = (tier, s) => Math.max(40, 2 + 6 * s * s) + 1;
  it('started on the floor tier at half resolution (the old start for a slow CPU), it climbs back to full resolution and reports the rung as settled', () => {
    const stable = [];
    const gov = mk({ tier: 'min', scale: 0.5, stableSaveMs: 30000, onStable: (i) => stable.push(i) });
    const r = simulate(gov, { seconds: 90, work, cpu: () => 40, vsync: true });
    expect(gov.tier).toBe('min');
    expect(gov.scale).toBe(1);
    expect(r.changes.find((c) => c.scale === 1).t).toBeLessThan(20);
    expect(gov.stats().counts.sharpen).toBeGreaterThan(0);
    // over budget and under the floor all along (nothing left to give), yet remembered: the next session starts here instead of probing and blurring again
    expect(stable.length).toBeGreaterThan(0);
    expect(stable[0]).toMatchObject({ tier: 'min', scale: 1, settled: true });
  });
  it('a sharper rung that costs frame time is undone and not retried (no pumping)', () => {
    // 30 ms of main thread, the GPU grows with the pixels: fine up to 0.7 (31 ms), 0.75 makes the frame 50 ms on 60 Hz
    const gov = mk({ tier: 'min', scale: 0.5 });
    const r = simulate(gov, { seconds: 60, work: (tier, s) => Math.max(30, 2 + 60 * s * s) + 1, cpu: () => 30, vsync: true });
    expect(gov.scale).toBe(0.7);
    expect(r.changes.filter((c) => c.t > 15).length).toBeLessThanOrEqual(1);
  });
  it('a pixel-bound frame is not sharpened (the main thread is a small part of it)', () => {
    const gov = mk({ tier: 'min', scale: 0.5 });
    simulate(gov, { seconds: 30, work: (tier, s) => 2 + 120 * s * s, cpu: () => 4, vsync: true }); // 0.5: 32 ms
    expect(gov.scale).toBe(0.5);
    expect(gov.stats().counts.sharpen).toBe(0);
  });
  it('without a floor (Autowala) nothing of this happens: the scale stays where the start put it and nothing is reported over budget', () => {
    const stable = [];
    const gov = mk({ tier: 'min', scale: 0.5, floorFps: 0, onStable: (i) => stable.push(i) });
    simulate(gov, { seconds: 90, work, cpu: () => 40, vsync: true });
    expect(gov.scale).toBe(0.5);
    expect(gov.stats().counts.sharpen).toBe(0);
    expect(stable).toEqual([]);
  });
});

describe('the floor: a capped frame rate and a fast machine', () => {
  it('a player cap of 30 fps: frames sit AT 33.3 ms (+- jitter) and that is not a breach', () => {
    const gov = mk({ tier: 'low' });
    gov.setHints({ capFps: 30 });
    const r = simulate(gov, { seconds: 30, work: () => 12, cap: 30, cpu: () => 3 });
    expect(gov.stats().counts.floorBreaches).toBe(0);
    expect(r.changes).toEqual([]);
    // the floor itself stays 30 fps under a 30 cap (no slack on the interval: the jitter allowance and the loop's whole-interval pacing do that job,
    // governor.vsync.test.js); a cap BELOW the floor rate makes the cap's interval the floor
    expect(gov.floorMs).toBeCloseTo(FLOOR_MS, 9);
    gov.setHints({ capFps: 24 });
    expect(gov.floorMs).toBeCloseTo(1000 / 24, 9);
  });
  it('a fast machine still aims at 60 fps and the best picture: a load that fits changes nothing, the floor never fires', () => {
    const gov = mk({ tier: 'high' });
    const r = simulate(gov, { seconds: 60, work: (tier, s) => 2 + 10 * s * s, vsync: true, cpu: () => 3 });
    expect(r.changes).toEqual([]);
    expect([gov.tier, gov.scale]).toEqual(['high', 1]);
    expect(gov.stats().counts.floorBreaches).toBe(0);
  });
  it('a machine between 30 and 60 fps keeps its tier (the 60 fps target alone never trades the picture for a 40 fps frame)', () => {
    const gov = mk();
    const r = simulate(gov, { seconds: 40, work: () => 24, cpu: () => 22 }); // 41 fps, CPU bound: the scale cannot help, the floor is not at risk
    expect(gov.tier).toBe('medium');
    expect(gov.scale).toBe(1);
    expect(gov.stats().counts.floorBreaches).toBe(0);
    expect(r.changes.filter((c) => c.code === CHANGE_TIER)).toEqual([]);
  });
});

describe('a tier up the game refuses (its programs are not built: the switch would hold the picture still)', () => {
  it('canTierUp false: no switch, onHeadroom once per rung after headroomHoldMs of calm', () => {
    const seen = [];
    const gov = mk({ tier: 'low', tierUpHoldMs: 5000, headroomHoldMs: 8000, canTierUp: () => false, onHeadroom: (tier, info) => seen.push([tier, info.from]) });
    const r = simulate(gov, { seconds: 40, work: () => 3, cpu: () => 2 });
    expect(r.changes.filter((c) => c.code === CHANGE_TIER)).toEqual([]);
    expect(seen).toEqual([['medium', 'low']]);
    expect(gov.stats().counts.headroom).toBe(1);
  });
  it('a pending promotion survives a 60 fps scale dip and its way back (onStable says so), and a floor breach on the tier cancels it', () => {
    const stable = [];
    const head = [];
    const gov = mk({
      tier: 'low', tierUpHoldMs: 5000, headroomHoldMs: 8000, stableSaveMs: 3000, canTierUp: () => false,
      onHeadroom: (tier) => head.push(tier), onStable: (info) => stable.push({ tier: info.tier, scale: info.scale, promotion: info.promotion }),
    });
    simulate(gov, { seconds: 20, work: () => 3, cpu: () => 2 }); // calm: stable at 3 s (nothing pending), headroom at ~8 s
    expect(head).toEqual(['medium']);
    expect(stable).toEqual([{ tier: 'low', scale: 1, promotion: null }]);
    // a busy moment the 60 fps target answers with the resolution (pixel bound, ~22 ms: under the floor's interval), then calm again
    simulate(gov, { seconds: 4, work: (tier, s) => 2 + 20 * s * s, cpu: () => 2, t0: 20000 });
    expect(gov.scale).toBeLessThan(1);
    simulate(gov, { seconds: 20, work: () => 3, cpu: () => 2, t0: 24000 });
    expect(gov.scale).toBe(1);
    expect(stable.length).toBeGreaterThan(1);
    for (const s of stable.slice(1)) expect(s.promotion).toBe('medium'); // the game keeps the promoted tier in memory
    expect(gov.stats().counts.floorBreaches).toBe(0);
    // now the tier itself misses 30 fps (pixel bound, 45 ms): the promotion is cancelled; the next stable report is plain again
    simulate(gov, { seconds: 2, work: (tier, s) => 2 + 43 * s * s, cpu: () => 2, t0: 44000 });
    expect(gov.stats().counts.floorBreaches).toBeGreaterThan(0);
    const n = stable.length;
    simulate(gov, { seconds: 15, work: () => 3, cpu: () => 2, t0: 46000 });
    expect(stable.length).toBeGreaterThan(n);
    expect(stable[n].promotion).toBeNull();
  });
  it('canTierUp true: the old behaviour (a predicted tier up after the calm)', () => {
    const gov = mk({ tier: 'low', tierUpHoldMs: 5000, canTierUp: () => true });
    simulate(gov, { seconds: 40, work: () => 3, cpu: () => 2 });
    expect(TIERS.indexOf(gov.tier)).toBeGreaterThan(TIERS.indexOf('low'));
  });
});

describe('the floor is off by default (Autowala and any game that does not ask for it behave as before)', () => {
  it('floorFps 0: no breach is ever counted and a slideshow is only a discontinuity', () => {
    const gov = createGovernor({ tiers: ['low', 'medium', 'high'], tier: 'medium' });
    const r = simulate(gov, { seconds: 10, work: () => 300 });
    expect(gov.stats().counts.floorBreaches).toBe(0);
    expect(gov.stats().counts.slideshows).toBe(0);
    expect(r.changes).toEqual([]);
    expect(gov.floorMs).toBe(0);
  });
});

describe('a scale step is still the first lever when the pixels are the problem', () => {
  it('a breach with resolution to give steps the scale, not the tier', () => {
    const gov = mk();
    const r = simulate(gov, { seconds: 10, work: (tier, s) => 2 + 36 * s * s, cpu: () => 2 }); // medium@1 38 ms, @0.7 19.6 ms
    expect(r.changes[0].code).toBe(CHANGE_SCALE);
    expect(gov.tier).toBe('medium');
    expect(holds(r, 3)).toBe(true);
  });
});
