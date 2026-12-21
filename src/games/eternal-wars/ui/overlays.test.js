// Overlays' pure parts: toast icons, blessing toasts, the cleared banner line.
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Letters, bannerFor, blessingToast, clearedLine, clearedParts, hurtMs, toastIcon } from './Overlays.jsx';
import { BANNER_LANDED, InkBanner } from './hud/InkBanner.jsx';
import { BEAT } from './kit/motion.js';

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
  it('says what a cleared chamber paid as parts to count up', () => {
    expect(clearedParts({ punya: 12, gold: 30 })).toEqual([
      { n: 12, label: 'Punya' },
      { n: 30, label: 'gold' },
    ]);
    expect(clearedParts({})).toEqual([]);
  });
  it('holds the hurt edge 0.3 s for a blow, 1 s for a major one (over a tenth of max health)', () => {
    expect(hurtMs(8, 100)).toBe(300);
    expect(hurtMs(10, 100)).toBe(300);
    expect(hurtMs(11, 100)).toBe(1000);
    expect(hurtMs(30, 0)).toBe(1000); // no max health: out of 100
  });
});

describe('the brush-stroke banner and the toast letters', () => {
  const html = (C, p) => renderToStaticMarkup(createElement(C, p));
  it('paints the band out from the centre both ways, with a flare, flecks off the caps and the title', () => {
    const h = html(InkBanner, { kind: 'room', prefix: 'ew-roomtitle', title: 'Paataala', sub: 'Chamber 2', deva: 'पाताल', ms: 3580 });
    expect(h).toContain('ew-ib-half is-l ew-ink ew-ink--stroke-r'); // the left half is revealed leftwards from the centre
    expect(h).toContain('ew-ib-half is-r ew-ink ew-ink--stroke'); // the right half rightwards
    expect(h).toContain('ew-ink-blot ew-ink--stroke-r');
    expect(h).toContain('ew-ib-flare');
    expect(h.match(/class="ew-flecks/g)).toHaveLength(2);
    expect(h).toContain(`--leaf-delay:${BANNER_LANDED}ms`);
    expect(h).toContain('ew-roomtitle-end is-l');
    expect(h).toContain('>Paataala<');
    expect(h).toContain('--ib-ms:3580ms');
    expect(BANNER_LANDED).toBe(BEAT.inkLead + BEAT.panelInk);
  });
  it('leaves with the ink backwards: no blot, no flare, no flecks', () => {
    const h = html(InkBanner, { kind: 'cleared', title: 'Chamber Cleared', out: true });
    expect(h).toContain('ew-ib ew-banner is-cleared is-out');
    expect(h).toContain('ew-ink-out ew-ink--stroke-r');
    expect(h).not.toContain('ew-ib-flare');
    expect(h).not.toContain('ew-flecks');
    expect(h).not.toContain('ew-ink-blot');
  });
  it('splits a toast line into letters that fade in 2 ms apart', () => {
    const h = html(Letters, { text: 'Ab c', start: 100 });
    expect(h.match(/<span style/g)).toHaveLength(4);
    expect(h).toContain('animation-delay:100ms');
    expect(h).toContain('animation-delay:106ms');
    expect(h).toContain('aria-hidden="true"');
  });
});
