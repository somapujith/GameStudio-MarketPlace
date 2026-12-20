// The Eternal Wars UI kit (UI agent): every screen is built from these pieces so the whole UI reads as one crafted object.
//   Frame        a lacquer panel with a gold double rule, corner brackets and an optional crest (kit.css .ew-frame)
//   Plate        a button: a hexagonal gold-bevelled plate on lacquer; hover / focus lifts it and brings in two lotus finials
//   Nameplate    a speaker / giver banner with swallow-tail ends, coloured by --np-c / --np-deep
//   Divider      a gold rule with a lotus diamond flourish
//   Pips         diamonds or lotuses (levels, death defiance); 'next' pips show an upgrade to come
//   Slider / Toggle / Segmented   the settings controls in the same material
//   ArtIcon      a painted icon (kit/icons.js) with the SVG glyph as the fallback
//   IconFrame    a round painted icon in a rarity frame: the SHAPE differs by rarity (ring, studs, petals, rays), not only the colour
// Animated pieces carry the class ew-anim (reduced motion turns them into a plain fade, ew.css).
import { forwardRef, memo, useEffect, useState } from 'react';
import { Corner, Crest, Flourish, Lotus, Rays, Rosette, petals } from './Ornaments.jsx';
import { iconKnown, onIconKnown, probeIcon } from './icons.js';
import './kit.css';

const cx = (...c) => c.filter(Boolean).join(' ');

export function Frame({ as: Tag = 'div', kind = 'panel', corners = true, crest = false, className = '', children, ...rest }) {
  return (
    <Tag className={cx('ew-frame', `is-${kind}`, className)} {...rest}>
      <span className="ew-frame-bg" aria-hidden="true" />
      {corners && (
        <span className="ew-frame-corners" aria-hidden="true">
          <Corner className="is-tl" />
          <Corner className="is-tr" />
          <Corner className="is-bl" />
          <Corner className="is-br" />
        </span>
      )}
      {crest && <Crest className="ew-frame-crest" />}
      {children}
    </Tag>
  );
}

export const Plate = forwardRef(function Plate(
  { tone = 'primary', size = 'md', glyph = null, icon = null, className = '', children, ...rest },
  ref,
) {
  return (
    <button ref={ref} type="button" className={cx('ew-plate', `is-${tone}`, `is-${size}`, className)} {...rest}>
      <span className="ew-plate-face" aria-hidden="true" />
      <Lotus className="ew-plate-fin is-l" />
      <Lotus className="ew-plate-fin is-r" />
      {icon}
      {children != null && <span className="ew-plate-label">{children}</span>}
      {glyph}
    </button>
  );
});

export function Nameplate({ children, sub = null, className = '', style, as: Tag = 'div' }) {
  return (
    <Tag className={cx('ew-nameplate', className)} style={style}>
      <span className="ew-np-tail is-l" aria-hidden="true" />
      <span className="ew-np-body">
        <span className="ew-np-name">{children}</span>
        {sub && <span className="ew-np-sub">{sub}</span>}
      </span>
      <span className="ew-np-tail is-r" aria-hidden="true" />
    </Tag>
  );
}

export const Divider = memo(function Divider({ className = '' }) {
  return (
    <div className={cx('ew-divider', className)} aria-hidden="true">
      <span className="ew-divider-line is-l" />
      <Flourish />
      <span className="ew-divider-line is-r" />
    </div>
  );
});

/** n pips: the first `on` filled, up to `next` shown as an upgrade to come. kind 'diamond' | 'lotus'. */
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
        return kind === 'lotus' ? <Lotus key={i} className={cx('ew-pip', state)} /> : <span key={i} className={cx('ew-pip', state)} />;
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
      <span className="ew-field-val ew-num">{pct}</span>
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

const EPIC_RING = petals(12, 50, 50, 36, 50, 7);

/** A round icon in a rarity frame. rarity: common | rare | epic | divine. size in em (default 3). */
export function IconFrame({ rarity = 'common', children, className = '', style }) {
  return (
    <span className={cx('ew-iframe', `is-${rarity}`, className)} style={style}>
      {rarity === 'divine' && <Rays className="ew-iframe-rays" />}
      {rarity === 'epic' && (
        <svg className="ew-orn ew-iframe-petals" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
          <path className="o-mid o-line o-thin" d={EPIC_RING} />
        </svg>
      )}
      <span className="ew-iframe-ring" aria-hidden="true" />
      <span className="ew-iframe-disc">{children}</span>
      {rarity === 'rare' && (
        <span className="ew-iframe-studs" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
      {rarity === 'divine' && <Lotus className="ew-iframe-finial" />}
    </span>
  );
}

export { Corner, Crest, Flourish, Lotus, Rays, Rosette };
