// Pure logic of the blessing offer (UI agent), unit-tested in offer.test.js: whose shrine it is, what they say, the card's tags and
// markers, descriptions with their numbers and status words picked out, and the screen's beats.
import { SLOTS, giverInfo } from '../art.js';
import { BEAT } from '../kit/motion.js';

/**
 * The beats of the offer screen, ms (kit/MOTION.md; the shared numbers come from BEAT). The greeting counts from the menu opening,
 * the choice from the moment it starts, the pick from the press (the run already has the blessing then: control is back at once,
 * the exit plays on the leaving copy of the screen that UiRoot keeps mounted for EXIT_MS_BY_MENU.offer).
 */
export const OFFER_T = Object.freeze({
  // 1. the giver speaks
  greetDelay: 260, // the gift collapses into light in the world first (render/vfx/boon.js pops at 0.3 s); then the giver arrives
  portraitIn: BEAT.portraitIn, // 150: 20 px toward the box, from nothing
  giverCool: BEAT.giverCool, // 300: the portrait arrives white-hot and cools
  boxAt: 300, // the box's wet ink lands (BEAT.blotInk)
  lineAt: 300 + BEAT.inkLead, // 350: the box's brush stroke uncovers the whole line (BEAT.bubbleIn)
  nameAt: 420, // the name tab's stroke
  greetAccept: 300 + BEAT.inkLead + BEAT.minAdvance, // 560: a press before this is ignored
  nextAt: 950, // the continue mark shows (it never invites a skip before the line has been seen)
  greetOut: 170, // the box (BEAT.bubbleOut) and the giver (BEAT.portraitOut) leave, then the choice
  // 2. the choice
  panelAt: BEAT.inkLead, // 50: the panel's ink, from the orb's corner, after its blot (0)
  landed: BEAT.inkLead + BEAT.panelInk, // 330: gold leaf, flecks, corner and seal pops
  heroAt: 60, // the prince: 150 ms, from dark to lit
  orbAt: 90, // the hero of the entrance: starburst (4 drawn frames), a streak along the banner, inked rings
  ringsEnd: 530, // the rings have settled; the orb's light starts breathing
  washAt: 120, // the three cards, together, under one giver-tinted wash that clears over BEAT.rowWash
  focusAt: 250, // the first card takes the highlight (and its halo)
  inputOpen: BEAT.inputOpen, // 600: presses before this are ignored; keyword panels and the hint show
  // 3. the pick (t = 0 at the press)
  white: 40, // the chosen card reads pale gold for one frame, then the giver's brush streaks
  exitInk: 220, // the panel, the banner and the other cards: their ink played backwards
  gone: 420, // everything has left (the host fades out by then too)
});

/** What each giver says over their shrine (ours; plain and mythic). Several per giver, picked by the offer so it never flickers. */
export const GIVER_LINES = Object.freeze({
  indra: [
    'Strike first, prince. The sky remembers the bold.',
    'Take my thunder. Spend it well.',
    'Kings below, kings above. Choose like one.',
  ],
  agni: [
    'Feed me your fury, and I will burn your road clear.',
    'Everything burns, prince. Decide what.',
    'Hold out your hand. It will not hurt. Much.',
  ],
  varuna: [
    'The tide does not hurry, yet nothing stands before it.',
    'Drink deep. The waters remember your name.',
    'Be the river, prince, not the stone.',
  ],
  vishasura: [
    'Poison is only patience with teeth. Take it.',
    'The Devas give gifts. I give weapons.',
    'Choose quickly. My venom does not wait.',
  ],
  mayasura: [
    'Steel listens to the hand that strikes it true.',
    'A little fire, a little patience. Here.',
    'My forge never sleeps, and neither should your blade.',
  ],
  soma: ['One sip, and a blessing you hold grows stronger.', 'The moon-drink of the gods. Choose what it feeds.'],
});

/**
 * The choice screen's banner: a letter-spaced title and the giver's epithet under it (ours; presentation only). Several epithets per
 * giver would read as noise: one each, plain and mythic.
 */
