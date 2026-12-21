// Pure HUD logic: visibility, the damage trail, ticks, low health, death defiance, currency gains, the "new" ledger, slots.
import { describe, expect, it } from 'vitest';
import {
  BANNERS,
  HP_HOLD,
  HUD_SHOWN,
  LASTKILL_MAX_MS,
  PIP_MAX,
  SLOT_ORDER,
  BOSS_DRAIN,
  CHUNK_HOLD,
  HP_DRAIN,
  ROOM_CARD,
  TRAY_SLOTS,
  bannerPush,
  bannerTick,
  bossTitle,
  chargePips,
  currencyGain,
  defianceOf,
  deniedCurrency,
  healthTicks,
  hudHidden,
  levelPips,
  lowLevel,
  majorPulse,
  markSeen,
  mergeGain,
  promptIcon,
  promptParts,
  reduceHudVisibility,
  roomKey,
  showKeyHints,
  shownCurrencies,
  seenSet,
  slotBlessing,
  stepChunk,
  stepHealth,
  trayChanges,
  trayLayout,
  traySig,
} from './hud.js';

const bl = (id, extra = {}) => ({ id, giver: id.split('-')[0], rarity: 'common', level: 1, ...extra });

describe('the blessing tray', () => {
  it('always shows the four slots in order, the others in the passive column, "+n" past the cap', () => {
    const t = trayLayout([bl('agni-dash', { slot: 'dash' }), bl('indra-passive1'), bl('indra-strike', { kind: 'slot' }), bl('varuna-legendary')]);
    expect(TRAY_SLOTS).toEqual(['strike', 'special', 'cast', 'dash']);
    expect(t.slots.map((s) => s.b?.id ?? null)).toEqual(['indra-strike', null, null, 'agni-dash']);
    expect(t.passives.map((b) => b.id)).toEqual(['indra-passive1', 'varuna-legendary']);
    expect(t.more).toBe(0);
    const many = trayLayout(Array.from({ length: 7 }, (_, i) => bl(`agni-passive${i}`)), 4);
    expect(many.passives).toHaveLength(3);
    expect(many.more).toBe(4);
    expect(trayLayout(Array.from({ length: 4 }, (_, i) => bl(`agni-passive${i}`)), 4).more).toBe(0);
    // a second blessing for a held slot (never expected) still shows, as a passive; junk is skipped
    const dup = trayLayout([bl('agni-cast', { slot: 'cast' }), bl('indra-cast', { slot: 'cast' }), null, {}]);
    expect(dup.slots[2].b.id).toBe('agni-cast');
    expect(dup.passives.map((b) => b.id)).toEqual(['indra-cast']);
    expect(trayLayout(null).slots).toHaveLength(4);
  });
  it('marks blessings that arrive and levels gained, never on the first look', () => {
    const a = [bl('indra-strike'), bl('agni-dash')];
    const first = trayChanges(null, a);
    expect(first.fresh).toEqual([]);
    const b = [bl('indra-strike', { level: 2 }), bl('agni-dash'), bl('varuna-cast')];
    const ch = trayChanges(first.seen, b);
    expect(ch.fresh).toEqual(['varuna-cast']);
    expect(ch.up).toEqual(['indra-strike']);
    expect(trayChanges(ch.seen, b)).toMatchObject({ fresh: [], up: [] });
    expect(traySig(a)).not.toBe(traySig(b));
    expect(traySig(a)).toBe(traySig(a.map((x) => ({ ...x }))));
    expect(traySig(null)).toBe('');
  });
  it('shows a level as pips up to PIP_MAX, then as a number', () => {
    expect(levelPips(1)).toEqual([]);
    expect(levelPips(3)).toHaveLength(3);
    expect(levelPips(PIP_MAX)).toHaveLength(PIP_MAX);
    expect(levelPips(PIP_MAX + 1)).toBeNull();
    expect(levelPips(undefined)).toEqual([]);
  });
});

