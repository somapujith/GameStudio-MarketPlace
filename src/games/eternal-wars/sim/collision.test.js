import { describe, expect, it } from 'vitest';
import { createRng } from '../game/rng.js';
import { STEP } from '../game/config.js';
import { buildFloor, floorDistance, inShape, pushInsideFloor, segmentHitsCircle } from './geom.js';
import { createBot } from './bot.js';
import { emptyRoom, harness, octagon, testChamber } from './testkit.js';

const PILLARS = [{ id: 'p1', kind: 'pillar', x: -5, z: -1, r: 0.8, h: 3 }, { id: 'p2', kind: 'pillar', x: 5, z: 1.5, r: 0.8, h: 3 }];

describe('geometry', () => {
  it('builds the floor from either winding and pushes a circle back inside (sliding along the wall)', () => {
    const pts = octagon();
    for (const poly of [pts, [...pts].reverse()]) {
      const f = buildFloor(poly);
      expect(f.n).toBe(8);
      expect(floorDistance(f, 0, 0)).toBeGreaterThan(8);
      const body = { x: 0, z: -12 }; // past the far wall (z = -9)
      pushInsideFloor(f, body, 0.5);
      expect(body.x).toBeCloseTo(0, 6); // pushed straight back: no sideways drift
      expect(body.z).toBeCloseTo(-8.5, 6);
    }
    expect(buildFloor([{ x: 0, z: 0 }])).toBe(null);
  });

  it('shapes: circle, line and cone', () => {
    const circle = { shape: 'circle', x: 0, z: 0, r: 2 };
    expect(inShape(circle, 2.4, 0, 0.45)).toBe(true);
    expect(inShape(circle, 2.5, 0, 0.45)).toBe(false);
    const line = { shape: 'line', x: 0, z: 0, fx: 0, fz: -1, len: 10, w: 0.5 };
    expect(inShape(line, 0.6, -5, 0.45)).toBe(true);
    expect(inShape(line, 0.8, -5, 0.45)).toBe(false);
    expect(inShape(line, 0, 1, 0.45)).toBe(false); // behind the thrower
    expect(inShape(line, 0, -10.4, 0.45)).toBe(true);
    expect(inShape(line, 0, -10.5, 0.45)).toBe(false); // past the end
    const cone = { shape: 'cone', x: 0, z: 0, fx: 0, fz: -1, r: 2.4, arc: Math.PI / 2 };
    expect(inShape(cone, 0, -2, 0)).toBe(true);
    expect(inShape(cone, 1.2, -1.3, 0)).toBe(true); // just inside 45 degrees
    expect(inShape(cone, 2, -0.2, 0)).toBe(false);
    expect(inShape(cone, 0, 2, 0)).toBe(false); // behind
    expect(segmentHitsCircle(-5, 0, 5, 0, 0, 0.5, 0.6)).toBe(true);
    expect(segmentHitsCircle(-5, 0, 5, 0, 0, 0.7, 0.6)).toBe(false);
  });
});

