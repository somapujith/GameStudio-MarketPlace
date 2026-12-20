// Drop the presses the core queued while the UI had the keyboard (UI agent). game/input.js keeps a press queued while a menu is open
// and fires it when the menu closes, so the E that ended a conversation (or the Enter that clicked Begin) would also press E in the
// world. input.flush() when the lead adds it; until then setEnabled(false) + setEnabled(true), which clears the held keys and the queue.
export function flushInput(ctx) {
  const i = ctx?.input;
  if (!i) return;
  if (typeof i.flush === 'function') i.flush();
  else if (typeof i.setEnabled === 'function') {
    i.setEnabled(false);
    i.setEnabled(true);
  }
}
