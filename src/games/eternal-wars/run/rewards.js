// Doors and rewards (RUN agent), exactly per balance.json run.doors / run.reward_weights / run.reward_rules / run.elite and
// economy.*. PURE: every random number comes from the injected rng.
//
// A door's reward (run.state.doors[].reward, chamber.reward):
//   { kind, type, giver?, side?, element?, elite }
//   type: the balance name  'blessing' | 'punya' | 'gold' | 'lotus' | 'soma' | 'forge' | 'ashtadhatu'  (+ 'sealed' for the slice's last gate)
//   kind: what the emblem shows (ARCHITECTURE.md): 'deva' | 'asura' for a blessing (with giver), else the type itself
//   elite: an iron crown on the gate: 1.5x the enemies, double the reward, best-of-two blessing rarity
import BAL from '../data/balance.json';
import { GIVER_INFO, pickGiver } from './blessings.js';

const RUN = BAL.run;
const RULES = RUN.reward_rules;
const ECON = BAL.economy;
export const REWARD_TYPES = Object.freeze(Object.keys(RUN.reward_weights));

/** Exact P(type appears among k doors) when k types are drawn without replacement, proportional to weight (simulate.py door_type_probs). */
export function doorTypeProbs(weights, k) {
  const types = Object.keys(weights);
  const out = Object.fromEntries(types.map((t) => [t, 0]));
  let totalP = 0;
  const walk = (prefix, p, left) => {
    if (prefix.length === k) {
      totalP += p;
      for (const t of prefix) out[t] += p;
      return;
    }
    for (const t of types) {
      if (prefix.includes(t)) continue;
      walk([...prefix, t], (p * weights[t]) / left, left - weights[t]);
    }
  };
  walk([], 1, types.reduce((s, t) => s + weights[t], 0));
  for (const t of types) out[t] /= totalP || 1;
  return out;
}

/** The same, mixed over the door count distribution (balance.json run.doors.count_weights). */
export function doorTypeProbsMixed(weights, countWeights = RUN.doors.count_weights) {
  const out = Object.fromEntries(Object.keys(weights).map((t) => [t, 0]));
  for (const [k, pk] of Object.entries(countWeights)) {
    const p = doorTypeProbs(weights, Math.min(Number(k), Object.keys(weights).length));
    for (const t of Object.keys(out)) out[t] += pk * p[t];
  }
  return out;
}

export function weightedPick(rng, weights) {
  const keys = Object.keys(weights);
  let total = 0;
  for (const k of keys) total += weights[k];
  let x = rng() * total;
  for (const k of keys) {
    x -= weights[k];
    if (x <= 0) return k;
  }
  return keys[keys.length - 1];
}

/** How many exits the next chamber has: 1, 2 or 3 by run.doors.count_weights. */
export function rollDoorCount(rng) {
  return Number(weightedPick(rng, RUN.doors.count_weights));
}

/**
 * The reward weights for the doors into chamber `nextIndex` (1-based, counted over the whole run like simulate.py's depth):
 * lotus x(1 + 2 x missing health), no Soma without a blessing, forge embers from chamber 2 and at most 1 a realm / 2 a run,
 * Ashtadhatu only from realm 2.
 */
export function doorWeights({ hpFrac = 1, hasBlessing = false, nextIndex = 1, forgesRun = 0, forgesRealm = 0, realmIndex = 0 } = {}) {
  const w = { ...RUN.reward_weights };
  w.lotus *= 1 + RULES.lotus_weight_per_missing_health * (1 - Math.max(0, Math.min(1, hpFrac)));
  if (RULES.soma_needs_blessing && !hasBlessing) delete w.soma;
  if (nextIndex < RULES.forge_from_chamber || forgesRun >= RULES.forge_max_per_run || forgesRealm >= RULES.forge_max_per_realm) delete w.forge;
  if (realmIndex + 1 < RULES.ashtadhatu_from_realm) delete w.ashtadhatu;
  return w;
}

/** k distinct reward types drawn by weight without replacement; a forced blessing (pity) takes the first slot. */
export function rollDoorTypes(rng, weights, k, forceBlessing = false) {
  const types = forceBlessing && weights.blessing != null ? ['blessing'] : [];
  const left = { ...weights };
  for (const t of types) delete left[t];
  while (types.length < k && Object.keys(left).length) {
    const t = weightedPick(rng, left);
    types.push(t);
    delete left[t];
  }
  return types;
}

