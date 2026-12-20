import { describe, expect, it } from 'vitest';
import { LEAN, createLean, updateLean } from './lean.js';

const run = (L, n, inp) => {
  let o;
  for (let i = 0; i < n; i++) o = { ...updateLean(L, { dt: 1 / 60, ...inp }) };
  return o;
};

describe('the locomotion lean', () => {
  it('leans forward with speed, settles without overshoot at a steady run', () => {
    const L = createLean();
    const walk = run(createLean(), 120, { vz: 2, family: 'hero', clip: 'run' }).pitch;
    const full = run(L, 120, { vz: 6.5, family: 'hero', clip: 'run' }).pitch;
    expect(walk).toBeGreaterThan(0.02);
    expect(full).toBeCloseTo(LEAN.speedMax, 2);
    expect(full).toBeGreaterThan(walk * 2);
  });
  it('rocks back on a sudden stop, then settles upright', () => {
    const L = createLean();
    run(L, 120, { vz: 6.5, family: 'hero', clip: 'run' });
    let min = 1;
    for (let i = 0; i < 20; i++) min = Math.min(min, updateLean(L, { vz: 0, dt: 1 / 60, family: 'hero', clip: 'idle' }).pitch);
    expect(min).toBeLessThan(-0.02);
    expect(Math.abs(run(L, 120, { vz: 0, family: 'hero', clip: 'idle' }).pitch)).toBeLessThan(0.01);
  });
  it('throws the chest forward on a dash start, more than a run', () => {
    const L = createLean();
    run(L, 60, { vz: 6.5, family: 'hero', clip: 'run' });
    let max = 0;
    for (let i = 0; i < 12; i++) max = Math.max(max, updateLean(L, { vz: 20, dt: 1 / 60, family: 'hero', clip: 'dash' }).pitch);
    expect(max).toBeGreaterThan(LEAN.speedMax + 0.08);
  });
  it('banks toward the inside of a turn (turning left rolls toward +x), the brute less than the dancer', () => {
    const left = run(createLean(), 90, { vz: 6, turn: 2.5, family: 'hero', clip: 'run' }).bank;
    const right = run(createLean(), 90, { vz: 6, turn: -2.5, family: 'hero', clip: 'run' }).bank;
    expect(left).toBeLessThan(-0.1);
    expect(right).toBeGreaterThan(0.1);
    const brute = run(createLean(), 90, { vz: 6, turn: 2.5, family: 'brute', clip: 'run' }).bank;
    const dancer = run(createLean(), 90, { vz: 6, turn: 2.5, family: 'dancer', clip: 'run' }).bank;
    expect(Math.abs(brute)).toBeLessThan(Math.abs(dancer));
  });
  it('never leans the dead, never jitters on noisy input', () => {
    expect(Math.abs(run(createLean(), 60, { vz: 6, turn: 3, family: 'spear', clip: 'dead' }).pitch)).toBeLessThan(1e-6);
    const L = createLean();
    let prev = 0;
    let maxStep = 0;
    for (let i = 0; i < 240; i++) {
      const o = updateLean(L, { vz: 6 + (i % 2 ? 0.4 : -0.4), turn: i % 2 ? 0.3 : -0.3, dt: 1 / 60, family: 'hero', clip: 'run' });
      if (i > 60) maxStep = Math.max(maxStep, Math.abs(o.bank - prev));
      prev = o.bank;
    }
    expect(maxStep).toBeLessThan(0.01);
  });
});
