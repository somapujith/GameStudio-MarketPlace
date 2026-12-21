// Pure formatters and snapshot readers for the Eternal Wars UI (UI agent). Unit-tested in format.test.js.
// Every reader tolerates missing keys: the RUN and COMBAT agents fill the snapshot in parallel, and old saves may lack fields.
import { REALM_CARDS, WEAPONS, PLAYABLE_WEAPONS, giverInfo } from './art.js';

export const clamp01 = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const first = (...vals) => {
  for (const v of vals) {
    const n = num(v);
    if (n != null) return n;
  }
  return null;
};

/** 75 -> "1:15", 3725 -> "1:02:05"; negatives and junk -> "0:00". */
export function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** Whole numbers with digit grouping: 1234 -> "1,234". */
export function fmtNum(n) {
  const v = Math.round(Number(n) || 0);
  return v.toLocaleString('en-US');
}

/** Health fraction 0..1 (0 when maxHp is missing). */
export const hpFrac = (hp, maxHp) => (maxHp > 0 ? clamp01(hp / maxHp) : 0);

/** The three currencies. Prefers `snap.currency`, then flat keys, then the older contract (meta.gems banked + runGems this run). */
export function currencies(snap = {}) {
  const c = snap.currency || {};
  const banked = first(snap.meta?.punya, snap.meta?.gems);
  const run = first(snap.runPunya, snap.runGems) || 0;
  return {
    punya: first(c.punya, snap.punya, banked != null ? banked + run : null) ?? 0,
    gold: first(c.gold, snap.gold, snap.runGold) ?? 0,
    ashtadhatu: first(c.ashtadhatu, snap.ashtadhatu, snap.forge?.ashtadhatu, snap.meta?.ashtadhatu) ?? 0,
  };
}

const realmTitle = (id) => REALM_CARDS[id]?.title || (id ? id[0].toUpperCase() + id.slice(1) : '');

/** The top-left label: { title, sub }. In the hall: "Hall of Yama"; in a run: the realm and the chamber number. */
export function realmLabel(snap = {}) {
  const realm = snap.realm || '';
  if (!realm || realm === 'hall' || snap.phase === 'hall') return { title: 'Hall of Yama', sub: '' };
  const title = snap.realmName && snap.realmName !== 'Hall of Yama' ? snap.realmName : realmTitle(realm);
  const depth = num(snap.depth);
  let sub = '';
  if (snap.chamberLabel) sub = String(snap.chamberLabel);
  else if (snap.phase === 'arrival' || depth === 0) sub = 'Arrival';
  else if (depth) sub = `Chamber ${depth}`;
  return { title, sub };
}

/** The element of the divine cast: the held cast blessing's giver element, else the run's castKind, else null (plain gem bolt). */
export function castElement(snap = {}) {
  const list = Array.isArray(snap.blessings) ? snap.blessings : [];
  const b = list.find((x) => x && (x.slot === 'cast' || /(^|[-_])cast([-_]|$)/.test(String(x.id || ''))));
  if (b?.element) return b.element;
  if (b?.giver) return giverInfo(b.giver).element;
  const k = snap.castKind || snap.mods?.castKind;
  const byKind = {
    lightning: 'lightning',
    fire: 'fire',
    wave: 'water',
    water: 'water',
    shadow: 'shadow',
  };
  return byKind[k] || null;
}

/** A blessing's element (explicit, else its giver's). */
export const blessingElement = (b) => b?.element || giverInfo(b?.giver).element;

/** The forge for the rack: the snapshot's `forge`, completed from the design data (names, prices, the Khadga equipped). */
export function forgeView(snap = {}) {
  const f = snap.forge || {};
  const given = new Map((Array.isArray(f.weapons) ? f.weapons : []).map((w) => [w.id, w]));
  const anyEquipped = [...given.values()].some((w) => w.equipped);
  const weapons = WEAPONS.map((d) => {
    const w = given.get(d.id) || {};
    const unlocked = w.unlocked ?? d.id === 'khadga';
    const equipped = w.equipped ?? (!anyEquipped && d.id === 'khadga');
    const playable = w.playable ?? PLAYABLE_WEAPONS.has(d.id);
    return {
      ...d,
      name: w.name || d.name,
      price: num(w.price) ?? d.price,
      unlocked: !!unlocked,
      equipped: !!equipped,
      playable: !!playable,
    };
  });
  const ashtadhatu = first(f.ashtadhatu, snap.currency?.ashtadhatu, snap.ashtadhatu, snap.meta?.ashtadhatu) ?? 0;
  return { weapons, ashtadhatu };
}

