import { describe, expect, it } from 'vitest';
import BAL from '../data/balance.json';
import { createRng } from '../game/rng.js';
import { chamberPay, doorTypeProbs, doorTypeProbsMixed, doorWeights, rewardAmount, rollDoorCount, rollDoors, rollDoorTypes } from './rewards.js';

const RUN = BAL.run;
// docs/eternal-wars/balance/results/results.json "door_type_exact" (simulate.py door_type_probs mixed over the door counts)
const SIMULATOR_EXACT = {
  blessing: 0.65401938217848,
  punya: 0.4355265769259674,
  gold: 0.3559802471454163,
  lotus: 0.2654966516185494,
  soma: 0.2165736399672316,
  forge: 0.1654142977741211,
  ashtadhatu: 0.056989204390233875,
};

describe('door probabilities', () => {
  it('match simulate.py door_type_probs exactly', () => {
    const p = doorTypeProbsMixed(RUN.reward_weights);
    for (const [t, v] of Object.entries(SIMULATOR_EXACT)) expect(p[t]).toBeCloseTo(v, 12);
    const mean = Object.entries(RUN.doors.count_weights).reduce((s, [k, w]) => s + Number(k) * w, 0);
    expect(mean).toBeCloseTo(2.15, 12);
  });

  it('k = 1 is plain weight share and every k sums to k', () => {
    const w = RUN.reward_weights;
    const tot = Object.values(w).reduce((a, b) => a + b, 0);
    const p1 = doorTypeProbs(w, 1);
    for (const t of Object.keys(w)) expect(p1[t]).toBeCloseTo(w[t] / tot, 12);
    for (const k of [1, 2, 3]) expect(Object.values(doorTypeProbs(w, k)).reduce((a, b) => a + b, 0)).toBeCloseTo(k, 9);
  });
});

describe('door rolls', () => {
  it('the door count follows run.doors.count_weights', () => {
    const rng = createRng(11);
    const n = 40000;
    const c = { 1: 0, 2: 0, 3: 0 };
    for (let i = 0; i < n; i++) c[rollDoorCount(rng)]++;
    for (const [k, w] of Object.entries(RUN.doors.count_weights)) expect(c[k] / n).toBeCloseTo(w, 2);
  });

  it('the types behind the doors appear with the exact probabilities (sampled, all rules open)', () => {
    const w = RUN.reward_weights;
    const exact = doorTypeProbsMixed(w);
    const rng = createRng(7);
    const n = 60000;
    const seen = Object.fromEntries(Object.keys(w).map((t) => [t, 0]));
    for (let i = 0; i < n; i++) {
      const types = rollDoorTypes(rng, w, rollDoorCount(rng));
      expect(new Set(types).size).toBe(types.length); // never the same reward twice in one choice
      for (const t of types) seen[t]++;
    }
    for (const t of Object.keys(w)) expect(Math.abs(seen[t] / n - exact[t])).toBeLessThan(0.008);
  });

  it('rollDoors in a slice chamber matches the exact probabilities of its constrained weights', () => {
    const opts = { hpFrac: 0.6, hasBlessing: true, nextIndex: 2, realmIndex: 0 };
    const w = doorWeights(opts);
    const rng = createRng(99);
    const n = 40000;
    for (const k of [1, 2, 3]) {
      const exact = doorTypeProbs(w, k);
      const seen = Object.fromEntries(Object.keys(w).map((t) => [t, 0]));
      for (let i = 0; i < n; i++) for (const r of rollDoors(rng, { ...opts, k }).rewards) seen[r.type]++;
      for (const t of Object.keys(w)) expect(Math.abs(seen[t] / n - exact[t])).toBeLessThan(0.01);
    }
  });

  it('applies the reward rules of balance.json', () => {
    const R = RUN.reward_rules;
    // lotus x (1 + 2 x missing health)
    expect(doorWeights({ hpFrac: 1 }).lotus).toBeCloseTo(RUN.reward_weights.lotus, 9);
    expect(doorWeights({ hpFrac: 0.25 }).lotus).toBeCloseTo(RUN.reward_weights.lotus * (1 + R.lotus_weight_per_missing_health * 0.75), 9);
    // soma needs a blessing
    expect(doorWeights({ hasBlessing: false }).soma).toBeUndefined();
    expect(doorWeights({ hasBlessing: true }).soma).toBe(RUN.reward_weights.soma);
    // forge embers from chamber 2, max 1 a realm, 2 a run
    expect(doorWeights({ nextIndex: R.forge_from_chamber - 1 }).forge).toBeUndefined();
    expect(doorWeights({ nextIndex: R.forge_from_chamber }).forge).toBe(RUN.reward_weights.forge);
    expect(doorWeights({ nextIndex: 3, forgesRealm: R.forge_max_per_realm }).forge).toBeUndefined();
    expect(doorWeights({ nextIndex: 3, forgesRun: R.forge_max_per_run }).forge).toBeUndefined();
    // Ashtadhatu only from realm 2
    expect(doorWeights({ realmIndex: 0 }).ashtadhatu).toBeUndefined();
    expect(doorWeights({ realmIndex: 1 }).ashtadhatu).toBe(RUN.reward_weights.ashtadhatu);
    // blessing always possible
    expect(doorWeights({}).blessing).toBe(RUN.reward_weights.blessing);
  });

  it('pity: after blessing_pity_after_choices choices without a blessing door the next has one', () => {
    const rng = createRng(5);
    const pityAt = RUN.reward_rules.blessing_pity_after_choices;
    for (let i = 0; i < 2000; i++) {
      const out = rollDoors(rng, { k: 1, pity: pityAt, nextIndex: 2 });
      expect(out.rewards.map((r) => r.type)).toContain('blessing');
      expect(out.pity).toBe(0);
    }
    // the counter counts up on a choice without one and resets with one
    let pity = 0;
    let longest = 0;
    let run = 0;
    for (let i = 0; i < 20000; i++) {
      const out = rollDoors(rng, { k: 1, pity, nextIndex: 2 });
      const has = out.rewards.some((r) => r.type === 'blessing');
      expect(out.pity).toBe(has ? 0 : pity + 1);
      run = has ? 0 : run + 1;
      longest = Math.max(longest, run);
      pity = out.pity;
    }
    expect(longest).toBe(pityAt);
  });

  it('blessing doors name a giver by the giver weights (Vishasura 1.5 / 4.5) and show its side', () => {
    const rng = createRng(3);
    const n = 30000;
    let asura = 0;
    let blessings = 0;
    for (let i = 0; i < n; i++) {
      for (const r of rollDoors(rng, { k: 3, nextIndex: 2 }).rewards) {
        if (r.type !== 'blessing') {
          expect(r.kind).toBe(r.type);
          continue;
        }
        blessings++;
        expect(r.kind).toBe(r.side);
        expect(BAL.blessings.givers[r.giver].side).toBe(r.side);
        if (r.side === 'asura') asura++;
      }
    }
    expect(asura / blessings).toBeCloseTo(1.5 / 4.5, 2);
  });

  it('elite doors only from the realm elite_from chamber, at elite_chance', () => {
    const realm = RUN.realms[0];
    const rng = createRng(17);
    for (let i = 0; i < 3000; i++) for (const r of rollDoors(rng, { k: 3, nextIndex: realm.elite_from - 1, realm }).rewards) expect(r.elite).toBe(false);
    let elite = 0;
    let doors = 0;
    for (let i = 0; i < 20000; i++) {
      for (const r of rollDoors(rng, { k: 2, nextIndex: realm.elite_from, realm }).rewards) {
        doors++;
        if (r.elite) elite++;
      }
    }
    expect(elite / doors).toBeCloseTo(realm.elite_chance, 2);
  });
});

