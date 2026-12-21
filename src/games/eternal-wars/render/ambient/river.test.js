import { describe, expect, it } from 'vitest';
import { lampBob, riverLine } from './river.js';
import { mistSheets } from './mist.js';
import { noiseTile } from './noise.js';
import { hallChamber, combatChamber, arrivalChamber } from '../../run/chambers.js';
import { insideConvex } from '../arena/geometry.js';
import { QUALITY } from '../quality.js';

const hall = hallChamber();

describe('the river Vaitarani', () => {
  it('runs round the near sides of the hall, outside the floor, and past both ends', () => {
    const line = riverLine(hall.floor);
    expect(line.length).toBeGreaterThanOrEqual(4);
    for (const p of line) expect(insideConvex(hall.floor, p.x, p.z)).toBe(false);
    // the near sides face the camera (+x +z): the whole line lies on that side of the room
    const mid = line[Math.floor(line.length / 2)];
    expect(mid.x + mid.z).toBeGreaterThan(10);
    // consecutive points step along it (no jump back across the room)
    for (let i = 1; i < line.length; i++) expect(Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z)).toBeLessThan(25);
  });
  it('bobs a floating lamp gently, never in step with its neighbour', () => {
    const o = {};
    let maxY = 0;
    let diff = 0;
    for (let t = 0; t < 20; t += 0.1) {
      lampBob(t, 0.2, o);
      maxY = Math.max(maxY, Math.abs(o.y));
      expect(Math.abs(o.rx)).toBeLessThan(0.1);
      expect(Math.hypot(o.dx, o.dz)).toBeLessThan(0.32); // circles ~0.2 m
      const a = o.y;
      diff += Math.abs(a - lampBob(t, 0.7, {}).y);
    }
    expect(maxY).toBeGreaterThan(0.01);
    expect(maxY).toBeLessThan(0.05);
    expect(diff / 200).toBeGreaterThan(0.005);
  });
});

describe('the low mist', () => {
  it('lies beyond the near edges, as many sheets as the tier asks (none on low)', () => {
    expect(mistSheets(hall, QUALITY.low.mist)).toEqual([]);
    for (const [ch, realm, arrival] of [[hall, 'hall', false], [combatChamber(1, { realm: 'paataala', depth: 2, doors: 2 }), 'paataala', false], [arrivalChamber(1, {}), 'paataala', true]]) {
      const list = mistSheets(ch, QUALITY.high.mist, { realm, arrival });
      expect(list.length).toBeGreaterThan(0);
      expect(list.length).toBeLessThanOrEqual(QUALITY.high.mist);
      for (const s of list) {
        expect(insideConvex(ch.floor, s.x, s.z)).toBe(false);
        expect(s.y).toBeLessThan(0); // low: over the water / down in the abyss, under the floor
      }
      expect(mistSheets(ch, 2, { realm, arrival }).length).toBeLessThanOrEqual(2);
      expect(mistSheets(ch, 3, { realm, arrival })).toEqual(mistSheets(ch, 3, { realm, arrival }));
    }
  });
});

describe('the ambient noise tile', () => {
  it('stays in range, varies, and wraps seamlessly (a repeat-wrapped texture shows no seam)', () => {
    const n = 64;
    const t = noiseTile(n, 8, 3);
    let lo = 255;
    let hi = 0;
    for (const v of t) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    expect(hi - lo).toBeGreaterThan(120);
    for (let y = 0; y < n; y++) expect(Math.abs(t[y * n] - t[y * n + n - 1])).toBeLessThan(24); // the last column runs into the first
    for (let x = 0; x < n; x++) expect(Math.abs(t[x] - t[(n - 1) * n + x])).toBeLessThan(24);
    expect(noiseTile(n, 8, 3)).toEqual(t);
  });
});
