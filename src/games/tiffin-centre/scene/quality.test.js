import { describe, it, expect } from 'vitest';
import { UNPROVED_START_CAP, QUALITY, QUALITY_ORDER, KNOB_KEYS, STREAM_KNOBS, FLOOR_FPS, BUSY_FACTOR, knob, floorCheck, cpuCeiling, programFamily, pickQuality, lowerQuality, minTier, DRAW_CALL_BUDGET, GFX_GAME_KEY, GFX_GAME_KEY_V1, GFX_MIGRATE_TIERS, migrateGfxMemory, GOVERNOR_OPTIONS, REF_UNITS, SCALE_LADDER, SCALE_MIN, TIER_COST, TIER_REF, TIFFIN_TIER_MODELS, estimateTierMs, recommendStart, shadowEveryFor, deviceTweaks, applyDeviceTweaks, createCompileHold } from './quality.js';
import { MEMORY_PREFIX, createTierMemory } from '../../../platform/gfx/tierMemory.js';

describe('quality tiers', () => {
  it('has min <= lite <= low <= medium <= high on every numeric knob and a pipeline that grows with the tier', () => {
    expect(QUALITY_ORDER).toEqual(['min', 'lite', 'low', 'medium', 'high']);
    const allKeys = Object.keys(QUALITY.low);
    for (const q of QUALITY_ORDER) expect(Object.keys(QUALITY[q]).sort()).toEqual(allKeys.slice().sort());
    const keys = allKeys.filter((k) => !KNOB_KEYS.includes(k));
    for (const key of keys) {
      const vals = QUALITY_ORDER.map((q) => QUALITY[q][key]);
      for (let i = 1; i < vals.length; i++) {
        if (typeof vals[i] === 'number' && key !== 'envInterval') expect(vals[i], `${key} ${QUALITY_ORDER[i]}`).toBeGreaterThanOrEqual(vals[i - 1]);
        // a feature on at one tier stays on at every higher one
        if (typeof vals[i] === 'boolean' && !['nativeAA', 'fxaa'].includes(key) && vals[i - 1]) expect(vals[i], `${key} ${QUALITY_ORDER[i]}`).toBe(true);
      }
    }
    // the env light is refreshed more often (smaller interval) at higher tiers
    for (let i = 1; i < QUALITY_ORDER.length; i++) expect(QUALITY[QUALITY_ORDER[i]].envInterval).toBeLessThan(QUALITY[QUALITY_ORDER[i - 1]].envInterval);
  });

  it('every tier sets every per-stream cost knob, and they never get dearer going down the ladder', () => {
    expect(STREAM_KNOBS).toEqual(['peopleFiles', 'peopleShadows', 'peopleFace', 'peopleLookAt', 'peopleFarAnimHz', 'peopleMax', 'crowd', 'crowdFrames', 'crowdFar', 'vehicleDetail', 'handsReal', 'brainHz', 'hudHz']);
    for (const q of QUALITY_ORDER) for (const k of [...STREAM_KNOBS, 'vehicles']) expect(QUALITY[q][k], `${q}.${k}`).not.toBeUndefined();
    const rank = (v, k) => (typeof v === 'boolean' ? (v ? 1 : 0) : v === 'lo' ? 0 : v === 'hi' ? 1 : k === 'hudHz' && v === 0 ? Infinity : v); // hudHz 0 = every frame
    for (const k of [...STREAM_KNOBS, 'vehicles']) {
      for (let i = 1; i < QUALITY_ORDER.length; i++) expect(rank(QUALITY[QUALITY_ORDER[i]][k], k), `${k} ${QUALITY_ORDER[i]}`).toBeGreaterThanOrEqual(rank(QUALITY[QUALITY_ORDER[i - 1]][k], k));
    }
    expect(['lo', 'hi']).toContain(QUALITY.high.peopleFiles);
    // the floor tier: everything at its cheapest
    const m = QUALITY.min;
    // traffic stays alive on the floor tier: the vehicles share the street's two batched draws, cost ~20 us of CPU for the pool, and detail 0 is ~1k tris each
    // the real hands are the CHEAPER hands (one skinned draw instead of the procedural arm's dozen, 0.87 vs 1.11 ms a frame at 4x CPU: docs/people/hands.md,
    // docs/people/floor-cpu.md), and min shares lite's program family: the floor tier keeps them
    expect([m.peopleFiles, m.peopleShadows, m.peopleFace, m.handsReal, m.brainHz, m.vehicleDetail]).toEqual(['lo', false, 0, true, 10, 0]);
    expect(m.vehicles).toBeLessThanOrEqual(QUALITY.lite.vehicles);
    expect(m.peopleFarAnimHz).toBeLessThanOrEqual(15);
    expect(m.peopleMax).toBeLessThanOrEqual(6);
    expect(m.crowd).toBeLessThanOrEqual(QUALITY.lite.crowd);
    expect(m.hudHz).toBe(15);
    expect([QUALITY.lite.hudHz, QUALITY.low.hudHz, QUALITY.medium.hudHz, QUALITY.high.hudHz]).toEqual([30, 30, 0, 0]); // cpu-floor's hudRate.js: 0 = every frame
    expect(m.envInterval).toBeGreaterThanOrEqual(24); // no env refresh in a shift on the floor tier
  });

  it('program families: min compiles lite\'s programs (a switch between them links nothing); every other tier is its own family', () => {
    expect(programFamily('min')).toBe('lite');
    expect(programFamily('lite')).toBe('lite');
    for (const q of ['low', 'medium', 'high']) expect(programFamily(q)).toBe(q);
    expect(programFamily('ultra')).toBe('ultra');
    // what a family shares: everything three.js puts into a program key
    for (const k of ['post', 'shadow', 'lights', 'normalMaps', 'flatScenery', 'bakedCustomers', 'characters', 'hdr', 'nativeAA', 'clouds', 'stars', 'texSize']) expect(QUALITY.min[k], k).toEqual(QUALITY.lite[k]);
  });
  it('knob() reads a tier\'s knob and falls back for an unknown tier or key', () => {
    expect(knob('min', 'peopleFiles', 'hi')).toBe('lo');
    expect(knob('high', 'brainHz', 1)).toBe(30);
    expect(knob('ultra', 'brainHz', 20)).toBe(20);
    expect(knob('low', 'nope', 7)).toBe(7);
  });

  it('min, the floor tier: lite\'s picture with the cheapest of everything and half resolution as its last rung; no tier caps the frame rate', () => {
    const { min, lite } = QUALITY;
    expect([min.post, min.shadow, min.lights, min.normalMaps, min.pixelRatio, min.msaa, min.nativeAA, min.bakedCustomers, min.flatScenery]).toEqual([false, 0, false, false, 1, 0, false, true, true]);
    expect(min.particles).toBeLessThan(lite.particles);
    expect(min.envInterval).toBeGreaterThan(lite.envInterval);
    expect(SCALE_MIN.min).toBe(0.5);
    for (const q of QUALITY_ORDER) expect(QUALITY[q].fpsCap, q).toBe(0);
    for (const q of QUALITY_ORDER) expect(QUALITY[q].scaleMin, q).toBe(SCALE_MIN[q]);
  });

  it('low has no post, no real lights and no shadows; high has the full pipeline', () => {
    const { low, medium, high } = QUALITY;
    expect([low.post, low.shadow, low.bulbLights, low.lampLights, low.tubeLight, low.lights, low.bloom, low.ao, low.dof, low.shafts]).toEqual([false, 0, 0, 0, false, false, false, false, false, false]);
    expect(low.nativeAA).toBe(true);
    expect([medium.post, medium.bloom, medium.fxaa, medium.ao, medium.dof, medium.msaa]).toEqual([true, true, true, false, false, 0]);
    expect([high.post, high.bloom, high.ao, high.dof, high.msaa, high.fxaa]).toEqual([true, true, true, true, 4, false]);
    expect(medium.shadow).toBe(1024);
    expect(high.shadow).toBe(2048);
    expect(high.bulbLights).toBeGreaterThan(medium.bulbLights);
    expect(medium.texSize).toBeLessThanOrEqual(512);
    expect(high.texSize).toBeLessThanOrEqual(512);
    expect(QUALITY_ORDER.map((q) => QUALITY[q].reflect)).toEqual(['none', 'none', 'none', 'fake', 'planar']);
  });

  it('lite: no post, no shadows, no normal maps, 128 px textures, pixel ratio 1, NO frame cap (a cap at exactly 30 turns every hiccup into a sub-30 frame), merged customers', () => {
    const l = QUALITY.lite;
    expect([l.post, l.shadow, l.normalMaps, l.texSize, l.pixelRatio, l.fpsCap, l.bakedCustomers]).toEqual([false, 0, false, 128, 1, 0, true]);
    expect([l.bloom, l.ao, l.dof, l.fxaa, l.shafts, l.clouds, l.stars, l.lights, l.wires, l.birds]).toEqual([false, false, false, false, false, 0, false, false, false, 0]);
    expect(l.customerMeshBudget).toBeLessThanOrEqual(8);
    expect([l.bakedCustomers, l.flatScenery, QUALITY.low.bakedCustomers, QUALITY.low.flatScenery, QUALITY.medium.bakedCustomers]).toEqual([true, true, true, false, false]);
    for (const q of ['low', 'medium', 'high']) expect(QUALITY[q].fpsCap).toBe(0);
  });

  it('keeps the keys other modules read', () => {
    for (const q of QUALITY_ORDER) {
      for (const key of ['pixelRatio', 'shadow', 'bloom', 'particles', 'vehicles', 'walkers', 'lights', 'shelfDetail', 'wires']) expect(QUALITY[q][key], key).not.toBeUndefined();
    }
    expect(QUALITY.low.particles).toBeLessThan(QUALITY.high.particles);
  });

  it('picks a tier and honours an explicit one', () => {
    expect(pickQuality('high')).toBe('high');
    expect(pickQuality('auto', { mobile: true })).toBe('low');
    expect(pickQuality('auto', { mobile: false, cores: 12 })).toBe('high');
    expect(pickQuality('auto', { mobile: false, cores: 4 })).toBe('medium');
    expect(lowerQuality('high')).toBe('medium');
    expect(lowerQuality('medium')).toBe('low');
    expect(lowerQuality('low')).toBe('lite');
    expect(lowerQuality('lite')).toBe('min');
    expect(lowerQuality('min')).toBe('min');
    expect(minTier('min', 'lite')).toBe('min');
    expect(pickQuality('min')).toBe('min');
    expect(minTier('high', 'low')).toBe('low');
    expect(minTier('lite', 'medium')).toBe('lite');
    expect(pickQuality('lite')).toBe('lite');
    expect(pickQuality('auto', { tier: 'lite' })).toBe('lite');
  });
});

