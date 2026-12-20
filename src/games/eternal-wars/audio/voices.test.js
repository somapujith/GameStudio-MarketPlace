import { describe, expect, it } from 'vitest';
import { createThrottle, createVoicePool } from './voices.js';

describe('voice pool', () => {
  it('never holds more than max voices', () => {
    const pool = createVoicePool(4);
    for (let i = 0; i < 20; i++) pool.acquire({ priority: 3, now: 0, dur: 1 });
    expect(pool.active(0)).toBe(4);
    expect(pool.stats.stolen).toBe(16);
  });

  it('steals the lowest priority first, the oldest among equals, and stops it', () => {
    const pool = createVoicePool(3);
    const stopped = [];
    pool.acquire({ priority: 2, now: 0, dur: 5, stop: () => stopped.push('a2') });
    pool.acquire({ priority: 1, now: 0.1, dur: 5, stop: () => stopped.push('b1') });
    pool.acquire({ priority: 1, now: 0.2, dur: 5, stop: () => stopped.push('c1') });
    expect(pool.acquire({ priority: 3, now: 0.3, dur: 5 })).toBeGreaterThan(0);
    expect(stopped).toEqual(['b1']);
    expect(pool.acquire({ priority: 3, now: 0.4, dur: 5 })).toBeGreaterThan(0);
    expect(stopped).toEqual(['b1', 'c1']);
  });

  it('refuses a newcomer when every playing voice matters more', () => {
    const pool = createVoicePool(2);
    pool.acquire({ priority: 5, now: 0, dur: 5 });
    pool.acquire({ priority: 5, now: 0, dur: 5 });
    expect(pool.acquire({ priority: 1, now: 0.1, dur: 1 })).toBe(0);
    expect(pool.stats.rejected).toBe(1);
    expect(pool.active(0.1)).toBe(2);
  });

  it('frees voices when they end', () => {
    const pool = createVoicePool(2);
    pool.acquire({ priority: 5, now: 0, dur: 0.5 });
    pool.acquire({ priority: 5, now: 0, dur: 2 });
    expect(pool.active(0.4)).toBe(2);
    expect(pool.active(0.6)).toBe(1);
    expect(pool.acquire({ priority: 1, now: 0.6, dur: 1 })).toBeGreaterThan(0);
    expect(pool.stats.stolen).toBe(0);
  });

  it('a stop callback that throws does not break the pool; max can change', () => {
    const pool = createVoicePool(1);
    pool.acquire({ priority: 1, now: 0, dur: 5, stop: () => { throw new Error('closed'); } });
    expect(pool.acquire({ priority: 1, now: 0.1, dur: 5 })).toBeGreaterThan(0);
    pool.max = 3;
    expect(pool.max).toBe(3);
    pool.acquire({ priority: 1, now: 0.2, dur: 5 });
    expect(pool.active(0.2)).toBe(2);
    pool.release(2);
    pool.clear();
    expect(pool.active(0.2)).toBe(0);
  });
});

describe('throttle', () => {
  it('lets a burst through per window, then drops, then resets', () => {
    const th = createThrottle({ hit: { window: 0.06, burst: 3 } });
    const res = Array.from({ length: 12 }, () => th.allow('hit', 1));
    expect(res.filter(Boolean).length).toBe(3);
    expect(th.dropped.hit).toBe(9);
    expect(th.allow('hit', 1.07)).toBe(true);
  });
  it('keys without a rule always pass; keys are independent', () => {
    const th = createThrottle({ a: { window: 1, burst: 1 } });
    expect(th.allow('a', 0)).toBe(true);
    expect(th.allow('a', 0.5)).toBe(false);
    expect(th.allow('b', 0.5)).toBe(true);
    expect(th.allow('b', 0.5)).toBe(true);
  });
  it('a clock that goes backwards (a new AudioContext) restarts the window', () => {
    const th = createThrottle({ a: { window: 1, burst: 1 } });
    th.allow('a', 50);
    expect(th.allow('a', 0.1)).toBe(true);
  });
});
