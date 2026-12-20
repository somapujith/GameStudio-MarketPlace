// Overlays' pure parts: toast icons, blessing toasts, the cleared banner line.
import { describe, expect, it } from 'vitest';
import { bannerFor, blessingToast, clearedLine, toastIcon } from './Overlays.jsx';

describe('overlays', () => {
  it('gives currency and healing toasts their painted icon', () => {
    expect(toastIcon('+12 Punya')).toBe('/art/eternal-wars/icons/currency/punya.webp');
    expect(toastIcon('+30 gold')).toBe('/art/eternal-wars/icons/currency/gold.webp');
    expect(toastIcon('Not enough Ashtadhatu')).toBe('/art/eternal-wars/icons/currency/ashtadhatu.webp');
    expect(toastIcon('The lotus heals 30')).toBe('/art/eternal-wars/icons/misc/lotus.webp');
    expect(toastIcon('Coming soon')).toBeNull();
    expect(toastIcon(undefined)).toBeNull();
  });
  it('announces blessings, Soma levels and embers', () => {
    const b = { id: 'indra-strike', name: 'Vajra Strike', giver: 'indra', rarity: 'rare', level: 1 };
    expect(blessingToast('run:blessing', { blessing: b })).toMatchObject({ text: 'Vajra Strike', sub: 'Blessing of Indra', tone: 'gold' });
    expect(blessingToast('run:blessing', { blessing: b, replaced: 'Thunder Step' }).sub).toBe('Blessing of Indra · replaces Thunder Step');
    expect(blessingToast('run:soma', { blessing: { ...b, level: 3 } })).toMatchObject({
      text: 'Vajra Strike grows stronger',
      sub: 'Level 3',
    });
    expect(blessingToast('run:ember', { ember: { id: 'ember-keen', name: 'Keen Edge' } }).blessing).toMatchObject({
      kind: 'ember',
      side: 'forge',
    });
    expect(blessingToast('run:blessing', {})).toBeNull();
  });
  it('says what a cleared chamber paid', () => {
    expect(clearedLine({ punya: 12, gold: 30 })).toBe('+12 Punya  ·  +30 gold');
    expect(clearedLine({ punya: 5 })).toBe('+5 Punya');
    expect(clearedLine({})).toBe('');
    expect(clearedLine(null)).toBe('');
  });
  it('picks the banner for each moment', () => {
    expect(bannerFor('run:cleared', { punya: 3 })).toMatchObject({ kind: 'cleared', title: 'Chamber Cleared', sub: '+3 Punya' });
    expect(bannerFor('kill', { boss: false })).toBeNull();
    expect(bannerFor('kill', { boss: true, kind: 'nagaQueen' })).toMatchObject({ kind: 'boss', over: 'The Naga Queen', title: 'Vanquished' });
    expect(bannerFor('kill', { boss: true, kind: 'indra' }, () => 'Indra, King of the Devas').over).toBe('Indra, King of the Devas');
    expect(bannerFor('run:victory', { summary: { realm: 'svarga' } })).toMatchObject({ kind: 'victory', sub: 'Svarga is won' });
    expect(bannerFor('death-defiance', {})).toMatchObject({ kind: 'defied', title: 'Death Defied' });
    expect(bannerFor('player-revive')).toMatchObject({ kind: 'defied' });
    expect(bannerFor('hit', {})).toBeNull();
  });
});
