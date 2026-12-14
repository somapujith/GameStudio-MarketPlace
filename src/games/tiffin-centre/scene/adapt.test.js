import { describe, it, expect } from 'vitest';
import { MEMORY_EVENT, combineFpsCap, createGovernorFeed, memoryResponse, startTier, usableCalibration } from './adapt.js';
import { createGovernor } from '../../../platform/gfx/governor.js';
import { GOVERNOR_OPTIONS, QUALITY_ORDER, SCALE_LADDER, SCALE_MIN, TIER_COST } from './quality.js';

describe('combineFpsCap', () => {
  it('takes the lower of the tier cap and the hint cap, whichever are set; 0 is uncapped', () => {
    expect(combineFpsCap(0, 0)).toBe(0);
    expect(combineFpsCap(30, 0)).toBe(30);
    expect(combineFpsCap(0, 30)).toBe(30);
    expect(combineFpsCap(30, 24)).toBe(24);
    expect(combineFpsCap(60, 30)).toBe(30);
    expect(combineFpsCap(undefined, undefined)).toBe(0);
  });
});

describe('startTier', () => {
  it('keeps an explicit choice (the capability ceiling IS the choice)', () => {
    expect(startTier({ auto: false, initial: 'low', ceiling: 'high' })).toBe('high');
  });
  it('on Auto uses the lower of the shared layer\'s start and the capability gate\'s ceiling', () => {
    expect(startTier({ auto: true, initial: 'medium', ceiling: 'high' })).toBe('medium');
    expect(startTier({ auto: true, initial: 'high', ceiling: 'low' })).toBe('low'); // a phone: the legacy cap wins
    expect(startTier({ auto: true, initial: 'lite', ceiling: 'medium' })).toBe('lite');
  });
});

describe('memoryResponse (the Android bridge\'s jalebi:memory warnings)', () => {
  const S = { ladder: SCALE_LADDER, scaleMin: SCALE_MIN, tiers: QUALITY_ORDER };
  it('low: one step down, the resolution first (the next rung), only above the tier\'s floor', () => {
    expect(memoryResponse('low', { ...S, tier: 'medium', scale: 1 })).toEqual({ action: 'scale', tier: 'medium', scale: 0.95 });
    expect(memoryResponse('low', { ...S, tier: 'medium', scale: 0.75 })).toEqual({ action: 'scale', tier: 'medium', scale: 0.7 });
    expect(memoryResponse('low', { ...S, tier: 'medium', scale: 0.7 })).toEqual({ action: 'scale', tier: 'medium', scale: 0.6 });
  });
  it('low at the floor of the tier steps the TIER down (the direct tiers have a resolution range too now: min 0.5, lite 0.7, low 0.8)', () => {
    expect(memoryResponse('low', { ...S, tier: 'medium', scale: 0.6 })).toEqual({ action: 'tier', tier: 'low', scale: 1 });
    expect(memoryResponse('low', { ...S, tier: 'high', scale: 0.6 })).toEqual({ action: 'tier', tier: 'medium', scale: 1 });
    expect(memoryResponse('low', { ...S, tier: 'low', scale: 1 })).toEqual({ action: 'scale', tier: 'low', scale: 0.95 });
    expect(memoryResponse('low', { ...S, tier: 'low', scale: 0.8 })).toEqual({ action: 'tier', tier: 'lite', scale: 1 });
    expect(memoryResponse('low', { ...S, tier: 'lite', scale: 0.7 })).toEqual({ action: 'tier', tier: 'min', scale: 1 });
    expect(memoryResponse('low', { ...S, tier: 'min', scale: 0.6 })).toEqual({ action: 'scale', tier: 'min', scale: 0.5 });
  });
  it('critical: the lowest tier (the floor tier, min) at once, from anywhere', () => {
    expect(memoryResponse('critical', { ...S, tier: 'high', scale: 1 })).toEqual({ action: 'tier', tier: 'min', scale: 1 });
    expect(memoryResponse('critical', { ...S, tier: 'medium', scale: 0.8 })).toEqual({ action: 'tier', tier: 'min', scale: 1 });
    expect(memoryResponse('critical', { ...S, tier: 'lite', scale: 1 })).toEqual({ action: 'tier', tier: 'min', scale: 1 });
  });
  it('nothing left to give, an unknown level or tier: none', () => {
    expect(memoryResponse('low', { ...S, tier: 'min', scale: 0.5 }).action).toBe('none');
    expect(memoryResponse('critical', { ...S, tier: 'min', scale: 1 }).action).toBe('none');
    expect(memoryResponse('moderate', { ...S, tier: 'medium', scale: 1 }).action).toBe('none');
    expect(memoryResponse(undefined, { ...S, tier: 'medium', scale: 1 }).action).toBe('none');
    expect(memoryResponse('low', { ...S, tier: 'ultra', scale: 1 }).action).toBe('none');
  });
  it('the event name is the one the bridge fires', () => {
    expect(MEMORY_EVENT).toBe('jalebi:memory');
  });
});

