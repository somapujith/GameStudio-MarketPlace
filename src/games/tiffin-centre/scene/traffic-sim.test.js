import { describe, expect, it } from 'vitest';
import { STEP, TYPES, createTrafficSim, densityAt, fleetFor } from './traffic-sim.js';

const ROAD = { kerbZ: -6.5, roadMid: -11.1, farKerbZ: -15.8 };
const run = (sim, seconds, each) => {
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    sim.step();
    each?.(sim, i);
  }
};
const snapshot = (sim) => sim.vehicles.map((v) => (v.active ? [v.id, v.x, v.y, v.v, v.wheel, v.pitch, v.lean, v.ind, v.brake] : [v.id, 'off']));

describe('fleetFor: the Hyderabad mix', () => {
  it('is mostly two-wheelers, autos and cars, with a bus once the pool has four, and a bicycle from nine', () => {
    for (const n of [4, 6, 8, 10, 14, 18, 24]) {
      const f = fleetFor(n);
      expect(f).toHaveLength(n);
      const c = (t) => f.filter((x) => x === t).length;
      expect(c('bus')).toBe(n >= 18 ? 2 : 1);
      expect(c('bicycle')).toBe(n >= 9 ? 1 : 0);
      expect(c('scooter') + c('moto')).toBeGreaterThanOrEqual(Math.floor(n * 0.3));
      expect(c('auto')).toBeGreaterThanOrEqual(1);
      expect(c('car')).toBeGreaterThanOrEqual(1);
      for (const t of f) expect(TYPES[t]).toBeTruthy();
    }
    expect(fleetFor(0)).toEqual([]);
    // any prefix is a mix: the first four are four different kinds
    expect(new Set(fleetFor(14).slice(0, 4)).size).toBe(4);
  });
});

