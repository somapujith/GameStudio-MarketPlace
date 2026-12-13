import { describe, expect, it } from 'vitest';
import { clearAhead, LOOP, STRIP_HALF } from './street-crossing.js';

const car = (x, z, dir, v, o = {}) => ({ x, z, dir, v, len: 4, on: true, ...o });

describe('clearAhead (may a pedestrian cross now?)', () => {
  it('is clear with no traffic, or with traffic only in the lanes not being crossed', () => {
    expect(clearAhead([], -8, -11, -6.5, 5)).toBe(true);
    expect(clearAhead([car(-12, -12.5, 1, 7)], -8, -11.1, -6.4, 5)).toBe(true); // far-side lane, the walker crosses the near half
  });

  it('blocks when a vehicle will reach the strip within the time, and not when it is too far to', () => {
    // 7 m/s, 20 m before the strip: reaches it in under 3 s
    expect(clearAhead([car(-28, -8, 1, 7)], -8, -11, -6.4, 3.2)).toBe(false);
    expect(clearAhead([car(-28, -8, 1, 7)], -8, -11, -6.4, 2)).toBe(true);
    // coming the other way (dir -1)
    expect(clearAhead([car(10, -9.6, -1, 8)], -8, -11, -6.4, 2.5)).toBe(false);
  });

  it('blocks while a vehicle is on the strip, and clears once its tail has passed', () => {
    expect(clearAhead([car(-8.5, -8, 1, 6)], -8, -11, -6.4, 1)).toBe(false);
    expect(clearAhead([car(-8 + 2 + STRIP_HALF + 0.1, -8, 1, 6)], -8, -11, -6.4, 1)).toBe(true);
  });

  it('sees a vehicle coming round the wrap of the loop', () => {
    // at +40 going +x: it wraps to -44 + ... and arrives at -8 after (LOOP - 48) m
    const v = car(40, -12.5, 1, 9);
    const metres = ((-8 - 40) % LOOP + LOOP) % LOOP;
    expect(clearAhead([v], -8, -15.8, -11.1, (metres - 4) / 9)).toBe(true);
    expect(clearAhead([v], -8, -15.8, -11.1, (metres + 1) / 9)).toBe(false);
  });

  it('ignores vehicles that are switched off (thin traffic hours)', () => {
    expect(clearAhead([car(-9, -8, 1, 6, { on: false })], -8, -11, -6.4, 4)).toBe(true);
  });
});
