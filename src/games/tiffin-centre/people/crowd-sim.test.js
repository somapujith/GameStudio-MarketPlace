import { describe, expect, it } from 'vitest';
import { createCrowdSim, densityAt, laneZ, OBSTACLES, PATHS, resolveClip, ROAD, SPOTS, WRAP_X } from './crowd-sim.js';

const CLIPS = { walk: { speed: 1.2, dur: 1.2, loop: true }, walk_talk: { speed: 1.2, dur: 2.4, loop: true }, idle: { speed: 0, dur: 5, loop: true }, talk: { speed: 0, dur: 4, loop: true }, look_around: { speed: 0, dur: 4.6, loop: false }, wait: { speed: 0, dur: 5, loop: true } };
const avatars = [
  { sex: 'm', age: 'adult', clips: CLIPS },
  { sex: 'f', age: 'adult', clips: CLIPS },
  { sex: 'm', age: 'adult', clips: CLIPS },
];
const clipInfo = (_, n) => CLIPS[n] || null;
const make = (o = {}) => createCrowdSim({ count: 20, avatars, seed: 7, clipInfo, ...o });
const run = (sim, seconds, env = {}, dt = 1 / 30) => {
  for (let t = 0; t < seconds; t += dt) sim.update(dt, { hour: 12, ...env });
};

describe('footpath lanes', () => {
  it('keeps clear of the obstacles on the footpath and inside its edges', () => {
    for (const o of OBSTACLES) {
      for (const path of ['near', 'far']) {
        const P = PATHS[path];
        if (o[1] < P.z0 - 0.5 || o[1] > P.z1 + 0.5) continue;
        for (const zPref of [P.z0, (P.z0 + P.z1) / 2, P.z1]) {
          const z = laneZ(path, o[0], zPref);
          expect(z).toBeGreaterThanOrEqual(P.z0 - 1e-9);
          expect(z).toBeLessThanOrEqual(P.z1 + 1e-9);
          // either clear of the obstacle, or pressed to the footpath edge (no room on either side)
          const clear = Math.abs(z - o[1]) >= o[2] + 0.32 - 0.05; // neighbouring obstacles may pull a few cm
          const atEdge = Math.abs(z - P.z0) < 1e-6 || Math.abs(z - P.z1) < 1e-6;
          expect(clear || atEdge).toBe(true);
        }
      }
    }
  });
  it('is smooth: no jump between two points 10 cm apart', () => {
    for (let x = -30; x < 30; x += 0.1) expect(Math.abs(laneZ('near', x + 0.1, -5.4) - laneZ('near', x, -5.4))).toBeLessThan(0.12);
  });
});

describe('clips and density', () => {
  it('falls back to a clip the avatar has', () => {
    expect(resolveClip(new Set(['walk', 'idle']), 'walk_talk')).toBe('walk');
    expect(resolveClip(new Set(['walk', 'idle']), 'phone_text')).toBe('idle');
    expect(resolveClip({ walk: 1, wait: 1 }, 'look_around')).toBe('wait');
    expect(resolveClip(new Set(['walk']), 'newspaper')).toBe('walk');
  });
  it('the street is busy at the rush hours and thin late at night', () => {
    expect(densityAt(9.5)).toBeGreaterThan(0.95);
    expect(densityAt(18.5)).toBeGreaterThan(0.95);
    expect(densityAt(14)).toBeLessThan(densityAt(9.5));
    expect(densityAt(2)).toBeLessThan(0.3);
  });
});

