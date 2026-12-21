// Pure parts of the UI kit: painted icon map + probe, motion maths, ui sounds, ornament geometry.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blessingIconUrl, iconKnown, iconUrl, onIconKnown, primeIcons, probeIcon, resetIconCache } from './icons.js';
import { BEAT, countAt, countDuration, easeOutBack, easeOutCubic, stagger } from './motion.js';
import { INK_KINDS, fleckSpecs, inkClass, inkStyle, rand32 } from './ink.js';
import { GIVER_TONE, KINDS, PRESETS, createField, fadeOf, groupsFor, spawn, stepField } from './ambient.js';
import { UI_SOUNDS, resetUiSound, uiSound } from './sound.js';
import { petal, rot } from './Ornaments.jsx';

const res = (ok, type) => ({
  ok,
  headers: { get: (k) => (k === 'content-type' ? type : null) },
});

describe('painted icon map', () => {
  beforeEach(() => resetIconCache());
  it('builds URLs per kind, with aliases', () => {
    expect(iconUrl('blessings', 'indra-strike')).toBe('/art/eternal-wars/icons/blessings/indra-strike.webp');
    expect(iconUrl('currency', 'coin')).toBe('/art/eternal-wars/icons/currency/gold.webp');
    expect(iconUrl('slots', 'divine')).toBe('/art/eternal-wars/icons/slots/cast.webp');
    expect(iconUrl('weapons', 'Khadga')).toBe('/art/eternal-wars/icons/weapons/khadga.webp');
    expect(iconUrl('nope', 'x')).toBeNull();
    expect(iconUrl('blessings', '')).toBeNull();
    expect(iconUrl('blessings', '../../etc')).toBe('/art/eternal-wars/icons/blessings/etc.webp');
  });
  it('maps a blessing (and a forge ember) to its icon', () => {
    expect(blessingIconUrl({ id: 'alliance-indra-vishasura-1' })).toBe('/art/eternal-wars/icons/blessings/alliance-indra-vishasura-1.webp');
    expect(blessingIconUrl({ id: 'ember-keen', kind: 'ember', side: 'forge' })).toBe('/art/eternal-wars/icons/weapons/khadga.webp');
    expect(blessingIconUrl(null)).toBeNull();
  });
  it('probes once with HEAD and only trusts image/* (the SPA fallback answers 200 text/html)', async () => {
    const fetchFn = vi.fn(async (url) => (url.includes('here') ? res(true, 'image/webp') : res(true, 'text/html')));
    expect(await probeIcon('/a/here.webp', fetchFn)).toBe(true);
    expect(await probeIcon('/a/here.webp', fetchFn)).toBe(true);
    expect(await probeIcon('/a/missing.webp', fetchFn)).toBe(false);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn.mock.calls[0][1]).toEqual({ method: 'HEAD' });
    expect(iconKnown('/a/here.webp')).toBe(true);
    expect(iconKnown('/a/missing.webp')).toBe(false);
    expect(iconKnown('/a/never.webp')).toBeUndefined();
  });
  it('shares one request between callers, survives errors and tells subscribers', async () => {
    let resolve;
    const fetchFn = vi.fn(() => new Promise((r) => (resolve = r)));
    const seen = vi.fn();
    onIconKnown('/b.webp', seen);
    const p1 = probeIcon('/b.webp', fetchFn);
    const p2 = probeIcon('/b.webp', fetchFn);
    await Promise.resolve();
    resolve(res(true, 'image/webp'));
    expect(await p1).toBe(true);
    expect(await p2).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledWith(true);
    expect(await probeIcon('/c.webp', () => Promise.reject(new Error('offline')))).toBe(false);
    expect(await probeIcon('/d.webp', null)).toBe(false);
    expect(await probeIcon(null)).toBe(false);
    primeIcons(['/e.webp']);
    expect(iconKnown('/e.webp')).toBe(true);
  });
});

describe('motion', () => {
  it('eases and counts up to the exact target', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875);
    expect(easeOutBack(1)).toBeCloseTo(1);
    expect(easeOutBack(0.6)).toBeGreaterThan(1); // overshoots
    expect(countAt(0, 100, 0, 500)).toBe(0);
    expect(countAt(0, 100, 250, 500)).toBe(88);
    expect(countAt(0, 100, 500, 500)).toBe(100);
    expect(countAt(0, 100, 9999, 500)).toBe(100);
    expect(countAt(10, 4, 0, 0)).toBe(4);
    expect(countAt('x', 7, 100, 500)).toBeGreaterThanOrEqual(0);
  });
  it('takes longer for bigger numbers, within bounds, and staggers children', () => {
    expect(countDuration(0, 1)).toBeGreaterThanOrEqual(250);
    expect(countDuration(0, 100)).toBeGreaterThan(countDuration(0, 4));
    expect(countDuration(0, 1e9)).toBe(1100);
    expect(stagger(2)).toEqual({ '--i': 2, animationDelay: '90ms' });
    expect(stagger(1, 100).animationDelay).toBe('145ms');
  });
});

