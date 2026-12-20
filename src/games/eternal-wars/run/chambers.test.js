import { describe, expect, it } from 'vitest';
import BAL from '../data/balance.json';
import { arrivalChamber, budgetFor, combatChamber, hallChamber, insideConvex, octagon, planWaves, POINTS, waveCountFor } from './chambers.js';
import { createRng } from '../game/rng.js';

const extent = (floor) => ({
  minX: Math.min(...floor.map((p) => p.x)),
  maxX: Math.max(...floor.map((p) => p.x)),
  minZ: Math.min(...floor.map((p) => p.z)),
  maxZ: Math.max(...floor.map((p) => p.z)),
});

function checkConvex(floor) {
  let sign = 0;
  for (let i = 0; i < floor.length; i++) {
    const a = floor[i];
    const b = floor[(i + 1) % floor.length];
    const c = floor[(i + 2) % floor.length];
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) continue;
    if (!sign) sign = Math.sign(cross);
    expect(Math.sign(cross)).toBe(sign);
  }
}

describe('insideConvex', () => {
  it('works for either winding and honours the margin', () => {
    const f = octagon(24, 18, 4);
    const r = [...f].reverse();
    for (const poly of [f, r]) {
      expect(insideConvex(poly, 0, 0)).toBe(true);
      expect(insideConvex(poly, 11.9, 0)).toBe(true);
      expect(insideConvex(poly, 11.9, 0, 0.5)).toBe(false);
      expect(insideConvex(poly, 13, 0)).toBe(false);
      expect(insideConvex(poly, 11.5, 8.5)).toBe(false); // a cut corner
    }
  });
});

describe('hall of Yama', () => {
  const h = hallChamber();
  it('is about 30 x 22 m with every slice station inside the floor', () => {
    const e = extent(h.floor);
    expect(e.maxX - e.minX).toBe(30);
    expect(e.maxZ - e.minZ).toBe(22);
    checkConvex(h.floor);
    expect(h.stations.map((s) => s.id).sort()).toEqual(['desk', 'gate', 'pool', 'rack', 'throne', 'wheel']);
    for (const s of h.stations) expect(insideConvex(h.floor, s.x, s.z, 0.3)).toBe(true);
  });
  it('spawns the prince at the pool and puts the gate on the far wall', () => {
    const pool = h.stations.find((s) => s.id === 'pool');
    expect(h.entry).toEqual({ x: pool.x, z: pool.z });
    expect(h.exits).toHaveLength(1);
    expect(h.exits[0].z).toBe(extent(h.floor).minZ);
    expect(h.realm).toBe('hall');
    expect(h.waves).toEqual([]);
  });
});

