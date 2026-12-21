import { describe, expect, it } from 'vitest';
import { BRAZIER_PARTS, FLAME_TYPE, breath, flameInstances, flameSeed, flicker, hash11, noise1, toneOf } from './flames.js';

const STRIDE = 12;
const typesOf = ({ arr, count }) => Array.from({ length: count }, (_, i) => arr[i * STRIDE + 6]);

describe('the painted fire', () => {
  it('seeds are stable per position, spread over 0..1', () => {
    expect(flameSeed(6, -7)).toBe(flameSeed(6, -7));
    expect(flameSeed(6, -7)).not.toBe(flameSeed(-6, -7));
    const seeds = [];
    for (let i = 0; i < 200; i++) seeds.push(flameSeed(i * 1.3 - 40, (i % 17) * 2.1));
    for (const s of seeds) {
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThan(1);
    }
    const mean = seeds.reduce((a, b) => a + b, 0) / seeds.length;
    expect(mean).toBeGreaterThan(0.35);
    expect(mean).toBeLessThan(0.65);
  });
  it('the noise and the breath stay in range, move smoothly and never stand still', () => {
    for (let x = -5; x < 5; x += 0.37) {
      expect(hash11(x)).toBeGreaterThanOrEqual(0);
      expect(hash11(x)).toBeLessThan(1);
      expect(Math.abs(noise1(x + 0.01) - noise1(x))).toBeLessThan(0.05);
    }
    let lo = 1;
    let hi = 0;
    for (let t = 0; t < 30; t += 1 / 30) {
      const b = breath(t, 0.37);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThanOrEqual(1);
      lo = Math.min(lo, b);
      hi = Math.max(hi, b);
    }
    expect(hi - lo).toBeGreaterThan(0.25);
    // two flames are not in step
    let diff = 0;
    for (let t = 0; t < 10; t += 0.1) diff += Math.abs(breath(t, 0.1) - breath(t, 0.6));
    expect(diff / 100).toBeGreaterThan(0.05);
  });
  it('a light flickers with its flame, and a steady light does not', () => {
    expect(flicker(3.2, 0.5, 0)).toBe(1);
    for (let t = 0; t < 10; t += 0.13) {
      const f = flicker(t, 0.5, 0.4);
      expect(f).toBeGreaterThanOrEqual(0.6 - 1e-9);
      expect(f).toBeLessThanOrEqual(1);
      expect(f).toBeCloseTo(1 - 0.4 * (1 - breath(t, 0.5)), 10);
    }
  });
  it('a brazier carries its flame, halo, coals, smoke, embers, sparks and floor glow; a lamp stays light', () => {
    const b = flameInstances([{ x: 6, y: 1.6, z: -7, s: 0.85, floor: 0 }]);
    expect(b.counts.flame).toBe(1);
    expect(b.counts.halo).toBe(1);
    expect(b.counts.coals).toBe(1);
    expect(b.counts.pool).toBe(1);
    expect(b.counts.smoke).toBe(BRAZIER_PARTS.smoke.length);
    expect(b.counts.ember).toBe(BRAZIER_PARTS.embers.length + BRAZIER_PARTS.after.length); // the embers and their after-sparks
    expect(b.counts.spark).toBe(BRAZIER_PARTS.sparks.length);
    const l = flameInstances([{ x: 1, y: 0.7, z: 2, s: 0.2, tone: 'candle' }]);
    expect(l.counts.flame).toBe(1);
    expect(l.counts.pool + l.counts.coals + l.counts.spark).toBe(0);
    expect(l.count).toBeLessThanOrEqual(4);
    expect(l.arr[8]).toBe(toneOf('candle'));
  });
  it('draws in order: floor glow, coals, halo, smoke, flames, embers on top', () => {
    const list = [
      { x: 6, y: 1.6, z: -7, s: 0.85, floor: 0 },
      { x: -6, y: 1.5, z: -4, s: 0.62, floor: 0, tone: 'violet' },
      { x: 1, y: 0.7, z: 2, s: 0.2 },
    ];
    const t = typesOf(flameInstances(list));
    const rank = { [FLAME_TYPE.pool]: 0, [FLAME_TYPE.coals]: 1, [FLAME_TYPE.halo]: 2, [FLAME_TYPE.smoke]: 3, [FLAME_TYPE.flame]: 4, [FLAME_TYPE.ember]: 5, [FLAME_TYPE.spark]: 5 };
    for (let i = 1; i < t.length; i++) expect(rank[t[i]]).toBeGreaterThanOrEqual(rank[t[i - 1]]);
  });
  it('a brazier has one heat column, and every after-spark follows a real ember', () => {
    const { arr, count } = flameInstances([{ x: 6, y: 1.6, z: -7, s: 0.85, floor: 0 }]);
    const rows = Array.from({ length: count }, (_, i) => Array.from(arr.slice(i * STRIDE, i * STRIDE + STRIDE)));
    const smoke = rows.filter((r) => r[6] === FLAME_TYPE.smoke);
    expect(smoke.filter((r) => r[9] === 1).length).toBe(1);
    const embers = rows.filter((r) => r[6] === FLAME_TYPE.ember && r[9] === 0);
    const after = rows.filter((r) => r[6] === FLAME_TYPE.ember && r[9] > 0);
    expect(after.length).toBe(BRAZIER_PARTS.after.length);
    for (const a of after) {
      expect([1, 2]).toContain(a[9]);
      expect(embers.some((e) => Math.abs(e[4] - a[4]) < 1e-6 && e[10] === a[10])).toBe(true);
    }
  });
  it('the low tier draws a brazier with far fewer parts', () => {
    const { arr, count } = flameInstances([{ x: 6, y: 1.6, z: -7, s: 0.85, floor: 0 }]);
    let low = 0;
    for (let i = 0; i < count; i++) if (arr[i * STRIDE + 7] <= 0) low++;
    expect(low).toBeLessThan(count / 2);
    expect(low).toBeGreaterThanOrEqual(1 + 1 + 4); // the flame, its halo, a few embers
  });
});
