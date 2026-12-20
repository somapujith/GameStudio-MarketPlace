import { describe, expect, it } from 'vitest';
import { STEP } from '../game/config.js';
import { ENEMY, PLAYER, enemyHealth } from './tuning.js';
import { inShape } from './geom.js';
import { emptyRoom, harness, runChamber } from './testkit.js';
import { createBot } from './bot.js';
import { createRng } from '../game/rng.js';

const enemyOf = (h, id) => h.sim.state.enemies.find((e) => e.id === id);

describe('health from balance.json', () => {
  it('spear 60, dancer 90, brute 120 in Paataala; later realms scale', () => {
    expect(enemyHealth('spear', 0)).toBe(60);
    expect(enemyHealth('dancer', 0)).toBe(90);
    expect(enemyHealth('brute', 0)).toBe(120);
    expect(enemyHealth('brute', 1)).toBeCloseTo(198, 5);
    const h = harness();
    h.sim.spawnWave([{ kind: 'spear', x: 0, z: -6 }, { kind: 'dancer', x: 3, z: -6 }, { kind: 'brute', x: -3, z: -6 }]);
    expect(h.sim.state.enemies.map((e) => e.maxHp)).toEqual([60, 90, 120]);
  });

  it('enemies spawn in, then act; they cannot be hurt while rising', () => {
    const h = harness();
    h.sim.spawnWave([{ kind: 'spear', x: 0, z: -1.6 }]);
    const e = h.sim.state.enemies[0];
    expect(e.spawn).toBe(0);
    h.run(0.15, (a, i) => (a.strike = i === 0));
    expect(e.hp).toBe(e.maxHp);
    h.run(1);
    expect(e.spawn).toBe(1);
  });
});

describe('the shield brute', () => {
  it('a combo on the shield breaks the guard: blows add up (a heavy one counts double) and stagger it', () => {
    const h = harness();
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('brute', 0, -1.9);
    const b = h.sim.state.enemies.find((e) => e.id === id);
    h.run(1);
    b._cd = 99;
    const blockedBefore = () => h.of('hit').filter((x) => x.id === id && x.blocked).length;
    // face the prince and keep facing him: every blow lands on the shield until the guard gives
    h.run(2.6, (a) => {
      if (b.action !== 'stagger') {
        b.fx = 0;
        b.fz = 1;
      }
      a.strike = true;
    });
    expect(h.of('guard-break').some((x) => x.id === id)).toBe(true);
    expect(blockedBefore()).toBeLessThanOrEqual(ENEMY.brute.guard);
    expect(h.of('hit').some((x) => x.id === id && !x.blocked && x.amount > 0)).toBe(true);
  });

  function setup(playerZ) {
    const h = harness();
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('brute', 0, -2);
    const b = enemyOf(h, id);
    h.run(1);
    b._cd = 99;
    Object.assign(h.sim.state.player, { x: 0, z: playerZ, px: 0, pz: playerZ });
    // the brute faces the bottom of the screen (+z)
    b.fx = 0;
    b.fz = 1;
    return { h, b, id };
  }

  it('blocks a blow from the front: 0 damage, hit with blocked: true', () => {
    const { h, b, id } = setup(-0.6);
    h.run(0.3, (a, i) => {
      a.strike = i === 0;
      a.aimX = 0;
      a.aimZ = -1;
    });
    const hit = h.of('hit').find((x) => x.id === id);
    expect(hit.blocked).toBe(true);
    expect(hit.amount).toBe(0);
    expect(b.hp).toBe(b.maxHp);
    expect(b.blockFlash).toBeGreaterThan(0);
  });

  it('takes full damage and staggers from behind', () => {
    const { h, b, id } = setup(-3.6);
    h.run(0.3, (a, i) => {
      a.strike = i === 0;
      a.aimX = 0;
      a.aimZ = 1;
    });
    const hit = h.of('hit').find((x) => x.id === id);
    expect(hit.blocked).toBe(false);
    expect(hit.amount).toBe(PLAYER.strikes[0].dmg);
    expect(b.hp).toBe(b.maxHp - PLAYER.strikes[0].dmg);
    expect(b.action).toBe('stagger');
  });

  it('its slam hurts only inside the circle, and only when the telegraph lands', () => {
    const h = harness();
    const p = h.sim.state.player;
    const id = h.sim.debug.spawn('brute', 0, -2.2);
    const b = enemyOf(h, id);
    let tgSeen = false;
    let hurtAt = null;
    let tAtHurt = null;
    h.run(4, (a, i, sim) => {
      if (b.telegraph) {
        tgSeen = true;
        if (p.hp < 100 && hurtAt == null) hurtAt = i;
      }
      if (p.hp < 100 && hurtAt == null) {
        hurtAt = i;
        tAtHurt = b.telegraph ? b.telegraph.t : 1;
      }
    });
    expect(tgSeen).toBe(true);
    expect(hurtAt).not.toBe(null);
    expect(tAtHurt).toBe(1);
    expect(h.of('player-hurt')[0].amount).toBe(ENEMY.brute.dmg);
    const atk = h.of('enemy-attack').find((x) => x.id === id);
    expect(atk.attack).toBe('slam');
    expect(atk.shape).toBe('circle');
    expect(atk.r).toBe(ENEMY.brute.slamR);
  });

  it('a slam that lands while the prince is out of the circle does nothing', () => {
    const h = harness();
    const p = h.sim.state.player;
    const id = h.sim.debug.spawn('brute', 0, -2.2);
    const b = enemyOf(h, id);
    let stepped = false;
    h.run(3, () => {
      if (b.telegraph && !stepped) {
        stepped = true;
        Object.assign(p, { x: 6, z: 0, px: 6, pz: 0 }); // well outside, and out of its reach so it walks after him
      }
    });
    expect(stepped).toBe(true);
    expect(h.of('enemy-attack').filter((x) => x.id === id).length).toBeGreaterThanOrEqual(1);
    expect(h.of('player-hurt')).toHaveLength(0);
  });

  it('a slam that lands during a dash does nothing (invulnerable)', () => {
    const h = harness();
    const p = h.sim.state.player;
    const id = h.sim.debug.spawn('brute', 0, -2.2);
    const b = enemyOf(h, id);
    h.run(4, (a) => {
      // dash in place-ish (sideways) when the slam is about to land
      if (b.telegraph && b.telegraph.t > 0.85 && p.action !== 'dash') a.dash = true;
      a.moveX = b.telegraph && b.telegraph.t > 0.85 ? 0.01 : 0;
    });
    expect(h.of('dash').length).toBeGreaterThanOrEqual(1);
    // every slam landed while he was invulnerable or out of the circle
    expect(h.of('player-hurt')).toHaveLength(0);
  });
});

