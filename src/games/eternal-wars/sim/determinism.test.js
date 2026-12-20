import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRng } from '../game/rng.js';
import { STEP } from '../game/config.js';
import { createBot } from './bot.js';
import { harness, runChamber, testChamber } from './testkit.js';

/** Everything the renderers and the run read, rounded, as one string. */
function fingerprint(sim) {
  const s = sim.state;
  const r = (v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);
  const pick = (o, keys) => keys.map((k) => r(o[k])).join(',');
  return [
    pick(s, ['time', 'hitstop', 'shake', 'cleared']),
    pick(s.player, ['x', 'z', 'fx', 'fz', 'hp', 'gems', 'gemT', 'action', 'actionT', 'combo', 'charge', 'iframes']),
    ...s.enemies.map((e) => pick(e, ['id', 'kind', 'x', 'z', 'fx', 'fz', 'hp', 'action', 'actionT', 'dying', 'spawn']) + (e.telegraph ? `|${pick(e.telegraph, ['shape', 'x', 'z', 't'])}` : '')),
    ...s.projectiles.map((p) => pick(p, ['id', 'kind', 'x', 'z'])),
    ...s.zones.map((z) => pick(z, ['id', 'kind', 'x', 'z', 't'])),
  ].join(';');
}

function play(seed, seconds = 25) {
  const rng = createRng(seed);
  const h = harness({ seed, chamber: testChamber(rng.fork('c'), 2) });
  const bot = createBot({ rng: rng.fork('b'), skill: 'average' });
  h.sim.spawnNextWave();
  const prints = [];
  for (let i = 0; i < seconds / STEP; i++) {
    h.sim.step(STEP, bot.update(h.sim, STEP));
    if (i % 30 === 0) prints.push(fingerprint(h.sim));
  }
  return { prints, events: h.events.map((e) => `${e.type}@${e.t.toFixed(4)}`) };
}

describe('determinism', () => {
  afterEach(() => vi.restoreAllMocks());

  it('the same seed and inputs give the same fight, step for step', () => {
    const a = play(42);
    const b = play(42);
    expect(a.prints).toEqual(b.prints);
    expect(a.events).toEqual(b.events);
    const c = play(43);
    expect(c.prints).not.toEqual(a.prints);
  });

  it('whole chambers replay identically', () => {
    expect(runChamber({ seed: 9 })).toEqual(runChamber({ seed: 9 }));
  });

  it('never touches Math.random or the wall clock', () => {
    vi.spyOn(Math, 'random').mockImplementation(() => {
      throw new Error('Math.random in the sim');
    });
    vi.spyOn(Date, 'now').mockImplementation(() => {
      throw new Error('Date.now in the sim');
    });
    const r = runChamber({ seed: 4, skill: 'novice' });
    expect(r.time).toBeGreaterThan(0);
  });
});
