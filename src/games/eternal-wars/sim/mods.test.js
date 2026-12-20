import { describe, expect, it, vi } from 'vitest';
import { CASTS, PLAYER } from './tuning.js';
import { emptyRoom, harness } from './testkit.js';

const dummyRoom = () => emptyRoom({ stations: [{ id: 'dummy', x: 0, z: -1.6, r: 1 }] });

describe('mods', () => {
  it('damageMul scales the Khadga', () => {
    const h = harness({ chamber: dummyRoom(), mods: { damageMul: 2 } });
    h.run(0.3, (a, i) => (a.strike = i === 0));
    expect(h.of('hit')[0].amount).toBe(PLAYER.strikes[0].dmg * 2);
  });

  it('strikeSpeedMul shortens the swings', () => {
    const slow = harness();
    slow.run(1.3, (a) => (a.strike = true));
    const fast = harness({ mods: { strikeSpeedMul: 1.5 } });
    fast.run(1.3, (a) => (a.strike = true));
    expect(fast.of('swing').length).toBeGreaterThan(slow.of('swing').length);
  });

  it('moveSpeedMul and dashDistMul', () => {
    const h = harness({ mods: { moveSpeedMul: 1.2, dashDistMul: 1.4 } });
    h.run(0.25, (a, i) => {
      a.dash = i === 0;
      a.moveX = 1;
    });
    expect(h.sim.state.player.x).toBeGreaterThan(PLAYER.dash.dist * 1.4);
  });

  it('damageTakenMul scales hurts', () => {
    const h = harness({ mods: { damageTakenMul: 0.5 } });
    h.sim.debug.hurt(10);
    expect(h.sim.state.player.hp).toBe(95);
  });

  it('castKind picks what the cast throws, castDamageMul scales it', () => {
    for (const kind of Object.keys(CASTS)) {
      const h = harness({ mods: { castKind: kind, castDamageMul: 1.5 } });
      h.run(0.2, (a, i) => (a.cast = i === 0));
      expect(h.of('cast')[0].kind).toBe(kind);
      const pr = h.sim.state.projectiles[0];
      expect(pr.kind).toBe(kind);
      expect(pr.dmg).toBeCloseTo(CASTS[kind].dmg * 1.5, 5);
    }
  });

  it('the fire cast bursts and leaves burning ground', () => {
    const h = harness({ chamber: dummyRoom(), mods: { castKind: 'fire' } });
    h.run(1, (a, i) => (a.cast = i === 0));
    expect(h.of('zone').some((z) => z.kind === 'fire')).toBe(true);
    expect(h.of('hit').some((x) => x.element === 'fire')).toBe(true);
  });

  it('the lightning cast chains to nearby enemies', () => {
    const h = harness({ mods: { castKind: 'lightning' } });
    h.sim.debug.god(true);
    h.sim.spawnWave([{ kind: 'spear', x: 0, z: -4 }, { kind: 'spear', x: 2.5, z: -5 }]);
    h.run(1);
    for (const e of h.sim.state.enemies) {
      e._cd = 99;
      e._dodgeCd = 99;
    }
    const target = h.sim.state.enemies[0];
    h.run(0.6, (a, i) => {
      a.cast = i === 0;
      const dx = target.x - h.sim.state.player.x;
      const dz = target.z - h.sim.state.player.z;
      const l = Math.hypot(dx, dz);
      a.aimX = dx / l;
      a.aimZ = dz / l;
    });
    const ch = h.of('chain');
    expect(ch.length).toBeGreaterThanOrEqual(1);
    expect(ch[0].element).toBe('lightning');
  });

  it('dashKind fire leaves a burning zone where the dash began', () => {
    const h = harness({ mods: { dashKind: 'fire' } });
    h.run(0.3, (a, i) => {
      a.dash = i === 0;
      a.moveX = 1;
    });
    const z = h.of('zone')[0];
    expect(z.kind).toBe('fire');
    expect(z.x).toBeCloseTo(0, 5);
    expect(h.sim.state.zones).toHaveLength(1);
  });
});