describe('the tier cost model (estimateTierMs, recommendStart)', () => {
  const VP = { w: 1536, h: 864, dpr: 1.25 };
  it('grows with the tier and with the resolution, and a faster machine is estimated faster', () => {
    const ms = (tier, s = 1, units = REF_UNITS) => estimateTierMs(units, tier, VP, s);
    for (let i = 1; i < QUALITY_ORDER.length; i++) expect(ms(QUALITY_ORDER[i])).toBeGreaterThan(ms(QUALITY_ORDER[i - 1]));
    for (const q of QUALITY_ORDER) expect(ms(q, 0.7)).toBeLessThan(ms(q, 1));
    expect(ms('medium', 1, { fillNsPerPx: 0.25, callUs: 1.4 })).toBeLessThan(ms('medium'));
    expect(ms('medium', 1, { fillNsPerPx: 1.1, callUs: 6 })).toBeGreaterThan(ms('medium'));
    expect(estimateTierMs(REF_UNITS, 'nope', VP)).toBe(Infinity);
  });

  it('is a fixed cost plus a pixel cost: halving the pixels does not halve the frame', () => {
    const a = estimateTierMs(REF_UNITS, 'medium', VP, 1);
    const b = estimateTierMs(REF_UNITS, 'medium', VP, Math.SQRT1_2); // half the pixels
    expect(b).toBeGreaterThan(a / 2);
    expect(b).toBeLessThan(a);
  });

  it('starts the reference machine (the dev laptop) on medium at a modest scale, not on low at full resolution', () => {
    const r = recommendStart({ units: REF_UNITS, viewport: VP, capTier: 'medium' });
    expect(r.tier).toBe('medium');
    expect(r.scale).toBeGreaterThanOrEqual(0.7);
    expect(r.ms).toBeLessThanOrEqual((1000 / 60) * 0.9);
  });

  it('a fast machine starts at full resolution, a slow one on a lower tier, a hopeless one on the floor tier; never above the GPU class cap', () => {
    const fast = recommendStart({ units: { fillNsPerPx: 0.1, callUs: 0.6 }, viewport: VP, capTier: 'high' });
    expect(fast.tier).toBe('high');
    expect(fast.scale).toBe(1);
    const capped = recommendStart({ units: { fillNsPerPx: 0.1, callUs: 0.6 }, viewport: VP, capTier: 'medium' });
    expect(capped.tier).toBe('medium');
    const slow = recommendStart({ units: { fillNsPerPx: 1.6, callUs: 9 }, viewport: VP, capTier: 'medium' });
    expect(['min', 'lite', 'low']).toContain(slow.tier);
    // for the 60 fps choice the units are bounded (a calibration taken on a busy machine must not poison the start tier): 25 ns / px and 60 us / call read as
    // 3x and 1.6x the reference ...
    const bounded = recommendStart({ units: { fillNsPerPx: 0.55 * 3, callUs: 3 * 1.6 }, viewport: VP, capTier: 'high' });
    expect(['lite', 'low']).toContain(bounded.tier);
    expect(estimateTierMs({ fillNsPerPx: 25, callUs: 60 }, 'medium', VP, 1)).toBeCloseTo(estimateTierMs({ fillNsPerPx: 0.55 * 3, callUs: 3 * 1.6 }, 'medium', VP, 1), 6);
    // ... but the 30 fps floor check believes a really slow machine: it starts on the floor tier at half resolution, not as a slideshow on lite
    const awful = recommendStart({ units: { fillNsPerPx: 25, callUs: 60 }, viewport: VP, capTier: 'high' });
    expect(awful.tier).toBe('min');
    expect(awful.scale).toBe(SCALE_MIN.min);
  });

  it('prefers a post tier at the good-scale floor over the next tier down at full resolution, and says why', () => {
    // a machine on which medium fits only at ~0.7: it must still start on medium
    const units = { fillNsPerPx: 0.62, callUs: 3.2 };
    const r = recommendStart({ units, viewport: VP, capTier: 'medium' });
    expect(r.tier).toBe('medium');
    expect(r.reasons[0]).toMatch(/medium fits/);
    // with a stricter good-scale floor the same machine drops to low
    const strict = recommendStart({ units, viewport: VP, capTier: 'medium', goodScale: 0.95 });
    expect(strict.tier).not.toBe('medium');
  });

  it('carries the confidence flag through', () => {
    expect(recommendStart({ units: REF_UNITS, viewport: VP, confident: false }).confident).toBe(false);
  });
});

