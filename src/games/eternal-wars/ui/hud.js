// Pure HUD logic (UI agent), unit-tested in hud.test.js: visibility during cinematics / the last-kill moment, the health bar (the
// recent-damage chunk, the major-hit pulse, the low-health heartbeat), segment ticks, death defiance, currency gains and their merged
// "+N", the "new blessing" ledger, banners. Timings follow kit/MOTION.md (kit/motion.js BEAT).
import { BEAT } from './kit/motion.js';

/**
 * HUD visibility reducer. The combat HUD hides while a cinematic runs (view:cinematic {active}) and during the last-kill moment
 * (feel:lastkill {phase:'start'} .. {phase:'end'}). state: { cine, lastkill, until } ; ev: { type, data, now }.
 * `until` is a safety: a lastkill that never ends shows the HUD again after LASTKILL_MAX_MS.
 */
export const LASTKILL_MAX_MS = 4000;
export const HUD_SHOWN = Object.freeze({
  cine: false,
  lastkill: false,
  until: 0,
});

export function reduceHudVisibility(state = HUD_SHOWN, ev = {}) {
  const s = state || HUD_SHOWN;
  switch (ev.type) {
    case 'view:cinematic':
      return { ...s, cine: !!ev.data?.active };
    case 'feel:lastkill':
      if (ev.data?.phase === 'start') return { ...s, lastkill: true, until: (ev.now || 0) + LASTKILL_MAX_MS };
      if (ev.data?.phase === 'end') return { ...s, lastkill: false, until: 0 };
      return s;
    case 'tick':
      return s.lastkill && s.until && (ev.now || 0) >= s.until ? { ...s, lastkill: false, until: 0 } : s;
    case 'chamber':
    case 'reset':
      return HUD_SHOWN;
    default:
      return s;
  }
}

/** Is the combat HUD hidden? Also hidden when the snapshot says a cinematic is on (a missed event). */
export const hudHidden = (vis, snap) => !!(vis?.cine || vis?.lastkill || snap?.cinematic?.active);

/**
 * A recent-damage chunk (the boss bar's; the prince's lives in stepHealth, the foes' in render/vfx/bars.js): the fill drops at once, the
 * pale chunk waits `hold` s after the LATEST hit (each hit restarts the wait, so a combo grows one chunk), then drains at a constant
 * `rate` (bar fractions per second); a heal skips it. c: { hp, trail, wait } (mutated and returned; hp < 0 = not started).
 */
export const CHUNK_HOLD = 0.25;
export const BOSS_DRAIN = 0.1; // a boss's chunk lingers: 10 % of the bar per second
export function stepChunk(c, fr, dt, hold = CHUNK_HOLD, rate = BOSS_DRAIN) {
  const f = Number.isFinite(fr) ? Math.min(1, Math.max(0, fr)) : 0;
  if (!(c.hp >= 0) || f >= c.trail) {
    c.hp = f;
    c.trail = f;
    c.wait = 0;
    return c;
  }
  if (f < c.hp - 1e-5) c.wait = hold; // a hit: (re)start the wait
  c.hp = f;
  if (c.wait > 0) c.wait = Math.max(0, c.wait - dt);
  else c.trail = Math.max(f, c.trail - dt * rate);
  return c;
}

/** Health tick marks every `step` points: [0.25, 0.5, 0.75] for 100 max health. At most 15 ticks (else none). */
export function healthTicks(maxHp, step = 25) {
  const m = Number(maxHp);
  if (!(m > step) || !(step > 0)) return [];
  const n = Math.ceil(m / step) - 1;
  if (n > 15) return [];
  return Array.from({ length: n }, (_, i) => Math.round((((i + 1) * step) / m) * 10000) / 10000);
}

/** How urgent the low-health heartbeat is: 0 (fine), 1 (35 % or less), 2 (under 15 %). The beat is the same; level 2 paints harder. */
export const LOW_HP = 0.35;
export const lowLevel = (fr) => (fr > 0 && fr < 0.15 ? 2 : fr > 0 && fr <= LOW_HP ? 1 : 0);