export const GIVER_EPITHETS = Object.freeze({
  indra: 'Gifts of the thousand-eyed king of the heavens, who holds the thunderbolt',
  agni: 'Gifts of the twice-born flame, the mouth through which the gods are fed',
  varuna: 'Gifts of the lord of the deep waters, keeper of every oath',
  vishasura: 'Gifts of the venom-blooded warlord of the Asuras, who trusts no god',
  mayasura: 'Embers from the forge of the architect of the Asuras',
  soma: 'The moon-drink of the gods: one sip, and a blessing grows',
});

/** The banner of the choice screen: { title, epithet } (title in sentence case; the CSS spaces and caps it). */
export function offerBanner(giver, kind) {
  if (kind === 'soma' || giver === 'soma') return { title: 'Soma', epithet: GIVER_EPITHETS.soma };
  if (kind === 'forge' || giver === 'mayasura') return { title: 'Forge of Mayasura', epithet: GIVER_EPITHETS.mayasura };
  const g = giverInfo(giver);
  return { title: `Blessings of ${g.name}`, epithet: GIVER_EPITHETS[giver] || (g.title ? `Gifts of the ${g.title.toLowerCase()}` : '') };
}

/**
 * Keywords: the bold words of a description and the little panels beside the cards that explain them (slot words name the prince's
 * moves, status words the marks a blessing leaves). action: the control it is bound to (Glyph), el: the element colour.
 */
export const KEYWORDS = Object.freeze({
  strike: { name: 'Strike', action: 'strike', text: "The Khadga's three-swing combo; the third swing lands hardest." },
  special: { name: 'Special', action: 'special', text: 'A leaping slam; hold to power it up. It breaks shields.' },
  cast: { name: 'Cast', action: 'cast', text: 'A divine bolt thrown at once. Uses a gem, which refills over time.' },
  dash: { name: 'Dash', action: 'dash', text: 'A quick dodge; you cannot be hurt while you dash.' },
  shock: { name: 'Shock', el: 'lightning', text: 'A shocked foe attacks more slowly.' },
  burn: { name: 'Burn', el: 'fire', text: 'A burning foe takes fire damage every moment.' },
  slow: { name: 'Slow', el: 'water', text: 'A slowed foe moves and attacks more slowly.' },
  weaken: { name: 'Weaken', el: 'shadow', text: 'A weakened foe deals less damage.' },
});
const KW_WORDS = {
  strike: 'strike', strikes: 'strike', striking: 'strike',
  special: 'special', specials: 'special',
  cast: 'cast', casts: 'cast',
  dash: 'dash', dashes: 'dash', dashing: 'dash',
  shock: 'shock', shocks: 'shock', shocked: 'shock',
  burn: 'burn', burns: 'burn', burning: 'burn', fire: 'burn',
  slow: 'slow', slows: 'slow', slowed: 'slow',
  weaken: 'weaken', weakens: 'weaken', weakened: 'weaken',
};
const SLOT_KW = new Set(['strike', 'special', 'cast', 'dash']);

/** The keywords a card touches (its slot first, then the words of its text in order), at most `max`. */
export function cardKeywords(card, max = 3) {
  if (!card) return [];
  const out = [];
  const add = (k) => {
    if (k && KEYWORDS[k] && !out.includes(k)) out.push(k);
  };
  add(card.slot || card.needsSlot);
  for (const m of String(card.text || '').matchAll(/[A-Za-z]+/g)) add(KW_WORDS[m[0].toLowerCase()]);
  return out.slice(0, max);
}

/** The shrine's giver: the one with most cards (ties: the first card's). Forge embers: Mayasura; Soma: 'soma'. */
export function offerGiver(offer, kind) {
  if (kind === 'soma') return 'soma';
  const list = Array.isArray(offer) ? offer.filter(Boolean) : [];
  if (kind === 'forge' || list.some((c) => c.kind === 'ember' || c.side === 'forge')) return 'mayasura';
  if (!list.length) return null;
  const n = new Map();
  for (const c of list) n.set(c.giver, (n.get(c.giver) || 0) + 1);
  let best = list[0].giver;
  for (const [g, k] of n) if (k > n.get(best)) best = g;
  return best || null;
}

