// The street's traffic as a model: pure JS (no three, no DOM), deterministic for a seed and frame-rate independent (a fixed 30 Hz step with
// an accumulator; the renderer interpolates between the last two steps). Two carriageways (left-hand traffic: the near side drives -x, the
// far side +x), each a continuous lateral band rather than strict lanes, the way a Hyderabad road is used:
//
//  - longitudinal: the Intelligent Driver Model per vehicle (desired speed v0, time headway T, jam gap s0, comfortable acceleration a and
//    braking b, each a little different per driver). The leader is the nearest thing ahead whose lateral extent overlaps ours (with a margin),
//    so two-wheelers ride beside a car, filter between lanes and queue behind a bus that takes a lane and a half;
//  - lateral: MOBIL-style lane changes (incentive = the acceleration gained, minus politeness times what the new follower loses, plus a keep-left
//    bias; safety = the new follower never has to brake harder than b_safe), a cooldown after each change (no flip-flop), indicators that come on
//    ~1 s before a car / auto / bus moves over (a quarter of the two-wheelers bother), a quintic lateral path whose speed is limited by the
//    forward speed (nothing crabs sideways at a standstill), a small weave for two-wheelers and autos, potholes dodged by the two-wheelers;
//  - a bus that pulls in at its stop, dwells, indicates and pulls out; empty autos that crawl along the kerb looking for a fare;
//  - pedestrians on the carriageway (setCrossers) are obstacles: vehicles slow and stop for them, and honk;
//  - a hard no-overlap guarantee: after each step, a vehicle closer than 0.25 m to its leader is put back and slowed (stats.clamps counts it:
//    the tests keep it at zero over ten minutes);
//  - what the renderer needs per vehicle: pose (x, z, yaw), body pitch (dive on braking, squat on accelerating: a spring on the measured
//    acceleration), lean (two-wheelers lean into the lateral acceleration, cars roll a little out of it), wheel angle (distance / radius), a
//    vertical bump spring (potholes, manholes), brake lights, indicators;
//  - sound events through `onSound({ type: 'honk' | 'brake' | 'rev', kind, id, x, y, z, v, strength, count?, air? })`.
//
// The queries for the crowd (pedestrians crossing in a gap): clearAhead(x, z0, z1, seconds), timeToArrival(x, z0, z1).
// Units: metres, seconds, m/s. World: x along the street, z across it (road between kerbZ and farKerbZ).

export const STEP = 1 / 30;
const G = 9.81;
const TAU = Math.PI * 2;
const MAX_STEPS = 8; // per advance(): a 270 ms hitch is caught up, a longer one drops time (slow motion, not a burst of steps)

/**
 * Vehicle types. len / wid: footprint (m); wb: wheelbase; v0: mean desired speed (m/s, +-spread); a / b: comfortable acceleration / braking
 * (m/s^2); T: time headway (s); s0: jam gap (m); thr: lane-change threshold (m/s^2); polite: MOBIL politeness; bSafe: the most a new follower
 * may have to brake; lcBase: seconds a lane change takes (+0.5 s per metre); two: a two-wheeler (leans, filters, dodges potholes);
 * weave: lateral sway amplitude (m); honky: how quickly the driver honks; indicate: share of drivers who use the indicator;
 * pitchK: body pitch per m/s^2 (rad); pitchW: suspension frequency (rad/s); rollK: body roll per m/s^2 of lateral acceleration; wheelR: wheel
 * radius (m), so the wheels roll exactly the distance driven.
 */
export const TYPES = {
  auto: { len: 2.65, wid: 1.3, wb: 1.98, v0: 8.3, spread: 0.12, a: 1.2, b: 2.0, T: 1.0, s0: 1.1, thr: 0.12, polite: 0.05, bSafe: 3.0, lcBase: 1.5, two: false, weave: 0.035, honky: 1.0, indicate: 0.45, pitchK: 0.011, pitchW: 7, rollK: 0.03, wheelR: 0.215 },
  scooter: { len: 1.8, wid: 0.7, wb: 1.24, v0: 9.2, spread: 0.15, a: 1.8, b: 2.6, T: 0.8, s0: 0.9, thr: 0.08, polite: 0.0, bSafe: 3.5, lcBase: 1.1, two: true, weave: 0.06, honky: 0.8, indicate: 0.25, pitchK: 0.009, pitchW: 9, rollK: 0, wheelR: 0.22 },
  moto: { len: 2.0, wid: 0.74, wb: 1.27, v0: 10.4, spread: 0.15, a: 2.2, b: 2.8, T: 0.7, s0: 0.9, thr: 0.08, polite: 0.0, bSafe: 3.5, lcBase: 1.1, two: true, weave: 0.06, honky: 0.7, indicate: 0.25, pitchK: 0.009, pitchW: 9, rollK: 0, wheelR: 0.3 },
  car: { len: 3.6, wid: 1.55, wb: 2.36, v0: 9.8, spread: 0.1, a: 1.6, b: 2.4, T: 1.2, s0: 1.6, thr: 0.2, polite: 0.25, bSafe: 3.0, lcBase: 2.2, two: false, weave: 0, honky: 0.5, indicate: 0.85, pitchK: 0.006, pitchW: 8, rollK: 0.018, wheelR: 0.28 },
  bus: { len: 11.0, wid: 2.5, wb: 5.8, v0: 7.8, spread: 0.08, a: 0.9, b: 1.6, T: 1.5, s0: 2.2, thr: 0.35, polite: 0.3, bSafe: 2.5, lcBase: 3.2, two: false, weave: 0, honky: 0.6, indicate: 1, pitchK: 0.004, pitchW: 6, rollK: 0.012, wheelR: 0.5 },
  bicycle: { len: 1.75, wid: 0.6, wb: 1.05, v0: 4.2, spread: 0.12, a: 0.8, b: 1.6, T: 1.0, s0: 0.8, thr: 0.15, polite: 0.3, bSafe: 2.5, lcBase: 1.4, two: true, weave: 0.05, honky: 0, indicate: 0, pitchK: 0.004, pitchW: 9, rollK: 0, wheelR: 0.34 },
};

/** Bus stops: the far-side stop right across from the stall, the near-side one down the street to the left (a bus there would hide the street). */
export const STOPS = [
  { dir: 1, x: 11 },
  { dir: -1, x: -23 },
];

/** Potholes and manholes of the road (copied from the decals in street.js: x, z, radius, depth 0..1). */
export const BUMPS = [
  [-3.2, -8.8, 0.66, 1], [7.5, -10.2, 0.48, 1], [-14.5, -13.0, 0.78, 1], [14, -8.4, 0.54, 1], [1.2, -13.3, 0.42, 1], [-20, -9.1, 0.6, 1], [22, -12.7, 0.72, 1],
  [-4.2, -9.2, 0.34, 0.35], [6.8, -13.0, 0.34, 0.35],
];

