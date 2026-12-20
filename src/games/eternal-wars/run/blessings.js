// Blessings (RUN agent): the four givers, the pool of 50, the shrine offer, rarity, levels and the sim modifiers.
// Numbers from balance.json "blessings" (and checked against docs/eternal-wars/balance/simulate.py). PURE.
//
// Pool (simulate.py build_pool ids): per giver 4 slot blessings `<giver>-<slot>` (strike / special / cast / dash), 4 passives
// `<giver>-passive<i>`, 2 upgraded `<giver>-up-strike|cast` (need the giver's blessing in that slot), 1 legendary `<giver>-legendary`
// (needs any 2 of the giver's); per Deva giver 2 alliances with Vishasura `alliance-<deva>-vishasura-<i>` (need one of each).
// A held blessing: { id, giver, side, element, kind, slot?, name, text, rarity, level }.
// Each definition turns into sim modifiers (ARCHITECTURE.md "Modifiers"): mods(pw) -> partial mods, effects(pw) -> [{ on, fn(api, ev) }],
// where pw = rarity multiplier x (1 + level bonus) (legendary / alliance: no rarity multiplier, as in simulate.py).
import BAL from '../data/balance.json';

const BL = BAL.blessings;
export const GIVERS = Object.freeze(Object.keys(BL.givers));
export const DEVAS = Object.freeze(GIVERS.filter((g) => BL.givers[g].side === 'deva'));
export const ASURAS = Object.freeze(GIVERS.filter((g) => BL.givers[g].side === 'asura'));
export const RARITIES = Object.freeze(['common', 'rare', 'epic', 'divine']);
export const SLOTS = Object.freeze([...BL.slots]);

const NAMES = { indra: 'Indra', agni: 'Agni', varuna: 'Varuna', vishasura: 'Vishasura' };
export const GIVER_INFO = Object.freeze(
  Object.fromEntries(GIVERS.map((g) => [g, Object.freeze({ id: g, name: NAMES[g] || g, side: BL.givers[g].side, element: BL.givers[g].element, weight: BL.givers[g].weight })])),
);

/** A giver drawn by the balance.json weights (Vishasura 1.5, each Deva 1). */
export function pickGiver(rng) {
  let total = 0;
  for (const g of GIVERS) total += BL.givers[g].weight;
  let x = rng() * total;
  for (const g of GIVERS) {
    x -= BL.givers[g].weight;
    if (x <= 0) return g;
  }
  return GIVERS[GIVERS.length - 1];
}

/** bonus(L) = first_step x (1 - decay^(L-1)) / (1 - decay): +25%, +46%, +64% ... */
export function levelBonus(level) {
  const lv = BL.levels;
  return (lv.first_step * (1 - lv.decay ** (Math.max(1, level) - 1))) / (1 - lv.decay);
}

/** Rarity odds for a card at chamber `depth` (0 = the arrival shrine). */
export function rarityProbs(depth = 0, extraRare = 0) {
  const base = BL.rarity.base;
  const step = BL.rarity.per_depth;
  const p = {};
  for (const r of RARITIES) p[r] = base[r] + (step[r] || 0) * depth;
  p.rare += extraRare;
  p.common = 1 - p.rare - p.epic - p.divine;
  return p;
}

/** Roll a rarity; `rolls` > 1 keeps the best (elite chambers roll twice). */
export function rollRarity(rng, depth = 0, rolls = 1, extraRare = 0) {
  const p = rarityProbs(depth, extraRare);
  let best = 0;
  for (let i = 0; i < rolls; i++) {
    const x = rng();
    let acc = 0;
    for (let j = 0; j < RARITIES.length; j++) {
      acc += p[RARITIES[j]];
      if (x <= acc || j === RARITIES.length - 1) {
        best = Math.max(best, j);
        break;
      }
    }
  }
  return RARITIES[best];
}

/** The strength a held blessing scales its numbers by. */
export function powerOf(b) {
  const rar = b.kind === 'legendary' || b.kind === 'alliance' ? 1 : BL.rarity.multiplier[b.rarity] || 1;
  return rar * (1 + levelBonus(b.level || 1));
}

