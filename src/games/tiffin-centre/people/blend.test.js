import { describe, expect, it } from 'vitest';
import { MIN_FADE, blendTo, createBlend, matchPhase, pickLocomotion, stepBlend, totalWeight, weightOf } from './blend.js';

const run = (b, sec, dt = 1 / 60) => {
  for (let t = 0; t < sec - 1e-9; t += dt) stepBlend(b, dt);
  return b;
};

describe('cross-fade rules', () => {
  it('the first clip is on at full weight at once', () => {
    const b = blendTo(createBlend(), 'idle');
    expect(weightOf(b, 'idle')).toBe(1);
  });
  it('weights always sum to 1 (no bind-pose pop) through a fade and an interrupted fade', () => {
    const b = blendTo(createBlend(), 'idle');
    blendTo(b, 'walk', 0.4);
    for (let i = 0; i < 10; i++) {
      stepBlend(b, 1 / 60);
      expect(totalWeight(b)).toBeCloseTo(1, 9);
    }
    blendTo(b, 'nod', 0.3); // interrupts the half-done fade
    for (let i = 0; i < 40; i++) {
      stepBlend(b, 1 / 60);
      expect(totalWeight(b)).toBeCloseTo(1, 9);
    }
    expect(weightOf(b, 'nod')).toBe(1);
    expect(b.list.length).toBe(1);
  });
  it('a fade is never shorter than MIN_FADE', () => {
    const b = blendTo(createBlend(), 'idle');
    blendTo(b, 'walk', 0.01);
    run(b, MIN_FADE * 0.8);
    expect(weightOf(b, 'walk')).toBeLessThan(1);
    expect(weightOf(b, 'walk')).toBeGreaterThan(0.7);
    run(b, MIN_FADE * 0.3);
    expect(weightOf(b, 'walk')).toBe(1);
  });
  it('the fade-in is monotonic and continues from where an interrupted one was', () => {
    const b = blendTo(createBlend(), 'idle');
    blendTo(b, 'walk', 1);
    run(b, 0.5);
    const w = weightOf(b, 'idle');
    expect(w).toBeGreaterThan(0.4);
    blendTo(b, 'idle', 1); // back: starts from where it is, no jump
    stepBlend(b, 1 / 60);
    expect(Math.abs(weightOf(b, 'idle') - w)).toBeLessThan(0.03);
  });
  it('re-asking for the clip on top keeps its fade', () => {
    const b = blendTo(createBlend(), 'idle');
    blendTo(b, 'walk', 1);
    run(b, 0.3);
    const before = weightOf(b, 'walk');
    blendTo(b, 'walk', 0.25);
    stepBlend(b, 1 / 60);
    expect(weightOf(b, 'walk')).toBeCloseTo(before + 1 / 60, 6);
  });
});

describe('locomotion speed matching', () => {
  const clips = { walk_slow: { speed: 0.7 }, walk: { speed: 1.2 }, walk_fast: { speed: 1.7 } };
  it('stands below the threshold', () => {
    expect(pickLocomotion(0.05, clips)).toBeNull();
  });
  it('time scale = ground speed / the clip speed (feet do not slide)', () => {
    const r = pickLocomotion(1.3, clips);
    expect(r.name).toBe('walk');
    expect(r.timeScale).toBeCloseTo(1.3 / 1.2, 6);
    expect(pickLocomotion(0.6, clips).name).toBe('walk_slow');
    expect(pickLocomotion(1.8, clips).name).toBe('walk_fast');
  });
  it('keeps the current clip near a boundary (hysteresis)', () => {
    const v = Math.sqrt(1.2 * 1.7) * 1.03; // just past the log-midpoint between walk and walk_fast
    expect(pickLocomotion(v, clips).name).toBe('walk_fast');
    expect(pickLocomotion(v, clips, 'walk').name).toBe('walk');
  });
  it('clamps the time scale and survives a missing clip table', () => {
    expect(pickLocomotion(0.5, { walk: { speed: 1.2 } }).timeScale).toBeCloseTo(0.5 / 1.2, 6);
    expect(pickLocomotion(0.13, { walk: { speed: 1.2 } }).timeScale).toBe(0.35);
    expect(pickLocomotion(1, {})).toBeNull();
  });
  it('matches the phase across clips of different length', () => {
    expect(matchPhase(0.6, 1.2, 1.0)).toBeCloseTo(0.5, 6);
    expect(matchPhase(2.6, 1.2, 1.0)).toBeCloseTo((2.6 / 1.2 - 2) * 1.0, 6);
  });
});
