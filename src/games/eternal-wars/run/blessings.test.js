import { describe, expect, it, vi } from 'vitest';
import BAL from '../data/balance.json';
import { createRng } from '../game/rng.js';
import {
  ASURAS, BY_ID, DEVAS, GIVERS, POOL, applySoma, drawCards, eligibleWeight, levelBonus, makeOffer, mergeMods, modsFor, pickGiver,
  powerOf, rarityProbs, rollRarity, somaOffer, takeBlessing,
} from './blessings.js';
import { EMBERS, emberOffer, emberParts, equipWeapon, forgeSnapshot, unlockWeapon, WEAPONS } from './forge.js';
import { defaultMeta } from './run.js';

const BL = BAL.blessings;
const held = (...ids) => ids.map((id) => ({ ...BY_ID[id], rarity: 'common', level: 1 }));
const EFFECT_ON = ['hit', 'heavy', 'dash', 'cast', 'special', 'kill', 'hurt', 'tick', 'clear'];

function fakeApi() {
  const calls = [];
  const enemy = { id: 'e1', x: 1, z: 1, alive: true, statuses: { burn: 1, slow: 1, weaken: 1, shock: 1 } };
  const rec = (name) => vi.fn((...a) => calls.push([name, ...a]));
  return {
    calls,
    damageCircle: rec('damageCircle'), chain: rec('chain'), status: rec('status'), zone: rec('zone'), heal: rec('heal'),
    knockback: rec('knockback'), emit: rec('emit'),
    nearest: () => [enemy], player: () => ({ x: 0, z: 0, hp: 30, maxHp: 100, fx: 0, fz: -1 }), enemy: () => enemy, rng: () => 0.5,
  };
}