/**
 * Death defiance (the hall's Second life): { left, max } or null when the prince has none. Reads what the run publishes
 * (snap.revives / snap.defiance / snap.deathDefiance as { left, max } or a plain count). Nothing published: no pips.
 */
export function defianceOf(snap = {}) {
  const raw = snap.revives ?? snap.defiance ?? snap.deathDefiance;
  if (raw && typeof raw === 'object') {
    const max = Math.max(0, Math.round(Number(raw.max ?? raw.total ?? 0) || 0));
    const left = Math.max(0, Math.min(max, Math.round(Number(raw.left ?? raw.count ?? max) || 0)));
    return max > 0 ? { left, max } : null;
  }
  if (Number.isFinite(Number(raw)) && raw !== null && raw !== '') {
    const n = Math.max(0, Math.round(Number(raw)));
    return n > 0 ? { left: n, max: n } : null;
  }
  return null;
}

/** A currency change worth a pop: the gain (> 0) or 0. The first value seen (prev null) never pops. */
export const currencyGain = (prev, next) =>
  prev == null || !Number.isFinite(Number(next)) ? 0 : Math.max(0, Math.round(Number(next) - Number(prev)));

/**
 * The "+N" beside a currency ("merge, don't spam"): a gain within BEAT.deltaMerge ms of the last one adds into the running total (same
 * key: the label stays and pulses); a later one starts a new label. label: { n, at, key } | null. Returns the new label.
 */
export function mergeGain(label, gain, now) {
  const g = Math.round(Number(gain) || 0);
  if (label && now - label.at < BEAT.deltaMerge) return { n: label.n + g, at: now, key: label.key, merged: true };
  return { n: g, at: now, key: now, merged: false };
}

/** The currency a "can't afford" message is about ("Not enough Ashtadhatu" -> 'ashtadhatu'), or null. */
export function deniedCurrency(text) {
  const m = /not enough\s+(gold|punya|ashtadhatu)/i.exec(String(text || ''));
  return m ? m[1].toLowerCase() : null;
}

/** The "new" ledger: which blessing ids the player has seen offered before (saved by the UI in ctx.save 'seenBlessings'). */
export function seenSet(raw) {
  return new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === 'string' && x).slice(-500) : []);
}
export function markSeen(raw, ids) {
  const s = seenSet(raw);
  for (const id of ids || []) if (typeof id === 'string' && id) s.add(id);
  return [...s].slice(-500);
}

/** The order of the actions in the key-hint strip, left to right. */
export const SLOT_ORDER = Object.freeze(['strike', 'special', 'cast', 'dash']);

/**
 * Show the key-hint strip? The HUD carries no ability buttons; the strip teaches the keys in the first chamber of a run only, or
 * always when the player turned control hints on (setting `hints`: 'auto' | 'always' | 'off'). Never on touch (it has buttons).
 */
export function showKeyHints(snap = {}, hints = 'auto', touch = false) {
  if (touch || hints === 'off') return false;
  if (hints === 'always') return true;
  return (snap.phase === 'chamber' || snap.phase === 'arrival') && Number(snap.depth) <= 1 && !snap.boss;
}

/** The room the player is in, as a key: the painted room title shows for a moment each time it changes. '' before a run is placed. */
export function roomKey(snap = {}) {
  if (!snap || snap.phase === 'title' || !snap.phase) return '';
  if (snap.phase === 'hall' || !snap.realm || snap.realm === 'hall') return 'hall';
  return `${snap.realm}|${snap.depth ?? ''}|${snap.chamberLabel ?? ''}`;
}

/** The currencies the HUD shows, bottom up: gold always, Punya and Ashtadhatu once the player has some. */
export function shownCurrencies(c = {}) {
  return ['gold', 'punya', 'ashtadhatu'].filter((id) => id === 'gold' || Number(c[id]) > 0);
}

