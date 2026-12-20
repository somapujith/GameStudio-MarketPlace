// Scene transitions (UI agent): what to draw for `transition {kind, phase, duration}` (Game.js ctx.transition). Pure; transition.test.js.
//   descent (hall -> Paataala): an ink wipe left to right, then the realm's title card as the new scene paints in
//   rebirth (death -> hall):    a crimson ink wipe right to left
//   chamber (door -> next):     a quick painted fade
//   slice-end:                  a slow fade
// Reduced motion: every kind is a plain fade.
import { REALM_CARDS } from './art.js';

export function transitionLook(kind, reduced = false) {
  if (reduced) return { variant: 'fade', dir: 'none', tone: kind === 'rebirth' ? 'crimson' : 'indigo' };
  switch (kind) {
    case 'descent':
      return { variant: 'wipe', dir: 'ltr', tone: 'indigo' };
    case 'rebirth':
      return { variant: 'wipe', dir: 'rtl', tone: 'crimson' };
    case 'chamber':
      return { variant: 'fade', dir: 'none', tone: 'indigo' };
    default:
      return { variant: 'fade', dir: 'none', tone: 'indigo' };
  }
}

/** The title card shown as a realm appears (descent only), or null. */
export function realmCard(kind, realm) {
  if (kind !== 'descent') return null;
  return REALM_CARDS[realm] || REALM_CARDS.paataala;
}

/** How long the card stays after the scene has painted in (ms). */
export const CARD_HOLD_MS = 1800;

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