describe('usableCalibration', () => {
  const good = { ok: true, partial: false, missing: [], units: { fillNsPerPx: 0.5, callUs: 3 }, recommended: { tier: 'medium', scale: 0.75, confident: true } };
  it('accepts a complete, confident run', () => {
    expect(usableCalibration(good)).toBe(true);
  });
  it('rejects nothing-at-all, a failed or cancelled run, and a run that could not finish (the sentinel units must never be read as a verdict)', () => {
    expect(usableCalibration(null)).toBe(false);
    expect(usableCalibration(undefined)).toBe(false);
    expect(usableCalibration({ ...good, ok: false })).toBe(false);
    expect(usableCalibration({ ...good, cancelled: true })).toBe(false);
    expect(usableCalibration({ ...good, partial: 'timeout' })).toBe(false);
    expect(usableCalibration({ ...good, missing: ['calls'], units: { fillNsPerPx: 25, callUs: 60 } })).toBe(false);
    expect(usableCalibration({ ...good, recommended: { tier: 'low', scale: 0.7, confident: false } })).toBe(false); // the dev laptop's saturated run: 25 / 60, "not confident"
    expect(usableCalibration({ ...good, recommended: null })).toBe(false);
    expect(usableCalibration({ ...good, units: null })).toBe(false);
  });
});