/** The held blessing in a slot (the strike / special / cast / dash blessing), or null. */
export function slotBlessing(list, slot) {
  if (!Array.isArray(list)) return null;
  return list.find((b) => b && (b.slot === slot || (b.kind === 'slot' && String(b.id || '').endsWith(`-${slot}`)))) || null;
}

// ---------------------------------------------------------------------------------------------------------------- the blessing tray
/** The tray's slot column, top to bottom (the reference: attack, special, cast, dash). */
export const TRAY_SLOTS = Object.freeze(['strike', 'special', 'cast', 'dash']);
export const TRAY_PASSIVES = 5;

/**
 * The blessing tray: { slots: [{ slot, b|null }] (always all four; an empty one shows the slot's dim emblem), passives: [b] (the
 * other blessings in the order taken, at most `max`), more: n (passives folded into a "+n" diamond) }. The first blessing per slot
 * wins the slot; a second one for a filled slot (should never happen) joins the passives.
 */
export function trayLayout(list, max = TRAY_PASSIVES) {
  const slots = TRAY_SLOTS.map((slot) => ({ slot, b: null }));
  const passives = [];
  for (const b of Array.isArray(list) ? list : []) {
    if (!b || !b.id) continue;
    const s = TRAY_SLOTS.indexOf(slotOf(b));
    if (s >= 0 && !slots[s].b) slots[s].b = b;
    else passives.push(b);
  }
  const cap = Math.max(1, max | 0);
  if (passives.length <= cap) return { slots, passives, more: 0 };
  return { slots, passives: passives.slice(0, cap - 1), more: passives.length - (cap - 1) };
}
const slotOf = (b) => b.slot || (b.kind === 'slot' ? TRAY_SLOTS.find((s) => String(b.id).endsWith(`-${s}`)) : null) || null;

/**
 * What changed in the tray since the last snapshot: { fresh: [ids] (just taken), up: [ids] (levelled up), seen: Map id -> level }.
 * `prev` null (the first look, a reload) marks nothing fresh: only blessings that arrive while the tray is up get the entrance.
 */
export function trayChanges(prev, list) {
  const seen = new Map();
  const fresh = [];
  const up = [];
  for (const b of Array.isArray(list) ? list : []) {
    if (!b || !b.id) continue;
    const lv = Math.max(1, Number(b.level) || 1);
    seen.set(b.id, lv);
    if (!prev) continue;
    if (!prev.has(b.id)) fresh.push(b.id);
    else if (lv > prev.get(b.id)) up.push(b.id);
  }
  return { fresh, up, seen };
}

/** A tray signature: the tray re-renders only when an id, a level or a rarity changes (not ten times a second). */
export const traySig = (list) =>
  (Array.isArray(list) ? list : []).map((b) => (b ? `${b.id}:${b.level || 1}:${b.rarity || ''}` : '')).join('|');

/** Level pips under a diamond: [true, true, false] for level 2 of 3 shown; levels past PIP_MAX read as a number instead (null). */
export const PIP_MAX = 4;
export function levelPips(level) {
  const lv = Math.max(1, Math.round(Number(level) || 1));
  if (lv <= 1) return [];
  if (lv > PIP_MAX) return null;
  return Array.from({ length: lv }, () => true);
}

// ---------------------------------------------------------------------------------------------------------------- the health bar
/**
 * The prince's bar, one step (mutates and returns h). h: { shown, trail, ghost, hold, flash, healing, majorT, blows, heals }.
 *   damage  the fill drops at once; the recent-damage chunk (trail) waits HP_HOLD s after the LATEST blow (a combo grows one chunk),
 *           then drains at HP_DRAIN; the fill flashes for a frame or two. A major blow (over HP_MAJOR of max health) restarts majorT
 *           (the bar's 1.1x pulse, majorPulse)
 *   heal    a pale ghost segment shows where the health is going; the fill sweeps up into it (HP_HEAL_RATE + a share of the gap);
 *           `heals` counts heals begun (the view's gold wash)
 */
