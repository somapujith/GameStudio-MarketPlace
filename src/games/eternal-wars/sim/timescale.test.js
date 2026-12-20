import { describe, expect, it } from 'vitest';
import { STEP } from '../game/config.js';
import { TIMESCALE, createTimeScale, durationOf, envelopeAt, simSecondsOf, softened } from './timescale.js';
import { LAST_KILL_IFRAMES } from './index.js';
import { actions, emptyRoom, harness, testChamber } from './testkit.js';
import { createRng } from '../game/rng.js';
import { createSim } from './index.js';
import { createBot } from './bot.js';

/** Run the clock for `seconds` of real 60 Hz steps; returns the sim steps per real step. */
function drive(clock, seconds, base = 1) {
  const out = [];
  for (let i = 0; i < Math.round(seconds / STEP); i++) out.push(clock.advance(STEP, base));
  return out;
}

describe('time-scale envelopes (screen time)', () => {
  it('a light hit waits 20 ms, dips to 0.3 for 20 ms, eases back over 70 ms', () => {
    const e = TIMESCALE.light;
    expect(envelopeAt(e, 0.01)).toBe(1);
    expect(envelopeAt(e, 0.025)).toBeCloseTo(0.3, 5);
    expect(envelopeAt(e, 0.039)).toBeCloseTo(0.3, 5);
    const mid = envelopeAt(e, 0.04 + 0.035);
    expect(mid).toBeGreaterThan(0.3);
    expect(mid).toBeLessThan(1);
    expect(envelopeAt(e, durationOf(e) + 0.001)).toBe(1);
    expect(durationOf(e)).toBeCloseTo(0.11, 5);
  });

  it('heavy 0.1 for 40 ms, very heavy 0.01, the last kill 0.35 for 0.6 s after a 0.15 s beat', () => {
    expect(envelopeAt(TIMESCALE.heavy, 0.04)).toBeCloseTo(0.1, 5);
    expect(TIMESCALE.heavy.out).toBeCloseTo(0.1, 5);
    expect(envelopeAt(TIMESCALE.veryHeavy, 0.04)).toBeCloseTo(0.01, 5);
    const lk = TIMESCALE.lastKill;
    expect(envelopeAt(lk, 0.14)).toBe(1);
    expect(envelopeAt(lk, 0.15 + 0.04)).toBeLessThan(1);
    expect(envelopeAt(lk, 0.15 + 0.08 + 0.3)).toBeCloseTo(0.35, 5);
    expect(envelopeAt(lk, durationOf(lk))).toBe(1);
    expect(envelopeAt(TIMESCALE.defiance, 0.1)).toBeCloseTo(0.005, 5);
  });

  it('simSecondsOf is the integral of the envelope', () => {
    for (const e of Object.values(TIMESCALE)) {
      let sum = 0;
      const n = 20000;
      const d = durationOf(e);
      for (let i = 0; i < n; i++) sum += envelopeAt(e, ((i + 0.5) / n) * d);
      expect(simSecondsOf(e)).toBeCloseTo((sum * d) / n, 4);
    }
  });

  it('reduced motion halves the depth, keeps the timing', () => {
    const s = softened(TIMESCALE.heavy);
    expect(s.scale).toBeCloseTo(0.55, 5);
    expect(durationOf(s)).toBeCloseTo(durationOf(TIMESCALE.heavy), 5);
  });
});

