import { describe, expect, it } from 'vitest';
import { CAST_KINDS, EVENT_TYPES, GIVERS, THROTTLE, cueFor, swingPitch } from './sfxMap.js';
import { CUES } from './synth.js';

const env = { px: 0, pz: 0, hpFrac: 1 };

describe('event -> sound mapping', () => {
  it('every listened event maps to a cue that exists (with a representative payload)', () => {
    const payloads = {
      swing: { combo: 1, x: 0, z: 0 }, hit: { target: 'enemy', x: 1, z: 0 }, kill: { x: 0, z: 0 }, dash: {}, cast: { kind: 'fire' },
      special: { charge: 1 }, 'player-hurt': { amount: 5, hp: 50 }, 'player-dead': {}, telegraph: { x: 0, z: 0 }, spawn: { x: 0, z: 0 },
      heal: {}, chain: {}, projectile: { owner: 'enemy', kind: 'spear' }, zone: { kind: 'fire', owner: 'enemy' }, wave: { index: 0 },
      cleared: {}, 'boss-phase': {}, 'run:begin': {}, 'run:offer': {}, 'run:blessing': { blessing: { giver: 'indra' } }, 'run:reward': {}, 'run:reward-ready': { reward: { type: 'blessing', giver: 'agni', x: 0, z: 0 } },
      'run:doors': {}, 'run:door': {}, 'dialogue:line': { speaker: 'yama' }, transition: { kind: 'descent', phase: 'out', duration: 1.6 },
      'ui:hover': {}, 'ui:click': {}, 'ui:open': {}, impact: { weight: 'heavy', x: 1, z: 0 }, 'last-kill': { x: 0, z: 0 }, 'ui:sound': { id: 'confirm' },
    };
    for (const type of EVENT_TYPES) {
      const c = cueFor(type, payloads[type], env);
      expect(c, type).toBeTruthy();
      expect(CUES[c.cue], `${type} -> ${c.cue}`).toBeTruthy();
      expect(c.priority).toBeGreaterThanOrEqual(1);
      expect(c.priority).toBeLessThanOrEqual(6);
      expect(c.gain).toBeGreaterThan(0);
      expect(['sfx', 'ui']).toContain(c.bus);
    }
  });

  it('impacts layer by weight; blocks and hurts stay silent here; the last kill has its sting', () => {
    const w = ['light', 'heavy', 'veryHeavy'].map((weight) => cueFor('impact', { weight, x: 0, z: 0 }, env));
    expect(w.map((c) => c.args.weight)).toEqual(['light', 'heavy', 'veryHeavy']);
    expect(w[2].priority).toBeGreaterThan(w[1].priority);
    expect(w[1].priority).toBeGreaterThan(w[0].priority);
    expect(cueFor('impact', { weight: 'block' }, env)).toBe(null);
    expect(cueFor('impact', { weight: 'hurt' }, env)).toBe(null);
    const lk = cueFor('last-kill', { boss: false }, env);
    expect(lk.cue).toBe('lastKill');
    expect(lk.priority).toBe(6);
  });

  it('ui:sound ids map to short UI-bus cues; an unknown id is silent', () => {
    for (const id of ['hover', 'confirm', 'back', 'open', 'close', 'tick', 'error', 'reward']) {
      const c = cueFor('ui:sound', { id }, env);
      expect(c, id).toBeTruthy();
      expect(CUES[c.cue], id).toBeTruthy();
      expect(c.bus).toBe('ui');
      expect(THROTTLE[c.key] || THROTTLE[`ui:${id}`], id).toBeTruthy();
      const d = typeof CUES[c.cue].dur === 'function' ? CUES[c.cue].dur({}) : CUES[c.cue].dur;
      expect(d, id).toBeLessThanOrEqual(1.5);
    }
    expect(cueFor('ui:sound', { id: 'nope' }, env)).toBe(null);
  });

  it('unknown or silent events give null', () => {
    expect(cueFor('toast', {}, env)).toBe(null);
    expect(cueFor('nope')).toBe(null);
    expect(cueFor('projectile', { owner: 'player' }, env)).toBe(null);
    expect(cueFor('transition', { kind: 'chamber', phase: 'in' }, env)).toBe(null);
  });

  it('swing pitch rises through the combo; hit 3 is the heavy whoosh', () => {
    expect(swingPitch(2)).toBeGreaterThan(swingPitch(1));
    expect(swingPitch(3)).toBeGreaterThan(swingPitch(2));
    const c = [1, 2, 3].map((combo) => cueFor('swing', { combo }, env));
    expect(c.map((x) => x.args.heavy)).toEqual([false, false, true]);
    expect(c[2].args.pitch).toBeGreaterThan(c[0].args.pitch);
    expect(cueFor('swing', { combo: 1, heavy: true }, env).args.heavy).toBe(true);
    expect(cueFor('swing', { combo: 9 }, env).args.combo).toBe(3);
    expect(cueFor('swing', {}, env).args.combo).toBe(1);
  });

  it('hit: thud for enemies (heavier when heavy), clang when blocked, a distinct sound when the player is hit', () => {
    const light = cueFor('hit', { target: 'enemy', x: 0, z: 0 }, env);
    const heavy = cueFor('hit', { target: 'enemy', heavy: true, x: 0, z: 0 }, env);
    expect(light.cue).toBe('hit');
    expect(heavy.args.heavy).toBe(true);
    expect(heavy.priority).toBeGreaterThan(light.priority);
    expect(cueFor('hit', { target: 'enemy', blocked: true }, env).cue).toBe('clang');
    const p = cueFor('hit', { target: 'player', heavy: true }, env);
    expect(p.cue).toBe('hitPlayer');
    expect(p.key).not.toBe(light.key);
    expect(cueFor('hit', { target: 'enemy', element: 'fire' }, env).args.element).toBe('fire');
    expect(cueFor('hit', { target: 'enemy', element: 'plasma' }, env).args.element).toBe('physical');
  });

  it('cast by kind (water is the surge), unknown kinds fall back to the bolt', () => {
    for (const k of CAST_KINDS) expect(cueFor('cast', { kind: k }, env).args.kind).toBe(k);
    expect(cueFor('cast', { kind: 'water' }, env).args.kind).toBe('wave');
    expect(cueFor('cast', { kind: '??' }, env).args.kind).toBe('bolt');
  });

  it('blessing motif per giver, from either payload shape', () => {
    for (const g of GIVERS) expect(cueFor('run:blessing', { blessing: { giver: g } }, env).args.giver).toBe(g);
    expect(cueFor('run:blessing', { giver: 'agni' }, env).args.giver).toBe('agni');
    expect(cueFor('run:blessing', {}, env).args.giver).toBe('other');
  });

  it('transitions: descent / rebirth / chamber / slice-end out, the arrivals in', () => {
    expect(cueFor('transition', { kind: 'descent', phase: 'out', duration: 1.6 }, env)).toMatchObject({ cue: 'descent', args: { dur: 1.6 } });
    expect(cueFor('transition', { kind: 'descent', phase: 'in' }, env).cue).toBe('cavernBoom');
    expect(cueFor('transition', { kind: 'rebirth', phase: 'out' }, env).cue).toBe('rebirth');
    expect(cueFor('transition', { kind: 'rebirth', phase: 'in' }, env).cue).toBe('rebirthIn');
    expect(cueFor('transition', { kind: 'chamber', phase: 'out', duration: 0.45 }, env).cue).toBe('whoosh');
    expect(cueFor('transition', { kind: 'slice-end', phase: 'out' }, env).cue).toBe('sliceEnd');
  });

  it('dialogue lines blip per speaker on the ui bus (never ducked under the dialogue menu)', () => {
    const c = cueFor('dialogue:line', { speaker: 'vishasura', index: 2 }, env);
    expect(c).toMatchObject({ cue: 'blip', bus: 'ui', args: { speaker: 'vishasura', index: 2 } });
    expect(cueFor('dialogue:line', { line: { speaker: 'chitragupta' } }, env).args.speaker).toBe('chitragupta');
    expect(cueFor('dialogue:line', {}, env).args.speaker).toBe('prince');
  });

  it('UI sounds go on the ui bus; telegraph is the quietest, lowest priority tick', () => {
    for (const t of ['ui:hover', 'ui:click', 'ui:open']) expect(cueFor(t, {}, env).bus).toBe('ui');
    const tick = cueFor('telegraph', { x: 0, z: 0 }, env);
    expect(tick.cue).toBe('tick');
    expect(tick.priority).toBe(1);
  });

  it('pans by x relative to the player and quietens far events', () => {
    const right = cueFor('hit', { target: 'enemy', x: 6, z: 0 }, { px: 0, pz: 0 });
    const left = cueFor('hit', { target: 'enemy', x: -6, z: 0 }, { px: 0, pz: 0 });
    const near = cueFor('kill', { x: 0, z: 0 }, { px: 0, pz: 0 });
    const far = cueFor('kill', { x: 20, z: 10 }, { px: 0, pz: 0 });
    expect(right.pan).toBeGreaterThan(0);
    expect(left.pan).toBeLessThan(0);
    expect(Math.abs(right.pan)).toBeLessThanOrEqual(0.6);
    expect(far.gain).toBeLessThan(near.gain);
    expect(cueFor('hit', { target: 'enemy' }, {}).pan).toBe(0); // no positions: centred
  });

  it('player-hurt adds a heartbeat when health is low', () => {
    expect(cueFor('player-hurt', {}, { hpFrac: 0.8 }).args.low).toBe(false);
    expect(cueFor('player-hurt', {}, { hpFrac: 0.2 }).args.low).toBe(true);
  });

  it('every throttle rule is sane', () => {
    for (const [k, r] of Object.entries(THROTTLE)) {
      expect(r.window, k).toBeGreaterThan(0);
      expect(r.burst, k).toBeGreaterThanOrEqual(1);
    }
  });
});
