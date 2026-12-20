// Pure logic of the blessing offer (UI agent), unit-tested in offer.test.js: whose shrine it is, what they say, the card's tags and
// markers, and descriptions with their numbers and status words picked out.
import { SLOTS, giverInfo } from '../art.js';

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
 * A description split into segments: { t: 'text' | 'num' | 'el', v, el? }. Numbers (and percentages) and status words
 * (shock, burn, slow, weaken, poison ...) are picked out; everything else is plain text. Concatenating v gives the text back.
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
    if (!num && !el) continue;
    if (m.index > last) push({ t: 'text', v: s.slice(last, m.index) });
    push(num ? { t: 'num', v: whole } : { t: 'el', v: whole, el });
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
