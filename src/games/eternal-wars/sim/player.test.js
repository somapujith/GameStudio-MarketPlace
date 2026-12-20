import { describe, expect, it } from 'vitest';
import { STEP } from '../game/config.js';
import { PLAYER } from './tuning.js';
import { emptyRoom, harness } from './testkit.js';

const swingsOf = (h) => h.events.filter((e) => e.type === 'swing');

describe('the Khadga combo', () => {
  it('mashing strike runs 1-2-3 in about 0.95 s, the third heavy, then starts over', () => {
    const h = harness();
    h.run(1.3, (a) => (a.strike = true));
    const sw = swingsOf(h);
    expect(sw.slice(0, 4).map((s) => s.d.combo)).toEqual([1, 2, 3, 1]);
    expect(sw.slice(0, 4).map((s) => s.d.heavy)).toEqual([false, false, true, false]);
    const cycle = sw[3].t - sw[0].t;
    expect(cycle).toBeGreaterThan(0.9);
    expect(cycle).toBeLessThan(1.05);
    // damage per combo: 12 + 12 + 28 (balance.json: 52 per ~0.95 s)
    expect(PLAYER.strikes.reduce((s, x) => s + x.dmg, 0)).toBe(52);
  });

  it('buffers a press that arrives mid-swing and chains at the combo point', () => {
    const h = harness();
    h.run(0.8, (a, i) => (a.strike = i === 0 || i === 3)); // the 2nd press lands 0.05 s into swing 1
    const sw = swingsOf(h);
    expect(sw.map((s) => s.d.combo)).toEqual([1, 2]);
    // swing 2 started at the chain point (0.24 s), so its active frame is ~0.24 + 0.10 after the start
    expect(sw[1].t - sw[0].t).toBeGreaterThan(0.2);
    expect(sw[1].t - sw[0].t).toBeLessThan(0.3);
  });

  it('keeps the combo within the window after a swing and starts over after it', () => {
    const within = harness();
    within.run(1, (a, i) => (a.strike = i === 0 || i === Math.round(0.45 / STEP)));
    expect(swingsOf(within).map((s) => s.d.combo)).toEqual([1, 2]);
    const late = harness();
    late.run(1.2, (a, i) => (a.strike = i === 0 || i === Math.round(0.9 / STEP)));
    expect(swingsOf(late).map((s) => s.d.combo)).toEqual([1, 1]);
  });

  it('faces the aim when a swing starts', () => {
    const h = harness();
    h.run(0.05, (a) => {
      a.strike = true;
      a.aimX = 1;
      a.aimZ = 0;
    });
    const p = h.sim.state.player;
    expect(p.action).toBe('strike');
    expect(p.fx).toBeCloseTo(1);
    expect(p.fz).toBeCloseTo(0);
  });

  it('a press that comes too late to be buffered is dropped (no ghost swing)', () => {
    const h = harness();
    h.run(1.5, (a, i) => (a.strike = i === 0));
    expect(swingsOf(h)).toHaveLength(1);
    expect(h.sim.state.player.action).toBe('idle');
  });
});

