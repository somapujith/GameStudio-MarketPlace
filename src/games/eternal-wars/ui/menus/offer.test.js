// The offer screen's pure logic: whose shrine, the spoken line, tags, markers, rich descriptions.
import { describe, expect, it } from 'vitest';
import { GIVER_LINES, cardMarkers, cardTag, giverLine, offerGiver, offerTitle, richText } from './offer.js';

const card = (o) => ({
  id: 'x',
  giver: 'indra',
  side: 'deva',
  kind: 'slot',
  slot: 'strike',
  name: 'X',
  text: '',
  rarity: 'common',
  level: 1,
  ...o,
});

describe('offer', () => {
  it('finds the shrine giver (majority, forge, soma)', () => {
    expect(offerGiver([card({ giver: 'indra' }), card({ giver: 'vishasura' }), card({ giver: 'indra' })])).toBe('indra');
    expect(offerGiver([card({ giver: 'agni' }), card({ giver: 'vishasura' })])).toBe('agni');
    expect(offerGiver([card({ kind: 'ember', side: 'forge', giver: 'mayasura' })])).toBe('mayasura');
    expect(offerGiver([card()], 'soma')).toBe('soma');
    expect(offerGiver([], 'forge')).toBe('mayasura');
    expect(offerGiver(null)).toBeNull();
  });
  it('says a stable line per offer, and titles the screen', () => {
    const offer = [card({ id: 'a' }), card({ id: 'b' })];
    expect(GIVER_LINES.indra).toContain(giverLine('indra', offer));
    expect(giverLine('indra', offer)).toBe(giverLine('indra', [...offer]));
    expect(giverLine('nobody', offer)).toBe('');
    expect(offerTitle('indra', 'blessing')).toEqual({
      title: 'Indra',
      sub: 'King of the Devas offers a blessing',
    });
    expect(offerTitle('soma', 'soma').title).toBe('Soma');
    expect(offerTitle('mayasura', 'forge').sub).toMatch(/ember/);
  });
  it('tags a card by slot or kind', () => {
    expect(cardTag(card())).toBe('Strike');
    expect(cardTag(card({ kind: 'passive', slot: null }))).toBe('Passive');
    expect(cardTag(card({ kind: 'legendary', slot: null }))).toBe('Legendary');
    expect(cardTag(card({ kind: 'alliance', slot: null }))).toBe('Alliance');
    expect(cardTag(card({ kind: 'upgraded', slot: null, needsSlot: 'cast' }))).toBe('Cast upgrade');
    expect(cardTag(card({ kind: 'ember', side: 'forge' }))).toBe('Forge ember');
    expect(cardTag(null)).toBe('');
  });
  it('marks new, replaced, levelled and alliance cards', () => {
    const seen = new Set(['old']);
    expect(cardMarkers(card({ id: 'fresh' }), seen).isNew).toBe(true);
    expect(cardMarkers(card({ id: 'old' }), seen).isNew).toBe(false);
    expect(cardMarkers(card({ replaces: 'Ember Step' }), seen).replaces).toBe('Ember Step');
    expect(cardMarkers(card({ soma: true, level: 2, levelTo: 3 }), seen)).toMatchObject({ isNew: false, level: { from: 2, to: 3 } });
    expect(cardMarkers(card({ level: 4 }), seen).level).toEqual({
      from: 4,
      to: 4,
    });
    expect(cardMarkers(card(), seen).level).toBeNull();
    expect(cardMarkers(card({ kind: 'alliance', pair: ['indra', 'vishasura'] }), seen).pair).toEqual(['Indra', 'Vishasura']);
    expect(cardMarkers(card({ kind: 'ember', side: 'forge' }), seen).isNew).toBe(false);
    expect(cardMarkers(null).isNew).toBe(false);
  });
  it('picks out numbers and status words without losing text', () => {
    const t = 'Strikes shock foes: 30 damage over 4 seconds, 15% less.';
    const segs = richText(t);
    expect(segs.map((s) => s.v).join('')).toBe(t);
    expect(segs.filter((s) => s.t === 'num').map((s) => s.v)).toEqual(['30', '4', '15%']);
    expect(segs.find((s) => s.t === 'el')).toEqual({
      t: 'el',
      v: 'shock',
      el: 'lightning',
    });
    expect(richText('')).toEqual([]);
    expect(richText('Plain words only.')).toEqual([{ t: 'text', v: 'Plain words only.' }]);
    expect(
      richText('Burning foes are weakened')
        .filter((s) => s.t === 'el')
        .map((s) => s.el),
    ).toEqual(['fire', 'shadow']);
  });
});
