import { describe, expect, it } from 'vitest';
import { BOL_STROKES, RAGAS, STROKES, SWARA, TALAS, degrees, freqOf, makePhrase, nearestOctave, prng, semiOf, strokesAt, strokesPerCycle } from './theory.js';

describe('swaras and note maths', () => {
  it('maps swaras to semitones, komal below and tivra above', () => {
    expect(SWARA.S).toBe(0);
    expect(SWARA.r).toBe(1);
    expect(SWARA.R).toBe(2);
    expect(SWARA.m).toBe(5);
    expect(SWARA.M).toBe(6);
    expect(SWARA.P).toBe(7);
    expect(SWARA.N).toBe(11);
    expect(semiOf('P', -1)).toBe(-5);
    expect(semiOf('S', 1)).toBe(12);
    expect(() => semiOf('X')).toThrow();
  });

  it('computes equal-tempered frequencies from Sa', () => {
    expect(freqOf(220, 12)).toBeCloseTo(440, 6);
    expect(freqOf(220, -12)).toBeCloseTo(110, 6);
    expect(freqOf(220, 7)).toBeCloseTo(329.63, 1); // Pa
    expect(freqOf(261.63, 9)).toBeCloseTo(440, 0);
  });

  it('moves a pitch by octaves toward a target', () => {
    expect(nearestOctave(110, 290)).toBeCloseTo(220, 6); // log2(290/110)=1.4 -> one octave
    expect(nearestOctave(146.83, 290)).toBeCloseTo(293.66, 2);
    expect(nearestOctave(138.59, 82)).toBeCloseTo(69.3, 1);
    expect(nearestOctave(0, 290)).toBe(0);
  });
});

describe('ragas', () => {
  it('each raga has seven notes starting on Sa, its resting notes inside it', () => {
    for (const [name, r] of Object.entries(RAGAS)) {
      expect(r.scale.length, name).toBe(7);
      expect(r.scale[0]).toBe('S');
      for (const n of [...r.nyas, ...r.skipUp, ...r.andolan]) expect(r.scale, `${name} ${n}`).toContain(n);
      const semis = r.scale.map((s) => SWARA[s]);
      expect([...semis].sort((a, b) => a - b), name).toEqual(semis);
    }
    expect(RAGAS.todi.scale).toEqual(['S', 'r', 'g', 'M', 'P', 'd', 'N']);
    expect(RAGAS.yaman.scale).toContain('M');
    expect(RAGAS.bhairav.scale).toContain('d');
  });

  it('lists degrees across octaves, sorted, ending on the upper Sa', () => {
    const d = degrees(RAGAS.yaman, -1, 1);
    expect(d.length).toBe(22);
    expect(d[0]).toEqual({ swara: 'S', semi: -12 });
    expect(d[d.length - 1]).toEqual({ swara: 'S', semi: 24 });
    for (let i = 1; i < d.length; i++) expect(d[i].semi).toBeGreaterThan(d[i - 1].semi);
  });
});

