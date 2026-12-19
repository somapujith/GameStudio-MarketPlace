import { describe, expect, it } from 'vitest';
import { createRng } from './rng.js';
import { createEvents } from './events.js';

describe('rng', () => {
  it('is deterministic per seed and stays in [0, 1)', () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 1000; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
  it('forks independent but reproducible streams', () => {
    const f1 = createRng(7).fork('sim');
    const f2 = createRng(7).fork('sim');
    const g = createRng(7).fork('run');
    expect(f1()).toBe(f2());
    expect(createRng(7).fork('sim')()).not.toBe(g());
  });
  it('int stays inside its bounds', () => {
    const r = createRng(3);
    for (let i = 0; i < 500; i++) {
      const v = r.int(2, 5);
      expect(v).toBeGreaterThanOrEqual(2);
      expect(v).toBeLessThanOrEqual(5);
    }
  });
});

describe('events', () => {
  it('delivers to typed and catch-all listeners and unsubscribes', () => {
    const ev = createEvents();
    const seen = [];
    const off = ev.on('hit', (d) => seen.push(['hit', d.n]));
    ev.on((t, d) => seen.push([t, d.n]));
    ev.emit('hit', { n: 1 });
    off();
    ev.emit('hit', { n: 2 });
    expect(seen).toEqual([['hit', 1], ['hit', 1], ['hit', 2]]);
  });
  it('a throwing listener does not stop the others', () => {
    const ev = createEvents();
    const err = console.error;
    console.error = () => {};
    let ok = false;
    ev.on('x', () => {
      throw new Error('boom');
    });
    ev.on('x', () => (ok = true));
    ev.emit('x');
    console.error = err;
    expect(ok).toBe(true);
  });
});
