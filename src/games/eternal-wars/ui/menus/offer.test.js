// The offer screen: whose shrine, the spoken line, tags, markers, rich descriptions; its beats and motion helpers; the leaving copy.
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GIVER_EPITHETS, GIVER_LINES, KEYWORDS, OFFER_T, cardKeywords, cardMarkers, cardTag, giverLine, offerBanner, offerGiver, offerTitle, richText } from './offer.js';
import Offer, { CHOOSE_MS, PICK_EXIT_MS, leavingView, noteOffer } from './Offer.jsx';
import { HALO, RAYS, breathe, haloKeyframes, haloSpec, rayKeyframes, raySpec, streakSpecs } from './offer/fx.js';
import { rand32 } from '../kit/ink.js';
import { BEAT } from '../kit/motion.js';
import { MenuLeaving, exitMsFor } from '../menuExit.js';
import { SAMPLE } from '../debug.js';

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
  it('titles the choice banner with an epithet per giver', () => {
    expect(offerBanner('indra', 'blessing')).toEqual({ title: 'Blessings of Indra', epithet: GIVER_EPITHETS.indra });
    expect(offerBanner('vishasura', 'blessing').title).toBe('Blessings of Vishasura');
    expect(offerBanner('soma', 'soma').title).toBe('Soma');
    expect(offerBanner('mayasura', 'forge').title).toMatch(/Mayasura/);
    for (const g of ['indra', 'agni', 'varuna', 'vishasura']) expect(offerBanner(g, 'blessing').epithet.length).toBeGreaterThan(10);
  });
  it('bolds the prince moves and finds the keywords a card touches', () => {
    const segs = richText('Dashing strikes the nearest foe; your special leaves it burning.');
    expect(segs.filter((s) => s.t === 'kw').map((s) => s.kw)).toEqual(['dash', 'strike', 'special']);
    expect(segs.filter((s) => s.t === 'el').map((s) => s.el)).toEqual(['fire']);
    expect(cardKeywords(card({ slot: 'dash', text: 'Dashing strikes the nearest foe with lightning.' }))).toEqual(['dash', 'strike']);
    expect(cardKeywords(card({ slot: null, kind: 'passive', text: 'Your hits shock foes, slowing their attacks.' }))).toEqual(['shock']);
    expect(cardKeywords(card({ slot: 'cast', text: 'Burning foes are weakened and slowed.' }), 3)).toEqual(['cast', 'burn', 'weaken']);
    expect(cardKeywords(null)).toEqual([]);
    for (const k of Object.values(KEYWORDS)) expect(k.text.length).toBeGreaterThan(10);
  });
});

describe('offer beats (kit/MOTION.md)', () => {
  it('times the greeting, the choice and the pick from the shared beats', () => {
    expect(OFFER_T.greetAccept).toBe(OFFER_T.lineAt + BEAT.minAdvance); // a press counts 210 ms after the line shows
    expect(OFFER_T.landed).toBe(OFFER_T.panelAt + BEAT.panelInk); // leaf + flecks as the panel's ink ends
    expect(OFFER_T.inputOpen).toBe(BEAT.inputOpen);
    expect(OFFER_T.washAt + BEAT.rowWash).toBeLessThanOrEqual(OFFER_T.inputOpen); // the wash has cleared before input opens
    expect(OFFER_T.orbAt).toBeLessThan(OFFER_T.landed);
    expect(OFFER_T.ringsEnd).toBeLessThanOrEqual(560); // the orb's rings settle by ~530 ms
    expect(OFFER_T.focusAt).toBeLessThan(OFFER_T.inputOpen);
  });
  it('gives control back at the pick and finishes the exit inside the leaving window', () => {
    expect(CHOOSE_MS).toBe(0);
    expect(PICK_EXIT_MS).toBe(OFFER_T.gone);
    expect(PICK_EXIT_MS).toBeLessThanOrEqual(exitMsFor('offer'));
    expect(OFFER_T.exitInk).toBeGreaterThanOrEqual(BEAT.exitInk);
    expect(OFFER_T.exitInk).toBeLessThanOrEqual(250);
    for (const s of streakSpecs(9, 2)) expect(s.d + s.ms).toBeLessThanOrEqual(PICK_EXIT_MS);
  });
});