describe('draw-call budgets and the governor tables', () => {
  it('has an increasing per-tier budget below what the heavy tiers were measured at', () => {
    expect(DRAW_CALL_BUDGET).toEqual({ min: 220, lite: 250, low: 350, medium: 700, high: 1000 });
    const b = QUALITY_ORDER.map((q) => DRAW_CALL_BUDGET[q]);
    expect(b).toEqual([...b].sort((x, y) => x - y));
  });

  it('gives every tier a scale floor on the ladder, a cost, and a calibration model; the ladder descends from 1 and the costs rise with the tier', () => {
    expect(SCALE_LADDER[0]).toBe(1);
    expect([...SCALE_LADDER]).toEqual([...SCALE_LADDER].sort((a, b) => b - a));
    for (const q of QUALITY_ORDER) {
      expect(SCALE_MIN[q]).toBeGreaterThanOrEqual(SCALE_LADDER[SCALE_LADDER.length - 1]);
      expect(SCALE_MIN[q]).toBeLessThanOrEqual(1);
      expect(TIER_COST[q]).toBeGreaterThan(0);
      const m = TIFFIN_TIER_MODELS[q];
      expect(m).toBeTruthy();
      expect(m.pixelRatio).toBe(Math.max(QUALITY[q].pixelRatio, 0) > 0 ? QUALITY[q].pixelRatio : 1);
      expect(m.scaleMin).toBe(SCALE_MIN[q]);
      expect(m.post === 0).toBe(!QUALITY[q].post);
    }
    const costs = QUALITY_ORDER.map((q) => TIER_COST[q]);
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
    // the post tiers may go further down the ladder than the 0.7 the old scaler stopped at: a tier change is a bigger loss than a few pixels
    expect(SCALE_MIN.medium).toBeLessThanOrEqual(0.7);
  });

  it('keeps the model order: a model never costs more calls / triangles than the tier above it', () => {
    for (let i = 1; i < QUALITY_ORDER.length; i++) {
      const a = TIFFIN_TIER_MODELS[QUALITY_ORDER[i - 1]];
      const b = TIFFIN_TIER_MODELS[QUALITY_ORDER[i]];
      expect(b.calls).toBeGreaterThanOrEqual(a.calls);
      expect(b.mtris).toBeGreaterThanOrEqual(a.mtris);
      expect(b.layers).toBeGreaterThanOrEqual(a.layers);
    }
  });

  it('lets the scale steps do the work before a tier step: a held frame rate on a 60 Hz display never trips the down threshold', () => {
    expect(GOVERNOR_OPTIONS.downRatio).toBeGreaterThan(1);
    expect(GOVERNOR_OPTIONS.downRatio).toBeLessThanOrEqual(1.1);
    expect(GOVERNOR_OPTIONS.tierDownRatio).toBeGreaterThanOrEqual(1.3); // a tier drop only for a clearly slow frame
    expect(GOVERNOR_OPTIONS.tierDownRatio).toBeLessThanOrEqual(2);
    expect(GOVERNOR_OPTIONS.loadHoldMs).toBeGreaterThanOrEqual(2000);
    expect(GFX_GAME_KEY).toBe('tiffin-centre-v2'); // v2: the ladder gained min and lite lost its cap (docs/GFX_ENGINE.md 6.3)
    expect(GOVERNOR_OPTIONS.floorFps).toBe(30);
    expect(FLOOR_FPS).toBe(30);
  });
  it('a returning player\'s v1 tier memory carries into v2 once: low / medium / high kept, a lite (then a 30 fps tier) decided afresh', () => {
    const m = new Map();
    const st = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) };
    const at = Date.now() - 1000;
    m.set(`${MEMORY_PREFIX}${GFX_GAME_KEY_V1}`, JSON.stringify({ v: 1, e: { 'gpu|m': { t: 'medium', s: 0.9, at }, 'gpu|s': { t: 'lite', s: 1, at } } }));
    expect(GFX_MIGRATE_TIERS).toEqual(['low', 'medium', 'high']);
    expect(migrateGfxMemory(st)).toBe(1);
    const mem = createTierMemory({ game: GFX_GAME_KEY, storage: st });
    expect(mem.get('gpu', 'm')).toMatchObject({ tier: 'medium', scale: 0.9 });
    expect(mem.get('gpu', 's')).toBeNull();
    expect(migrateGfxMemory(st)).toBe(0); // once
    expect(migrateGfxMemory()).toBe(0); // no storage here: nothing, no throw
  });
});

