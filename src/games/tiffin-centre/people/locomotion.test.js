import { describe, expect, it } from 'vitest';
import { LAYOUT } from '../../../../shared/tiffin-centre/catalog.js';
import { arrivalStart, departureEnd } from '../scene/interp.js';
import { inspectorPos } from '../scene/ops-view.js';
import {
  ACCEL, CRUISE_MAX, CRUISE_MIN, Path, RIDER_CRUISE, TURN_IN_PLACE, createPath, cruiseFor, gaitClip, routeFromSpot, routeToSpot, turnClip, wrapAngle,
} from './locomotion.js';

const DEG = Math.PI / 180;

/** Walk a path at a fixed dt and collect every sample (copies). */
function trace(path, dt = 1 / 120) {
  const out = [];
  for (let t = 0; t <= path.duration + 0.5; t += dt) {
    const s = path.sample(t);
    out.push({ t, x: s.x, z: s.z, yaw: s.yaw, speed: s.speed, clip: s.clip, phase: s.phase, turning: s.turning, done: s.done });
  }
  return out;
}

describe('Path: a human walk', () => {
  it('accelerates from rest at about 1 m/s^2, cruises, decelerates into the end point', () => {
    const p = createPath({ points: [{ x: 0, z: 0 }, { x: 0, z: 6 }], yaw0: 0, cruise: 1.2 });
    const tr = trace(p, 1 / 240);
    const reach = tr.find((s) => s.speed >= 1.2 * 0.999);
    expect(reach.t).toBeCloseTo(1.2 / ACCEL, 1); // mean acceleration 1 m/s^2
    let peakA = 0;
    for (let i = 1; i < tr.length; i++) peakA = Math.max(peakA, Math.abs(tr[i].speed - tr[i - 1].speed) / (tr[i].t - tr[i - 1].t));
    expect(peakA).toBeLessThanOrEqual(1.5 * ACCEL + 1e-3); // the smoothstep ramp peaks at 1.5x the mean, no jerk at the ends
    expect(tr[0].speed).toBe(0);
    const end = tr[tr.length - 1];
    expect(end.done).toBe(true);
    expect(end.speed).toBe(0);
    expect(end.x).toBe(0);
    expect(end.z).toBe(6);
    // duration = ramps + cruise: 1.2 s up (0.72 m), 1.2 s down (0.72 m), 4.56 m at 1.2 m/s
    expect(p.duration).toBeCloseTo(1.2 + 1.2 + 4.56 / 1.2, 6);
  });

  it('never goes faster than its cruise speed, never teleports, and the distance matches the speed', () => {
    for (const cruise of [0.9, 1.2, 1.4, RIDER_CRUISE]) {
      const p = createPath({ points: [{ x: -3, z: -5 }, { x: 0, z: -3.6 }, { x: 0.4, z: -2.5 }], yaw0: 1.0, endYaw: 0.1, cruise });
      const tr = trace(p, 1 / 144);
      for (let i = 1; i < tr.length; i++) {
        const a = tr[i - 1];
        const b = tr[i];
        expect(b.speed).toBeLessThanOrEqual(cruise + 1e-9);
        const step = Math.hypot(b.x - a.x, b.z - a.z);
        expect(step).toBeLessThanOrEqual(cruise * (b.t - a.t) + 1e-6);
        expect(Math.abs(wrapAngle(b.yaw - a.yaw))).toBeLessThan(0.08); // the facing never jumps either
      }
    }
  });

  it('a short walk never reaches cruise and still ends exactly on the point', () => {
    const p = createPath({ points: [{ x: 0, z: 0 }, { x: 0.5, z: 0 }], yaw0: Math.PI / 2, cruise: 1.3 });
    const tr = trace(p);
    const peak = Math.max(...tr.map((s) => s.speed));
    expect(peak).toBeLessThan(1.3);
    expect(peak).toBeGreaterThan(0.3);
    const end = tr[tr.length - 1];
    expect([end.x, end.z]).toEqual([0.5, 0]);
  });

  it('turns in place with turn_l90 / turn_r90 / turn_180 for more than 60 degrees, and swings smoothly into smaller angles', () => {
    const cases = [
      [90 * DEG, 'turn_l90'],
      [-90 * DEG, 'turn_r90'],
      [170 * DEG, 'turn_180'],
      [-150 * DEG, 'turn_180'],
      [65 * DEG, 'turn_l90'],
    ];
    for (const [ang, clip] of cases) {
      // facing +z, walking off at `ang`
      const p = createPath({ points: [{ x: 0, z: 0 }, { x: Math.sin(ang) * 3, z: Math.cos(ang) * 3 }], yaw0: 0, cruise: 1.2 });
      const tr = trace(p);
      expect(tr[0].phase).toBe('turn-start');
      expect(tr[0].clip).toBe(clip);
      expect(tr[0].speed).toBe(0);
      const firstMove = tr.find((s) => s.phase === 'move');
      expect(Math.abs(wrapAngle(firstMove.yaw - ang))).toBeLessThan(0.02); // the turn finishes before the first step
      for (const s of tr.filter((q) => q.phase === 'turn-start')) expect([s.x, s.z]).toEqual([0, 0]); // in place
    }
    for (const ang of [30 * DEG, -55 * DEG]) {
      const p = createPath({ points: [{ x: 0, z: 0 }, { x: Math.sin(ang) * 3, z: Math.cos(ang) * 3 }], yaw0: 0, cruise: 1.2 });
      const tr = trace(p);
      expect(tr.some((s) => s.clip && s.clip.startsWith('turn_'))).toBe(false);
      expect(tr[0].phase).toBe('move');
      expect(Math.abs(tr[0].yaw)).toBeLessThan(0.01); // still facing where they stood, then swinging round while stepping off
    }
    expect(TURN_IN_PLACE).toBeCloseTo(60 * DEG, 9);
    expect(turnClip(1)).toBe('turn_l90');
    expect(turnClip(-1)).toBe('turn_r90');
  });

  it('a big end angle is a turn in place after arriving; a small one is settled into on the way', () => {
    const p = createPath({ points: [{ x: 0, z: 0 }, { x: 0, z: 3 }], yaw0: 0, endYaw: Math.PI / 2, cruise: 1.2 });
    const tr = trace(p);
    const end = tr.filter((s) => s.phase === 'turn-end');
    expect(end.length).toBeGreaterThan(10);
    expect(end[0].clip).toBe('turn_l90');
    expect(tr[tr.length - 1].yaw).toBeCloseTo(Math.PI / 2, 9);
    const q = createPath({ points: [{ x: 0, z: 0 }, { x: 0, z: 3 }], yaw0: 0, endYaw: 0.4, cruise: 1.2 });
    const tq = trace(q);
    expect(tq.some((s) => s.phase === 'turn-end')).toBe(false);
    expect(tq[tq.length - 1].yaw).toBeCloseTo(0.4, 9);
  });

  it('corners are arcs: the heading turns continuously and the walk stays smooth', () => {
    const p = createPath({ points: [{ x: 0, z: 0 }, { x: 0, z: 2 }, { x: 2, z: 2 }], yaw0: 0, cruise: 1.2 });
    const tr = trace(p, 1 / 240).filter((s) => s.phase === 'move');
    let maxStep = 0;
    for (let i = 1; i < tr.length; i++) maxStep = Math.max(maxStep, Math.abs(wrapAngle(tr[i].yaw - tr[i - 1].yaw)));
    expect(maxStep).toBeLessThan(0.02); // a 90-degree corner spread over the arc, never a pivot
    // the arc cuts the corner: the walker never reaches (0, 2) itself
    const nearest = Math.min(...tr.map((s) => Math.hypot(s.x - 0, s.z - 2)));
    expect(nearest).toBeGreaterThan(0.1);
  });

  it('already walking (v0 > 0), a new path starts in stride: no turn in place, a lead-in curve instead', () => {
    const p = createPath({ points: [{ x: 0, z: 0 }, { x: 3, z: -1 }], yaw0: 0, cruise: 1.2, v0: 1.1 });
    const tr = trace(p);
    expect(tr[0].phase).toBe('move');
    expect(tr[0].speed).toBeCloseTo(1.1, 6);
    expect(tr.some((s) => s.clip && s.clip.startsWith('turn_') && s.phase === 'turn-start')).toBe(false);
    for (let i = 1; i < tr.length; i++) expect(Math.abs(wrapAngle(tr[i].yaw - tr[i - 1].yaw))).toBeLessThan(0.06);
  });

  it('sample() writes into one object and a Path re-plans in place', () => {
    const p = new Path();
    p.reset(0, 0).to(0, 3).build({ yaw0: 0, cruise: 1 });
    const a = p.sample(0.5);
    const b = p.sample(1.5);
    expect(a).toBe(b);
    const px = p.px;
    p.reset(1, 1).to(2, 2).build({ yaw0: 0, cruise: 1 });
    expect(p.px).toBe(px);
    expect(p.sample(1e3).x).toBe(2);
  });

  it('gaits and cruise speeds: elders slower, a rider faster, everyone in the human range', () => {
    expect(gaitClip(0.95)).toBe('walk_slow');
    expect(gaitClip(1.2)).toBe('walk');
    expect(gaitClip(1.6)).toBe('walk_fast');
    expect(gaitClip(2.6)).toBe('run');
    expect(gaitClip(1.2, 'hurry')).toBe('walk_fast');
    const kinds = ['office', 'student', 'family', 'uncle', 'autowala', 'techie'];
    for (const kind of kinds) {
      for (let u = 0; u <= 1; u += 0.25) {
        const adult = cruiseFor({ role: kind, kind, age: 'adult', u });
        const elder = cruiseFor({ role: kind, kind, age: 'elder', u });
        expect(adult).toBeGreaterThanOrEqual(CRUISE_MIN);
        expect(adult).toBeLessThanOrEqual(CRUISE_MAX);
        expect(elder).toBeLessThanOrEqual(adult);
        expect(elder).toBeGreaterThanOrEqual(CRUISE_MIN);
      }
    }
    expect(cruiseFor({ role: 'rider' })).toBeGreaterThan(cruiseFor({ role: 'office', kind: 'office', u: 1 }));
  });
});

