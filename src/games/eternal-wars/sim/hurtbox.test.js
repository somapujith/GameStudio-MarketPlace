// Hurtboxes (the user's "hit boxes"): what a blow can touch is the body as drawn, tested exactly against each blow's shape.
import { describe, expect, it } from 'vitest';
import { HURTBOX, circleHits, coneScore, makeShape, partsOf, rectCircle, reachOf, sectorCircle, shapeHits } from './hurtbox.js';
import { PLAYER } from './tuning.js';
import { emptyRoom, harness } from './testkit.js';

const out = { x: 0, z: 0, part: '' };
const enemy = (kind, x, z, fx = 0, fz = 1, r = 0.45) => ({ kind, x, z, fx, fz, r });

describe('shape tests are exact', () => {
  it('sector vs circle: the angle tolerance grows by asin(r / d); the edges and the rim count; behind does not', () => {
    const R = 2;
    const h = 0.5; // +-28.6 degrees
    // a body centred 40 degrees off the facing, 1.5 m out, radius 0.6: centre outside the arc, body over its edge
    const a = 0.7;
    const cx = Math.sin(a) * 1.5;
    const cz = Math.cos(a) * 1.5;
    const d = sectorCircle(0, 0, 0, 1, R, h, cx, cz, 0.6, out);
    expect(d).toBeLessThan(0.6);
    // exactly: the distance to the edge ray is 1.5 sin(0.7 - 0.5)
    expect(d).toBeCloseTo(1.5 * Math.sin(a - h), 6);
    // the same body at radius 0.25 misses (asin(0.25 / 1.5) = 9.6 deg < 11.5 deg off the edge)
    expect(sectorCircle(0, 0, 0, 1, R, h, cx, cz, 0.25, out)).toBeGreaterThan(0.25);
    // the rim: straight ahead at 2.5 m with r 0.6 touches, at 2.7 m it does not
    expect(sectorCircle(0, 0, 0, 1, R, h, 0, 2.5, 0.6, out)).toBeCloseTo(0.5, 6);
    expect(sectorCircle(0, 0, 0, 1, R, h, 0, 2.7, 0.6, out)).toBeGreaterThan(0.6);
    // beyond the far corner of the edge: the distance is to the edge's END, not the infinite ray
    const far = sectorCircle(0, 0, 0, 1, R, h, Math.sin(h + 0.4) * 3, Math.cos(h + 0.4) * 3, 0.5, out);
    const ex = Math.sin(h) * R;
    const ez = Math.cos(h) * R;
    expect(far).toBeCloseTo(Math.hypot(Math.sin(h + 0.4) * 3 - ex, Math.cos(h + 0.4) * 3 - ez), 6);
    // behind him: the distance is to the origin
    expect(sectorCircle(0, 0, 0, 1, R, h, 0, -1, 0.3, out)).toBeCloseTo(1, 6);
    // inside: 0, and the contact is on the body's near side
    expect(sectorCircle(0, 0, 0, 1, R, h, 0, 1.5, 0.4, out)).toBe(0);
    expect(out.z).toBeCloseTo(1.5 - 0.32, 6);
  });

  it('rect vs circle: the box along the facing, rounded only by the body (corners measured to the corner)', () => {
    // box 0..2 ahead, 1.4 wide; a body off the corner at (1.0, 2.3) from the corner (0.7, 2.0): 0.42 m
    expect(rectCircle(0, 0, 0, 1, 0, 2, 1.4, 1.0, 2.3, 0.45, out)).toBeCloseTo(Math.hypot(0.3, 0.3), 6);
    expect(rectCircle(0, 0, 0, 1, 0, 2, 1.4, 1.0, 2.3, 0.4, out)).toBeGreaterThan(0.4);
    // beside the box, within r of its long side
    expect(rectCircle(0, 0, 0, 1, 0, 2, 1.4, 1.1, 1, 0.45, out)).toBeCloseTo(0.4, 6);
    // turned: facing +x, the box runs along +x
    expect(rectCircle(0, 0, 1, 0, 0, 2, 1.4, 1.5, 0, 0.2, out)).toBe(0);
    expect(rectCircle(0, 0, 1, 0, 0, 2, 1.4, 0, 1.5, 0.2, out)).toBeGreaterThan(0.2);
  });
});

