// Input as actions (lead). Keyboard, mouse, gamepad and touch all feed the same action set; gameplay reads only
// `input.actions`, refreshed once per fixed step by `input.sample(ctx)`. See ARCHITECTURE.md "Input".
import { INPUT_BUFFER_S, STEP, screenToWorldDir } from './config.js';

export const PRESS_ACTIONS = ['strike', 'dash', 'cast', 'interact', 'pause'];

const KEYMAP = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyJ: 'strike', Space: 'dash', KeyK: 'cast', ShiftLeft: 'special', ShiftRight: 'special', KeyL: 'special',
  KeyE: 'interact', Escape: 'pause', KeyP: 'pause', Enter: 'interact',
};
// standard gamepad mapping: 0 A/Cross, 1 B/Circle, 2 X/Square, 3 Y/Triangle, 7 RT, 9 Start
const PADMAP = { 0: 'dash', 1: 'interact', 2: 'strike', 3: 'special', 7: 'cast', 9: 'pause' };
const DEAD = 0.18;
const moveW = { x: 0, z: 0 };
const aimW = { x: 0, z: 0 };

/** Pure: a stick or key vector clamped to the unit disc (diagonals are not faster), with a dead zone. */
export function normaliseMove(x, z, dead = DEAD) {
  const len = Math.hypot(x, z);
  if (len === 0 || len < dead) return { x: 0, z: 0 };
  const k = len > 1 ? 1 / len : (len - dead) / (1 - dead) / len;
  return { x: x * k, z: z * k };
}

