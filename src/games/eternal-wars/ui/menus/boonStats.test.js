import { describe, expect, it } from 'vitest';
import { cardStats } from './boonStats.js';
import { POOL } from '../../run/blessings.js';

const card = (id, o = {}) => {
  const def = POOL.find((b) => b.id === id);
  return { id, giver: def.giver, side: def.side, kind: def.kind, slot: def.slot || null, name: def.name, text: def.text, rarity: 'common', level: 1, ...o };
};

describe('blessing stat lines', () => {
  it('reads an effect number at the card power (rarity scales it)', () => {
    const [c] = cardStats(card('indra-strike'));
    expect(c.label).toBe('Lightning damage');
    expect(c.to).toBe(3.5);
    expect(c.from).toBeUndefined();
    const [r] = cardStats(card('indra-strike', { rarity: 'rare' }));
    expect(r.to).toBeCloseTo(4.6, 5); // 3.5 x 1.3
  });
  it('compares with the prince own numbers where there is one', () => {
    expect(cardStats(card('indra-passive2'))[0]).toEqual({ label: 'Move speed', from: 6.5, to: 7.3, unit: 'm/s' });
    expect(cardStats(card('varuna-passive2'))[0]).toMatchObject({ label: 'Dash distance', from: 4.2, to: 5 });
    expect(cardStats(card('indra-cast'))[0]).toMatchObject({ label: 'Cast damage', from: 26, to: 20 });
    expect(cardStats(card('indra-passive1'))[0]).toEqual({ label: 'Damage', to: '+10%' });
  });
  it('a Soma card shows the level now and the next', () => {
    const [s] = cardStats(card('agni-strike', { level: 1, levelTo: 2, soma: true }));
    expect(s.label).toBe('Burn damage');
    expect(s.from).toBe(3);
    expect(s.to).toBeCloseTo(3.8, 5); // x 1.25
  });
  it('a share of the hit reads as a percentage; statuses as their strength', () => {
    expect(cardStats(card('vishasura-up-strike'))[0]).toEqual({ label: 'Extra damage', to: '35%' });
    expect(cardStats(card('varuna-strike'))[0]).toEqual({ label: 'Slow', to: '30%' });
    expect(cardStats(card('agni-passive2'))[0]).toEqual({ label: 'Healing', to: 6 });
  });
  it('every blessing in the pool yields a readable line or none, never NaN', () => {
    for (const b of POOL) {
      for (const l of cardStats(card(b.id), 3)) {
        expect(typeof l.label).toBe('string');
        expect(String(l.to)).not.toMatch(/NaN|undefined/);
        if (l.from != null) expect(String(l.from)).not.toMatch(/NaN|undefined/);
      }
    }
    expect(cardStats(card('indra-strike', { stats: [{ label: 'X', from: 1, to: 2 }] }))).toEqual([{ label: 'X', from: 1, to: 2 }]);
    expect(cardStats({ id: 'nope' })).toEqual([]);
    expect(cardStats(null)).toEqual([]);
  });
});
