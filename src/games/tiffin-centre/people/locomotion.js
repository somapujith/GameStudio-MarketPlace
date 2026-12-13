// Tiffin Centre people: human locomotion. Pure (no three, no DOM), deterministic, allocation-free once a Path exists.
//
// A Path is a walk between points the way a person does it:
//   1. turn in place first when the walk starts more than 60 degrees away from where they face (turn_l90 / turn_r90 / turn_180),
//      otherwise the body swings into the walking direction over the first ~0.8 m while stepping off;
//   2. walk the waypoints with round corners (circular fillets, so the heading never jumps), accelerating from rest at ~1 m/s^2
//      (a smoothstep ramp: no jerk at either end), cruising at the person's own speed, decelerating into the last point;
//   3. arrive EXACTLY on the last point, then face `endYaw` (a turn in place for > 60 degrees, a blend over the last ~0.9 m otherwise).
// The walk takes as long as it takes: `path.duration` is the sum of the turns and the walk (nobody is time-boxed).
//
// Conventions (the asset contract): metres, y up, a person FACES +Z at yaw 0; yaw = atan2(dx, dz); a positive yaw change turns the
// person to THEIR LEFT (towards +x when facing +z), so turn_l90 is used for positive deltas, turn_r90 for negative ones.
//
//   const p = new Path().reset(x0, z0).to(x1, z1).to(x2, z2).build({ yaw0, endYaw, cruise: 1.2 });
//   p.sample(t) -> { x, z, yaw, speed, turning (-1 | 0 | 1), clip, phase ('wait'|'turn-start'|'move'|'turn-end'|'done'), done, turnT, turnDur }
//   createPath({ points: [{ x, z }, ...], yaw0, endYaw, cruise, v0, accel, decel, gait, delay })   (convenience; allocates once)
//   routeToSpot(path, fromX, fromZ, spotX, spotZ) / routeFromSpot(path, spotX, spotZ, exitX, exitZ): waypoints that come in from
//   BEHIND the line of customers (never across the counter, never through another customer's spot), ready for build().
import { LAYOUT } from '../../../../shared/tiffin-centre/catalog.js';

// ---- tuning ------------------------------------------------------------------------------------------------------------------------
export const ACCEL = 1.0; // m/s^2, mean acceleration from rest (the smoothstep ramp peaks at 1.5x this)
export const DECEL = 1.0; // m/s^2, mean deceleration into the spot
export const TURN_IN_PLACE = (60 * Math.PI) / 180; // a heading change bigger than this, from rest, is a turn in place
export const TURN_180_FROM = (135 * Math.PI) / 180; // from this angle the turn clip is turn_180 (else turn_l90 / turn_r90)
export const TURN_BASE_S = 0.35; // a turn in place takes TURN_BASE_S + TURN_PER_PI_S * |angle| / PI: 90 deg 0.85 s, 180 deg 1.35 s
export const TURN_PER_PI_S = 1.0;
export const FILLET_R = 0.7; // corner radius of a walk (m): people round corners, they do not pivot mid-stride
export const BLEND_START = 0.8; // metres over which the body swings into the walking direction (small start angles)
export const BLEND_END = 0.9; // metres over which the body settles into the final facing (small end angles)
export const MOVING_V0 = 0.2; // above this initial speed the walk starts in stride (no turn in place, a lead-in along the current heading)
export const CRUISE_MIN = 0.9; // m/s: the slowest healthy adult stroll at a street stall
export const CRUISE_MAX = 1.4; // m/s: a brisk commuter
export const RIDER_CRUISE = 1.5; // the delivery rider is in a hurry (walk_fast); the one person allowed above CRUISE_MAX when walking
export const HURRY = 1.25; // angry / rain: cruise x this (walk_fast), capped at 1.75
export const RUN_SPEED = 2.6; // the unpaid runner (run)
export const APPROACH = 1.1; // customers come up to their spot from this far behind it, straight towards the counter
export const STEP_BACK = 0.9; // leaving: the first step back from the counter
export const STEP_SIDE = 0.3; // ... and towards the side they leave to

/** Gait clip thresholds on the cruise speed (m/s). */
export const GAIT = { slow: 1.0, fast: 1.5, run: 2.2 };

const MAXP = 10; // waypoints per path
const MAXS = MAXP * 2; // segments: a line and an arc per corner
const TAU = Math.PI * 2;