describe('reward amounts', () => {
  it('Punya, gold, Soma, lotus and the chamber pay follow economy.*', () => {
    const E = BAL.economy;
    const rng = createRng(21);
    for (let i = 0; i < 500; i++) {
      const p = rewardAmount(rng, 'punya', 0);
      expect(p).toBeGreaterThanOrEqual(Math.round(E.punya.door[0] * (1 - E.punya.spread)));
      expect(p).toBeLessThanOrEqual(Math.round(E.punya.door[0] * (1 + E.punya.spread)));
      const g = rewardAmount(rng, 'gold', 0);
      expect(g).toBeGreaterThanOrEqual(Math.round(E.gold.door[0] * 0.8));
      expect(g).toBeLessThanOrEqual(Math.round(E.gold.door[0] * 1.2));
      const ge = rewardAmount(rng, 'gold', 0, true);
      expect(ge).toBeGreaterThanOrEqual(Math.round(E.gold.door[0] * 0.8 * 2));
      const pay = chamberPay(rng, 0);
      expect(pay.punya).toBe(E.punya.per_chamber[0]);
      expect(pay.gold).toBeGreaterThanOrEqual(Math.round(E.gold.per_chamber[0] * (1 - E.gold.spread)));
      expect(pay.gold).toBeLessThanOrEqual(Math.round(E.gold.per_chamber[0] * (1 + E.gold.spread)));
    }
    expect(rewardAmount(rng, 'soma', 0)).toBe(E.soma_levels);
    expect(rewardAmount(rng, 'soma', 0, true)).toBe(E.soma_levels * RUN.elite.reward_multiplier);
    expect(rewardAmount(rng, 'lotus', 0)).toBe(E.lotus_heal);
    expect(rewardAmount(rng, 'ashtadhatu', 1)).toBe(E.ashtadhatu.door);
  });
});