describe('collision in the sim', () => {
  it('the prince never leaves the floor or enters a pillar, whatever he does', () => {
    const h = harness({ chamber: emptyRoom({ obstacles: PILLARS }) });
    const rng = createRng(77);
    const p = h.sim.state.player;
    let mx = 1;
    let mz = 0;
    h.run(60, (a, i) => {
      if (i % 20 === 0) {
        const ang = rng() * Math.PI * 2;
        mx = Math.cos(ang);
        mz = Math.sin(ang);
      }
      a.moveX = mx;
      a.moveZ = mz;
      a.dash = rng() < 0.05;
      a.strike = rng() < 0.05;
      a.aimX = mx;
      a.aimZ = mz;
    });
    // checked after the run too, but the per-step check is the real one:
    const f = buildFloor(octagon());
    const h2 = harness({ chamber: emptyRoom({ obstacles: PILLARS }) });
    const p2 = h2.sim.state.player;
    let worstWall = Infinity;
    let worstPillar = Infinity;
    h2.run(60, (a, i) => {
      if (i % 15 === 0) {
        const ang = rng() * Math.PI * 2;
        mx = Math.cos(ang);
        mz = Math.sin(ang);
      }
      a.moveX = mx;
      a.moveZ = mz;
      a.dash = rng() < 0.06;
      worstWall = Math.min(worstWall, floorDistance(f, p2.x, p2.z) - p2.r);
      for (const o of PILLARS) worstPillar = Math.min(worstPillar, Math.hypot(p2.x - o.x, p2.z - o.z) - o.r - p2.r);
    });
    expect(worstWall).toBeGreaterThan(-1e-6);
    expect(worstPillar).toBeGreaterThan(-1e-6);
    expect(floorDistance(f, p.x, p.z)).toBeGreaterThan(p.r - 1e-6);
  });

  it('enemies stay inside and out of pillars during a whole fight', () => {
    const rng = createRng(5);
    const h = harness({ seed: 5, chamber: testChamber(rng.fork('c'), 3) });
    const f = buildFloor(octagon());
    const bot = createBot({ rng: rng.fork('b'), skill: 'average' });
    let worst = Infinity;
    let pending = -1;
    h.sim.spawnNextWave();
    for (let i = 0; i < 60 * 80 && !h.sim.state.cleared; i++) {
      if (h.events.length && h.events[h.events.length - 1].type === 'wave-clear' && pending < 0) pending = 1;
      if (pending > 0 && (pending -= STEP) <= 0) {
        pending = -1;
        h.sim.spawnNextWave();
      }
      h.sim.step(STEP, bot.update(h.sim, STEP));
      for (const e of h.sim.state.enemies) {
        if (!e.alive) continue;
        worst = Math.min(worst, floorDistance(f, e.x, e.z) - e.r);
        for (const o of PILLARS) worst = Math.min(worst, Math.hypot(e.x - o.x, e.z - o.z) - o.r - e.r);
      }
    }
    expect(worst).toBeGreaterThan(-1e-6);
  });

  it('bodies do not overlap (separation), but the dash passes through', () => {
    const h = harness();
    h.sim.debug.god(true);
    h.sim.spawnWave([{ kind: 'brute', x: 0, z: -1 }, { kind: 'spear', x: 0.2, z: -1.1 }]);
    h.run(1.2);
    const [b, s] = h.sim.state.enemies;
    expect(Math.hypot(b.x - s.x, b.z - s.z)).toBeGreaterThan(b.r + s.r - 0.05);
  });

  it('projectiles stop at pillars and walls', () => {
    const h = harness({ chamber: emptyRoom({ obstacles: [{ id: 'p', kind: 'pillar', x: 0, z: -4, r: 0.8 }] }) });
    h.run(0.6, (a, i) => (a.cast = i === 0)); // straight up at the pillar
    const end = h.of('projectile-end')[0];
    expect(end.reason).toBe('wall');
    expect(end.z).toBeGreaterThan(-4);
    expect(end.z).toBeLessThan(-2.8);
    const h2 = harness();
    h2.run(1, (a, i) => {
      a.cast = i === 0;
      a.aimX = 1;
      a.aimZ = 0;
    });
    const e2 = h2.of('projectile-end')[0];
    expect(['wall', 'expire']).toContain(e2.reason);
    expect(e2.x).toBeLessThanOrEqual(12);
  });

  it('nudges spawns out of pillars and back onto the floor', () => {
    const h = harness({ chamber: emptyRoom({ obstacles: PILLARS }) });
    h.sim.spawnWave([{ kind: 'brute', x: -5, z: -1 }, { kind: 'spear', x: 40, z: 0 }]);
    const [b, s] = h.sim.state.enemies;
    expect(Math.hypot(b.x + 5, b.z + 1)).toBeGreaterThanOrEqual(0.8 + b.r);
    const f = buildFloor(octagon());
    expect(floorDistance(f, s.x, s.z)).toBeGreaterThanOrEqual(s.r);
    // the entry too
    h.sim.loadChamber(emptyRoom({ obstacles: PILLARS, entry: { x: 5, z: 1.5 } }));
    const p = h.sim.state.player;
    expect(Math.hypot(p.x - 5, p.z - 1.5)).toBeGreaterThanOrEqual(0.8 + p.r);
  });
});

describe('hazards', () => {
  it('molten gold drains health while he stands in it, and slows him', () => {
    const gold = { id: 'g', kind: 'gold', x0: -2, z0: -2, x1: 2, z1: 2, dps: 10, slow: 0.3 };
    const h = harness({ chamber: emptyRoom({ hazards: [gold] }) });
    const p = h.sim.state.player;
    h.run(1);
    expect(p.hp).toBeCloseTo(90, 1);
    expect(p.action).toBe('idle'); // no flinch from a hazard
    // slowed while crossing it
    h.run(0.3, (a) => (a.moveX = 1));
    expect(p.speed).toBeLessThan(6.5 * 0.75);
    h.run(1, (a) => (a.moveX = 1));
    const hp = p.hp;
    h.run(1);
    expect(p.hp).toBe(hp);
    // reported in ticks; what was drained since the last tick is reported on stepping out
    const reported = h.of('hit').filter((x) => x.source === 'hazard').reduce((s, x) => s + x.amount, 0);
    expect(reported).toBeCloseTo(100 - p.hp, 6);
  });
});
