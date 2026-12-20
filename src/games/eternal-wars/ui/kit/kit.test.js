// Pure parts of the UI kit: painted icon map + probe, motion maths, ui sounds, ornament geometry.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blessingIconUrl, iconKnown, iconUrl, onIconKnown, primeIcons, probeIcon, resetIconCache } from './icons.js';
import { countAt, countDuration, easeOutBack, easeOutCubic, stagger } from './motion.js';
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
