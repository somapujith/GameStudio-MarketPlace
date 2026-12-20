// Pure HUD logic: visibility, the damage trail, ticks, low health, death defiance, currency gains, the "new" ledger, slots.
import { describe, expect, it } from 'vitest';
import {
  HUD_SHOWN,
  LASTKILL_MAX_MS,
  SLOT_ORDER,
  TRAIL_HOLD,
  currencyGain,
  defianceOf,
  healthTicks,
  hudHidden,
  lowLevel,
  markSeen,
  reduceHudVisibility,
  roomKey,
  showKeyHints,
  shownCurrencies,
  seenSet,
  slotBlessing,
  stepTrail,
} from './hud.js';

describe('HUD visibility', () => {
  it('hides during a cinematic and the last-kill moment', () => {
    let s = reduceHudVisibility(HUD_SHOWN, {
      type: 'view:cinematic',
      data: { active: true },
    });
    expect(hudHidden(s)).toBe(true);
    s = reduceHudVisibility(s, {
      type: 'view:cinematic',
      data: { active: false },
    });
    expect(hudHidden(s)).toBe(false);
    s = reduceHudVisibility(s, {
      type: 'feel:lastkill',
      data: { phase: 'start' },
      now: 1000,
    });
    expect(hudHidden(s)).toBe(true);
    s = reduceHudVisibility(s, {
      type: 'feel:lastkill',
      data: { phase: 'end' },
      now: 1500,
    });
    expect(hudHidden(s)).toBe(false);
  });
  it('never stays hidden when the end never comes, and resets on a new chamber', () => {
    let s = reduceHudVisibility(HUD_SHOWN, {
      type: 'feel:lastkill',
      data: { phase: 'start' },
      now: 1000,
    });
    expect(
      hudHidden(
        reduceHudVisibility(s, {
          type: 'tick',
          now: 1000 + LASTKILL_MAX_MS - 1,
        }),
      ),
    ).toBe(true);
    expect(hudHidden(reduceHudVisibility(s, { type: 'tick', now: 1000 + LASTKILL_MAX_MS }))).toBe(false);
    s = reduceHudVisibility(s, {
      type: 'view:cinematic',
      data: { active: true },
    });
    expect(reduceHudVisibility(s, { type: 'chamber' })).toBe(HUD_SHOWN);
    expect(reduceHudVisibility(s, { type: 'feel:lastkill', data: {} })).toBe(s);
    expect(reduceHudVisibility(undefined, { type: 'other' })).toBe(HUD_SHOWN);
  });
  it('also reads the cinematic snapshot key', () => {
    expect(hudHidden(HUD_SHOWN, { cinematic: { active: true } })).toBe(true);
    expect(hudHidden(HUD_SHOWN, { cinematic: { active: false } })).toBe(false);
    expect(hudHidden(null, null)).toBe(false);
  });
});

describe('health bar', () => {
  it('the trail holds after a hit, then drains to the health; a heal lifts it at once', () => {
    let t = stepTrail(-1, 0, 1, 0.016);
    expect(t.trail).toBe(1);
    t = stepTrail(t.trail, t.hold, 0.6, 0.1);
    expect(t.trail).toBe(1);
    t = stepTrail(t.trail, TRAIL_HOLD, 0.6, 0.1);
    expect(t.trail).toBeLessThan(1);
    expect(t.trail).toBeGreaterThan(0.6);
    for (let i = 0; i < 100; i++) t = stepTrail(t.trail, t.hold, 0.6, 0.1);
    expect(t.trail).toBe(0.6);
    expect(stepTrail(0.6, 1, 0.9, 0.1)).toEqual({ trail: 0.9, hold: 0 });
  });
  it('ticks every 25 health, none for junk or too many', () => {
    expect(healthTicks(100)).toEqual([0.25, 0.5, 0.75]);
    expect(healthTicks(130)).toHaveLength(5);
    expect(healthTicks(20)).toEqual([]);
    expect(healthTicks(undefined)).toEqual([]);
    expect(healthTicks(10000)).toEqual([]);
  });
  it('low health levels', () => {
    expect(lowLevel(1)).toBe(0);
    expect(lowLevel(0.29)).toBe(1);
    expect(lowLevel(0.1)).toBe(2);
    expect(lowLevel(0)).toBe(0); // dead: no pulse
  });
});