describe('combat chambers', () => {
  const opts = [];
  for (let seed = 1; seed <= 150; seed++) for (const depth of [1, 2, 3]) opts.push([seed * 7919, { depth, doors: 1 + (seed % 3), elite: seed % 5 === 0, last: depth === 3 && seed % 2 === 0 }]);

  it('are deterministic for a seed and differ between seeds', () => {
    expect(combatChamber(42, { depth: 2, doors: 3 })).toEqual(combatChamber(42, { depth: 2, doors: 3 }));
    expect(combatChamber(42, { depth: 2 })).not.toEqual(combatChamber(43, { depth: 2 }));
  });

  it('are valid: convex floor, entry at the bottom, exits on the far wall, obstacles and spawns clear', () => {
    for (const [seed, o] of opts) {
      const ch = combatChamber(seed, o);
      const e = extent(ch.floor);
      checkConvex(ch.floor);
      expect(e.maxX - e.minX).toBeGreaterThan(21);
      expect(e.maxX - e.minX).toBeLessThan(27);
      expect(e.maxZ - e.minZ).toBeGreaterThan(16);
      expect(e.maxZ - e.minZ).toBeLessThan(20);
      expect(insideConvex(ch.floor, ch.entry.x, ch.entry.z, 0.5)).toBe(true);
      expect(ch.entry.z).toBeGreaterThan(e.maxZ - 3);
      // exits: 1..3 on the far wall (-z), inside its flat edge, one sealed gate on the last chamber
      expect(ch.exits.length).toBe(o.last ? 1 : o.doors);
      if (o.last) expect(ch.exits[0].sealed).toBe(true);
      const far = ch.floor.filter((p) => Math.abs(p.z - e.minZ) < 1e-9);
      const fx0 = Math.min(...far.map((p) => p.x));
      const fx1 = Math.max(...far.map((p) => p.x));
      for (const x of ch.exits) {
        expect(x.z).toBeCloseTo(e.minZ, 6);
        expect(x.x).toBeGreaterThan(fx0 + 0.5);
        expect(x.x).toBeLessThan(fx1 - 0.5);
        expect([x.fx, x.fz]).toEqual([0, -1]);
      }
      // obstacles: inside, apart, clear of the entry, the exits and the reward spot
      for (const ob of ch.obstacles) {
        expect(insideConvex(ch.floor, ob.x, ob.z, ob.r)).toBe(true);
        expect(Math.hypot(ob.x - ch.entry.x, ob.z - ch.entry.z)).toBeGreaterThan(ob.r + 2);
        expect(Math.hypot(ob.x - ch.rewardAt.x, ob.z - ch.rewardAt.z)).toBeGreaterThan(ob.r + 1.5);
        for (const x of ch.exits) expect(Math.hypot(ob.x - x.x, ob.z - x.z)).toBeGreaterThan(ob.r + 2);
        for (const ob2 of ch.obstacles) if (ob2 !== ob) expect(Math.hypot(ob.x - ob2.x, ob.z - ob2.z)).toBeGreaterThan(ob.r + ob2.r);
      }
      for (const h of ch.hazards) {
        for (const [x, z] of [[h.x0, h.z0], [h.x1, h.z1], [h.x0, h.z1], [h.x1, h.z0]]) expect(insideConvex(ch.floor, x, z)).toBe(true);
      }
      // spawns: inside with a margin, off obstacles and hazards, away from the entry
      expect(ch.waves.length).toBeGreaterThanOrEqual(1);
      expect(ch.waves.length).toBeLessThanOrEqual(3);
      for (const wave of ch.waves) {
        expect(wave.length).toBeGreaterThan(0);
        for (const s of wave) {
          expect(['spear', 'brute', 'dancer']).toContain(s.kind);
          expect(insideConvex(ch.floor, s.x, s.z, 0.8)).toBe(true);
          for (const ob of ch.obstacles) expect(Math.hypot(s.x - ob.x, s.z - ob.z)).toBeGreaterThan(ob.r + 0.5);
          for (const h of ch.hazards) expect(s.x >= h.x0 && s.x <= h.x1 && s.z >= h.z0 && s.z <= h.z1).toBe(false);
          expect(Math.hypot(s.x - ch.entry.x, s.z - ch.entry.z)).toBeGreaterThanOrEqual(5.9);
        }
      }
      expect(ch.kind).toBe(o.elite ? 'elite' : 'combat');
    }
  });

  it('fill the balance.json budget: base + per_chamber x depth (x1.5 elite), waves = ceil(budget / 8) capped at 3', () => {
    const b = BAL.combat.budget;
    expect(budgetFor(1)).toBeCloseTo(b.base + b.per_chamber, 9);
    expect(budgetFor(3, true)).toBeCloseTo((b.base + 3 * b.per_chamber) * BAL.run.elite.budget_multiplier, 9);
    for (let seed = 1; seed < 300; seed++) {
      for (const [depth, elite] of [[1, false], [2, false], [3, false], [3, true]]) {
        const budget = budgetFor(depth, elite);
        const waves = planWaves(createRng(seed), budget, depth);
        expect(waves.length).toBe(waveCountFor(budget));
        const pts = waves.flat().reduce((s, k) => s + POINTS[k], 0);
        expect(Math.abs(pts - budget)).toBeLessThanOrEqual(2.5);
      }
    }
  });

  it('use every Paataala enemy across many chambers', () => {
    const seen = new Set();
    for (let s = 1; s < 40; s++) for (const k of combatChamber(s, { depth: 2 }).waves.flat()) seen.add(k.kind);
    expect([...seen].sort()).toEqual(['brute', 'dancer', 'spear']);
  });
});

describe('the Paataala arrival', () => {
  it('has no enemies, Vishasura, a reward spot and doors on the far wall', () => {
    for (let s = 1; s < 30; s++) {
      const ch = arrivalChamber(s, { doors: 1 + (s % 3) });
      expect(ch.waves).toEqual([]);
      expect(ch.kind).toBe('reward');
      expect(ch.realm).toBe('paataala');
      expect(ch.exits.length).toBe(1 + (s % 3));
      const e = extent(ch.floor);
      for (const x of ch.exits) expect(x.z).toBe(e.minZ);
      const v = ch.stations.find((st) => st.id === 'vishasura');
      expect(insideConvex(ch.floor, v.x, v.z, 1)).toBe(true);
      expect(insideConvex(ch.floor, ch.rewardAt.x, ch.rewardAt.z, 1)).toBe(true);
      expect(Math.hypot(v.x - ch.rewardAt.x, v.z - ch.rewardAt.z)).toBeGreaterThan(4);
    }
  });
});
