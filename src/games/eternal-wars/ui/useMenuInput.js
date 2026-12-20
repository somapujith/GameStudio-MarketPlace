// Keyboard + gamepad + mouse navigation for one open menu (UI agent).
//   arrows / WASD / d-pad / left stick: move the focus spatially between the menu's buttons (layout.js nextFocus)
//   Enter / Space on a focused button: the browser clicks it;  gamepad A: clicks the focused button
//   Esc / P / gamepad Start: the core turns them into `menu:back {name}` (Game.js); gamepad B: the same here   -> onBack()
//   mouse hover focuses (one highlight for every device). Sounds go out as ui:sound {id} (kit/sound.js): open / close with the menu,
//   hover when the focus moves, confirm on a button press (a button's data-sound overrides: 'back', 'error', 'none'), back on Esc / B
// The gamepad is polled in this hook's own requestAnimationFrame; buttons already down when the menu opens are ignored until released.
import { useContext, useEffect, useRef } from 'react';
import { MenuLeaving } from './menuExit.js';
import { nextFocus } from './layout.js';
import { setDevice } from './device.js';
import { uiSound } from './kit/sound.js';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [data-nav]:not([disabled])';
const KEY_DIRS = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
};
const PAD_DIRS = { 12: 'up', 13: 'down', 14: 'left', 15: 'right' };