describe('the prince bar (recent-damage chunk, heal sweep, flash, major pulse)', () => {
  const run = (h, f, s, dt = 1 / 60) => {
    for (let t = 0; t < s; t += dt) stepHealth(h, f, dt);
    return h;
  };
  it('a blow drops the fill at once; the chunk waits HP_HOLD s, then drains at a constant rate; the fill flashes', () => {
    const h = stepHealth({ shown: -1 }, 1, 0.016);
    expect(h).toMatchObject({ shown: 1, trail: 1, ghost: 1 });
    stepHealth(h, 0.6, 0.016);
    expect(h.shown).toBe(0.6);
    expect(h.trail).toBe(1);
    expect(h.flash).toBeGreaterThan(0.8);
    expect(h.blows).toBe(1);
    run(h, 0.6, HP_HOLD - 0.05);
    expect(h.trail).toBe(1);
    run(h, 0.6, 0.15);
    expect(h.trail).toBeLessThan(1);
    expect(h.trail).toBeGreaterThan(0.6);
    run(h, 0.6, 1.5);
    expect(h.trail).toBeCloseTo(0.6, 5);
    expect(h.flash).toBe(0);
  });
  it('every blow restarts the wait, so a combo grows one chunk that drains once', () => {
    const h = stepHealth({ shown: -1 }, 1, 0.016);
    let f = 1;
    for (let i = 0; i < 4; i++) {
      f -= 0.05;
      stepHealth(h, f, 0.016);
      run(h, f, HP_HOLD * 0.8);
      expect(h.trail).toBe(1); // still waiting after each blow
    }
    run(h, f, HP_HOLD);
    expect(h.trail).toBeLessThan(1);
    run(h, f, (1 - f) / HP_DRAIN + 0.05);
    expect(h.trail).toBeCloseTo(f, 5);
  });
  it('a major blow (over a tenth of max health) pulses the bar to 1.1x: 10 ms up, 90 ms down', () => {
    const small = stepHealth(stepHealth({ shown: -1 }, 1, 0.016), 0.95, 0.016);
    const big = stepHealth(stepHealth({ shown: -1 }, 1, 0.016), 0.4, 0.016);
    expect(small.majorT).toBeGreaterThan(1e8);
    expect(big.majorT).toBe(0);
    run(big, 0.4, 0.05);
    expect(big.majorT).toBeCloseTo(0.05, 2);
    expect(majorPulse(0)).toBe(1);
    expect(majorPulse(0.01)).toBeCloseTo(1.1, 5);
    expect(majorPulse(0.015)).toBe(1.1);
    expect(majorPulse(0.065)).toBeCloseTo(1.05, 5);
    expect(majorPulse(0.2)).toBe(1);
    expect(majorPulse(1e9)).toBe(1);
  });
  it('a heal shows its ghost at once and the fill sweeps up into it', () => {
    const h = run(stepHealth({ shown: -1 }, 0.3, 0.016), 0.3, 0.1);
    stepHealth(h, 0.7, 0.016);
    expect(h.ghost).toBe(0.7);
    expect(h.healing).toBe(true);
    expect(h.heals).toBe(1);
    expect(h.shown).toBeGreaterThan(0.3);
    expect(h.shown).toBeLessThan(0.4);
    run(h, 0.7, 0.2);
    expect(h.shown).toBeLessThan(0.7);
    run(h, 0.7, 1);
    expect(h.shown).toBe(0.7);
    expect(h.healing).toBe(false);
    expect(h.trail).toBe(0.7);
  });
  it('a blow during a heal cancels the sweep from where the fill was', () => {
    const h = run(stepHealth({ shown: -1 }, 0.3, 0.016), 0.3, 0.1);
    run(h, 0.9, 0.1);
    const was = h.shown;
    stepHealth(h, 0.5, 0.016);
    expect(h.healing).toBe(false);
    expect(h.shown).toBe(0.5);
    expect(h.trail).toBeCloseTo(was, 5);
    expect(h.ghost).toBe(0.5);
  });
});