describe('the crowd simulation', () => {
  it('is deterministic for a seed', () => {
    const a = make();
    const b = make();
    run(a, 20);
    run(b, 20);
    expect(a.agents.map((x) => [x.x, x.z, x.state])).toEqual(b.agents.map((x) => [x.x, x.z, x.state]));
  });

  it('keeps everyone on a footpath or the zebra, at walking speeds, facing where they go', () => {
    const sim = make({ traffic: { clearAhead: () => true } });
    let maxV = 0;
    for (let k = 0; k < 2400; k++) {
      const before = sim.agents.map((a) => [a.x, a.z, a.spawns]);
      sim.update(1 / 30, { hour: 12 });
      sim.agents.forEach((a, i) => {
        expect(Number.isFinite(a.x) && Number.isFinite(a.z) && Number.isFinite(a.yaw)).toBe(true);
        expect(Math.abs(a.x)).toBeLessThanOrEqual(WRAP_X + 1);
        if (a.path === 'road') {
          expect(Math.abs(a.x - ROAD.zebraX)).toBeLessThan(2.2);
          expect(a.z).toBeLessThanOrEqual(ROAD.nearKerb + 0.2);
          expect(a.z).toBeGreaterThanOrEqual(ROAD.farKerb - 0.3);
        } else {
          const P = PATHS[a.path];
          expect(a.z).toBeGreaterThan(P.z0 - 0.45);
          expect(a.z).toBeLessThan(P.z1 + 0.45);
        }
        maxV = Math.max(maxV, a.v);
        // moving: the step taken points the way the person faces (no crabbing sideways, no moonwalk)
        const dx = a.x - before[i][0];
        const dz = a.z - before[i][1];
        const d = Math.hypot(dx, dz);
        if (d > 0.01 && a.spawns === before[i][2]) {
          const cos = (dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw)) / d;
          expect(cos).toBeGreaterThan(0.999);
        }
      });
    }
    expect(maxV).toBeLessThan(2.0);
  });

  it('times the walk cycle from the ground speed and the person\'s size (no sliding)', () => {
    const sim = make();
    run(sim, 3);
    const a = sim.agents.find((x) => x.state === 'walk' && x.anim.a === 'walk' && x.anim.w === 1 && x.v > 0.5);
    expect(a).toBeTruthy();
    const p0 = a.anim.pa;
    const x0 = a.x;
    const z0 = a.z;
    const dt = 1 / 60;
    sim.update(dt, { hour: 12 });
    if (a.anim.a === 'walk') {
      const dist = Math.hypot(a.x - x0, a.z - z0);
      // cycles advanced x stride (speed x dur x scale) = metres walked
      expect((a.anim.pa - p0) * CLIPS.walk.speed * CLIPS.walk.dur * a.scale).toBeCloseTo(dist, 3);
    }
  });

  it('people stop at spots, one person a spot, and leave again', () => {
    const sim = make({ count: 30 });
    const seen = new Set();
    for (let k = 0; k < 30 * 120; k++) {
      sim.update(1 / 30, { hour: 18 });
      const at = new Map();
      for (const a of sim.agents) {
        if (a.state !== 'stand' || a.leader >= 0 || !a.spot) continue;
        seen.add(a.spot.id);
        expect(at.has(a.spot.id)).toBe(false);
        at.set(a.spot.id, a.id);
        expect(Math.hypot(a.x - a.spot.x, a.z - a.spot.z)).toBeLessThan(0.2);
      }
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
    expect(SPOTS.length).toBeGreaterThan(seen.size - 1);
  });

  it('two friends are never twins, and elders stay a few', () => {
    const av = [...avatars, { sex: 'm', age: 'elder', clips: CLIPS }];
    const sim = make({ count: 40, avatars: av });
    for (let k = 0; k < 30 * 90; k++) {
      sim.update(1 / 30, { hour: 12 });
      if (k % 30) continue;
      for (const a of sim.agents) if (a.leader >= 0) expect(a.avatar).not.toBe(sim.agents[a.leader].avatar);
    }
    const elders = sim.agents.filter((a) => a.avatar === 3).length;
    expect(elders).toBeLessThan(40 / 4); // fewer than an even share
  });

  it('a pair walks side by side and stays together', () => {
    const sim = make();
    const f = sim.agents.find((a) => a.leader >= 0);
    expect(f).toBeTruthy();
    for (let k = 0; k < 30 * 60; k++) {
      sim.update(1 / 30, { hour: 12 });
      const l = sim.agents[f.leader];
      if (l.state === 'walk' && f.state === 'walk' && Math.abs(l.x) < WRAP_X - 2 && l.v > 0.6) expect(Math.abs(f.x - l.x)).toBeLessThan(1.6);
    }
  });

  it('crosses only when the traffic says the half of the road in front is clear, and gets to the other side', () => {
    let open = false;
    const asked = [];
    const traffic = {
      clearAhead(x, z0, z1, s) {
        asked.push([x, z0, z1, s]);
        return open;
      },
    };
    const sim = make({ count: 30, traffic });
    let crossedWhileClosed = 0;
    let arrived = 0;
    const wasOnRoad = new Set();
    for (let k = 0; k < 30 * 240; k++) {
      open = Math.floor(k / (30 * 8)) % 2 === 1; // 8 s closed, 8 s open, ...
      const before = new Set(sim.agents.filter((a) => a.path === 'road').map((a) => a.id));
      sim.update(1 / 30, { hour: 12 });
      for (const a of sim.agents) {
        if (a.path === 'road' && !before.has(a.id) && !open) crossedWhileClosed++;
        if (a.path === 'road') wasOnRoad.add(a.id);
        if (wasOnRoad.has(a.id) && a.path !== 'road') {
          arrived++;
          wasOnRoad.delete(a.id);
        }
      }
    }
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every(([, z0, z1, s]) => z0 < z1 && s > 2)).toBe(true);
    expect(crossedWhileClosed).toBe(0);
    expect(arrived).toBeGreaterThan(0);
    expect(sim.crossers()).toEqual(sim.agents.filter((a) => a.on && a.path === 'road'));
  });

  it('a night street starts thin (density applies from the first frame, not as people wrap round)', () => {
    const night = make({ count: 40 });
    night.update(1 / 30, { hour: 2 });
    const day = make({ count: 40 });
    day.update(1 / 30, { hour: 9.5 });
    const on = (sim) => sim.agents.filter((a) => a.on).length;
    expect(on(night)).toBeLessThan(20);
    expect(on(day)).toBeGreaterThan(34);
    // a friend is out when the leader is
    for (const a of night.agents) if (a.leader >= 0) expect(a.on).toBe(night.agents[a.leader].on);
  });

  it('opens umbrellas in the rain and closes them after', () => {
    const sim = make();
    run(sim, 3, { rain: 1 });
    const on = sim.agents.filter((a) => a.state === 'walk');
    expect(on.every((a) => a.umbrella > 0.9)).toBe(true);
    run(sim, 3, { rain: 0 });
    expect(sim.agents.every((a) => a.umbrella < 0.1)).toBe(true);
  });

  it('plays a one-shot (look_around) once, then its fallback for a while', () => {
    const sim = make({ count: 6 });
    const a = sim.agents[0];
    a.state = 'stand';
    a.spot = { ...SPOTS[0], clips: ['look_around'] };
    a.timer = 100;
    a.want = 'look_around';
    a.leader = -1;
    const clips = [];
    let maxPhase = 0;
    for (let k = 0; k < 30 * 12; k++) {
      a.want = 'look_around';
      sim.update(1 / 30, { hour: 12 });
      clips.push(a.anim.a);
      if (a.anim.a === 'look_around') maxPhase = Math.max(maxPhase, a.anim.pa);
    }
    expect(clips[30]).toBe('look_around');
    expect(clips).toContain('idle');
    expect(maxPhase).toBeLessThan(1.05); // played once from its start, not looped
  });
});
