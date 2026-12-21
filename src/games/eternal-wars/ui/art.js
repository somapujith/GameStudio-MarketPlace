// Eternal Wars UI data (UI agent): image paths, speakers, blessing givers, elements, rarities and the six weapons of Mayasura's forge.
// Images live in public/art/eternal-wars/ (made by ui/tools/make-art.py from assets-source/eternal-wars). Pure: no React, no DOM.
import BAL from '../data/balance.json';
import { PORTRAIT_IDS } from './portraits.gen.js';

export const ART = '/art/eternal-wars';
export const TITLE_BG = `${ART}/title.webp`;
export const COVER_IMG = `${ART}/cover.webp`;
export const ICON_IMG = `${ART}/icon.webp`;

/** Speakers with a painted portrait on disk (the rest get a name plate); make-art.py keeps portraits.gen.js in step. */
export const PORTRAITS = new Set(PORTRAIT_IDS);

export const SPEAKERS = Object.freeze({
  prince: { name: 'Amarendra', side: 'right', title: 'Prince of Mahishmati' },
  yama: { name: 'Yama', side: 'left', title: 'Lord of death' },
  chitragupta: {
    name: 'Chitragupta',
    side: 'left',
    title: 'Keeper of the ledger',
  },
  vishasura: { name: 'Vishasura', side: 'left', title: 'Asura warlord' },
  mayasura: {
    name: 'Mayasura',
    side: 'left',
    title: 'Architect of the Asuras',
  },
  indra: { name: 'Indra', side: 'left', title: 'King of the Devas' },
  agni: { name: 'Agni', side: 'left', title: 'Lord of fire' },
  varuna: { name: 'Varuna', side: 'left', title: 'Lord of the waters' },
});

/** The painted portrait of a speaker: an explicit path from the dialogue record wins, else /art/eternal-wars/portraits/<speaker>.webp. */
export function portraitUrl(speaker, portrait) {
  if (typeof portrait === 'string' && portrait.startsWith('/')) return portrait;
  const id = (typeof portrait === 'string' && portrait) || speaker;
  if (!id) return null;
  return `${ART}/portraits/${String(id).toLowerCase()}.webp`;
}

export const ELEMENTS = Object.freeze({
  lightning: {
    id: 'lightning',
    name: 'Lightning',
    color: '#8fb8ff',
    deep: '#2b3f9e',
  },
  fire: { id: 'fire', name: 'Fire', color: '#ff8a3d', deep: '#8a2410' },
  water: { id: 'water', name: 'Water', color: '#4fd2dc', deep: '#11527a' },
  shadow: { id: 'shadow', name: 'Shadow', color: '#c58cff', deep: '#4a1d78' },
  physical: {
    id: 'physical',
    name: 'Steel',
    color: '#ffe998',
    deep: '#6b4a1a',
  },
});

const GIVER_TEXT = {
  indra: { name: 'Indra', title: 'King of the Devas' },
  agni: { name: 'Agni', title: 'Lord of fire' },
  varuna: { name: 'Varuna', title: 'Lord of the waters' },
  vishasura: { name: 'Vishasura', title: 'Asura warlord' },
};

/** A blessing giver: name, title, side ('deva' | 'asura'), element and face image. Unknown givers get a neutral entry. */
export function giverInfo(id) {
  const g = BAL.blessings.givers[id];
  const t = GIVER_TEXT[id];
  const element = g?.element || 'physical';
  return {
    id: id || 'unknown',
    name: t?.name || (id ? id[0].toUpperCase() + id.slice(1) : 'Unknown'),
    title: t?.title || '',
    side: g?.side || 'deva',
    element,
    face: g ? `${ART}/givers/${id}.webp` : null,
  };
}

/**
 * The colours of a giver / speaker (UI theming: nameplates, card washes, portrait backdrops). c1 bright accent, c2 second accent,
 * deep the dark of their wash, np the nameplate banner colour. Indra: lightning blue + gold; Agni: fire orange + red;
 * Varuna: teal water; Vishasura: venom violet + green; Mayasura: forge bronze; Yama: oxblood + gold; Chitragupta: ink blue.
 */
export const PALETTES = Object.freeze({
  indra: { c1: '#8fc3ff', c2: '#f2c04f', deep: '#14224f', np: '#2d4f9e' },
  agni: { c1: '#ff9a4a', c2: '#ffd27a', deep: '#4a1208', np: '#a8361b' },
  varuna: { c1: '#52d8c9', c2: '#c3f0ea', deep: '#0a3140', np: '#176f78' },
  vishasura: { c1: '#b98aff', c2: '#93e08e', deep: '#220e3a', np: '#4d2474' },
  mayasura: { c1: '#f0a85a', c2: '#ffe0a0', deep: '#341707', np: '#7a3a16' },
  soma: { c1: '#cfe3ff', c2: '#f3d48a', deep: '#1a1d3d', np: '#3b3f7a' },
  yama: { c1: '#f3d48a', c2: '#e0543a', deep: '#2a0a12', np: '#7a1f2c' },
  chitragupta: { c1: '#9fc4ff', c2: '#f3d48a', deep: '#0e1a33', np: '#24406a' },
  prince: { c1: '#f3d48a', c2: '#e0543a', deep: '#2c0b12', np: '#8a2333' },
});
const NEUTRAL = {
  c1: '#f3d48a',
  c2: '#d6a54e',
  deep: '#1d1530',
  np: '#5e1c2c',
};
export const paletteOf = (id) => PALETTES[String(id || '').toLowerCase()] || NEUTRAL;
/** CSS custom properties for a giver / speaker palette. */
export const paletteVars = (id) => {
  const p = paletteOf(id);
  return {
    '--g-1': p.c1,
    '--g-2': p.c2,
    '--g-deep': p.deep,
    '--np-c': p.np,
    '--np-deep': `color-mix(in srgb, ${p.np} 55%, #07050b)`,
  };
};