describe('ui sounds', () => {
  beforeEach(() => resetUiSound());
  it('emits ui:sound with a known id and thins out rapid hovers', () => {
    const ctx = { emit: vi.fn() };
    expect(uiSound(ctx, 'confirm', null, 0)).toBe(true);
    expect(ctx.emit).toHaveBeenCalledWith('ui:sound', { id: 'confirm' });
    expect(uiSound(ctx, 'hover', { menu: 'pause' }, 100)).toBe(true);
    expect(uiSound(ctx, 'hover', null, 110)).toBe(false);
    expect(uiSound(ctx, 'hover', null, 200)).toBe(true);
    expect(uiSound(ctx, 'boom', null, 300)).toBe(false);
    expect(uiSound(null, 'confirm')).toBe(false);
    expect(UI_SOUNDS).toEqual(['hover', 'confirm', 'back', 'open', 'close', 'tick', 'error', 'reward']);
  });
  it('is harmless when a listener throws', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ctx = {
      emit: () => {
        throw new Error('x');
      },
    };
    expect(uiSound(ctx, 'back', null, 0)).toBe(true);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('ornament geometry', () => {
  it('rotates points and draws closed petals', () => {
    expect(rot(10, 0, 90)).toEqual([0, 10]);
    expect(rot(5, 0, 180, 5, 5)).toEqual([5, 10]);
    const d = petal(32, 32, 6, 30, 8, 0);
    expect(d.startsWith('M32 26C')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(d).toContain('32 2');
  });
});

// ---- motion kit (UI motion): ink flecks, the ambient field

describe('ink kit', () => {
  it('names every sheet the generator makes, with its frame count', () => {
    expect(INK_KINDS).toMatchObject({ 'burst-c': 9, stroke: 8, flood: 10 });
    expect(inkClass('stroke')).toBe('ew-ink ew-ink--stroke');
    expect(inkClass('nope')).toBe('ew-ink ew-ink--burst-c');
    expect(inkClass('flood', 'out')).toBe('ew-ink-out ew-ink--flood');
    expect(inkStyle(280.4, 50)).toEqual({ '--ink-ms': '280ms', '--ink-delay': '50ms' });
  });
  it('throws flecks deterministically, in the asked direction', () => {
    const a = fleckSpecs(12, 3, { dir: -90, arc: 60, spread: 3 });
    expect(a).toEqual(fleckSpecs(12, 3, { dir: -90, arc: 60, spread: 3 }));
    expect(a).toHaveLength(12);
    for (const f of a) {
      expect(f.dy).toBeLessThan(0); // up
      expect(Math.hypot(f.dx, f.dy)).toBeLessThanOrEqual(3 * 1.4 + 0.01);
    }
    expect(fleckSpecs(4, 4)).not.toEqual(fleckSpecs(4, 5));
  });
  it('rand32 stays in [0, 1)', () => {
    const r = rand32(9);
    for (let i = 0; i < 200; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
  it('keeps the beat hierarchy (hover < portrait < bubble < panel < banner hold)', () => {
    expect(BEAT.hover).toBeLessThan(BEAT.portraitIn);
    expect(BEAT.portraitIn).toBeLessThan(BEAT.bubbleIn);
    expect(BEAT.bubbleIn).toBeLessThanOrEqual(BEAT.inkLead + BEAT.panelInk);
    expect(BEAT.exitInk).toBeLessThan(BEAT.panelInk);
    expect(BEAT.inputOpen).toBeGreaterThan(BEAT.inkLead + BEAT.panelInk);
  });
});

describe('ambient field', () => {
  it('scales counts with the tier, keeps at least one of each kind, and shows nothing on reduced motion', () => {
    const med = groupsFor('title', { tier: 'medium' });
    const low = groupsFor('title', { tier: 'low' });
    expect(med.map((g) => g.n)).toEqual(PRESETS.title.map(([, n]) => n));
    low.forEach((g, i) => {
      expect(g.n).toBeGreaterThanOrEqual(1);
      expect(g.n).toBeLessThanOrEqual(med[i].n);
    });
    expect(groupsFor('title', { reduced: true })).toEqual([]);
  });
  it('tints the offer with the giver and swaps in its own spark kind', () => {
    const g = groupsFor('offer', { giver: 'varuna' });
    expect(g[0]).toMatchObject({ kind: GIVER_TONE.varuna.spark, tone: 'water' });
    expect(g[1].tone).toBe('water');
    expect(groupsFor('offer', {})[0]).toMatchObject({ kind: 'spark', tone: 'gold' });
  });
  it('gives each dialogue speaker their own particles', () => {
    expect(groupsFor('dialogue', { giver: 'indra' })[0]).toMatchObject({ kind: 'spark', tone: 'lightning' });
    expect(groupsFor('dialogue', { giver: 'prince' })[0]).toMatchObject({ kind: 'ember', tone: 'fire' });
    expect(groupsFor('dialogue', { giver: 'vishasura' })[1].tone).toBe('venom');
    expect(groupsFor('dialogue', { giver: 'indra' })[1].scale).toBe(2.2);
    expect(groupsFor('title')[0].scale).toBe(1);
    const big = createField(groupsFor('dialogue', { giver: 'indra' }), 800, 600, 2);
    for (let i = 0; i < 600; i++) stepField(big, 1 / 30);
    expect(big.parts.filter((q) => q.kind === 'mote').every((q) => q.scale === 2.2 && q.size >= 2.2)).toBe(true);
  });
  it('steps a field forever without losing or leaking particles', () => {
    const f = createField(groupsFor('dead'), 1280, 720, 3);
    const n = f.parts.length;
    for (let i = 0; i < 2000; i++) stepField(f, 1 / 30);
    expect(f.parts).toHaveLength(n);
    for (const p of f.parts) {
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      expect(fadeOf(p)).toBeLessThanOrEqual(1);
    }
  });
  it('births souls at a side and embers below, every kind with a sane life', () => {
    const r = rand32(1);
    const soul = spawn('soul', 'soul', 1000, 600, r);
    expect(soul.x < 0 || soul.x > 1000).toBe(true);
    const ember = spawn('ember', 'fire', 1000, 600, r);
    expect(ember.y).toBeGreaterThan(600);
    for (const [k, K] of Object.entries(KINDS)) {
      const p = spawn(k, 'gold', 800, 600, r, true);
      expect(p.life).toBeGreaterThanOrEqual(K.life[0]);
      expect(p.age).toBeLessThanOrEqual(p.life);
    }
  });
});

// ---- the controls' motion helpers (Kit.jsx): desynchronised loops, the focus halo, the refusal
describe('control motion helpers', () => {
  it('desynchronises loops: a seeded duration within +-spread and a negative delay inside it', async () => {
    const { idleStyle } = await import('./Kit.jsx');
    const a = idleStyle(3, 4000);
    expect(a).toEqual(idleStyle(3, 4000));
    const dur = parseInt(a.animationDuration, 10);
    expect(dur).toBeGreaterThanOrEqual(2800);
    expect(dur).toBeLessThanOrEqual(5200);
    const delay = parseInt(a.animationDelay, 10);
    expect(delay).toBeLessThanOrEqual(0);
    expect(-delay).toBeLessThanOrEqual(dur);
    const durs = new Set([1, 2, 3, 4, 5, 6].map((s) => idleStyle(s, 4000).animationDuration));
    expect(durs.size).toBeGreaterThan(3); // copies do not pulse together
  });
  it('spreads the halo flecks over all four edges, each living 1-2 s', async () => {
    const { haloSpecs } = await import('./Kit.jsx');
    const h = haloSpecs(8, 2);
    expect(h).toHaveLength(8);
    expect(h.some((f) => f.y === 0) && h.some((f) => f.x === 100) && h.some((f) => f.y === 100) && h.some((f) => f.x === 0)).toBe(true);
    for (const f of h) {
      expect(f.dur).toBeGreaterThanOrEqual(1000);
      expect(f.dur).toBeLessThanOrEqual(2000);
      expect(f.delay).toBeLessThanOrEqual(0);
    }
  });
  it('refuse() restarts the shake class and ignores a missing element', async () => {
    const { refuse } = await import('./Kit.jsx');
    expect(() => refuse(null)).not.toThrow();
    const cls = new Set();
    const el = { classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c) }, offsetWidth: 1 };
    vi.useFakeTimers();
    refuse(el);
    expect(cls.has('ew-refuse')).toBe(true);
    vi.advanceTimersByTime(400);
    expect(cls.has('ew-refuse')).toBe(false);
    vi.useRealTimers();
  });
});
