// Scene transitions (UI agent): what to draw for `transition {kind, phase, duration}` (Game.js ctx.transition). Pure; layout.test.js
// and ui.render.test.js. Every move is the full-screen ink FLOOD (kit/ink.js 'flood', 10 drawings): it rises over the screen as a
// phase 'out' ends and drains (the same drawings backwards) as phase 'in' begins, ~667 ms each way (the motion study's room wipe).
//   descent (hall -> Paataala): indigo ink with a gold edge on its front, timed to cover at the END of the camera's push (the push
//                               is seen first); it holds a beat while the realm is built, drains, and the realm's banner arrives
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
 * When the flood plays inside a phase of `duration` s: { ms, delay } in ms. Out: the ink is whole exactly as the phase ends (a
 * rebirth starts at once, over the death screen). In: it drains from the start, or, for the two story moves whose new scene is heavy
 * to build, after a short held beat (still inside the phase), so the first frames of the new scene are drawn under the ink.
 */
export function floodTiming(kind, phase, duration) {
  const d = Math.max(0, (Number(duration) || 0) * 1000) || FLOOD_MS;
  const ms = Math.round(Math.min(FLOOD_MS, d));
  if (phase === 'in') {
    const story = kind === 'descent' || kind === 'rebirth';
    return { ms, delay: story ? Math.max(0, Math.min(FLOOD_HOLD_MS, Math.round(d - ms - 60))) : 0 };
  }
  return { ms, delay: kind === 'rebirth' ? 0 : Math.round(d - ms) };
}
/** The held beat under full ink before a descent / rebirth drains (ms). */
export const FLOOD_HOLD_MS = 300;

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