export const RARITIES = Object.freeze({
  common: { id: 'common', name: 'Common', color: '#e2d3b6' },
  rare: { id: 'rare', name: 'Rare', color: '#6cc4ff' },
  epic: { id: 'epic', name: 'Epic', color: '#d08bff' },
  divine: { id: 'divine', name: 'Divine', color: '#ffd84f' },
});
export const rarityInfo = (r) => RARITIES[r] || RARITIES.common;

export const SLOTS = Object.freeze({
  strike: 'Strike',
  dash: 'Dash',
  cast: 'Cast',
  special: 'Special',
  passive: 'Passive',
});

export const SIDES = Object.freeze({
  deva: { id: 'deva', name: 'Deva', color: '#ffd76a', tint: '#3a4ca8' },
  asura: { id: 'asura', name: 'Asura', color: '#c58cff', tint: '#5a1f7a' },
});

/** The rack's lore per weapon: the Devanagari name, what the name means, and a 1..5 feel for speed / reach / weight (UI only). */
const WEAPON_LORE = {
  khadga: {
    deva: 'खड्ग',
    means: 'the straight sword',
    feel: { speed: 3, reach: 3, weight: 3 },
  },
  gada: {
    deva: 'गदा',
    means: 'the war mace',
    feel: { speed: 1, reach: 3, weight: 5 },
  },
  dhanush: {
    deva: 'धनुष',
    means: 'the bow',
    feel: { speed: 3, reach: 5, weight: 2 },
  },
  chakra: {
    deva: 'चक्र',
    means: 'the wheel',
    feel: { speed: 3, reach: 4, weight: 3 },
  },
  urumi: {
    deva: 'उरुमि',
    means: 'the coiled blade',
    feel: { speed: 3, reach: 4, weight: 2 },
  },
  katar: {
    deva: 'कटार',
    means: 'the punch-dagger',
    feel: { speed: 5, reach: 1, weight: 3 },
  },
};

/** The six weapons (design document, "Weapons"). Prices come from balance.json; the Khadga is free. */
export const WEAPONS = Object.freeze(
  [
    {
      id: 'khadga',
      name: 'Khadga',
      what: "The prince's straight sword",
      short: 'A balanced sword',
      plays: 'Balanced: the starting weapon',
      moves: 'A three-hit combo and a charged lunge',
    },
    {
      id: 'gada',
      name: 'Gada',
      what: 'A heavy war mace',
      short: 'A heavy mace',
      plays: 'Slow but huge: every hit staggers',
      moves: 'An overhead smash with a shockwave and a spinning sweep',
    },
    {
      id: 'dhanush',
      name: 'Dhanush',
      what: 'A recurve bow',
      short: 'A bow',
      plays: 'Ranged: keep your distance',
      moves: 'Hold to charge an arrow, or loose a fan of arrows',
    },
    {
      id: 'chakra',
      name: 'Chakra',
      what: 'A sharp-edged throwing discus',
      short: 'A ricocheting discus',
      plays: 'Ricochets between enemies and flies back',
      moves: 'A throw, and a spinning chakra that orbits the prince',
    },
    {
      id: 'urumi',
      name: 'Urumi',
      what: 'The coiled sword-whip of Kerala',
      short: 'A whip-sword',
      plays: 'Wide whipping arcs at medium range, best against crowds',
      moves: 'A whip arc and a full coil spin',
    },
    {
      id: 'katar',
      name: 'Katar',
      what: 'Twin punch-daggers',
      short: 'Punch daggers',
      plays: 'Very fast and close: the dash cancels into hits',
      moves: 'Rapid jabs and a rising uppercut',
    },
  ].map((w) => ({
    ...w,
    ...WEAPON_LORE[w.id],
    price: BAL.economy.forge.unlock_weapon[w.id] || 0,
  })),
);
export const weaponInfo = (id) => WEAPONS.find((w) => w.id === id) || null;

/** Weapons that can be used in this build (run/forge.js PLAYABLE: all six); anything else shows "Coming soon". */
export const PLAYABLE_WEAPONS = new Set(['khadga', 'gada', 'katar', 'urumi', 'dhanush', 'chakra']);

/** Realm title cards for the descent transition. */
export const REALM_CARDS = Object.freeze({
  paataala: { title: 'Paataala', sub: 'the ruins of Tripura' },
  mahatala: { title: 'Mahatala', sub: 'the drowned serpent temples' },
  svarga: { title: 'Svarga', sub: 'the cloud city of Indra' },
  hall: { title: 'The Hall of Yama', sub: 'where every death returns' },
});
/** The realm names in Devanagari (HUD lintel, realm cards). */
export const REALM_DEVA = Object.freeze({ paataala: 'पाताल', mahatala: 'महातल', svarga: 'स्वर्ग', hall: 'यमलोक' });
/** The lead's painted realm backdrops (wide panoramas, ~2.5:1). */
export const REALM_BACKDROPS = Object.freeze({ paataala: `${ART}/backdrops/paataala.webp`, hall: `${ART}/backdrops/hall.webp` });