describe('dash', () => {
  it('covers about 5 m in 0.18 s, invulnerable, with one charge that recharges', () => {
    const h = harness();
    const p = h.sim.state.player;
    let maxIframes = 0;
    h.run(0.3, (a, i) => {
      a.moveX = 1;
      a.dash = i === 0 || i === 5; // the 2nd press comes mid-dash with no charge left: it expires before the charge is back
      maxIframes = Math.max(maxIframes, p.iframes);
    });
    expect(h.of('dash')).toHaveLength(1);
    expect(maxIframes).toBeGreaterThanOrEqual(PLAYER.dash.time);
    // 5 m of dash plus a little running afterwards
    expect(p.x).toBeGreaterThan(5);
    expect(p.x).toBeLessThan(7);
    expect(p.dashCharges).toBe(0);
    h.run(PLAYER.dash.recharge);
    expect(p.dashCharges).toBe(1);
    h.run(0.1, (a, i) => (a.dash = i === 0));
    expect(h.of('dash')).toHaveLength(2);
  });

  it('two charges with mods.dashCharges = 2', () => {
    const h = harness({ mods: { dashCharges: 2 } });
    h.run(0.5, (a, i) => (a.dash = i === 0 || i === 12));
    expect(h.of('dash')).toHaveLength(2);
  });

  it('cancels a swing', () => {
    const h = harness();
    h.run(0.4, (a, i) => {
      a.strike = i === 0;
      a.dash = i === 3;
      a.moveX = -1;
    });
    expect(h.of('dash')).toHaveLength(1);
    expect(h.of('swing')).toHaveLength(0); // cancelled before the active frame
  });

  it('a strike buffered during the dash comes out as soon as it ends', () => {
    const h = harness();
    h.run(0.4, (a, i) => {
      a.dash = i === 0;
      a.strike = i === 4;
    });
    const dashT = h.events.find((e) => e.type === 'dash').t;
    const swingT = h.events.find((e) => e.type === 'swing').t;
    expect(swingT - dashT).toBeLessThan(PLAYER.dash.time + PLAYER.strikes[0].hitAt + 0.05);
  });
});

describe('divine cast', () => {
  it('spends a gem, throws a bolt, and the gem refills in about 4 s', () => {
    const h = harness();
    const p = h.sim.state.player;
    expect(p.gems).toBe(3);
    h.run(0.3, (a, i) => (a.cast = i === 0));
    expect(p.gems).toBe(2);
    expect(h.of('cast')[0].kind).toBe('bolt');
    expect(h.of('projectile')[0].kind).toBe('bolt');
    h.run(3.5);
    expect(p.gems).toBe(2);
    h.run(0.4);
    expect(p.gems).toBe(3);
    expect(p.gemT).toBe(0);
  });

  it('with no gems it only reports the empty cast', () => {
    const h = harness();
    h.sim.setPlayer({ gemMax: 0 });
    h.run(0.3, (a, i) => (a.cast = i === 0));
    expect(h.of('cast')).toHaveLength(0);
    expect(h.of('cast-empty')).toHaveLength(1);
  });

  it('kills speed the refill', () => {
    const h = harness();
    const p = h.sim.state.player;
    h.run(0.2, (a, i) => (a.cast = i === 0));
    const before = p.gemT;
    h.sim.debug.spawn('spear', 0, -5);
    h.sim.debug.killAll();
    expect(p.gemT - before).toBeCloseTo(PLAYER.cast.killRefill, 5);
  });
});

describe('special', () => {
  it('charges while held, then lunges and slams; the slam breaks the brute shield', () => {
    const h = harness();
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('brute', 0, -3.2);
    const brute = h.sim.state.enemies.find((e) => e.id === id);
    h.run(1); // spawn-in
    brute._cd = 99; // keep it from slamming during the test
    const p = h.sim.state.player;
    h.run(0.65, (a) => (a.special = true));
    expect(p.action).toBe('special');
    expect(p.specialPhase).toBe('charge');
    expect(p.charge).toBeGreaterThan(0.99);
    h.run(0.6, (a, i) => (a.specialReleased = i === 0));
    const sp = h.of('special');
    expect(sp).toHaveLength(1);
    expect(sp[0].charge).toBeGreaterThan(0.99);
    const hits = h.of('hit').filter((x) => x.id === id);
    expect(hits).toHaveLength(1);
    expect(hits[0].blocked).toBe(false);
    expect(hits[0].source).toBe('special');
    expect(hits[0].heavy).toBe(true);
    expect(hits[0].amount).toBeCloseTo(PLAYER.special.dmg0 + PLAYER.special.dmg1, 5);
    expect(brute.action).toBe('stagger');
  });
});