describe('blessing effects', () => {
  it('runs every hook with its payload and the api works', () => {
    const seen = {};
    const log = (on) => ({ id: `fake-${on}`, on, fn: (api, ev) => (seen[on] ||= []).push(ev) });
    const burnOnHit = {
      id: 'agni-burn',
      on: 'hit',
      fn: (api, ev) => {
        if (ev.source === 'strike') api.status(ev.id, 'burn', 2, 10);
      },
    };
    const healOnKill = { id: 'heal-on-kill', on: 'kill', fn: (api) => api.heal(5) };
    const blastOnDash = { id: 'dash-blast', on: 'dash', fn: (api, ev) => api.damageCircle(ev.x, ev.z, 3, 7, 'shadow') };
    const mods = { effects: ['hit', 'heavy', 'kill', 'dash', 'cast', 'hurt', 'tick', 'clear'].map(log).concat([burnOnHit, healOnKill, blastOnDash]) };
    const room = emptyRoom({ waves: [[{ kind: 'spear', x: 0, z: -1.6 }]] });
    const h = harness({ chamber: room, mods });
    h.sim.spawnNextWave();
    const s = h.sim.state.enemies[0];
    s._cd = 99; // a still target: no throws, no hops
    s._dodgeCd = 99;
    const p = h.sim.state.player;
    // a target held in place 1.6 m in front of the prince (a spear thrower would back away)
    const pin = (a) => {
      s.x = s.px = p.x;
      s.z = s.pz = p.z - 1.6;
      s._kvx = s._kvz = 0;
      return a;
    };
    h.run(1, pin); // spawn-in
    h.sim.debug.hurt(20); // 'hurt'
    h.run(0.8, (a, i) => pin((a.strike = i === 0))); // 'hit' + burn
    expect(seen.hit[0].source).toBe('strike');
    expect(s.statuses.burn).toBeGreaterThan(0);
    h.run(0.6, (a, i) => pin((a.dash = i === 0))); // 'dash' + damageCircle
    expect(h.of('hit').some((x) => x.source === 'status' && x.element === 'fire')).toBe(true); // burn ticks every 0.5 s
    expect(h.of('hit').some((x) => x.source === 'effect' && x.element === 'shadow')).toBe(true);
    s.statuses.burn = 0; // (the burn has shown itself; it must not finish the target before the heavy swing does)
    s.hp = s.maxHp;
    h.run(0.5, (a, i) => pin((a.cast = i === 0))); // 'cast'
    // finish it with a heavy third swing (12 + 12 leave 16, the 28 kills)
    s.statuses.burn = 0;
    s.hp = 40;
    h.run(1.5, (a) => pin((a.strike = true)));
    expect(seen.heavy?.length || 0).toBeGreaterThanOrEqual(1);
    expect(seen.kill).toHaveLength(1);
    expect(h.of('heal').length).toBeGreaterThanOrEqual(1);
    expect(seen.clear).toHaveLength(1);
    expect(seen.tick.length).toBeGreaterThan(100);
    expect(seen.tick[0].dt).toBeGreaterThan(0);
    expect(seen.hurt[0].target).toBe('player');
    expect(seen.cast[0].kind).toBe('bolt');
    expect(seen.dash[0]).toHaveProperty('fx');
  });

  it('api helpers: nearest, knockback, zone, chain, player, enemy, rng', () => {
    let api = null;
    const grab = { id: 'grab', on: 'tick', fn: (a) => (api = a) };
    const h = harness({ mods: { effects: [grab] } });
    h.sim.debug.god(true);
    h.sim.spawnWave([{ kind: 'spear', x: 0, z: -3 }, { kind: 'spear', x: 0, z: -7 }]);
    h.run(1);
    const [a, b] = h.sim.state.enemies;
    expect(api.nearest(0, 0, 2).map((e) => e.id)).toEqual([a.id, b.id]);
    expect(api.nearest(0, 0, 5, 4).map((e) => e.id)).toEqual([a.id]);
    expect(api.player()).toBe(h.sim.state.player);
    expect(api.enemy(a.id)).toBe(a);
    expect(api.enemy('nope')).toBe(null);
    const r = api.rng();
    expect(r).toBeGreaterThanOrEqual(0);
    expect(r).toBeLessThan(1);
    const z0 = a.z;
    api.knockback(a.id, 0, 0, 10);
    h.run(0.2);
    expect(a.z).toBeLessThan(z0);
    const zn = api.zone('water', 0, -5, 3, 1, 20, 'water');
    expect(h.sim.state.zones).toContain(zn);
    h.run(0.6);
    expect(h.of('hit').some((x) => x.source === 'zone' && x.element === 'water')).toBe(true);
    expect(api.chain(a.id, 2, 6, 5)).toBe(1);
    h.run(1.2);
    expect(h.sim.state.zones).toHaveLength(0);
  });

  it('a broken effect is logged and skipped; effects cannot loop forever', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    let loops = 0;
    const broken = { id: 'broken', on: 'hit', fn: () => { throw new Error('boom'); } };
    // an on-hit effect that deals damage: its own hits are tagged 'effect' and do not re-trigger on-hit effects
    const echo = { id: 'echo', on: 'hit', fn: (api, ev) => { loops++; api.damageCircle(ev.x, ev.z, 1, 1); } };
    const h = harness({ chamber: dummyRoom(), mods: { effects: [broken, echo] } });
    h.run(0.3, (a, i) => (a.strike = i === 0));
    expect(err).toHaveBeenCalled();
    expect(loops).toBe(1);
    expect(h.of('hit').filter((x) => x.source === 'effect')).toHaveLength(1);
    err.mockRestore();
  });
});
