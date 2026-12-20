import { describe, expect, it } from 'vitest';
import { DOOR, doorLeafAngle } from './gate-fx.js';

describe('the door opening', () => {
  it('is shut before it starts and strains only a little while the bolt holds', () => {
    expect(doorLeafAngle(-1)).toBe(0);
    expect(doorLeafAngle(0)).toBe(0);
    for (let t = 0; t < DOOR.latch; t += 0.01) expect(doorLeafAngle(t)).toBeLessThan(0.03);
  });

  it('pops the latch, then swings ever faster until it strikes the stops at the thud', () => {
    expect(doorLeafAngle(DOOR.unlock - 0.001)).toBeCloseTo(DOOR.pop, 2);
    let prev = doorLeafAngle(DOOR.unlock);
    let prevV = 0;
    for (let t = DOOR.unlock + 0.02; t < DOOR.slam; t += 0.02) {
      const a = doorLeafAngle(t);
      const v = a - prev;
      expect(v).toBeGreaterThan(0);
      expect(v).toBeGreaterThanOrEqual(prevV - 1e-9); // gathering speed: heavy
      prev = a;
      prevV = v;
    }
    expect(doorLeafAngle(DOOR.slam)).toBeCloseTo(DOOR.open, 6);
  });

  it('never passes the stops, rebounds and settles open', () => {
    for (let t = 0; t < 4; t += 0.005) expect(doorLeafAngle(t)).toBeLessThanOrEqual(DOOR.open + 1e-9);
    const dip = Math.min(...Array.from({ length: 60 }, (_, i) => doorLeafAngle(DOOR.slam + i * 0.005)));
    expect(dip).toBeLessThan(DOOR.open - 0.03);
    expect(doorLeafAngle(DOOR.slam + 1.2)).toBeCloseTo(DOOR.open, 2);
  });
});