describe('death defiance, currencies, the ledger and slots', () => {
  it('reads death defiance in every published shape', () => {
    expect(defianceOf({})).toBeNull();
    expect(defianceOf({ revives: { left: 1, max: 2 } })).toEqual({
      left: 1,
      max: 2,
    });
    expect(defianceOf({ defiance: 2 })).toEqual({ left: 2, max: 2 });
    expect(defianceOf({ deathDefiance: { count: 5, total: 3 } })).toEqual({
      left: 3,
      max: 3,
    });
    expect(defianceOf({ revives: { left: 0, max: 0 } })).toBeNull();
    expect(defianceOf({ revives: 0 })).toBeNull();
  });
  it('pops only real gains', () => {
    expect(currencyGain(null, 50)).toBe(0);
    expect(currencyGain(40, 52)).toBe(12);
    expect(currencyGain(52, 40)).toBe(0);
    expect(currencyGain(1, 'x')).toBe(0);
  });
  it('remembers offered blessings without duplicates or junk', () => {
    expect([...seenSet(null)]).toEqual([]);
    expect(markSeen(['a'], ['b', 'a', '', 3])).toEqual(['a', 'b']);
    expect(
      markSeen(
        Array.from({ length: 600 }, (_, i) => `x${i}`),
        ['y'],
      ),
    ).toHaveLength(500);
  });
  it('finds the blessing in a slot', () => {
    const list = [{ id: 'indra-strike', slot: 'strike' }, { id: 'agni-dash', kind: 'slot' }, { id: 'agni-passive1' }];
    expect(slotBlessing(list, 'strike').id).toBe('indra-strike');
    expect(slotBlessing(list, 'dash').id).toBe('agni-dash');
    expect(slotBlessing(list, 'cast')).toBeNull();
    expect(slotBlessing(null, 'cast')).toBeNull();
    expect(SLOT_ORDER).toEqual(['strike', 'special', 'cast', 'dash']);
  });
  it('shows key hints in the first chamber only, unless the player chose always / off', () => {
    expect(showKeyHints({ phase: 'chamber', depth: 1 })).toBe(true);
    expect(showKeyHints({ phase: 'arrival', depth: 0 })).toBe(true);
    expect(showKeyHints({ phase: 'chamber', depth: 2 })).toBe(false);
    expect(showKeyHints({ phase: 'hall' })).toBe(false);
    expect(showKeyHints({ phase: 'chamber', depth: 1, boss: { hp: 1 } })).toBe(false);
    expect(showKeyHints({ phase: 'chamber', depth: 4 }, 'always')).toBe(true);
    expect(showKeyHints({ phase: 'chamber', depth: 1 }, 'off')).toBe(false);
    expect(showKeyHints({ phase: 'chamber', depth: 1 }, 'always', true)).toBe(false);
  });
  it('keys the room title by realm and chamber', () => {
    expect(roomKey({})).toBe('');
    expect(roomKey({ phase: 'title' })).toBe('');
    expect(roomKey({ phase: 'hall', realm: 'hall' })).toBe('hall');
    expect(roomKey({ phase: 'chamber', realm: 'paataala', depth: 2 })).toBe('paataala|2|');
    expect(roomKey({ phase: 'chamber', realm: 'paataala', depth: 3 })).not.toBe(roomKey({ phase: 'chamber', realm: 'paataala', depth: 2 }));
  });
  it('shows gold always and the other currencies once there are some', () => {
    expect(shownCurrencies({ gold: 0, punya: 0, ashtadhatu: 0 })).toEqual(['gold']);
    expect(shownCurrencies({ gold: 5, punya: 3, ashtadhatu: 1 })).toEqual(['gold', 'punya', 'ashtadhatu']);
    expect(shownCurrencies({})).toEqual(['gold']);
  });
});
