// Pure motion helpers of the blessing offer (UI motion): the giver's painted light shards, the halo of flecks round a focused card,
// the brush streaks of a pick and random breathing (kit/MOTION.md rules 5, 7, 11). Deterministic for a given random source
// (offer.test.js). The DOM side: offer/Rays.jsx, offer/Halo.jsx, Offer.jsx. Every shape is hard-edged paint; nothing glows.
import { rand32 } from '../../kit/ink.js';

const lerp = ([a, b], t) => a + (b - a) * t;
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

/** The god rays behind a giver: a new shard every 200-250 ms, each living 3-4 s at a random angle, so the starburst never repeats. */
export const RAYS = Object.freeze({ every: [200, 250], life: [3000, 4000], scale: [0.6, 1.2], drift: 9 });

/**
 * One shard: angle a (deg), scale s, life (ms), peak opacity, drift (deg turned over its life) and tone (0: two-tone band, 1: a
 * hollow band). r: () => [0, 1).
 */
export function raySpec(r, { life = RAYS.life, scale = RAYS.scale, drift = RAYS.drift } = {}) {
  return {
    a: r1(r() * 360),
    s: r2(lerp(scale, r())),
    life: Math.round(lerp(life, r())),
    peak: r2(0.5 + r() * 0.45),
    drift: r1((r() - 0.5) * 2 * drift),
    tone: r() < 0.3 ? 1 : 0,
  };
}

/** The shard's life as keyframes: it shoots out from nothing (0 -> 1.2 long) while it thins (2 -> 0 thick), fading in and out. */
export function rayKeyframes({ a, s, peak, drift }) {
  return [
    { transform: `rotate(${a}deg) scale(0, ${r2(2 * s)})`, opacity: 0 },
    { transform: `rotate(${r1(a + drift / 2)}deg) scale(${r2(0.6 * s)}, ${s})`, opacity: peak, offset: 0.5 },
    { transform: `rotate(${r1(a + drift)}deg) scale(${r2(1.2 * s)}, 0)`, opacity: 0 },
  ];
}

/** The focused card's halo: a fleck every 100-200 ms somewhere on its edge, living 1-2 s, drifting out 10-20 px/s and spinning. */
export const HALO = Object.freeze({ every: [100, 200], life: [1000, 2000], drift: [10, 20], spin: 360, size: [0.35, 1] });

/**
 * One fleck on the edge of a w x h box (px; edges weighted by their length): start (x, y), drift (dx, dy) outward, spin and start
 * angle (deg), size s (x the fleck's em size), life (ms) and tone ('gold' | 'pale' | 'giver'). k: px per 1080p px (the UI scale).
 */
export function haloSpec(r, w, h, k = 1) {
  const life = Math.round(lerp(HALO.life, r()));
  const dist = (lerp(HALO.drift, r()) * k * life) / 1000;
  let u = r() * 2 * (w + h);
  let x;
  let y;
  let nx = 0;
  let ny = 0;
  if (u < w) {
    x = u;
    y = 0;
    ny = -1;
  } else if ((u -= w) < w) {
    x = u;
    y = h;
    ny = 1;
  } else if ((u -= w) < h) {
    x = 0;
    y = u;
    nx = -1;
  } else {
    x = w;
    y = u - h;
    nx = 1;
  }
  const side = (r() - 0.5) * dist * 0.6; // a little sideways wander
  const spin = (r() < 0.5 ? -1 : 1) * HALO.spin * (0.5 + r() * 0.5) * (life / 1000);
  const t = r();
  return {
    x: r1(x),
    y: r1(y),
    dx: r1(nx * dist + (ny ? side : 0)),
    dy: r1(ny * dist + (nx ? side : 0)),
    rot: Math.round(r() * 360),
    spin: Math.round(spin),
    s: r2(lerp(HALO.size, r())),
    life,
    tone: t < 0.14 ? 'giver' : t < 0.32 ? 'pale' : 'gold',
  };
}

/** The fleck's flight: it grows from nothing, turns and drifts out, and shrinks back to nothing (Hades: scale 0 -> 1 -> 0). */
export function haloKeyframes({ x, y, dx, dy, rot, spin, s }) {
  const at = (u, sc) => `translate(${r1(x + dx * u)}px, ${r1(y + dy * u)}px) rotate(${Math.round(rot + spin * u)}deg) scale(${sc})`;
  return [
    { transform: at(0, 0), opacity: 1 },
    { transform: at(0.5, s), opacity: 1, offset: 0.5 },
    { transform: at(1, 0), opacity: 1 },
  ];
}

/**
 * The brush streaks that sweep off a chosen card in the giver's colour: { y %, x % (the anchor), dir (1 right, -1 left), len em,
 * th em, dx em, d ms delay, ms }. Most run right, off the card's far edge; a few kick back left from the icon.
 */
export function streakSpecs(n = 9, seed = 1) {
  const r = rand32(seed * 7919 + 17);
  const out = [];
  for (let i = 0; i < n; i++) {
    const dir = i % 3 === 2 ? -1 : 1;
    out.push({
      y: Math.round(8 + ((i + r()) / n) * 84),
      x: dir > 0 ? Math.round(2 + r() * 40) : Math.round(16 + r() * 26),
      dir,
      len: r1(dir > 0 ? 12 + r() * 16 : 7 + r() * 8),
      th: r2(1 + r() * 1.5),
      dx: r1(dir * (dir > 0 ? 7 + r() * 10 : 4 + r() * 5)),
      d: Math.round(25 + r() * 35), // they start as the one pale-gold frame ends
      ms: Math.round(250 + r() * 100), // and have flown before the screen is gone (OFFER_T.gone)
    });
  }
  return out;
}

/** A random half-cycle (ms) of a breathing light: Hades' boon lighting uses 0.5-1.5 s, so it never pulses on a beat. */
export const halfCycle = (r, min = 500, max = 1500) => Math.round(min + r() * (max - min));

/**
 * Breathe an element's opacity between `from` and `to`, every half-cycle a new random length (Web Animations, so a slowed document
 * timeline slows it too). Returns stop(). Put it on an element no CSS animation drives (script animations win over CSS ones).
 */
export function breathe(el, { from = 1, to = 0.62, min = 500, max = 1500, delay = 0, easing = 'ease-in-out', r = Math.random } = {}) {
  if (!el || typeof el.animate !== 'function') return () => {};
  let cur = null;
  let dead = false;
  let up = false;
  let wait = delay;
  const next = () => {
    if (dead) return;
    const prev = cur;
    const [a, b] = up ? [to, from] : [from, to];
    up = !up;
    cur = el.animate([{ opacity: a }, { opacity: b }], { duration: halfCycle(r, min, max), delay: wait, easing, fill: 'forwards' });
    wait = 0;
    cur.onfinish = next;
    prev?.cancel();
  };
  next();
  return () => {
    dead = true;
    cur?.cancel();
  };
}

/** The system asks for less motion (the player's own setting arrives as the `reduced` prop). */
export const prefersReduced = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