describe('the twin-blade dancer', () => {
  it('two cone-telegraphed slashes, then about 0.8 s vulnerable', () => {
    const h = harness();
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('dancer', 0, -2);
    const d = enemyOf(h, id);
    let vulnerable = 0;
    h.run(4, () => {
      if (d.vulnerable) vulnerable += STEP;
    });
    const tgs = h.of('telegraph').filter((x) => x.id === id);
    const atks = h.of('enemy-attack').filter((x) => x.id === id);
    expect(tgs.slice(0, 2).map((x) => [x.shape, x.attack])).toEqual([['cone', 'slash1'], ['cone', 'slash2']]);
    expect(tgs[0].duration).toBeCloseTo(ENEMY.dancer.windup, 5);
    expect(atks.slice(0, 2).map((x) => x.attack)).toEqual(['slash1', 'slash2']);
    expect(vulnerable).toBeGreaterThan(0.7);
  });

  it('takes extra damage while vulnerable and flinches outside her slashes', () => {
    const h = harness();
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('dancer', 0, -1.8);
    const d = enemyOf(h, id);
    h.run(1);
    d._cd = 99;
    d._dodgeCd = 99;
    d.vulnerable = true;
    h.run(PLAYER.strikes[0].hitAt + 0.1, (a, i) => (a.strike = i === 0));
    const hit = h.of('hit').find((x) => x.id === id);
    expect(hit.amount).toBeCloseTo(PLAYER.strikes[0].dmg * ENEMY.dancer.vulnerableMul, 5);
    expect(d.action).toBe('stagger');
  });
});

describe('the spear thrower', () => {
  it('keeps its distance and throws along a line telegraph', () => {
    const h = harness();
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('spear', 0, -3);
    const s = enemyOf(h, id);
    h.run(5);
    const d = Math.hypot(s.x - h.sim.state.player.x, s.z - h.sim.state.player.z);
    expect(d).toBeGreaterThan(ENEMY.spear.keepMin - 1.5);
    const tg = h.of('telegraph').find((x) => x.id === id);
    expect(tg.shape).toBe('line');
    expect(tg.duration).toBeCloseTo(ENEMY.spear.windup, 5);
    expect(h.of('projectile').some((x) => x.kind === 'spear' && x.owner === 'enemy')).toBe(true);
  });

  it('a strike interrupts its windup (no throw)', () => {
    const h = harness();
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('spear', 0, -4);
    const s = enemyOf(h, id);
    h.run(1);
    s._dodgeCd = 99; // no hop away
    s._cd = 0;
    h.run(2 * STEP);
    expect(s.action).toBe('windup');
    expect(s.telegraph.shape).toBe('line');
    // step in next to it and strike into the windup
    Object.assign(h.sim.state.player, { x: s.x, z: s.z + 1.6, px: s.x, pz: s.z + 1.6 });
    h.run(0.3, (a, i) => {
      a.strike = i === 0;
      a.aimX = 0;
      a.aimZ = -1;
    });
    expect(h.of('hit').some((x) => x.id === id)).toBe(true);
    expect(s.telegraph).toBe(null);
    expect(h.of('projectile').filter((x) => x.owner === 'enemy')).toHaveLength(0);
  });
});