describe('the pool', () => {
  it('has 4 slot + 4 passive + 2 upgraded + 1 legendary per giver and 2 alliances per Deva with Vishasura (50)', () => {
    const per = BL.pool_per_giver;
    for (const g of GIVERS) {
      const own = POOL.filter((b) => b.giver === g && b.kind !== 'alliance');
      expect(own.filter((b) => b.kind === 'slot').map((b) => b.slot).sort()).toEqual([...BL.slots].sort());
      expect(own.filter((b) => b.kind === 'slot')).toHaveLength(per.slot);
      expect(own.filter((b) => b.kind === 'passive')).toHaveLength(per.passive);
      expect(own.filter((b) => b.kind === 'upgraded')).toHaveLength(per.upgraded);
      expect(own.filter((b) => b.kind === 'legendary')).toHaveLength(per.legendary);
    }
    for (const d of DEVAS) {
      const al = POOL.filter((b) => b.kind === 'alliance' && b.pair[0] === d);
      expect(al).toHaveLength(BL.alliances_per_deva_giver);
      for (const a of al) expect(ASURAS).toContain(a.pair[1]);
    }
    expect(POOL).toHaveLength(50);
    expect(new Set(POOL.map((b) => b.id)).size).toBe(50);
  });

  it('names and texts are plain English under 60 characters', () => {
    for (const b of [...POOL, ...EMBERS]) {
      expect(b.name.length).toBeGreaterThan(2);
      expect(b.name.length).toBeLessThan(60);
      expect(b.text.length).toBeLessThan(60);
      expect(b.text).toMatch(/^[A-Z][\w\s,.'%+-]+\.$/);
    }
  });

  it('every blessing builds mods and effects that only use the sim api and never throw', () => {
    for (const b of POOL) {
      for (const rarity of ['common', 'divine']) {
        const m = modsFor([{ ...b, rarity, level: 3 }]);
        for (const k of ['damageMul', 'strikeSpeedMul', 'moveSpeedMul', 'dashDistMul', 'damageTakenMul', 'gemRegenMul', 'castDamageMul', 'specialDamageMul']) {
          expect(Number.isFinite(m[k])).toBe(true);
          expect(m[k]).toBeGreaterThan(0.4);
          expect(m[k]).toBeLessThan(4);
        }
        for (const e of m.effects) {
          expect(EFFECT_ON).toContain(e.on);
          expect(e.id.startsWith(b.id)).toBe(true);
          const api = fakeApi();
          const ev = { target: 'enemy', id: 'e1', kind: 'spear', x: 1, z: 1, fx: 0, fz: -1, amount: 12, element: 'physical', heavy: true, charge: 1, dt: 1 / 60 };
          expect(() => e.fn(api, ev)).not.toThrow();
          expect(() => e.fn({}, {})).not.toThrow(); // a sim without some api calls
        }
      }
      expect(b.kind === 'slot' || b.kind === 'passive' || b.kind === 'upgraded' || b.kind === 'legendary' || b.kind === 'alliance').toBe(true);
    }
  });

  it('slot blessings change the cast and the dash per giver', () => {
    expect(modsFor(held('indra-cast')).castKind).toBe('lightning');
    expect(modsFor(held('agni-cast')).castKind).toBe('fire');
    expect(modsFor(held('varuna-cast')).castKind).toBe('wave');
    expect(modsFor(held('vishasura-cast')).castKind).toBe('shadow');
    expect(modsFor(held('agni-dash')).dashKind).toBe('fire');
    expect(modsFor(held('varuna-dash')).dashKind).toBe('water');
    expect(modsFor(held('vishasura-dash')).dashKind).toBe('shadow');
    expect(modsFor([]).castKind).toBe('bolt');
    expect(modsFor(held('vishasura-passive2')).dashCharges).toBe(2);
  });

  it('effects do not re-trigger each other (a hit an effect causes runs no on-hit effects)', () => {
    const m = modsFor(held('indra-strike', 'agni-passive0'));
    const hit = m.effects.find((e) => e.on === 'hit');
    let nested = 0;
    const api = { ...fakeApi(), chain: () => { nested += 1; hit.fn(api, { target: 'enemy', id: 'e1', x: 0, z: 0 }); } };
    hit.fn(api, { target: 'enemy', id: 'e1', x: 0, z: 0 });
    expect(nested).toBe(1);
    // hits tagged as effect or non-strike sources do not trigger strike blessings
    const api2 = fakeApi();
    hit.fn(api2, { target: 'enemy', id: 'e1', source: 'effect' });
    hit.fn(api2, { target: 'enemy', id: 'e1', source: 'cast' });
    hit.fn(api2, { target: 'player', id: 'player' });
    expect(api2.calls).toHaveLength(0);
  });

  it('mods multiply and keep the strongest dash charges', () => {
    const m = mergeMods([{ damageMul: 1.1 }, { damageMul: 1.2, dashCharges: 2 }, { castKind: 'fire' }]);
    expect(m.damageMul).toBeCloseTo(1.32, 9);
    expect(m.dashCharges).toBe(2);
    expect(m.castKind).toBe('fire');
    const a = modsFor(held('indra-passive1')).damageMul;
    const b = modsFor([{ ...BY_ID['indra-passive1'], rarity: 'epic', level: 4 }]).damageMul;
    expect(b).toBeGreaterThan(a);
  });
});

describe('rarity and levels', () => {
  it('bonus(L) = first_step (1 - decay^(L-1)) / (1 - decay)', () => {
    expect(levelBonus(1)).toBe(0);
    expect(levelBonus(2)).toBeCloseTo(0.25, 12);
    expect(levelBonus(3)).toBeCloseTo(0.25 + 0.25 * 0.85, 12);
    expect(levelBonus(10)).toBeCloseTo((0.25 * (1 - 0.85 ** 9)) / 0.15, 12);
    expect(powerOf({ kind: 'slot', rarity: 'rare', level: 2 })).toBeCloseTo(1.3 * 1.25, 12);
    expect(powerOf({ kind: 'legendary', rarity: 'divine', level: 1 })).toBe(1);
  });

  it('rarity odds shift with depth and sum to 1', () => {
    for (const depth of [0, 3, 6, 16]) {
      const p = rarityProbs(depth);
      expect(p.common + p.rare + p.epic + p.divine).toBeCloseTo(1, 12);
      expect(p.rare).toBeCloseTo(BL.rarity.base.rare + BL.rarity.per_depth.rare * depth, 12);
      expect(p.divine).toBeCloseTo(BL.rarity.base.divine + BL.rarity.per_depth.divine * depth, 12);
    }
    const rng = createRng(4);
    const n = 40000;
    const c = { common: 0, rare: 0, epic: 0, divine: 0 };
    for (let i = 0; i < n; i++) c[rollRarity(rng, 3)]++;
    const p = rarityProbs(3);
    for (const r of Object.keys(c)) expect(c[r] / n).toBeCloseTo(p[r], 2);
    // best of two (elite): P(common) = p^2
    let common2 = 0;
    for (let i = 0; i < n; i++) if (rollRarity(rng, 3, 2) === 'common') common2++;
    expect(common2 / n).toBeCloseTo(p.common ** 2, 2);
  });

  it('Soma raises the chosen blessing a level (max 10) and offers the strongest kinds first', () => {
    let h = held('indra-passive0', 'agni-strike', 'vishasura-cast');
    const offer = somaOffer(h, 1);
    expect(offer.map((c) => c.id)).toEqual(['agni-strike', 'vishasura-cast', 'indra-passive0']);
    expect(offer[0].levelTo).toBe(2);
    h = applySoma(h, 'agni-strike', 1);
    expect(h.find((b) => b.id === 'agni-strike').level).toBe(2);
    for (let i = 0; i < 20; i++) h = applySoma(h, 'agni-strike', 1);
    expect(h.find((b) => b.id === 'agni-strike').level).toBe(BL.levels.max);
    expect(somaOffer(h, 1).map((c) => c.id)).not.toContain('agni-strike');
  });
});

describe('the shrine offer', () => {
  it('2 cards from the door giver + 1 from the other side of the war, no repeats', () => {
    const rng = createRng(8);
    for (let i = 0; i < 2000; i++) {
      const giver = pickGiver(rng);
      const offer = makeOffer(rng, { giver, depth: 2, held: [] });
      expect(offer).toHaveLength(3);
      expect(new Set(offer.map((c) => c.id)).size).toBe(3);
      expect(offer.slice(0, 2).every((c) => c.giver === giver)).toBe(true);
      const other = offer[2];
      expect(other.side).not.toBe(BAL.blessings.givers[giver].side);
      for (const c of offer) {
        expect(c.name).toBeTruthy();
        expect(['common', 'rare', 'epic', 'divine']).toContain(c.rarity);
      }
    }
  });

  it('respects the prerequisites: upgraded after the slot, legendary after 2, alliance after one of each', () => {
    const none = [];
    for (const b of POOL) {
      if (b.kind === 'upgraded' || b.kind === 'legendary' || b.kind === 'alliance') expect(eligibleWeight(b, none)).toBe(0);
    }
    expect(eligibleWeight(BY_ID['indra-up-strike'], held('indra-strike'))).toBe(BL.card_weights.upgraded);
    expect(eligibleWeight(BY_ID['indra-up-strike'], held('indra-cast'))).toBe(0);
    expect(eligibleWeight(BY_ID['indra-up-strike'], held('agni-strike'))).toBe(0);
    expect(eligibleWeight(BY_ID['agni-legendary'], held('agni-strike'))).toBe(0);
    expect(eligibleWeight(BY_ID['agni-legendary'], held('agni-strike', 'agni-passive0'))).toBe(BL.card_weights.legendary);
    expect(eligibleWeight(BY_ID['alliance-varuna-vishasura-0'], held('varuna-dash'))).toBe(0);
    expect(eligibleWeight(BY_ID['alliance-varuna-vishasura-0'], held('varuna-dash', 'vishasura-passive1'))).toBe(BL.card_weights.alliance);
    // a slot held by this giver is never offered again; by another giver at the lower weight
    expect(eligibleWeight(BY_ID['agni-strike'], held('agni-strike'))).toBe(0);
    expect(eligibleWeight(BY_ID['agni-strike'], held('indra-strike'))).toBe(BL.card_weights.slot_filled_other_giver);
    expect(eligibleWeight(BY_ID['agni-strike'], none)).toBe(BL.card_weights.slot_empty);
    expect(eligibleWeight(BY_ID['agni-passive0'], held('agni-passive0'))).toBe(0);
  });

  it('draws cards by the card weights (sampled)', () => {
    const rng = createRng(12);
    const n = 30000;
    let slots = 0;
    for (let i = 0; i < n; i++) if (drawCards(rng, 'agni', 1, [])[0].kind === 'slot') slots++;
    const w = BL.card_weights;
    expect(slots / n).toBeCloseTo((4 * w.slot_empty) / (4 * w.slot_empty + 4 * w.passive), 2);
    // with the strike held by Indra: Agni's strike card at slot_filled_other_giver
    let strike = 0;
    const h = held('indra-strike');
    for (let i = 0; i < n; i++) if (drawCards(rng, 'agni', 1, h)[0].id === 'agni-strike') strike++;
    expect(strike / n).toBeCloseTo(w.slot_filled_other_giver / (3 * w.slot_empty + w.slot_filled_other_giver + 4 * w.passive), 2);
  });

  it('alliances come from either giver of the pair, legendary cards are Divine and alliances Epic', () => {
    const rng = createRng(31);
    const h = held('indra-strike', 'indra-passive1', 'vishasura-passive0');
    let alliance = 0;
    for (let i = 0; i < 4000; i++) {
      for (const c of makeOffer(rng, { giver: 'vishasura', depth: 1, held: h })) {
        if (c.kind === 'alliance') {
          alliance++;
          expect(c.rarity).toBe('epic');
          expect(c.pair).toEqual(['indra', 'vishasura']);
        }
        if (c.kind === 'legendary') expect(c.rarity).toBe('divine');
      }
    }
    expect(alliance).toBeGreaterThan(0);
  });

  it('taking a slot blessing replaces the one in that slot', () => {
    let h = takeBlessing([], { id: 'indra-strike', rarity: 'rare' });
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ id: 'indra-strike', rarity: 'rare', level: 1, kind: 'slot', slot: 'strike' });
    h = takeBlessing(h, { id: 'agni-passive0', rarity: 'common' });
    h = takeBlessing(h, { id: 'agni-strike', rarity: 'common' });
    expect(h.map((b) => b.id).sort()).toEqual(['agni-passive0', 'agni-strike']);
  });
});

