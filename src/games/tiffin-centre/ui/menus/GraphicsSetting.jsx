// The GRAPHICS setting (pause menu and the home screen): Auto / Minimum / Lite / Low / Medium / High, a frame cap (Unlimited / 60 / 30) and a Show FPS switch.
// The tier is chosen when the stall is built, so a change applies the next time the stall is opened (said in words under the picker); the frame cap and the
// fps counter apply at once (a DOM event the running scene listens to: DISPLAY_EVENT). Auto keeps at least 30 fps (docs/people/perf-floor.md).
// Imports ONLY the pure capabilities module, so the 3D engine stays out of the home chunk.
import { useState } from 'react';
import { DISPLAY_EVENT, FPS_CAPS, GFX_PREFS, getFpsCapPref, getGfxPref, getShowFps, setFpsCapPref, setGfxPref, setShowFps } from '../../scene/capabilities.js';
import Segmented from './Segmented.jsx';
import './menus.css';

/** Label + one-line note per setting, in picker order (the ids are capabilities.GFX_PREFS). */
export const GFX_OPTIONS = [
  { id: 'auto', label: 'Auto', hint: 'Keeps at least 30 fps, the best look this device can hold', note: 'Auto keeps at least 30 fps: it lowers the sharpness, then the detail, before the game ever stutters, and shows the best look this device can hold. Start here.' },
  { id: 'min', label: 'Minimum', hint: 'The plainest look at a lower sharpness, for very old computers', note: 'Minimum: the plainest look at a lower sharpness. For very old laptops and computers without a graphics chip.' },
  { id: 'lite', label: 'Lite', hint: 'A plain look for weak laptops and phones', note: 'Lite: a plain look with simple light, for weak laptops and the weakest phones.' },
  { id: 'low', label: 'Low', hint: 'Simple lighting, smooth on most phones', note: 'Low: simple lighting, no glow. Smooth on most phones.' },
  { id: 'medium', label: 'Medium', hint: 'Lighting and glow at a lower cost', note: 'Medium: lights, shadows and glow at a lower cost. A good laptop or newer phone.' },
  { id: 'high', label: 'High', hint: 'Full lighting, shadows and glow', note: 'High: full lighting, shadows and glow. Needs a strong graphics card.' },
];

/** The frame cap picker: 0 = unlimited. */
export const CAP_OPTIONS = [
  { id: 0, label: 'Unlimited', hint: 'As many frames as the device can draw' },
  { id: 60, label: '60', hint: 'At most 60 frames a second' },
  { id: 30, label: '30', hint: 'At most 30 frames a second: saves battery' },
];
export const CAP_NOTE = 'Frame cap: 30 saves battery and keeps a laptop cooler; Unlimited is the smoothest.';

const WORD = { high: 'High', medium: 'Medium', low: 'Low', lite: 'Lite', min: 'Minimum' };

/** Tell a running stall that the frame cap or the fps counter changed (it applies them at once). Never throws. */
export function announceDisplay(detail) {
  try {
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent(DISPLAY_EVENT, { detail }));
  } catch {
    /* no running stall to tell */
  }
}

/**
 * What the picker says about the tier the stall is running at (or null when nothing is known): `info` is `scene.getTierInfo()` =
 * { tier, start, pref, auto, ... }. Words only the facts that exist; the scaler may have stepped down from the starting tier.
 */
export function tierNote(info) {
  const t = info && WORD[info.tier];
  if (!t) return null;
  const start = info.start && info.start !== info.tier ? WORD[info.start] : null;
  const how = info.pref && info.pref !== 'auto' ? 'your choice' : 'picked by Auto';
  return start ? `Running at ${t} now (started at ${start}, stepped down to keep it smooth).` : `Running at ${t} now (${how}).`;
}

/**
 * What to tell the player when the picked setting is not what the running stall was built with (or null when they agree / nothing is known).
 * `info` is scene.getTierInfo(); `pref` the setting just picked; `canApply` is true when an "Apply now" button is offered. Honest in both directions:
 * the running tier is named, and so is when the pick takes effect.
 */
