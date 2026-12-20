// Calibration (ARCHITECTURE.md slice 1, "Numbers"): a scripted average player fighting 3-wave Paataala chambers built from balance.json
// must lose about BAL.combat.pressure[0] = 0.52 health per second of fighting, and a chamber must last 25-55 s.
// The reasoning behind the numbers is in tuning.js (CALIBRATION). If you change tuning.js or the AI, run this and update the notes.
import { describe, expect, it } from 'vitest';
import BAL from '../data/balance.json';
import { runChamber } from './testkit.js';

function batch(skill, n) {
  let time = 0;
  let damage = 0;
  let deaths = 0;
  let inRange = 0;
  const [lo, hi] = BAL.combat.targets.combat_seconds;
  for (let seed = 1; seed <= n; seed++) {
    // depths 1..3: the three chambers of slice 1
    const r = runChamber({ seed, skill, depth: 1 + (seed % 3) });
    time += r.time;
    damage += r.damage;
    if (r.dead) deaths++;
    if (r.time >= lo && r.time <= hi) inRange++;
  }
  return { pressure: damage / time, meanTime: time / n, deaths, inRange: inRange / n };
}

describe('calibration against balance.json', () => {
  const average = batch('average', 48);

  it(`an average player loses about ${BAL.combat.pressure[0]} health per second of fighting in Paataala`, () => {
    const target = BAL.combat.pressure[0];
    expect(average.pressure).toBeGreaterThan(target * 0.85);
    expect(average.pressure).toBeLessThan(target * 1.15);
    expect(average.deaths).toBe(0);
  });

  it(`a chamber lasts ${BAL.combat.targets.combat_seconds.join('-')} s`, () => {
    const [lo, hi] = BAL.combat.targets.combat_seconds;
    expect(average.meanTime).toBeGreaterThan(lo);
    expect(average.meanTime).toBeLessThan(hi);
    expect(average.inRange).toBeGreaterThanOrEqual(0.75);
  });

  it('skill matters: a novice takes more damage than an average player, an expert less', () => {
    const novice = batch('novice', 48);
    const expert = batch('expert', 48);
    expect(novice.pressure).toBeGreaterThan(average.pressure * 1.2);
    expect(expert.pressure).toBeLessThan(average.pressure * 0.85);
  });
});
