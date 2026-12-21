// Scene transitions (UI agent): what to draw for `transition {kind, phase, duration}` (Game.js ctx.transition). Pure; layout.test.js
// and ui.render.test.js. Every move is the full-screen ink FLOOD (kit/ink.js 'flood', 10 drawings): it rises over the screen as a
// phase 'out' ends and drains (the same drawings backwards) as phase 'in' begins, ~667 ms each way (the motion study's room wipe).
//   descent (hall -> Paataala): indigo ink with a gold leading edge, timed to cover at the END of the camera's push (it is seen
//                               first), then the realm's banner over the arrival
//   rebirth (death -> hall):    crimson ink with a vermilion edge, rising at once over the death screen
//   chamber (door -> next):     the room wipe: lacquer ink with a violet edge, as long as the phase allows (0.45 s)
//   slice-end:                  as chamber, slower
// `variant` keeps the old families ('wipe' for the two story moves, 'fade' for the quick ones) for callers; `ink` names the sheet.
// Reduced motion: every kind is a plain fade.
import { REALM_CARDS } from './art.js';
import { BEAT } from './kit/motion.js';

export const FLOOD_MS = BEAT.roomWipe;

export function transitionLook(kind, reduced = false) {
  if (reduced) return { variant: 'fade', dir: 'none', tone: kind === 'rebirth' ? 'crimson' : 'indigo', ink: null };
  switch (kind) {
    case 'descent':
      return { variant: 'wipe', dir: 'ltr', tone: 'indigo', ink: 'flood', edge: 'gold' };
    case 'rebirth':
      return { variant: 'wipe', dir: 'rtl', tone: 'crimson', ink: 'flood', edge: 'vermilion' };
    case 'chamber':
      return { variant: 'fade', dir: 'none', tone: 'indigo', ink: 'flood', edge: 'violet' };
    case 'slice-end':
      return { variant: 'fade', dir: 'none', tone: 'indigo', ink: 'flood', edge: 'gold' };
    default:
      return { variant: 'fade', dir: 'none', tone: 'indigo', ink: null };
  }
}

/**
 * When the flood plays inside a phase of `duration` s: { ink: { ms, delay }, edge: { ms, delay } } in ms. The coloured edge leads the
 * ink by one drawing (cover) or trails it (drain), so a band of colour rides the ink's front. Out: the ink is whole exactly as the
 * phase ends (a rebirth starts at once, over the death screen); in: it drains from the start and is gone before the phase ends.
 */
export function floodTiming(kind, phase, duration) {
  const d = Math.max(0, (Number(duration) || 0) * 1000) || FLOOD_MS;
  const lead = Math.round(Math.min(FLOOD_MS, d) / 10);
  const ms = Math.round(Math.min(FLOOD_MS, d - lead));
  if (phase === 'in') return { ink: { ms, delay: 0 }, edge: { ms, delay: lead } };
  const delay = kind === 'rebirth' ? lead : Math.round(d - ms);
  return { ink: { ms, delay }, edge: { ms, delay: delay - lead } };
}

/** The title card shown as a realm appears (descent only), or null. */
export function realmCard(kind, realm) {
  if (kind !== 'descent') return null;
  return REALM_CARDS[realm] || REALM_CARDS.paataala;
}

/** The realm banner's beats (ms after the 'in' phase starts): it sweeps in as the ink drains, holds, tints and fades. */
export const CARD_BEAT = Object.freeze({ at: 200, in: BEAT.bannerIn, hold: BEAT.bannerHold, out: BEAT.bannerOut });
/** How long the card stays mounted (ms). */
export const CARD_MS = CARD_BEAT.at + CARD_BEAT.in + CARD_BEAT.hold + CARD_BEAT.out;
/** Kept for callers: how long the card stays after the scene has painted in (ms). */
export const CARD_HOLD_MS = CARD_BEAT.hold;

/**
 * Reducer for the overlay state. ev: { type: 'transition', kind, phase, duration } | { type: 'done' } | { type: 'clear' }.
 * State: null | { kind, phase: 'out' | 'in', duration, n } (n counts transitions so the CSS animation restarts).
 */
export function reduceTransition(state, ev) {
  if (!ev) return state;
  if (ev.type === 'clear' || ev.type === 'done') return null;
  if (ev.type !== 'transition') return state;
  const duration = Number.isFinite(ev.duration) && ev.duration > 0 ? ev.duration : 0.6;
  const phase = ev.phase === 'in' ? 'in' : 'out';
  const n = phase === 'out' ? (state?.n || 0) + 1 : state?.n || 1;
  return { kind: ev.kind || 'chamber', phase, duration, n };
}
