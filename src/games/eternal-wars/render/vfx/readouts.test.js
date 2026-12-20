// The read-outs over foes (UI agent): the guard row and status badges of the enemy bars, the words of the damage numbers.
import { describe, expect, it } from 'vitest';
import { BAR, STATUS_ORDER, badgeLook, createBar, guardLeft, guardRowBox, statusBadges, stepBar, stepGuard } from './bars.js';
import { GLYPHS, NUM, WORDS, addNumber, createNumbers, numberText, offsetOf, popScale, shudderOf, stepNumbers } from './numbers.js';
import { ENEMY } from '../../sim/tuning.js';

describe('enemy bars: the guard row', () => {
  it("reads a shielded foe's guard; others have none", () => {
    expect(guardLeft({ kind: 'spear' })).toBeNull();
    expect(guardLeft({ kind: 'brute' })).toBe(1);
    expect(guardLeft({ kind: 'brute', _guard: ENEMY.brute.guard / 2 })).toBeCloseTo(0.5, 5);
    expect(guardLeft({ kind: 'brute', _guard: 99 })).toBe(0);
    expect(guardLeft({ kind: 'brute', guard: 1, guardMax: 4 })).toBe(0.25); // a published guard wins
  });
  it('a blow on the shield drops a segment at once (and keeps the bar up); a break holds it empty, then it mends', () => {
    const b = createBar();
    stepGuard(b, 1, 0.016);
    expect(b.guard).toBe(1);
    stepGuard(b, 4 / 6, 0.016);
    expect(b.guard).toBeCloseTo(4 / 6, 5);
    expect(b.gFlash).toBeGreaterThan(0.9);
    expect(b.since).toBe(0);
    stepBar(b, 1, 0.016);
    expect(b.alpha).toBeGreaterThan(0); // the blocked blow showed the bar
    b.broken = BAR.breakShow;
    stepGuard(b, 1, 0.5);
    expect(b.guard).toBe(0); // the sim reset its count, but the guard is down
    stepGuard(b, 1, BAR.breakShow);
    expect(b.broken).toBe(0);
    for (let i = 0; i < 60; i++) stepGuard(b, 1, 1 / 60);
    expect(b.guard).toBe(1);
  });
  it('the row leans with the bar: its slanted edges continue the bar body edges', () => {
    const w = 1.9;
    const pip = BAR.h * 1.05;
    const box = guardRowBox(w, pip);
    expect(box.dy).toBeCloseTo(BAR.h / 2 + BAR.guardGap + BAR.guardH / 2, 6);
    // the bar's left body edge at height y (from the bar bottom, bar-local x from its left): pip + 0.45 y
    const rowLeftAtBottom = w / 2 + box.dx - box.w / 2; // bar-local
    expect(rowLeftAtBottom).toBeCloseTo(pip + 0.45 * (BAR.h + BAR.guardGap), 6);
    const rowRightAtBottom = rowLeftAtBottom + box.w - 0.45 * BAR.guardH;
    const barRightAtThatHeight = w - 0.45 * BAR.h + 0.45 * (BAR.h + BAR.guardGap);
    expect(rowRightAtBottom).toBeCloseTo(barRightAtThatHeight, 6);
  });
});

describe('enemy bars: status badges', () => {
  it('lists the running statuses in a fixed order', () => {
    expect(STATUS_ORDER).toEqual(['burn', 'shock', 'slow', 'weaken']);
    expect(statusBadges({ burn: 0, slow: 1.2, weaken: 0, shock: 0.4 }).map((b) => b.id)).toEqual(['shock', 'slow']);
    expect(statusBadges({ weaken: 2 })[0]).toEqual({ id: 'weaken', t: 2, cell: 3 });
    expect(statusBadges(null)).toEqual([]);
  });
  it('a badge pops in, sits still, and blinks in its last half second', () => {
    expect(badgeLook(0.1, 2).s).toBeGreaterThan(1.3);
    expect(badgeLook(0.5, 2)).toEqual({ s: 1, a: 1 });
    expect(badgeLook(0.1, 2, true).s).toBe(1); // reduced motion: no pop
    const blink = [0.05, 0.11, 0.17, 0.23, 0.3].map((t) => badgeLook(1, t).a);
    expect(Math.min(...blink)).toBeLessThan(0.6);
    expect(Math.max(...blink)).toBeGreaterThan(0.9);
  });
});

describe('damage numbers: words and crits', () => {
  it('has every letter of its words in the atlas', () => {
    for (const w of Object.values(WORDS)) {
      expect(w.text.length).toBeLessThanOrEqual(NUM.glyphsPer);
      for (const ch of w.text) expect(GLYPHS).toContain(ch);
    }
  });
  it('a word never stacks with a number, rises straight up and stamps in from bigger', () => {
    const nums = createNumbers(8);
    const rand = () => 0.3;
    const n = addNumber(nums, { target: 'e1', x: 0, y: 2, z: 0, amount: 12, kind: 'enemy', size: 'normal', rand });
    const w = addNumber(nums, { target: 'e1', x: 0, y: 2, z: 0, amount: 0, kind: 'word', text: 'BREAK!', size: 'heavy', rand });
    expect(w).not.toBe(n);
    expect(numberText(w)).toBe('BREAK!');
    expect(addNumber(nums, { target: 'e1', x: 0, y: 2, z: 0, kind: 'word', text: 'BREAK!', rand })).not.toBe(w);
    stepNumbers(nums, 0.02);
    expect(popScale(w)).toBeGreaterThan(1.75);
    stepNumbers(nums, 0.5);
    const o = offsetOf(w);
    expect(o.x).toBe(0);
    expect(o.y).toBeGreaterThan(0.4);
    expect(w.life).toBe(NUM.lifeBig);
  });
  it('a crit shudders as it lands, then holds still; nothing else does', () => {
    const c = { crit: true, age: 0.012, kind: 'enemy' };
    expect(Math.abs(shudderOf(c))).toBeGreaterThan(0.02);
    expect(shudderOf({ ...c, age: 0.3 })).toBe(0);
    expect(shudderOf({ ...c, crit: false })).toBe(0);
    expect(shudderOf(c, true)).toBe(0);
    expect(popScale({ crit: true, age: 0.06, repop: 0, kind: 'enemy' })).toBeGreaterThan(popScale({ crit: false, age: 0.06, repop: 0, kind: 'enemy' }));
  });
});