export function createInput({ target = typeof window !== 'undefined' ? window : null, canvas = null } = {}) {
  const held = new Set(); // keyboard / touch / pad names currently down
  const queued = new Map(); // press name -> seconds left in the buffer
  const touchStick = { x: 0, z: 0 };
  const mouse = { sx: 0, sy: 0, active: false, moved: 0 };
  let padPrev = [];
  let padAim = null;
  let specialWas = false;
  let enabled = true;

  const actions = {
    moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, aiming: false,
    strike: false, dash: false, cast: false, interact: false, pause: false, special: false, specialReleased: false,
  };

  const press = (name) => {
    if (PRESS_ACTIONS.includes(name)) queued.set(name, INPUT_BUFFER_S + STEP);
    held.add(name);
  };
  const release = (name) => held.delete(name);

  const onKeyDown = (e) => {
    const name = KEYMAP[e.code];
    if (!name) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (!e.repeat) press(name);
    else held.add(name);
  };
  const onKeyUp = (e) => {
    const name = KEYMAP[e.code];
    if (name) release(name);
  };
  const onMouseMove = (e) => {
    mouse.sx = e.clientX;
    mouse.sy = e.clientY;
    mouse.active = true;
    mouse.moved = 2.5; // seconds the mouse keeps the aim after it stops moving
  };
  const onMouseDown = (e) => {
    if (e.target !== canvas) return;
    if (e.button === 0) press('strike');
    if (e.button === 2) press('cast');
  };
  const onMouseUp = (e) => {
    if (e.button === 0) release('strike');
    if (e.button === 2) release('cast');
  };
  const onContext = (e) => {
    if (e.target === canvas) e.preventDefault();
  };
  const onBlur = () => {
    held.clear();
    queued.clear();
  };

  if (target) {
    target.addEventListener('keydown', onKeyDown);
    target.addEventListener('keyup', onKeyUp);
    target.addEventListener('mousemove', onMouseMove);
    target.addEventListener('mousedown', onMouseDown);
    target.addEventListener('mouseup', onMouseUp);
    target.addEventListener('contextmenu', onContext);
    target.addEventListener('blur', onBlur);
  }

  function readPad() {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads && [...pads].find((p) => p && p.connected);
    if (!pad) {
      padAim = null;
      return { x: 0, z: 0 };
    }
    pad.buttons.forEach((b, i) => {
      const name = PADMAP[i];
      if (!name) return;
      const down = b.pressed || b.value > 0.5;
      if (down && !padPrev[i]) press(name);
      if (!down && padPrev[i]) release(name);
      padPrev[i] = down;
    });
    const rx = pad.axes[2] || 0;
    const rz = pad.axes[3] || 0;
    padAim = Math.hypot(rx, rz) > 0.35 ? { x: rx, z: rz } : null;
    return { x: pad.axes[0] || 0, z: pad.axes[1] || 0 };
  }

  /** Refresh `actions` for one fixed step. `ctx` gives the player position and the view (mouse -> ground). */
  function sample(ctx, dt = STEP) {
    const pad = readPad();
    for (const k of PRESS_ACTIONS) actions[k] = false;
    actions.specialReleased = false;
    if (!enabled || ctx?.state?.menu) {
      actions.moveX = actions.moveZ = 0;
      actions.special = false;
      specialWas = false;
      // pause still works while a menu is open, so Esc can close it; every other press made in a menu is dropped,
      // so a click or E used inside a menu never fires as an attack or interaction once the menu closes
      if (queued.has('pause')) actions.pause = true;
      queued.clear();
      return actions;
    }
    let kx = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
    let kz = (held.has('down') ? 1 : 0) - (held.has('up') ? 1 : 0);
    if (kx === 0 && kz === 0) {
      kx = touchStick.x || pad.x;
      kz = touchStick.z || pad.z;
    }
    // keys, sticks and the touch stick are screen-relative: up walks toward the top of the screen (the isometric view is turned 45 degrees)
    const ms = normaliseMove(kx, kz, kx === Math.trunc(kx) && kz === Math.trunc(kz) ? 0 : DEAD);
    const m = screenToWorldDir(ms.x, ms.z, moveW);
    actions.moveX = m.x;
    actions.moveZ = m.z;

    // aim: right stick > mouse (while recently moved) > move direction
    const p = ctx?.sim?.state?.player;
    mouse.moved = Math.max(0, mouse.moved - dt);
    actions.aiming = false;
    let ax = 0;
    let az = 0;
    if (padAim) {
      screenToWorldDir(padAim.x, padAim.z, aimW);
      ax = aimW.x;
      az = aimW.z;
      actions.aiming = true;
    } else if (mouse.active && mouse.moved > 0 && p && ctx?.view?.screenToGround) {
      const g = ctx.view.screenToGround(mouse.sx, mouse.sy);
      if (g) {
        ax = g.x - p.x;
        az = g.z - p.z;
        actions.aiming = true;
      }
    }
    if (!actions.aiming) {
      ax = m.x;
      az = m.z;
    }
    const al = Math.hypot(ax, az);
    actions.aimX = al > 1e-4 ? ax / al : 0;
    actions.aimZ = al > 1e-4 ? az / al : 0;

    // buffered presses: delivered for one step (the sim buffers combat presses itself); held over hitstop until they expire
    const busy = (ctx?.sim?.state?.hitstop || 0) > 0;
    for (const [name, left] of queued) {
      actions[name] = true;
      if (!busy) queued.delete(name);
      else if (left - dt <= 0) queued.delete(name);
      else queued.set(name, left - dt);
    }
    const sp = held.has('special');
    actions.special = sp;
    actions.specialReleased = specialWas && !sp;
    specialWas = sp;
    return actions;
  }

  return {
    actions,
    sample,
    press,
    release,
    held: (name) => held.has(name),
    /** Forget every held key and buffered press (the UI calls it when a menu closes or the run starts). */
    flush() {
      held.clear();
      queued.clear();
      touchStick.x = touchStick.z = 0;
    },
    setTouchStick(x, z) {
      touchStick.x = x;
      touchStick.z = z;
    },
    setEnabled(on) {
      enabled = !!on;
      if (!on) {
        held.clear();
        queued.clear();
      }
    },
    dispose() {
      if (!target) return;
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('mousemove', onMouseMove);
      target.removeEventListener('mousedown', onMouseDown);
      target.removeEventListener('mouseup', onMouseUp);
      target.removeEventListener('contextmenu', onContext);
      target.removeEventListener('blur', onBlur);
    },
  };
}