/** One door's reward object from its type (a blessing gets a giver by the balance.json giver weights). */
export function makeDoorReward(type, { giver = null, elite = false } = {}) {
  if (type === 'blessing') {
    const g = GIVER_INFO[giver];
    return { kind: g.side, type, giver, side: g.side, element: g.element, elite: !!elite };
  }
  return { kind: type, type, elite: !!elite };
}

/**
 * Roll the doors out of a cleared chamber. opts: { k, hpFrac, hasBlessing, nextIndex, forgesRun, forgesRealm, realmIndex, pity, realm }.
 * Returns { rewards: [reward per exit], pity: the new pity count }. Pity: after `blessing_pity_after_choices` door sets in a row
 * without a blessing door, the next set always has one.
 */
export function rollDoors(rng, opts = {}) {
  const { k = 2, nextIndex = 1, pity = 0, realm = RUN.realms[0] } = opts;
  const weights = doorWeights(opts);
  const force = pity >= RULES.blessing_pity_after_choices;
  const types = rollDoorTypes(rng, weights, k, force);
  for (let i = types.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [types[i], types[j]] = [types[j], types[i]];
  }
  const rewards = types.map((t) => {
    const giver = t === 'blessing' ? pickGiver(rng) : null;
    const elite = nextIndex >= realm.elite_from && rng() < realm.elite_chance;
    return makeDoorReward(t, { giver, elite });
  });
  return { rewards, pity: types.includes('blessing') ? 0 : pity + 1 };
}

/** The size of a reward when it is placed: Punya / gold / Ashtadhatu amounts, Soma levels, the lotus heal fraction. */
export function rewardAmount(rng, type, realmIndex = 0, elite = false) {
  const mult = elite ? RUN.elite.reward_multiplier : 1;
  const ri = Math.max(0, Math.min(2, realmIndex));
  switch (type) {
    case 'punya': {
      const sp = ECON.punya.spread;
      return Math.max(1, Math.round(ECON.punya.door[ri] * rng.range(1 - sp, 1 + sp) * mult));
    }
    case 'gold':
      return Math.max(1, Math.round(ECON.gold.door[ri] * rng.range(0.8, 1.2) * mult));
    case 'ashtadhatu':
      return ECON.ashtadhatu.door * mult;
    case 'soma':
      return ECON.soma_levels * mult;
    case 'lotus':
      return ECON.lotus_heal * (elite ? 1.67 : 1);
    default:
      return 0;
  }
}

/** Punya and gold every cleared combat chamber pays (economy.punya / gold .per_chamber). */
export function chamberPay(rng, realmIndex = 0) {
  const ri = Math.max(0, Math.min(2, realmIndex));
  const sp = ECON.gold.spread;
  return { punya: ECON.punya.per_chamber[ri], gold: Math.round(ECON.gold.per_chamber[ri] * rng.range(1 - sp, 1 + sp)) };
}

const LABELS = {
  punya: 'Punya',
  gold: 'Gold',
  lotus: 'Lotus',
  soma: 'Soma',
  forge: "Mayasura's ember",
  ashtadhatu: 'Ashtadhatu',
  sealed: 'The sealed gate',
};

/** A short label for a reward: "Agni's blessing", "Lotus", "Gold". */
export function rewardLabel(r) {
  if (!r) return '';
  if (r.type === 'blessing') return `${GIVER_INFO[r.giver]?.name || 'A'}'s blessing`;
  return LABELS[r.type] || r.type;
}

/** The "Press E" text to take a placed reward. */
export function takePrompt(r) {
  switch (r?.type) {
    case 'blessing':
      return `Accept ${GIVER_INFO[r.giver]?.name || 'the'}'s blessing`;
    case 'lotus':
      return 'Pick the lotus';
    case 'punya':
      return `Gather ${r.amount || ''} Punya`.replace('  ', ' ');
    case 'gold':
      return `Take ${r.amount || ''} gold`.replace('  ', ' ');
    case 'soma':
      return 'Drink the Soma';
    case 'forge':
      return "Take Mayasura's ember";
    case 'ashtadhatu':
      return 'Take the Ashtadhatu';
    default:
      return 'Take';
  }
}