export function pendingNote(info, pref, canApply = false) {
  const running = info && WORD[info.tier];
  if (!running || !info.pref || info.pref === pref) return null;
  const picked = pref === 'auto' ? 'Auto' : WORD[pref] || pref;
  const when = canApply ? 'Press Apply now to rebuild the picture at once (the shift stays paused), or it starts the next time you open the stall.' : 'It starts the next time you open the stall.';
  return `You picked ${picked}, but the stall is still running at ${running}. ${when}`;
}

/** The note shown for the selected setting. */
export const gfxNote = (pref) => (GFX_OPTIONS.find((o) => o.id === pref) || GFX_OPTIONS[0]).note;

/** The hint that the choice is not instant. */
export const GFX_APPLY_HINT = 'Applies the next time you open the stall.';

function readInfo(tierInfo) {
  try {
    const v = typeof tierInfo === 'function' ? tierInfo() : tierInfo;
    if (v) return v;
    // the glue publishes the live scene for the console and screenshots; reading it here needs no import of the scene module
    return (typeof window !== 'undefined' && window.__tiffin?.scene?.getTierInfo?.()) || null;
  } catch {
    return null;
  }
}

/**
 * Props: { tierInfo? (object, or a function returning scene.getTierInfo()), idPrefix?, onApply? }. Saved on this device (localStorage via setGfxPref).
 * `onApply` (the pause menu passes it) rebuilds the picture at the picked tier right now; without it the choice starts the next time the stall opens.
 */
export default function GraphicsSetting({ tierInfo = null, idPrefix = 'tc-gfx', onApply = null }) {
  const [pref, setPref] = useState(() => getGfxPref());
  const [cap, setCap] = useState(() => getFpsCapPref());
  const [showFps, setShow] = useState(() => getShowFps());
  const info = readInfo(tierInfo);
  const now = tierNote(info);
  const pending = pendingNote(info, pref, typeof onApply === 'function');
  return (
    <div className="tc-menu-gfx" data-gfx={pref}>
      <p className="tc-menu-set__h" id={`${idPrefix}-h`}>Graphics</p>
      <Segmented
        wrap
        label="Graphics"
        options={GFX_OPTIONS.filter((o) => GFX_PREFS.includes(o.id))}
        value={pref}
        onChange={(v) => setPref(setGfxPref(v))}
      />
      <p className="tc-menu-set__small" id={`${idPrefix}-note`} aria-live="polite">{gfxNote(pref)}</p>
      {now && <p className="tc-menu-set__small tc-menu-gfx__now">{now}</p>}
      {pending ? (
        <>
          <p className="tc-menu-set__small tc-menu-gfx__apply" role="status">{pending}</p>
          {typeof onApply === 'function' && (
            <button type="button" className="tc-menu-btn tc-menu-btn--sm tc-menu-btn--plank" onClick={() => onApply(pref)}>
              Apply now
            </button>
          )}
        </>
      ) : (
        <p className="tc-menu-set__small tc-menu-gfx__apply">{GFX_APPLY_HINT}</p>
      )}
      <p className="tc-menu-set__h" id={`${idPrefix}-cap-h`}>Frame cap</p>
      <Segmented
        label="Frame cap"
        options={CAP_OPTIONS.filter((o) => FPS_CAPS.includes(o.id))}
        value={cap}
        onChange={(v) => {
          const n = setFpsCapPref(v);
          setCap(n);
          announceDisplay({ fpsCap: n });
        }}
      />
      <p className="tc-menu-set__small">{CAP_NOTE}</p>
      <button
        type="button"
        className="tc-menu-btn tc-menu-btn--sm"
        role="switch"
        aria-checked={showFps}
        onClick={() => {
          const v = setShowFps(!showFps);
          setShow(v);
          announceDisplay({ showFps: v });
        }}
      >
        Show FPS: {showFps ? 'on' : 'off'}
      </button>
    </div>
  );
}
