// UI sounds (UI agent): the UI only announces them; the game-feel / audio part synthesises them. Emitting is harmless when nobody listens.
//   hover   the focus moved (mouse, keys, d-pad)      confirm  a button / card was chosen      back   a menu was left
//   open    a screen opened                            close    a screen closed                   tick   a count-up step, a slider step
//   error   not possible (locked, cannot afford)       reward   a blessing taken, a stamp, a banner
export const UI_SOUNDS = Object.freeze(['hover', 'confirm', 'back', 'open', 'close', 'tick', 'error', 'reward']);

const lastAt = new Map();
const MIN_GAP_MS = { hover: 40, tick: 45 };

/** ctx.emit('ui:sound', { id, ...extra }). Rapid hovers / ticks are thinned out. Returns true when emitted. */
export function uiSound(ctx, id, extra, now = typeof performance !== 'undefined' ? performance.now() : Date.now()) {
  if (!ctx?.emit || !UI_SOUNDS.includes(id)) return false;
  const gap = MIN_GAP_MS[id] || 0;
  if (gap && now - (lastAt.get(id) ?? -1e9) < gap) return false;
  lastAt.set(id, now);
  try {
    ctx.emit('ui:sound', { ...(extra || {}), id });
  } catch (err) {
    console.error('[eternal-wars] ui:sound listener failed', err);
  }
  return true;
}

/** Tests: forget the rate limiter. */
export const resetUiSound = () => lastAt.clear();