describe('makePhrase', () => {
  it('only uses notes of the raga, stays in range and ends held on a resting note', () => {
    for (const name of Object.keys(RAGAS)) {
      const raga = RAGAS[name];
      const rand = prng(42);
      for (let k = 0; k < 200; k++) {
        const ph = makePhrase(rand, raga, { low: -5, high: 14, start: (k % 12) - 2, density: (k % 4) / 3 });
        expect(ph.length).toBeGreaterThanOrEqual(3);
        for (const n of ph) {
          expect(raga.scale, name).toContain(n.swara);
          expect(n.semi).toBeGreaterThanOrEqual(-5);
          expect(n.semi).toBeLessThanOrEqual(14);
          expect(n.len).toBeGreaterThanOrEqual(1);
          expect(((n.semi % 12) + 12) % 12).toBe(SWARA[n.swara]);
        }
        const last = ph[ph.length - 1];
        expect(raga.nyas).toContain(last.swara);
        expect(last.len).toBeGreaterThanOrEqual(Math.max(...ph.slice(0, -1).map((n) => n.len)));
        expect(last.glide).toBe(true);
      }
    }
  });

  it('is deterministic for a seed and busier at higher density', () => {
    const a = makePhrase(prng(7), RAGAS.todi, { density: 0.2 });
    const b = makePhrase(prng(7), RAGAS.todi, { density: 0.2 });
    expect(a).toEqual(b);
    const avg = (density) => {
      const rand = prng(9);
      let sum = 0;
      let n = 0;
      for (let k = 0; k < 300; k++) for (const x of makePhrase(rand, RAGAS.todi, { density }).slice(0, -1)) (sum += x.len), n++;
      return sum / n;
    };
    expect(avg(0.9)).toBeLessThan(avg(0.5));
    expect(avg(0.5)).toBeLessThan(avg(0.1));
  });

  it('marks andolan notes (Todi sways on komal Re, Ga, Dha)', () => {
    const rand = prng(3);
    let seen = 0;
    for (let k = 0; k < 100; k++) {
      for (const n of makePhrase(rand, RAGAS.todi)) {
        expect(n.andolan).toBe(['r', 'g', 'd'].includes(n.swara));
        seen += n.andolan ? 1 : 0;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('climbs past Pa in Yaman (skipUp) more often than it lands on it going up', () => {
    const rand = prng(11);
    let upToPa = 0;
    let up = 0;
    for (let k = 0; k < 400; k++) {
      const ph = makePhrase(rand, RAGAS.yaman, { maxNotes: 7 });
      for (let i = 1; i < ph.length - 1; i++) {
        if (ph[i].semi > ph[i - 1].semi) {
          up++;
          if (ph[i].swara === 'P') upToPa++;
        }
      }
    }
    expect(up).toBeGreaterThan(100);
    expect(upToPa / up).toBeLessThan(0.05);
  });
});

describe('talas', () => {
  it('has one bol per beat and every bol maps to known strokes', () => {
    for (const [name, t] of Object.entries(TALAS)) {
      expect(t.bols.length, name).toBe(t.beats);
      for (const b of t.bols) {
        expect(BOL_STROKES[b], `${name} ${b}`).toBeTruthy();
        for (const s of BOL_STROKES[b]) expect(STROKES).toContain(s);
      }
    }
  });

  it('is silent at level 0 and gets denser with each level', () => {
    for (const [name, t] of Object.entries(TALAS)) {
      for (const sub of [2, 4]) {
        expect(strokesPerCycle(t, sub, 0), name).toBe(0);
        const counts = [1, 2, 3].map((lv) => strokesPerCycle(t, sub, lv));
        expect(counts[0]).toBeGreaterThan(0);
        expect(counts[1]).toBeGreaterThan(counts[0]);
        expect(counts[2]).toBeGreaterThan(counts[1]);
      }
    }
  });

  it('always strikes sam (the first beat) with the bass, and adds the mridangam thom at full density', () => {
    const k = TALAS.keherwa;
    for (const lv of [1, 2, 3]) expect(strokesAt(k, 0, 4, lv)).toContain('ge');
    expect(strokesAt(k, 0, 4, 3)).toContain('thom');
    expect(strokesAt(k, 0, 4, 2)).not.toContain('thom');
    // the next cycle's sam too
    expect(strokesAt(k, k.beats * 4, 4, 1)).toContain('ge');
  });

  it('runs a tirakita into sam at level 3 with 16th-note steps', () => {
    const k = TALAS.keherwa;
    const last = (k.beats - 1) * 4;
    const run = [1, 2, 3].map((o) => strokesAt(k, last + o, 4, 3)[0]);
    expect(run).toEqual(['te', 'ke', 'na']);
    expect(strokesAt(k, last + 1, 4, 2)).toEqual([]);
  });

  it('the seeded prng is deterministic and in [0, 1)', () => {
    const a = prng(5);
    const b = prng(5);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});