describe("Mayasura's forge", () => {
  it('shows six weapons with the balance.json prices; only the Khadga is unlocked and equipped', () => {
    const f = forgeSnapshot(defaultMeta());
    expect(f.weapons.map((w) => w.id)).toEqual(['khadga', 'gada', 'dhanush', 'chakra', 'urumi', 'katar']);
    for (const w of WEAPONS.slice(1)) expect(w.price).toBe(BAL.economy.forge.unlock_weapon[w.id]);
    expect(f.weapons.filter((w) => w.unlocked).map((w) => w.id)).toEqual(['khadga']);
    expect(f.weapons.filter((w) => w.equipped).map((w) => w.id)).toEqual(['khadga']);
    expect(f.equipped).toBe('khadga');
  });

  it('the other weapons are forged with Ashtadhatu (refused when short), then carried', () => {
    const meta = defaultMeta();
    const gada = WEAPONS.find((w) => w.id === 'gada');
    meta.ashtadhatu = gada.price - 1;
    expect(equipWeapon(meta, 'gada')).toEqual({ ok: false, reason: 'locked' });
    expect(unlockWeapon(meta, 'gada')).toEqual({ ok: false, reason: 'cost' });
    expect(meta.ashtadhatu).toBe(gada.price - 1);
    meta.ashtadhatu = gada.price + 5;
    expect(unlockWeapon(meta, 'gada')).toEqual({ ok: true });
    expect(meta.ashtadhatu).toBe(5);
    expect(equipWeapon(meta, 'gada')).toEqual({ ok: true });
    expect(meta.forge.equipped).toBe('gada');
    expect(equipWeapon(meta, 'khadga')).toEqual({ ok: true });
    expect(unlockWeapon(meta, 'khadga')).toEqual({ ok: false, reason: 'owned' });
    expect(unlockWeapon(meta, 'nope').ok).toBe(false);
  });

  it('embers: up to 3 not yet taken, each +15% damage', () => {
    const rng = createRng(2);
    const offer = emberOffer(rng, []);
    expect(offer).toHaveLength(3);
    expect(new Set(offer.map((c) => c.id)).size).toBe(3);
    const left = emberOffer(rng, EMBERS.slice(0, 3).map((e) => e.id));
    expect(left.map((c) => c.id)).toEqual([EMBERS[3].id]);
    const m = modsFor([], emberParts([EMBERS[0].id]));
    expect(m.damageMul).toBeCloseTo(1.15, 9);
  });
});