// ---------------------------------------------------------------- effect helpers (only the sim api of ARCHITECTURE.md)
let effectDepth = 0;
/** Effects never re-trigger each other: a hit an effect causes does not run the on-hit effects again. */
function guarded(fn) {
  return (api, ev) => {
    if (effectDepth > 0 || !api) return;
    effectDepth++;
    try {
      fn(api, ev || {});
    } finally {
      effectDepth--;
    }
  };
}
// the sim may tag hits with source ('strike'|'special'|'cast'|'dash'|'effect') and effect: true; untagged hits count as strikes
const enemyHit = (ev) => ev && ev.target === 'enemy' && !ev.effect && ev.source !== 'effect' && !ev.blocked;
const strikeHit = (ev) => enemyHit(ev) && (ev.source == null || ev.source === 'strike');
const has = (api, id, status) => (api.enemy?.(id)?.statuses?.[status] || 0) > 0;
const P = (api) => api.player?.() || { x: 0, z: 0, hp: 1, maxHp: 1, fx: 0, fz: -1 };
const near = (api, x, z, n, range) => api.nearest?.(x, z, n, range) || [];
const ahead = (ev, m) => ({ x: (ev.x || 0) + (ev.fx || 0) * m, z: (ev.z || 0) + (ev.fz || 0) * m });

