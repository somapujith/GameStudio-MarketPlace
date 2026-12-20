import { describe, expect, it } from 'vitest';
import { createPool, remaining, spawn, stepPool } from './pool.js';
import { SHAPE_FLOATS, coneAngle, fillArea, swingArc, writeTelegraph } from './shapes.js';
import { GIVER_COLOURS, pickupColour, pickupModel } from './pickups.js';

describe('particle pools', () => {
  it('spawn, age and swap-remove the dead without growing', () => {
    const p = createPool(4);
    spawn(p, 0, 1, 0, 1, 0, 0, 0.1, 0.1, 1, 1, 1);
    spawn(p, 0, 1, 0, 0, 0, 0, 1, 0.1, 1, 1, 1);
    expect(p.n).toBe(2);
    stepPool(p, 0.05);
    expect(p.x[0]).toBeCloseTo(0.05);
    expect(remaining(p, 1)).toBeCloseTo(0.95);
    stepPool(p, 0.06);
    expect(p.n).toBe(1); // the short-lived one died, the other moved into its slot
    expect(p.life[0]).toBe(1);
  });
  it('recycles the oldest particle when full', () => {
    const p = createPool(3);
    for (let i = 0; i < 3; i++) spawn(p, i, 0, 0, 0, 0, 0, 1, 0.1, 1, 1, 1);
    const at = spawn(p, 9, 0, 0, 0, 0, 0, 1, 0.1, 1, 1, 1);
    expect(p.n).toBe(3);
    expect(at).toBe(0);
    expect(p.x[0]).toBe(9);
  });
  it('gravity bounces off the floor', () => {
    const p = createPool(1);
    spawn(p, 0, 0.1, 0, 0, -3, 0, 2, 0.1, 1, 1, 1, 0, 0, 9.8);
    for (let i = 0; i < 30; i++) stepPool(p, 1 / 60);
    expect(p.y[0]).toBeGreaterThanOrEqual(0.0199);
  });
});

describe('telegraphs', () => {
  const buf = () => new Float32Array(SHAPE_FLOATS);
  it('the fill grows from nothing to the full shape as t goes 0 to 1', () => {
    for (const tg of [{ shape: 'circle', r: 2 }, { shape: 'line', len: 6, w: 1 }, { shape: 'cone', r: 3, w: 1.2 }]) {
      const e = buf();
      const f = buf();
      const areas = [0, 0.5, 1].map((t) => {
        const res = writeTelegraph({ ...tg, t }, e, f);
        expect(res.edge).toBeGreaterThan(0);
        expect(res.edge * 3).toBeLessThanOrEqual(SHAPE_FLOATS);
        return fillArea(f, res.fill);
      });
      expect(areas[0]).toBe(0);
      expect(areas[1]).toBeGreaterThan(0);
      expect(areas[2]).toBeGreaterThan(areas[1]);
    }
  });
  it('full fills match the shapes', () => {
    const e = buf();
    const f = buf();
    const c = writeTelegraph({ shape: 'circle', r: 2, t: 1 }, e, f);
    expect(fillArea(f, c.fill)).toBeCloseTo(Math.PI * 4, 0);
    const l = writeTelegraph({ shape: 'line', len: 6, w: 1, t: 1 }, e, f);
    expect(fillArea(f, l.fill)).toBeCloseTo(6, 5);
    const k = writeTelegraph({ shape: 'cone', r: 3, w: 1, t: 1 }, e, f);
    expect(fillArea(f, k.fill)).toBeCloseTo(0.5 * 9 * 1, 1);
  });
  it('a line runs forward (+z) from its origin, so turning it by the facing points it at the target', () => {
    const e = buf();
    const f = buf();
    const l = writeTelegraph({ shape: 'line', len: 5, w: 0.6, t: 1 }, e, f);
    let maxZ = -Infinity;
    for (let i = 0; i < l.fill; i++) maxZ = Math.max(maxZ, f[i * 3 + 2]);
    expect(maxZ).toBeCloseTo(5);
  });
  it('a cone given a width in metres converts it to an angle', () => {
    expect(coneAngle({ w: 1.2, r: 3 })).toBeCloseTo(1.2);
    expect(coneAngle({ w: 8, r: 4 })).toBeCloseTo(2 * Math.atan(1));
  });
});

describe('slash arcs', () => {
  it('strike 1 and 2 sweep opposite ways, strike 3 is wider and heavier', () => {
    const a = swingArc(1);
    const b = swingArc(2);
    const c = swingArc(3);
    expect(Math.sign(a.a1 - a.a0)).toBe(-Math.sign(b.a1 - b.a0));
    expect(Math.abs(c.a1 - c.a0)).toBeGreaterThan(Math.abs(a.a1 - a.a0));
    expect(c.r1).toBeGreaterThan(a.r1);
    expect(c.heavy).toBe(true);
    expect(swingArc(1, true).heavy).toBe(true);
  });
});

describe('reward pickups', () => {
  it('maps reward kinds to models and colours', () => {
    expect(pickupModel('lotus')).toBe('lotus');
    expect(pickupModel('blessing')).toBe('shrine');
    expect(pickupModel('deva')).toBe('shrine');
    expect(pickupModel('punya')).toBe('seeds');
    expect(pickupModel('gold')).toBe('coins');
    expect(pickupModel('soma')).toBe('soma');
    expect(pickupModel('forge')).toBe('forge');
    expect(pickupModel('ashtadhatu')).toBe('ingot');
    expect(pickupModel('next-realm')).toBe(null);
    expect(pickupColour('blessing', 'agni')).toBe(GIVER_COLOURS.agni);
    expect(pickupColour('blessing', 'vishasura')).toBe(GIVER_COLOURS.vishasura);
    expect(pickupColour('lotus')).toMatch(/^#/);
  });
});
