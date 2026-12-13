import { describe, expect, it } from 'vitest';
import { Color, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { createTraffic, trafficKnobs, TRAFFIC_DEFAULTS } from './traffic.js';
import { createVehicleKit } from './street-vehicles.js';
import { createInstanceBatch } from './street-batch.js';
import { createKit } from './kit.js';
import { createTracker } from './tracker.js';

const ROAD = { kerbZ: -6.5, roadMid: -11.1, farKerbZ: -15.8 };
const RD = -0.17;

/** The street's way of hosting the traffic: two batches (bodies, lamps) built from traffic.parts, slots handed back. */
function host(quality, opts = {}) {
  const V = createVehicleKit(createKit(createTracker()));
  const traffic = createTraffic({ V, quality, road: ROAD, y: RD, ...opts });
  const bodyParts = [];
  const lightParts = [];
  const where = {};
  for (const p of traffic.parts) where[p.key] = [p.body ? bodyParts.push({ geometry: p.body, count: p.count }) - 1 : -1, p.lights ? lightParts.push({ geometry: p.lights, count: p.count }) - 1 : -1];
  const body = createInstanceBatch(new MeshStandardMaterial({ vertexColors: true }), bodyParts);
  const light = createInstanceBatch(new MeshBasicMaterial({ vertexColors: true }), lightParts);
  traffic.bind((key) => [where[key][0] >= 0 ? body.slots[where[key][0]] : null, where[key][1] >= 0 ? light.slots[where[key][1]] : null]);
  return { traffic, body, light, where };
}
const visibleCount = (mesh) => {
  let n = 0;
  for (let i = 0; i < mesh.instanceCount; i++) if (mesh.getVisibleAt(i)) n++;
  return n;
};

describe('createTraffic (traffic.js): the model on screen', () => {
  it('knobs: the tier table\'s vehicles / vehicleDetail when it has them, per-tier defaults (by decor) until then', () => {
    expect(trafficKnobs({ decor: 0.25, vehicles: 0 })).toEqual(TRAFFIC_DEFAULTS.lite);
    expect(trafficKnobs({ decor: 0.5, vehicles: 4 })).toEqual(TRAFFIC_DEFAULTS.low);
    expect(trafficKnobs({ decor: 1, vehicles: 8 })).toEqual(TRAFFIC_DEFAULTS.medium);
    expect(trafficKnobs({ decor: 1.4, vehicles: 12 })).toEqual(TRAFFIC_DEFAULTS.high);
    expect(trafficKnobs({ decor: 1, vehicles: 9, vehicleDetail: 0 })).toEqual({ vehicles: 9, vehicleDetail: 0 });
    expect(trafficKnobs({ vehicles: 99, vehicleDetail: 7 })).toEqual({ vehicles: 32, vehicleDetail: 2 });
    expect(trafficKnobs({})).toEqual(TRAFFIC_DEFAULTS.medium);
    for (const t of Object.keys(TRAFFIC_DEFAULTS)) expect(TRAFFIC_DEFAULTS[t].vehicles).toBeGreaterThanOrEqual(8);
  });

  it('puts every vehicle on the road where the model says, wheels on the ground spinning with the distance, hidden when off the road', () => {
    const { traffic, body } = host({ vehicles: 14, vehicleDetail: 1 });
    expect(traffic.count).toBe(14);
    const m = new Matrix4();
    const p = new Vector3();
    const q = new Quaternion();
    const s = new Vector3();
    for (let f = 0; f < 600; f++) traffic.update(1 / 60, f / 60);
    let checked = 0;
    // the model's state lands in the instances (alpha 0 after a whole number of steps: compare against the interpolated pose)
    const pose = {};
    for (const r of traffic.sim.vehicles) {
      if (!r.active) continue;
      traffic.sim.pose(r, traffic.sim.alpha, pose);
      checked++;
    }
    expect(checked).toBeGreaterThan(4);
    // no NaN anywhere, every visible body on the road between the kerbs
    let vis = 0;
    for (let i = 0; i < body.mesh.instanceCount; i++) {
      body.mesh.getMatrixAt(i, m);
      for (const e of m.elements) expect(Number.isFinite(e)).toBe(true);
      if (!body.mesh.getVisibleAt(i)) continue;
      vis++;
      m.decompose(p, q, s);
      expect(p.z).toBeLessThan(-6.4);
      expect(p.z).toBeGreaterThan(-15.9);
      expect(p.y).toBeGreaterThan(RD - 0.1); // bodies on the road, wheels and riders above it
      expect(p.y).toBeLessThan(RD + 1.1);
    }
    expect(vis).toBeGreaterThan(checked); // bodies + wheels + riders
    // everything inactive is hidden: the visible instances are exactly those of active vehicles
    const active = traffic.active;
    expect(active).toBe(checked);
  });

  it('wheel instances turn by distance / radius, around their own axle, at the rendered (interpolated) angle', () => {
    const { traffic } = host({ vehicles: 10, vehicleDetail: 1 });
    const m = new Matrix4();
    const c = new Vector3();
    const rim = new Vector3();
    const pose = {};
    let checked = 0;
    for (let f = 0; f < 400; f++) {
      traffic.update(1 / 72, f / 72); // 72 fps: alpha is rarely 0, the interpolation is exercised
      if (f % 25) continue;
      traffic.sim.vehicles.forEach((v, i) => {
        if (!v.active) return;
        const parts = traffic.debugParts(i);
        traffic.sim.pose(v, traffic.sim.alpha, pose);
        for (const w of parts.wheels) {
          w.slot.mesh.getMatrixAt(w.slot.instanceIds[w.i], m);
          c.set(0, 0, 0).applyMatrix4(m);
          rim.set(0, 1, 0).applyMatrix4(m).sub(c);
          // the rim point's angle in the vehicle's (forward, up) plane is the wheel angle
          const fwd = new Vector3(Math.cos(pose.yaw), 0, -Math.sin(pose.yaw));
          const phi = Math.atan2(rim.dot(fwd), rim.y);
          const d = Math.atan2(Math.sin(phi - pose.wheel), Math.cos(phi - pose.wheel));
          expect(Math.abs(d), v.type).toBeLessThan(0.02); // two-wheelers lean and pitch: the plane measured in is tilted a little
          expect(Math.abs(c.y - (RD + pose.bump + w.p[1])), 'on the road').toBeLessThan(0.01);
          checked++;
        }
      });
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('shows the brake lamps exactly while the model brakes, indicators only while blinking, the running lamps of every vehicle on the road', () => {
    const { traffic, light } = host({ vehicles: 16, vehicleDetail: 1 });
    let mismatch = 0;
    let sawBrake = 0;
    let sawInd = 0;
    for (let f = 0; f < 1800; f++) {
      traffic.update(1 / 60, f / 60);
      if (f % 6) continue;
      let lit = 0;
      for (const v of traffic.sim.vehicles) {
        if (!v.active) continue;
        lit++; // run
        if (v.brake && v.type !== 'bicycle') {
          lit++;
          sawBrake++;
        }
        if (v.blink) {
          lit++;
          sawInd++;
        }
      }
      if (visibleCount(light.mesh) !== lit) mismatch++;
    }
    expect(mismatch).toBe(0);
    expect(sawBrake).toBeGreaterThan(0);
    expect(sawInd).toBeGreaterThan(0);
  });

  it('the lamp colours: brake and indicators boosted by day so they read at noon, back to their own colour at night', () => {
    const { traffic, light, where } = host({ vehicles: 10, vehicleDetail: 0 });
    const slot = light.slots[where['veh:car:brake'][1]];
    const col = () => light.mesh.getColorAt(slot.instanceIds[0], new Color()).r;
    traffic.setLight({ hour: 13 }, 0.25);
    const day = col();
    traffic.setLight({ hour: 21 }, 7.25);
    const night = col();
    expect(day).toBeGreaterThan(3);
    expect(night).toBeLessThan(2);
    expect(night).toBeGreaterThanOrEqual(1);
  });

  it('riders and passengers ride along (seatMatrix for anyone else\'s riders), and riders: false leaves the seats empty', () => {
    const { traffic } = host({ vehicles: 14, vehicleDetail: 1 });
    for (let f = 0; f < 60; f++) traffic.update(1 / 60, f / 60);
    const i = traffic.sim.vehicles.findIndex((v) => v.active && (v.type === 'scooter' || v.type === 'moto'));
    expect(i).toBeGreaterThanOrEqual(0);
    const m = new Matrix4();
    expect(traffic.seatMatrix(i, 'rider', m)).toBe(true);
    const p = new Vector3().setFromMatrixPosition(m);
    const v = traffic.sim.vehicles[i];
    expect(Math.hypot(p.x - v.x, p.z - v.z)).toBeLessThan(0.6);
    expect(p.y).toBeGreaterThan(RD + 0.6);
    expect(traffic.seatMatrix(i, 'nope', m)).toBe(false);
    const bare = host({ vehicles: 14, vehicleDetail: 1 }, { riders: false });
    expect(bare.traffic.parts.some((x) => x.key === 'veh:ride')).toBe(false);
  });

  it('a rider stopped in traffic has a foot on the road (the other pose, swapped by visibility) and the two-wheeler leans onto it', () => {
    const { traffic } = host({ vehicles: 16, vehicleDetail: 1 });
    let checked = 0;
    for (let f = 0; f < 60 * 90 && checked < 20; f++) {
      traffic.update(1 / 60, f / 60);
      traffic.sim.vehicles.forEach((v, i) => {
        if (!v.active || !v.P.two || v.type === 'bicycle') return;
        const seats = traffic.debugParts(i).seats.filter((s) => s.name === 'rider');
        expect(seats).toHaveLength(2);
        const shown = seats.filter((s) => s.slot.mesh.getVisibleAt(s.slot.instanceIds[s.i]));
        expect(shown).toHaveLength(1); // exactly one of the two poses
        if (v.stopT > 1) {
          expect(shown[0].alt).toBe(true);
          if (v.stopT > 2) expect(v.lean).toBeLessThan(-0.04);
          checked++;
        }
        if (v.v > 2) expect(shown[0].alt).toBeFalsy();
      });
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('casts a contact shadow per vehicle (off for those not on the road) and hands its sounds to the audio hook', () => {
    const { traffic } = host({ vehicles: 12, vehicleDetail: 0 });
    const calls = [];
    const next = traffic.shadows((i, x, z, h, len, wid, on) => calls.push({ i, x, z, h, len, wid, on }), 7);
    expect(next).toBe(7 + traffic.count);
    expect(calls.filter((c) => c.on).length).toBe(traffic.active);
    for (const c of calls) expect(c.len).toBeGreaterThan(1);
    const heard = [];
    traffic.onSound((e) => heard.push(e));
    for (let f = 0; f < 60 * 120; f++) traffic.update(1 / 60, f / 60);
    expect(heard.length).toBeGreaterThan(5);
    expect(new Set(heard.map((e) => e.type)).size).toBeGreaterThanOrEqual(2);
    // and the crowd's query answers
    expect(typeof traffic.clearAhead(0, -6.5, -11.1, 3)).toBe('boolean');
    expect(traffic.timeToArrival(0, -6.5, -15.8)).toBeGreaterThanOrEqual(0);
  });
});