export const wrapAngle = (a) => {
  let x = (a + Math.PI) % TAU;
  if (x < 0) x += TAU;
  return x - Math.PI;
};
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (u) => {
  const x = u <= 0 ? 0 : u >= 1 ? 1 : u;
  return x * x * (3 - 2 * x);
};
/** Integral of smoothstep from 0 to u (u in 0..1): u^3 - u^4 / 2. */
const sint = (u) => {
  const x = u <= 0 ? 0 : u >= 1 ? 1 : u;
  return x * x * x - (x * x * x * x) / 2;
};

/** Seconds a turn in place of `angle` radians takes. */
export const turnTime = (angle) => TURN_BASE_S + (TURN_PER_PI_S * Math.abs(angle)) / Math.PI;
/** The clip for a turn in place of `delta` radians (positive = to the person's left). */
export const turnClip = (delta) => (Math.abs(delta) >= TURN_180_FROM ? 'turn_180' : delta > 0 ? 'turn_l90' : 'turn_r90');
/** The gait clip for a cruise speed, or for an explicit style ('slow' | 'walk' | 'hurry' | 'run'). */
export function gaitClip(cruise, style = null) {
  if (style === 'run') return 'run';
  if (style === 'hurry') return 'walk_fast';
  if (style === 'slow') return 'walk_slow';
  if (style === 'walk') return 'walk';
  return cruise >= GAIT.run ? 'run' : cruise >= GAIT.fast ? 'walk_fast' : cruise < GAIT.slow ? 'walk_slow' : 'walk';
}

// Preferred walking speeds (m/s) before age / sex / the personal jitter. Real people at a street stall amble: 1.1-1.3 is typical.
export const CRUISE_BY = {
  office: 1.3, techie: 1.25, student: 1.28, autowala: 1.18, uncle: 1.0, family: 1.08, 'family-kid': 1.08,
  rider: RIDER_CRUISE, inspector: 1.08, pedestrian: 1.2, cook: 1.2,
};

/**
 * A person's cruise speed: by role / kind, slower when elderly (x0.85, floor 0.9), a touch slower for women (x0.96, the measured
 * difference in preferred walking speed), a personal jitter of +-6% from `u` (0..1, a seeded draw). Clamped to CRUISE_MIN..CRUISE_MAX
 * except the rider (RIDER_CRUISE).
 */
export function cruiseFor({ role = 'pedestrian', kind = null, age = 'adult', sex = 'm', u = 0.5 } = {}) {
  if (role === 'rider') return RIDER_CRUISE;
  let v = CRUISE_BY[kind] ?? CRUISE_BY[role] ?? 1.2;
  if (age === 'elder') v *= 0.85;
  if (sex === 'f') v *= 0.96;
  v *= 1 + (clamp(u, 0, 1) - 0.5) * 0.12;
  return clamp(v, CRUISE_MIN, CRUISE_MAX);
}

export class Path {
  constructor() {
    this.n = 0;
    this.px = new Float64Array(MAXP);
    this.pz = new Float64Array(MAXP);
    // segments: type 0 line (ax, az = start; bx, bz = unit direction; h = heading), 1 arc (ax, az = centre; r; h = start heading; sg = +-1)
    this.ns = 0;
    this.sType = new Uint8Array(MAXS);
    this.sS0 = new Float64Array(MAXS);
    this.sLen = new Float64Array(MAXS);
    this.sAx = new Float64Array(MAXS);
    this.sAz = new Float64Array(MAXS);
    this.sBx = new Float64Array(MAXS);
    this.sBz = new Float64Array(MAXS);
    this.sH = new Float64Array(MAXS);
    this.sR = new Float64Array(MAXS);
    this.sSg = new Float64Array(MAXS);
    this.seg = 0;
    this.L = -0;
    this.yaw0 = -0;
    this.endYaw = -0;
    this.h0 = -0;
    this.h1 = -0;
    this.delay = -0;
    this.d0 = -0; // start turn (signed radians) when turning in place, else 0
    this.t0 = -0;
    this.clip0 = null;
    this.r0 = -0; // residual start angle blended while walking
    this.bl0 = -0;
    this.d1 = -0;
    this.t1 = -0;
    this.clip1 = null;
    this.r1 = -0;
    this.bl1 = -0;
    this.v0 = -0;
    this.V = -0;
    this.Ta = -0;
    this.Da = -0;
    this.Tc = -0;
    this.Dc = -0;
    this.Td = -0;
    this.Dd = -0;
    this.dec = DECEL - 0;
    this.tMove = -0;
    this.duration = -0;
    this.cruise = -0;
    this.gait = 'walk';
    this.built = false;
    this.t = -0; // the time sampleCur() reads
    this.hCur = -0; // the heading geomCur() writes
    this.sCur = -0; // the distance geomCur() reads
    this.out = { x: -0, z: -0, yaw: -0, speed: -0, turning: 0, clip: null, phase: 'done', done: true, turnT: -0, turnDur: -0 }; // -0: double fields from birth
  }