describe('the traffic model (traffic-sim.js)', () => {
  it('never lets two vehicles overlap in ten simulated minutes, keeps speeds within each driver\'s limit, and never needs its safety clamp', { timeout: 120000 }, () => {
    for (const n of [8, 14, 22]) {
      for (const seed of [1, 7, 2026]) {
        const sim = createTrafficSim({ road: ROAD, fleet: fleetFor(n), seed });
        let worst = 0;
        let fast = 0;
        let maxActive = 0;
        run(sim, 600, (s, i) => {
          worst = Math.max(worst, s.debugOverlaps());
          let a = 0;
          for (const v of s.vehicles) {
            if (!v.active) continue;
            a++;
            if (v.v < 0 || v.v > v.v0 * v.vMul * 1.005 + 0.05) fast++;
          }
          maxActive = Math.max(maxActive, a);
          // the rush hour and a quiet hour, so vehicles also leave and come back
          if (i === 6000) s.setHour(14);
          if (i === 12000) s.setHour(18);
        });
        expect(worst, `overlaps n=${n} seed=${seed}`).toBe(0);
        expect(fast, `speeds n=${n} seed=${seed}`).toBe(0);
        expect(sim.stats.clamps, `clamps n=${n} seed=${seed}`).toBe(0);
        expect(sim.stats.minGap, `min gap n=${n} seed=${seed}`).toBeGreaterThan(0.1);
        expect(sim.stats.laneChanges, 'lane changes happen').toBeGreaterThan(n * 2);
        expect(sim.stats.spawns, 'vehicles enter').toBeGreaterThan(n * 4);
        expect(maxActive).toBeGreaterThanOrEqual(Math.min(n, 4));
      }
    }
  });

  it('is frame-rate independent: 30 fps, 144 fps and ragged frame times give the same traffic, step for step', () => {
    const make = () => createTrafficSim({ road: ROAD, fleet: fleetFor(14), seed: 11 });
    const a = make();
    const b = make();
    const c = make();
    let ta = 0;
    while (ta < 60 - 1e-9) {
      a.advance(1 / 30);
      ta += 1 / 30;
    }
    for (let i = 0; i < 60 * 144; i++) b.advance(1 / 144);
    // a ragged frame-time sequence (5 to 90 ms) adding up to the same 60 s
    let left = 60;
    let k = 0;
    while (left > 1e-9) {
      const dt = Math.min(left, [0.005, 0.016, 0.033, 0.09, 0.011, 0.041][k++ % 6]);
      c.advance(dt);
      left -= dt;
    }
    expect(a.stats.steps).toBe(1800);
    expect(b.stats.steps).toBe(1800);
    expect(c.stats.steps).toBe(1800);
    expect(snapshot(b)).toEqual(snapshot(a));
    expect(snapshot(c)).toEqual(snapshot(a));
    // and the interpolated pose a frame sees lies on the step-to-step segment (no extrapolation, no jump)
    const pose = {};
    for (const v of b.vehicles) {
      if (!v.active) continue;
      b.pose(v, 0.5, pose);
      expect(Math.abs(pose.x - (v.x + v.px) / 2)).toBeLessThan(1e-9);
      expect(Math.abs(v.x - v.px)).toBeLessThan(v.P.v0 * 1.3 * STEP + 1e-6);
    }
  });

  it('is deterministic for a seed (and a different seed is different traffic)', () => {
    const a = createTrafficSim({ road: ROAD, fleet: fleetFor(12), seed: 5 });
    const b = createTrafficSim({ road: ROAD, fleet: fleetFor(12), seed: 5 });
    const c = createTrafficSim({ road: ROAD, fleet: fleetFor(12), seed: 6 });
    run(a, 90);
    run(b, 90);
    run(c, 90);
    expect(snapshot(a)).toEqual(snapshot(b));
    expect(snapshot(a)).not.toEqual(snapshot(c));
  });

  it('wheels spin at the rate the speed asks for: angle = distance driven / wheel radius', () => {
    const sim = createTrafficSim({ road: ROAD, fleet: fleetFor(14), seed: 3 });
    const dist = new Map();
    const w0 = new Map();
    for (const v of sim.vehicles) if (v.active) {
      dist.set(v.id, 0);
      w0.set(v.id, v.wheel);
    }
    const last = new Map(sim.vehicles.map((v) => [v.id, v.x]));
    let checked = 0;
    run(sim, 6, (s) => {
      for (const v of s.vehicles) {
        if (!dist.has(v.id)) continue;
        if (!v.active) {
          dist.delete(v.id);
          continue;
        }
        dist.set(v.id, dist.get(v.id) + Math.abs(v.x - last.get(v.id)));
        last.set(v.id, v.x);
      }
    });
    for (const v of sim.vehicles) {
      if (!dist.has(v.id) || !v.active) continue;
      const d = dist.get(v.id);
      expect(Math.abs((v.wheel - w0.get(v.id)) * v.P.wheelR - d), v.type).toBeLessThan(1e-6 + d * 1e-9);
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('yields to a pedestrian on the carriageway: nobody touches them, everyone near them slows to a crawl, then the road flows again', () => {
    const sim = createTrafficSim({ road: ROAD, fleet: fleetFor(16), seed: 9 });
    run(sim, 20);
    // a person standing in the middle of the near carriageway at x = 0 (the near side drives -x: vehicles come from +x)
    const person = { x: 0, z: -8.8, r: 0.3 };
    sim.setCrossers([person]);
    let hit = 0;
    let near = 0;
    let fastNear = 0;
    let slowed = 0;
    const speeds = [];
    run(sim, 30, (s, i) => {
      for (const v of s.vehicles) {
        if (!v.active || v.k !== 0) continue;
        if (i * STEP < 2.5) continue; // the person appeared out of nowhere: give the drivers a reaction and braking time
        const dz = Math.abs(v.z - person.z) - v.P.wid / 2 - person.r;
        const dx = Math.abs(v.x - person.x) - v.P.len / 2 - person.r;
        if (dz < 0 && dx < 0) hit++;
        if (dz < 1.0 && dx < 1.0) {
          near++;
          speeds.push(v.v);
          if (v.v > 5.5) fastNear++; // 20 km/h within a metre of someone standing in the road
        }
        if (v.x > person.x && v.x - person.x < 15 && dz < 1.5 && v.v < 2) slowed++;
      }
    });
    expect(hit).toBe(0);
    expect(near).toBeGreaterThan(0);
    expect(fastNear).toBe(0);
    speeds.sort((a, b) => a - b);
    expect(speeds[speeds.length >> 1]).toBeLessThan(4);
    expect(slowed).toBeGreaterThan(0);
    expect(sim.stats.yields).toBeGreaterThan(0);
    // crossed: the traffic is back to its pace
    sim.setCrossers(null);
    run(sim, 20);
    const pace = sim.vehicles.filter((v) => v.active && v.k === 0 && v.type === 'car');
    expect(pace.some((v) => v.v > 6)).toBe(true);
  });

  it('goes round (or waits behind) the street\'s cow at the road edge, never through it', () => {
    const sim = createTrafficSim({ road: ROAD, fleet: fleetFor(16), seed: 31 });
    const cow = { x: 0, z: -6.8, r: 0.4, len: 2.3 };
    sim.setObstacles([cow]);
    let hit = 0;
    run(sim, 240, (s, i) => {
      cow.x = 25 - (i * STEP) * 0.4; // ambling along the edge at 0.4 m/s, the way the near-side traffic goes (street.js)
      for (const v of s.vehicles) {
        if (!v.active || v.k !== 0) continue;
        if (Math.abs(v.z - cow.z) < v.P.wid / 2 + 0.3 && Math.abs(v.x - cow.x) < v.P.len / 2 + cow.len / 2) hit++; // the cow is 0.6 m wide
      }
    });
    expect(hit).toBe(0);
    expect(sim.debugOverlaps()).toBe(0);
  });

  it('a person walking across in front of a car: the car brakes, honks maybe, and lets them pass', () => {
    const fleet = ['car'];
    const sim = createTrafficSim({ road: ROAD, fleet, seed: 4, warm: 0 });
    const car = sim.vehicles[0];
    // put it on the near side, 30 m before the crossing, at speed
    sim.setDensity(1);
    car.active = true;
    car.k = 0;
    car.x = 30;
    car.px = 30;
    car.v = 9;
    // the pedestrian steps off the near kerb at x = 0 and walks across at 1.3 m/s
    const p = { x: 0, z: -6.3, vz: -1.3, r: 0.3 };
    sim.setCrossers([p]);
    let minDist = Infinity;
    for (let i = 0; i < 20 / STEP; i++) {
      p.z = Math.max(-16, p.z + p.vz * STEP);
      if (p.z <= -15.9) sim.setCrossers(null);
      sim.step();
      if (car.active && Math.abs(car.z - p.z) < car.P.wid / 2 + p.r) minDist = Math.min(minDist, Math.abs(car.x - p.x) - car.P.len / 2);
    }
    expect(minDist).toBeGreaterThan(0.5);
    expect(sim.stats.maxDecel).toBeGreaterThan(0.5);
  });

  it('the bus pulls in at its stop, dwells with the engine idling, indicates right and pulls out', () => {
    const sim = createTrafficSim({ road: ROAD, fleet: fleetFor(10), seed: 21, stops: [{ dir: 1, x: 11 }, { dir: -1, x: -23 }] });
    const bus = sim.vehicles.find((v) => v.type === 'bus');
    const events = [];
    sim.onSound = (e) => events.push(e);
    let dwelt = 0;
    let rightBeforeGo = false;
    let lastMode = bus.mode;
    run(sim, 600, () => {
      if (!bus.active) return;
      if (bus.mode === 2) {
        dwelt += STEP;
        expect(bus.v).toBe(0);
        expect(Math.abs(bus.x + bus.dir * bus.P.len / 2 - bus.stopX)).toBeLessThan(2.2);
      }
      if (lastMode === 3 && bus.mode === 4) rightBeforeGo = bus.ind === 1;
      lastMode = bus.mode;
    });
    expect(dwelt).toBeGreaterThan(4.5);
    expect(rightBeforeGo).toBe(true);
    expect(events.some((e) => e.type === 'brake' && e.kind === 'bus' && e.air)).toBe(true);
  });

  it('cars, autos and buses that indicate put the indicator on before they move over; brake lights light when braking', () => {
    const sim = createTrafficSim({ road: ROAD, fleet: fleetFor(18), seed: 13 });
    const since = new Map();
    let moves = 0;
    let early = 0;
    let brakingDark = 0;
    run(sim, 300, (s) => {
      for (const v of s.vehicles) {
        if (!v.active) continue;
        if (v.ind !== 0 && !since.has(v.id)) since.set(v.id, s.time);
        if (v.ind === 0) since.delete(v.id);
        if (v.lc === 2 && v.u > 0 && v.u < 0.02 && v.indicates && v.mode === 0) {
          moves++;
          if (since.has(v.id) && s.time - since.get(v.id) >= 0.55) early++;
        }
        if (v.aEff < -1 && v.type !== 'bicycle' && !v.brake) brakingDark++;
      }
    });
    expect(moves).toBeGreaterThan(5);
    expect(early / moves).toBeGreaterThan(0.95);
    expect(brakingDark).toBe(0);
  });

  it('two-wheelers lean into a lane change and every body dives when it brakes hard', () => {
    const sim = createTrafficSim({ road: ROAD, fleet: fleetFor(18), seed: 17 });
    let agree = 0;
    let disagree = 0;
    let dive = 0;
    let squat = 0;
    run(sim, 240, (s) => {
      for (const v of s.vehicles) {
        if (!v.active) continue;
        if (v.P.two && Math.abs(v.latA) > 1.2 && Math.abs(v.lean) > 0.02) {
          if (Math.sign(v.lean) === Math.sign(v.latA)) agree++;
          else disagree++;
        }
        if (v.aEff < -2.5 && v.pitch < 0) dive++;
        if (v.aEff > 0.8 && v.pitch > 0) squat++;
      }
    });
    expect(agree).toBeGreaterThan(10);
    expect(agree / (agree + disagree)).toBeGreaterThan(0.8);
    expect(dive).toBeGreaterThan(0);
    expect(squat).toBeGreaterThan(0);
  });

  it('answers the crowd: timeToArrival / clearAhead see a vehicle coming, and say clear once it has gone by', () => {
    const sim = createTrafficSim({ road: ROAD, fleet: ['car'], seed: 2, warm: 0 });
    const car = sim.vehicles[0];
    // nothing on the road: always clear
    car.active = false;
    expect(sim.timeToArrival(0, -6.5, -11.1)).toBe(Infinity);
    expect(sim.clearAhead(0, -6.5, -11.1, 5)).toBe(true);
    // a car on the near side at x = 40, driving -x at its desired speed: it reaches x = 0 in about 40 / v0 s
    Object.assign(car, { active: true, k: 0, dir: -1, x: 40, v: car.v0, z: -7.7 });
    const t = sim.timeToArrival(0, -7, -9);
    const expectT = (40 - car.P.len / 2 - 1) / car.v0;
    expect(Math.abs(t - expectT)).toBeLessThan(0.05);
    expect(sim.clearAhead(0, -7, -9, expectT - 0.5)).toBe(true);
    expect(sim.clearAhead(0, -7, -9, expectT + 0.5)).toBe(false);
    // the other carriageway is not in its way, nor is a strip it does not overlap
    expect(sim.timeToArrival(0, -12, -15)).toBe(Infinity);
    // a stopped car is still a hazard (it may pull away): finite, later than if it were moving
    car.v = 0;
    expect(sim.timeToArrival(0, -7, -9)).toBeGreaterThan(expectT);
    expect(sim.timeToArrival(0, -7, -9)).toBeLessThan(20);
    // on top of the crossing: 0; gone by: Infinity
    car.x = 0.5;
    expect(sim.timeToArrival(0, -7, -9)).toBe(0);
    car.x = -10;
    expect(sim.timeToArrival(0, -7, -9)).toBe(Infinity);
  });

  it('emits honks, brakes and revs with a position, often enough to make a street sound busy', () => {
    const events = [];
    const sim = createTrafficSim({ road: ROAD, fleet: fleetFor(16), seed: 8, onSound: (e) => events.push(e) });
    run(sim, 300);
    const by = (t) => events.filter((e) => e.type === t);
    expect(by('honk').length).toBeGreaterThan(10);
    expect(by('rev').length).toBeGreaterThan(5);
    expect(by('brake').length).toBeGreaterThan(0);
    for (const e of events) {
      expect(['honk', 'brake', 'rev']).toContain(e.type);
      expect(Number.isFinite(e.x) && Number.isFinite(e.z) && Number.isFinite(e.y)).toBe(true);
      expect(e.z).toBeLessThan(-6);
      expect(e.z).toBeGreaterThan(-16);
      expect(e.strength).toBeGreaterThanOrEqual(0);
      expect(e.strength).toBeLessThanOrEqual(1);
      expect(TYPES[e.kind]).toBeTruthy();
    }
    for (const h of by('honk')) expect(h.count).toBeGreaterThanOrEqual(1);
    // not a wall of noise either: the street's horn budget is a honk every 3 s at most, on average
    expect(by('honk').length).toBeLessThanOrEqual(300 / 3 + 3);
  });

  it('follows the hour: thin at 3 am, busy at the evening rush (vehicles leave and enter at the ends, never pop)', () => {
    expect(densityAt(3)).toBeLessThan(densityAt(13));
    expect(densityAt(18)).toBe(1);
    const sim = createTrafficSim({ road: ROAD, fleet: fleetFor(16), seed: 12 });
    const active = () => sim.vehicles.filter((v) => v.active).length;
    sim.setHour(18);
    run(sim, 60);
    const busy = active();
    sim.setHour(3);
    // anything that disappears does so beyond the ends of the road
    let popped = 0;
    const was = new Map(sim.vehicles.map((v) => [v.id, v.active]));
    run(sim, 90, (s) => {
      for (const v of s.vehicles) {
        if (was.get(v.id) && !v.active && Math.abs(v.x) < 60) popped++;
        was.set(v.id, v.active);
      }
    });
    expect(active()).toBeLessThan(busy);
    expect(popped).toBe(0);
  });
});