describe('enemy hurtboxes match the painted bodies', () => {
  it('every Paataala kind has one, the brute with its shield ahead-left and its mace arm ahead-right', () => {
    for (const k of ['spear', 'brute', 'dancer', 'dummy']) expect(HURTBOX[k].length).toBeGreaterThan(0);
    const shield = HURTBOX.brute.filter((p) => p.name === 'shield');
    expect(shield.length).toBeGreaterThan(0);
    for (const p of shield) {
      expect(p.a).toBeGreaterThan(0.6); // ahead
      expect(p.c).toBeGreaterThan(0); // on its left (the shield hand)
    }
    expect(HURTBOX.brute.find((p) => p.name === 'arm').c).toBeLessThan(0);
    // a kind without a table falls back to its movement circle
    expect(partsOf({ kind: 'nobody', r: 0.6 })[0].r).toBe(0.6);
    expect(reachOf(enemy('brute', 0, 0))).toBeGreaterThan(1);
  });

  it("a big body over the edge of the Khadga's arc is struck (the old centre-only test missed it)", () => {
    const s = PLAYER.strikes[0];
    const half = s.arc / 2;
    // a brute whose centre is 10 degrees outside the arc, 1.6 m out, facing away (no shield in play)
    const ang = half + 0.17;
    const e = enemy('brute', Math.sin(ang) * 1.6, -Math.cos(ang) * 1.6, 0, -1);
    const centreOnly = Math.cos(ang) >= Math.cos(half);
    expect(centreOnly).toBe(false);
    const sh = makeShape();
    Object.assign(sh, { kind: 'sector', x: 0, z: 0, fx: 0, fz: -1, range: s.range, half, pad: PLAYER.r * 0.5 });
    expect(shapeHits(sh, e, out)?.name).toBe('body');
    // and in the sim: a strike up the screen strikes it
    const h = harness();
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('brute', e.x, e.z);
    const b = h.sim.state.enemies.find((x) => x.id === id);
    b.spawn = 1;
    b.fx = 0;
    b.fz = -1;
    b._cd = 99;
    h.run(0.15, (a, i) => {
      a.strike = i === 0;
      a.aimX = 0;
      a.aimZ = -1;
    });
    // the mouse lock may turn onto it; either way the blow lands on the body
    expect(h.of('hit').some((x) => x.id === id && !x.blocked)).toBe(true);
  });

  it("the brute's shield is part of it: a swing that reaches only the shield is blocked there, with the contact on the shield", () => {
    const h = harness();
    h.sim.debug.god(true);
    // brute 2.3 m up the screen facing the prince: only its shield and arm reach into the 2.0 m arc
    const id = h.sim.debug.spawn('brute', 0, -2.3);
    const b = h.sim.state.enemies.find((x) => x.id === id);
    b.spawn = 1;
    b.fx = 0;
    b.fz = 1;
    b._cd = 99;
    h.run(0.12, (a, i) => (a.strike = i === 0));
    const hit = h.of('hit').find((x) => x.id === id);
    expect(hit).toBeTruthy();
    expect(hit.blocked).toBe(true);
    expect(hit.part === 'shield' || hit.part === 'arm').toBe(true);
    // the contact is within the blade's reach (from where he stood when it landed: the swing lunges a little) and in front of the brute
    const sw = h.of('swing')[0];
    expect(Math.hypot(hit.hx - sw.x, hit.hz - sw.z)).toBeLessThanOrEqual(PLAYER.strikes[0].range + 1e-6);
    expect(hit.hz).toBeGreaterThan(-2.3);
  });

  it('hit sparks land where the blade meets the body: the contact is inside the shape and on the body', () => {
    const h = harness({ chamber: emptyRoom({ stations: [{ id: 'dummy', x: 0.9, z: -1.4, r: 1 }] }) });
    h.run(0.12, (a, i) => (a.strike = i === 0));
    const hit = h.of('hit')[0];
    const d = h.sim.state.enemies[0];
    expect(Math.hypot(hit.hx - d.x, hit.hz - d.z)).toBeLessThanOrEqual(HURTBOX.dummy[0].r + 1e-6);
    expect(Math.hypot(hit.hx, hit.hz)).toBeLessThanOrEqual(PLAYER.strikes[0].range + 1e-6);
    expect(hit.part).toBe('body');
  });

  it('projectiles and zones touch the hurtbox too (a bolt grazing the brute arm lands)', () => {
    const e = enemy('brute', 0, 0, 0, 1);
    // the mace arm sits ahead-right: (x = -0.62, z = 0.72) for a brute facing +z
    expect(circleHits(-1.05, 0.75, 0.3, e, out)?.name).toBe('arm');
    expect(circleHits(-1.3, 0, 0.3, e, out)).toBeNull();
    // in the sim: a bolt thrown straight up the screen 1.25 m to the side of a brute (facing +x, held still) cuts its mace arm;
    // its body circle (and the old movement circle, 0.75 + 0.32 < 1.25) would have let it pass
    const h = harness();
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('brute', 0, -6);
    const b = h.sim.state.enemies.find((x) => x.id === id);
    b.spawn = 1;
    b.fx = 1;
    b.fz = 0;
    b.action = 'stagger';
    b._staggerT = 99;
    const p = h.sim.state.player;
    p.x = p.px = 1.25;
    h.run(0.6, (a, i) => {
      a.cast = i === 0;
      a.aimX = 0;
      a.aimZ = -1;
    });
    const hit = h.of('hit').find((x) => x.id === id);
    expect(hit?.source).toBe('cast');
    expect(hit.part).toBe('arm');
  });
});

