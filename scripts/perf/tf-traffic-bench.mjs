// The traffic's CPU per frame in V8 without a browser:   node scripts/perf/tf-traffic-bench.mjs
// traffic.update + the two street batches' per-instance culling (BatchedMesh._updateDrawParameters, what three runs in onBeforeRender every frame), per
// tier default (TRAFFIC_DEFAULTS), and the street's old constant-speed vehicle loop (copied from street.js before the traffic stream) for comparison.
import { Matrix4, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Quaternion, Euler, Vector3, Object3D } from 'three';
import { createTraffic, TRAFFIC_DEFAULTS } from '../../src/games/tiffin-centre/scene/traffic.js';
import { createVehicleKit } from '../../src/games/tiffin-centre/scene/street-vehicles.js';
import { createInstanceBatch } from '../../src/games/tiffin-centre/scene/street-batch.js';
import { createKit } from '../../src/games/tiffin-centre/scene/kit.js';
import { createTracker } from '../../src/games/tiffin-centre/scene/tracker.js';
const ROAD = { kerbZ: -6.5, roadMid: -11.1, farKerbZ: -15.8 };
const V = createVehicleKit(createKit(createTracker()));
const cam = new PerspectiveCamera(60, 16 / 9, 0.1, 400);
cam.position.set(0, 1.6, 0.6); cam.lookAt(0, 0.8, -12); cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
function host(q) {
  const traffic = createTraffic({ V, quality: q, road: ROAD, y: -0.17 });
  const bodyParts = []; const lightParts = []; const where = {};
  for (const p of traffic.parts) where[p.key] = [p.body ? bodyParts.push({ geometry: p.body, count: p.count }) - 1 : -1, p.lights ? lightParts.push({ geometry: p.lights, count: p.count }) - 1 : -1];
  const body = createInstanceBatch(new MeshStandardMaterial({ vertexColors: true }), bodyParts);
  const light = createInstanceBatch(new MeshBasicMaterial({ vertexColors: true }), lightParts);
  traffic.bind((key) => [where[key][0] >= 0 ? body.slots[where[key][0]] : null, where[key][1] >= 0 ? light.slots[where[key][1]] : null]);
  return { traffic, body, light };
}
const cull = (b) => b.mesh._updateDrawParameters(cam, b.mesh.geometry, b.mesh.material);
for (const [tier, q] of Object.entries(TRAFFIC_DEFAULTS)) {
  const { traffic, body, light } = host(q);
  let t = 0;
  for (let f = 0; f < 1200; f++) { traffic.update(1 / 60, (t += 1 / 60)); cull(body); cull(light); }
  const up = []; const cu = [];
  for (let r = 0; r < 7; r++) {
    let t0 = performance.now(); for (let f = 0; f < 600; f++) traffic.update(1 / 60, (t += 1 / 60)); up.push((performance.now() - t0) / 600 * 1000);
    t0 = performance.now(); for (let f = 0; f < 600; f++) { cull(body); cull(light); } cu.push((performance.now() - t0) / 600 * 1000);
  }
  console.log(`${tier.padEnd(6)} vehicles ${q.vehicles} detail ${q.vehicleDetail}: traffic.update ${med(up).toFixed(1)} us/frame at 60 fps, batch culling ${med(cu).toFixed(1)} us/frame, drawn ${body.mesh._multiDrawCount} body + ${light.mesh._multiDrawCount} lamp instances`);
}
// the old street's vehicle loop (street.js before this stream), 9 vehicles at medium, 14 at high, on a batch of the old shapes
for (const nv of [9, 14]) {
  const geos = { auto: V.auto(), bike: V.bike(true), car: V.car(), bus: V.bus(), bicycle: V.bicycle() };
  const counts = nv === 9 ? { auto: 2, bike: 3, car: 2, bus: 1, bicycle: 1 } : { auto: 4, bike: 4, car: 2, bus: 2, bicycle: 2 };
  const parts = []; const lparts = []; const where = {};
  for (const k of Object.keys(counts)) { where[k] = [parts.push({ geometry: geos[k].body, count: counts[k] }) - 1, lparts.push({ geometry: geos[k].lights, count: counts[k] }) - 1]; }
  const b = createInstanceBatch(new MeshStandardMaterial({ vertexColors: true }), parts);
  const l = createInstanceBatch(new MeshBasicMaterial({ vertexColors: true }), lparts);
  const lanes = [{ z: -8.0, dir: -1, v: 6.2 }, { z: -9.6, dir: -1, v: 8.4 }, { z: -12.5, dir: 1, v: 7.4 }, { z: -14.1, dir: 1, v: 5.4 }];
  const vehicles = []; let ln = 0;
  for (const t of Object.keys(counts)) for (let i = 0; i < counts[t]; i++) { const lane = lanes[ln++ % 4]; vehicles.push({ t, i, lane, x: Math.random() * 80 - 40, v: lane.v, bob: Math.random() * 6, scale: 1, dz: 0 }); }
  const inst = {}; for (const k of Object.keys(counts)) inst[k] = [b.slots[where[k][0]], l.slots[where[k][1]]];
  const q = new Quaternion(); const eu = new Euler(); const sc = new Vector3(); const ps = new Vector3(); const dummy = new Object3D();
  const setInst = (mesh, i, x, y, z, yaw, tilt, s = 1, roll = 0) => { eu.set(roll, yaw, tilt, 'YZX'); q.setFromEuler(eu); ps.set(x, y, z); sc.set(s, s, s); dummy.matrix.compose(ps, q, sc); mesh.setMatrixAt(i, dummy.matrix); };
  const step = (dt, t) => { for (const v of vehicles) { v.x += v.lane.dir * v.v * dt; if (v.x > 42) v.x = -42; if (v.x < -42) v.x = 42; const yaw = v.lane.dir > 0 ? 0 : Math.PI; const bob = Math.sin(t * 11 + v.bob) * 0.008; const lean = v.t === 'bike' ? Math.sin(t * 0.7 + v.bob) * 0.03 : 0; for (const m of inst[v.t]) setInst(m, v.i, v.x, bob, v.lane.z, yaw, 0, 1, lean); } };
  let t = 0; for (let f = 0; f < 1200; f++) { step(1 / 60, (t += 1 / 60)); cull(b); cull(l); }
  const up = []; const cu = [];
  for (let r = 0; r < 7; r++) {
    let t0 = performance.now(); for (let f = 0; f < 600; f++) step(1 / 60, (t += 1 / 60)); up.push((performance.now() - t0) / 600 * 1000);
    t0 = performance.now(); for (let f = 0; f < 600; f++) { cull(b); cull(l); } cu.push((performance.now() - t0) / 600 * 1000);
  }
  console.log(`OLD loop ${nv} vehicles: update ${med(up).toFixed(1)} us/frame, batch culling ${med(cu).toFixed(1)} us/frame`);
}
