// Cheap DOM writes for the per-frame HUD (the frame bus): change what is on screen without making the browser re-match the whole page.
//
// Why it matters (measured, docs/people/cpu-floor.md): `el.textContent = x` REPLACES the element's text node (a removal and an insertion). The app shell's
// stylesheets have `:has()` rules on html / body / .hub-app (`html:has(.hub-app)`, `:root:not(:has(.adm, .adm-page))` ...), so every node inserted anywhere
// marks html and body for a style recalc in which those `:has()` arguments are matched against the whole document: ~38 ms per recalc on a 4x-throttled CPU,
// up to 20 times a second from the chit and slot counters alone. Updating the text node's `data` in place changes the same pixels and inserts nothing.

/**
 * Set the text of an element whose content is a single text node (or nothing yet). The text node is updated in place (`data`), never replaced: no node is
 * inserted or removed, so no `:has()` rule anywhere is re-matched. An empty string keeps an empty text node, which Chrome still matches as `:empty`
 * (checked: an element whose only child is an empty text node is `:empty`), so rules like `.tc-hud-slot-secs:empty { display: none }` behave exactly as before.
 * Elements with other children fall back to `textContent`.
 */
export function setText(el, text) {
  if (!el) return;
  const n = el.firstChild;
  if (n && n.nodeType === 3 && !n.nextSibling) {
    if (n.data !== text) n.data = text;
    return;
  }
  if (!n && text === '') return; // already empty
  el.textContent = text;
}

/**
 * The value written to a ring's `--p` (a conic-gradient fill, 0..1), at the precision the ring can show. The coin, the rupee note and the dock slots are
 * 28-44 css px rings: 1/100 of a turn is ~1 px of arc at their rim, so a finer value only restyles the element (and its subtree: a custom property is
 * inherited) for nothing a player can see. Patience then changes the coin every 0.3-0.9 s instead of on every HUD frame (floor-cpu, docs/people/floor-cpu.md).
 * Returns the string to compare and write (`'0.42'`).
 */
export const RING_STEPS = 100;
export function ringValue(p) {
  const v = Math.round(Math.min(1, Math.max(0, Number.isFinite(p) ? p : 0)) * RING_STEPS) / RING_STEPS;
  return v.toFixed(2);
}