describe('telegraph-only damage (property over many fights)', () => {
  it('every enemy blow is telegraphed first and hurts only inside its shape', () => {
    let checked = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const rng = createRng(seed);
      const events = [];
      const h = harness({ seed });
      const sim = h.sim;
      const bot = createBot({ rng: rng.fork('bot'), skill: 'novice' });
      const tgBySeq = new Map();
      const lastAttack = new Map();
      // play a fight, recording telegraphs, blows and hurts with the prince's position at that step
      const p = sim.state.player;
      sim.spawnWave([{ kind: 'spear', x: -6, z: -6 }, { kind: 'brute', x: 0, z: -5 }, { kind: 'dancer', x: 6, z: -6 }, { kind: 'spear', x: 7, z: 2 }]);
      h.events.length = 0;
      for (let i = 0; i < 60 * 30 && p.alive; i++) {
        const before = h.events.length;
        sim.step(STEP, bot.update(sim, STEP));
        for (let k = before; k < h.events.length; k++) {
          const { type, d } = h.events[k];
          if (type === 'telegraph') tgBySeq.set(d.seq, d);
          if (type === 'enemy-attack') {
            expect(tgBySeq.has(d.seq)).toBe(true); // announced
            expect(tgBySeq.get(d.seq).id).toBe(d.id);
            lastAttack.set(d.id, d);
          }
          if (type === 'hit' && d.target === 'player' && d.by) {
            const atk = lastAttack.get(d.by);
            expect(atk).toBeTruthy();
            // where the prince stood when the blow landed (the hit payload), within his radius of the announced shape
            expect(inShape(atk, d.x, d.z, p.r + 1e-6)).toBe(true);
            checked++;
            events.push(d);
          }
        }
        if (sim.state.cleared) break;
      }
    }
    expect(checked).toBeGreaterThan(5);
  });
});

describe('training dummy', () => {
  it('never dies, resets its health, and does not stop a chamber from clearing', () => {
    const h = harness({ chamber: emptyRoom({ stations: [{ id: 'dummy', x: 0, z: -1.6, r: 1 }] }) });
    const d = h.sim.state.enemies[0];
    expect(d.kind).toBe('dummy');
    expect(h.sim.state.cleared).toBe(true);
    d.hp = 5;
    h.run(0.4, (a, i) => (a.strike = i === 0));
    expect(d.alive).toBe(true);
    expect(d.hp).toBe(1);
    h.run(ENEMY.dummy.regen + 0.1);
    expect(d.hp).toBe(d.maxHp);
  });
});

describe('waves and clearing', () => {
  it('emits wave, wave-clear between waves, and cleared after the last', () => {
    const room = emptyRoom({ waves: [[{ kind: 'spear', x: 0, z: -6 }], [{ kind: 'spear', x: 3, z: -6 }]] });
    const h = harness({ chamber: room });
    expect(h.sim.state.cleared).toBe(false);
    h.sim.spawnNextWave();
    h.sim.debug.killAll();
    h.run(0.1);
    expect(h.of('wave-clear')).toEqual([{ index: 0, remaining: 1 }]);
    expect(h.sim.state.cleared).toBe(false);
    expect(h.sim.spawnNextWave()).toBe(true);
    h.sim.debug.killAll();
    h.run(0.1);
    expect(h.sim.state.cleared).toBe(true);
    expect(h.of('cleared')).toHaveLength(1);
    expect(h.of('wave').map((w) => [w.index, w.count, w.total])).toEqual([[0, 1, 2], [1, 1, 2]]);
    expect(h.sim.spawnNextWave()).toBe(false);
    // corpses fade then leave the list
    h.run(1);
    expect(h.sim.state.enemies).toHaveLength(0);
  });

  it('spawnWave returns the enemies; dummies and debug spawns never hold a chamber open', () => {
    const h = harness({ chamber: emptyRoom({ kind: 'hall', realm: 'hall' }) });
    const made = h.sim.spawnWave([{ kind: 'dummy', x: 2, z: 0 }]);
    expect(made.map((e) => e.kind)).toEqual(['dummy']);
    h.sim.debug.spawn('spear', 0, -6);
    h.sim.debug.killAll();
    h.run(0.2);
    expect(h.sim.state.cleared).toBe(true);
    expect(h.of('cleared')).toHaveLength(0);
  });

  it('debug.autoplay fights without hands while there are enemies, and hands control back after', async () => {
    const h = harness({ chamber: emptyRoom({ waves: [[{ kind: 'spear', x: -4, z: -6 }, { kind: 'dancer', x: 4, z: -6 }]] }) });
    expect(await h.sim.debug.autoplay('expert')).toBe(true);
    h.sim.spawnNextWave();
    h.run(40, () => {});
    expect(h.sim.state.cleared).toBe(true);
    // no enemies: the real input moves him again
    const x0 = h.sim.state.player.x;
    h.run(0.5, (a) => (a.moveX = 1));
    expect(h.sim.state.player.x).toBeGreaterThan(x0 + 2);
    expect(await h.sim.debug.autoplay(false)).toBe(false);
  });

  it('a chamber without waves starts cleared; runChamber clears a full 3-wave chamber', () => {
    expect(harness().sim.state.cleared).toBe(true);
    const r = runChamber({ seed: 3, skill: 'expert' });
    expect(r.cleared).toBe(true);
  });
});