describe('the clock between real time and the fixed-step sim', () => {
  it('idle: one sim step per real step, alpha passes through', () => {
    const c = createTimeScale({ step: STEP });
    expect(drive(c, 1)).toEqual(new Array(60).fill(1));
    expect(c.alpha(0.37)).toBe(0.37);
    expect(c.scale).toBe(1);
    expect(c.active).toBe(false);
  });

  it('a dip skips sim steps (never more than one per real step), loses about the envelope\'s worth of time, then settles', () => {
    for (const name of ['light', 'heavy', 'veryHeavy', 'hurt', 'lastKill']) {
      const c = createTimeScale({ step: STEP });
      c.trigger(name);
      const d = durationOf(TIMESCALE[name]);
      const steps = drive(c, d + 0.1);
      // one step per real step at most, except the single settling step when the envelope ends (the carried fraction rounds up)
      expect(Math.max(...steps)).toBeLessThanOrEqual(2);
      expect(steps.filter((n) => n === 2).length).toBeLessThanOrEqual(1);
      const lost = (steps.length - steps.reduce((a, b) => a + b, 0)) * STEP;
      const expected = d - simSecondsOf(TIMESCALE[name]);
      expect(Math.abs(lost - expected)).toBeLessThanOrEqual(STEP * 0.75);
      expect(c.active).toBe(false);
      expect(c.lag).toBe(0);
      expect(c.alpha(0.5)).toBe(0.5);
    }
  });

  it('the light dip shows the impact frame first: the first real step after the hit still steps the sim', () => {
    const c = createTimeScale({ step: STEP });
    c.trigger('light');
    expect(c.advance(STEP)).toBe(1);
  });

  it('during the last kill hold about a third of the real steps step the sim, and alpha stays in [0, 1]', () => {
    const c = createTimeScale({ step: STEP });
    c.trigger('lastKill');
    drive(c, 0.15 + 0.08);
    const hold = drive(c, 0.6);
    const ran = hold.reduce((a, b) => a + b, 0) / hold.length;
    expect(ran).toBeGreaterThan(0.3);
    expect(ran).toBeLessThan(0.4);
    expect(c.scale).toBeCloseTo(0.35, 2);
    for (const a of [0, 0.3, 0.99]) {
      const v = c.alpha(a);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('overlapping envelopes take the deepest; reset drops them', () => {
    const c = createTimeScale({ step: STEP });
    c.trigger('lastKill');
    drive(c, 0.4);
    c.trigger('veryHeavy');
    drive(c, 0.03);
    expect(c.scale).toBeLessThan(0.05);
    c.reset();
    expect(c.active).toBe(false);
    expect(c.advance(STEP)).toBe(1);
  });

  it('is deterministic: the same triggers give the same step pattern', () => {
    const run = () => {
      const c = createTimeScale({ step: STEP });
      const out = [];
      for (let i = 0; i < 240; i++) {
        if (i % 37 === 3) c.trigger(i % 2 ? 'heavy' : 'light');
        if (i === 100) c.trigger('lastKill', { reduced: true });
        out.push(c.advance(STEP));
      }
      return out.join('');
    };
    expect(run()).toBe(run());
  });

  it('ignores unknown names; the base scale multiplies (debug fast-forward runs several steps)', () => {
    const c = createTimeScale({ step: STEP });
    expect(c.trigger('nope')).toBe(null);
    expect(c.advance(STEP, 3)).toBe(3);
    expect(drive(c, 1, 0.5).reduce((a, b) => a + b, 0)).toBe(30);
  });
});

describe('the last kill of an encounter (sim)', () => {
  const room = () => emptyRoom({ waves: [[{ kind: 'spear', x: 0, z: -1.4 }, { kind: 'spear', x: 1.4, z: -1.4 }]] });

  it('emits last-kill (then cleared) only for the final foe, and makes the prince untouchable for the slow motion + 1 s', () => {
    const h = harness({ chamber: room() });
    h.sim.spawnNextWave();
    h.run(1.0);
    const [a, b] = h.sim.state.enemies;
    h.sim.api.damageCircle(a.x, a.z, 0.1, 999);
    h.run(0.05);
    expect(h.of('kill')).toHaveLength(1);
    expect(h.of('last-kill')).toHaveLength(0);
    h.sim.api.damageCircle(b.x, b.z, 0.1, 999);
    h.run(STEP);
    const lk = h.of('last-kill');
    expect(lk).toHaveLength(1);
    expect(lk[0]).toMatchObject({ id: b.id, kind: 'spear' });
    const order = h.events.map((e) => e.type).filter((t) => t === 'last-kill' || t === 'cleared');
    expect(order).toEqual(['last-kill', 'cleared']);
    const p = h.sim.state.player;
    expect(p.iframes).toBeGreaterThan(LAST_KILL_IFRAMES - 0.05);
    expect(LAST_KILL_IFRAMES).toBeCloseTo(durationOf(TIMESCALE.lastKill) + 1, 5);
  });

  it('a room without waves never has a last kill (the hall, training dummies)', () => {
    const h = harness({ chamber: emptyRoom({ stations: [{ id: 'dummy', x: 0, z: -1.5, r: 1 }] }) });
    h.run(1.5, (a) => (a.strike = true));
    expect(h.of('last-kill')).toHaveLength(0);
  });
});

describe('the Game.js loop with the time-scale (sim outcomes per sim second do not change)', () => {
  /** Play a chamber with the bot; when `slow`, impacts and the last kill drive the clock as in Game.js. Returns the event log. */
  function play(slow) {
    const rng = createRng(77);
    const log = [];
    const clock = createTimeScale({ step: STEP });
    let sim = null;
    sim = createSim({
      rng: rng.fork('sim'),
      emit: (type, d) => {
        log.push(`${type}@${sim ? sim.state.time.toFixed(4) : 0}`);
        if (!slow) return;
        if (type === 'impact') clock.trigger(d.weight);
        if (type === 'last-kill') clock.trigger('lastKill');
      },
    });
    sim.loadChamber(testChamber(rng.fork('chamber'), 2));
    const bot = createBot({ rng: rng.fork('bot'), skill: 'average' });
    sim.spawnNextWave();
    let pending = -1;
    let real = 0;
    while (sim.state.time < 40 && real < 120) {
      const n = slow ? clock.advance(STEP) : 1;
      real += STEP;
      for (let i = 0; i < n; i++) {
        if (pending > 0 && (pending -= STEP) <= 0) sim.spawnNextWave();
        if (!sim.state.cleared && sim.state.enemies.every((e) => !e.alive) && pending <= 0) pending = 1.2;
        sim.step(STEP, bot.update(sim, STEP));
      }
    }
    return { log, real, simTime: sim.state.time };
  }

  it('the same fight, event for event, at the same sim times; it only takes longer on screen', () => {
    const plain = play(false);
    const slowed = play(true);
    expect(slowed.log).toEqual(plain.log);
    expect(slowed.log.some((e) => e.startsWith('impact@'))).toBe(true);
    expect(slowed.real).toBeGreaterThan(plain.real);
  });

  it('a press on a real step that runs no sim step is kept (sim.hold) and comes out at the next step', () => {
    const h = harness({ chamber: emptyRoom({ stations: [{ id: 'dummy', x: 0, z: -1.5, r: 1 }] }) });
    const clock = createTimeScale({ step: STEP });
    clock.trigger('veryHeavy');
    let held = 0;
    for (let i = 0; i < 12; i++) {
      const a = actions({ strike: i === 3 }); // pressed in the middle of the dip
      const n = clock.advance(STEP);
      if (n === 0) {
        h.sim.hold(a);
        if (i === 3) held++;
      }
      for (let k = 0; k < n; k++) h.sim.step(STEP, a);
    }
    expect(held).toBe(1);
    h.run(0.3);
    expect(h.of('swing')).toHaveLength(1);
  });
});