describe('the 30 fps floor check of the start tier', () => {
  const VP = { w: 1536, h: 864, dpr: 1.25 };
  it('the reference machine holds the floor on every tier up to medium at its scale floor; a busy shift costs BUSY_FACTOR more than the calibrated frame', () => {
    // the dev laptop's real reading (fill 0.34 ns/px, calls 81 us: a broken unit) still starts on low at full resolution, not on the floor tier
    const laptop = recommendStart({ units: { fillNsPerPx: 0.338, callUs: 81.2 }, viewport: VP, capTier: 'medium' });
    expect([laptop.tier, laptop.scale]).toEqual(['low', 1]);
    expect(BUSY_FACTOR).toBeGreaterThan(1);
    for (const q of ['min', 'lite', 'low', 'medium']) expect(floorCheck(REF_UNITS, q, VP).ok, q).toBe(true);
    const f = floorCheck(REF_UNITS, 'low', VP);
    expect(f.gpu).toBeCloseTo(estimateTierMs(REF_UNITS, 'low', VP, SCALE_MIN.low) * BUSY_FACTOR, 6);
    expect(f.cpu).toBe(0); // no CPU reading: the GPU side alone
    const g = floorCheck(REF_UNITS, 'low', VP, { cpuFactor: 1 });
    expect(g.cpu).toBe(TIER_REF.low.cpuMs);
    expect(g.ms).toBe(Math.max(g.gpu, g.cpu));
  });
  it('reads a slow draw-call unit a little more pessimistically than the 60 fps estimate (2x, not 1.6x: the unit is too noisy to believe more)', () => {
    const u = { fillNsPerPx: REF_UNITS.fillNsPerPx, callUs: REF_UNITS.callUs * 4 };
    expect(floorCheck(u, 'medium', VP).ms).toBeGreaterThan(floorCheck({ ...u, callUs: REF_UNITS.callUs * 1.6 }, 'medium', VP).ms);
    const r = recommendStart({ units: u, viewport: VP, capTier: 'medium' });
    expect(['min', 'lite', 'low']).toContain(r.tier);
    expect(r.floor.medium).toBeGreaterThan(1000 / 30 * 0.9 * 0.5);
  });
  it('software GL (SwiftShader fills ~20x slower than the iGPU) starts on min at a reduced resolution (the floor estimate picks the scale)', () => {
    const r = recommendStart({ units: { fillNsPerPx: 11, callUs: 6 }, viewport: { w: 1366, h: 768, dpr: 1 }, capTier: 'lite' });
    expect(r.tier).toBe('min');
    expect(r.scale).toBeLessThanOrEqual(0.6);
    expect(r.scale).toBeGreaterThanOrEqual(SCALE_MIN.min);
    expect(r.reasons.join(' ')).toMatch(/would not hold 30 fps/);
  });
  it('a main thread four times slower (an old dual-core laptop: cpuprobe.js) starts on the floor tier, whatever the GPU says', () => {
    const r = recommendStart({ units: REF_UNITS, viewport: VP, capTier: 'medium', cpuFactor: 4 });
    expect(r.tier).toBe('min');
    expect(floorCheck(REF_UNITS, 'low', VP, { cpuFactor: 4 }).ok).toBe(false);
    // twice as slow: the busy main thread of every tier misses 30 fps except ... none: the floor tier is still the best there is
    expect(recommendStart({ units: REF_UNITS, viewport: VP, capTier: 'medium', cpuFactor: 1.4 }).tier).toBe('lite');
  });
  it('a slow main thread starts the floor tier at FULL resolution (the pixels are not what is slow: a lower scale only blurs, every session)', () => {
    for (const f of [2, 3, 4]) {
      const r = recommendStart({ units: REF_UNITS, viewport: VP, capTier: 'medium', cpuFactor: f });
      expect([r.tier, r.scale], `cpu x${f}`).toEqual(['min', 1]);
      expect(r.reasons.join(' ')).toMatch(/main thread is the limit/);
    }
    // the laptop's real (broken-call-unit) reading with a 4x slower CPU: the same
    expect(recommendStart({ units: { fillNsPerPx: 0.338, callUs: 81.2 }, viewport: VP, capTier: 'medium', cpuFactor: 4 }).scale).toBe(1);
    // slow pixels AND a slow CPU: only as low as the pixels stop mattering (the GPU side under the CPU side), not the floor tier's last rung
    const both = recommendStart({ units: { fillNsPerPx: 11, callUs: 6 }, viewport: { w: 1366, h: 768, dpr: 1 }, capTier: 'lite', cpuFactor: 2 });
    expect(both.tier).toBe('min');
    expect(both.scale).toBeGreaterThan(SCALE_MIN.min);
    expect(floorCheck({ fillNsPerPx: 11, callUs: 6 }, 'min', { w: 1366, h: 768, dpr: 1 }, { scale: both.scale }).gpu).toBeLessThanOrEqual(TIER_REF.min.cpuMs * 2);
    // slow pixels alone (software GL, no CPU reading): the floor tier's reduced scale, as before
    expect(recommendStart({ units: { fillNsPerPx: 11, callUs: 6 }, viewport: { w: 1366, h: 768, dpr: 1 }, capTier: 'lite' }).scale).toBeLessThanOrEqual(0.6);
  });
  it('cpuCeiling: the highest tier whose busy main thread holds 30 fps on a CPU that many times slower (no GPU reading needed)', () => {
    expect(cpuCeiling(1)).toBe('medium');
    expect(cpuCeiling(0.5)).toBe('high');
    expect(cpuCeiling(1.4)).toBe('lite');
    expect(cpuCeiling(4)).toBe('min');
  });
  it('an unmeasured first visit on a non-discrete GPU starts no higher than low (a cold switch down from medium held the picture 8.6 s)', () => {
    expect(UNPROVED_START_CAP).toBe('low');
    expect(minTier('medium', UNPROVED_START_CAP)).toBe('low');
    expect(minTier('lite', UNPROVED_START_CAP)).toBe('lite');
  });
  it('every tier has a reference cost, and min is the cheapest', () => {
    for (const q of QUALITY_ORDER) expect(TIER_REF[q], q).toBeTruthy();
    for (let i = 1; i < QUALITY_ORDER.length; i++) expect(estimateTierMs(REF_UNITS, QUALITY_ORDER[i], VP)).toBeGreaterThan(estimateTierMs(REF_UNITS, QUALITY_ORDER[i - 1], VP));
  });
});

