import { describe, expect, it } from 'vitest';
import { bandCorners, bandStrips, cliffSkirt, clearOf, lavaRect, lavaStrip, medallionSpot, panelSpots, scatterDecals, tileGrid, tileOf } from './layout.js';
import { insideConvex } from './geometry.js';
import { sampleChamber } from '../samples.js';

const rng = (seed = 1) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
/** y of the normal of triangle k of an indexed position list (> 0: facing up). */
const ny = (pos, idx, k) => {
  const p = (i) => [pos[idx[i] * 3], pos[idx[i] * 3 + 1], pos[idx[i] * 3 + 2]];
  const [a, b, c] = [p(k), p(k + 1), p(k + 2)];
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return u[2] * v[0] - u[0] * v[2];
};
const combat = sampleChamber('combat3', 7);
const hall = sampleChamber('hall');

describe('tile grid', () => {
  it('starts the first whole tile just inside the band', () => {
    const g = tileGrid(combat.floor, 2.2, 1);
    expect(g.origin).toEqual([-11, -8]);
    expect(tileOf(g, -11 + 0.1, -8 + 0.1)).toEqual([0, 0]);
    expect(tileOf(g, -11 + 2.3, -8 - 0.1)).toEqual([1, -1]);
  });
});

describe('border band', () => {
  it('runs along every edge, inner corners inside the floor, u centred on the edge', () => {
    const strips = bandStrips(combat.floor, 1);
    expect(strips).toHaveLength(combat.floor.length);
    for (const s of strips) {
      expect(insideConvex(combat.floor, s.ia.x, s.ia.z)).toBe(true);
      expect(s.ua).toBeCloseTo(-s.len / 2, 5);
      expect(s.ub).toBeCloseTo(s.len / 2, 5);
      expect(Math.abs(s.uib - s.uia)).toBeLessThan(s.len); // the inner edge of a mitred strip is shorter
    }
  });
  it('puts a rosette on each corner, inside the floor', () => {
    const c = bandCorners(combat.floor, 1);
    expect(c).toHaveLength(8);
    for (const p of c) expect(insideConvex(combat.floor, p.x, p.z)).toBe(true);
  });
});

describe('medallion, panels, decals', () => {
  it('centres the medallion and keeps it clear of obstacles and stations', () => {
    const m = medallionSpot(combat, { r: 3, inset: 1.4 });
    expect(m).not.toBeNull();
    expect(clearOf(combat, m.x, m.z, m.r, { obstacle: 0.1, hazard: 0.2, exit: 1.5, station: 0.1, entry: -10 })).toBe(true);
    const h = medallionSpot(hall, { at: { x: 0, z: -1.2 }, r: 3.4, minR: 2.2 });
    expect(h).not.toBeNull();
    for (const s of hall.stations) expect(Math.hypot(s.x - h.x, s.z - h.z)).toBeGreaterThan(h.r + s.r);
  });
  it('places inset panels in mirror pairs on whole tiles inside the band, off the medallion', () => {
    const grid = tileGrid(combat.floor, 2.2, 1);
    const med = medallionSpot(combat, { r: 3, inset: 1.4 });
    const p = panelSpots(combat, grid, { count: 4, band: 1, medallion: med, rnd: rng(3) });
    expect(p.length % 2).toBe(0);
    expect(p.length).toBeGreaterThan(0);
    for (const q of p) {
      const [i, j] = tileOf(grid, q.x, q.z);
      expect(q.x).toBeCloseTo(grid.origin[0] + (i + 0.5) * 2.2, 5);
      expect(q.z).toBeCloseTo(grid.origin[1] + (j + 0.5) * 2.2, 5);
      expect(Math.hypot(q.x - med.x, q.z - med.z)).toBeGreaterThan(med.r);
    }
  });
  it('scatters the same decals for the same seed, inside the floor and off the obstacles, hazards and exits', () => {
    const a = scatterDecals(combat, { count: 14, rnd: rng(9) });
    const b = scatterDecals(combat, { count: 14, rnd: rng(9) });
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(8);
    for (const d of a) {
      expect(insideConvex(combat.floor, d.x, d.z)).toBe(true);
      for (const o of combat.obstacles) expect(Math.hypot(o.x - d.x, o.z - d.z)).toBeGreaterThan(o.r);
      for (const e of combat.exits) expect(Math.hypot(e.x - d.x, e.z - d.z)).toBeGreaterThan(1.6);
      for (const h of combat.hazards) expect(d.x > h.x0 && d.x < h.x1 && d.z > h.z0 && d.z < h.z1).toBe(false);
    }
    for (let i = 0; i < a.length; i++) for (let k = i + 1; k < a.length; k++) expect(Math.hypot(a[i].x - a[k].x, a[i].z - a[k].z)).toBeGreaterThan(2);
  });
  it('keeps decals off the inset panels', () => {
    const avoid = [{ x: 0, z: 0, size: 6 }];
    for (const d of scatterDecals(combat, { count: 20, rnd: rng(4), avoid })) expect(Math.abs(d.x) < 3 + d.size / 2 && Math.abs(d.z) < 3 + d.size / 2).toBe(false);
  });
});

describe('molten channels', () => {
  it('a strip has the bank distance 0 at both banks and half the width in the middle, every triangle facing up', () => {
    const s = lavaStrip([{ x: 0, z: 0 }, { x: 0, z: 4 }, { x: 1, z: 8 }], 2);
    expect(s.banks.slice(0, 3)).toEqual([0, 1, 0]);
    for (let k = 0; k < s.indices.length; k += 3) expect(ny(s.positions, s.indices, k)).toBeGreaterThan(0);
    expect(s.uvs[s.uvs.length - 1]).toBeGreaterThan(8); // along: metres
  });
  it('a rect pool: outer ring at bank 0, the skeleton at half the short side, every triangle facing up', () => {
    const r = lavaRect(-2, 1, 3, 2);
    expect(r.banks).toEqual([0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5]);
    for (let k = 0; k < r.indices.length; k += 3) expect(ny(r.positions, r.indices, k)).toBeGreaterThanOrEqual(0);
    const up = [];
    for (let k = 0; k < r.indices.length; k += 3) up.push(ny(r.positions, r.indices, k));
    expect(up.filter((v) => v > 0).length).toBe(6); // a 5 x 1 rect: its skeleton is a line, the rest are zero-area
  });
});

describe('cliff skirt', () => {
  it('falls from the rim, closes its ring and faces outward whatever the winding', () => {
    for (const poly of [combat.floor, [...combat.floor].reverse()]) {
      const s = cliffSkirt(poly, { top: -0.5, depth: 6, rnd: rng(2) });
      const ys = s.positions.filter((_, i) => i % 3 === 1);
      expect(Math.max(...ys)).toBeCloseTo(-0.5, 5);
      expect(Math.min(...ys)).toBeCloseTo(-0.5 - 1.2 - 6, 5);
      // the first quad of the first ring: its normal points away from the centre
      const P = (i) => [s.positions[i * 3], s.positions[i * 3 + 1], s.positions[i * 3 + 2]];
      const [a, b, c] = [P(s.indices[0]), P(s.indices[1]), P(s.indices[2])];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const mid = [(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3];
      expect(n[0] * mid[0] + n[2] * mid[1]).toBeGreaterThan(0);
    }
  });
});