/** The traffic a pool of n vehicles is made of: a Hyderabad mix (two-wheelers ~45 %, autos ~28 %, cars ~27 %, a bus, a bicycle). */
export function fleetFor(n) {
  n = Math.max(0, Math.round(n || 0));
  if (!n) return [];
  const bus = n >= 18 ? 2 : n >= 4 ? 1 : 0;
  const bicycle = n >= 9 ? 1 : 0;
  const rest = n - bus - bicycle;
  const auto = Math.round(rest * 0.28);
  const car = Math.round(rest * 0.27);
  const moto = Math.round((rest - auto - car) * 0.45);
  const scooter = rest - auto - car - moto;
  const left = { scooter, auto, car, moto, bus, bicycle };
  // interleaved, so any prefix of the pool is a mix as well
  const order = ['scooter', 'auto', 'car', 'moto', 'scooter', 'auto', 'bus', 'car', 'moto', 'bicycle'];
  const out = [];
  while (out.length < n) {
    for (const t of order) {
      if (left[t] > 0 && out.length < n) {
        out.push(t);
        left[t]--;
      }
    }
  }
  return out;
}

/** Share of the pool on the road at an hour: thin at night, peaks at the 9:00 and 18:00 rush (the curve the street used before). */
export function densityAt(h) {
  const ss = (x) => {
    const t = x < 0 ? 0 : x > 1 ? 1 : x;
    return t * t * (3 - 2 * t);
  };
  const f = 0.45 + 0.55 * Math.max(ss(1 - Math.abs(h - 9) / 2.2), ss(1 - Math.abs(h - 18) / 2.4), 0.55) - 0.55 * ss((h - 22.5) / 1.2) - 0.45 * ss((5.5 - h) / 1.5);
  return f < 0.25 ? 0.25 : f > 1 ? 1 : f;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth5 = (u) => u * u * u * (u * (u * 6 - 15) + 10);
const four = (t) => t !== 'scooter' && t !== 'moto' && t !== 'bicycle';

// modes (the bus)
const DRIVE = 0;
const APPROACH = 1;
const DWELL = 2;
const DEPART = 3;
const DONE = 4;

/**
 * createTrafficSim({ road, fleet, seed, xEnd, stops, bumps, onSound, density }) -> sim
 *   sim.advance(dt) -> alpha     runs the fixed steps dt asks for; alpha (0..1) interpolates between the last two (sim.pose)
 *   sim.vehicles                 [{ id, type, active, x, z, v, acc, yaw, pitch, lean, wheel, bump, brake, ind, blink, ... }]
 *   sim.pose(v, alpha, out)      the interpolated pose of a vehicle: { x, z, yaw, pitch, lean, wheel, bump }
 *   sim.setHour(h) / setDensity(f), setCrossers([{ x, z, vz? , r? }]), clearAhead(x, z0, z1, s), timeToArrival(x, z0, z1)
 */
export function createTrafficSim({
  road = { kerbZ: -6.5, roadMid: -11.1, farKerbZ: -15.8 },
  fleet = fleetFor(12),
  seed = 2026,
  xEnd = 70,
  stops = STOPS,
  bumps = BUMPS,
  onSound = null,
  density = 1,
  warm = 8,
} = {}) {
  const rnd = mulberry32(seed);
  const D = [-1, 1]; // carriageway k = 0: near side, driving -x; k = 1: far side, driving +x
  const KERB = [road.kerbZ, road.farKerbZ];
  const WID = [Math.abs(road.roadMid - road.kerbZ), Math.abs(road.roadMid - road.farKerbZ)];
  const zOf = (k, y) => KERB[k] + D[k] * y; // y: distance from the kerb (the vehicle's left, in left-hand traffic)
  const yOf = (k, z) => (z - KERB[k]) * D[k];
  const laneY = (k, lane) => (lane === 0 ? 1.2 : WID[k] - 1.25);
  const bandLo = (P) => 0.3 + P.wid / 2;
  const bandHi = (k, P) => WID[k] - 0.25 - P.wid / 2;
  // lateral clearance kept between two vehicles beside each other (two-wheelers squeeze closer). Every decision uses the lateral position
  // WITHOUT the weave (y, not yp): the sway is cosmetic, and smaller than half the margin, so two vehicles kept `margin` apart never touch
  const margin = (a, b) => (four(a.type) && four(b.type) ? 0.25 : 0.18);

  const stats = { steps: 0, clamps: 0, spawns: 0, exits: 0, laneChanges: 0, aborts: 0, honks: 0, brakes: 0, revs: 0, yields: 0, minGap: Infinity, maxDecel: 0 };
  const sim = { vehicles: [], stats, time: 0, alpha: 0, onSound, STEP };
  const V = sim.vehicles;

  // --- the pool --------------------------------------------------------------------------------------------------------------------------------
  fleet.forEach((type, id) => {
    const P = TYPES[type];
    const f = 1 + (rnd() * 2 - 1) * P.spread;
    V.push({
      id, type, P, active: false, wait: 0, k: 0, dir: 1,
      // the driver
      v0: P.v0 * f, a: P.a * (0.9 + 0.2 * rnd()), b: P.b, T: P.T * (0.85 + 0.3 * rnd()), s0: P.s0 * (0.9 + 0.2 * rnd()),
      indicates: rnd() < P.indicate, patience: 2 + 4 * rnd(), weaveA: P.weave * (0.6 + 0.4 * rnd()), weaveP: 2.6 + 2.8 * rnd(), weavePh: rnd() * TAU,
      vMul: 1,
      // state
      x: 0, y: 1.2, yp: 1.2, z: 0, v: 0, acc: 0, aEff: 0, latV: 0, latA: 0,
      lc: 0, yFrom: 0, yTo: 0, u: 0, lcD: 1, lcWait: 0, lcStall: 0, cool: 0, think: rnd(),
      ind: 0, indT: 0, indOff: 0, blink: false, brake: false, brakeHold: 0,
      yaw: 0, pitch: 0, pitchV: 0, lean: 0, leanV: 0, wheel: 0, bump: 0, bumpV: 0,
      mode: DRIVE, modeT: 0, stopX: 0, hail: false, passenger: false, pillion: false,
      honkCool: rnd() * 4, frustr: 0, stopT: 0, leaderId: -1, gap: Infinity, leadKind: -1,
      px: 0, pz: 0, pyaw: 0, ppitch: 0, plean: 0, pwheel: 0, pbump: 0,
    });
  });

  // --- per-step scratch (no allocation in the step) --------------------------------------------------------------------------------------------
  const act = [[], []]; // active vehicles per carriageway, front first
  const obs = [[], []]; // obstacles per carriageway: crossers and bus stops, { x, y, len, wid, extra, kind }
  const obsPool = [];
  let crossers = null;
  let statics = null; // things standing on the road edge (the street's cow): [{ x, z, r, len }]
  let target = [0, 0];
  let spawnT = [0, 0];
  let cursor = 0;
  // the street's horn budget: a token every 3 s, at most 3 saved up (a busy Hyderabad street honks, but not as a wall of noise)
  let horn = 2;
  let acc = 0; // time accumulator
  let night = false;
  const order = V.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  // leader search result
  let _gap = Infinity;
  let _lv = 0;
  let _lid = -1;
  let _la = 0; // the leader's acceleration (for the constant-acceleration heuristic)
  let _lkind = 0; // 0 vehicle, 1 crosser, 2 stop

  const emit = (type, v, strength, extra) => {
    const cb = sim.onSound;
    if (type === 'honk') stats.honks++;
    else if (type === 'brake') stats.brakes++;
    else stats.revs++;
    if (!cb) return;
    const ev = { type, kind: v.type, id: v.id, x: v.x, y: 0.9, z: v.z, v: v.v, strength: clamp(strength, 0, 1) };
    if (extra) Object.assign(ev, extra);
    cb(ev);
  };

  function setDensity(f) {
    density = clamp(f, 0, 1);
    const n = V.length;
    const total = n ? clamp(Math.round(n * density), Math.min(2, n), n) : 0;
    target = [Math.ceil(total / 2), Math.floor(total / 2)];
  }
  setDensity(density);

  // --- leaders, followers, clearance ---------------------------------------------------------------------------------------------------------
  /** Nearest thing ahead of v (any lateral overlap with [lo, hi], with margin): sets _gap (bumper to bumper), _lv (its speed), _lid. */
  function leaderOf(v, lo, hi) {
    _gap = Infinity;
    _lv = 0;
    _lid = -1;
    _la = 0;
    _lkind = 0;
    const k = v.k;
    const d = D[k];
    const L = act[k];
    for (let n = 0; n < L.length; n++) {
      const o = L[n];
      if (o === v) continue;
      const dx = d * (o.x - v.x);
      if (dx <= 0) continue;
      const gap = dx - (v.P.len + o.P.len) / 2;
      if (gap > 0) {
        // ahead: a leader if it is in the way, passing clearance included
        const h = o.P.wid / 2 + margin(v, o);
        if (o.y + h <= lo || o.y - h >= hi) continue;
      } else if (Math.abs(o.y - v.y) >= (o.P.wid + v.P.wid) / 2) continue; // beside us: lateralClear keeps us apart, it is not a leader
      if (gap < _gap) {
        _gap = gap;
        _lv = o.v;
        _lid = o.id;
        _la = o.acc;
        _lkind = 0;
      }
    }
    const O = obs[k];
    for (let n = 0; n < O.length; n++) {
      const o = O[n];
      if (o.kind === 2 && o.owner !== v) continue; // a bus stop concerns its bus only
      const dx = d * (o.x - v.x);
      const gap = dx - v.P.len / 2 - o.len / 2 - o.extra;
      if (dx - v.P.len / 2 < -0.3) continue; // already beside / past it
      if (o.y1 <= lo - 0.2 || o.y0 >= hi + 0.2) continue;
      if (gap < _gap) {
        _gap = gap;
        _lv = 0;
        _lid = -2 - n;
        _la = 0;
        _lkind = o.kind;
      }
    }
  }

  /** Nearest vehicle behind v overlapping [lo, hi]: returns it (and its gap in _gap), or null. */
  function followerOf(v, lo, hi) {
    let best = null;
    let bg = Infinity;
    const k = v.k;
    const d = D[k];
    const L = act[k];
    for (let n = 0; n < L.length; n++) {
      const o = L[n];
      if (o === v) continue;
      const dx = d * (v.x - o.x);
      if (dx <= 0) continue;
      const gap = dx - (v.P.len + o.P.len) / 2;
      if (gap <= 0) continue;
      const h = o.P.wid / 2 + margin(v, o);
      if (o.y + h <= lo || o.y - h >= hi) continue;
      if (gap < bg) {
        bg = gap;
        best = o;
      }
    }
    _gap = bg;
    return best;
  }

  /**
   * May v move laterally from y0 to y1 now? Nothing may sit in the strip it would newly occupy closer than `buf` metres along, plus the distance
   * the faster of the two needs to brake the closing speed away (a scooter must not slip in front of a motorbike that is about to run into it).
   */
  function lateralClear(v, y0, y1, buf) {
    if (Math.abs(y1 - y0) < 1e-6) return true;
    const w2 = v.P.wid / 2;
    const lo = y1 > y0 ? y0 + w2 : y1 - w2;
    const hi = y1 > y0 ? y1 + w2 : y0 - w2;
    const k = v.k;
    const d = D[k];
    const L = act[k];
    for (let n = 0; n < L.length; n++) {
      const o = L[n];
      if (o === v) continue;
      const dxs = d * (o.x - v.x);
      const gapL = Math.abs(dxs) - (v.P.len + o.P.len) / 2;
      // nobody slips in right under the nose of the one behind: it needs a little more room the faster that one goes
      let need = dxs < 0 ? buf + 0.2 * o.v : buf;
      const closing = dxs < 0 ? o.v - v.v : v.v - o.v;
      if (closing > 0) need += (closing * closing) / (2 * (dxs < 0 ? o.P.bSafe : v.P.bSafe)) + closing * 0.3;
      if (gapL >= need) continue;
      const h = o.P.wid / 2 + margin(v, o);
      if (o.y + h > lo && o.y - h < hi) return false;
    }
    const O = obs[k];
    for (let n = 0; n < O.length; n++) {
      const o = O[n];
      if (o.kind !== 1) continue;
      const dx = Math.abs(d * (o.x - v.x));
      if (dx >= v.P.len / 2 + o.len / 2 + buf + 1) continue;
      if (o.y1 > lo && o.y0 < hi) return false;
    }
    return true;
  }

  function idm(v, v0, gap, lv) {
    const r = v.v / v0;
    // above the desired speed (a lowered one: near a person in the road) it eases off at most at the comfortable braking rate
    const free = r > 1 ? Math.max(1 - r * r * r * r, -v.b / v.a) : 1 - r * r * r * r;
    if (gap === Infinity) return v.a * free;
    const ss = v.s0 + Math.max(0, v.v * v.T + (v.v * (v.v - lv)) / (2 * Math.sqrt(v.a * v.b)));
    const g = gap > 0.05 ? gap : 0.05;
    return v.a * (free - (ss / g) * (ss / g));
  }

  /**
   * The ACC model (Treiber & Kesting): the IDM, blended with the constant-acceleration heuristic when the IDM over-reacts. Someone who cuts in a
   * little close but is not slower makes the driver ease off, not stamp on the brakes (plain IDM brakes at -9 m/s^2 for a 2 m gap at equal speeds).
   */
  function accModel(v, v0, gap, lv, la) {
    const aI = Math.max(-9, idm(v, v0, gap, lv));
    if (gap === Infinity) return aI;
    const s = gap > 0.05 ? gap : 0.05;
    const at = la < v.a ? la : v.a;
    const den = lv * lv - 2 * s * at;
    let aC;
    if (lv * (v.v - lv) <= -2 * s * at && den > 1e-6) aC = (v.v * v.v * at) / den;
    else aC = at - (v.v > lv ? (v.v - lv) * (v.v - lv) : 0) / (2 * s);
    if (aI >= aC) return aI;
    const r = v.v / v0;
    const free = v.a * (1 - r * r * r * r); // never above what the free road allows (the heuristic alone would push past v0 behind a fast leader)
    const blend = 0.01 * aI + 0.99 * (aC + v.b * Math.tanh((aI - aC) / v.b));
    return blend < free ? blend : free;
  }

  const v0Of = (v) => v.v0 * v.vMul;

  /** Desired speed with people (or an animal) on the carriageway near our path: pass them at a walking-plus pace, slower the closer. */
  function cautionV0(v) {
    let v0 = v0Of(v);
    const O = obs[v.k];
    if (!O.length) return v0;
    const d = D[v.k];
    const lo = v.y - v.P.wid / 2;
    const hi = v.y + v.P.wid / 2;
    for (let n = 0; n < O.length; n++) {
      const o = O[n];
      if (o.kind !== 1) continue;
      const ahead = d * (o.x - v.x) - v.P.len / 2 - o.len / 2;
      if (ahead < -v.P.len - o.len || ahead > 30) continue;
      const lat = Math.max(0, o.y0 - hi, lo - o.y1);
      if (lat > 2.2) continue;
      // a braking curve down to the passing pace (reachable at 70 % of the comfortable deceleration)
      const pass = 2.6 + 1.6 * lat;
      const c = Math.sqrt(pass * pass + 1.4 * v.b * Math.max(0, ahead));
      if (c < v0) v0 = c;
    }
    return v0;
  }

  // --- obstacles: crossers on the carriageway, the bus stops ----------------------------------------------------------------------------------
  function buildObstacles() {
    let used = 0;
    obs[0].length = 0;
    obs[1].length = 0;
    const take = () => {
      if (used >= obsPool.length) obsPool.push({ x: 0, y0: 0, y1: 0, len: 0, extra: 0, kind: 0, owner: null });
      return obsPool[used++];
    };
    if (crossers) {
      for (let i = 0; i < crossers.length; i++) {
        const c = crossers[i];
        if (!c) continue;
        const r = c.r ?? 0.3;
        for (let k = 0; k < 2; k++) {
          const y = yOf(k, c.z);
          if (y < -0.9 || y > WID[k] + 0.4) continue;
          // where the person will be in the next ~1.5 s (the strip a careful driver keeps clear)
          const vy = (c.vz || 0) * D[k];
          const ya = y + Math.min(0, vy * 1.5);
          const yb = y + Math.max(0, vy * 1.5);
          const o = take();
          o.x = c.x;
          o.y0 = ya - r - 0.35;
          o.y1 = yb + r + 0.35;
          o.len = 2 * r;
          o.extra = 1.0;
          o.kind = 1;
          o.owner = null;
          obs[k].push(o);
        }
      }
    }
    if (statics) {
      for (let i = 0; i < statics.length; i++) {
        const c = statics[i];
        if (!c) continue;
        for (let k = 0; k < 2; k++) {
          const y = yOf(k, c.z);
          const r = c.r ?? 0.4;
          if (y + r < 0 || y - r > WID[k]) continue;
          const o = take();
          o.x = c.x;
          o.y0 = y - r - 0.15;
          o.y1 = y + r + 0.15;
          o.len = c.len ?? 2 * r;
          o.extra = 0.8;
          o.kind = 1; // in the way like a person: slow, stop, go round it, honk
          o.owner = null;
          obs[k].push(o);
        }
      }
    }
    for (const v of V) {
      if (!v.active || v.mode !== APPROACH) continue;
      const o = take();
      o.x = v.stopX + D[v.k] * v.s0; // the bus' nose stops at stopX (IDM keeps s0 to its "leader")
      o.y0 = -1;
      o.y1 = WID[v.k] + 1;
      o.len = 0;
      o.extra = 0;
      o.kind = 2;
      o.owner = v;
      obs[v.k].push(o);
    }
  }

  function buildLists() {
    for (let k = 0; k < 2; k++) {
      const L = act[k];
      L.length = 0;
      for (const v of V) if (v.active && v.k === k) L.push(v);
      // front first (insertion sort: the order barely changes between steps)
      const d = D[k];
      for (let i = 1; i < L.length; i++) {
        const o = L[i];
        let j = i - 1;
        while (j >= 0 && d * L[j].x < d * o.x) {
          L[j + 1] = L[j];
          j--;
        }
        L[j + 1] = o;
      }
    }
  }

  // --- the decisions ------------------------------------------------------------------------------------------------------------------------------
  function computeAcc(v) {
    const P = v.P;
    let lo = v.y - P.wid / 2;
    let hi = v.y + P.wid / 2;
    if (v.lc === 2) {
      lo = Math.min(lo, v.yTo - P.wid / 2);
      hi = Math.max(hi, v.yTo + P.wid / 2);
    }
    const v0c = cautionV0(v);
    leaderOf(v, lo, hi);
    let a = accModel(v, v0c, _gap, _lv, _la);
    if (v.mode === DWELL || v.mode === DEPART) a = Math.min(a, -v.b);
    v.acc = clamp(a, -9, v.a);
    // sound: somebody cut in close, a pedestrian in the way, or stuck behind a slow one for a while
    const ss = v.s0 + v.v * v.T;
    if (_lid !== v.leaderId) {
      if (_lid >= 0 && _gap < 0.6 * ss && v.v > 2 && v.honkCool <= 0 && rnd() < 0.7 * P.honky + 0.1) honk(v, 0.8);
      if (_lkind === 1 && _gap < 14 && v.v > 1.5 && v.honkCool <= 0 && rnd() < P.honky) honk(v, 0.6);
      if (_lkind === 1) stats.yields++;
      v.leaderId = _lid;
    }
    v.gap = _gap;
    v.leadKind = _lid === -1 ? -1 : _lkind;
    if (v.mode === DRIVE && v.lc === 0 && _gap < 10 && v.v < 0.6 * v0Of(v) && _lkind === 0) v.frustr += STEP * (0.4 + P.honky);
    else v.frustr = Math.max(0, v.frustr - STEP);
    if (v.frustr > v.patience && v.honkCool <= 0 && P.honky > 0) {
      honk(v, 0.5 + 0.5 * rnd());
      v.frustr = 0;
    }
  }

  function honk(v, strength) {
    const P = v.P;
    if (!P.honky) return;
    v.honkCool = 5 + 7 * rnd();
    if (horn < 1) return;
    horn -= 1;
    const count = v.type === 'auto' || v.type === 'scooter' ? 1 + Math.floor(rnd() * 3) : 1 + Math.floor(rnd() * 2);
    emit('honk', v, strength, { count });
  }

  function potholePenalty(v, y) {
    const P = v.P;
    const k = v.k;
    const d = D[k];
    const w = P.two ? 0.55 : v.type === 'auto' ? 0.3 : 0.12;
    let pen = 0;
    for (let i = 0; i < bumps.length; i++) {
      const b = bumps[i];
      if (b[3] < 0.5) continue;
      const by = yOf(k, b[1]);
      if (by < -0.5 || by > WID[k] + 0.5) continue;
      const ahead = d * (b[0] - v.x) - P.len / 2;
      if (ahead < 2 || ahead > 16) continue;
      if (Math.abs(by - y) < P.wid / 2 + b[2] + 0.05) pen += w;
    }
    return pen;
  }

  const cands = new Float64Array(8);
  function decide(v) {
    const P = v.P;
    v.think -= STEP;
    if (v.think > 0) return;
    v.think = 0.45 + 0.5 * rnd();
    if (v.mode === APPROACH) {
      // pull in to the kerb for the stop
      const ys = bandLo(P) - 0.05;
      if (v.lc === 0 && Math.abs(v.y - ys) > 0.12 && lateralClear(v, v.y, ys, 1)) startLC(v, ys, true);
      return;
    }
    if (v.lc !== 0 || v.cool > 0 || v.mode === DWELL || v.mode === DEPART) return;
    const blocked = v.leadKind === 1 && v.gap < 12; // a person or an animal in the way: go round it, even from a crawl
    if (v.v < (P.two ? 0.5 : 1.5) && !blocked) return;
    const k = v.k;
    const lo0 = bandLo(P);
    const hi0 = bandHi(k, P);
    let n = 0;
    if (v.type === 'bus') {
      n = 0; // the bus keeps to the kerb lane (it is slow and has a stop to make)
    } else if (v.type === 'car') {
      cands[n++] = v.y < WID[k] / 2 ? laneY(k, 1) : laneY(k, 0);
      if (blocked) {
        cands[n++] = v.y + 0.5;
        cands[n++] = v.y - 0.5;
      }
    } else if (v.type === 'auto') {
      const other = v.y < WID[k] / 2 ? laneY(k, 1) : laneY(k, 0);
      cands[n++] = other;
      cands[n++] = v.y - 0.45;
      cands[n++] = v.y + 0.45;
      if (v.hail) cands[n++] = lo0 + 0.1;
    } else {
      cands[n++] = v.y - 0.8;
      cands[n++] = v.y + 0.8;
      cands[n++] = v.y - 1.5;
      cands[n++] = v.y + 1.5;
      cands[n++] = laneY(k, 0);
      cands[n++] = laneY(k, 1);
    }
    const accCur = v.acc;
    const penCur = potholePenalty(v, v.y);
    let best = -1;
    let bestGain = P.thr;
    for (let i = 0; i < n; i++) {
      const c = clamp(cands[i], lo0, hi0);
      if (Math.abs(c - v.y) < 0.3) continue;
      if (!lateralClear(v, v.y, c, 1.0)) continue;
      leaderOf(v, c - P.wid / 2, c + P.wid / 2);
      if (_gap < v.s0 * 0.6 + 0.4) continue;
      const accC = clamp(accModel(v, v0Of(v), _gap, _lv, _la), -9, v.a);
      const f = followerOf(v, c - P.wid / 2, c + P.wid / 2);
      let polite = 0;
      if (f) {
        const gF = _gap;
        if (gF < f.s0 * 0.6 + 0.4) continue;
        const accF = idm(f, v0Of(f), gF, v.v);
        if (accF < -f.P.bSafe) continue;
        polite = P.polite * Math.min(0, accF - f.acc);
      }
      let bias = 0;
      if (!P.two) bias = c < v.y ? 0.22 : -0.05; // keep left unless overtaking
      if (v.hail) bias += c < v.y ? 0.5 : -0.3;
      if (P.two) bias += (rnd() - 0.5) * 0.12; // restless
      const gain = accC - accCur + polite + bias + penCur - potholePenalty(v, c);
      if (gain > bestGain) {
        bestGain = gain;
        best = c;
      }
    }
    if (best >= 0) {
      startLC(v, best, false);
      // overtaking a slow one: autos and two-wheelers announce it
      if (v.gap < 12 && v.honkCool <= 0 && rnd() < 0.3 * P.honky) honk(v, 0.5);
      if (P.two && v.acc > 0.3 && rnd() < 0.3) emit('rev', v, 0.5);
    }
  }

  /** Before moving over: whoever is ahead in the target strip must still leave room (it may have slowed while we indicated). */
  function targetOk(v) {
    const P = v.P;
    leaderOf(v, v.yTo - P.wid / 2, v.yTo + P.wid / 2);
    if (_gap < v.s0 * 0.6 + 0.4) return false;
    return accModel(v, v0Of(v), _gap, _lv, _la) > -v.P.bSafe;
  }

  function startLC(v, y, forced) {
    const P = v.P;
    v.yFrom = v.y;
    v.yTo = y;
    v.u = 0;
    v.lcD = P.lcBase + Math.abs(y - v.y) * 0.5;
    v.lcStall = 0;
    const side = y > v.y ? 1 : -1; // +1: to the right (away from the kerb)
    if (v.indicates || forced) {
      v.lc = 1;
      v.lcWait = forced ? 0.9 : 0.6 + 0.7 * rnd();
      v.ind = side;
      v.indT = 0;
      v.indOff = 0;
    } else {
      v.lc = 2;
    }
    stats.laneChanges++;
  }

  // --- integration --------------------------------------------------------------------------------------------------------------------------------
  function integrate(v) {
    const P = v.P;
    const k = v.k;
    const d = D[k];
    const v1 = v.v;
    // longitudinal (ballistic update: exact for a constant acceleration, never backwards)
    let vn = v1 + v.acc * STEP;
    let dx;
    if (vn < 0) {
      dx = v.acc < 0 ? -(v1 * v1) / (2 * v.acc) : 0;
      vn = 0;
    } else dx = ((v1 + vn) / 2) * STEP;
    if (v.mode === DWELL || v.mode === DEPART) {
      vn = Math.min(vn, v1);
    }
    v.x += d * dx;
    v.v = vn;
    const aEff = (vn - v1) / STEP;
    // lateral: indicate, then move
    if (v.cool > 0) v.cool -= STEP;
    if (v.lc === 1) {
      v.lcWait -= STEP;
      if (v.lcWait <= 0) {
        if (lateralClear(v, v.y, v.yTo, 0.6) && targetOk(v)) v.lc = 2;
        else if (v.lcWait < -3.5) {
          v.lc = 0;
          v.ind = 0;
          v.cool = 1.5;
        }
      }
    }
    if (v.lc === 2) {
      const dy = v.yTo - v.yFrom;
      let du = STEP / v.lcD;
      // no crabbing: lateral speed follows the forward speed (a ~17 degree heading at most); edging round something in the way may creep
      const vmax = 0.3 * v.v + (v.leadKind === 1 ? 0.2 : 0.03);
      du = Math.min(du, (vmax * STEP) / (1.875 * Math.abs(dy) + 1e-6));
      const uN = Math.min(1, v.u + du);
      const yN = v.yFrom + dy * smooth5(uN);
      if (lateralClear(v, v.y, yN, 0.3)) {
        v.u = uN;
        v.y = yN;
        v.lcStall = 0;
      } else {
        v.lcStall += STEP;
        if (v.lcStall > 2.5) {
          // give up and stay where it is (swinging back would put whatever closed in behind it in its way); it decides again later
          v.yTo = v.y;
          v.lc = 0;
          v.lcStall = 0;
          v.cool = 1;
          v.indOff = 0.3;
          stats.aborts++;
        }
      }
      if (v.u >= 1) {
        v.y = v.yTo;
        v.lc = 0;
        v.cool = (P.two ? 1.5 : 3) + 3 * rnd();
        v.indOff = 0.5;
      }
    }
    if (v.ind !== 0) {
      v.indT += STEP;
      if (v.lc === 0 && v.mode !== DEPART && v.mode !== DWELL) {
        v.indOff -= STEP;
        if (v.indOff <= 0) v.ind = 0;
      }
    }
    v.blink = v.ind !== 0 && v.indT % 0.667 < 0.36;
    // weave (fades out as the vehicle slows down)
    const sway = v.weaveA ? v.weaveA * Math.sin((TAU * sim.time) / v.weaveP + v.weavePh) * clamp(v.v / 4, 0, 1) : 0;
    const yp = v.y + sway;
    const latV = (yp - v.yp) / STEP;
    v.latA = (latV - v.latV) / STEP;
    v.latV = latV;
    v.yp = yp;
    v.z = zOf(k, yp);
    // heading: the path's tangent
    const delta = Math.atan2(latV, Math.max(v.v, 0.6));
    v.yaw = (d > 0 ? 0 : Math.PI) - delta;
    // suspension: the body dives on braking and squats on accelerating (a spring on the measured acceleration, a little overshoot)
    const tP = P.pitchK * clamp(aEff, -7, 3.5);
    const w = P.pitchW;
    v.pitchV += (w * w * (tP - v.pitch) - 2 * 0.42 * w * v.pitchV) * STEP;
    v.pitch += v.pitchV * STEP;
    // lean: two-wheelers lean into the lateral acceleration, four-wheelers roll a little out of it
    const latA = clamp(v.latA, -6, 6);
    // (stopped, a rider puts the left foot down and the two-wheeler leans onto it)
    const tL = P.two ? (v.stopT > 0.25 ? -0.09 : Math.atan(latA / G)) : -P.rollK * latA;
    const wl = P.two ? 7 : 6;
    v.leanV += (wl * wl * (tL - v.lean) - 2 * (P.two ? 0.8 : 0.5) * wl * v.leanV) * STEP;
    v.lean = clamp(v.lean + v.leanV * STEP, -0.45, 0.45);
    // wheels roll the distance driven
    v.wheel += dx / P.wheelR;
    // potholes and manholes: a drop and a rebound per axle
    const hb = P.wb / 2;
    for (let i = 0; i < bumps.length; i++) {
      const b = bumps[i];
      const by = yOf(k, b[1]);
      if (Math.abs(by - yp) > P.wid / 2 + b[2]) continue;
      for (let ax = -1; ax <= 1; ax += 2) {
        const a1 = v.x + d * ax * hb;
        const a0 = a1 - d * dx;
        if ((a0 - b[0]) * (a1 - b[0]) > 0 || a0 === a1) continue;
        const s = b[3] * clamp(v.v / 5, 0.35, 1.3) * (P.two ? 1.25 : 1);
        v.bumpV -= 0.28 * s;
        v.pitchV += ax * 0.35 * s * (P.two ? 1.4 : 1) * (v.type === 'bus' ? 0.4 : 1);
      }
    }
    v.bumpV += (-256 * v.bump - 2 * 0.32 * 16 * v.bumpV) * STEP;
    v.bump = clamp(v.bump + v.bumpV * STEP, -0.08, 0.08);
    // brake lights: braking, or held at a standstill (with a short hold so they do not flicker)
    if ((aEff < -0.6 && v1 > 0.3) || (v.v < 0.25 && v.type !== 'bicycle')) v.brakeHold = 0.4;
    else v.brakeHold -= STEP;
    v.brake = v.brakeHold > 0 && v.type !== 'bicycle';
    // sounds
    if (aEff < -3 && v.aEff >= -3 && v1 > 2.5) emit('brake', v, -aEff / 7);
    stats.maxDecel = Math.max(stats.maxDecel, -aEff);
    if (v1 < 0.3) v.stopT += STEP;
    else if (v1 > 1.2) v.stopT = 0;
    if (v.stopT > 0.6 && v1 < 1 && aEff > 0.55 * v.a) {
      emit('rev', v, aEff / v.a);
      v.stopT = 0;
    }
    v.aEff = aEff;
    if (v.honkCool > 0) v.honkCool -= STEP;
    // the bus: approach -> dwell -> indicate -> pull out
    if (v.type === 'bus') busMode(v);
  }

  function busMode(v) {
    const d = D[v.k];
    const front = v.x + (d * v.P.len) / 2;
    if (v.mode === DRIVE && v.stopX !== null && d * (v.stopX - front) < 60 && d * (v.stopX - front) > 3) {
      v.mode = APPROACH;
    }
    if (v.mode === APPROACH) {
      const left = d * (v.stopX - front);
      if (left < -1.5) v.mode = DONE; // something kept it from stopping there: skip it
      else if (v.v < 0.15 && left < 1.6) {
        v.mode = DWELL;
        v.v = 0;
        v.modeT = 5 + 4 * rnd();
        emit('brake', v, 0.6, { air: true });
        v.ind = 0;
      }
    } else if (v.mode === DWELL) {
      v.modeT -= STEP;
      if (v.modeT <= 0) {
        v.mode = DEPART;
        v.modeT = 1.6 + 0.6 * rnd();
        v.ind = 1;
        v.indT = 0;
      }
    } else if (v.mode === DEPART) {
      v.modeT -= STEP;
      if (v.modeT <= 0 && v.gap > v.s0 + 3) {
        v.mode = DONE;
        v.indOff = 2.0;
        if (v.honkCool <= 0 && rnd() < 0.6) honk(v, 0.7);
        // and back out from the kerb to its lane
        const yl = clamp(laneY(v.k, 0) + 0.45, bandLo(v.P), bandHi(v.k, v.P));
        if (Math.abs(v.y - yl) > 0.08) {
          v.yFrom = v.y;
          v.yTo = yl;
          v.u = 0;
          v.lcD = 2.6;
          v.lcStall = 0;
          v.lc = 2;
        }
      }
    }
  }

  /** After the step: nobody may be closer than 0.1 m to the one ahead (overlapping sideways); put back and slowed if so. */
  function enforceGaps() {
    for (let k = 0; k < 2; k++) {
      const L = act[k];
      const d = D[k];
      for (let i = 0; i < L.length; i++) {
        const v = L[i];
        for (let j = 0; j < i; j++) {
          const o = L[j];
          const dx = d * (o.x - v.x);
          if (dx <= 0) continue;
          const h = (v.P.wid + o.P.wid) / 2 + 0.02;
          if (Math.abs(o.y - v.y) >= h) continue;
          const gap = dx - (v.P.len + o.P.len) / 2;
          if (gap < stats.minGap) stats.minGap = gap;
          if (gap < 0.1) {
            v.x = o.x - d * ((v.P.len + o.P.len) / 2 + 0.1);
            if (v.v > o.v) v.v = o.v;
            stats.clamps++;
          }
        }
      }
    }
  }

  // --- spawning and leaving -------------------------------------------------------------------------------------------------------------------
  function prefY(v, k) {
    const P = v.P;
    const lo = bandLo(P);
    const hi = bandHi(k, P);
    if (v.type === 'bus') return clamp(laneY(k, 0) + 0.45, lo, hi);
    if (v.type === 'bicycle') return lo + 0.1;
    if (v.hail) return lo + 0.1;
    if (v.type === 'car') return laneY(k, rnd() < 0.6 ? 0 : 1);
    if (v.type === 'auto') return clamp(laneY(k, rnd() < 0.55 ? 0 : 1) + (rnd() - 0.5) * 0.4, lo, hi);
    return lo + rnd() * (hi - lo);
  }

  function place(v, k, x, speedMul) {
    const P = v.P;
    v.k = k;
    v.dir = D[k];
    v.hail = v.type === 'auto' && rnd() < 0.3;
    v.vMul = v.hail ? 0.62 : 1;
    v.passenger = v.type === 'auto' && !v.hail && rnd() < 0.65;
    v.pillion = (v.type === 'scooter' || v.type === 'moto') && rnd() < 0.3;
    const tries = v.type === 'bus' ? 1 : 3;
    for (let t = 0; t < tries; t++) {
      const y = t === 0 ? prefY(v, k) : t === 1 ? laneY(k, 0) : laneY(k, 1);
      const yc = clamp(y, bandLo(P), bandHi(k, P));
      v.x = x;
      v.y = v.yp = yc;
      leaderOf(v, yc - P.wid / 2, yc + P.wid / 2);
      const need = v.s0 + v0Of(v) * v.T * 0.6 + 2;
      if (_gap < need) continue;
      const behind = followerOf(v, yc - P.wid / 2, yc + P.wid / 2);
      if (behind && _gap < behind.s0 + behind.v * behind.T * 0.5 + 1) continue;
      leaderOf(v, yc - P.wid / 2, yc + P.wid / 2);
      v.v = Math.min(v0Of(v) * speedMul, _gap < 30 ? _lv + 0.5 : Infinity);
      v.active = true;
      v.z = zOf(k, yc);
      v.lc = 0;
      v.ind = 0;
      v.indT = 0;
      v.blink = false;
      v.brake = false;
      v.brakeHold = 0;
      v.cool = 1 + rnd() * 2;
      v.acc = v.aEff = 0;
      v.latV = v.latA = 0;
      v.yaw = k === 1 ? 0 : Math.PI;
      v.pitch = v.pitchV = v.lean = v.leanV = v.bump = v.bumpV = 0;
      v.frustr = 0;
      v.stopT = 0;
      v.leaderId = -1;
      v.mode = DRIVE;
      v.stopX = null;
      if (v.type === 'bus' && !night) {
        const s = stops.find((q) => q.dir === D[k]);
        if (s && rnd() < 0.9 && D[k] * (s.x - x) > 25) v.stopX = s.x;
      }
      savePrev(v);
      stats.spawns++;
      return true;
    }
    v.active = false;
    return false;
  }

  function spawns() {
    for (let k = 0; k < 2; k++) {
      spawnT[k] -= STEP;
      if (spawnT[k] > 0) continue;
      let count = 0;
      for (const v of V) if (v.active && v.k === k) count++;
      if (count >= target[k]) continue;
      let placed = false;
      for (let n = 0; n < V.length && !placed; n++) {
        const v = V[order[(cursor + n) % V.length]];
        if (v.active || v.wait > 0) continue;
        if (v.type === 'bus' && night) continue;
        placed = place(v, k, -D[k] * xEnd, 0.85 + 0.12 * rnd());
        if (placed) cursor = (cursor + n + 1) % V.length;
      }
      spawnT[k] = placed ? (0.6 + 2.2 * rnd()) / Math.max(0.35, density) : 0.4;
    }
  }

  function exits() {
    for (const v of V) {
      if (!v.active) {
        if (v.wait > 0) v.wait -= STEP;
        continue;
      }
      if (D[v.k] * v.x > xEnd + v.P.len / 2 + 0.5) {
        v.active = false;
        v.wait = 0.5 + 3 * rnd();
        v.ind = 0;
        v.blink = false;
        v.brake = false;
        stats.exits++;
      }
    }
  }

  function savePrev(v) {
    v.px = v.x;
    v.pz = v.z;
    v.pyaw = v.yaw;
    v.ppitch = v.pitch;
    v.plean = v.lean;
    v.pwheel = v.wheel;
    v.pbump = v.bump;
  }

  // --- the step and the clock -------------------------------------------------------------------------------------------------------------------
  function step() {
    sim.time += STEP;
    stats.steps++;
    horn = Math.min(3, horn + STEP / 3);
    for (const v of V) if (v.active) savePrev(v);
    buildLists();
    buildObstacles();
    for (let k = 0; k < 2; k++) for (const v of act[k]) computeAcc(v);
    for (let k = 0; k < 2; k++) for (const v of act[k]) decide(v);
    for (let k = 0; k < 2; k++) for (const v of act[k]) integrate(v);
    buildLists();
    enforceGaps();
    exits();
    spawns();
    // a wheel angle that grows forever loses precision: fold it (prev and current together, so the interpolation never sees the jump)
    for (const v of V) {
      if (v.wheel > 4000 * TAU || v.wheel < -4000 * TAU) {
        const f = Math.floor(v.wheel / TAU) * TAU;
        v.wheel -= f;
        v.pwheel -= f;
      }
    }
  }

  sim.step = step;
  /** Advances the model by dt seconds of real time (any frame rate): whole fixed steps, the remainder kept for the next call. */
  sim.advance = (dt) => {
    acc += dt > 0 ? dt : 0;
    let n = 0;
    while (acc >= STEP - 1e-9 && n < MAX_STEPS) {
      step();
      acc -= STEP;
      n++;
    }
    if (n === MAX_STEPS && acc > STEP) acc = STEP * 0.5;
    sim.alpha = clamp(acc / STEP, 0, 1);
    return sim.alpha;
  };
  /** The pose of v between the last two steps (alpha from advance), into out: { x, z, yaw, pitch, lean, wheel, bump }. */
  sim.pose = (v, alpha, out) => {
    const a = alpha;
    out.x = v.px + (v.x - v.px) * a;
    out.z = v.pz + (v.z - v.pz) * a;
    let dy = v.yaw - v.pyaw;
    if (dy > Math.PI) dy -= TAU;
    else if (dy < -Math.PI) dy += TAU;
    out.yaw = v.pyaw + dy * a;
    out.pitch = v.ppitch + (v.pitch - v.ppitch) * a;
    out.lean = v.plean + (v.lean - v.plean) * a;
    out.wheel = v.pwheel + (v.wheel - v.pwheel) * a;
    out.bump = v.pbump + (v.bump - v.pbump) * a;
    out.v = v.v;
    return out;
  };
  sim.setDensity = setDensity;
  sim.setHour = (h) => {
    night = h >= 23 || h < 5;
    setDensity(densityAt(h));
  };
  /** Pedestrians on (or stepping onto) the road: [{ x, z, vz?, r? }] (read every step; pass the same array each frame, or null). */
  sim.setCrossers = (list) => {
    crossers = list && list.length ? list : null;
  };
  /** Obstacles of the street itself (an animal at the road edge, a parked cart): [{ x, z, r, len }], or null. Separate from the crowd's crossers. */
  sim.setObstacles = (list) => {
    statics = list && list.length ? list : null;
  };

  /** Seconds until the first vehicle reaches x (its nearest end within `margin` m) in the strip z0..z1 (0: one is there now, Infinity: none). */
  sim.timeToArrival = (x, z0, z1, margin = 1) => {
    const lo = Math.min(z0, z1);
    const hi = Math.max(z0, z1);
    let best = Infinity;
    for (const v of V) {
      if (!v.active) continue;
      const h = v.P.wid / 2;
      if (v.z + h < lo || v.z - h > hi) continue;
      const along = D[v.k] * (x - v.x); // ahead of the vehicle's centre
      const half = v.P.len / 2 + margin;
      if (along < -half) continue; // already past
      if (along <= half) return 0;
      const dist = along - half;
      // it may speed up: time to cover dist starting at v, accelerating at a up to v0
      const v0 = v0Of(v);
      const tAcc = Math.max(0, (v0 - v.v) / v.a);
      const dAcc = v.v * tAcc + 0.5 * v.a * tAcc * tAcc;
      let t;
      if (dist <= dAcc) t = (-v.v + Math.sqrt(v.v * v.v + 2 * v.a * dist)) / v.a;
      else t = tAcc + (dist - dAcc) / v0;
      if (t < best) best = t;
    }
    return best;
  };
  /** True when no vehicle will reach x in the strip z0..z1 within `seconds` (a pedestrian may cross there now). */
  sim.clearAhead = (x, z0, z1, seconds = 4, margin = 1) => sim.timeToArrival(x, z0, z1, margin) > seconds;

  /** Pairs of vehicles whose footprints overlap right now (the tests keep it at zero). */
  sim.debugOverlaps = () => {
    let n = 0;
    for (let i = 0; i < V.length; i++) {
      const a = V[i];
      if (!a.active) continue;
      for (let j = i + 1; j < V.length; j++) {
        const b = V[j];
        if (!b.active || b.k !== a.k) continue;
        if (Math.abs(a.x - b.x) < (a.P.len + b.P.len) / 2 && Math.abs(a.z - b.z) < (a.P.wid + b.P.wid) / 2) n++;
      }
    }
    return n;
  };
  sim.road = { D, KERB, WID, xEnd, zOf, yOf, laneY };

  // --- start with a road that is already busy: vehicles spread along both carriageways, then a few seconds of settling ----------------------
  {
    let placedN = [0, 0];
    for (let n = 0; n < V.length; n++) {
      const v = V[order[n]];
      const k = placedN[0] <= placedN[1] ? 0 : 1;
      if (placedN[k] >= target[k]) continue;
      for (let t = 0; t < 8; t++) {
        const x = (rnd() * 2 - 1) * xEnd * 0.92;
        buildLists();
        if (place(v, k, x, 0.9)) {
          placedN[k]++;
          break;
        }
      }
    }
    stats.spawns = 0;
    const cb = sim.onSound;
    sim.onSound = null;
    for (let i = 0; i < Math.round(warm / STEP); i++) step();
    sim.onSound = cb;
    for (const key of Object.keys(stats)) if (key !== 'minGap') stats[key] = 0;
    stats.minGap = Infinity;
  }
  return sim;
}
