import { describe, expect, it } from 'vitest';
import { createWalk, wrapAngle } from './walkpath.js';

describe('walk path', () => {
  it('starts and ends where asked, at rest, with a human speed profile', () => {
    const w = createWalk({ from: { x: 0, z: 0, yaw: 0 }, to: { x: 0, z: 4 }, cruise: 1.2, accel: 1 });
    const s = {};
    w.sample(0, s);
    expect(s.x).toBe(0);
    expect(s.z).toBe(0);
    expect(s.speed).toBe(0);
    let vmax = 0;
    let prevZ = 0;
    let maxAcc = 0;
    let prevV = 0;
    const dt = 1 / 60;
    for (let t = 0; t <= w.duration + dt; t += dt) {
      w.sample(t, s);
      expect(s.z).toBeGreaterThanOrEqual(prevZ - 1e-9); // never steps back
      prevZ = s.z;
      vmax = Math.max(vmax, s.speed);
      maxAcc = Math.max(maxAcc, Math.abs(s.speed - prevV) / dt);
      prevV = s.speed;
    }
    expect(vmax).toBeCloseTo(1.2, 6);
    expect(maxAcc).toBeLessThan(1.05); // ~1 m/s^2, no jump in speed
    w.sample(w.duration + 1, s);
    expect(s.z).toBeCloseTo(4, 6);
    expect(s.done).toBe(true);
    expect(s.speed).toBe(0);
  });
  it('the reported speed is the real ground speed (what the walk clip is matched to)', () => {
    const w = createWalk({ from: { x: 0, z: 0, yaw: 0 }, to: { x: 3, z: 0 }, cruise: 1.1 });
    const a = {};
    const b = {};
    const dt = 0.01;
    for (let t = 1.0; t < w.duration - 1; t += 0.37) {
      w.sample(t, a);
      w.sample(t + dt, b);
      const v = Math.hypot(b.x - a.x, b.z - a.z) / dt;
      if (a.speed > 0.05 && b.speed > 0.05) expect(Math.abs(v - (a.speed + b.speed) / 2)).toBeLessThan(0.02);
    }
  });
  it('turns in place first for a big change of heading, arcs a small one in', () => {
    const big = createWalk({ from: { x: 0, z: 0, yaw: 0 }, to: { x: 0, z: -3 } });
    const s = big.sample(0.2, {});
    expect(s.speed).toBe(0);
    expect(Math.abs(s.turning)).toBeGreaterThan(0);
    expect(s.x).toBe(0);
    const small = createWalk({ from: { x: 0, z: 0, yaw: 0 }, to: { x: 1, z: 3 } });
    const k = small.sample(0.2, {});
    expect(k.turning).toBe(0);
    expect(k.speed).toBeGreaterThan(0);
  });
  it('ends facing endYaw', () => {
    const w = createWalk({ from: { x: 2, z: -5, yaw: 0 }, to: { x: 0, z: -2.5 }, endYaw: 0 });
    const s = w.sample(w.duration, {});
    expect(Math.abs(wrapAngle(s.yaw))).toBeLessThan(1e-6);
  });
  it('wraps angles into (-pi, pi]', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(-Math.PI, 6);
    expect(wrapAngle(-0.5)).toBeCloseTo(-0.5, 9);
  });
});
