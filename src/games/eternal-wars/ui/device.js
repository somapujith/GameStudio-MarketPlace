// The player's current input device (UI agent): 'kb' (keyboard + mouse), 'pad' (gamepad) or 'touch'. Glyphs in prompts and ability
// icons follow it. One tiny store for the whole UI; watchDevice() is started once by UiRoot.
import { useSyncExternalStore } from 'react';

const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
let device = typeof window !== 'undefined' && coarse() ? 'touch' : 'kb';
const subs = new Set();

export const getDevice = () => device;
export function setDevice(d) {
  if (d === device || !['kb', 'pad', 'touch'].includes(d)) return;
  device = d;
  for (const fn of [...subs]) fn(d);
}
const subscribe = (fn) => {
  subs.add(fn);
  return () => subs.delete(fn);
};
export const useDevice = () => useSyncExternalStore(subscribe, getDevice, () => 'kb');

/** Any pressed button or tilted stick on a connected pad. */
export function padActive(pad) {
  if (!pad) return false;
  if (pad.buttons?.some((b) => b && (b.pressed || b.value > 0.5))) return true;
  return (pad.axes || []).some((a) => Math.abs(a) > 0.5);
}

/** Listen for the device in use; returns a stop function. */
export function watchDevice(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return () => {};
  let mx = null;
  let my = null;
  const onKey = () => setDevice('kb');
  const onMove = (e) => {
    if (e.pointerType && e.pointerType !== 'mouse') return;
    if (mx != null && Math.hypot(e.clientX - mx, e.clientY - my) > 6) setDevice('kb');
    mx = e.clientX;
    my = e.clientY;
  };
  const onDown = (e) => setDevice(e.pointerType === 'touch' || e.pointerType === 'pen' ? 'touch' : 'kb');
  const onTouch = () => setDevice('touch');
  win.addEventListener('keydown', onKey, true);
  win.addEventListener('pointermove', onMove, true);
  win.addEventListener('pointerdown', onDown, true);
  win.addEventListener('touchstart', onTouch, { capture: true, passive: true });
  let raf = 0;
  let last = 0;
  const poll = (t) => {
    raf = win.requestAnimationFrame(poll);
    if (t - last < 200) return; // 5 Hz is plenty to notice a pad
    last = t;
    const pads = win.navigator?.getGamepads ? win.navigator.getGamepads() : [];
    for (const p of pads || []) if (p && p.connected && padActive(p)) return setDevice('pad');
  };
  raf = win.requestAnimationFrame(poll);
  return () => {
    win.cancelAnimationFrame(raf);
    win.removeEventListener('keydown', onKey, true);
    win.removeEventListener('pointermove', onMove, true);
    win.removeEventListener('pointerdown', onDown, true);
    win.removeEventListener('touchstart', onTouch, { capture: true });
  };
}
