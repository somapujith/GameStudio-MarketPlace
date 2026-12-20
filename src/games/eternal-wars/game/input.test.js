import { describe, expect, it, vi } from 'vitest';
import { createInput, normaliseMove } from './input.js';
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

  it('screenToWorldDir is a rotation: lengths kept, screen axes onto the view axes', () => {
    close(screenToWorldDir(1, 0), VIEW_RIGHT);
    close(screenToWorldDir(0, -1), VIEW_FWD);
    const d = screenToWorldDir(0.6, 0.8);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(1, 12);
  });
});