describe('charges, the prompt and banners', () => {
  it('pips: lit, the one refilling with its progress, then empty', () => {
    expect(chargePips(1, 3, 0.4)).toEqual([
      { s: 'on', f: 1 },
      { s: 'fill', f: 0.4 },
      { s: 'off', f: 0 },
    ]);
    expect(chargePips(3, 3, 0.4).every((p) => p.s === 'on')).toBe(true);
    expect(chargePips(0, 0)).toEqual([]);
    expect(chargePips(9, 2)).toHaveLength(2);
    expect(chargePips(0, 1, NaN)).toEqual([{ s: 'fill', f: 0 }]);
  });
  it('gives a prompt its verb and its target icon', () => {
    expect(promptParts("Accept Agni's blessing")).toEqual({ verb: 'Accept', rest: "Agni's blessing" });
    expect(promptParts('Enter: Gold')).toEqual({ verb: 'Enter', rest: 'Gold' });
    expect(promptParts('Talk')).toEqual({ verb: 'Talk', rest: '' });
    expect(promptParts(null)).toEqual({ verb: '', rest: '' });
    expect(promptIcon("Accept Agni's blessing")).toEqual({ kind: 'givers', id: 'agni' });
    expect(promptIcon("Enter: Indra's blessing (elite, double reward)")).toEqual({ kind: 'givers', id: 'indra' });
    expect(promptIcon('Pick the lotus')).toEqual({ kind: 'currency', id: 'lotus' });
    expect(promptIcon('Enter: Gold')).toEqual({ kind: 'currency', id: 'gold' });
    expect(promptIcon("Mayasura's forge")).toEqual({ kind: 'weapons', id: 'khadga' });
    expect(promptIcon('Speak with Yama')).toBeNull();
  });
  it('queues banners: a higher one cuts in, others wait, a clear right after a boss is dropped', () => {
    let s = bannerPush(null, { kind: 'cleared', title: 'Chamber Cleared' }, 0);
    expect(s.cur.kind).toBe('cleared');
    s = bannerPush(s, { kind: 'defied', title: 'Death Defied' }, 100); // higher rank: cuts in
    expect(s.cur.kind).toBe('defied');
    s = bannerPush(s, { kind: 'cleared', title: 'Chamber Cleared' }, 200); // lower: waits
    expect(s.cur.kind).toBe('defied');
    expect(s.queue).toHaveLength(1);
    expect(bannerTick(s, 300)).toBe(s);
    s = bannerTick(s, 100 + BANNERS.defied.ms);
    expect(s.cur.kind).toBe('cleared');
    s = bannerTick(s, 100 + BANNERS.defied.ms + BANNERS.cleared.ms);
    expect(s.cur).toBeNull();
    s = bannerPush(s, { kind: 'boss', title: 'Vanquished' }, 10000);
    expect(bannerPush(s, { kind: 'cleared' }, 11000)).toBe(s);
    expect(bannerPush(s, { kind: 'nope' }, 11000)).toBe(s);
    expect(bannerPush(null, { kind: 'cleared' }, 30000).cur.kind).toBe('cleared');
  });
  it('times banners as ink in, a hold, ink out: Chamber Cleared holds ~1.8 s, the room card 2.75 s', () => {
    expect(BANNERS.cleared.hold).toBe(1800);
    expect(BANNERS.cleared.ms).toBe(330 + 1800 + 500);
    expect(ROOM_CARD.hold).toBe(2750);
    expect(ROOM_CARD.ms).toBe(330 + 2750 + 500);
    for (const b of Object.values(BANNERS)) expect(b.ms).toBeGreaterThan(b.hold);
  });
  it('names a fallen boss', () => {
    expect(bossTitle('Vritra', 'gatekeeper')).toBe('Vritra');
    expect(bossTitle('', 'nagaQueen')).toBe('The Naga Queen');
    expect(bossTitle('gatekeeper', 'gatekeeper')).toBe('The Gatekeeper');
    expect(bossTitle()).toBe('The Foe');
  });
});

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
  it("the boss bar's chunk waits after the latest hit, then lingers down at 10 % a second; a heal skips it", () => {
    const c = stepChunk({ hp: -1 }, 1, 0.016);
    expect(c).toMatchObject({ hp: 1, trail: 1 });
    stepChunk(c, 0.6, 0.1);
    expect(c.trail).toBe(1);
    stepChunk(c, 0.55, 0.1); // another hit restarts the wait
    stepChunk(c, 0.55, CHUNK_HOLD - 0.1);
    expect(c.trail).toBe(1);
    stepChunk(c, 0.55, 1); // the wait is over: a second of draining
    expect(c.trail).toBeCloseTo(1 - BOSS_DRAIN, 2);
    for (let i = 0; i < 100; i++) stepChunk(c, 0.55, 0.1);
    expect(c.trail).toBe(0.55);
    expect(stepChunk({ hp: 0.6, trail: 0.7, wait: 0 }, 0.9, 0.1)).toMatchObject({ trail: 0.9, hp: 0.9 });
    expect(HP_DRAIN).toBeGreaterThan(BOSS_DRAIN);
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
    expect(lowLevel(0.36)).toBe(0);
    expect(lowLevel(0.35)).toBe(1); // the heartbeat starts at 35 %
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
  it('merges gains into one "+N" while they keep coming within 2.2 s of the last', () => {
    let l = mergeGain(null, 12, 1000);
    expect(l).toMatchObject({ n: 12, key: 1000, merged: false });
    l = mergeGain(l, 18, 2500);
    expect(l).toMatchObject({ n: 30, key: 1000, merged: true });
    l = mergeGain(l, 5, 4600); // 2.1 s after the last one: still merging
    expect(l.n).toBe(35);
    l = mergeGain(l, 4, 6900); // 2.3 s later: a new label
    expect(l).toMatchObject({ n: 4, key: 6900, merged: false });
  });
  it("knows which currency a can't-afford message is about", () => {
    expect(deniedCurrency('Not enough Ashtadhatu')).toBe('ashtadhatu');
    expect(deniedCurrency('not enough gold')).toBe('gold');
    expect(deniedCurrency('The door opens')).toBeNull();
    expect(deniedCurrency(undefined)).toBeNull();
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
