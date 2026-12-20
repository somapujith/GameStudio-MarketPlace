// The ornament vocabulary of the Eternal Wars UI (UI agent): crisp SVG, painted in four flat layers like the character art
// (ink line, shade, base, highlight) so they read as carved and gilded at any size. No filters, no blur, no glow.
// Colours come from CSS custom properties (kit.css: .o-ink .o-lo .o-mid .o-hi .o-void .o-gem), so one ornament is themed per
// realm, giver or rarity by setting --orn-ink / --orn-lo / --orn-mid / --orn-hi / --orn-void / --orn-gem on any ancestor.
//   Rosette    an eight-petal lotus mandala (panel corners, medallions)
//   Corner     an L bracket with a mango curl, an inward lotus bud and a rosette at the corner (top-left; CSS mirrors it)
//   Crest      a pointed temple arch with a lotus finial, scrolls and a bead row (the top of a panel or card)
//   Flourish   the centre of a divider: a lotus diamond with paisley curls (the lines are CSS)
//   Torana     a cusped (scalloped) arch band across the top of a divine card
//   Bell       a temple bell (the dialogue's "next" marker)
//   Lotus      a small three-petal lotus (pips, bullets)
//   Seal       a beaded round seal with a Devanagari word (the death stamp)
//   Rays       a painted sunburst of tapered rays (behind a divine icon; static, no glow)
import { memo } from 'react';

const r1 = (n) => Math.round(n * 100) / 100;