export const HP_HOLD = 0.25;
export const HP_DRAIN = 1.4; // bar fractions per second: a 20 % chunk drains in ~0.14 s
export const HP_HEAL_RATE = 0.28;
export const HP_MAJOR = 0.1;
export function stepHealth(h, fr, dt) {
  const f = Number.isFinite(fr) ? Math.min(1, Math.max(0, fr)) : 0;
  if (!(h.shown >= 0)) {
    Object.assign(h, { shown: f, trail: f, ghost: f, hold: 0, flash: 0, healing: false, majorT: 1e9, blows: 0, heals: 0 });
    return h;
  }
  const eps = 1e-4;
  if (h.majorT < 1e9) h.majorT += dt;
  if (f < h.shown - eps) {
    // a blow: from what was SHOWN (a heal still sweeping in counts as had)
    const lost = h.shown - f;
    h.trail = Math.max(h.trail, h.shown);
    h.shown = f;
    h.ghost = f;
    h.healing = false;
    h.hold = HP_HOLD;
    h.flash = 1;
    h.blows = (h.blows || 0) + 1;
    if (lost > HP_MAJOR) h.majorT = 0;
  } else if (f > h.ghost + eps) {
    if (!h.healing) h.heals = (h.heals || 0) + 1;
    h.ghost = f;
    h.healing = true;
  } else if (f < h.ghost - eps) h.ghost = Math.max(f, h.shown);
  if (h.healing) {
    const gap = h.ghost - h.shown;
    h.shown = Math.min(h.ghost, h.shown + dt * (HP_HEAL_RATE + gap * 3));
    if (h.shown >= h.ghost - eps) {
      h.shown = h.ghost;
      h.healing = false;
    }
  }
  if (h.trail < h.shown) h.trail = h.shown;
  if (h.hold > 0) h.hold = Math.max(0, h.hold - dt);
  else if (h.trail > h.shown) h.trail = Math.max(h.shown, h.trail - dt * HP_DRAIN);
  h.flash = Math.max(0, h.flash - dt / 0.1);
  return h;
}

/** The bar's scale `t` s after a major blow: up to 1.1 in 10 ms, held 10 ms, back down in 90 ms (start too big, come down). */
export function majorPulse(t) {
  if (!(t >= 0) || t >= 0.11) return 1;
  if (t < 0.01) return 1 + 0.1 * (t / 0.01);
  if (t < 0.02) return 1.1;
  return 1.1 - 0.1 * ((t - 0.02) / 0.09);
}

// ---------------------------------------------------------------------------------------------------------------- charges
/** Pip states for n charges: 'on' | 'fill' (the one refilling, with its progress) | 'off'. [{ s, f }]. */
export function chargePips(have, max, progress = 0) {
  const n = Math.max(0, Math.min(8, Math.round(Number(max) || 0)));
  const h = Math.max(0, Math.min(n, Math.floor(Number(have) || 0)));
  const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  return Array.from({ length: n }, (_, i) => (i < h ? { s: 'on', f: 1 } : i === h ? { s: 'fill', f: p } : { s: 'off', f: 0 }));
}

// ---------------------------------------------------------------------------------------------------------------- the prompt
const GIVER_RE = /\b(indra|agni|varuna|vishasura)\b/i;
/**
 * The painted icon a prompt's text calls for: { kind, id } for kit/icons.js iconUrl(kind, id), or null.
 * "Accept Agni's blessing" -> giver agni, "Pick the lotus" -> the lotus, "Enter: Gold" -> gold, "Mayasura's forge" -> the Khadga.
 */