  /** Start a new route at (x, z). */
  reset(x, z) {
    this.n = 0;
    this.built = false;
    this.px[0] = x;
    this.pz[0] = z;
    this.n = 1;
    return this;
  }

  /** Add a waypoint (points closer than 1 mm to the previous one are dropped). */
  to(x, z) {
    const i = this.n - 1;
    if (Math.abs(x - this.px[i]) < 1e-3 && Math.abs(z - this.pz[i]) < 1e-3) return this;
    if (this.n >= MAXP) throw new Error('Path: too many waypoints');
    this.px[this.n] = x;
    this.pz[this.n] = z;
    this.n++;
    return this;
  }

  /**
   * Plan the walk. yaw0: the facing at the start; endYaw: the facing wanted at the end (NaN / undefined = the last walking heading);
   * cruise (m/s); v0: speed already walking at the start (0 = from rest); accel / decel (m/s^2, mean); gait: the walking clip
   * (default from the cruise); delay: seconds of standing still before anything happens.
   */
  build({ yaw0 = 0, endYaw = NaN, cruise = 1.2, v0 = 0, accel = ACCEL, decel = DECEL, gait = null, delay = 0 } = {}) {
    const V = Math.max(0.05, cruise);
    v0 = clamp(v0 || 0, 0, V);
    this.cruise = V;
    this.gait = gait || gaitClip(V);
    this.delay = Math.max(0, delay);
    this.yaw0 = wrapAngle(yaw0);
    // walking already: lead in along the current heading so the first corner is a curve, never a pivot mid-stride
    if (v0 > MOVING_V0 && this.n >= 2) {
      const hFirst = Math.atan2(this.px[1] - this.px[0], this.pz[1] - this.pz[0]);
      if (Math.abs(wrapAngle(hFirst - this.yaw0)) > 0.5) {
        const lead = Math.max(0.5, v0 * 0.6);
        if (this.n >= MAXP) this.n = MAXP - 1;
        for (let i = this.n; i > 1; i--) {
          this.px[i] = this.px[i - 1];
          this.pz[i] = this.pz[i - 1];
        }
        this.px[1] = this.px[0] + Math.sin(this.yaw0) * lead;
        this.pz[1] = this.pz[0] + Math.cos(this.yaw0) * lead;
        this.n++;
      }
    }
    this.buildGeometry();
    const L = this.L;
    this.endYaw = Number.isFinite(endYaw) ? wrapAngle(endYaw) : L > 0 ? this.h1 : this.yaw0;
    if (L <= 0) {
      this.h0 = this.h1 = this.yaw0;
    }

    // start: turn in place (from rest, big angle) or swing into the heading while walking
    const d0 = L > 0 ? wrapAngle(this.h0 - this.yaw0) : 0;
    if (L > 0 && v0 <= MOVING_V0 && Math.abs(d0) > TURN_IN_PLACE) {
      this.d0 = d0;
      this.t0 = turnTime(d0);
      this.clip0 = turnClip(d0);
      this.r0 = 0;
      this.bl0 = 0;
    } else {
      this.d0 = 0;
      this.t0 = 0;
      this.clip0 = null;
      this.r0 = L > 0 ? -d0 : 0; // yaw0 - h0
      this.bl0 = Math.min(BLEND_START, L * 0.4);
    }
    // end: settle into endYaw
    const hEnd = L > 0 ? this.h1 : this.yaw0;
    const d1 = wrapAngle(this.endYaw - hEnd);
    if (Math.abs(d1) > TURN_IN_PLACE || (L <= 0 && Math.abs(d1) > 1e-4)) {
      this.d1 = d1;
      this.t1 = Math.abs(d1) > TURN_IN_PLACE ? turnTime(d1) : Math.max(0.45, turnTime(d1) * 0.8);
      this.clip1 = Math.abs(d1) > TURN_IN_PLACE ? turnClip(d1) : null; // a small turn on the spot is a weight shift, not a turn clip
      this.r1 = 0;
      this.bl1 = 0;
    } else {
      this.d1 = 0;
      this.t1 = 0;
      this.clip1 = null;
      this.r1 = d1;
      this.bl1 = Math.min(BLEND_END, L * 0.4);
    }

    // speed profile: smoothstep ramps v0 -> V (accel), V -> 0 (decel); mean rates accel / decel
    this.dec = decel;
    let Vp = V;
    let Da = (Vp * Vp - v0 * v0) / (2 * accel);
    let Dd = (Vp * Vp) / (2 * decel);
    if (L > 0 && Da + Dd > L) {
      Vp = Math.sqrt((L + (v0 * v0) / (2 * accel)) / (1 / (2 * accel) + 1 / (2 * decel)));
      if (Vp < v0) {
        // already too fast for so short a walk: brake harder from v0
        Vp = v0;
        this.dec = (v0 * v0) / (2 * L);
      }
      Da = (Vp * Vp - v0 * v0) / (2 * accel);
      Dd = (Vp * Vp) / (2 * this.dec);
    }
    if (L <= 0) {
      this.v0 = 0;
      this.V = 0;
      this.Ta = this.Da = this.Tc = this.Dc = this.Td = this.Dd = 0;
      this.tMove = 0;
    } else {
      this.v0 = v0;
      this.V = Vp;
      this.Ta = (Vp - v0) / accel;
      this.Da = Math.max(0, Da);
      this.Td = Vp / this.dec;
      this.Dd = Math.max(0, Math.min(Dd, L - this.Da));
      this.Dc = Math.max(0, L - this.Da - this.Dd);
      this.Tc = Vp > 0 ? this.Dc / Vp : 0;
      this.tMove = this.Ta + this.Tc + this.Td;
    }
    this.duration = this.delay + this.t0 + this.tMove + this.t1;
    this.seg = 0;
    this.built = true;
    return this;
  }