describe('shadow refresh interval', () => {
  it('is 1 on tiers that do not allow skipping, and follows the frame time on medium / high only when frames are late', () => {
    expect(shadowEveryFor(QUALITY.low, 0.05)).toBe(1);
    expect(shadowEveryFor(QUALITY.lite, 0.05)).toBe(1);
    expect(shadowEveryFor(QUALITY.medium, 0.0167)).toBe(1);
    expect(shadowEveryFor(QUALITY.medium, 0.022)).toBe(1); // 45 fps: no skipping (it would make the frames alternate)
    expect(shadowEveryFor(QUALITY.medium, 0.03)).toBe(2);
    expect(shadowEveryFor(QUALITY.medium, 0.05)).toBe(3);
    expect(shadowEveryFor(QUALITY.high, 0.05)).toBe(2); // high never skips more than every 2nd frame
    expect(shadowEveryFor(QUALITY.medium, NaN)).toBe(1);
  });
  it('has hysteresis: it does not flip back to every frame until the frame time is clearly better', () => {
    expect(shadowEveryFor(QUALITY.medium, 0.026, 1)).toBe(1);
    expect(shadowEveryFor(QUALITY.medium, 0.026, 2)).toBe(2);
    expect(shadowEveryFor(QUALITY.medium, 0.022, 2)).toBe(1);
    expect(shadowEveryFor(QUALITY.medium, 0.04, 3)).toBe(3);
  });
});