const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** The giver's line for this offer (stable for the same cards). */
export function giverLine(giver, offer) {
  const lines = GIVER_LINES[giver];
  if (!lines) return '';
  const key = (Array.isArray(offer) ? offer : []).map((c) => c?.id || '').join('|');
  return lines[hash(key) % lines.length];
}

/** The heading of the offer screen. */
export function offerTitle(giver, kind) {
  if (kind === 'soma') return { title: 'Soma', sub: 'Strengthen a blessing' };
  if (giver === 'mayasura') return { title: 'Mayasura', sub: 'The forge offers an ember' };
  const g = giverInfo(giver);
  return {
    title: g.name,
    sub: g.title ? `${g.title} offers a blessing` : 'A blessing is offered',
  };
}

const STATUS = {
  lightning: 'lightning',
  shock: 'lightning',
  shocked: 'lightning',
  thunder: 'lightning',
  storm: 'lightning',
  fire: 'fire',
  burn: 'fire',
  burning: 'fire',
  scorches: 'fire',
  ember: 'fire',
  water: 'water',
  slow: 'water',
  slowed: 'water',
  slows: 'water',
  tide: 'water',
  wave: 'water',
  poison: 'shadow',
  poisons: 'shadow',
  venom: 'shadow',
  weaken: 'shadow',
  weakened: 'shadow',
  shadow: 'shadow',
};
const RICH = /([+-]?\d+(?:\.\d+)?(?:\s?%)?)|\b([A-Za-z]+)\b/g;

/**
 * A description split into segments: { t: 'text' | 'num' | 'el' | 'kw', v, el?, kw? }. Numbers (and percentages), status words
 * (shock, burn, slow, weaken, poison ...) and the prince's moves (strike, special, cast, dash: bold keywords) are picked out;
 * everything else is plain text. Concatenating v gives the text back.
 */
export function richText(text) {
  const s = String(text ?? '');
  const out = [];
  let last = 0;
  const push = (seg) => {
    const prev = out[out.length - 1];
    if (seg.t === 'text' && prev?.t === 'text') prev.v += seg.v;
    else out.push(seg);
  };
  for (const m of s.matchAll(RICH)) {
    const [whole, num, word] = m;
    const el = word ? STATUS[word.toLowerCase()] : null;
    const kw = word && !el && SLOT_KW.has(KW_WORDS[word.toLowerCase()]) ? KW_WORDS[word.toLowerCase()] : null;
    if (!num && !el && !kw) continue;
    if (m.index > last) push({ t: 'text', v: s.slice(last, m.index) });
    push(num ? { t: 'num', v: whole } : el ? { t: 'el', v: whole, el } : { t: 'kw', v: whole, kw });
    last = m.index + whole.length;
  }
  if (last < s.length) push({ t: 'text', v: s.slice(last) });
  return out;
}

/** The small tag on a card: its slot, or what kind of blessing it is. */
export function cardTag(card) {
  if (!card) return '';
  if (card.kind === 'ember' || card.side === 'forge') return 'Forge ember';
  if (card.kind === 'alliance') return 'Alliance';
  if (card.kind === 'legendary') return 'Legendary';
  if (card.kind === 'upgraded') return `${SLOTS[card.needsSlot] || 'Slot'} upgrade`;
  if (card.slot && SLOTS[card.slot]) return SLOTS[card.slot];
  return 'Passive';
}

/**
 * The markers of a card: isNew (never offered before: seen = Set of ids), replaces (the held blessing it swaps out),
 * level { from, to } for a Soma card (or a level above 1), and the givers of an alliance.
 */
export function cardMarkers(card, seen) {
  if (!card) return { isNew: false, replaces: null, level: null, pair: null };
  const soma = !!card.soma || Number.isFinite(card.levelTo);
  const from = Math.max(1, Number(card.level) || 1);
  const to = soma ? Math.max(from, Number(card.levelTo) || from + 1) : from;
  return {
    isNew: !soma && card.kind !== 'ember' && card.side !== 'forge' && !!seen && !seen.has(card.id),
    replaces: card.replaces || null,
    level: soma || from > 1 ? { from, to } : null,
    pair: Array.isArray(card.pair) && card.pair.length === 2 ? card.pair.map((g) => giverInfo(g).name) : null,
  };
}