/** Rotate point (x, y) by `deg` around (cx, cy). Pure. */
export function rot(x, y, deg, cx = 0, cy = 0) {
  const a = (deg * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  return [r1(cx + dx * Math.cos(a) - dy * Math.sin(a)), r1(cy + dx * Math.sin(a) + dy * Math.cos(a))];
}

/** A pointed petal from radius r0 around (cx, cy) out to radius `r` at angle `deg` (0 = up); `w` = half width. Pure. */
export function petal(cx, cy, r0, r, w, deg) {
  const p = (x, y) => rot(x, y, deg, cx, cy).join(' ');
  const mid = r0 + (r - r0) * 0.45;
  return `M${p(cx, cy - r0)}C${p(cx - w, cy - mid)} ${p(cx - w * 0.55, cy - r * 0.86)} ${p(cx, cy - r)}C${p(cx + w * 0.55, cy - r * 0.86)} ${p(cx + w, cy - mid)} ${p(cx, cy - r0)}Z`;
}

export const petals = (n, cx, cy, r0, r, w, offset = 0) =>
  Array.from({ length: n }, (_, i) => petal(cx, cy, r0, r, w, offset + (360 / n) * i)).join('');

const ROSETTE = {
  outer: petals(8, 32, 32, 6, 30, 8.5),
  inner: petals(8, 32, 32, 5, 21, 6, 22.5),
  hi: petals(8, 32, 32, 9, 25, 2.6),
};

export const Rosette = memo(function Rosette({ className = '' }) {
  return (
    <svg className={`ew-orn ew-rosette ${className}`} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path className="o-lo" d={ROSETTE.inner} transform="translate(1 1.4)" />
      <path className="o-mid o-line" d={ROSETTE.outer} />
      <path className="o-hi" d={ROSETTE.hi} />
      <path className="o-lo o-line" d={ROSETTE.inner} />
      <circle className="o-void o-line" cx="32" cy="32" r="8" />
      <circle className="o-gem" cx="32" cy="32" r="4.6" />
      <circle className="o-hi" cx="30.6" cy="30.4" r="1.5" />
    </svg>
  );
});

// the corner bracket, drawn for the TOP-LEFT corner of a 96 x 96 box (the panel's corner at 10, 10)
const ARM_T = 'M10 4.5L86 7C90 7.2 92.5 8.6 92.5 10.2 92.5 11.8 90 13 86 12.8L22 14.5C17 14.6 14.6 16 13.2 18Z';
const ARM_L = 'M4.5 10L7 86C7.2 90 8.6 92.5 10.2 92.5 11.8 92.5 13 90 12.8 86L14.5 22C14.6 17 16 14.6 18 13.2Z';
const ARM_T_HI = 'M14 6.4L84 8.5C86.5 8.6 88 9 88.6 9.6L22 10.6C18 10.7 15.5 11.4 14 12.4Z';
const ARM_L_HI = 'M6.4 14L8.5 84C8.6 86.5 9 88 9.6 88.6L10.6 22C10.7 18 11.4 15.5 12.4 14Z';
const CURL_T = 'M30 14C29 25 41 29 45.5 21.5 48.4 16.6 43.8 12.6 40 15.4 37.6 17.2 39 21 42 20';
const CURL_L = 'M14 30C25 29 29 41 21.5 45.5 16.6 48.4 12.6 43.8 15.4 40 17.2 37.6 21 39 20 42';
const BUD = 'M15 15C27 16 35.5 24 37.5 37.5 24 35.5 16 27 15 15Z';
const BUD_HI = 'M19 19C26 21 31 26 33 33';
const CORNER_ROSETTE = petals(8, 11, 11, 2, 10.5, 3.4);

export const Corner = memo(function Corner({ className = '', bud = true, curl = true }) {
  return (
    <svg className={`ew-orn ew-corner ${className}`} viewBox="0 0 96 96" aria-hidden="true" focusable="false">
      <g transform="translate(1.2 1.6)" className="o-lo">
        <path d={ARM_T} />
        <path d={ARM_L} />
        {bud && <path d={BUD} />}
      </g>
      {curl && (
        <g className="o-curl">
          <path className="o-curl-ink" d={CURL_T} />
          <path className="o-curl-ink" d={CURL_L} />
          <path className="o-curl-mid" d={CURL_T} />
          <path className="o-curl-mid" d={CURL_L} />
        </g>
      )}
      <path className="o-mid o-line" d={ARM_T} />
      <path className="o-mid o-line" d={ARM_L} />
      <path className="o-hi" d={ARM_T_HI} />
      <path className="o-hi" d={ARM_L_HI} />
      {bud && (
        <>
          <path className="o-mid o-line" d={BUD} />
          <path className="o-hi-line" d={BUD_HI} />
        </>
      )}
      <circle className="o-void o-line" cx="11" cy="11" r="9.5" />
      <path className="o-mid o-line o-thin" d={CORNER_ROSETTE} />
      <circle className="o-gem o-line o-thin" cx="11" cy="11" r="3" />
    </svg>
  );
});

const CREST = {
  dome: 'M38 42C38 26 50 20.5 60 8 70 20.5 82 26 82 42Z',
  domeHi: 'M43 40C44 28 52 23.5 58.5 13.5 55 22 48 28 46.5 40Z',
  niche: 'M46 42C46 31 54 27 60 18 66 27 74 31 74 42Z',
  bud: petals(5, 60, 10, 1, 9, 3.2, -72),
  scrollL: 'M38 38C28 39 20 34 22.5 27.5 24.5 22.5 31 23.5 30.5 28 30.2 30.5 27.5 31 26.5 29.5',
  scrollR: 'M82 38C92 39 100 34 97.5 27.5 95.5 22.5 89 23.5 89.5 28 89.8 30.5 92.5 31 93.5 29.5',
  base: 'M16 41.5H104C106 41.5 107 42.5 107 44H13C13 42.5 14 41.5 16 41.5Z',
};
const BEADS = Array.from({ length: 11 }, (_, i) => 20 + i * 8);

export const Crest = memo(function Crest({ className = '', gem = true }) {
  return (
    <svg className={`ew-orn ew-crest ${className}`} viewBox="0 0 120 46" aria-hidden="true" focusable="false">
      <g className="o-curl">
        <path className="o-curl-ink" d={CREST.scrollL} />
        <path className="o-curl-ink" d={CREST.scrollR} />
        <path className="o-curl-mid" d={CREST.scrollL} />
        <path className="o-curl-mid" d={CREST.scrollR} />
      </g>
      <path className="o-lo" d={CREST.dome} transform="translate(1.2 1.4)" />
      <path className="o-mid o-line" d={CREST.dome} />
      <path className="o-hi" d={CREST.domeHi} />
      <path className="o-void o-line o-thin" d={CREST.niche} />
      {gem && (
        <>
          <path className="o-gem o-line o-thin" d="M60 26 65 32.5 60 39 55 32.5Z" />
          <path className="o-hi" d="M58.6 29 60 27.4 61.2 29 60 30.6Z" />
        </>
      )}
      <path className="o-mid o-line o-thin" d={CREST.bud} />
      <path className="o-mid o-line" d={CREST.base} />
      {BEADS.map((x) => (
        <circle key={x} className="o-hi o-line o-thin" cx={x} cy="44.6" r="1.6" />
      ))}
    </svg>
  );
});

const FLOURISH = {
  diamond: 'M80 1.5 91 12 80 22.5 69 12Z',
  inner: 'M80 6 86 12 80 18 74 12Z',
  curlL: 'M69 12C60 12 57 5 50 6.5 44.5 7.6 45 14.5 50.5 14 53.4 13.7 53.6 10.5 51.5 10',
  curlR: 'M91 12C100 12 103 5 110 6.5 115.5 7.6 115 14.5 109.5 14 106.6 13.7 106.4 10.5 108.5 10',
  leafL: 'M69 12C62 17 54 19 44 18 52 15 60 13 69 12Z',
  leafR: 'M91 12C98 17 106 19 116 18 108 15 100 13 91 12Z',
};

export const Flourish = memo(function Flourish({ className = '' }) {
  return (
    <svg className={`ew-orn ew-flourish ${className}`} viewBox="40 0 80 24" aria-hidden="true" focusable="false">
      <path className="o-lo o-line o-thin" d={FLOURISH.leafL} />
      <path className="o-lo o-line o-thin" d={FLOURISH.leafR} />
      <g className="o-curl o-curl-thin">
        <path className="o-curl-ink" d={FLOURISH.curlL} />
        <path className="o-curl-ink" d={FLOURISH.curlR} />
        <path className="o-curl-mid" d={FLOURISH.curlL} />
        <path className="o-curl-mid" d={FLOURISH.curlR} />
      </g>
      <path className="o-mid o-line" d={FLOURISH.diamond} />
      <path className="o-gem o-line o-thin" d={FLOURISH.inner} />
      <path className="o-hi" d="M78.4 8.6 80 7 81.4 8.4 80 10Z" />
    </svg>
  );
});

// a cusped arch band across a 200 x 64 box: five lobes rising to a pointed crown
const TORANA =
  'M8 64V44C8 36 14 31 21 31.5 23 24 30 19.5 38 20.5 41 12 50 7.5 60 9 68 6 78 4 88 2.5L100 0 112 2.5C122 4 132 6 140 9 150 7.5 159 12 162 20.5 170 19.5 177 24 179 31.5 186 31 192 36 192 44V64';
export const Torana = memo(function Torana({ className = '' }) {
  return (
    <svg
      className={`ew-orn ew-torana ${className}`}
      viewBox="0 -10 200 76"
      preserveAspectRatio="xMidYMin meet"
      aria-hidden="true"
      focusable="false"
    >
      <path className="o-band-ink" d={TORANA} />
      <path className="o-band-mid" d={TORANA} />
      <path className="o-band-hi" d={TORANA} />
      {[
        [21, 31.5],
        [38, 20.5],
        [60, 9],
        [140, 9],
        [162, 20.5],
        [179, 31.5],
      ].map(([x, y]) => (
        <circle key={x} className="o-hi o-line o-thin" cx={x} cy={y} r="2.6" />
      ))}
      <path className="o-mid o-line o-thin" d={petals(5, 100, -1, 1, 9, 3, -72)} />
    </svg>
  );
});

export const Bell = memo(function Bell({ className = '' }) {
  return (
    <svg className={`ew-orn ew-bell ${className}`} viewBox="0 0 24 32" aria-hidden="true" focusable="false">
      <path className="o-curl-ink" d="M12 1.5C9 1.5 9 6 12 6 15 6 15 1.5 12 1.5Z" />
      <path
        className="o-mid o-line"
        d="M12 5.5C6.5 5.5 5.5 10 5 17 4.6 21 3 23 1.6 24.4H22.4C21 23 19.4 21 19 17 18.5 10 17.5 5.5 12 5.5Z"
      />
      <path className="o-hi" d="M9 9C7.6 11 7.4 14 7.2 18 7.1 19.6 6.6 21 6 22 8.4 19 8.4 13 9 9Z" />
      <path className="o-lo o-line" d="M1.6 24.4H22.4L21.4 26.6H2.6Z" />
      <circle className="o-mid o-line" cx="12" cy="28.6" r="2.4" />
    </svg>
  );
});

export const Lotus = memo(function Lotus({ className = '' }) {
  return (
    <svg className={`ew-orn ew-lotus ${className}`} viewBox="0 0 24 20" aria-hidden="true" focusable="false">
      <path className="o-mid o-line o-thin" d="M12 18C5 18 1.5 14 1 9.5 5.5 10 9.5 13 12 18 14.5 13 18.5 10 23 9.5 22.5 14 19 18 12 18Z" />
      <path className="o-hi o-line o-thin" d="M12 17C8.6 13 8.6 6.5 12 1.5 15.4 6.5 15.4 13 12 17Z" />
      <path className="o-lo" d="M12 15.5C10.4 12.5 10.6 8 12 5 11.6 9 11.6 12 12 15.5Z" />
    </svg>
  );
});

const SEAL_BEADS = Array.from({ length: 28 }, (_, i) => rot(50, 5.5, (360 / 28) * i, 50, 50));

export const Seal = memo(function Seal({ word = 'यम', className = '', children = null }) {
  return (
    <svg className={`ew-orn ew-seal ${className}`} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle className="o-lo" cx="51" cy="51.6" r="47" />
      <circle className="o-mid o-line" cx="50" cy="50" r="47" />
      {SEAL_BEADS.map(([x, y], i) => (
        <circle key={i} className="o-hi o-line o-thin" cx={x} cy={y} r="2.3" />
      ))}
      <circle className="o-void o-line" cx="50" cy="50" r="38" />
      <path className="o-mid o-line o-thin" d={petals(12, 50, 50, 30, 37, 3.4)} />
      {children || (
        <text
          className={`ew-seal-word ${String(word).length > 2 ? 'is-long' : ''}`}
          x="50"
          y="52"
          textAnchor="middle"
          dominantBaseline="central"
          {...(String(word).length > 2 ? { textLength: 50, lengthAdjust: 'spacingAndGlyphs' } : {})}
        >
          {word}
        </text>
      )}
    </svg>
  );
});

const RAYS = Array.from({ length: 24 }, (_, i) => {
  const long = i % 2 === 0;
  const a = (360 / 24) * i;
  const [x0, y0] = rot(50, 50 - 16, a, 50, 50);
  const [x1, y1] = rot(50 - (long ? 2.6 : 1.8), 50 - (long ? 50 : 40), a, 50, 50);
  const [x2, y2] = rot(50 + (long ? 2.6 : 1.8), 50 - (long ? 50 : 40), a, 50, 50);
  return `M${x0} ${y0}L${x1} ${y1}L${x2} ${y2}Z`;
}).join('');

export const Rays = memo(function Rays({ className = '' }) {
  return (
    <svg className={`ew-orn ew-rays ${className}`} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <path className="o-ray" d={RAYS} />
    </svg>
  );
});