describe('createGovernorFeed', () => {
  const fakeGov = () => {
    const seen = [];
    return { budgetMs: 16.67, seen, frame: (...a) => (seen.push(a), 7), discontinuity: (ms) => seen.push(['disc', ms]) };
  };

  it('passes the loop\'s refresh measurement to the governor and the governor\'s floor to the loop (the capped pace on whole intervals: gfx loop.js)', () => {
    const gov = createGovernor({ tiers: QUALITY_ORDER, tier: 'low', ...GOVERNOR_OPTIONS });
    const feed = createGovernorFeed(gov, () => 0, { none: 0 });
    expect(feed.floorMs).toBeCloseTo(1000 / 30, 9);
    feed.vsync(1000 / 75);
    expect(gov.vsyncMs).toBeCloseTo(1000 / 75, 9);
    const plain = createGovernorFeed({ budgetMs: 16.67, frame: () => 0 }, () => 0);
    expect(plain.floorMs).toBe(0);
    expect(() => plain.vsync(16.7)).not.toThrow();
  });
  it('passes ordinary frames through and returns what the governor returns', () => {
    const g = fakeGov();
    let progs = 100;
    const feed = createGovernorFeed(g, () => progs, { none: 0 });
    expect(feed.frame(16, 8, 170, 9)).toBe(7);
    expect(g.seen[0]).toEqual([16, 8, 170, 9]);
    expect(feed.stalls).toBe(0);
  });

  it('keeps a compile stall (a new program and a frame over three budgets) from the governor, but not the normal frames next to it', () => {
    const g = fakeGov();
    let progs = 100;
    const feed = createGovernorFeed(g, () => progs, { none: 0 });
    feed.frame(16, 8, 170, 9); // prime the program count
    progs = 101; // a program appeared
    expect(feed.frame(400, 390, 170, -1)).toBe(0); // the first draw of a program that was still linking: 400 ms
    expect(feed.frame(17, 8, 170, 9)).toBe(7); // a normal frame inside the hold still counts
    expect(feed.stalls).toBe(1);
    expect(g.seen.length).toBe(2);
  });

  it('shows the governor nothing while paused (a tier switch or the post-load warm-up is running), and everything again after', () => {
    const g = fakeGov();
    let paused = true;
    const feed = createGovernorFeed(g, () => 100, { none: 0, paused: () => paused });
    for (let i = 0; i < 10; i++) expect(feed.frame(60, 50, 170, 40)).toBe(0);
    expect(g.seen.length).toBe(0);
    paused = false;
    expect(feed.frame(16, 8, 170, 9)).toBe(7);
    expect(g.seen.length).toBe(1);
  });

  it('does not hide a slow device: long frames with NO new program reach the governor', () => {
    const g = fakeGov();
    const feed = createGovernorFeed(g, () => 100, { none: 0 });
    for (let i = 0; i < 5; i++) expect(feed.frame(70, 60, 170, 50)).toBe(7);
    expect(feed.stalls).toBe(0);
  });

  it('with the real governor: a slow device is seen (the scale steps down), the same slow frames in the middle of a compile storm are not', () => {
    const mk = () => {
      const changes = [];
      const gov = createGovernor({ tiers: QUALITY_ORDER, tier: 'medium', refreshHz: 60, lockTier: true, ladder: SCALE_LADDER, scaleMin: SCALE_MIN, onScale: (s) => changes.push(s) });
      return { gov, changes };
    };
    const slow = mk();
    const feed = createGovernorFeed(slow.gov, () => 250);
    for (let i = 0; i < 400; i++) feed.frame(40, -1, 170, -1);
    expect(slow.changes.length).toBeGreaterThan(0);
    // 40 ms frames that are all compile stalls (a program appears every frame, the warm-up ramp)
    const storm = mk();
    let programs = 100;
    const feed2 = createGovernorFeed(storm.gov, () => programs++);
    for (let i = 0; i < 400; i++) feed2.frame(160, -1, 170, -1);
    expect(storm.changes).toEqual([]);
    expect(feed2.stalls).toBeGreaterThan(300);
  });

  it('forwards discontinuities', () => {
    const g = fakeGov();
    const feed = createGovernorFeed(g, () => 0);
    feed.discontinuity(500);
    expect(g.seen[0]).toEqual(['disc', 500]);
  });
});

