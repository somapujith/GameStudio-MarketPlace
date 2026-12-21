// Motion helpers of the Eternal Wars UI (UI agent): easing, count-ups and stagger, pure (kit.test.js) + one React hook.
// Entrances are <= 250 ms, children stagger by STAGGER_MS; with reduced motion everything is instant (or a plain fade in CSS).
import { useLayoutEffect, useRef } from 'react';

export const STAGGER_MS = 45;
export const ENTER_MS = 240;

/**
 * The beats of the motion language (kit/MOTION.md), in ms unless named otherwise. The CSS mirrors them as --ew-t-* (ew.css).
 * Hierarchy through duration: hover 100 < bubble 280 < panel ~330 < banner ~330 in + 2750 hold < death sequence.
 */
export const BEAT = Object.freeze({
  // feedback
  hover: 100, // focus / hover: scale 1.05, lift 3 px at 1080p, a sound
  press: 90,
  // panels (menus, boon screen): wet ink lands, the panel is revealed inside it, gold leaf, flecks
  blotInk: 160, // the blot's 9 frames
  inkLead: 50, // the panel's ink starts this long after the blot
  panelInk: 280, // the panel's 9 frames (~32 drawings / s)
  inputOpen: 600, // input is ignored this long after a panel opens (a held button must not pick)
  exitInk: 180, // exits run at ~0.6x the entrance; control returns at the START of an exit
  exitFade: 200,
  rowWash: 300, // choice rows arrive together under a giver-tinted wash that clears in 300 ms (no stagger)
  // dialogue
  portraitIn: 150, // fade from dark + a 20 px slide toward the box
  portraitOut: 150,
  speakerGap: 300, // old portrait out, then the new one
  giverCool: 300, // a giver arrives white-hot and cools
  bubbleIn: 280, // the box is a brush stroke; the text is revealed by it (no typewriter)
  bubbleOut: 120,
  minAdvance: 210, // a press is accepted this long after a line appears
  arrowBob: 1000, // the continue mark bobs 6 px once a second
  // banners and cards
  bannerIn: 330,
  bannerHold: 2750,
  bannerOut: 500,
  roomWipe: 667,
  // HUD
  hudSlide: 500,
  hpFlash: 200, // the HP number snaps red, back to parchment
  hpPulse: 150, // 1.25x instant, back in 150 ms
  heartbeat: 1650, // low health: two beats 150 ms apart, every 1650 ms
  coinSettleDelay: 750, // the count snaps to 1.8x, waits, settles over coinSettle
  coinSettle: 1000,
  deltaMerge: 2200, // "+N" labels merge gains this long after the last one, then fade
  deltaFade: 400,
});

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
