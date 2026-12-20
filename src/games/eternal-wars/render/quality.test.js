import { describe, expect, it } from 'vitest';
import { QUALITY, TIERS, mapTierCap, needsTarget, pixelRatioFor, prefOf, shareOf, tierAbove, tierBelow, tierConfig } from './quality.js';
import { pickLights } from './lights.js';
import { doorOpen, emblemKind, rewardColor, GIVER_COLOR } from './arena/gates.js';
import { transitionPose } from './transitions.js';
import { CAM } from './camera.js';

describe('tiers', () => {
  it('has low, medium and high, each with every knob', () => {
    expect(TIERS).toEqual(['low', 'medium', 'high']);
    const keys = Object.keys(QUALITY.medium).sort().join();
    for (const t of TIERS) expect(Object.keys(QUALITY[t]).sort().join()).toBe(keys);
  });

  it('gets cheaper toward low on every cost knob', () => {
    const { low, medium, high } = QUALITY;
    for (const k of ['pixelRatio', 'pixelBudget', 'msaa', 'points', 'lampShare', 'gems', 'backdrop', 'dust']) {
      expect(low[k]).toBeLessThanOrEqual(medium[k]);
      expect(medium[k]).toBeLessThanOrEqual(high[k]);
    }
    expect(low.msaa).toBe(0); // low draws straight to the canvas
    expect(low.hull).toBe(false);
  });

  it('maps the gfx layer caps onto this ladder', () => {
    expect(mapTierCap('lite')).toBe('low');
    expect(mapTierCap('low')).toBe('low');
    expect(mapTierCap('high')).toBe('high');
    expect(mapTierCap('bogus')).toBe('low');
    expect(tierConfig('nope')).toBe(QUALITY.medium);
    expect(prefOf('high')).toBe('high');
    expect(prefOf(null)).toBe('auto');
    expect(tierBelow('low')).toBe('low');
    expect(tierAbove('high')).toBe('high');
    expect(tierAbove('low')).toBe('medium');
  });

  it('caps the pixel ratio by the device and the pixel budget', () => {
    expect(pixelRatioFor(QUALITY.high, { w: 1280, h: 720, dpr: 1 })).toBe(1);
    expect(pixelRatioFor(QUALITY.high, { w: 1280, h: 720, dpr: 2 })).toBe(1.5);
    const r = pixelRatioFor(QUALITY.low, { w: 2560, h: 1440, dpr: 2 });
    expect(2560 * 1440 * r * r).toBeLessThanOrEqual(QUALITY.low.pixelBudget * 1e6 + 1);
    expect(pixelRatioFor(QUALITY.low, { w: 8000, h: 8000, dpr: 1 })).toBe(0.5);
  });

  it('draws through a target only for MSAA or a lowered resolution', () => {
    expect(needsTarget(QUALITY.low, 1)).toBe(false);
    expect(needsTarget(QUALITY.low, 0.8)).toBe(true);
    expect(needsTarget(QUALITY.medium, 1)).toBe(true);
  });

  it('shares instanced items evenly', () => {
    expect(shareOf(100, 0.45)).toBe(45);
    expect(shareOf(3, 0.01)).toBe(1);
    expect(shareOf(0, 1)).toBe(0);
  });
});

describe('light picking', () => {
  it('keeps the strongest sources near the look point', () => {
    const src = [
      { x: 0, z: 0, r: 5, intensity: 1 },
      { x: 30, z: 0, r: 5, intensity: 1 },
      { x: 1, z: 1, r: 5, intensity: 1 },
      { x: 50, z: 50, r: 5, intensity: 3 },
      { x: -2, z: 0, r: 6, intensity: 1 },
    ];
    const picked = pickLights(src, 0, 0, 3);
    expect(picked.sort()).toEqual([0, 2, 4]);
    expect(pickLights(src, 0, 0, 0)).toEqual([]);
    expect(pickLights(src, 0, 0, 10)).toHaveLength(5);
  });
});

describe('gates', () => {
  it('is shut until the run lists the door (and an entry can hold it shut)', () => {
    expect(doorOpen(null, 'a')).toBe(false);
    expect(doorOpen([], 'a')).toBe(false);
    expect(doorOpen([{ exitId: 'a', reward: { kind: 'gold' } }], 'a')).toBe(true);
    expect(doorOpen([{ exitId: 'a', reward: { kind: 'gold' } }], 'b')).toBe(false);
    expect(doorOpen([{ exitId: 'a', open: false }], 'a')).toBe(false);
  });

  it('shows the right emblem and colour for each reward', () => {
    expect(emblemKind({ kind: 'deva', giver: 'indra' })).toBe('orb');
    expect(emblemKind({ kind: 'blessing', giver: 'vishasura' })).toBe('orb');
    expect(emblemKind({ kind: 'crown' })).toBe('crown');
    expect(emblemKind({ kind: 'elite' })).toBe('crown');
    for (const k of ['punya', 'gold', 'lotus', 'soma', 'forge']) expect(emblemKind({ kind: k })).toBe(k);
    expect(emblemKind({ kind: 'boss' })).toBe(null);
    expect(emblemKind(null)).toBe(null);
    expect(rewardColor({ kind: 'deva', giver: 'agni' })).toBe(GIVER_COLOR.agni);
    expect(rewardColor({ kind: 'deva', giver: 'varuna' })).toBe(GIVER_COLOR.varuna);
    expect(rewardColor({ kind: 'asura', giver: 'vishasura' })).toBe(GIVER_COLOR.vishasura);
  });
});

describe('transitions', () => {
  const game = { x: 0, y: 0, z: 0, dist: CAM.dist, pitch: CAM.pitch, yaw: 0, fov: CAM.fov };
  it('starts every out-phase on the game pose at full light and ends every in-phase there', () => {
    for (const kind of ['descent', 'rebirth', 'chamber', 'slice-end']) {
      const o = transitionPose(kind, 'out', 0, game, { gate: { x: 0, z: -10 }, door: { x: 4, z: -9 } });
      expect(o.weight).toBeCloseTo(0, 6);
      expect(o.exposure).toBeCloseTo(1, 6);
      const i = transitionPose(kind, 'in', 1, game, { entry: { x: 0, z: 7 }, pool: { x: 0, z: 5 } });
      expect(i.weight).toBeCloseTo(0, 6);
      expect(i.exposure).toBeCloseTo(1, 6);
    }
  });

  it('dives into the gate in the dark for the descent, and rises from below in Paataala', () => {
    const o = transitionPose('descent', 'out', 1, game, { gate: { x: -8, z: -10 } });
    expect(o.weight).toBeCloseTo(1, 6);
    expect(o.exposure).toBeCloseTo(0, 6);
    expect(o.pose.x).toBe(-8);
    expect(o.pose.dist).toBeLessThan(game.dist / 4);
    const i = transitionPose('descent', 'in', 0, game, { entry: { x: 0, z: 7 } });
    expect(i.weight).toBeCloseTo(1, 6);
    expect(i.pose.pitch).toBeLessThan(0); // looking up at the gem ceiling
  });

  it('lifts from the pool after a rebirth', () => {
    const i = transitionPose('rebirth', 'in', 0, game, { pool: { x: 2, z: 5 } });
    expect(i.pose.x).toBe(2);
    expect(i.pose.z).toBe(5);
    expect(i.pose.dist).toBeLessThan(10);
  });
});