describe('device tweaks to the tier table', () => {
  it('leaves discrete and unidentified GPUs alone and gives an integrated GPU a playable high', () => {
    expect(deviceTweaks(null)).toEqual({});
    expect(deviceTweaks({ renderer: '', discreteGpu: false })).toEqual({});
    expect(deviceTweaks({ renderer: 'NVIDIA GeForce RTX 3060', discreteGpu: true })).toEqual({});
    const igpu = deviceTweaks({ renderer: 'ANGLE (AMD, AMD Radeon(TM) Graphics)', discreteGpu: false });
    expect(igpu.high).toEqual({ msaa: 0, fxaa: true, pixelRatio: 1.1, shadow: 1536 });
    expect(igpu.medium).toBeUndefined();
  });
  it('applies to a table and restores it exactly', () => {
    const table = JSON.parse(JSON.stringify(QUALITY));
    const undo = applyDeviceTweaks({ renderer: 'Intel(R) UHD Graphics 620', discreteGpu: false }, table);
    expect([table.high.msaa, table.high.fxaa, table.high.pixelRatio, table.high.shadow]).toEqual([0, true, 1.1, 1536]);
    expect(table.medium).toEqual(QUALITY.medium);
    undo();
    expect(table).toEqual(QUALITY);
  });
});