export function focusables(root) {
  if (!root) return [];
  return [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
}

/**
 * Mark `el` as the menu's current item (data-cur), clearing the mark elsewhere in `root`. The styles key on it as well as :focus,
 * because :focus does not match while the window itself has no focus (the menu still has to show where you are).
 */
export function markCurrent(root, el) {
  if (!root || !el) return;
  for (const o of root.querySelectorAll('[data-cur]')) if (o !== el) o.removeAttribute('data-cur');
  el.setAttribute('data-cur', '');
}

/** Move the focus inside `root` toward `dir`. Returns the newly focused element (or null). */
export function moveFocus(root, dir) {
  const list = focusables(root);
  if (!list.length) return null;
  const from = list.indexOf(document.activeElement);
  const rects = list.map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  const i = nextFocus(rects, from, dir);
  const el = list[i];
  if (el && el !== document.activeElement) el.focus({ preventScroll: false });
  if (el) markCurrent(root, el);
  return el || null;
}

export function focusInitial(root) {
  if (!root) return;
  const el = root.querySelector('[data-autofocus]:not([disabled])') || focusables(root)[0];
  el?.focus({ preventScroll: true });
  markCurrent(root, el);
}

const uiId = (el) => el?.getAttribute?.('data-ui') || el?.getAttribute?.('aria-label') || (el?.textContent || '').trim().slice(0, 40);

/**
 * opts: { game, menu (name for menu:back), rootRef, active = true, onBack?, onKey?(e) -> true when handled, onPad?(button) -> true when
 * handled, nav = true (arrows / d-pad move the focus; the first button is focused on open), onMove?(el) after a keyboard / pad move
 * (focus events do not fire while the window itself is unfocused, so a menu that follows the focus also listens here) }
 */
export function useMenuInput({ game, menu, rootRef, active: activeProp = true, onBack, onKey, onPad, onMove, nav = true }) {
  const leaving = useContext(MenuLeaving);
  const active = activeProp && !leaving;
  const cb = useRef({});
  cb.current = { onBack, onKey, onPad, onMove };

  useEffect(() => {
    if (!active || !game) return undefined;
    const root = rootRef.current;
    const ctx = game.ctx;
    uiSound(ctx, 'open', { menu });
    const back = () => {
      uiSound(ctx, 'back', { menu });
      cb.current.onBack?.();
    };
    const raf0 = requestAnimationFrame(() => {
      if (nav && !root?.contains(document.activeElement)) focusInitial(root);
    });

    const onKeyDown = (e) => {
      if (e.defaultPrevented) return;
      if (cb.current.onKey?.(e)) {
        e.preventDefault();
        return;
      }
      if (!nav) return;
      const dir = KEY_DIRS[e.code];
      if (dir) {
        const t = e.target;
        // a focused slider keeps left / right for its value
        if (t?.type === 'range' && (dir === 'left' || dir === 'right') && e.code.startsWith('Arrow')) return;
        e.preventDefault();
        const before = document.activeElement;
        const el = moveFocus(root, dir);
        if (el && el !== before) uiSound(ctx, 'hover', { menu });
        if (el) cb.current.onMove?.(el);
        return;
      }
      if ((e.code === 'Enter' || e.code === 'Space') && !root?.contains(document.activeElement)) {
        e.preventDefault();
        focusInitial(root);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const offBack = ctx.on?.('menu:back', (d) => {
      if (!menu || d?.name === menu) back();
    });

    // hover = focus, and the audio hooks
    let hovered = null;
    const onOver = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      const el = e.target.closest?.(FOCUSABLE);
      if (!el || !root.contains(el) || el === hovered) return;
      hovered = el;
      if (el.type !== 'range') el.focus({ preventScroll: true });
      markCurrent(root, el);
      uiSound(ctx, 'hover', { el: uiId(el), menu });
    };
    const onClick = (e) => {
      const el = e.target.closest?.('button');
      if (!el || !root.contains(el)) return;
      const s = el.getAttribute('data-sound');
      if (s !== 'none') uiSound(ctx, s || 'confirm', { el: uiId(el), menu });
    };
    const onFocusIn = (e) => {
      const el = e.target.closest?.(FOCUSABLE);
      if (el && root.contains(el)) markCurrent(root, el);
    };
    root?.addEventListener('focusin', onFocusIn);
    root?.addEventListener('pointerover', onOver);
    root?.addEventListener('click', onClick);

    // gamepad
    let raf = 0;
    let prev = null;
    let held = { dir: null, next: 0 };
    const readPad = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      return pads && [...pads].find((p) => p && p.connected);
    };
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      const pad = readPad();
      if (!pad) {
        prev = null;
        return;
      }
      const down = pad.buttons.map((b) => !!(b && (b.pressed || b.value > 0.5)));
      if (!prev) {
        prev = down; // buttons held while the menu opened do not count
        return;
      }
      const pressed = (i) => down[i] && !prev[i];
      let dir = null;
      for (const [i, d] of Object.entries(PAD_DIRS)) if (down[i]) dir = d;
      const ax = pad.axes[0] || 0;
      const ay = pad.axes[1] || 0;
      if (!dir && Math.hypot(ax, ay) > 0.6) dir = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'right' : 'left') : ay > 0 ? 'down' : 'up';
      if (dir && nav) {
        if (dir !== held.dir || t >= held.next) {
          held = { dir, next: t + (dir !== held.dir ? 380 : 150) };
          setDevice('pad');
          const a = document.activeElement;
          if (a?.type === 'range' && root.contains(a) && (dir === 'left' || dir === 'right')) {
            if (dir === 'right') a.stepUp();
            else a.stepDown();
            a.dispatchEvent(new Event('input', { bubbles: true }));
          } else {
            const before = document.activeElement;
            const el = moveFocus(root, dir);
            if (el && el !== before) uiSound(ctx, 'hover', { menu });
            if (el) cb.current.onMove?.(el);
          }
        }
      } else held = { dir: null, next: 0 };
      for (let i = 0; i < down.length; i++) {
        if (!pressed(i)) continue;
        setDevice('pad');
        if (cb.current.onPad?.(i)) continue;
        if (i === 0) {
          const a = document.activeElement;
          if (a && root.contains(a) && a.type !== 'range') a.click();
          else focusInitial(root);
        } else if (i === 1 && cb.current.onBack) back();
      }
      prev = down;
    };
    raf = requestAnimationFrame(tick);

    return () => {
      uiSound(ctx, 'close', { menu });
      cancelAnimationFrame(raf0);
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      offBack?.();
      root?.removeEventListener('pointerover', onOver);
      root?.removeEventListener('focusin', onFocusIn);
      root?.removeEventListener('click', onClick);
    };
  }, [game, menu, rootRef, active, nav]);
}
