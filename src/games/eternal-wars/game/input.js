// Input as actions (lead; controls: COMBAT). Keyboard, mouse, gamepad and touch all feed the same action set; gameplay reads only
// `input.actions`, refreshed once per fixed step by `input.sample(ctx)`. See ARCHITECTURE.md "Input".
import { INPUT_BUFFER_S, STEP, screenToWorldDir } from './config.js';

/** Actions that are presses (true for one step); `special` is also a hold (actions.special) and its press is actions.specialPress. */
export const PRESS_ACTIONS = ['strike', 'dash', 'cast', 'special', 'interact', 'pause'];

/**
 * The controls, for the game AND for the UI's glyphs (one table: the key map below is built from it). Per action: keys (KeyboardEvent
 * .code, the first is the one to show; `glyph` is its short label), mouse (MouseEvent.button), pad (standard-mapping button index) with
 * the face names per pad family. The reference's layout: left click strike, right click special, Space / Shift dash, Q cast.
 */
export const BINDINGS = Object.freeze({
  move: Object.freeze({ label: 'Move', keys: Object.freeze(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']), glyph: 'WASD', pad: Object.freeze({ stick: 'left', xbox: 'LS', ps: 'L3' }) }),
  aim: Object.freeze({ label: 'Aim', glyph: 'Mouse', pad: Object.freeze({ stick: 'right', xbox: 'RS', ps: 'R3' }) }),
  strike: Object.freeze({ label: 'Strike', mouse: 0, keys: Object.freeze(['KeyJ']), glyph: 'LMB', alt: 'J', pad: Object.freeze({ button: 2, xbox: 'X', ps: 'Square' }) }),
  special: Object.freeze({ label: 'Special', mouse: 2, keys: Object.freeze(['KeyL']), glyph: 'RMB', alt: 'L', hold: true, pad: Object.freeze({ button: 3, xbox: 'Y', ps: 'Triangle' }) }),
  dash: Object.freeze({ label: 'Dash', keys: Object.freeze(['ShiftLeft', 'ShiftRight', 'Space']), glyph: 'Shift', alt: 'Space', pad: Object.freeze({ button: 0, xbox: 'A', ps: 'Cross' }) }),
  cast: Object.freeze({ label: 'Cast', keys: Object.freeze(['KeyQ', 'KeyK']), glyph: 'Q', alt: 'K', pad: Object.freeze({ button: 7, xbox: 'RT', ps: 'R2' }) }),
  interact: Object.freeze({ label: 'Interact', keys: Object.freeze(['KeyE', 'Enter']), glyph: 'E', pad: Object.freeze({ button: 1, xbox: 'B', ps: 'Circle' }) }),
  pause: Object.freeze({ label: 'Pause', keys: Object.freeze(['Escape', 'KeyP']), glyph: 'Esc', pad: Object.freeze({ button: 9, xbox: 'Menu', ps: 'Options' }) }),
});

const MOVE_KEYS = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
const KEYMAP = { ...MOVE_KEYS };
const PADMAP = {};
const MOUSEMAP = {};
for (const [name, b] of Object.entries(BINDINGS)) {
  if (name === 'move' || name === 'aim') continue;
  for (const k of b.keys || []) KEYMAP[k] = name;
  if (b.pad?.button != null) PADMAP[b.pad.button] = name;
  if (b.mouse != null) MOUSEMAP[b.mouse] = name;
}
// keys whose browser default (scrolling, focus moves) must not happen during play
const NO_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
// a click on these is the UI's, never a strike
const UI_TARGETS = 'button, a, input, select, textarea, label, [role="button"], [role="menuitem"], [role="slider"], [data-ew-ui]';
const DEAD = 0.18;
const MOUSE_LOOK_S = 8; // s the cursor keeps leading the camera after the mouse was last moved or clicked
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
  const mouse = { sx: 0, sy: 0, active: false, moved: 0, used: 0 };
  let padPrev = [];
  let padAim = null;
  let specialWas = false;
  let enabled = true;

  const actions = {
    moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, aiming: false,
    // the cursor on the screen for the camera lead: x right, y up, -1..1 from the centre to the edges; looking = a mouse in use or the right stick
    lookX: 0, lookY: 0, looking: false,
    strike: false, dash: false, cast: false, interact: false, pause: false, special: false, specialPress: false, specialReleased: false,
  };

  const press = (name) => {
    if (PRESS_ACTIONS.includes(name)) queued.set(name, INPUT_BUFFER_S + STEP);
    held.add(name);
  };
  const release = (name) => held.delete(name);

  const onKeyDown = (e) => {
    const name = KEYMAP[e.code];
    if (!name) return;
    if (NO_DEFAULT.has(e.code)) e.preventDefault();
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
    mouse.used = MOUSE_LOOK_S;
  };
  // a click on the game: the canvas, or anything over it that is not the UI's own control (the HUD layers pass clicks through)
  const onGame = (e) => e.target === canvas || !(e.target && typeof e.target.closest === 'function' && e.target.closest(UI_TARGETS));
  const onMouseDown = (e) => {
    const name = MOUSEMAP[e.button];
    if (!name || !onGame(e)) return;
    if (e.target === canvas) e.preventDefault(); // no text selection on Shift + click, no drag
    if (typeof e.clientX === 'number') {
      mouse.sx = e.clientX;
      mouse.sy = e.clientY;
      mouse.active = true;
    }
    mouse.moved = 2.5; // a click aims too
    mouse.used = MOUSE_LOOK_S;
    press(name);
  };
  const onMouseUp = (e) => {
    const name = MOUSEMAP[e.button];
    if (name) release(name);
  };
  const onContext = (e) => {
    if (onGame(e)) e.preventDefault();
  };
  const onBlur = () => {
    held.clear();
    queued.clear();
    mouse.used = 0;
  };
  const onMouseOut = (e) => {
    if (!e.relatedTarget) mouse.used = 0; // the cursor left the window: the view settles back on the prince
  };

  if (target) {
    target.addEventListener('keydown', onKeyDown);
    target.addEventListener('keyup', onKeyUp);
    target.addEventListener('mousemove', onMouseMove);
    target.addEventListener('mousedown', onMouseDown);
    target.addEventListener('mouseup', onMouseUp);
    target.addEventListener('contextmenu', onContext);
    target.addEventListener('blur', onBlur);
    target.addEventListener('mouseout', onMouseOut);
  }

  // the game view's rectangle on the page (the canvas, else the window)
  const rect = { x: 0, y: 0, w: 0, h: 0 };
  function viewRect() {
    if (canvas && typeof canvas.getBoundingClientRect === 'function') {
      const b = canvas.getBoundingClientRect();
      rect.x = b.left;
      rect.y = b.top;
      rect.w = b.width;
      rect.h = b.height;
      return rect;
    }
    if (target && typeof target.innerWidth === 'number') {
      rect.x = rect.y = 0;
      rect.w = target.innerWidth;
      rect.h = target.innerHeight;
      return rect;
    }
    return null;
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
    actions.specialPress = false;
    actions.specialReleased = false;
    if (!enabled || ctx?.state?.menu) {
      actions.moveX = actions.moveZ = 0;
      actions.special = false;
      actions.looking = false;
      actions.lookX = actions.lookY = 0;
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

    // the camera lead: the right stick, else the cursor's place on the screen while the mouse is in use (moved or clicked lately)
    mouse.used = Math.max(0, mouse.used - dt);
    actions.looking = false;
    actions.lookX = actions.lookY = 0;
    if (padAim) {
      const pl = Math.hypot(padAim.x, padAim.z);
      const k = Math.min(1, pl) / (pl || 1);
      actions.lookX = padAim.x * k;
      actions.lookY = -padAim.z * k;
      actions.looking = true;
    } else if (mouse.active && mouse.used > 0) {
      const r = viewRect();
      if (r && r.w > 0 && r.h > 0) {
        actions.lookX = Math.max(-1, Math.min(1, ((mouse.sx - r.x) / r.w) * 2 - 1));
        actions.lookY = Math.max(-1, Math.min(1, 1 - ((mouse.sy - r.y) / r.h) * 2));
        actions.looking = true;
      }
    }

    // buffered presses: delivered for one step (the sim buffers combat presses itself, per kind); held over hitstop until they expire
    const busy = (ctx?.sim?.state?.hitstop || 0) > 0;
    for (const [name, left] of queued) {
      if (name === 'special') actions.specialPress = true;
      else actions[name] = true;
      if (!busy) queued.delete(name);
      else if (left - dt <= 0) queued.delete(name);
      else queued.set(name, left - dt);
    }
    // the special is a hold as well: held while its key / button is down, or for the step its press arrives (a click shorter than a step)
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
      target.removeEventListener('mouseout', onMouseOut);
    },
  };
}