describe('routes at the stall: never across the counter, never through another customer', () => {
  const others = (i) => Array.from({ length: LAYOUT.spots }, (_, j) => j).filter((j) => j !== i).map((j) => ({ x: LAYOUT.spotX(j), z: LAYOUT.spotZ }));
  const CLEAR = 0.75; // personal space kept from a neighbour standing at their spot (spots are 1.1 m apart)

  for (let i = 0; i < LAYOUT.spots; i++) {
    it(`spot ${i}: walking in from the street and out again`, () => {
      const sx = LAYOUT.spotX(i);
      const sz = LAYOUT.spotZ;
      const a = arrivalStart(i);
      const pin = new Path();
      routeToSpot(pin, a.x, a.z, sx, sz).build({ yaw0: Math.atan2(sx - a.x, sz - a.z), endYaw: 0.2, cruise: 1.25, v0: 1.1 });
      const e = departureEnd(i, sx);
      const pout = new Path();
      routeFromSpot(pout, sx, sz, e.x, e.z).build({ yaw0: 0.2, cruise: 1.25 });
      for (const p of [pin, pout]) {
        const tr = trace(p, 1 / 60);
        for (const s of tr) {
          expect(s.z).toBeLessThanOrEqual(sz + 1e-9); // never closer to the counter than their own spot
          for (const o of others(i)) expect(Math.hypot(s.x - o.x, s.z - o.z)).toBeGreaterThanOrEqual(CLEAR);
        }
      }
      // arrives exactly on the spot, facing as asked; leaves exactly at the exit
      const end = pin.sample(pin.duration + 1);
      expect([end.x, end.z]).toEqual([sx, sz]);
      expect(end.yaw).toBeCloseTo(0.2, 9);
      const out = pout.sample(pout.duration + 1);
      expect([out.x, out.z]).toEqual([e.x, e.z]);
      // leaving from the counter is a turn in place (they face the cook), then a walk
      expect(pout.sample(0).clip).toMatch(/^turn_/);
    });
  }

  it('the inspector comes in to his place beside the counter without crossing it', () => {
    const pos = inspectorPos(LAYOUT.spots);
    const p = new Path();
    routeToSpot(p, pos.x + 3, pos.z - 2.8, pos.x, pos.z).build({ yaw0: -1, endYaw: -0.3, cruise: 1.08 });
    for (const s of trace(p, 1 / 60)) {
      expect(s.z).toBeLessThan(LAYOUT.counterZ - 0.3);
      expect(Math.hypot(s.x - LAYOUT.spotX(LAYOUT.spots - 1), s.z - LAYOUT.spotZ)).toBeGreaterThanOrEqual(0.75);
    }
  });
});