// ---------------------------------------------------------------- the pool
// mods: (pw) -> partial mods.  fx: (pw) -> [[on, fn(api, ev)], ...]
const DEFS = [
  // ---------------- Indra: lightning (Deva)
  { id: 'indra-strike', slot: 'strike', name: 'Vajra Edge', text: 'Strikes arc lightning to 2 nearby foes.',
    fx: (pw) => [['hit', (api, ev) => strikeHit(ev) && api.chain?.(ev.id, 2, 5, 3.5 * pw, 'lightning')]] },
  { id: 'indra-special', slot: 'special', name: 'Thunderclap', text: 'Your special calls down a lightning blast.',
    mods: (pw) => ({ specialDamageMul: 1 + 0.1 * pw }),
    fx: (pw) => [['special', (api, ev) => { const a = ahead(ev, 2); api.damageCircle?.(a.x, a.z, 3, 18 * pw * (0.5 + 0.5 * (ev.charge ?? 1)), 'lightning'); }]] },
  { id: 'indra-cast', slot: 'cast', name: 'Sky Bolt', text: 'Your divine cast becomes a bolt of lightning.',
    mods: (pw) => ({ castKind: 'lightning', castDamageMul: pw }) },
  { id: 'indra-dash', slot: 'dash', name: 'Storm Step', text: 'Dashing strikes the nearest foe with lightning.',
    fx: (pw) => [['dash', (api, ev) => { const e = near(api, ev.x, ev.z, 1, 6)[0]; if (e) api.chain?.(e.id, 1, 5, 8 * pw, 'lightning'); }]] },
  { id: 'indra-passive0', name: 'Static Charge', text: 'Your hits shock foes, slowing their attacks.',
    fx: (pw) => [['hit', (api, ev) => enemyHit(ev) && api.status?.(ev.id, 'shock', 2, 0.25 * pw)]] },
  { id: 'indra-passive1', name: 'King of the Sky', text: 'Deal 10% more damage.', mods: (pw) => ({ damageMul: 1 + 0.1 * pw }) },
  { id: 'indra-passive2', name: 'Swift Wind', text: 'Move 12% faster.', mods: (pw) => ({ moveSpeedMul: 1 + 0.12 * pw }) },
  { id: 'indra-passive3', name: 'Gathering Storm', text: 'Gem charges refill 25% faster.', mods: (pw) => ({ gemRegenMul: 1 + 0.25 * pw }) },
  { id: 'indra-up-strike', needsSlot: 'strike', name: 'Forked Vajra', text: 'Strike lightning jumps to 2 more foes.',
    fx: (pw) => [['hit', (api, ev) => strikeHit(ev) && api.chain?.(ev.id, 4, 6, 2.5 * pw, 'lightning')]] },
  { id: 'indra-up-cast', needsSlot: 'cast', name: 'Thunderhead', text: 'Casts leave a storm cloud that strikes foes.',
    fx: (pw) => [['cast', (api, ev) => { const a = ahead(ev, 5); api.zone?.('lightning', a.x, a.z, 2.5, 3, 7 * pw, 'lightning'); }]] },
  { id: 'indra-legendary', name: 'Wrath of Indra', text: 'Every kill calls lightning on nearby foes.',
    fx: (pw) => [['kill', (api, ev) => api.damageCircle?.(ev.x, ev.z, 3.5, 22 * pw, 'lightning')]] },

  // ---------------- Agni: fire (Deva)
  { id: 'agni-strike', slot: 'strike', name: 'Burning Blade', text: 'Strikes set foes on fire.',
    fx: (pw) => [['hit', (api, ev) => strikeHit(ev) && api.status?.(ev.id, 'burn', 3, 3 * pw)]] },
  { id: 'agni-special', slot: 'special', name: 'Flame Burst', text: 'Your special erupts in a ring of fire.',
    mods: (pw) => ({ specialDamageMul: 1 + 0.1 * pw }),
    fx: (pw) => [['special', (api, ev) => { api.damageCircle?.(ev.x, ev.z, 3.2, 16 * pw, 'fire'); api.zone?.('fire', ev.x, ev.z, 2.6, 2, 6 * pw, 'fire'); }]] },
  { id: 'agni-cast', slot: 'cast', name: 'Fire Spear', text: 'Your divine cast becomes a fireball.', mods: (pw) => ({ castKind: 'fire', castDamageMul: pw }) },
  { id: 'agni-dash', slot: 'dash', name: 'Trail of Fire', text: 'Your dash leaves a trail of fire.',
    mods: () => ({ dashKind: 'fire' }),
    fx: (pw) => [['dash', (api, ev) => api.zone?.('fire', ev.x, ev.z, 1.3, 2.5, 8 * pw, 'fire')]] },
  { id: 'agni-passive0', name: 'Kindled Heart', text: 'Foes you defeat burst into flame.',
    fx: (pw) => [['kill', (api, ev) => api.damageCircle?.(ev.x, ev.z, 2.5, 10 * pw, 'fire')]] },
  { id: 'agni-passive1', name: 'Eager Flame', text: 'Strike 10% faster.', mods: (pw) => ({ strikeSpeedMul: 1 + 0.1 * pw }) },
  { id: 'agni-passive2', name: 'Hearth Fire', text: 'Heal 6 health when you clear a chamber.', fx: (pw) => [['clear', (api) => api.heal?.(6 * pw)]] },
  { id: 'agni-passive3', name: 'Ember Skin', text: 'Foes that hurt you catch fire.',
    fx: (pw) => [['hurt', (api) => { const p = P(api); for (const e of near(api, p.x, p.z, 3, 3)) api.status?.(e.id, 'burn', 3, 3 * pw); }]] },
  { id: 'agni-up-strike', needsSlot: 'strike', name: 'Wildfire', text: 'Striking a burning foe spreads the fire.',
    fx: (pw) => [['hit', (api, ev) => strikeHit(ev) && has(api, ev.id, 'burn') && api.damageCircle?.(ev.x, ev.z, 2, 5 * pw, 'fire')]] },
  { id: 'agni-up-cast', needsSlot: 'cast', name: 'Fire Rain', text: 'Casts leave a pool of flame behind.',
    fx: (pw) => [['cast', (api, ev) => { const a = ahead(ev, 5); api.zone?.('fire', a.x, a.z, 2.2, 3, 8 * pw, 'fire'); }]] },
  { id: 'agni-legendary', name: 'Living Flame', text: 'Your third strike unleashes a wave of fire.',
    fx: (pw) => [['heavy', (api, ev) => { const a = ahead(ev, 1.5); api.damageCircle?.(a.x, a.z, 3.5, 22 * pw, 'fire'); }]] },

  // ---------------- Varuna: water (Deva)
  { id: 'varuna-strike', slot: 'strike', name: 'Tidal Edge', text: 'Strikes slow foes like deep water.',
    fx: (pw) => [['hit', (api, ev) => strikeHit(ev) && api.status?.(ev.id, 'slow', 2, Math.min(0.6, 0.3 * pw))]] },
  { id: 'varuna-special', slot: 'special', name: 'Crashing Wave', text: 'Your special sends a wave that pushes foes.',
    mods: (pw) => ({ specialDamageMul: 1 + 0.1 * pw }),
    fx: (pw) => [['special', (api, ev) => {
      for (const e of near(api, ev.x, ev.z, 8, 4.5)) api.knockback?.(e.id, ev.x, ev.z, 9);
      api.damageCircle?.(ev.x, ev.z, 4.5, 12 * pw, 'water');
    }]] },
  { id: 'varuna-cast', slot: 'cast', name: "Varuna's Tide", text: 'Your divine cast becomes a pushing wave.', mods: (pw) => ({ castKind: 'wave', castDamageMul: pw }) },
  { id: 'varuna-dash', slot: 'dash', name: 'Riptide', text: 'Your dash leaves a whirlpool that slows foes.',
    mods: () => ({ dashKind: 'water' }),
    fx: (pw) => [['dash', (api, ev) => api.zone?.('water', ev.x, ev.z, 1.6, 2.5, 3 * pw, 'water')]] },
  { id: 'varuna-passive0', name: 'Still Waters', text: 'Take 10% less damage.', mods: (pw) => ({ damageTakenMul: Math.max(0.5, 1 - 0.1 * pw) }) },
  { id: 'varuna-passive1', name: 'Healing Spring', text: 'Heal 8 health when you clear a chamber.', fx: (pw) => [['clear', (api) => api.heal?.(8 * pw)]] },
  { id: 'varuna-passive2', name: 'Swift Current', text: 'Dash 20% farther.', mods: (pw) => ({ dashDistMul: 1 + 0.2 * pw }) },
  { id: 'varuna-passive3', name: 'Keeper of Oaths', text: 'Heal 2 health for every foe you defeat.', fx: (pw) => [['kill', (api) => api.heal?.(2 * pw)]] },
  { id: 'varuna-up-strike', needsSlot: 'strike', name: 'Drowning Tide', text: 'Striking a slowed foe bursts in water.',
    fx: (pw) => [['hit', (api, ev) => strikeHit(ev) && has(api, ev.id, 'slow') && api.damageCircle?.(ev.x, ev.z, 1.6, 5 * pw, 'water')]] },
  { id: 'varuna-up-cast', needsSlot: 'cast', name: 'Great Flood', text: 'Casts leave deep water that slows foes.',
    fx: (pw) => [['cast', (api, ev) => { const a = ahead(ev, 5); api.zone?.('water', a.x, a.z, 2.6, 3.5, 3 * pw, 'water'); }]] },
  { id: 'varuna-legendary', name: "Makara's Wrath", text: 'When you are hurt, a wave throws foes back.',
    fx: (pw) => [['hurt', (api) => {
      const p = P(api);
      for (const e of near(api, p.x, p.z, 6, 3.5)) api.knockback?.(e.id, p.x, p.z, 10);
      api.damageCircle?.(p.x, p.z, 3.5, 14 * pw, 'water');
    }]] },

  // ---------------- Vishasura: shadow and ember (Asura)
  { id: 'vishasura-strike', slot: 'strike', name: 'Shadow Fang', text: 'Strikes weaken foes, so they hit softer.',
    fx: (pw) => [['hit', (api, ev) => strikeHit(ev) && api.status?.(ev.id, 'weaken', 3, Math.min(0.5, 0.25 * pw))]] },
  { id: 'vishasura-special', slot: 'special', name: 'Ember Glaive', text: 'Your special leaves a pool of violet ember.',
    mods: (pw) => ({ specialDamageMul: 1 + 0.1 * pw }),
    fx: (pw) => [['special', (api, ev) => { const a = ahead(ev, 1.5); api.zone?.('shadow', a.x, a.z, 2.6, 3, 9 * pw, 'shadow'); }]] },
  { id: 'vishasura-cast', slot: 'cast', name: 'Night Bolt', text: 'Your divine cast becomes a bolt of shadow.', mods: (pw) => ({ castKind: 'shadow', castDamageMul: pw }) },
  { id: 'vishasura-dash', slot: 'dash', name: 'Shadow Step', text: 'Your dash leaves a shadow that burns foes.',
    mods: () => ({ dashKind: 'shadow' }),
    fx: (pw) => [['dash', (api, ev) => api.zone?.('shadow', ev.x, ev.z, 1.4, 2.5, 8 * pw, 'shadow')]] },
  { id: 'vishasura-passive0', name: 'Blood Price', text: 'Kills heal 3 health, but you take 10% more damage.',
    mods: () => ({ damageTakenMul: 1.1 }), fx: (pw) => [['kill', (api) => api.heal?.(3 * pw)]] },
  { id: 'vishasura-passive1', name: 'Broken Horn', text: 'Deal 18% more damage, but take 8% more.', mods: (pw) => ({ damageMul: 1 + 0.18 * pw, damageTakenMul: 1.08 }) },
  { id: 'vishasura-passive2', name: 'Two Shadows', text: 'Gain an extra dash charge.', mods: () => ({ dashCharges: 2 }) },
  { id: 'vishasura-passive3', name: 'Ember Eyes', text: 'Hits on weakened foes deal extra shadow damage.',
    fx: (pw) => [['hit', (api, ev) => enemyHit(ev) && has(api, ev.id, 'weaken') && api.damageCircle?.(ev.x, ev.z, 0.8, 3 * pw, 'shadow')]] },
  { id: 'vishasura-up-strike', needsSlot: 'strike', name: 'Deep Venom', text: 'Striking a weakened foe cuts it twice.',
    fx: (pw) => [['hit', (api, ev) => strikeHit(ev) && has(api, ev.id, 'weaken') && api.damageCircle?.(ev.x, ev.z, 0.8, (ev.amount || 10) * 0.35 * pw, 'shadow')]] },
  { id: 'vishasura-up-cast', needsSlot: 'cast', name: 'Eclipse', text: 'Casts leave a shadow pool that weakens foes.',
    fx: (pw) => [['cast', (api, ev) => {
      const a = ahead(ev, 5);
      api.zone?.('shadow', a.x, a.z, 2.4, 3, 5 * pw, 'shadow');
      for (const e of near(api, a.x, a.z, 6, 2.4)) api.status?.(e.id, 'weaken', 3, 0.3);
    }]] },
  { id: 'vishasura-legendary', name: "Asura's Fury", text: 'Below half health, your hits deal 30% more.',
    fx: (pw) => [['hit', (api, ev) => {
      const p = P(api);
      if (enemyHit(ev) && p.hp < p.maxHp / 2) api.damageCircle?.(ev.x, ev.z, 0.6, (ev.amount || 10) * 0.3 * pw, 'shadow');
    }]] },

  // ---------------- alliances: a Deva and Vishasura together
  { id: 'alliance-indra-vishasura-0', pair: ['indra', 'vishasura'], name: 'Black Thunder', text: 'Shocked foes you strike are also weakened.',
    fx: () => [['hit', (api, ev) => enemyHit(ev) && has(api, ev.id, 'shock') && api.status?.(ev.id, 'weaken', 3, 0.3)]] },
  { id: 'alliance-indra-vishasura-1', pair: ['indra', 'vishasura'], name: 'Storm of Ages', text: 'Every kill sends dark lightning to 3 foes.',
    fx: (pw) => [['kill', (api, ev) => { for (const e of near(api, ev.x, ev.z, 3, 7)) api.damageCircle?.(e.x, e.z, 0.7, 12 * pw, 'lightning'); }]] },
  { id: 'alliance-agni-vishasura-0', pair: ['agni', 'vishasura'], name: 'Hellfire', text: 'Burning foes you strike are also weakened.',
    fx: () => [['hit', (api, ev) => enemyHit(ev) && has(api, ev.id, 'burn') && api.status?.(ev.id, 'weaken', 3, 0.3)]] },
  { id: 'alliance-agni-vishasura-1', pair: ['agni', 'vishasura'], name: 'Ash and Ember', text: 'Your dash scorches foes with shadow fire.',
    fx: (pw) => [['dash', (api, ev) => { api.damageCircle?.(ev.x, ev.z, 2, 10 * pw, 'fire'); api.zone?.('shadow', ev.x, ev.z, 1.6, 2, 5 * pw, 'shadow'); }]] },
  { id: 'alliance-varuna-vishasura-0', pair: ['varuna', 'vishasura'], name: 'Dark Tide', text: 'Slowed foes you strike are also weakened.',
    fx: () => [['hit', (api, ev) => enemyHit(ev) && has(api, ev.id, 'slow') && api.status?.(ev.id, 'weaken', 3, 0.3)]] },
  { id: 'alliance-varuna-vishasura-1', pair: ['varuna', 'vishasura'], name: 'Black Current', text: 'Kills leave dark water that slows foes.',
    fx: (pw) => [['kill', (api, ev) => api.zone?.('water', ev.x, ev.z, 2, 3, 4 * pw, 'shadow')]] },
];

