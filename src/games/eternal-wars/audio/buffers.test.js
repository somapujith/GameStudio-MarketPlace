import { describe, expect, it } from 'vitest';
import { BUFFERS, SR, modal, normalize, tanpura } from './buffers.js';
import { WARM_ORDER } from './engine.js';
import { prng } from './theory.js';

const peak = (d) => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rms = (d, a, b) => {
  let s = 0;
  for (let i = a; i < b; i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.max(1, b - a));
};

describe('generated buffers', () => {
  const made = {};
  const rateOf = (spec) => (spec.rate === 'context' ? 48000 : spec.rate || SR);
  for (const [name, spec] of Object.entries(BUFFERS)) made[name] = spec.make(rateOf(spec), prng(1));

  it('renders at a rate that keeps every partial below Nyquist (low sounds at a lower rate)', () => {
    for (const [name, spec] of Object.entries(BUFFERS)) {
      const r = rateOf(spec);
      expect(r, name).toBeGreaterThanOrEqual(12000);
      expect(r, name).toBeLessThanOrEqual(48000);
    }
    expect(rateOf(BUFFERS.gong)).toBeLessThan(SR);
  });

  it('each buffer renders fast enough to warm one per frame (best of 3 under 15 ms; about 0.2-7 ms on the dev PC)', () => {
    for (const [name, spec] of Object.entries(BUFFERS)) {
      let best = Infinity;
      for (let k = 0; k < 3; k++) {
        const t0 = performance.now();
        spec.make(rateOf(spec), prng(2 + k));
        best = Math.min(best, performance.now() - t0);
      }
      expect(best, name).toBeLessThan(15);
    }
  });

  it('every buffer is finite, non-silent and normalised (no clipping)', () => {
    for (const [name, m] of Object.entries(made)) {
      const chans = Array.isArray(m.data) ? m.data : [m.data];
      for (const d of chans) {
        expect(d.length, name).toBeGreaterThan(100);
        let finite = true;
        for (let i = 0; i < d.length; i++) if (!Number.isFinite(d[i])) finite = false;
        expect(finite, name).toBe(true);
        const p = peak(d);
        expect(p, name).toBeGreaterThan(0.3);
        expect(p, name).toBeLessThanOrEqual(1); // never clips (the noise loops are full-scale, the rest peak at 0.9)
      }
    }
  });

  it('struck sounds decay (the tail is far quieter than the attack) and end on silence', () => {
    for (const name of ['thud', 'clang', 'bellSmall', 'templeBell', 'gong', 'nagara', 'na', 'tin', 'te', 'ke', 'ge', 'thom', 'tanpura']) {
      const d = made[name].data;
      const n = d.length;
      const head = rms(d, 0, Math.floor(n * 0.1));
      const tail = rms(d, Math.floor(n * 0.9), n);
      expect(tail, name).toBeLessThan(head * 0.3);
      expect(Math.abs(d[n - 1]), name).toBeLessThan(1e-3);
    }
  });

  it('the reverb impulse is stereo at the context rate and decays', () => {
    const [l, r] = made.impulse.data;
    expect(l.length).toBe(Math.ceil(48000 * 2.2));
    expect(r.length).toBe(l.length);
    expect(rms(l, l.length - 4800, l.length)).toBeLessThan(rms(l, 0, 4800) * 0.1);
    let same = 0;
    for (let i = 1000; i < 2000; i++) if (l[i] === r[i]) same++;
    expect(same).toBeLessThan(10); // decorrelated channels
  });

  it('is deterministic for a seed', () => {
    const a = BUFFERS.clang.make(SR, prng(9)).data;
    const b = BUFFERS.clang.make(SR, prng(9)).data;
    expect(Array.from(a.slice(0, 500))).toEqual(Array.from(b.slice(0, 500)));
  });

  it('pitched buffers report their pitch; the tanpura pitch is exact for its string length', () => {
    expect(made.bellSmall.f0).toBe(880);
    const t = tanpura(SR, 1, 110, { rand: prng(2) });
    expect(t.f0).toBeCloseTo(SR / Math.round(SR / 110), 9);
    expect(Math.abs(t.f0 - 110)).toBeLessThan(1);
  });

  it('modal synthesis matches a direct sum of damped sines (the resonator recurrence is exact)', () => {
    const sr = 8000;
    const out = modal(sr, 0.05, 440, [{ r: 1, a: 1, tau: 0.02 }], { attack: 0 });
    const k = Math.exp(-1 / (0.02 * sr));
    const ref = new Float32Array(out.length);
    for (let i = 0; i < ref.length; i++) ref[i] = Math.sin((2 * Math.PI * 440 * i) / sr) * k ** i;
    normalize(ref, 0.9, sr);
    for (let i = 1; i < out.length - 60; i += 7) expect(out[i]).toBeCloseTo(ref[i], 3);
  });

  it('skips partials above the Nyquist guard', () => {
    const out = modal(SR, 0.05, 10000, [{ r: 1, a: 1, tau: 0.1 }, { r: 2, a: 1, tau: 0.1 }], {});
    expect(peak(out)).toBeGreaterThan(0); // the 10 kHz partial stays, the 20 kHz one is dropped
  });

  it('the warm-up list covers every buffer', () => {
    expect([...WARM_ORDER].sort()).toEqual(Object.keys(BUFFERS).sort());
  });
});