/** What a weapon's action button does: 'equipped' | 'equip' | 'unlock' | 'short' (cannot afford) | 'soon' (not in this build). */
export function weaponAction(w, ashtadhatu) {
  if (!w) return 'soon';
  if (w.equipped) return 'equipped';
  if (!w.playable) return 'soon';
  if (w.unlocked) return 'equip';
  return ashtadhatu >= w.price ? 'unlock' : 'short';
}

/** The death / slice-end summary rows. Reads `snap.summary` first, then the live run keys. */
export function summaryStats(snap = {}) {
  const s = snap.summary || {};
  const e = s.earned || {};
  const chambers = first(s.chambers, s.cleared, snap.chambers, snap.depth) ?? 0;
  const kills = first(s.kills, snap.kills) ?? 0;
  const punya = first(s.punya, s.punyaEarned, e.punya, s.gems, snap.runPunya, snap.runGems) ?? 0;
  const gold = first(s.gold, e.gold, snap.runGold);
  const ashtadhatu = first(s.ashtadhatu, e.ashtadhatu);
  const time = first(s.time, s.seconds, snap.runTime);
  const rows = [
    { id: 'chambers', label: 'Chambers cleared', value: fmtNum(chambers) },
    { id: 'kills', label: 'Foes defeated', value: fmtNum(kills) },
    { id: 'punya', label: 'Punya earned', value: fmtNum(punya), tone: 'gold' },
  ];
  if (gold != null) rows.push({ id: 'gold', label: 'Gold', value: fmtNum(gold) });
  if (ashtadhatu)
    rows.push({
      id: 'ashtadhatu',
      label: 'Ashtadhatu',
      value: fmtNum(ashtadhatu),
    });
  rows.push({
    id: 'time',
    label: 'Time',
    value: time != null ? fmtTime(time) : '-',
  });
  return rows;
}

/**
 * Chitragupta's ledger: the summary as numbers for count-ups. [{ id, label, n, kind: 'num' | 'time', tone? }] in reading order;
 * gold / Ashtadhatu only when the run has them. Reads `snap.summary` first, then the live run keys (like summaryStats).
 */
export function ledgerRows(snap = {}) {
  const s = snap.summary || {};
  const e = s.earned || {};
  const rows = [
    {
      id: 'chambers',
      label: 'Chambers cleared',
      n: first(s.chambers, s.cleared, snap.chambers, snap.depth) ?? 0,
      kind: 'num',
    },
    {
      id: 'kills',
      label: 'Foes defeated',
      n: first(s.kills, snap.kills) ?? 0,
      kind: 'num',
    },
    {
      id: 'punya',
      label: 'Punya earned',
      n: first(s.punya, s.punyaEarned, e.punya, s.gems, snap.runPunya, snap.runGems) ?? 0,
      kind: 'num',
      tone: 'gold',
    },
  ];
  const gold = first(s.gold, e.gold, snap.runGold);
  if (gold != null) rows.push({ id: 'gold', label: 'Gold gathered', n: gold, kind: 'num' });
  const asht = first(s.ashtadhatu, e.ashtadhatu);
  if (asht)
    rows.push({
      id: 'ashtadhatu',
      label: 'Ashtadhatu found',
      n: asht,
      kind: 'num',
      tone: 'gold',
    });
  const time = first(s.time, s.seconds, snap.runTime);
  rows.push({
    id: 'time',
    label: 'Time in the realms',
    n: time ?? 0,
    kind: 'time',
  });
  return rows;
}

/** Where the run ended, for the death screen: "Paataala, chamber 2" (or the hall). */
export function fellWhere(snap = {}) {
  const s = snap.summary || {};
  const realm = s.realm || snap.realm;
  const depth = first(s.depth, snap.depth);
  if (!realm || realm === 'hall') return 'the Hall of Yama';
  return depth ? `${realmTitle(realm)}, chamber ${depth}` : realmTitle(realm);
}

// ---------------------------------------------------------------------------- input glyphs
const PAD_GLYPH = {
  interact: 'B',
  dash: 'A',
  strike: 'X',
  special: 'Y',
  cast: 'RT',
  pause: 'Start',
  confirm: 'A',
  back: 'B',
};
const DEFAULT_KEY_GLYPH = Object.freeze({
  strike: 'J',
  dash: 'Space',
  cast: 'K',
  special: 'Shift',
  interact: 'E',
  pause: 'Esc',
  confirm: 'Enter',
  back: 'Esc',
});
let KEY_GLYPH = DEFAULT_KEY_GLYPH;

