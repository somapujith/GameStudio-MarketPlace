// Ink, gold leaf and flecks (UI motion): the React side of kit/ink.css. See kit/MOTION.md for when to use which.
//   <div className={inkClass('stroke')} style={inkStyle(220, 60)}>...</div>   the element is revealed by a brush stroke
//   <InkBlot kind="burst-l" ms={180} />                                    wet ink that lands behind a panel, then dries
//   <Leaf delay={240} />                                                   one hard gold-leaf flash over a panel
//   <Flecks n={9} seed={3} x="12%" y="0%" dir={-90} delay={240} />          gold flecks flung from a point
// Pure parts (fleckSpecs) are unit-tested in kit/kit.test.js.
import { createElement } from 'react';
import './ink.css';

/** Mask sheets (ui/tools/make-ink-masks.py): kind -> frames. */
export const INK_KINDS = Object.freeze({
  'burst-c': 9,
  'burst-l': 9,
  'burst-r': 9,
  'burst-tl': 9,
  stroke: 8,
  'stroke-r': 8,
  'stroke-v': 8,
  flood: 10,
});

export const inkUrl = (kind) => `/art/eternal-wars/ui/ink/${kind}.webp`;

let preloaded = false;
/** Fetch every sheet once (an unloaded mask hides its element, so the first reveal would pop at its end). */
export function preloadInk() {
  if (preloaded || typeof Image === 'undefined') return;
  preloaded = true;
  for (const k of Object.keys(INK_KINDS)) {
    const im = new Image();
    im.decoding = 'async';
    im.src = inkUrl(k);
  }
}

/** Class names: inkClass('stroke') -> 'ew-ink ew-ink--stroke'; inkClass('burst-c', 'out') -> the exit. */
export function inkClass(kind, mode = 'in') {
  const base = mode === 'out' ? 'ew-ink-out' : mode === 'blot' ? 'ew-ink-blot' : 'ew-ink';
  return `${base} ew-ink--${INK_KINDS[kind] ? kind : 'burst-c'}`;
}

/** The timing vars of an ink element. */
export const inkStyle = (ms = 260, delay = 0, extra) => ({ '--ink-ms': `${Math.round(ms)}ms`, '--ink-delay': `${Math.round(delay)}ms`, ...extra });

/** Wet ink behind a panel: lands over `ms`, holds `hold`, dries. Place inside a positioned parent, before the panel's content. */
export function InkBlot({ kind = 'burst-c', ms = 180, delay = 0, hold = 120, color, inset, className = '', style }) {
  return createElement('i', {
    'aria-hidden': true,
    className: `${inkClass(kind, 'blot')} ${className}`,
    style: { ...inkStyle(ms, delay), '--blot-hold': `${hold}ms`, ...(color ? { '--blot-c': color } : null), ...(inset ? { inset } : null), ...style },
  });
}

/** One hard frame of gold leaf over its positioned parent. */
export function Leaf({ delay = 0, color, className = '' }) {
  return createElement('i', {
    'aria-hidden': true,
    className: `ew-leaf ${className}`,
    style: { '--leaf-delay': `${Math.round(delay)}ms`, ...(color ? { '--leaf-c': color } : null) },
  });
}

/** A small deterministic random (mulberry32). */
export function rand32(seed) {
  let a = (seed >>> 0) + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The flight of each fleck: direction `dir` (degrees, 0 = right, -90 = up) +- `arc`/2, distance `spread` em (+-40 %),
 * spin, size and a small stagger. Pure and deterministic for a seed.
 */
export function fleckSpecs(n, seed = 1, { dir = -90, arc = 120, spread = 3.2, stagger = 40 } = {}) {
  const r = rand32(seed);
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = ((dir + (r() - 0.5) * arc) * Math.PI) / 180;
    const dist = spread * (0.6 + r() * 0.8);
    out.push({
      dx: +(Math.cos(a) * dist).toFixed(2),
      dy: +(Math.sin(a) * dist).toFixed(2),
      r: Math.round((r() - 0.5) * 720),
      s: +(0.55 + r() * 0.9).toFixed(2),
      d: Math.round(r() * stagger),
    });
  }
  return out;
}

/** Gold flecks flung from (x, y) inside a positioned parent. Mount it when the beat happens (key it to replay). */
export function Flecks({ n = 8, seed = 1, x = '50%', y = '50%', dir = -90, arc = 120, spread = 3.2, delay = 0, ms = 520, className = '' }) {
  const specs = fleckSpecs(n, seed, { dir, arc, spread });
  return createElement(
    'span',
    { 'aria-hidden': true, className: `ew-flecks ${className}`, style: { '--fx': x, '--fy': y, '--fl-ms': `${ms}ms` } },
    specs.map((f, i) =>
      createElement('i', {
        key: i,
        style: { '--dx': `${f.dx}em`, '--dy': `${f.dy}em`, '--r': `${f.r}deg`, '--s': f.s, '--d': `${delay + f.d}ms` },
      }),
    ),
  );
}