  /** Lines between the waypoints with a circular fillet at every corner; total length in this.L. */
  buildGeometry() {
    this.ns = 0;
    this.L = 0;
    const n = this.n;
    if (n < 2) return;
    let cx = this.px[0];
    let cz = this.pz[0];
    for (let i = 1; i < n; i++) {
      const x1 = this.px[i];
      const z1 = this.pz[i];
      if (i === n - 1) {
        this.addLine(cx, cz, x1, z1);
        break;
      }
      const dx1 = x1 - this.px[i - 1];
      const dz1 = z1 - this.pz[i - 1];
      const l1 = Math.hypot(dx1, dz1);
      const dx2 = this.px[i + 1] - x1;
      const dz2 = this.pz[i + 1] - z1;
      const l2 = Math.hypot(dx2, dz2);
      const h1 = Math.atan2(dx1, dz1);
      const h2 = Math.atan2(dx2, dz2);
      const dh = wrapAngle(h2 - h1);
      const th = Math.abs(dh);
      if (th < 0.01 || th > Math.PI - 0.05) {
        this.addLine(cx, cz, x1, z1);
        cx = x1;
        cz = z1;
        continue;
      }
      const tanHalf = Math.tan(th / 2);
      const remain1 = Math.hypot(x1 - cx, z1 - cz);
      const tmax = Math.min(i === 1 ? remain1 * 0.8 : remain1 * 0.5 + (l1 - remain1 >= 0 ? 0 : 0), l2 * 0.5);
      const Lt = Math.min(FILLET_R * tanHalf, tmax);
      const r = Lt / tanHalf;
      const ux = dx1 / l1;
      const uz = dz1 / l1;
      const ax = x1 - ux * Lt;
      const az = z1 - uz * Lt;
      this.addLine(cx, cz, ax, az);
      const sg = dh > 0 ? 1 : -1;
      // centre: on the inside of the turn, r from the arc start along the left (+) / right (-) normal of the heading
      const ccx = ax + sg * r * Math.cos(h1);
      const ccz = az - sg * r * Math.sin(h1);
      this.addArc(ccx, ccz, r, h1, sg, th);
      cx = x1 + (dx2 / l2) * Lt;
      cz = z1 + (dz2 / l2) * Lt;
    }
    if (this.ns > 0) {
      this.h0 = this.sH[0];
      const k = this.ns - 1;
      this.h1 = this.sType[k] === 0 ? this.sH[k] : wrapAngle(this.sH[k] + this.sSg[k] * (this.sLen[k] / this.sR[k]));
    }
  }

