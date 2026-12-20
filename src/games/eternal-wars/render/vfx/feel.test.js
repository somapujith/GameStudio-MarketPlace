import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { STEP } from '../../game/config.js';
import { TIMESCALE, createTimeScale, durationOf } from '../../sim/timescale.js';
import { DEFIANCE_PUNCH, LAST_KILL_PUNCH, RUMBLE, createFeel, lastKillSeq, lastKillVignette, playRumble, stepLastKill } from './feel.js';
import { NUM, NUM_COLOURS, addNumber, alphaOf, avoidPush, classifyHit, createNumbers, numberText, offsetOf, popScale, stepNumbers } from './numbers.js';
import { BAR, barStyle, createBar, stepBar } from './bars.js';
import { slashTangent } from './slashes.js';
import { recoilAt } from '../actors/shells.js';

function fakeCtx({ reduced = false } = {}) {
  const events = [];
  const systems = [];
  const ctx = {
    quality: { tier: 'medium', reducedMotion: reduced },
    feel: createTimeScale({ step: STEP }),
    systems,
    addSystem: (s) => systems.push(s),
    emit: (type, d) => events.push({ type, d }),
    save: { get: () => null },
    sim: { state: { shake: 0 } },
  };
  return { ctx, events, systems };
}

describe('feel: hit-stop, the last kill, rumble', () => {
  it('an impact dips the time-scale by its weight (half as deep with reduced motion)', () => {
    const { ctx } = fakeCtx();
    const feel = createFeel({ ctx, root: new THREE.Group() });
    const spy = vi.spyOn(ctx.feel, 'trigger');
    feel.onEvent('impact', { weight: 'heavy' });
    expect(spy).toHaveBeenCalledWith('heavy', { reduced: false });
    ctx.feel.advance(STEP);
    ctx.feel.advance(STEP);
    expect(ctx.feel.scale).toBeCloseTo(TIMESCALE.heavy.scale, 3);
    const r = fakeCtx({ reduced: true });
    const f2 = createFeel({ ctx: r.ctx, root: new THREE.Group() });
    f2.onEvent('impact', { weight: 'heavy' });
    r.ctx.feel.advance(STEP);
    r.ctx.feel.advance(STEP);
    expect(r.ctx.feel.scale).toBeCloseTo(0.55, 3);
  });

  it('the last kill: start after 0.15 s with the camera punch, end when time is back, vignette in between', () => {
    const { ctx, events, systems } = fakeCtx();
    const feel = createFeel({ ctx, root: new THREE.Group() });
    feel.onEvent('last-kill', { x: 2, z: -3 });
    const sys = systems[0];
    let t = 0;
    const at = {};
    let maxVig = 0;
    while (t < 2) {
      ctx.feel.advance(STEP);
      sys.update(STEP, ctx, true);
      feel.update(STEP);
      maxVig = Math.max(maxVig, feel.state().vignette);
      t += STEP;
      for (const e of events.splice(0)) if (!at[`${e.type}:${e.d.phase || ''}`]) at[`${e.type}:${e.d.phase || ''}`] = { t, d: e.d };
    }
    expect(at['feel:lastkill:start'].t).toBeCloseTo(TIMESCALE.lastKill.delay, 1);
    expect(at['feel:lastkill:start'].d).toMatchObject({ x: 2, z: -3 });
    expect(at['camera:punch:'].d).toEqual(LAST_KILL_PUNCH);
    expect(at['feel:lastkill:end'].t).toBeCloseTo(durationOf(TIMESCALE.lastKill), 1);
    expect(maxVig).toBeGreaterThan(0.9);
    expect(feel.state().vignette).toBeLessThan(0.05);
    expect(LAST_KILL_PUNCH).toEqual({ zoom: 1.1, in: 0.08, hold: 0.45, out: 0.4 });
  });

  it('a new chamber ends a running sequence and drops the slow motion; menus hold it', () => {
    const { ctx, events, systems } = fakeCtx();
    const feel = createFeel({ ctx, root: new THREE.Group() });
    feel.onEvent('last-kill', { x: 0, z: 0 });
    for (let i = 0; i < 20; i++) systems[0].update(STEP, ctx, true);
    const t = feel.state().seq.t;
    systems[0].update(STEP, ctx, false);
    expect(feel.state().seq.t).toBe(t);
    feel.onEvent('chamber', {});
    expect(events.some((e) => e.type === 'feel:lastkill' && e.d.phase === 'end')).toBe(true);
    expect(ctx.feel.active).toBe(false);
    expect(feel.state().seq).toBe(null);
  });

  it('death defiance: a near-freeze and a small punch', () => {
    const { ctx, events } = fakeCtx();
    const feel = createFeel({ ctx, root: new THREE.Group() });
    feel.onEvent('player-revive', {});
    ctx.feel.advance(STEP);
    expect(ctx.feel.scale).toBeLessThan(0.01);
    expect(events.find((e) => e.type === 'camera:punch').d).toEqual(DEFIANCE_PUNCH);
    expect(DEFIANCE_PUNCH.zoom).toBe(1.03);
    expect(DEFIANCE_PUNCH.in).toBe(0.045);
  });

  it('shake left over in a slow motion decays in screen time', () => {
    const { ctx, systems } = fakeCtx();
    createFeel({ ctx, root: new THREE.Group() });
    ctx.feel.trigger('lastKill');
    for (let i = 0; i < 20; i++) ctx.feel.advance(STEP);
    ctx.sim.state.shake = 0.5;
    systems[0].update(STEP, ctx, true);
    expect(ctx.sim.state.shake).toBeLessThan(0.5);
  });

  it('rumble: every pad that can, guarded against everything', () => {
    const play = vi.fn(() => Promise.reject(new Error('busy')));
    const nav = { getGamepads: () => [null, { connected: true, vibrationActuator: { playEffect: play } }, { connected: true }] };
    expect(playRumble(nav, RUMBLE.heavy)).toBe(1);
    expect(play).toHaveBeenCalledWith('dual-rumble', { startDelay: 0, duration: 80, weakMagnitude: 0.5, strongMagnitude: 0.35 });
    expect(playRumble(null, RUMBLE.heavy)).toBe(0);
    expect(playRumble({ getGamepads: () => { throw new Error('no'); } }, RUMBLE.light)).toBe(0);
    expect(playRumble({ getGamepads: () => [{ vibrationActuator: { playEffect: () => { throw new Error('x'); } } }] }, RUMBLE.light)).toBe(0);
    for (const k of ['light', 'heavy', 'veryHeavy', 'hurt', 'block', 'lastKill', 'defiance']) {
      expect(RUMBLE[k].strong).toBeLessThanOrEqual(1);
      expect(RUMBLE[k].ms).toBeGreaterThan(0);
    }
  });

  it('no rumble with reduced motion', () => {
    const play = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { getGamepads: () => [{ connected: true, vibrationActuator: { playEffect: play } }] });
    const a = fakeCtx({ reduced: true });
    createFeel({ ctx: a.ctx, root: new THREE.Group() }).onEvent('impact', { weight: 'heavy' });
    expect(play).not.toHaveBeenCalled();
    const b = fakeCtx();
    createFeel({ ctx: b.ctx, root: new THREE.Group() }).onEvent('impact', { weight: 'heavy' });
    expect(play).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('the sequence and its vignette as pure steps', () => {
    const s = lastKillSeq();
    expect(stepLastKill(s, 0.1)).toBe(null);
    expect(stepLastKill(s, 0.06)).toBe('start');
    expect(lastKillVignette(s)).toBeGreaterThan(0);
    stepLastKill(s, 0.3);
    expect(lastKillVignette(s)).toBe(1);
    expect(stepLastKill(s, 2)).toBe('end');
    expect(lastKillVignette(s)).toBe(0);
  });
});

describe('damage numbers (pure)', () => {
  const rand = () => 0.3;
  it('classifies hits: heavy and crit bigger, ticks small, shields show the shield glyph, the prince in coral', () => {
    expect(classifyHit({ target: 'enemy', amount: 12, element: 'physical', source: 'strike' })).toMatchObject({ kind: 'enemy', size: 'normal', colour: NUM_COLOURS.physical });
    expect(classifyHit({ target: 'enemy', amount: 28, heavy: true, source: 'strike' }).size).toBe('heavy');
    expect(classifyHit({ target: 'enemy', amount: 30, crit: true }).size).toBe('big');
    expect(classifyHit({ target: 'enemy', amount: 3, element: 'fire', source: 'status' })).toMatchObject({ kind: 'tick', size: 'small', colour: NUM_COLOURS.fire });
    expect(classifyHit({ target: 'enemy', amount: 0, blocked: true }).kind).toBe('block');
    expect(classifyHit({ target: 'player', amount: 9, source: 'spear' })).toMatchObject({ kind: 'player', colour: NUM_COLOURS.player });
    expect(classifyHit({ target: 'enemy', amount: 0 })).toBe(null);
    expect(NUM.size.heavy).toBeGreaterThan(NUM.size.normal);
    expect(NUM.size.big).toBeGreaterThan(NUM.size.heavy);
  });

  it('rapid hits on one target stack into one number; another target gets its own', () => {
    const nums = createNumbers(8);
    const a = addNumber(nums, { target: 'e1', x: 0, y: 2, z: 0, amount: 12, kind: 'enemy', size: 'normal', colour: '#fff', rand });
    stepNumbers(nums, 0.2);
    const b = addNumber(nums, { target: 'e1', x: 0, y: 2, z: 0, amount: 12, kind: 'enemy', size: 'normal', colour: '#fff', rand });
    expect(b).toBe(a);
    expect(numberText(a)).toBe('24');
    expect(a.repop).toBe(1);
    const c = addNumber(nums, { target: 'e2', x: 1, y: 2, z: 0, amount: 7.4, kind: 'enemy', size: 'normal', colour: '#fff', rand });
    expect(c).not.toBe(a);
    expect(numberText(c)).toBe('7');
    stepNumbers(nums, NUM.stackWindow + 0.05);
    const d = addNumber(nums, { target: 'e2', x: 1, y: 2, z: 0, amount: 5, kind: 'enemy', size: 'normal', colour: '#fff', rand });
    expect(d).not.toBe(c);
  });

  it('a full pool recycles the oldest; numbers die at the end of their life', () => {
    const nums = createNumbers(2);
    const a = addNumber(nums, { target: 'a', x: 0, y: 0, z: 0, amount: 1, kind: 'enemy', size: 'normal', rand });
    addNumber(nums, { target: 'b', x: 0, y: 0, z: 0, amount: 1, kind: 'enemy', size: 'normal', rand });
    const c = addNumber(nums, { target: 'c', x: 0, y: 0, z: 0, amount: 1, kind: 'enemy', size: 'normal', rand });
    expect(c).toBe(a);
    stepNumbers(nums, NUM.lifeBig + 0.1);
    expect(nums.list.every((n) => !n.alive)).toBe(true);
  });

  it('pops past full size, rises on an arc and fades; reduced motion only rises slowly', () => {
    const n = { alive: true, age: 0.06, life: 0.9, repop: 0, vx: 0.3, push: 0 };
    expect(popScale(n)).toBeGreaterThan(1.3);
    n.age = 0.5;
    expect(popScale(n)).toBe(1);
    expect(popScale({ ...n, age: 0.06 }, true)).toBe(1);
    const o = offsetOf(n);
    expect(o.y).toBeGreaterThan(0.5);
    expect(o.x).toBeCloseTo(0.15, 5);
    expect(offsetOf(n, true).x).toBe(0);
    expect(alphaOf({ alive: true, age: 0.5, life: 0.9 })).toBe(1);
    expect(alphaOf({ alive: true, age: 0.85, life: 0.9 })).toBeLessThan(0.3);
    expect(numberText({ kind: 'heal', value: 5 })).toBe('+5');
    expect(numberText({ kind: 'block', value: 0 })).toBe('#');
    expect(numberText({ kind: 'enemy', value: 0.3 })).toBe('1');
  });

  it('a number over the prince is pushed sideways off him, away from his centre', () => {
    // prince: x 0, from y -0.2 to 0.3, half-width 0.05 (NDC); number at x 0.02, y 0.1, half-size 0.04 x 0.03
    const push = avoidPush(0.02, 0.1, 0.04, 0.03, 0, -0.2, 0.3, 0.05, 10);
    expect(push).toBeCloseTo((0.09 - 0.02) * 10, 5);
    expect(avoidPush(-0.02, 0.1, 0.04, 0.03, 0, -0.2, 0.3, 0.05, 10)).toBeLessThan(0);
    expect(avoidPush(0.5, 0.1, 0.04, 0.03, 0, -0.2, 0.3, 0.05, 10)).toBe(0);
    expect(avoidPush(0, 0.6, 0.04, 0.03, 0, -0.2, 0.3, 0.05, 10)).toBe(0);
  });
});

describe('enemy health bars (pure)', () => {
  it('appear when damaged, chip away after a beat, fade after a few seconds', () => {
    const b = createBar();
    stepBar(b, 1, 0.1);
    expect(b.alpha).toBe(0); // never hit: no bar
    stepBar(b, 0.6, 1 / 60);
    expect(b.hp).toBeCloseTo(0.6, 5);
    expect(b.trail).toBe(1);
    expect(b.flash).toBeGreaterThan(0.8);
    for (let i = 0; i < 10; i++) stepBar(b, 0.6, 1 / 60);
    expect(b.alpha).toBe(1);
    expect(b.trail).toBe(1); // still holding
    for (let i = 0; i < 60; i++) stepBar(b, 0.6, 1 / 60);
    expect(b.trail).toBeCloseTo(0.6, 2); // drained in well under a second
    for (let i = 0; i < Math.ceil((BAR.show + BAR.fadeOut) * 60); i++) stepBar(b, 0.6, 1 / 60);
    expect(b.alpha).toBe(0);
  });

  it('a heal lifts the trail with it; death drains and fades; hidden hides', () => {
    const b = createBar();
    stepBar(b, 0.5, 1 / 60);
    stepBar(b, 0.8, 1 / 60);
    expect(b.trail).toBeGreaterThanOrEqual(0.8);
    stepBar(b, 0, 1 / 60, { alive: false });
    for (let i = 0; i < 90; i++) stepBar(b, 0, 1 / 60, { alive: false });
    expect(b.alpha).toBe(0);
    const h = createBar();
    stepBar(h, 0.5, 1 / 60);
    for (let i = 0; i < 40; i++) stepBar(h, 0.5, 1 / 60, { hidden: true });
    expect(h.alpha).toBe(0);
  });

  it('style bits: armour for the shield brute, elite for an elite chamber', () => {
    expect(barStyle('spear', false)).toBe(0);
    expect(barStyle('brute', false)).toBe(1);
    expect(barStyle('dancer', true)).toBe(2);
    expect(barStyle('brute', true)).toBe(3);
  });
});

describe('ink slashes and recoil', () => {
  it('the slash follows the swing arc: swing 2 cuts the other way; the cut is across the line to the prince', () => {
    const sw = { combo: 1, heavy: false, x: 0, z: 0, fx: 0, fz: -1 };
    const t1 = { ...slashTangent(sw, 0, -1.5) };
    const t2 = { ...slashTangent({ ...sw, combo: 2 }, 0, -1.5) };
    expect(Math.hypot(t1.x, t1.z)).toBeCloseTo(1, 5);
    expect(t1.x * t2.x + t1.z * t2.z).toBeCloseTo(-1, 5);
    // straight ahead the blade travels sideways (perpendicular to the prince -> target line)
    expect(Math.abs(t1.z)).toBeLessThan(1e-6);
    expect(slashTangent({ ...sw, combo: 3, heavy: true }, 0, -1.5).drop).toBeLessThan(0);
  });

  it('recoil shoves out and comes back, shivering; nothing after 0.3 s', () => {
    const o = recoilAt(0.04, 0.2);
    expect(o.along).toBeCloseTo(0.2, 5);
    expect(recoilAt(0.2, 0.2).along).toBeLessThan(0.05);
    expect(recoilAt(0.4, 0.2).along).toBe(0);
    expect(Math.abs(recoilAt(0.009, 0.2).across)).toBeGreaterThan(0);
  });
});
