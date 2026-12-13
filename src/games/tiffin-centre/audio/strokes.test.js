import { describe, expect, it } from 'vitest';
import { FakeAudioContext } from '@/lib/soundscape/fakeAudio.js';
import { createStrokeBank } from './strokes.js';

const fakeOffline = (made) => (channels, length, rate) => {
  const oc = new FakeAudioContext();
  oc.startRendering = () => Promise.resolve({ channels, length, rate, duration: length / rate });
  made.push(oc);
  return oc;
};

describe('stroke bank', () => {
  it('renders one take per ask, kind after kind, with the given recipe, in stereo at the context rate', async () => {
    const ctx = new FakeAudioContext();
    const made = [];
    const seen = [];
    const bank = createStrokeBank({ ctx, offline: fakeOffline(made), kinds: ['a', 'b'], takes: 2, seconds: 0.5, render: (s, kind) => { seen.push(kind); s.tone({ f: 200, t: 0 }); } });
    for (let i = 0; i < 6; i++) bank.ask(); // never more than kinds x takes
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual(['a', 'b', 'a', 'b']);
    expect(made.map((oc) => oc.sources.length)).toEqual([1, 1, 1, 1]);
    expect(bank.ready()).toEqual({ a: 2, b: 2 });
  });

  it('plays nothing before a take is in (the caller synthesises live), then one source (and one gain when the level is not 1)', async () => {
    const ctx = new FakeAudioContext();
    const dest = ctx.createGain();
    const bank = createStrokeBank({ ctx, offline: fakeOffline([]), kinds: ['a'], takes: 1, seconds: 0.3, render: (s) => s.noise({ t: 0 }), rng: () => 0.99 });
    expect(bank.play('a', 1, dest)).toBe(false);
    bank.ask();
    await new Promise((r) => setTimeout(r, 0));
    const n0 = ctx.sources.length;
    expect(bank.play('a', 1, dest)).toBe(true);
    const [src] = ctx.sources.slice(n0);
    expect([...src.outs][0]).toBe(dest);
    expect(src.startAt).toBe(1);
    expect(src.stopAt).toBeCloseTo(1.3, 6);
    expect(bank.play('a', 2, dest, 0.5)).toBe(true);
    const src2 = ctx.sources[ctx.sources.length - 1];
    const [g] = [...src2.outs];
    expect(g.gain.value).toBe(0.5);
    expect([...g.outs][0]).toBe(dest);
    ctx.advance(3); // both end: every node is disconnected again
    expect(src.connected || src2.connected || g.connected).toBe(false);
  });

  it('never renders without an offline context', () => {
    const ctx = new FakeAudioContext();
    const bank = createStrokeBank({ ctx, offline: null, kinds: ['a'], takes: 3, render: () => { throw new Error('not called'); } });
    bank.ask();
    expect(bank.ready()).toEqual({ a: 0 });
    expect(bank.play('a', 0, ctx.createGain())).toBe(false);
  });
});
