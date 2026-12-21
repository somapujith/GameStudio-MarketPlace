// The read-outs over foes (UI agent): the guard row and status badges of the enemy bars, the words of the damage numbers.
import { describe, expect, it } from 'vitest';
import { BAR, STATUS_ORDER, badgeLook, createBar, guardLeft, guardRowBox, statusBadges, stepBar, stepGuard } from './bars.js';
import { GLYPHS, NUM, NUM_COLOURS, PROFILES, WORDS, addNumber, alphaOf, bez, createNumbers, numberText, offsetOf, popScale, shrinkOf, stepNumbers, tintOf } from './numbers.js';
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

describe('enemy bars: the recent-damage chunk', () => {
  it('the fill jumps at once; the pale chunk waits 0.25 s after the LATEST hit, then drains a full bar in 0.39 s', () => {
    const b = createBar();
    stepBar(b, 1, 0.016);
    stepBar(b, 0.8, 0.016);
    expect(b.hp).toBe(0.8);
    expect(b.trail).toBe(1);
    for (let i = 0; i < 12; i++) stepBar(b, 0.8, 0.016); // 0.19 s
    stepBar(b, 0.6, 0.016); // another hit: the wait starts again, the chunk grows
    for (let i = 0; i < 13; i++) stepBar(b, 0.6, 0.016);
    expect(b.trail).toBe(1);
    for (let i = 0; i < 4; i++) stepBar(b, 0.6, 0.016);
    expect(b.trail).toBeLessThan(1);
    const full = createBar();
    stepBar(full, 1, 0.016);
    stepBar(full, 0, 0.001);
    let t = 0;
    while (full.trail > 0 && t < 2) {
      stepBar(full, 0, 0.004);
      t += 0.004;
    }
    expect(t - BAR.hold).toBeGreaterThan(0.36);
    expect(t - BAR.hold).toBeLessThan(0.42);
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
  it('a crit is 1.8x a number, lands crimson, collapses to half size in 75 ms and turns gold', () => {
    const nums = createNumbers(8);
    const rand = () => 0.5;
    const c = addNumber(nums, { target: 'e1', source: 'strike', x: 0, y: 2, z: 0, amount: 30, kind: 'enemy', size: 'big', colour: NUM_COLOURS.crit, crit: true, rand });
    expect(NUM.size.big / NUM.size.normal).toBeCloseTo(1.8, 5);
    expect(numberText(c)).toBe('30!');
    const t0 = tintOf(c);
    stepNumbers(nums, c.hold + PROFILES.crit.shrinkAt + PROFILES.crit.shrinkDur + 0.001);
    expect(shrinkOf(c)).toBeCloseTo(0.5, 5);
    stepNumbers(nums, 0.5);
    const t1 = tintOf(c);
    expect(t1[1]).toBeGreaterThan(t0[1]); // red -> gold: green comes up
    expect(c.life).toBeGreaterThan(1);
    expect(c.life).toBeLessThanOrEqual(NUM.lifeBig);
    // a crit never merges, not even with another crit of the same source
    const c2 = addNumber(nums, { target: 'e1', source: 'strike', x: 0, y: 2, z: 0, amount: 30, kind: 'enemy', size: 'big', crit: true, rand });
    expect(c2).not.toBe(c);
  });
});

describe('damage numbers: hold, merge, columns, the drift (kit/MOTION.md)', () => {
  const rand = () => 0.75;
  const hit = (nums, o) => addNumber(nums, { target: 'e1', source: 'strike', x: 0, y: 2, z: 0, amount: 10, kind: 'enemy', size: 'normal', colour: '#ffffff', rand, ...o });
  it('same-source hits inside the hold merge into one number that pulses 1.1x and holds 0.5 s past the latest hit', () => {
    const nums = createNumbers(8);
    const a = hit(nums);
    expect(a.hold).toBe(NUM.stackWindow);
    stepNumbers(nums, 0.2);
    expect(hit(nums)).toBe(a);
    expect(numberText(a)).toBe('20');
    expect(a.hold).toBeCloseTo(0.7, 5);
    stepNumbers(nums, 0.11);
    expect(a.repop).toBe(0); // the pulse snapped back in 0.1 s
    stepNumbers(nums, 0.3);
    expect(hit(nums, { amount: 5 })).toBe(a); // still holding (0.61 s < 0.7 s)
    expect(numberText(a)).toBe('25');
    stepNumbers(nums, 0.6);
    expect(hit(nums)).not.toBe(a); // let go: a fresh number
  });
  it('a different source opens the next column: 0, +, -, three to a row, rows going up', () => {
    const nums = createNumbers(12);
    const a = hit(nums, { source: 'strike' });
    const b = hit(nums, { source: 'cast' });
    const c = hit(nums, { source: 'special' });
    const d = hit(nums, { source: 'dash' });
    expect([a.col, b.col, c.col, d.col]).toEqual([0, NUM.colX, -NUM.colX, 0]);
    expect(d.row).toBeCloseTo(NUM.rowY, 5);
    expect(hit(nums, { target: 'e2', source: 'cast' }).col).toBe(0); // another foe starts its own
    stepNumbers(nums, NUM.stackWindow + 0.01); // all let go: the next starts at column 0 again
    expect(hit(nums, { source: 'zap' }).col).toBe(0);
  });
  it('holds still, then drifts up and aside on a jump-hang-glide curve, shrinks to 0.75 and cools to ink while it fades', () => {
    const nums = createNumbers(4);
    const n = hit(nums);
    stepNumbers(nums, 0.2);
    expect(offsetOf(n)).toEqual({ x: 0, y: 0 }); // holding
    expect(shrinkOf(n)).toBe(1);
    stepNumbers(nums, 0.05 + 0.15);
    const early = offsetOf(n).y;
    expect(early).toBeGreaterThan(0.3 * PROFILES.enemy.rise); // the jump: a third of the rise in 0.15 s
    expect(Math.abs(offsetOf(n).x)).toBeGreaterThan(0);
    expect(shrinkOf(n)).toBeCloseTo(0.875, 5); // halfway down to 0.75
    stepNumbers(nums, 0.2);
    expect(shrinkOf(n)).toBe(0.75);
    expect(offsetOf(n).y - early).toBeLessThan(early * 0.6); // the hang: the next 0.2 s rise little more
    expect(tintOf(n)[0]).toBeLessThan(0.5); // cooling to ink
    expect(alphaOf(n)).toBeLessThan(1);
    expect(n.life).toBeCloseTo(0.8, 5);
    stepNumbers(nums, 0.3);
    expect(n.alive).toBe(false);
    expect(bez(0, 0.99, 0.1)).toBe(0);
    expect(bez(1, 0.99, 0.1)).toBe(1);
    expect(bez(0.3, 0.99, 0.1)).toBeGreaterThan(0.45);
  });
  it('lands with one instant punch (no growing in), and reduced motion has none of it', () => {
    const nums = createNumbers(4);
    const n = hit(nums);
    expect(popScale(n)).toBeGreaterThan(1.3);
    stepNumbers(nums, 0.18);
    expect(popScale(n)).toBe(1);
    expect(popScale({ ...n, age: 0 }, true)).toBe(1);
    stepNumbers(nums, 0.3);
    expect(shrinkOf(n, true)).toBe(1);
    expect(offsetOf(n, true).x).toBe(0);
    expect(alphaOf({ alive: true, age: 0, life: 0.8 })).toBe(1); // no fade in
  });
});