  addLine(x0, z0, x1, z1) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1e-6) return;
    const k = this.ns++;
    this.sType[k] = 0;
    this.sS0[k] = this.L;
    this.sLen[k] = len;
    this.sAx[k] = x0;
    this.sAz[k] = z0;
    this.sBx[k] = (x1 - x0) / len;
    this.sBz[k] = (z1 - z0) / len;
    this.sH[k] = Math.atan2(x1 - x0, z1 - z0);
    this.L += len;
  }

  addArc(cx, cz, r, h, sg, th) {
    const len = r * th;
    if (len < 1e-6) return;
    const k = this.ns++;
    this.sType[k] = 1;
    this.sS0[k] = this.L;
    this.sLen[k] = len;
    this.sAx[k] = cx;
    this.sAz[k] = cz;
    this.sR[k] = r;
    this.sH[k] = h;
    this.sSg[k] = sg;
    this.L += len;
  }

  /** Distance walked after tau seconds of the move phase. */
  distAt(tau) {
    if (tau <= 0) return 0;
    if (tau < this.Ta) {
      const u = tau / this.Ta;
      return this.v0 * tau + (this.V - this.v0) * this.Ta * sint(u);
    }
    tau -= this.Ta;
    if (tau < this.Tc) return this.Da + this.V * tau;
    tau -= this.Tc;
    if (tau < this.Td) {
      const u = tau / this.Td;
      return Math.min(this.L, this.Da + this.Dc + this.V * tau - this.V * this.Td * sint(u));
    }
    return this.L;
  }

  speedAt(tau) {
    if (tau <= 0) return this.v0;
    if (tau < this.Ta) return this.v0 + (this.V - this.v0) * sstep(tau / this.Ta);
    tau -= this.Ta;
    if (tau < this.Tc) return this.V;
    tau -= this.Tc;
    if (tau < this.Td) return this.V * (1 - sstep(tau / this.Td));
    return 0;
  }

  /** Where the person is t seconds after the path started. Writes and returns `out` (this.out by default). */
  sample(t, out = this.out) {
    this.t = t;
    return this.sampleCur(out);
  }

  /**
   * sample() at this.t. Everything inline, nothing but fields between steps: a double passed to or returned from a call V8 does not
   * inline is boxed into a new HeapNumber, and this runs every frame for everyone who is walking.
   */
  sampleCur(out = this.out) {
    const n1 = this.n - 1;
    out.turnT = 0;
    out.turnDur = 0;
    out.turning = 0;
    let tau = this.t - this.delay;
    if (tau < 0) {
      out.x = this.px[0];
      out.z = this.pz[0];
      out.yaw = this.yaw0;
      out.speed = 0;
      out.clip = null;
      out.phase = 'wait';
      out.done = false;
      return out;
    }
    if (tau < this.t0) {
      const u = tau / this.t0;
      let y = this.yaw0 + this.d0 * (u * u * (3 - 2 * u)) + Math.PI;
      y %= TAU;
      if (y < 0) y += TAU;
      out.x = this.px[0];
      out.z = this.pz[0];
      out.yaw = y - Math.PI;
      out.speed = 0;
      out.turning = this.d0 > 0 ? 1 : -1;
      out.clip = this.clip0;
      out.phase = 'turn-start';
      out.done = false;
      out.turnT = u;
      out.turnDur = this.t0;
      return out;
    }
    tau -= this.t0;
    if (tau < this.tMove) {
      // distance and speed on the ramps (smoothstep velocity: the distance is its integral u^3 - u^4 / 2)
      let s;
      let v;
      if (tau < this.Ta) {
        const u = tau / this.Ta;
        const sm = u * u * (3 - 2 * u);
        s = this.v0 * tau + (this.V - this.v0) * this.Ta * (u * u * u - (u * u * u * u) / 2);
        v = this.v0 + (this.V - this.v0) * sm;
      } else if (tau < this.Ta + this.Tc) {
        s = this.Da + this.V * (tau - this.Ta);
        v = this.V;
      } else {
        const td = tau - this.Ta - this.Tc;
        const u = td < this.Td ? td / this.Td : 1;
        s = this.Da + this.Dc + this.V * td - this.V * this.Td * (u * u * u - (u * u * u * u) / 2);
        if (s > this.L) s = this.L;
        v = this.V * (1 - u * u * (3 - 2 * u));
      }
      // where that is on the lines and arcs
      this.sCur = s;
      this.geomCur(out);
      let yaw = this.hCur;
      if (this.bl0 > 0 && s < this.bl0) {
        const u = s / this.bl0;
        yaw += this.r0 * (1 - u * u * (3 - 2 * u));
      }
      if (this.bl1 > 0 && s > this.L - this.bl1) {
        let u = 1 - (this.L - s) / this.bl1;
        u = u < 0 ? 0 : u > 1 ? 1 : u;
        yaw += this.r1 * (u * u * (3 - 2 * u));
      }
      yaw = (yaw + Math.PI) % TAU;
      if (yaw < 0) yaw += TAU;
      out.yaw = yaw - Math.PI;
      out.speed = v;
      out.clip = this.gait;
      out.phase = 'move';
      out.done = false;
      return out;
    }
    tau -= this.tMove;
    out.x = this.px[n1];
    out.z = this.pz[n1];
    out.speed = 0;
    if (tau < this.t1) {
      const u = tau / this.t1;
      let y = this.endYaw - this.d1 + this.d1 * (u * u * (3 - 2 * u)) + Math.PI;
      y %= TAU;
      if (y < 0) y += TAU;
      out.yaw = y - Math.PI;
      out.turning = this.d1 > 0 ? 1 : -1;
      out.clip = this.clip1;
      out.phase = 'turn-end';
      out.done = false;
      out.turnT = u;
      out.turnDur = this.t1;
      return out;
    }
    out.yaw = this.endYaw;
    out.clip = null;
    out.phase = 'done';
    out.done = true;
    return out;
  }

  /** Position at distance this.sCur into out.x / out.z, the heading into this.hCur. */
  geomCur(out) {
    const s = this.sCur;
    const ns = this.ns;
    if (ns === 0) {
      out.x = this.px[0];
      out.z = this.pz[0];
      this.hCur = this.yaw0;
      return;
    }
    let k = this.seg < ns ? this.seg : 0;
    while (k > 0 && s < this.sS0[k]) k--;
    while (k < ns - 1 && s >= this.sS0[k] + this.sLen[k]) k++;
    this.seg = k;
    let ds = s - this.sS0[k];
    if (ds < 0) ds = 0;
    else if (ds > this.sLen[k]) ds = this.sLen[k];
    if (this.sType[k] === 0) {
      out.x = this.sAx[k] + this.sBx[k] * ds;
      out.z = this.sAz[k] + this.sBz[k] * ds;
      this.hCur = this.sH[k];
      return;
    }
    const sg = this.sSg[k];
    const r = this.sR[k];
    const h = this.sH[k] + (sg * ds) / r;
    out.x = this.sAx[k] - sg * r * Math.cos(h);
    out.z = this.sAz[k] + sg * r * Math.sin(h);
    this.hCur = h;
  }
}

