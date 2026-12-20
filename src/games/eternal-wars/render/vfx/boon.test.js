import { describe, expect, it } from 'vitest';
import { BOON_T, boonEnvelope } from './boon.js';

const at = (a, k = -1, reduced = false) => boonEnvelope(a, k, reduced, {});

describe('the boon arrival', () => {
  it('the beam falls first, then lands with a flash and a shock ring', () => {
    const start = at(0);
    expect(start.beamDrop).toBe(0);
    expect(start.orbS).toBe(0);
    expect(start.flash).toBe(0);
    const mid = at(BOON_T.drop / 2);
    expect(mid.beamDrop).toBeGreaterThan(0.3);
    expect(mid.beamDrop).toBeLessThan(0.7);
    expect(mid.ringA).toBe(0);
    expect(mid.glowA).toBeGreaterThan(0); // the spot brightens before the light lands
    const land = at(BOON_T.drop + 0.001);
    expect(land.beamDrop).toBe(1);
    expect(land.flash).toBeGreaterThan(0.95);
    expect(land.ringA).toBeGreaterThan(0.95);
    expect(land.beamW).toBeGreaterThan(at(BOON_T.drop + 1).beamW); // it lands wide and thins to a thread
  });
  it('the orb pops out with an overshoot and settles; the yantra is drawn in and stays', () => {
    let peak = 0;
    for (let a = BOON_T.drop; a < BOON_T.drop + 0.4; a += 0.01) peak = Math.max(peak, at(a).orbS);
    expect(peak).toBeGreaterThan(1.05);
    const late = at(4);
    expect(late.orbS).toBeCloseTo(1, 5);
    expect(late.rays).toBeCloseTo(1, 5);
    expect(late.sigilDraw).toBe(1);
    expect(late.sigilA).toBe(1);
    expect(late.flash).toBeLessThan(0.001);
    expect(late.ringA).toBe(0);
    expect(late.beamA).toBeGreaterThan(0.5); // a thread of light stays
    expect(late.motes).toBe(1);
    expect(late.done).toBe(false);
  });
  it('every value stays finite and in range over the whole life', () => {
    for (let a = 0; a < 3; a += 0.05) {
      for (const k of [-1, 0, 0.1, 0.2, 0.3, 0.5, 0.9]) {
        const e = at(a, k);
        for (const [key, v] of Object.entries(e)) if (typeof v === 'number') expect(Number.isFinite(v), `${key} at ${a}/${k}`).toBe(true);
        for (const key of ['beamDrop', 'beamLift', 'sigilDraw', 'pull', 'motes', 'ringA', 'ring2A']) {
          expect(e[key]).toBeGreaterThanOrEqual(0);
          expect(e[key]).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});

describe('taking the boon', () => {
  it('the orb swells, then collapses to nothing and pops; the beam snaps away; then it is gone', () => {
    const before = at(3);
    const swell = at(3, 0.15);
    expect(swell.orbS).toBeGreaterThan(before.orbS * 1.2);
    expect(swell.pull).toBeGreaterThan(0.5);
    const collapsed = at(3, 0.33);
    expect(collapsed.orbS).toBeLessThan(0.01);
    expect(collapsed.rays).toBeLessThan(0.01);
    expect(collapsed.pop).toBeGreaterThan(0.6);
    expect(collapsed.ring2A).toBeGreaterThan(0.8);
    expect(collapsed.burstA).toBeGreaterThan(0.8); // rays thrown out from where it vanished
    expect(at(3, 0.6).burst).toBeGreaterThan(at(3, 0.35).burst);
    expect(at(3, 0.45).beamLift).toBe(1);
    expect(at(3, 0.2).spin).toBeGreaterThan(5); // the yantra whirls
    expect(at(3, BOON_T.take - 0.01).done).toBe(false);
    const end = at(3, BOON_T.take);
    expect(end.done).toBe(true);
    expect(end.sigilA).toBe(0);
    expect(end.glowA).toBe(0);
  });
  it('a take during the arrival still collapses cleanly', () => {
    const e = at(0.2, BOON_T.take);
    expect(e.done).toBe(true);
    expect(e.orbS).toBe(0);
  });
});

describe('reduced motion', () => {
  it('no fall, no flash, no ring: it fades in and out', () => {
    for (let a = 0; a < 2; a += 0.05) {
      const e = at(a, -1, true);
      expect(e.flash).toBe(0);
      expect(e.ringA).toBe(0);
      expect(e.beamDrop).toBe(1);
      expect(e.orbS).toBeLessThanOrEqual(1);
    }
    expect(at(1, -1, true).orbS).toBe(1);
    const out = at(2, 0.2, true);
    expect(out.pop).toBe(0);
    expect(out.ring2A).toBe(0);
    expect(out.orbS).toBeLessThan(1);
    expect(at(2, 0.5, true).done).toBe(true);
  });
});