const MOUSE_LABEL = { 0: 'L-click', 1: 'M-click', 2: 'R-click', left: 'L-click', middle: 'M-click', right: 'R-click' };
/** A KeyboardEvent.code (or a mouse button name) as a short keycap label: KeyQ -> Q, ShiftLeft -> Shift, Mouse0 -> L-click. */
export function codeLabel(code) {
  const c = String(code ?? '');
  const m = /^(?:mouse|button)[-_ ]?(\w+)$/i.exec(c) || (/^(lmb|rmb|mmb)$/i.test(c) ? [c, { lmb: 0, mmb: 1, rmb: 2 }[c.toLowerCase()]] : null);
  if (m) return MOUSE_LABEL[String(m[1]).toLowerCase()] || 'Click';
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);
  if (/^Digit\d$/.test(c)) return c.slice(5);
  if (/^Shift/.test(c)) return 'Shift';
  if (/^(Control|Ctrl)/.test(c)) return 'Ctrl';
  if (/^Alt/.test(c)) return 'Alt';
  if (c === 'Escape') return 'Esc';
  if (/^Arrow/.test(c)) return c.slice(5);
  return c;
}

/**
 * The keycap per action from the input's binding table (game/input.js BINDINGS, when it exports one). Accepts either shape:
 * code -> action ({ KeyJ: 'strike', ... }) or action -> codes ({ strike: ['Mouse0', 'KeyJ'], ... } / { strike: { keys: [...] } }).
 * A mouse button wins (it is what most players press), then the first key listed. Unknown actions keep the defaults.
 */
export function bindingGlyphs(table) {
  const out = { ...DEFAULT_KEY_GLYPH };
  if (!table || typeof table !== 'object') return out;
  const per = {};
  for (const [k, v] of Object.entries(table)) {
    if (typeof v === 'string') (per[v] ||= []).push(k);
    else if (Array.isArray(v)) (per[k] ||= []).push(...v.map(String));
    else if (v && typeof v === 'object') {
      // the input's own glyph wins (LMB / RMB / Shift / Q ...); a mouse button number reads as a click
      if (typeof v.glyph === 'string' && v.glyph && !['WASD', 'Mouse'].includes(v.glyph)) {
        out[k] = { LMB: 'L-click', RMB: 'R-click', MMB: 'M-click' }[v.glyph] || v.glyph;
        continue;
      }
      (per[k] ||= []).push(...[].concat(v.mouse ?? [], v.keys || [], v.codes || []).map((c) => (typeof c === 'number' ? `Mouse${c}` : String(c))));
    }
  }
  for (const [action, codes] of Object.entries(per)) {
    if (!codes.length || ['up', 'down', 'left', 'right', 'move'].includes(action)) continue;
    const mouse = codes.find((c) => /^(mouse|button|lmb|rmb|mmb)/i.test(c));
    out[action] = codeLabel(mouse || codes[0]);
  }
  return out;
}

/** Use the game's bindings for every glyph from now on (null restores the defaults). */
export function setKeyBindings(table) {
  KEY_GLYPH = table ? Object.freeze(bindingGlyphs(table)) : DEFAULT_KEY_GLYPH;
  return KEY_GLYPH;
}

/** The label of an action for the current device: 'kb' -> key, 'pad' -> button, 'touch' -> null (the control itself is drawn). */
export function glyphFor(action, device, key) {
  if (device === 'touch') return null;
  if (device === 'pad') return PAD_GLYPH[action] || 'A';
  return key || KEY_GLYPH[action] || '?';
}

/** The prompt's key: the prompt's own key on keyboard (it may not be E), the interact button on a gamepad, none on touch. */
export const promptGlyph = (prompt, device) => glyphFor('interact', device, prompt?.key || 'E');

// ---------------------------------------------------------------------------- no typewriter
// kit/MOTION.md rule 8: spoken text never types out. A line arrives whole, uncovered by its box's brush stroke. These two stay
// exported for callers written against the old typewriter (menus/Offer.jsx's greeting): every line is complete at once.
export const TYPE_CPS = Infinity;

/** Characters of a line on screen: always the whole line (the arguments after `text` are ignored, kept for old callers). */
// eslint-disable-next-line no-unused-vars
export function typedCount(text, elapsed, cps, reduced) {
  return String(text ?? '').length;
}