function kindOf(d) {
  if (d.pair) return 'alliance';
  if (d.slot) return 'slot';
  if (d.needsSlot) return 'upgraded';
  if (d.id.endsWith('-legendary')) return 'legendary';
  return 'passive';
}

/** Every blessing: { id, giver, side, element, kind, slot?, needsSlot?, pair?, name, text } (+ the private mods / fx builders). */
export const POOL = Object.freeze(
  DEFS.map((d) => {
    const giver = d.pair ? d.pair[0] : d.id.split('-')[0];
    const info = GIVER_INFO[giver];
    return Object.freeze({ ...d, giver, side: info.side, element: info.element, kind: kindOf(d) });
  }),
);
export const BY_ID = Object.freeze(Object.fromEntries(POOL.map((b) => [b.id, b])));

// ---------------------------------------------------------------- the offer
const countFrom = (held, giver) => held.reduce((n, b) => n + (b.giver === giver ? 1 : 0), 0);

/** The card weight of a pool item for a prince holding `held` (0 = not offerable): balance.json card_weights + prerequisites. */
export function eligibleWeight(item, held = []) {
  if (held.some((b) => b.id === item.id)) return 0;
  const w = BL.card_weights;
  switch (item.kind) {
    case 'slot': {
      const cur = held.find((b) => b.kind === 'slot' && b.slot === item.slot);
      if (!cur) return w.slot_empty;
      return cur.giver === item.giver ? 0 : w.slot_filled_other_giver;
    }
    case 'passive':
      return w.passive;
    case 'upgraded':
      return held.some((b) => b.kind === 'slot' && b.slot === item.needsSlot && b.giver === item.giver) ? w.upgraded : 0;
    case 'legendary':
      return countFrom(held, item.giver) >= 2 ? w.legendary : 0;
    case 'alliance':
      return countFrom(held, item.pair[0]) >= 1 && countFrom(held, item.pair[1]) >= 1 ? w.alliance : 0;
    default:
      return 0;
  }
}

