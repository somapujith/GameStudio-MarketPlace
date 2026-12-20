// Pure HUD logic (UI agent), unit-tested in hud.test.js: visibility during cinematics / the last-kill moment, the health trail,
// segment ticks, death defiance, currency gains and the "new blessing" ledger.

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
 * The damage trail behind the health fill: it holds for HOLD seconds after a hit, then drains at RATE per second toward the health;
 * a heal moves it up at once. Returns { trail, hold }.
 */
export const TRAIL_HOLD = 0.4;
export const TRAIL_RATE = 0.55;
export function stepTrail(trail, hold, fr, dt) {
  if (!(trail >= 0) || fr >= trail) return { trail: fr, hold: 0 };
  const h = hold + dt;
  if (h <= TRAIL_HOLD) return { trail, hold: h };
  return { trail: Math.max(fr, trail - dt * TRAIL_RATE), hold: h };
}

/** Health tick marks every `step` points: [0.25, 0.5, 0.75] for 100 max health. At most 15 ticks (else none). */
export function healthTicks(maxHp, step = 25) {
  const m = Number(maxHp);
  if (!(m > step) || !(step > 0)) return [];
  const n = Math.ceil(m / step) - 1;
  if (n > 15) return [];
  return Array.from({ length: n }, (_, i) => Math.round((((i + 1) * step) / m) * 10000) / 10000);
}

/** How urgent the low-health pulse is: 0 (fine), 1 (under 30 %), 2 (under 15 %). */
export const lowLevel = (fr) => (fr > 0 && fr < 0.15 ? 2 : fr > 0 && fr < 0.3 ? 1 : 0);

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