describe('compile hold', () => {
  it('holds for a moment after a new program appears and is quiet while the count is steady', () => {
    const h = createCompileHold({ holdSec: 0.5 });
    expect(h.push(100, 0.016)).toBe(false); // the first reading is only a reference
    expect(h.push(100, 0.016)).toBe(false);
    expect(h.push(101, 0.4)).toBe(true); // a program appeared: this frame is a compile stall
    expect(h.push(101, 0.016)).toBe(true); // still inside the window
    expect(h.push(101, 0.2)).toBe(true); // the frame that uses up the hold is held too
    expect(h.holding).toBe(false);
    expect(h.push(101, 0.016)).toBe(false); // judged again
  });
  it('keeps holding while programs keep appearing (the warm-up ramp) and ignores a hidden-tab gap', () => {
    const h = createCompileHold({ holdSec: 0.6 });
    h.push(10, 0.016);
    let held = 0;
    for (let i = 1; i <= 50; i++) if (h.push(10 + i, 0.3)) held++;
    expect(held).toBe(50);
    expect(h.push(60, 60)).toBe(true); // a 60 s gap counts as at most one second
    expect(h.push(60, 1)).toBe(false);
  });
  // (the governor-level behaviour of the hold, "a slow device is still seen, a compile storm is not", is tested with the real governor in adapt.test.js)
});