/** n cards from one giver (its own blessings and its alliances), by weight, without replacement. */
export function drawCards(rng, giver, n, held = [], exclude = new Set()) {
  const cands = [];
  for (const it of POOL) {
    if (exclude.has(it.id)) continue;
    if (it.giver !== giver && !(it.kind === 'alliance' && it.pair.includes(giver))) continue;
    const w = eligibleWeight(it, held);
    if (w > 0) cands.push([it, w]);
  }
  const out = [];
  for (let i = 0; i < n && cands.length; i++) {
    let tot = 0;
    for (const [, w] of cands) tot += w;
    let x = rng() * tot;
    let pick = cands.length - 1;
    for (let j = 0; j < cands.length; j++) {
      x -= cands[j][1];
      if (x <= 0) {
        pick = j;
        break;
      }
    }
    out.push(cands[pick][0]);
    cands.splice(pick, 1);
  }
  return out;
}

/** A public card / held-blessing record (no functions). */
function cardOf(it, rarity, held) {
  const cur = it.kind === 'slot' ? held.find((b) => b.kind === 'slot' && b.slot === it.slot) : null;
  return {
    id: it.id,
    giver: it.giver,
    side: it.side,
    element: it.element,
    kind: it.kind,
    slot: it.slot || null,
    pair: it.pair || null,
    name: it.name,
    text: it.text,
    rarity,
    level: 1,
    power: BL.rarity.multiplier[rarity] || 1,
    replaces: cur ? cur.name : null,
  };
}

