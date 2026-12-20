// Layout helpers for the Eternal Wars UI (UI agent). Pure, unit-tested in layout.test.js.
//   uiScale: one number from the viewport (a landscape game is limited by its HEIGHT): every size in the UI is in `em` of a root
//   font-size of 16px x scale. The UI is designed on a 1080p baseline and scales in proportion, like a console game: the same layout
//   fills the same share of the screen at 720p, 1080p and 4K.   720 px tall -> 1   1080 -> 1.5   1440 -> 2   2160 -> 3
//   (a phone in landscape stays at the floor 0.66; a narrow window is limited by its width).
//   nextFocus: spatial navigation for menus (arrow keys, d-pad, stick) over the menu's focusable rectangles.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const SCALE_MIN = 0.66;
export const SCALE_MAX = 3.2;
export const BASE_H = 720;

export function uiScale(w, h) {
  const H = Number(h);
  const W = Number(w);
  if (!Number.isFinite(H) || H <= 0) return 1;
  let s = H / BASE_H;
  if (Number.isFinite(W) && W > 0) s = Math.min(s, W / 1000); // a tall narrow window cannot afford a big HUD
  return Math.round(clamp(s, SCALE_MIN, SCALE_MAX) * 100) / 100;
}

/** Compact layout (phones in landscape): under 500 px tall or 760 px wide. */
export const isCompact = (w, h) => Number(h) < 500 || Number(w) < 760;

/**
 * Spatial navigation. rects: [{ x, y, w, h }] (client rectangles), from: the current index (-1: none), dir: 'up'|'down'|'left'|'right'.
 * Returns the index of the best candidate in that direction (nearest, favouring alignment), or `from` when there is none.
 * With no current item it returns the first one.
 */
export function nextFocus(rects, from, dir) {
  if (!rects.length) return -1;
  if (from < 0 || from >= rects.length) return 0;
  const c = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const a = c(rects[from]);
  const v = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
  if (!v) return from;
  let best = from;
  let bestScore = Infinity;
  rects.forEach((r, i) => {
    if (i === from) return;
    const b = c(r);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const along = dx * v[0] + dy * v[1];
    if (along <= 1) return; // not in that direction
    const across = Math.abs(dx * v[1] - dy * v[0]);
    const score = along + across * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

/** Linear wrap-around step (used when there is no layout, e.g. in tests): index + delta within n. */
export const wrapIndex = (i, delta, n) => (n > 0 ? (((i + delta) % n) + n) % n : -1);
