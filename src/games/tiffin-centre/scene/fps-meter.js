// The "Show FPS" counter (Settings > Graphics): a tiny label over the canvas, fed by the frame loop. It costs one counter increment a frame and one textContent
// write every half second (no React, no layout of anything else: absolutely positioned, pointer-events off). Below 30 fps the label turns red.
// Pure enough to unit-test with a fake document and clock.

/** "42 fps" from `frames` drawn in `ms`. */
export const fpsText = (frames, ms) => `${ms > 0 ? Math.round((frames * 1000) / ms) : 0} fps`;

// bottom centre, over everything (the HUD is a later sibling with its own z-index, and its takings plate sits at the top centre: a first version up there was hidden
// under it); pointer-events off, so it never takes a tap from the dock under it
const STYLE = 'position:absolute;bottom:2px;left:50%;transform:translateX(-50%);z-index:60;pointer-events:none;padding:1px 6px;border-radius:6px;'
  + 'font:700 12px/1.4 ui-monospace,Consolas,monospace;color:#fff;background:rgba(0,0,0,.6);font-variant-numeric:tabular-nums;';

/**
 * createFpsMeter(parent, { doc, now, periodMs }) -> { frame(), set(on), on, text, dispose() }. `parent` is the canvas's container (it gets the label as its last
 * child while the meter is on). `frame()` is called once per DRAWN frame.
 */
export function createFpsMeter(parent, { doc = typeof document !== 'undefined' ? document : null, now = () => performance.now(), periodMs = 500 } = {}) {
  let el = null;
  let frames = 0;
  let t0 = 0;
  let text = '';
  const remove = () => {
    try {
      el?.remove?.();
    } catch {
      /* already gone */
    }
    el = null;
  };
  return {
    frame() {
      if (!el) return;
      frames++;
      const t = now();
      if (t - t0 < periodMs) return;
      const fps = t > t0 ? (frames * 1000) / (t - t0) : 0;
      text = fpsText(frames, t - t0);
      el.textContent = text;
      el.style.color = fps < 30 ? '#ff6b5e' : '#fff';
      frames = 0;
      t0 = t;
    },
    set(on) {
      if (!on) {
        remove();
        return false;
      }
      if (el || !doc?.createElement || !parent?.appendChild) return !!el;
      el = doc.createElement('div');
      el.className = 'tc-fps';
      el.setAttribute?.('aria-hidden', 'true');
      el.style.cssText = STYLE;
      el.textContent = '-- fps';
      parent.appendChild(el);
      frames = 0;
      t0 = now();
      return true;
    },
    get on() {
      return !!el;
    },
    get text() {
      return text;
    },
    dispose: remove,
  };
}