/**
 * A shrine's offer: 2 cards from the door's giver + 1 from the other side of the war (a random Deva for Vishasura's shrine,
 * Vishasura for a Deva's). Each card rolls its rarity at `depth` (best of `rolls`); legendary cards are Divine, alliances Epic.
 */
export function makeOffer(rng, { giver, depth = 0, held = [], rolls = 1, extraRare = 0 } = {}) {
  const other = GIVER_INFO[giver].side === 'asura' ? DEVAS[Math.floor(rng() * DEVAS.length)] : ASURAS[Math.floor(rng() * ASURAS.length)];
  const items = drawCards(rng, giver, BL.offer.from_door_giver, held, new Set());
  items.push(...drawCards(rng, other, BL.offer.from_other_side, held, new Set(items.map((c) => c.id))));
  return items.map((it) => {
    let r = rollRarity(rng, depth, rolls, extraRare);
    if (it.kind === 'legendary') r = 'divine';
    else if (it.kind === 'alliance') r = 'epic';
    return cardOf(it, r, held);
  });
}

/** Take a card: a slot blessing replaces the one held in that slot. Returns the new held list (never mutates). */
export function takeBlessing(held, card) {
  const it = BY_ID[card.id];
  if (!it) return held;
  const keep = it.kind === 'slot' ? held.filter((b) => !(b.kind === 'slot' && b.slot === it.slot)) : held.filter((b) => b.id !== it.id);
  const { replaces, power, ...rest } = cardOf(it, card.rarity || 'common', held);
  return [...keep, { ...rest, level: 1 }];
}

