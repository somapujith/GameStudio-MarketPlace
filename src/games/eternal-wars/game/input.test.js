import { describe, expect, it, vi } from 'vitest';
import { BINDINGS, PRESS_ACTIONS, createInput, normaliseMove } from './input.js';
import { VIEW_FWD, VIEW_RIGHT, screenToWorldDir } from './config.js';

describe('normaliseMove', () => {
  it('returns zero, never NaN, for no input (with or without a dead zone)', () => {
    expect(normaliseMove(0, 0, 0)).toEqual({ x: 0, z: 0 });
    expect(normaliseMove(0, 0)).toEqual({ x: 0, z: 0 });
  });
  it('keeps diagonals from being faster', () => {
    const m = normaliseMove(1, 1, 0);
    expect(Math.hypot(m.x, m.z)).toBeCloseTo(1, 6);
  });
});

describe('createInput', () => {
  it('samples neutral actions with no input, and flush forgets buffered presses', () => {
    const input = createInput({ target: null });
    const ctx = { state: { menu: null }, sim: { state: { hitstop: 0 } } };
    let a = input.sample(ctx);
    expect(Number.isNaN(a.moveX)).toBe(false);
    expect(a.moveX).toBe(0);
    input.press('strike');
    input.flush();
    a = input.sample(ctx);
    expect(a.strike).toBe(false);
  });
  it('drops presses made while a menu is open', () => {
    const input = createInput({ target: null });
    const ctx = { state: { menu: 'dialogue' }, sim: { state: { hitstop: 0 } } };
    input.press('interact');
    input.sample(ctx);
    ctx.state.menu = null;
    expect(input.sample(ctx).interact).toBe(false);
  });
});