describe('hurt and death', () => {
  it('a hit flinches the prince and gives ~0.6 s of invulnerability', () => {
    const h = harness();
    const p = h.sim.state.player;
    h.sim.debug.hurt(10);
    expect(p.hp).toBe(90);
    expect(p.action).toBe('hurt');
    expect(p.iframes).toBeCloseTo(PLAYER.hurt.iframes, 5);
    expect(p.hurtFlash).toBe(1);
    expect(h.of('player-hurt')[0]).toEqual({ amount: 10, hp: 90 });
    h.run(0.4);
    expect(p.action).toBe('idle');
  });

  it('death emits player-dead once and stops the prince', () => {
    const h = harness();
    const p = h.sim.state.player;
    h.sim.debug.hurt(250);
    expect(p.alive).toBe(false);
    expect(p.hp).toBe(0);
    h.run(0.5, (a) => {
      a.moveX = 1;
      a.strike = true;
    });
    expect(h.of('player-dead')).toHaveLength(1);
    expect(p.action).toBe('dead');
    expect(p.x).toBeCloseTo(0, 5);
    // the hall is the pool of rebirth
    h.sim.loadChamber(emptyRoom({ kind: 'hall', realm: 'hall' }));
    expect(p.alive).toBe(true);
    expect(p.hp).toBe(p.maxHp);
  });
});

describe('impacts (the hit-stop is presentation now: the sim never freezes)', () => {
  const dummyRoom = () => emptyRoom({ stations: [{ id: 'dummy', x: 0, z: -1.5, r: 1 }] });

  it('a landed swing emits ONE light impact and the sim keeps stepping', () => {
    const h = harness({ chamber: dummyRoom() });
    const t0 = h.sim.state.time;
    let frozen = 0;
    let lastActionT = -1;
    h.run(0.3, (a, i, sim) => {
      a.strike = i === 0;
      if (sim.state.hitstop > 0) frozen++;
      if (sim.state.player.action === 'strike') {
        expect(sim.state.player.actionT).toBeGreaterThan(lastActionT);
        lastActionT = sim.state.player.actionT;
      }
    });
    expect(frozen).toBe(0);
    expect(h.sim.state.time - t0).toBeCloseTo(0.3, 5);
    const imp = h.of('impact');
    expect(imp).toHaveLength(1);
    expect(imp[0]).toMatchObject({ weight: 'light', source: 'strike', hits: 1, combo: 1 });
    expect(h.sim.state.shake).toBeGreaterThan(0);
    expect(h.sim.state.shake).toBeLessThanOrEqual(PLAYER.shake.light);
  });

  it('weights: strike 3 is heavy, only a shield struck is a block, a full-charge slam is very heavy', () => {
    const h = harness({ chamber: dummyRoom() });
    h.run(1.0, (a) => (a.strike = true));
    expect(h.of('impact').slice(0, 3).map((d) => d.weight)).toEqual(['light', 'light', 'heavy']);

    const b = harness();
    b.sim.debug.spawn('brute', 0, -1.6);
    b.run(1.0); // it rises and turns to face the prince
    const brute = b.sim.state.enemies[0];
    brute.fx = 0;
    brute.fz = 1;
    b.run(0.2, (a, i) => (a.strike = i === 0));
    expect(b.of('impact').map((d) => d.weight)).toContain('block');

    const c = harness({ chamber: dummyRoom() });
    c.run(1.2, (a, i) => (a.special = i < 50));
    const slam = c.of('impact').find((d) => d.source === 'special');
    expect(slam?.weight).toBe('veryHeavy');
  });

  it('a blow on the prince is a hurt impact; shake decays to nothing in ~0.3 s', () => {
    const h = harness();
    h.sim.debug.hurt(5);
    expect(h.of('impact').map((d) => d.weight)).toEqual(['hurt']);
    expect(h.sim.state.shake).toBeCloseTo(PLAYER.shake.hurt, 5);
    h.run(0.3);
    expect(h.sim.state.shake).toBeLessThan(PLAYER.shake.hurt * 0.06);
    h.run(0.2);
    expect(h.sim.state.shake).toBe(0);
  });

  it('hold() keeps a press for the next step without moving anything', () => {
    const h = harness({ chamber: dummyRoom() });
    const t0 = h.sim.state.time;
    h.sim.hold({ strike: true });
    expect(h.sim.state.time).toBe(t0);
    h.run(0.2);
    expect(h.of('swing')).toHaveLength(1);
  });
});
