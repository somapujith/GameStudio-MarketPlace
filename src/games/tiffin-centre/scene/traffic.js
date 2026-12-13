// The street's traffic on screen: the model (traffic-sim.js) drives instances of the vehicle shapes (street-vehicles.js) inside the street's two
// shared BatchedMeshes (one body material, one lamp material: no draw call and no shader program of its own). Per vehicle: a body, its wheels
// (spinning at speed / radius, detail >= 1), seated riders, and four lamp parts: run (head + tail), brake, left and right indicators, the last
// three shown only while lit.
//
//   const traffic = createTraffic({ V, quality, road: STREET, y: RD, onSound })
//   for (const p of traffic.parts) addKind(p.key, p, p.count)     // the street adds the parts to its batches, then
//   traffic.bind(slotsOf)                                          // hands back the slots (setMatrixAt / setColorAt / mesh + instanceIds)
//   traffic.update(dt, t); traffic.setLight(L, lampK); traffic.shadows(setShadow, first) -> next free shadow index
//
// For the crowd: traffic.clearAhead(x, z0, z1, seconds), traffic.timeToArrival(x, z0, z1), traffic.setCrossers([{ x, z, vz? }]),
// traffic.seatMatrix(i, seat, out) (riders: false hides this module's own riders). For the audio: onSound / traffic.onSound(fn) receives
// { type: 'honk' | 'brake' | 'rev', kind, id, x, y, z, v, strength, count?, air? }.
import { Color, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { TYPES, createTrafficSim, fleetFor } from './traffic-sim.js';

/** What each tier gets until the quality table carries the traffic knobs (scene/quality.js belongs to the perf-floor stream). */
export const TRAFFIC_DEFAULTS = {
  min: { vehicles: 8, vehicleDetail: 0 },
  lite: { vehicles: 10, vehicleDetail: 0 },
  low: { vehicles: 12, vehicleDetail: 1 },
  medium: { vehicles: 16, vehicleDetail: 1 },
  high: { vehicles: 20, vehicleDetail: 2 },
};

/**
 * The pool size and the geometry detail for a tier's settings. `vehicles` and `vehicleDetail` are honoured as given once the table has
 * `vehicleDetail` (the two knobs arrive together); before that, `vehicles` still holds the old per-kind formula's input, so the tier is recognised
 * by its `decor` and gets TRAFFIC_DEFAULTS.
 */
export function trafficKnobs(q = {}) {
  if (Number.isFinite(q.vehicleDetail)) {
    return { vehicles: Math.max(4, Math.min(32, Math.round(q.vehicles ?? 12))), vehicleDetail: Math.max(0, Math.min(2, Math.round(q.vehicleDetail))) };
  }
  const decor = q.decor ?? 1;
  const tier = decor >= 1.4 ? 'high' : decor >= 1 ? 'medium' : decor >= 0.5 ? 'low' : 'lite';
  return { ...TRAFFIC_DEFAULTS[tier] };
}

const PALETTE = {
  car: ['#e9e9e6', '#a8acb0', '#9b1f1f', '#23457a', '#e9e9e6', '#5d6166', '#c2b48a', '#561a22', '#1b1b1e', '#e9e9e6'],
  scooter: ['#e8e6e0', '#1c1c1e', '#b3261e', '#2a5ca8', '#7a7f85', '#d9c24a', '#5a3d2a', '#2f7d4a'],
  moto: ['#1c1c1e', '#b3261e', '#22488f', '#9ea3a8', '#1c1c1e', '#7d1a1a'],
  bus: ['#b3231c', '#a61f1b', '#bb2a1e'],
};
const SHIRTS = ['#9a4a3a', '#3a5a82', '#e2ddd0', '#4a6a4a', '#c0a050', '#6a4a7a', '#b86a3a', '#4a4a52', '#2f5f8f', '#d8d2c0', '#7b2d3a', '#26496b'];
const SAREES = ['#c2186b', '#e2711d', '#138a8a', '#e6b800', '#b3261e', '#6a1b9a', '#2e7d32', '#d81b60'];
const HEIGHT = { auto: 1.75, scooter: 1.55, moto: 1.55, car: 1.52, bus: 3.0, bicycle: 1.7 };
const PIVOT = { auto: 0.5, car: 0.45, bus: 0.9 };
const SIGNALS = ['brake', 'indL', 'indR']; // where the body pitches and rolls about (above the axles); two-wheelers lean about the ground

export function createTraffic({ V, quality = {}, road, y = -0.17, seed = 2026, onSound = null, riders = true, xEnd = 52, sim: simOpts = {} } = {}) {
  const knobs = trafficKnobs(quality);
  const fleet = fleetFor(knobs.vehicles);
  const sim = createTrafficSim({ road, fleet, seed, xEnd, onSound, ...simOpts });
  const S = V.traffic(knobs.vehicleDetail);
  const two = (t) => t === 'scooter' || t === 'moto';

  // --- the parts the street adds to its batches, and the vehicles' places in them ------------------------------------------------------------
  const parts = [];
  const counts = {};
  const nOf = (t) => fleet.filter((x) => x === t).length;
  const recs = sim.vehicles.map((v) => ({ v, type: v.type, variant: 'std', idx: 0, body: null, wheels: [], lamps: {}, seats: [], shown: false, lit: {} }));
  const byType = {};
  for (const r of recs) (byType[r.type] ||= []).push(r);
  // autos: every third one in the green-and-yellow livery
  (byType.auto || []).forEach((r, i) => (r.variant = i % 3 === 2 ? 'gy' : 'yb'));
  const add = (key, body, lights, count) => {
    if (!count || (!body && !lights)) return;
    parts.push({ key, body, lights, count });
    counts[key] = count;
  };
  for (const [type, list] of Object.entries(byType)) {
    const s = S.types[type];
    for (const variant of Object.keys(s.bodies)) {
      const mine = list.filter((r) => r.variant === variant);
      mine.forEach((r, i) => (r.idx = i));
      add(`veh:${type}:${variant}`, s.bodies[variant], null, mine.length);
    }
    if (s.wheel && s.wheels.length) add(`veh:${type}:wheel`, s.wheel, null, list.length * s.wheels.length);
    for (const lamp of ['run', 'brake', 'indL', 'indR']) add(`veh:${type}:${lamp}`, null, s.lights[lamp], list.length);
  }
  const nTwo = nOf('scooter') + nOf('moto');
  if (riders) {
    add('veh:ride', S.riders.ride, null, nTwo);
    add('veh:rideStop', S.riders.rideStop, null, nTwo);
    add('veh:pillion', S.riders.pillion, null, nTwo);
    add('veh:cycle', S.riders.cycle, null, nOf('bicycle'));
    add('veh:cycleStop', S.riders.cycleStop, null, nOf('bicycle'));
    add('veh:passenger', S.riders.passenger, null, nOf('auto'));
  }

  // --- binding: slots, colours, starting visibility --------------------------------------------------------------------------------------------
  const tmpC = new Color();
  let bound = false;
  const allIds = []; // [mesh, instanceId] of every instance, for hiding
  function bind(slotsOf) {
    const slot = (key, which) => (counts[key] ? slotsOf(key)[which] : null);
    const typeIdx = {};
    let twoIdx = 0;
    for (const r of recs) {
      const s = S.types[r.type];
      const ti = (typeIdx[r.type] = (typeIdx[r.type] ?? -1) + 1);
      r.body = { slot: slot(`veh:${r.type}:${r.variant}`, 0), i: r.idx };
      const ws = slot(`veh:${r.type}:wheel`, 0);
      r.wheels = ws ? s.wheels.map((p, w) => ({ slot: ws, i: ti * s.wheels.length + w, p })) : [];
      for (const lamp of ['run', 'brake', 'indL', 'indR']) {
        const ls = slot(`veh:${r.type}:${lamp}`, 1);
        r.lamps[lamp] = ls ? { slot: ls, i: ti } : null;
      }
      r.seats = [];
      if (riders) {
        if (two(r.type)) {
          // riding, or stopped with a foot on the road (the model's stopT: stopped for a moment, until it is moving properly again)
          r.seats.push({ name: 'rider', slot: slot('veh:ride', 0), i: twoIdx, p: s.seats.rider, when: (v) => !(v.stopT > 0.25) });
          r.seats.push({ name: 'rider', slot: slot('veh:rideStop', 0), i: twoIdx, p: s.seats.rider, when: (v) => v.stopT > 0.25, alt: true });
          r.seats.push({ name: 'pillion', slot: slot('veh:pillion', 0), i: twoIdx, p: s.seats.pillion, when: (v) => v.pillion });
          twoIdx++;
        } else if (r.type === 'bicycle') {
          r.seats.push({ name: 'rider', slot: slot('veh:cycle', 0), i: ti, p: s.seats.rider, when: (v) => !(v.stopT > 0.25) });
          r.seats.push({ name: 'rider', slot: slot('veh:cycleStop', 0), i: ti, p: s.seats.rider, when: (v) => v.stopT > 0.25, alt: true });
        }
        else if (r.type === 'auto') r.seats.push({ name: 'passenger', slot: slot('veh:passenger', 0), i: ti, p: s.seats.passenger, when: (v) => v.passenger, dz: ti % 2 ? 0.24 : -0.24 });
      }
      // colours: the body tint (cars, two-wheelers, the bus), shirts and saris; lamps white (their own colours are in the geometry)
      const pal = PALETTE[r.type];
      if (r.body.slot && pal) r.body.slot.setColorAt(r.body.i, tmpC.set(pal[(r.v.id * 7 + ti * 3) % pal.length]));
      for (const st of r.seats) if (st.slot) st.slot.setColorAt(st.i, tmpC.set(st.name === 'pillion' ? SAREES[(r.v.id * 5) % SAREES.length] : SHIRTS[(r.v.id * 5 + st.i) % SHIRTS.length]));
      for (const part of [r.body, ...r.wheels, ...r.seats, ...Object.values(r.lamps)]) if (part && part.slot) allIds.push(part);
    }
    for (const p of allIds) setVisible(p, false);
    bound = true;
    lampColours(true);
  }
  const setVisible = (p, on) => p.slot.mesh.setVisibleAt(p.slot.instanceIds[p.i], on);

  // --- per frame ------------------------------------------------------------------------------------------------------------------------------------
  const pose = { x: 0, z: 0, yaw: 0, pitch: 0, lean: 0, wheel: 0, bump: 0, v: 0 };
  const _q = new Quaternion();
  const _q2 = new Quaternion();
  const _e = new Euler();
  const _p = new Vector3();
  const _one = new Vector3(1, 1, 1);
  const base = new Matrix4();
  const bodyM = new Matrix4();
  const loc = new Matrix4();
  const out = new Matrix4();
  const piv = new Vector3();
  let clock = 0;

  function show(r, on) {
    r.shown = on;
    setVisible(r.body, on);
    for (const w of r.wheels) setVisible(w, on);
    if (r.lamps.run) setVisible(r.lamps.run, on);
    for (const st of r.seats) if (st.slot) setVisible(st, on && st.when(r.v));
    for (const st of r.seats) st.on = on && st.when(r.v);
    if (!on) for (const k of SIGNALS) if (r.lamps[k] && r.lit[k]) {
      setVisible(r.lamps[k], false);
      r.lit[k] = false;
    }
  }
  const lamp = (r, key, on) => {
    const p = r.lamps[key];
    if (!p || r.lit[key] === on) return;
    r.lit[key] = on;
    setVisible(p, on);
  };

  function update(dt, t) {
    if (!bound) return;
    clock = t;
    const alpha = sim.advance(dt);
    for (let n = 0; n < recs.length; n++) {
      const r = recs[n];
      const v = r.v;
      if (!v.active) {
        if (r.shown) show(r, false);
        continue;
      }
      if (!r.shown) show(r, true);
      sim.pose(v, alpha, pose);
      const isTwo = v.P.two;
      // an auto's engine shakes the whole body at idle (the single-cylinder two-stroke judder)
      const judder = r.type === 'auto' && v.v < 0.6 ? Math.sin(t * 47 + n) * 0.0035 : 0;
      _p.set(pose.x, y + pose.bump + judder, pose.z);
      if (isTwo) {
        _e.set(pose.lean, pose.yaw, pose.pitch, 'YZX');
        _q.setFromEuler(_e);
        base.compose(_p, _q, _one);
        bodyM.copy(base);
      } else {
        _e.set(0, pose.yaw, 0, 'YZX');
        _q.setFromEuler(_e);
        base.compose(_p, _q, _one);
        // the body pitches and rolls about a point above the axles; the wheels stay on the road
        _e.set(pose.lean, 0, pose.pitch, 'YZX');
        _q2.setFromEuler(_e);
        piv.set(0, PIVOT[r.type] ?? 0.5, 0);
        _p.copy(piv).applyQuaternion(_q2);
        loc.compose(_p.set(piv.x - _p.x, piv.y - _p.y, piv.z - _p.z), _q2, _one);
        bodyM.multiplyMatrices(base, loc);
      }
      r.body.slot.setMatrixAt(r.body.i, bodyM);
      for (let w = 0; w < r.wheels.length; w++) {
        const wh = r.wheels[w];
        loc.makeRotationZ(-pose.wheel);
        loc.setPosition(wh.p[0], wh.p[1], wh.p[2]);
        out.multiplyMatrices(base, loc);
        wh.slot.setMatrixAt(wh.i, out);
      }
      for (let s = 0; s < r.seats.length; s++) {
        const st = r.seats[s];
        if (!st.slot) continue;
        const on = st.when(v);
        if (on !== st.on) {
          st.on = on;
          setVisible(st, on);
        }
        if (!on) continue;
        loc.makeTranslation(st.p[0], st.p[1], st.p[2] + (st.dz || 0));
        out.multiplyMatrices(bodyM, loc);
        st.slot.setMatrixAt(st.i, out);
      }
      // lamps ride on the body
      if (r.lamps.run) r.lamps.run.slot.setMatrixAt(r.lamps.run.i, bodyM);
      lamp(r, 'brake', v.brake);
      lamp(r, 'indL', v.blink && v.ind < 0);
      lamp(r, 'indR', v.blink && v.ind > 0);
      for (let s = 0; s < 3; s++) {
        const key = SIGNALS[s];
        if (r.lit[key]) r.lamps[key].slot.setMatrixAt(r.lamps[key].i, bodyM);
      }
    }
  }

  // --- lamps: brighter than the running lights by day (a brake light must read at noon), not blinding at night ---------------------------------
  let lampK = 1;
  const last = { brake: 0, ind: 0, aho: 0 };
  function lampColours(force) {
    if (!bound) return;
    const brake = Math.max(1.8, 1.05 / lampK);
    const ind = Math.max(1.4, 0.95 / lampK);
    const aho = Math.max(1, 0.55 / lampK); // two-wheelers keep their headlamp on by day (AHO), so it shows
    const near = (a, b) => Math.abs(a - b) <= 0.03 * Math.max(a, b);
    if (!force && near(brake, last.brake) && near(ind, last.ind) && near(aho, last.aho)) return;
    last.brake = brake;
    last.ind = ind;
    last.aho = aho;
    for (const r of recs) {
      if (r.lamps.brake) r.lamps.brake.slot.setColorAt(r.lamps.brake.i, tmpC.setRGB(brake, brake, brake));
      for (const k2 of ['indL', 'indR']) if (r.lamps[k2]) r.lamps[k2].slot.setColorAt(r.lamps[k2].i, tmpC.setRGB(ind, ind, ind));
      if (r.lamps.run) {
        const a = two(r.type) ? aho : 1;
        r.lamps.run.slot.setColorAt(r.lamps.run.i, tmpC.setRGB(a, a, a));
      }
    }
  }
  /** L: the lighting state (hour); k: the lamp material's current brightness (the street sets it from the night factor). */
  function setLight(L, k = 1) {
    if (L && Number.isFinite(L.hour)) sim.setHour(L.hour);
    lampK = Math.max(0.05, k);
    lampColours(false);
  }

  /** Contact shadows: set(i, x, z, height, length, width, on) for every vehicle, from index `first`; returns the next free index. */
  function shadows(set, first) {
    let i = first;
    for (const r of recs) {
      const v = r.v;
      set(i++, v.x, v.z, HEIGHT[r.type], v.P.len, v.P.wid, v.active ? 1 : 0);
    }
    return i;
  }

  /** The world matrix of a seat (rider / pillion / passenger) of vehicle i, for people provided by someone else; false when not on the road. */
  function seatMatrix(i, name, target) {
    const r = recs[i];
    if (!r || !r.v.active || !r.body.slot) return false;
    const s = S.types[r.type].seats[name];
    if (!s) return false;
    target.copy(r.body.slot ? bodyMOf(r) : base);
    loc.makeTranslation(s[0], s[1], s[2]);
    target.multiply(loc);
    return true;
  }
  const _bm = new Matrix4();
  const bodyMOf = (r) => {
    r.body.slot.mesh.getMatrixAt(r.body.slot.instanceIds[r.body.i], _bm);
    return _bm;
  };

  const api = {
    sim,
    knobs,
    parts,
    bind,
    update,
    setLight,
    shadows,
    seatMatrix,
    get count() {
      return recs.length;
    },
    get active() {
      let n = 0;
      for (const r of recs) if (r.v.active) n++;
      return n;
    },
    /** instances this traffic owns in the batches (bodies, wheels, riders / lamps) */
    get instances() {
      return { body: parts.filter((p) => p.body).reduce((s, p) => s + p.count, 0), lamps: parts.filter((p) => p.lights).reduce((s, p) => s + p.count, 0) };
    },
    /** where vehicle i lives in the batches: { body, wheels: [...], seats: [...], lamps: { run, brake, indL, indR } } of { slot, i } (tests, probes) */
    debugParts: (i) => {
      const r = recs[i];
      return r ? { body: r.body, wheels: r.wheels, seats: r.seats, lamps: r.lamps } : null;
    },
    clearAhead: (x, z0, z1, seconds = 4, margin = 1) => sim.clearAhead(x, z0, z1, seconds, margin),
    timeToArrival: (x, z0, z1, margin = 1) => sim.timeToArrival(x, z0, z1, margin),
    setCrossers: (list) => sim.setCrossers(list),
    /** the street's own obstacles on the road edge (the midday cow): [{ x, z, r, len }] or null */
    setObstacles: (list) => sim.setObstacles(list),
    /** the audio layer's hook: fn({ type: 'honk' | 'brake' | 'rev', kind, id, x, y, z, v, strength, count?, air? }) */
    onSound(fn) {
      sim.onSound = fn || null;
    },
    get stats() {
      return sim.stats;
    },
    get time() {
      return clock;
    },
    dispose() {
      sim.onSound = null;
    },
  };
  return api;
}

export { TYPES };
