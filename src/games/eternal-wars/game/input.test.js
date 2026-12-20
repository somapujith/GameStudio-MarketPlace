import { describe, expect, it } from 'vitest';
import { createInput, normaliseMove } from './input.js';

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
