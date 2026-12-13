import { describe, expect, it } from 'vitest';
import { CLEARLY_SLOW, REF_OPS_PER_MS, cpuFactor, measureCpu } from './cpuprobe.js';

describe('the main-thread speed probe', () => {
  it('measures a positive rate in blocks and reports the median and the best block', () => {
    const r = measureCpu({ blocks: 3, blockMs: 4 });
    expect(r.opsPerMs).toBeGreaterThan(0);
    expect(r.runs.length).toBe(3);
    const s = r.runs.slice().sort((a, b) => a - b);
    expect(Math.abs(r.opsPerMs - s[1])).toBeLessThanOrEqual(1);
    expect(Math.abs(r.high - s[2])).toBeLessThanOrEqual(1);
    expect(CLEARLY_SLOW).toBe(2);
  });
  it('a clock that runs 4x fast (a throttled page) reads about 4x slower', () => {
    let t = 0;
    const fast = measureCpu({ blocks: 3, blockMs: 8, now: () => (t += 0.01) });
    t = 0;
    const slow = measureCpu({ blocks: 3, blockMs: 8, now: () => (t += 0.04) });
    expect(fast.opsPerMs / slow.opsPerMs).toBeCloseTo(4, 0);
  });
  it('cpuFactor: 1 at the reference, bigger when slower, bounded, 1 without a reading', () => {
    expect(cpuFactor(REF_OPS_PER_MS)).toBe(1);
    expect(cpuFactor(REF_OPS_PER_MS / 4)).toBeCloseTo(4, 6);
    expect(cpuFactor(REF_OPS_PER_MS * 10)).toBe(0.5);
    expect(cpuFactor(1)).toBe(12);
    expect(cpuFactor(0)).toBe(1);
    expect(cpuFactor(NaN)).toBe(1);
  });
  it('never throws, even with a broken clock', () => {
    expect(() => measureCpu({ blocks: 1, blockMs: 1, now: () => { throw new Error('no clock'); } })).not.toThrow();
  });
});
