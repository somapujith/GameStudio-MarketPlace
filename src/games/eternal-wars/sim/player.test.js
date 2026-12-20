import { describe, expect, it } from 'vitest';
import { STEP } from '../game/config.js';
import { PLAYER } from './tuning.js';
import { emptyRoom, harness } from './testkit.js';

const swingsOf = (h) => h.events.filter((e) => e.type === 'swing');
const F = STEP;
const S = PLAYER.strikes;
const steps = (sec) => Math.round(sec / STEP);
const near = (a, b, tol = STEP * 0.6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe('the Khadga combo (reference frame data)', () => {
  it('the first swing lands 4 frames after the click; mashing runs 1-2-3-1 at the chain points, the third heavy', () => {
    const h = harness();
    h.run(1.6, (a) => (a.strike = true));
    const sw = swingsOf(h);
    expect(sw.slice(0, 4).map((s) => s.d.combo)).toEqual([1, 2, 3, 1]);
    expect(sw.slice(0, 4).map((s) => s.d.heavy)).toEqual([false, false, true, false]);
    // the press is on step 0 (time F): the blade lands hitAt later
    near(sw[0].t - F, S[0].hitAt);
    // every next swing starts at the previous one's chain point and lands its own hitAt after it
    near(sw[1].t - sw[0].t, S[0].chainAt - S[0].hitAt + S[1].hitAt);
    near(sw[2].t - sw[1].t, S[1].chainAt - S[1].hitAt + S[2].hitAt);
    near(sw[3].t - sw[2].t, S[2].chainAt - S[2].hitAt + S[0].hitAt);
    // a whole combo: 14 + 21 + 38 frames = 1.22 s (the reference's 15 + 24 + 43 = 1.37 s)
    near(sw[3].t - sw[0].t, S[0].chainAt + S[1].chainAt + S[2].chainAt);
    expect(sw[3].t - sw[0].t).toBeLessThan(1.37);
  });

  it('buffers a press made mid-swing and chains at the chain point, not before', () => {
    const h = harness();
    h.run(0.8, (a, i) => (a.strike = i === 0 || i === 3)); // the 2nd press lands 3 frames into swing 1
    const sw = swingsOf(h);
    expect(sw.map((s) => s.d.combo)).toEqual([1, 2]);
    near(sw[1].t - sw[0].t, S[0].chainAt - S[0].hitAt + S[1].hitAt);
  });

  it('keeps the combo for its window after a swing and starts over after it', () => {
    const within = harness();
    within.run(1, (a, i) => (a.strike = i === 0 || i === steps(S[0].hitAt + S[0].window - 0.05)));
    expect(swingsOf(within).map((s) => s.d.combo)).toEqual([1, 2]);
    const late = harness();
    late.run(1.2, (a, i) => (a.strike = i === 0 || i === steps(S[0].hitAt + S[0].window + 0.1)));
    expect(swingsOf(late).map((s) => s.d.combo)).toEqual([1, 1]);
  });

  it('faces the aim when a swing starts and keeps that facing while it swings', () => {
    const h = harness();
    h.run(0.05, (a, i) => {
      a.strike = i === 0;
      a.aimX = 1;
      a.aimZ = 0;
    });
    const p = h.sim.state.player;
    expect(p.action).toBe('strike');
    expect(p.fx).toBeCloseTo(1);
    h.run(0.1, (a) => {
      a.aimX = -1;
      a.aimZ = 0;
      a.moveX = 0;
      a.moveZ = 1;
    });
    expect(p.action).toBe('strike');
    expect(p.fx).toBeCloseTo(1); // rotation locked
  });

  it('turns the swing onto a foe inside its lock cone (and not outside it)', () => {
    const h = harness();
    const id = h.sim.debug.spawn('dummy', 1.2, -1.65); // ~36 degrees right of the aim (up), 2 m away
    h.sim.state.enemies.find((e) => e.id === id).spawn = 1;
    h.run(0.15, (a, i) => {
      a.strike = i === 0;
      a.aiming = false; // keyboard: the wider cone
    });
    const sw = swingsOf(h)[0].d;
    expect(Math.atan2(sw.fx, -sw.fz)).toBeCloseTo(Math.atan2(1.2, 1.65), 1);
    expect(h.of('hit').some((x) => x.id === id)).toBe(true);
    const far = harness();
    const id2 = far.sim.debug.spawn('dummy', 3, 0.5); // behind-right: outside every cone
    far.sim.state.enemies.find((e) => e.id === id2).spawn = 1;
    far.run(0.15, (a, i) => (a.strike = i === 0));
    expect(swingsOf(far)[0].d.fz).toBeCloseTo(-1);
  });

  it('the first swing lets him drift at 35%; the second and third hold him; moving after the chain point releases the swing', () => {
    const h = harness();
    const p = h.sim.state.player;
    h.run(S[0].chainAt - F, (a, i) => {
      a.strike = i === 0;
      a.moveX = 1;
    });
    expect(p.action).toBe('strike');
    expect(p.speed).toBeCloseTo(PLAYER.speed * S[0].moveMul, 1);
    h.run(2 * F, (a) => (a.moveX = 1));
    expect(p.action).toBe('run'); // released at the chain point
    expect(p.speed).toBeGreaterThan(PLAYER.speed * 0.9);
  });

  it('a press that comes too late to be buffered is dropped (no ghost swing)', () => {
    const h = harness();
    h.run(1.5, (a, i) => (a.strike = i === 0));
    expect(swingsOf(h)).toHaveLength(1);
    expect(h.sim.state.player.action).toBe('idle');
  });

  it('the third swing lunges forward ~1.2 m into its blow', () => {
    const h = harness();
    const p = h.sim.state.player;
    h.run(S[0].chainAt + S[1].chainAt + F, (a) => (a.strike = true));
    expect(p.combo).toBe(3);
    const z0 = p.z;
    h.run(S[2].hitAt + 0.05);
    expect(z0 - p.z).toBeGreaterThan(S[2].lunge * 0.9);
    expect(z0 - p.z).toBeLessThan(S[2].lunge * 1.1);
  });
});

describe('movement: no acceleration, no turn lag', () => {
  it('full speed on the first step, a reversal on the next, the facing snapping with it', () => {
    const h = harness();
    const p = h.sim.state.player;
    h.run(F, (a) => (a.moveX = 1));
    expect(p.speed).toBeGreaterThan(PLAYER.speed * 0.95);
    expect(p.fx).toBeCloseTo(1);
    h.run(F, (a) => (a.moveX = -1));
    expect(p.vx).toBeLessThan(-PLAYER.speed * 0.9);
    expect(p.fx).toBeCloseTo(-1);
    h.run(F);
    expect(p.speed).toBeLessThan(PLAYER.speed * 0.05);
  });
});

describe('dash', () => {
  it('fires on the press step: 4.2 m in 0.2 s, fast out, invulnerable 0.24 s', () => {
    const h = harness();
    const p = h.sim.state.player;
    let maxIframes = 0;
    const xs = [];
    h.run(PLAYER.dash.time, (a, i) => {
      a.dash = i === 0;
      a.moveX = 1;
      maxIframes = Math.max(maxIframes, p.iframes);
    });
    expect(h.of('dash')).toHaveLength(1);
    expect(p.x).toBeCloseTo(PLAYER.dash.dist, 1);
    expect(maxIframes).toBeGreaterThanOrEqual(PLAYER.dash.iframes - 2 * F);
    // the first step already moves him: more than a step of running, the fastest of the dash
    const h2 = harness();
    h2.run(F, (a) => {
      a.dash = true;
      a.moveX = 1;
    });
    xs.push(h2.sim.state.player.x);
    h2.run(F, (a) => (a.moveX = 1));
    xs.push(h2.sim.state.player.x - xs[0]);
    expect(xs[0]).toBeGreaterThan(PLAYER.speed * F * 3);
    expect(xs[0]).toBeGreaterThan(xs[1]);
    h.run(0.3, (a) => (a.moveX = 1));
    expect(h.sim.state.player.action).toBe('run');
  });

  it('two charges chain back to back (Shift+W, Shift+D) and the clip refills together after the recharge', () => {
    const h = harness();
    const p = h.sim.state.player;
    expect(p.dashMax).toBe(PLAYER.dash.charges);
    h.run(0.5, (a, i) => {
      a.dash = i === 0 || i === 3; // the 2nd press comes mid-dash: buffered until the chain point
      if (i < steps(PLAYER.dash.chainFrom)) a.moveZ = -1;
      else a.moveX = 1;
    });
    const d = h.of('dash');
    expect(d).toHaveLength(2);
    expect(d[0].fz).toBeCloseTo(-1);
    expect(d[1].fx).toBeCloseTo(1);
    near(h.events.filter((e) => e.type === 'dash')[1].t - h.events.filter((e) => e.type === 'dash')[0].t, PLAYER.dash.chainFrom);
    expect(p.dashCharges).toBe(0);
    h.run(0.1, (a, i) => (a.dash = i === 0)); // no charge: buffered, then dropped
    expect(h.of('dash')).toHaveLength(2);
    h.run(PLAYER.dash.recharge);
    expect(p.dashCharges).toBe(PLAYER.dash.charges);
    h.run(0.1, (a, i) => (a.dash = i === 0));
    expect(h.of('dash')).toHaveLength(3);
  });

  it('a third charge with mods.dashCharges = 2 (the blessing adds one)', () => {
    const h = harness({ mods: { dashCharges: 2 } });
    expect(h.sim.state.player.dashMax).toBe(PLAYER.dash.charges + 1);
    h.run(0.6, (a, i) => (a.dash = i === 0 || i === 8 || i === 16));
    expect(h.of('dash')).toHaveLength(3);
  });

  it('goes the held direction, else the facing; a direction pressed in its first frames re-aims it', () => {
    const h = harness();
    const p = h.sim.state.player;
    h.run(F, (a) => (a.dash = true)); // no direction: the facing (up, -z)
    expect(h.of('dash')[0].fz).toBeCloseTo(-1);
    h.run(F, (a) => (a.moveX = 1)); // D pressed a frame after Shift
    expect(p.fx).toBeCloseTo(1);
    h.run(PLAYER.dash.time, (a) => (a.moveX = 1));
    expect(p.x).toBeGreaterThan(PLAYER.dash.dist * 0.85);
    expect(Math.abs(p.z)).toBeLessThan(0.7);
  });

  it('cancels a swing in its wind-up and in its recovery, but not in the commit frames right after the blade lands', () => {
    const wind = harness();
    wind.run(0.4, (a, i) => {
      a.strike = i === 0;
      a.dash = i === 1;
      a.moveX = -1;
    });
    expect(wind.of('dash')).toHaveLength(1);
    expect(wind.of('swing')).toHaveLength(0); // cut before the blade came round

    const hit = steps(S[0].hitAt);
    const commit = harness();
    commit.run(0.4, (a, i) => {
      a.strike = i === 0;
      a.dash = i === hit; // pressed on the active frame
      a.moveX = -1;
    });
    const sw = commit.events.find((e) => e.type === 'swing').t;
    const dash = commit.events.find((e) => e.type === 'dash').t;
    near(dash - sw, S[0].commit); // held through the commit frames, then at once
  });

  it('cancels the third swing recovery (the heavy one) after its commit', () => {
    const h = harness();
    h.run(S[0].chainAt + S[1].chainAt, (a) => (a.strike = true));
    const t0 = h.sim.state.time;
    h.run(0.6, (a, i) => (a.dash = i === steps(S[2].hitAt + S[2].commit) + 1));
    const dashT = h.events.find((e) => e.type === 'dash').t;
    expect(dashT - t0).toBeLessThan(S[2].chainAt);
  });

  it('a strike in the back half of the dash, or just after it, is the dash-strike (instant thrust), then the combo goes on at 2', () => {
    const h = harness();
    h.run(0.8, (a, i) => {
      a.dash = i === 0;
      a.strike = i === 2 || i === 22; // pressed early in the dash: buffered to the dash-strike point
      a.moveX = 1;
    });
    const dashT = h.events.find((e) => e.type === 'dash').t;
    const sw = swingsOf(h);
    expect(sw[0].d.dash).toBe(true);
    expect(sw[0].d.shape).toBe('arc');
    near(sw[0].t - dashT, PLAYER.dashStrike.from + PLAYER.dashStrike.hitAt);
    expect(sw[1].d.combo).toBe(2);
    expect(sw[1].d.dash).toBe(false);

    const after = harness();
    after.run(0.6, (a, i) => {
      a.dash = i === 0;
      a.strike = i === steps(PLAYER.dash.time + 0.15);
    });
    expect(swingsOf(after)[0].d.dash).toBe(true);
    const late = harness();
    late.run(0.9, (a, i) => {
      a.dash = i === 0;
      a.strike = i === steps(PLAYER.dash.time + PLAYER.dashStrike.after + 0.1);
    });
    expect(swingsOf(late)[0].d.dash).toBe(false);
  });

  it('presses on the same step: the dash first, then the strike as the dash-strike', () => {
    const h = harness();
    h.run(0.5, (a, i) => {
      a.dash = i === 0;
      a.strike = i === 0;
    });
    expect(h.of('dash')).toHaveLength(1);
    expect(swingsOf(h)[0].d.dash).toBe(true);
  });

  it('the newest press wins: a click then Shift dashes and forgets the click', () => {
    const h = harness();
    h.run(0.8, (a, i) => {
      a.strike = i === 0 || i === 6; // the 2nd click waits for the chain point...
      a.dash = i === 9; // ...but Shift comes after it
      a.moveX = 1;
    });
    expect(h.of('dash')).toHaveLength(1);
    expect(swingsOf(h)).toHaveLength(1); // the buffered click was dropped (older than the dash)
  });

  it('a strike buffered during the dash comes out as the dash-strike as soon as it may', () => {
    const h = harness();
    h.run(0.4, (a, i) => {
      a.dash = i === 0;
      a.strike = i === 4;
    });
    const dashT = h.events.find((e) => e.type === 'dash').t;
    const swingT = h.events.find((e) => e.type === 'swing').t;
    expect(swingT - dashT).toBeLessThan(PLAYER.dash.time);
  });

  it('a dash pressed with no charge left expires after 0.15 s (no stale dash when the charges come back)', () => {
    const h = harness();
    const p = h.sim.state.player;
    p.dashCharges = 0;
    h.run(0.2, (a, i) => (a.dash = i === 0));
    expect(h.of('dash')).toHaveLength(0);
    h.run(PLAYER.dash.recharge);
    expect(h.of('dash')).toHaveLength(0);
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


describe('special (right click)', () => {
  it('a tap slams at once: wind-up, lunge and the slam in a quarter of a second', () => {
    const h = harness({ chamber: emptyRoom({ stations: [{ id: 'dummy', x: 0, z: -2.2, r: 1 }] }) });
    h.run(0.6, (a, i) => (a.specialPress = i === 0)); // a click shorter than a step: never seen held
    const sp = h.events.find((e) => e.type === 'special');
    const sl = h.events.find((e) => e.type === 'slam');
    expect(sp).toBeTruthy();
    near(sp.t - F, PLAYER.special.windup);
    near(sl.t - F, PLAYER.special.windup + PLAYER.special.lungeT);
    expect(sp.d.charge).toBe(0);
    expect(h.of('hit').some((x) => x.source === 'special')).toBe(true);
  });

  it('held, it powers up for 0.35 s and lets go by itself at full charge; the slam breaks the brute shield', () => {
    const h = harness();
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('brute', 0, -3.6);
    const brute = h.sim.state.enemies.find((e) => e.id === id);
    h.run(1); // spawn-in
    brute._cd = 99; // keep it from slamming during the test
    const p = h.sim.state.player;
    h.run(PLAYER.special.windup + PLAYER.special.charge * 0.5, (a) => (a.special = true));
    expect(p.action).toBe('special');
    expect(p.specialPhase).toBe('charge');
    expect(p.charge).toBeGreaterThan(0.4);
    h.run(0.6, (a) => (a.special = true)); // still held: it releases at full charge on its own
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

  it('has a 0.5 s cooldown after the slam: a press inside it waits in the buffer (or is dropped once the buffer runs out)', () => {
    const S0 = PLAYER.special;
    const dropped = harness();
    dropped.run(1.2, (a, i) => (a.specialPress = i === 0 || i === steps(0.45)));
    expect(dropped.events.filter((e) => e.type === 'slam')).toHaveLength(1);
    const waits = harness();
    waits.run(1.4, (a, i) => (a.specialPress = i === 0 || i === steps(S0.windup + S0.lungeT + S0.cooldown - 0.1)));
    const sl = waits.events.filter((e) => e.type === 'slam');
    expect(sl).toHaveLength(2);
    near(sl[1].t - sl[0].t, S0.cooldown + S0.windup + S0.lungeT, 1.5 * F);
  });

  it('the dash cuts the wind-up', () => {
    const h = harness();
    h.run(0.4, (a, i) => {
      a.specialPress = i === 0;
      a.dash = i === 2;
    });
    expect(h.of('dash')).toHaveLength(1);
    expect(h.of('special')).toHaveLength(0);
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

  it('weights: strike 1 light, strike 2 medium, strike 3 heavy; only a shield struck is a block; a full-charge slam is very heavy', () => {
    const h = harness({ chamber: dummyRoom() });
    h.run(1.0, (a) => (a.strike = true));
    expect(h.of('impact').slice(0, 3).map((d) => d.weight)).toEqual(['light', 'medium', 'heavy']);
    expect(h.of('impact').slice(0, 3).map((d) => d.stage)).toEqual(['strike1', 'strike2', 'strike3']);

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