export function promptIcon(text) {
  const t = String(text || '');
  const g = GIVER_RE.exec(t);
  if (g) return { kind: 'givers', id: g[1].toLowerCase() };
  if (/ashtadhatu/i.test(t)) return { kind: 'currency', id: 'ashtadhatu' };
  if (/punya/i.test(t)) return { kind: 'currency', id: 'punya' };
  if (/\bgold\b/i.test(t)) return { kind: 'currency', id: 'gold' };
  if (/\bsoma\b/i.test(t)) return { kind: 'currency', id: 'soma' };
  if (/lotus|heal/i.test(t)) return { kind: 'currency', id: 'lotus' };
  if (/forge|mayasura|weapon/i.test(t)) return { kind: 'weapons', id: 'khadga' };
  return null;
}

/** "Accept Agni's blessing" -> { verb: 'Accept', rest: "Agni's blessing" }; "Enter: Gold" -> { verb: 'Enter', rest: 'Gold' }. */
export function promptParts(text) {
  const t = String(text || '').trim();
  const m = /^([A-Za-z']+):?\s+(.+)$/.exec(t);
  if (!m) return { verb: t, rest: '' };
  return { verb: m[1], rest: m[2] };
}

// ---------------------------------------------------------------------------------------------------------------- banners
/**
 * Banner kinds: how long each stays (ms: the ink lands in BEAT.bannerIn, holds `hold`, leaves in BEAT.bannerOut) and its rank (a
 * higher rank is never interrupted by a lower one). "Chamber Cleared" holds ~1.8 s; the room's title card holds BEAT.bannerHold.
 */
const banner = (hold, rank) => Object.freeze({ ms: BEAT.bannerIn + hold + BEAT.bannerOut, hold, rank });
export const BANNERS = Object.freeze({
  cleared: banner(1800, 1),
  defied: banner(1200, 2),
  boss: banner(2770, 3),
  victory: banner(3370, 4),
});
/** The room / realm title card: in BEAT.bannerIn, hold BEAT.bannerHold (2.75 s), out BEAT.bannerOut. */
export const ROOM_CARD = banner(BEAT.bannerHold, 0);

/**
 * The banner queue (pure). state: { cur: banner|null, until: ms, queue: [banner], bossAt: ms }; banner: { kind, title, sub, key }.
 * push: a banner of a higher rank cuts the current one short; an equal / lower one waits its turn (max 2 waiting). A 'cleared' beat
 * within 6 s of a boss banner is dropped (the boss banner already said it). tick(now): the next one when the current ends.
 */
export function bannerPush(state, banner, now) {
  const s = state || { cur: null, until: 0, queue: [], bossAt: -1e9 };
  const def = BANNERS[banner?.kind];
  if (!def) return s;
  if (banner.kind === 'cleared' && now - s.bossAt < 6000) return s;
  const b = { ...banner, key: banner.key ?? now };
  const bossAt = banner.kind === 'boss' ? now : s.bossAt;
  if (!s.cur || now >= s.until || def.rank > (BANNERS[s.cur.kind]?.rank || 0)) {
    return { cur: b, until: now + def.ms, queue: s.queue, bossAt };
  }
  return { ...s, queue: [...s.queue, b].slice(-2), bossAt };
}
export function bannerTick(state, now) {
  const s = state;
  if (!s || !s.cur || now < s.until) return s;
  if (!s.queue.length) return { ...s, cur: null, until: 0 };
  const [next, ...rest] = s.queue;
  return { ...s, cur: { ...next, key: now }, until: now + BANNERS[next.kind].ms, queue: rest };
}

/** A boss's name for "<name> Vanquished": the snapshot's boss name, else the kind in words ('nagaQueen' -> 'Naga Queen'). */
export function bossTitle(name, kind) {
  const n = String(name || '').trim();
  if (n && n !== kind) return n;
  const k = String(kind || 'Foe').replace(/([a-z])([A-Z])/g, '$1 $2');
  return `The ${k.charAt(0).toUpperCase()}${k.slice(1)}`;
}
