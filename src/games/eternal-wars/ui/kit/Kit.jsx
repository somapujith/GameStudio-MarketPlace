// The Eternal Wars UI kit (UI agent): every screen is built from these pieces, and every piece is HAND-PAINTED bitmap art
// (public/art/eternal-wars/ui/painted, cut from the painted sheets by tools/cut-painted-ui.py), 9-sliced with border-image.
//   Frame        the painted lacquer panel (lotus corners), an optional painted crest on the top edge
//   Plate        a button on the painted plate; focus / hover swaps in the brighter plate and sets the little lotus on top.
//                tone 'quiet' shows no plate until focused (menu lists)
//   Nameplate    the painted name tab (speaker, giver)
//   Divider      a painted gold-leaf divider
//   Pips         painted lotus buds (levels, death defiance); 'next' buds show an upgrade to come
//   Slider / Toggle / Segmented   the settings controls: words and a painted underline, a thin track with a painted diamond
//   ArtIcon      a painted icon (kit/icons.js) with the SVG glyph as the fallback
//   IconFrame    a painted icon in a small diamond frame whose metal is the rarity (bronze, silver-blue, violet-gold, gold)
// Animated pieces carry the class ew-anim (reduced motion turns them into a plain fade, ew.css).
// Motion of the controls (kit/MOTION.md rule 5, kit.css): focus / hover = 100 ms to 1.05x and a 3 px lift, the brighter painted plate,
// one white-hot frame and painted chevrons snapping in; press = 90 ms to 0.97x. Helpers for every screen:
//   Halo         small gold flecks drifting off the edges of the focused rich row (instead of a bigger scale)
//   Success      one frame of gold leaf + flecks, mounted (keyed) the moment something good happens
//   refuse(el)   the refusal: a red flash and a 3-6 px shake for ~0.3 s (the caller plays uiSound 'error')
//   idleStyle()  a desynchronised loop: a random duration (+-30 %) and a negative delay, so no two loops pulse together
import { forwardRef, memo, useEffect, useState } from 'react';
import { Corner, Crest, Flourish, Lotus, Rays, Rosette } from './Ornaments.jsx';
import { iconKnown, onIconKnown, probeIcon } from './icons.js';
import { Flecks, Leaf, rand32 } from './ink.js';
import './kit.css';

const cx = (...c) => c.filter(Boolean).join(' ');

/**
 * The timing of one copy of an idle loop: duration `baseMs` +- `spread` (seeded), started part-way through (a negative delay).
 * Pure: idleStyle(3, 4000) is always the same; spread it with a different seed per copy.
 */
export function idleStyle(seed, baseMs, spread = 0.3) {
  const r = rand32(Math.round(seed * 7919) + 17);
  const dur = Math.round(baseMs * (1 - spread + r() * spread * 2));
  return { animationDuration: `${dur}ms`, animationDelay: `${-Math.round(r() * dur)}ms` };
}

/** The flecks of a halo: n points along the edges of a box (in %), each with its own drift timing. Pure. */
export function haloSpecs(n = 8, seed = 1) {
  const r = rand32(seed);
  const out = [];
  for (let i = 0; i < n; i++) {
    const side = i % 4; // top, right, bottom, left in turn, so every edge sheds
    const t = Math.round(8 + r() * 84);
    const at = side === 0 ? [t, 0] : side === 1 ? [100, t] : side === 2 ? [t, 100] : [0, t];
    const dur = Math.round(1000 + r() * 1000); // each fleck lives 1-2 s
    out.push({ x: at[0], y: at[1], dur, delay: -Math.round(r() * dur), dx: +((r() - 0.5) * 1.2).toFixed(2), s: +(0.5 + r() * 0.5).toFixed(2) });
  }
  return out;
}

