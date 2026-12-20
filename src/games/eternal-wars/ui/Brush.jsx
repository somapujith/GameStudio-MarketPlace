// Brush-stroke shapes for the Eternal Wars UI (UI agent): ragged painted panels, the health stroke, underlines. Flat SVG, no filters
// (static, cheap to rasterise), no glow. Paths are generated once from a seed, so every panel has the same hand-made edge every frame.
import { memo, useId } from 'react';

const f = (n) => Math.round(n * 10) / 10;
const rng = (seed) => {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

/** A ragged rectangle in a W x H box: the edge wanders by `amp`, a point every `step`. */
export function raggedPath(seed, W = 400, H = 200, amp = 4, step = 14) {
  const r = rng(seed);
  const pts = [];
  for (let x = 0; x < W; x += step) pts.push([x + (r() - 0.5) * step * 0.5, amp * r()]);
  for (let y = 0; y < H; y += step) pts.push([W - amp * r(), y + (r() - 0.5) * step * 0.4]);
  for (let x = W; x > 0; x -= step) pts.push([x + (r() - 0.5) * step * 0.5, H - amp * r()]);
  for (let y = H; y > 0; y -= step) pts.push([amp * r(), y + (r() - 0.5) * step * 0.4]);
  return `M${pts.map(([x, y]) => `${f(Math.min(W, Math.max(0, x)))} ${f(Math.min(H, Math.max(0, y)))}`).join('L')}Z`;
}

const PANELS = [raggedPath(11), raggedPath(23, 400, 200, 5, 12), raggedPath(37, 400, 200, 3.5, 16), raggedPath(51, 400, 200, 6, 10)];

/**
 * A painted panel behind its parent's content (the parent needs position: relative). tone: CSS colour of the paint;
 * edge: the darker under-stroke peeking out (off when null).
 */
export const InkPanel = memo(function InkPanel({ variant = 0, tone = 'var(--ew-panel)', edge = 'var(--ew-panel-edge)', className = '' }) {
  const d = PANELS[variant % PANELS.length];
  return (
    <svg className={`ew-inkpanel ${className}`} viewBox="0 0 400 200" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {edge && <path d={d} fill={edge} transform="translate(3 4)" />}
      <path d={d} fill={tone} />
    </svg>
  );
});

/** The health stroke (viewBox 0 0 400 44): round at the left, bristles at the right. */
export const HEALTH_STROKE =
  'M10 12C60 6 140 9 220 8C290 7 340 6 372 9L392 7L381 14L398 17L383 21L395 27L379 30L389 37L356 37C300 39 220 38 140 39C90 40 40 41 12 37C4 32 4 18 10 12Z';

/** A short brush underline (viewBox 0 0 300 30) for titles and name plates. */
export const UNDERLINE = 'M6 16C40 8 120 7 200 9C240 10 270 8 292 6L286 13L298 16L284 19L290 25C230 24 150 23 90 24C50 25 20 26 8 23C2 21 2 18 6 16Z';

/** A fat brush stroke (viewBox 0 0 300 30) to sit text on: toasts. */
export const STROKE = 'M8 5C60 1 160 2 240 3C270 3 288 2 296 5L290 11L299 15L291 20L297 27C240 29 150 28 80 29C40 29 15 30 6 26C1 21 1 11 8 5Z';

export const BrushStroke = memo(function BrushStroke({ color = '#120e24e8', className = '' }) {
  return (
    <svg className={`ew-stroke ${className}`} viewBox="0 0 300 30" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={STROKE} fill={color} />
    </svg>
  );
});

export const BrushUnderline = memo(function BrushUnderline({ color = 'var(--ew-coral)', className = '' }) {
  return (
    <svg className={`ew-underline ${className}`} viewBox="0 0 300 30" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={UNDERLINE} fill={color} />
    </svg>
  );
});

/** A brush-stroke clip id helper for SVGs that need a unique id per instance. */
export const useSvgId = (prefix) => `${prefix}${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