describe('aim assist', () => {
  const room = (extra) => harness({ chamber: emptyRoom(extra) });
  const place = (h, kind, x, z) => {
    const id = h.sim.debug.spawn(kind, x, z);
    const e = h.sim.state.enemies.find((q) => q.id === id);
    e.spawn = 1;
    e._cd = 99;
    return e;
  };

  it('keys and the stick get the wide cone, the mouse the narrow one', () => {
    for (const [aiming, device, locks] of [[false, undefined, true], [true, 'stick', true], [true, undefined, false]]) {
      const h = room();
      h.sim.debug.god(true);
      const e = place(h, 'spear', 1.6, -1.35); // ~50 degrees right of up the screen, 2.1 m away: its body reaches to ~37 degrees
      h.run(0.1, (a, i) => {
        a.strike = i === 0;
        a.aiming = aiming;
        a.aimDevice = device;
      });
      const sw = h.of('swing')[0];
      const onIt = Math.abs(Math.atan2(sw.fx, -sw.fz) - Math.atan2(e.x, -e.z)) < 0.05;
      expect(onIt).toBe(locks);
      expect(h.of('swing-start')[0].target === e.id).toBe(locks);
    }
  });

  it('a foe whose body is just inside the cone counts (hurtbox), the best is the nearest straightest one', () => {
    const h = room();
    h.sim.debug.god(true);
    const far = place(h, 'spear', 0.4, -3.0);
    const near = place(h, 'spear', -0.9, -1.4);
    h.run(0.1, (a, i) => {
      a.strike = i === 0;
      a.aiming = false;
    });
    expect(h.of('swing-start')[0].target).toBe(near.id);
    expect(far).toBeTruthy();
  });

  it('never locks through a pillar', () => {
    const h = room({ obstacles: [{ id: 'p', kind: 'pillar', x: 0.9, z: -1.2, r: 0.5 }] });
    h.sim.debug.god(true);
    const hidden = place(h, 'spear', 1.7, -2.4); // straight behind the pillar, inside the cone
    h.run(0.1, (a, i) => {
      a.strike = i === 0;
      a.aiming = false;
    });
    expect(h.of('swing-start')[0].target).toBeNull();
    expect(h.of('swing')[0].fz).toBeCloseTo(-1, 5); // the swing stays where he aimed
    expect(hidden).toBeTruthy();
  });

  it('coneScore: the tolerance grows with the body', () => {
    const cos = Math.cos(Math.PI / 4);
    const small = enemy('spear', Math.sin(1.05) * 2, -Math.cos(1.05) * 2, 0, 1);
    const big = enemy('brute', Math.sin(1.05) * 2, -Math.cos(1.05) * 2, 0, 1);
    expect(coneScore(0, 0, 0, -1, cos, 3, small)).toBe(Infinity);
    expect(coneScore(0, 0, 0, -1, cos, 3, big)).toBeLessThan(Infinity);
  });
});