/** Gold flecks shed from the edges of the focused rich row (visible only on :focus / [data-cur] / .is-sel; CSS loops, no JS). */
export const Halo = memo(function Halo({ n = 8, seed = 1, className = '' }) {
  return (
    <span className={cx('ew-halo', className)} aria-hidden="true">
      {haloSpecs(n, seed).map((f, i) => (
        <i
          key={i}
          style={{ left: `${f.x}%`, top: `${f.y}%`, '--hx': `${f.dx}em`, '--hs': f.s, animationDuration: `${f.dur}ms`, animationDelay: `${f.delay}ms` }}
        />
      ))}
    </span>
  );
});

/** A success beat inside a positioned parent: one leaf frame and flecks. Mount it keyed to the event (key changes replay it). */
export function Success({ delay = 0, n = 9, seed = 1, x = '50%', y = '50%', dir = -90, arc = 160, spread = 3.2, leaf = true }) {
  return (
    <>
      {leaf && <Leaf delay={delay} />}
      <Flecks n={n} seed={seed} x={x} y={y} dir={dir} arc={arc} spread={spread} delay={delay} />
    </>
  );
}

/** The refusal on any element: a red flash + a small shake (CSS .ew-refuse, ~320 ms), replayed on each call. */
export function refuse(el) {
  if (!el?.classList) return;
  el.classList.remove('ew-refuse');
  void el.offsetWidth; // restart the animation
  el.classList.add('ew-refuse');
  clearTimeout(el.__ewRefuse);
  el.__ewRefuse = setTimeout(() => el.classList.remove('ew-refuse'), 360);
}

// `corners` is kept for callers: the painted panel carries its own lotus corners.
// eslint-disable-next-line no-unused-vars
export function Frame({ as: Tag = 'div', kind = 'panel', corners = true, crest = false, className = '', children, ...rest }) {
  return (
    <Tag className={cx('ew-frame', `is-${kind}`, className)} {...rest}>
      <span className="ew-frame-bg" aria-hidden="true" />
      {crest && <span className="ew-frame-crest" aria-hidden="true" />}
      {children}
    </Tag>
  );
}

export const Plate = forwardRef(function Plate(
  { tone = 'primary', size = 'md', glyph = null, icon = null, halo = false, className = '', children, ...rest },
  ref,
) {
  return (
    <button ref={ref} type="button" className={cx('ew-plate', `is-${tone}`, `is-${size}`, className)} {...rest}>
      <span className="ew-plate-face" aria-hidden="true" />
      <span className="ew-plate-lotus" aria-hidden="true" />
      {halo && <Halo n={6} seed={typeof halo === 'number' ? halo : 3} />}
      {icon}
      {children != null && <span className="ew-plate-label">{children}</span>}
      {glyph}
    </button>
  );
});

export function Nameplate({ children, sub = null, className = '', style, as: Tag = 'div' }) {
  return (
    <Tag className={cx('ew-nameplate', className)} style={style}>
      <span className="ew-np-body">
        <span className="ew-np-name">{children}</span>
        {sub && <span className="ew-np-sub">{sub}</span>}
      </span>
    </Tag>
  );
}

/** size: 's' | 'm' | 'l' (the three painted dividers). */
export const Divider = memo(function Divider({ className = '', size = 'm' }) {
  return <div className={cx('ew-divider', `is-${size}`, className)} aria-hidden="true" />;
});

/** n painted lotus buds: the first `on` lit, up to `next` shown as an upgrade to come. (kind is kept for callers.) */
export function Pips({ n, on = 0, next = 0, kind = 'diamond', className = '', label }) {
  const count = Math.max(0, Math.min(12, Math.round(n || 0)));
  if (!count) return null;
  return (
    <span
      className={cx('ew-pips', `is-${kind}`, className)}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
    >
      {Array.from({ length: count }, (_, i) => {
        const state = i < on ? 'is-on' : i < next ? 'is-next' : 'is-off';
        // a bud still to come pulses on its own period, out of step with its neighbours
        return state === 'is-next' ? (
          <span key={i} className={cx('ew-pip', state, 'ew-anim-loop')} style={idleStyle(i + 1, 1100)} />
        ) : (
          <span key={i} className={cx('ew-pip', state)} />
        );
      })}
    </span>
  );
}

