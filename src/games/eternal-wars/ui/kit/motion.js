// Motion helpers of the Eternal Wars UI (UI agent): easing, count-ups and stagger, pure (kit.test.js) + one React hook.
// Entrances are <= 250 ms, children stagger by STAGGER_MS; with reduced motion everything is instant (or a plain fade in CSS).
import { useLayoutEffect, useRef } from 'react';

export const STAGGER_MS = 45;
export const ENTER_MS = 240;

export const clamp01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t);
export const easeOutCubic = (t) => 1 - (1 - clamp01(t)) ** 3;
export const easeOutBack = (t, s = 1.6) => {
  const x = clamp01(t) - 1;
  return 1 + x * x * ((s + 1) * x + s);
};

/** The value a count-up shows `elapsed` ms into a run of `duration` ms from `from` to `to` (whole numbers, ease-out). */
export function countAt(from, to, elapsed, duration) {
  const a = Number(from) || 0;
  const b = Number(to) || 0;
  if (!(duration > 0) || elapsed >= duration) return Math.round(b);
  return Math.round(a + (b - a) * easeOutCubic(elapsed / duration));
}

/** How long a count-up takes: longer for bigger numbers, 250..1100 ms. */
export const countDuration = (from, to) =>
  Math.round(Math.min(1100, 250 + Math.sqrt(Math.abs((Number(to) || 0) - (Number(from) || 0))) * 90));

/** Inline style for the i-th child of a staggered entrance. */
export const stagger = (i, base = 0) => ({
  '--i': i,
  animationDelay: `${base + i * STAGGER_MS}ms`,
});

/**
 * Count a number up into a DOM node (no React render per frame). ref: the element whose textContent shows the number;
 * fmt: number -> string. Starts from `from` (default 0) the first time, then from the last shown value.
 */
export function useCountUp(ref, value, { from = 0, delay = 0, reduced = false, fmt = String, onTick } = {}) {
  const shown = useRef(null);
  const cb = useRef({ fmt, onTick });
  cb.current = { fmt, onTick };
  // a layout effect: the server / first paint shows the final value; the client rewinds it before the first paint, then counts
  useLayoutEffect(() => {
    const el = ref.current;
    const to = Number(value) || 0;
    const start = shown.current == null ? Number(from) || 0 : shown.current;
    if (!el) return undefined;
    if (reduced || start === to) {
      shown.current = to;
      el.textContent = cb.current.fmt(to);
      return undefined;
    }
    const dur = countDuration(start, to);
    let raf = 0;
    let t0 = 0;
    let last = null;
    el.textContent = cb.current.fmt(start);
    const tick = (t) => {
      if (!t0) t0 = t + delay;
      const v = t < t0 ? start : countAt(start, to, t - t0, dur);
      if (v !== last) {
        last = v;
        el.textContent = cb.current.fmt(v);
        if (v !== start) cb.current.onTick?.(v);
      }
      shown.current = v;
      if (v !== to || t < t0) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ref, value, from, delay, reduced]);
}