/** Convenience: a built path from a list of points (allocates the Path; use Path.reset/to/build to re-plan in place). */
export function createPath({ points, ...opts }) {
  const p = new Path();
  p.reset(points[0].x, points[0].z);
  for (let i = 1; i < points.length; i++) p.to(points[i].x, points[i].z);
  return p.build(opts);
}

/**
 * Waypoints from (fx, fz) to a counter spot (sx, sz): along the street behind the line of customers, round onto a lane APPROACH metres
 * behind the spot, then straight towards the counter. Never closer to the counter than the spot, never across another spot.
 * Writes into `path` (reset + to) and returns it, ready for build().
 */
export function routeToSpot(path, fx, fz, sx, sz) {
  const laneZ = sz - APPROACH;
  path.reset(fx, fz);
  if (Math.abs(fx - sx) < 0.3 && fz <= sz) return path.to(sx, sz); // already in the corridor behind the spot
  if (fz > laneZ - 0.2) path.to(fx, laneZ - 0.2); // too close to the line of customers: step back into the street first
  path.to(sx, laneZ);
  return path.to(sx, sz);
}

/**
 * Waypoints from a counter spot (sx, sz) to the exit (ex, ez): a step back from the counter (and a little towards the side of the exit),
 * then off along the street. Writes into `path` and returns it, ready for build().
 */
export function routeFromSpot(path, sx, sz, ex, ez) {
  const side = ex >= sx ? 1 : -1;
  path.reset(sx, sz);
  path.to(sx + side * STEP_SIDE, sz - STEP_BACK);
  return path.to(ex, ez);
}

/** The yaw that faces from (x, z) towards (tx, tz). */
export const yawTo = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);

/** Where the counter is for the routes: anything at z > COUNTER_LIMIT is behind the counter (the cooks' side). */
export const COUNTER_LIMIT = LAYOUT.counterZ;