export function Slider({ id, label, value, onChange, step = 0.05 }) {
  const pct = Math.round((Number(value) || 0) * 100);
  return (
    <label className="ew-field ew-slider" htmlFor={id}>
      <span className="ew-field-label">{label}</span>
      <span className="ew-slider-track" style={{ '--v': `${pct}%` }}>
        <input
          id={id}
          className="ew-range"
          type="range"
          min="0"
          max="1"
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      </span>
      {/* keyed: each step remounts the number, which snaps to 1.25x and settles (kit.css .is-pop) */}
      <span key={pct} className="ew-field-val ew-num is-pop">
        {pct}
      </span>
    </label>
  );
}

export function Toggle({ label, checked, onChange, onText = 'On', offText = 'Off', ui }) {
  return (
    <div className="ew-field ew-toggle-row">
      <span className="ew-field-label">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={!!checked}
        className={cx('ew-toggle', checked && 'is-on')}
        onClick={() => onChange(!checked)}
        data-ui={ui}
        data-sound="tick"
        aria-label={label}
      >
        <span className="ew-toggle-opt is-off">{offText}</span>
        <span className="ew-toggle-opt is-on">{onText}</span>
        <span className="ew-toggle-bead" aria-hidden="true" />
      </button>
      <span className="ew-field-val" />
    </div>
  );
}

export function Segmented({ label, options, value, onChange, ui = 'seg' }) {
  return (
    <div className="ew-field ew-seg-row">
      <span className="ew-field-label">{label}</span>
      <div className="ew-seg" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            className={cx('ew-seg-btn', value === o.id && 'is-on')}
            onClick={() => onChange(o.id)}
            data-ui={`${ui}-${o.id}`}
            data-sound="tick"
          >
            {o.label}
          </button>
        ))}
      </div>
      <span className="ew-field-val" />
    </div>
  );
}

/** The probe state of a painted icon URL: true | false | undefined (still probing). */
export function useIcon(url) {
  const [ok, setOk] = useState(() => (url ? iconKnown(url) : false));
  useEffect(() => {
    if (!url) {
      setOk(false);
      return undefined;
    }
    const known = iconKnown(url);
    setOk(known);
    if (known !== undefined) return undefined;
    let live = true;
    const off = onIconKnown(url, (v) => live && setOk(v));
    probeIcon(url).then((v) => live && setOk(v));
    return () => {
      live = false;
      off();
    };
  }, [url]);
  return ok;
}

/** A painted icon, or `fallback` (an SVG glyph) while it is missing. The image never shows a broken frame. */
export function ArtIcon({ url, fallback = null, className = '', alt = '' }) {
  const ok = useIcon(url);
  const [broken, setBroken] = useState(null);
  if (!url || ok === false || broken === url)
    return fallback ? <span className={cx('ew-articon is-fallback', className)}>{fallback}</span> : null;
  return (
    <span className={cx('ew-articon', ok ? 'is-ready' : 'is-probing', className)}>
      <img src={url} alt={alt} draggable="false" decoding="async" onError={() => setBroken(url)} />
    </span>
  );
}

/** A painted icon in a small painted diamond frame; the frame's metal is the rarity (common | rare | epic | divine). --sz sets the size. */
export function IconFrame({ rarity = 'common', children, className = '', style }) {
  return (
    <span className={cx('ew-iframe', `is-${rarity}`, className)} style={style}>
      <span className="ew-iframe-disc">{children}</span>
      <span className="ew-iframe-ring" aria-hidden="true" />
    </span>
  );
}

export { Corner, Crest, Flourish, Lotus, Rays, Rosette };
