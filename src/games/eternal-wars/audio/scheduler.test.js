import { describe, expect, it } from 'vitest';
import { createStepClock, dueSteps, nextStepTime } from './scheduler.js';

describe('step clock', () => {
  it('has the right step length for bpm and subdivision', () => {
    expect(createStepClock({ bpm: 60, sub: 2 }).dur).toBeCloseTo(0.5, 9);
    expect(createStepClock({ bpm: 100, sub: 4 }).dur).toBeCloseTo(0.15, 9);
  });

  it('returns the steps inside the lookahead window, each exactly once', () => {
    const c = createStepClock({ bpm: 120, sub: 2, start: 1 }); // 0.25 s steps
    expect(dueSteps(c, 0.5, 0.3)).toEqual([]);
    const a = dueSteps(c, 0.9, 0.3); // window [0.9, 1.2): the step at 1.0
    expect(a.map((s) => s.index)).toEqual([0]);
    expect(a[0].time).toBeCloseTo(1, 9);
    const b = dueSteps(c, 0.95, 0.3); // nothing new
    expect(b).toEqual([]);
    const d = dueSteps(c, 1.0, 0.6); // [1.0, 1.6): 1.25, 1.5
    expect(d.map((s) => s.index)).toEqual([1, 2]);
    expect(d.map((s) => +s.time.toFixed(3))).toEqual([1.25, 1.5]);
  });

  it('frame by frame at 30 fps produces an evenly spaced, gap-free sequence', () => {
    const c = createStepClock({ bpm: 100, sub: 4, start: 0 });
    const all = [];
    for (let t = 0; t < 10; t += 1 / 30) all.push(...dueSteps(c, t, 0.3));
    for (let i = 1; i < all.length; i++) {
      expect(all[i].index).toBe(all[i - 1].index + 1);
      expect(all[i].time - all[i - 1].time).toBeCloseTo(0.15, 6);
    }
    expect(c.skipped).toBe(0);
  });

  it('skips steps missed during a stall instead of bursting them late', () => {
    const c = createStepClock({ bpm: 120, sub: 2, start: 0 });
    dueSteps(c, 0, 0.3);
    const late = dueSteps(c, 5, 0.3); // a 5 s hitch
    expect(late.length).toBeLessThanOrEqual(2);
    for (const s of late) expect(s.time).toBeGreaterThanOrEqual(5 - 0.05);
    expect(c.skipped).toBeGreaterThan(15);
    // index keeps counting through the skip (the tala stays on the grid)
    expect(late[0].index).toBe(Math.round(late[0].time / c.dur));
  });

  it('caps one call', () => {
    const c = createStepClock({ bpm: 600, sub: 4, start: 0 });
    expect(dueSteps(c, 0, 10, { max: 16 }).length).toBe(16);
  });

  it('finds the next grid time', () => {
    const c = createStepClock({ bpm: 120, sub: 2, start: 1 });
    expect(nextStepTime(c, 0.2)).toBe(1);
    expect(nextStepTime(c, 1.1)).toBeCloseTo(1.25, 9);
    expect(nextStepTime(c, 1.25)).toBeCloseTo(1.25, 9);
  });
});