/** Soma: up to 3 held blessings to level up, strongest kind first (the power_value order simulate.py levels by). */
export function somaOffer(held, levels = 1) {
  const value = (b) => BL.power_value[b.kind === 'slot' ? b.slot : b.kind] || 0;
  return [...held]
    .filter((b) => (b.level || 1) < BL.levels.max)
    .sort((a, b) => value(b) - value(a))
    .slice(0, 3)
    .map((b) => ({ ...b, levelTo: Math.min(BL.levels.max, (b.level || 1) + levels), soma: true }));
}

/** Raise one held blessing by `levels` (max balance.json levels.max). Returns the new held list. */
export function applySoma(held, id, levels = 1) {
  return held.map((b) => (b.id === id ? { ...b, level: Math.min(BL.levels.max, (b.level || 1) + levels) } : b));
}

// ---------------------------------------------------------------- modifiers for the sim
export const BASE_MODS = Object.freeze({
  damageMul: 1, strikeSpeedMul: 1, moveSpeedMul: 1, dashDistMul: 1, dashCharges: 1, damageTakenMul: 1, gemRegenMul: 1,
  castDamageMul: 1, specialDamageMul: 1, castKind: 'bolt', dashKind: null,
});
const MULS = ['damageMul', 'strikeSpeedMul', 'moveSpeedMul', 'dashDistMul', 'damageTakenMul', 'gemRegenMul', 'castDamageMul', 'specialDamageMul'];

/** Merge partial mods: the *Mul fields multiply, dashCharges takes the max, castKind / dashKind the last one set. */
export function mergeMods(parts, effects = []) {
  const m = { ...BASE_MODS };
  for (const p of parts) {
    if (!p) continue;
    for (const k of MULS) if (p[k] != null) m[k] *= p[k];
    if (p.dashCharges != null) m.dashCharges = Math.max(m.dashCharges, p.dashCharges);
    if (p.castKind) m.castKind = p.castKind;
    if (p.dashKind) m.dashKind = p.dashKind;
  }
  m.effects = effects;
  return m;
}

/** A blessing / ember definition's mods and effects at power pw: { mods, effects: [{ id, on, fn }] }. */
export function buildParts(def, pw, idPrefix = def.id) {
  const mods = def.mods ? def.mods(pw) : null;
  const effects = (def.fx ? def.fx(pw) : []).map(([on, fn], i) => ({ id: `${idPrefix}:${i}`, on, fn: guarded(fn) }));
  return { mods, effects };
}

/** Mods for the held blessings (+ extra parts, e.g. forge embers): the sim's setMods argument. */
export function modsFor(held = [], extra = []) {
  const parts = [];
  const effects = [];
  for (const b of held) {
    const def = BY_ID[b.id];
    if (!def) continue;
    const p = buildParts(def, powerOf(b));
    parts.push(p.mods);
    effects.push(...p.effects);
  }
  for (const p of extra) {
    parts.push(p.mods);
    effects.push(...(p.effects || []));
  }
  return mergeMods(parts, effects);
}