describe('screen-relative movement and aim (the view is turned VIEW_YAW)', () => {
  const ctx = (extra = {}) => ({ state: { menu: null }, sim: { state: { hitstop: 0, player: { x: 0, z: 0 } } }, ...extra });
  const close = (a, b) => {
    expect(a.x).toBeCloseTo(b.x, 9);
    expect(a.z).toBeCloseTo(b.z, 9);
  };
  const move = (a) => ({ x: a.moveX, z: a.moveZ });

  it('W walks toward the top of the screen (VIEW_FWD), S toward the bottom, D right (VIEW_RIGHT), A left', () => {
    const input = createInput({ target: null });
    for (const [key, want] of [['up', VIEW_FWD], ['down', { x: -VIEW_FWD.x, z: -VIEW_FWD.z }], ['right', VIEW_RIGHT], ['left', { x: -VIEW_RIGHT.x, z: -VIEW_RIGHT.z }]]) {
      input.press(key);
      close(move(input.sample(ctx())), want);
      input.release(key);
    }
  });

  it('W+D walks up-right on screen at full speed, not faster (with the 45-degree view that is world -z)', () => {
    const input = createInput({ target: null });
    input.press('up');
    input.press('right');
    const m = move(input.sample(ctx()));
    expect(Math.hypot(m.x, m.z)).toBeCloseTo(1, 9);
    const s = Math.SQRT1_2;
    close(m, { x: (VIEW_FWD.x + VIEW_RIGHT.x) * s, z: (VIEW_FWD.z + VIEW_RIGHT.z) * s });
    close(m, { x: 0, z: -1 });
  });

  it('turns the touch stick the same way, and the aim follows the move without a mouse or a right stick', () => {
    const input = createInput({ target: null });
    input.setTouchStick(0, -1); // pushed straight up the screen
    const a = input.sample(ctx());
    close(move(a), VIEW_FWD);
    expect(a.aiming).toBe(false);
    close({ x: a.aimX, z: a.aimZ }, VIEW_FWD);
  });

  it('turns the gamepad sticks: left stick right walks VIEW_RIGHT, right stick up aims VIEW_FWD', () => {
    const pad = { connected: true, buttons: [], axes: [1, 0, 0, -1] };
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });
    try {
      const input = createInput({ target: null });
      const a = input.sample(ctx());
      close(move(a), VIEW_RIGHT);
      expect(a.aiming).toBe(true);
      close({ x: a.aimX, z: a.aimZ }, VIEW_FWD);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('aims the mouse at the ground point under the cursor (view.screenToGround), relative to the prince', () => {
    const target = new EventTarget();
    const input = createInput({ target });
    const asked = [];
    const view = { screenToGround: (sx, sy) => (asked.push([sx, sy]), { x: 4, z: -1 }) };
    target.dispatchEvent(Object.assign(new Event('mousemove'), { clientX: 320, clientY: 90 }));
    const a = input.sample(ctx({ view, sim: { state: { hitstop: 0, player: { x: 1, z: 3 } } } }));
    expect(asked.at(-1)).toEqual([320, 90]);
    expect(a.aiming).toBe(true);
    close({ x: a.aimX, z: a.aimZ }, { x: 0.6, z: -0.8 });
    input.dispose();
  });

  it('reports the cursor place on the view for the camera lead (x right, y up, -1..1), only while the mouse is in use', () => {
    const target = new EventTarget();
    const canvas = { getBoundingClientRect: () => ({ left: 100, top: 50, width: 800, height: 400 }) };
    const input = createInput({ target, canvas });
    const c = ctx({ view: { screenToGround: () => ({ x: 0, z: 0 }) }, sim: { state: { hitstop: 0, player: { x: 0, z: 0 } } } });
    let a = input.sample(c);
    expect(a.looking).toBe(false);
    target.dispatchEvent(Object.assign(new Event('mousemove'), { clientX: 900, clientY: 50 })); // the top-right corner
    a = input.sample(c);
    expect(a.looking).toBe(true);
    expect(a.lookX).toBeCloseTo(1, 9);
    expect(a.lookY).toBeCloseTo(1, 9);
    target.dispatchEvent(Object.assign(new Event('mousemove'), { clientX: 500, clientY: 350 })); // the centre, a quarter down
    a = input.sample(c);
    expect(a.lookX).toBeCloseTo(0, 9);
    expect(a.lookY).toBeCloseTo(-0.5, 9);
    for (let i = 0; i < 9 * 60; i++) a = input.sample(c); // 9 s idle: the mouse is no longer leading
    expect(a.looking).toBe(false);
    input.dispose();
  });

  it('screenToWorldDir is a rotation: lengths kept, screen axes onto the view axes', () => {
    close(screenToWorldDir(1, 0), VIEW_RIGHT);
    close(screenToWorldDir(0, -1), VIEW_FWD);
    const d = screenToWorldDir(0.6, 0.8);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(1, 12);
  });
});

describe('the controls (the reference layout: LMB strike, RMB special, Space / Shift dash, Q cast, E interact, Esc pause)', () => {
  const ctx = () => ({ state: { menu: null }, sim: { state: { hitstop: 0, player: { x: 0, z: 0 } } } });
  // a window stand-in that hands listeners plain event objects (a real Event's target cannot be set)
  const fakeTarget = () => {
    const on = new Map();
    return {
      addEventListener: (type, fn) => on.set(type, [...(on.get(type) || []), fn]),
      removeEventListener: (type, fn) => on.set(type, (on.get(type) || []).filter((f) => f !== fn)),
      dispatchEvent: (ev) => (on.get(ev.type) || []).forEach((fn) => fn(ev)),
    };
  };
  const key = (target, type, code, repeat = false) => target.dispatchEvent({ type, code, repeat, preventDefault() {} });
  const mouse = (target, type, button, el) => target.dispatchEvent({ type, button, clientX: 10, clientY: 10, target: el, preventDefault() {} });

  it('keys: Shift and Space dash, Q (or K) casts, J strikes, L specials, E interacts, Esc pauses', () => {
    const target = fakeTarget();
    const input = createInput({ target });
    for (const [code, action] of [['ShiftLeft', 'dash'], ['ShiftRight', 'dash'], ['Space', 'dash'], ['KeyQ', 'cast'], ['KeyK', 'cast'], ['KeyJ', 'strike'], ['KeyE', 'interact'], ['Escape', 'pause']]) {
      key(target, 'keydown', code);
      const a = input.sample(ctx());
      expect(a[action]).toBe(true);
      key(target, 'keyup', code);
      expect(input.sample(ctx())[action]).toBe(false); // one step only
    }
    key(target, 'keydown', 'KeyL');
    const a = input.sample(ctx());
    expect(a.specialPress).toBe(true);
    expect(a.special).toBe(true);
    key(target, 'keyup', 'KeyL');
    input.dispose();
  });

  it('Shift held while W is pressed: the dash comes once (key repeat does not re-press), the move keeps going', () => {
    const target = fakeTarget();
    const input = createInput({ target });
    key(target, 'keydown', 'KeyW');
    key(target, 'keydown', 'ShiftLeft');
    expect(input.sample(ctx()).dash).toBe(true);
    key(target, 'keydown', 'ShiftLeft', true);
    const a = input.sample(ctx());
    expect(a.dash).toBe(false);
    expect(Math.hypot(a.moveX, a.moveZ)).toBeCloseTo(1, 9);
    input.dispose();
  });

  it('mouse: left click strikes, right click is the special (a press, and held while down); clicks on UI controls are not the game', () => {
    const target = fakeTarget();
    const canvas = { tag: 'canvas' };
    const input = createInput({ target, canvas });
    mouse(target, 'mousedown', 0, canvas);
    expect(input.sample(ctx()).strike).toBe(true);
    mouse(target, 'mouseup', 0, canvas);
    mouse(target, 'mousedown', 2, canvas);
    let a = input.sample(ctx());
    expect(a.specialPress).toBe(true);
    expect(a.special).toBe(true);
    a = input.sample(ctx());
    expect(a.specialPress).toBe(false);
    expect(a.special).toBe(true);
    mouse(target, 'mouseup', 2, canvas);
    a = input.sample(ctx());
    expect(a.special).toBe(false);
    expect(a.specialReleased).toBe(true);
    // a HUD layer over the canvas passes the click to the game; a button does not
    const hud = { closest: () => null };
    const button = { closest: () => ({}) };
    mouse(target, 'mousedown', 0, hud);
    expect(input.sample(ctx()).strike).toBe(true);
    mouse(target, 'mouseup', 0, hud);
    mouse(target, 'mousedown', 0, button);
    expect(input.sample(ctx()).strike).toBe(false);
    input.dispose();
  });

  it('a right click shorter than a step still fires the special (the press is buffered, not just the hold)', () => {
    const target = fakeTarget();
    const canvas = {};
    const input = createInput({ target, canvas });
    mouse(target, 'mousedown', 2, canvas);
    mouse(target, 'mouseup', 2, canvas);
    const a = input.sample(ctx());
    expect(a.specialPress).toBe(true);
    input.dispose();
  });

  it('BINDINGS lists every press action with a keyboard and a pad binding, and no key or button twice', () => {
    const keys = new Map();
    const pads = new Map();
    for (const name of PRESS_ACTIONS) {
      const b = BINDINGS[name];
      expect(b, name).toBeTruthy();
      expect((b.keys?.length || 0) + (b.mouse != null ? 1 : 0)).toBeGreaterThan(0);
      expect(b.pad?.button).toBeTypeOf('number');
      expect(b.glyph).toBeTruthy();
      for (const k of b.keys || []) {
        expect(keys.has(k), `${k} bound twice`).toBe(false);
        keys.set(k, name);
      }
      expect(pads.has(b.pad.button)).toBe(false);
      pads.set(b.pad.button, name);
    }
    expect(BINDINGS.dash.keys).toEqual(expect.arrayContaining(['ShiftLeft', 'Space']));
    expect(BINDINGS.strike.mouse).toBe(0);
    expect(BINDINGS.special.mouse).toBe(2);
    expect(BINDINGS.cast.keys[0]).toBe('KeyQ');
  });
});