describe('offer motion helpers', () => {
  it('makes god-ray shards that never repeat, within Hades-like ranges', () => {
    const r = rand32(5);
    const specs = Array.from({ length: 60 }, () => raySpec(r));
    for (const s of specs) {
      expect(s.a).toBeGreaterThanOrEqual(0);
      expect(s.a).toBeLessThan(360);
      expect(s.life).toBeGreaterThanOrEqual(RAYS.life[0]);
      expect(s.life).toBeLessThanOrEqual(RAYS.life[1]);
      expect(s.s).toBeGreaterThanOrEqual(RAYS.scale[0]);
      expect(s.s).toBeLessThanOrEqual(RAYS.scale[1]);
    }
    expect(new Set(specs.map((s) => s.a)).size).toBeGreaterThan(50);
    const k = rayKeyframes(specs[0]);
    expect(k[0].opacity).toBe(0);
    expect(k[2].opacity).toBe(0);
    expect(k[0].transform).toMatch(/scale\(0, /); // shoots out from nothing
    expect(k[2].transform).toMatch(/, 0\)$/); // and thins to nothing
  });
  it('spawns halo flecks on the card edge, drifting outward', () => {
    const r = rand32(11);
    const w = 600;
    const h = 150;
    const edges = new Set();
    for (let i = 0; i < 200; i++) {
      const f = haloSpec(r, w, h);
      expect(f.life).toBeGreaterThanOrEqual(HALO.life[0]);
      expect(f.life).toBeLessThanOrEqual(HALO.life[1]);
      expect(f.s).toBeGreaterThanOrEqual(HALO.size[0]);
      expect(f.s).toBeLessThanOrEqual(HALO.size[1]);
      const onEdge = f.y === 0 || f.y === h || f.x === 0 || f.x === w;
      expect(onEdge).toBe(true);
      if (f.y === 0) {
        edges.add('top');
        expect(f.dy).toBeLessThan(0);
      } else if (f.y === h) {
        edges.add('bottom');
        expect(f.dy).toBeGreaterThan(0);
      } else if (f.x === 0) {
        edges.add('left');
        expect(f.dx).toBeLessThan(0);
      } else {
        edges.add('right');
        expect(f.dx).toBeGreaterThan(0);
      }
    }
    expect(edges.size).toBe(4);
    const k = haloKeyframes({ x: 10, y: 0, dx: 0, dy: -20, rot: 0, spin: 360, s: 0.5 });
    expect(k[0].transform).toContain('scale(0)');
    expect(k[1].transform).toContain('scale(0.5)');
    expect(k[2].transform).toContain('translate(10px, -20px)');
  });
  it('flings bold brush streaks, mostly off the far edge, the same for a seed', () => {
    const a = streakSpecs(9, 3);
    expect(a).toEqual(streakSpecs(9, 3));
    expect(a.filter((s) => s.dir > 0).length).toBeGreaterThan(a.length / 2);
    for (const s of a) {
      expect(Math.sign(s.dx)).toBe(s.dir);
      expect(s.th).toBeGreaterThanOrEqual(1);
    }
  });
  it('breathes at random half-cycles and stops cleanly', () => {
    const made = [];
    const el = {
      animate: vi.fn((frames, opts) => {
        const a = { frames, opts, cancel: vi.fn(), onfinish: null };
        made.push(a);
        return a;
      }),
    };
    const stop = breathe(el, { from: 1, to: 0.6, min: 500, max: 1500, delay: 530, r: rand32(2) });
    expect(made[0].opts.delay).toBe(530);
    made[0].onfinish();
    made[1].onfinish();
    expect(made.map((a) => a.frames[1].opacity)).toEqual([0.6, 1, 0.6]);
    for (const a of made) {
      expect(a.opts.duration).toBeGreaterThanOrEqual(500);
      expect(a.opts.duration).toBeLessThanOrEqual(1500);
    }
    expect(made[1].opts.delay).toBe(0);
    expect(made[0].cancel).toHaveBeenCalled(); // the finished half gives way to the next
    stop();
    expect(made[2].cancel).toHaveBeenCalled();
    expect(breathe(null)).toBeTypeOf('function');
  });
});

describe('offer screen markup', () => {
  const game = () => ({
    ctx: {
      state: { menu: 'offer' },
      quality: { tier: 'medium' },
      emit: vi.fn(),
      on: vi.fn(() => () => {}),
      closeMenu: vi.fn(),
      run: { choose: vi.fn() },
      save: { get: vi.fn((k, d) => d), set: vi.fn() },
    },
  });
  const snap = { menu: 'offer', ...SAMPLE.offer };
  const key = `${SAMPLE.offer.offer.map((c) => c.id).join('|')}/blessing`;
  it('shows the whole line at once under a brush stroke (no typewriter), and keeps the choice hidden until its beat', () => {
    const h = renderToStaticMarkup(createElement(Offer, { game: game(), snap, device: 'kb' }));
    expect(h).toContain('ew-offer is-greet');
    expect(h).not.toContain('ew-dlg-rest');
    expect(h).toMatch(/class="ew-bgreet-text"[^>]*>[^<]+</); // the line, whole
    expect(h).toContain('ew-bgreet-ink ew-ink ew-ink--stroke');
    expect(h).toContain('ew-bgreet-rays');
    expect(h).toContain('ew-borb-burst');
    expect(h).not.toContain('ew-ink--burst-tl'); // the panel's ink waits for the choice
  });
  it('lets the leaving copy replay the pick: the chosen card stays, the rest leave as ink played backwards', () => {
    noteOffer({ key, phase: 'choose', pick: 'indra-dash', pickAt: 1000 });
    expect(leavingView(key, 1100)).toEqual({ phase: 'choose', pick: 'indra-dash', xt: 100 });
    expect(leavingView(key, 9999).xt).toBe(PICK_EXIT_MS);
    expect(leavingView('other', 1100)).toEqual({ phase: 'choose', pick: null, xt: 0 });
    const h = renderToStaticMarkup(createElement(MenuLeaving.Provider, { value: true }, createElement(Offer, { game: game(), snap, device: 'kb' })));
    expect(h).toContain('ew-offer is-leave is-choosing');
    expect(h).toContain('ew-card is-deva is-common is-chosen');
    expect(h.match(/is-dismissed/g)).toHaveLength(2);
    expect(h).toContain('ew-ink-out ew-ink--burst-l'); // the other cards
    expect(h).toContain('ew-bframe-skin ew-ink-out ew-ink--burst-tl'); // the panel
    expect(h).toContain('ew-bstreaks'); // the giver's brush streaks off the chosen card
    expect(h).not.toContain('ew-ambient'); // the leaving copy mounts as little as it can
    expect(h).not.toContain('ew-bgreet');
    noteOffer({ key, phase: 'greet', pick: null, pickAt: null });
    const g = renderToStaticMarkup(createElement(MenuLeaving.Provider, { value: true }, createElement(Offer, { game: game(), snap, device: 'kb' })));
    expect(g).toContain('ew-bgreet is-leaving'); // closed while the giver spoke: the giver leaves
    noteOffer(null);
  });
});