// the real governor with Tiffin's tables: what the wiring promises (scale steps before tier steps, the ladder, the hold after a change)
describe('the governor with the Tiffin tables', () => {
  const make = (over = {}) => {
    const events = [];
    const gov = createGovernor({
      tiers: QUALITY_ORDER, tier: 'medium', maxTier: 'medium', scale: 1, ladder: SCALE_LADDER, scaleMin: SCALE_MIN, tierCost: TIER_COST,
      refreshHz: 60, ...GOVERNOR_OPTIONS, ...over,
      onScale: (s) => events.push(['scale', s]),
      onTier: (t, info) => events.push(['tier', t, info.scale]),
    });
    return { gov, events };
  };
  const run = (gov, ms, dt, cpu = -1, calls = -1) => {
    for (let t = 0; t < ms; t += dt) gov.frame(dt, cpu, calls);
  };

  it('a GPU-bound overload steps the SCALE down (not the tier) and settles above the floor', () => {
    const { gov, events } = make();
    // a frame that costs 30 ms at scale 1 and scales with area (fill bound)
    let guard = 0;
    while (guard++ < 400 && !(events.length && events.at(-1)[0] === 'scale' && 30 * events.at(-1)[1] ** 2 < 16)) {
      const s = gov.scale;
      gov.frame(Math.max(16.67, 30 * s * s), -1, 170, -1);
    }
    expect(events.filter((e) => e[0] === 'tier')).toEqual([]);
    expect(gov.tier).toBe('medium');
    expect(gov.scale).toBeGreaterThanOrEqual(SCALE_MIN.medium);
    expect(gov.scale).toBeLessThan(1);
  });

  it('a frame that fits the budget changes nothing for a minute', () => {
    const { gov, events } = make();
    run(gov, 60000, 16.67, 6, 170);
    expect(events).toEqual([]);
    expect(gov.scale).toBe(1);
  });

  it('an explicit tier is never changed by the governor', () => {
    const { gov, events } = make({ lockTier: true });
    for (let i = 0; i < 2000; i++) gov.frame(60, 50, 900);
    expect(events.filter((e) => e[0] === 'tier')).toEqual([]);
    expect(gov.tier).toBe('medium');
  });

  it('hold() makes it ignore a stretch of terrible frames (the load, a tier rebuild)', () => {
    const { gov, events } = make();
    gov.hold(3000);
    for (let t = 0; t < 2500; t += 100) gov.frame(100, 90, 170);
    expect(events).toEqual([]);
  });

  // the 30 fps floor with Tiffin's own policy (GOVERNOR_OPTIONS.floorFps): the wiring promise of docs/people/perf-floor.md
  it('the floor: a main-thread-bound 27 fps low (frames the scale cannot shorten) leaves low within 3 s and holds >= 30 fps, never climbing back', () => {
    const { gov, events } = make({ tier: 'low', maxTier: 'medium' });
    const cost = { min: 22, lite: 24, low: 37, medium: 60, high: 70 }; // ms: CPU bound, the tiers differ in draw calls and materials
    let t = 0;
    const late = [];
    while (t < 30000) {
      const dt = cost[gov.tier];
      gov.frame(dt, dt * 0.95, 200, -1);
      t += dt;
      if (t > 3000) late.push(dt);
    }
    const tierSteps = events.filter((e) => e[0] === 'tier');
    expect(tierSteps.length).toBeGreaterThanOrEqual(1);
    expect(['lite', 'min']).toContain(gov.tier);
    expect(late.every((dt) => dt <= 1000 / 30)).toBe(true);
    expect(gov.stats().counts.floorBreaches).toBeGreaterThan(0);
    expect(gov.stats().tierFailures[QUALITY_ORDER.indexOf('low')]).toBeGreaterThan(0);
  });
  it('the floor: lite at a 25 ms mean with one 40 ms frame in six (p95 over 33 ms, but under tierDownRatio) is a breach and leaves lite; a rare spike is not', () => {
    const a = make({ tier: 'lite', maxTier: 'medium' });
    let i = 0;
    for (let t = 0; t < 6000; ) {
      const dt = a.gov.tier === 'lite' ? (++i % 6 === 0 ? 40 : 22) : 18;
      a.gov.frame(dt, dt * 0.9, 200, -1);
      t += dt;
    }
    expect(a.gov.stats().counts.floorBreaches).toBeGreaterThan(0);
    expect(a.gov.tier).toBe('min');
    // the same load without the floor: tierDownRatio (1.6 x 16.7 ms) keeps lite and a sixth of the frames stay under 30 fps
    const c = make({ tier: 'lite', maxTier: 'medium', floorFps: 0 });
    i = 0;
    for (let t = 0; t < 6000; ) {
      const dt = c.gov.tier === 'lite' ? (++i % 6 === 0 ? 40 : 22) : 18;
      c.gov.frame(dt, dt * 0.9, 200, -1);
      t += dt;
    }
    expect(c.gov.tier).toBe('lite');
    const b = make({ tier: 'lite', maxTier: 'medium' });
    i = 0;
    for (let t = 0; t < 6000; ) {
      const dt = ++i % 200 === 0 ? 45 : 24;
      b.gov.frame(dt, dt * 0.9, 200, -1);
      t += dt;
    }
    expect(b.gov.stats().counts.floorBreaches).toBe(0);
  });
});
