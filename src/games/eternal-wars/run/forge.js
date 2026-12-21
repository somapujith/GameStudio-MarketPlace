// Mayasura's forge (RUN agent): the weapon rack in the hall (six weapons, Ashtadhatu prices from balance.json economy.forge)
// and the forge embers a run can find behind a door (each changes how the Khadga works). PURE.
// Every weapon of the rack is playable: each is forged once with Ashtadhatu, then equipped (its moveset: sim/weapons.js; its animation: render/actors/moves/).
import BAL from '../data/balance.json';
import { buildParts } from './blessings.js';

const PRICES = BAL.economy.forge.unlock_weapon;

export const WEAPONS = Object.freeze([
  { id: 'khadga', name: 'Khadga', text: "The prince's straight sword. Balanced.", price: 0 },
  { id: 'gada', name: 'Gada', text: 'A heavy war mace. Every hit staggers.', price: PRICES.gada },
  { id: 'dhanush', name: 'Dhanush', text: 'A recurve bow. Strike from afar.', price: PRICES.dhanush },
  { id: 'chakra', name: 'Chakra', text: 'A sharp discus that ricochets and returns.', price: PRICES.chakra },
  { id: 'urumi', name: 'Urumi', text: 'A coiled sword-whip for wide, sweeping arcs.', price: PRICES.urumi },
  { id: 'katar', name: 'Katar', text: 'Twin punch-daggers. Very fast, very close.', price: PRICES.katar },
].map((w) => Object.freeze(w)));
export const WEAPON_IDS = Object.freeze(WEAPONS.map((w) => w.id));
/** Weapons with animations and combat in this build. */
// every weapon of the rack can be forged and carried: each has its moveset (sim/weapons.js) and its animation (render/actors/moves/)
export const PLAYABLE = Object.freeze(['khadga', 'gada', 'katar', 'urumi', 'dhanush', 'chakra']);

/** The rack snapshot: { weapons: [{ id, name, text, price, unlocked, equipped, playable, soon }], ashtadhatu, equipped }. */
export function forgeSnapshot(meta) {
  const unlocked = new Set(meta?.forge?.unlocked || ['khadga']);
  const equipped = meta?.forge?.equipped || 'khadga';
  return {
    weapons: WEAPONS.map((w) => ({
      id: w.id,
      name: w.name,
      text: w.text,
      price: w.price,
      unlocked: unlocked.has(w.id),
      equipped: w.id === equipped,
      playable: PLAYABLE.includes(w.id),
      soon: !PLAYABLE.includes(w.id),
    })),
    ashtadhatu: meta?.ashtadhatu || 0,
    equipped,
  };
}

/** Unlock a weapon with Ashtadhatu. -> { ok, reason?: 'unknown'|'owned'|'soon'|'cost' }. Slice 1 never spends on an unplayable one. */
export function unlockWeapon(meta, id) {
  const w = WEAPONS.find((x) => x.id === id);
  if (!w) return { ok: false, reason: 'unknown' };
  if (meta.forge.unlocked.includes(id)) return { ok: false, reason: 'owned' };
  if (!PLAYABLE.includes(id)) return { ok: false, reason: 'soon' };
  if ((meta.ashtadhatu || 0) < w.price) return { ok: false, reason: 'cost' };
  meta.ashtadhatu -= w.price;
  meta.forge.unlocked = [...meta.forge.unlocked, id];
  return { ok: true };
}

/** Equip an unlocked, playable weapon. -> { ok, reason?: 'unknown'|'locked'|'soon' }. */
export function equipWeapon(meta, id) {
  const w = WEAPONS.find((x) => x.id === id);
  if (!w) return { ok: false, reason: 'unknown' };
  if (!PLAYABLE.includes(id)) return { ok: false, reason: 'soon' };
  if (!meta.forge.unlocked.includes(id)) return { ok: false, reason: 'locked' };
  meta.forge.equipped = id;
  return { ok: true };
}

// ---------------------------------------------------------------- forge embers (once or twice a run: +15% damage and a twist)
const EMBER_DEFS = [
  { id: 'ember-shockwave', weapon: 'khadga', name: 'Shockwave Edge', text: 'Your third strike sends a shockwave. +15% damage.',
    mods: () => ({ damageMul: 1.15 }),
    fx: () => [['heavy', (api, ev) => api.damageCircle?.((ev.x || 0) + (ev.fx || 0) * 1.5, (ev.z || 0) + (ev.fz || 0) * 1.5, 2.6, 12, 'physical')]] },
  { id: 'ember-tempered', weapon: 'khadga', name: 'Tempered Steel', text: 'Strike 15% faster. +15% damage.',
    mods: () => ({ damageMul: 1.15, strikeSpeedMul: 1.15 }) },
  { id: 'ember-molten', weapon: 'khadga', name: 'Molten Edge', text: 'Your third strike sets foes on fire. +15% damage.',
    mods: () => ({ damageMul: 1.15 }),
    fx: () => [['heavy', (api, ev) => { if (ev.id && ev.target === 'enemy') api.status?.(ev.id, 'burn', 3, 4); }]] },
  { id: 'ember-keen', weapon: 'khadga', name: 'Keen Edge', text: 'Dash 25% farther. +15% damage.',
    mods: () => ({ damageMul: 1.15, dashDistMul: 1.25 }) },
];
export const EMBERS = Object.freeze(EMBER_DEFS.map((e) => Object.freeze({ ...e, giver: 'mayasura', side: 'forge', kind: 'ember' })));
const EMBER_BY_ID = Object.fromEntries(EMBERS.map((e) => [e.id, e]));

/** Up to 3 embers for the weapon that are not taken yet (offer cards, offerKind 'forge'). */
export function emberOffer(rng, taken = [], weapon = 'khadga') {
  const left = EMBERS.filter((e) => e.weapon === weapon && !taken.includes(e.id));
  for (let i = left.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [left[i], left[j]] = [left[j], left[i]];
  }
  return left.slice(0, 3).map((e) => ({ id: e.id, giver: 'mayasura', side: 'forge', element: 'physical', kind: 'ember', slot: null, name: e.name, text: e.text, rarity: 'common', level: 1 }));
}

/** Mods / effects parts for the embers taken this run (fed to modsFor as extra parts). */
export function emberParts(taken = []) {
  return taken.map((id) => EMBER_BY_ID[id]).filter(Boolean).map((e) => buildParts(e, 1));
}

export function emberById(id) {
  return EMBER_BY_ID[id] || null;
}
