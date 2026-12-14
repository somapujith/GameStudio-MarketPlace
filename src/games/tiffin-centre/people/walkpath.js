// A walk between two points with a human speed profile: the runtime's own stand-in until the brain stream's `locomotion.js` lands (same idea, same
// sample() fields). Pure and node-safe.
//
//   createWalk({ from: { x, z, yaw }, to: { x, z }, endYaw, cruise, accel, turnRate }) -> { duration, length, sample(t, out) }
//   sample(t) -> { x, z, yaw, speed (m/s along the ground), turning (rad/s of an in-place turn, 0 otherwise), done }
//
// Phases: an in-place turn when the heading changes by more than 60 degrees (the body turns, the feet step: speed 0, `turning` set), otherwise the
// heading arcs in while walking; accelerate at `accel` m/s^2 to `cruise`, cruise, decelerate into the spot; a final in-place turn to `endYaw`.
const TAU = Math.PI * 2;
export const wrapAngle = (a) => {
  let x = (a + Math.PI) % TAU;
  if (x < 0) x += TAU;
  return x - Math.PI;
};
const TURN_IN_PLACE = (60 * Math.PI) / 180;

/** Distance covered after t seconds of a trapezoid (or triangle) profile of length L: accel a, cruise v. Also returns the speed. */
function trapezoid(L, v, a) {
  const tA = v / a;
  const dA = 0.5 * a * tA * tA;
  if (2 * dA >= L) {
    // never reaches cruise: a triangle
    const tp = Math.sqrt(L / a);
    return { tA: tp, tC: 0, vMax: a * tp, total: 2 * tp };
  }
  const tC = (L - 2 * dA) / v;
  return { tA, tC, vMax: v, total: 2 * tA + tC };
}
function along(p, a, L, t) {
  if (t <= 0) return { d: 0, v: 0 };
  if (t < p.tA) return { d: 0.5 * a * t * t, v: a * t };
  const dA = 0.5 * a * p.tA * p.tA;
  if (t < p.tA + p.tC) return { d: dA + p.vMax * (t - p.tA), v: p.vMax };
  const td = t - p.tA - p.tC;
  if (td < p.tA) return { d: dA + p.vMax * p.tC + p.vMax * td - 0.5 * a * td * td, v: Math.max(0, p.vMax - a * td) };
  return { d: L, v: 0 };
}

export function createWalk({ from, to, endYaw = null, cruise = 1.15, accel = 1.0, turnRate = 2.4 } = {}) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const L = Math.hypot(dx, dz);
  const heading = L > 1e-3 ? Math.atan2(dx, dz) : from.yaw ?? 0;
  const yaw0 = from.yaw ?? heading;
  const d0 = wrapAngle(heading - yaw0);
  const turn0 = Math.abs(d0) > TURN_IN_PLACE ? Math.abs(d0) / turnRate : 0;
  const prof = L > 1e-3 ? trapezoid(L, Math.max(0.3, cruise), Math.max(0.2, accel)) : { tA: 0, tC: 0, vMax: 0, total: 0 };
  const yawEnd = endYaw == null ? heading : endYaw;
  const d1 = wrapAngle(yawEnd - heading);
  const turn1 = Math.abs(d1) > 0.05 ? Math.abs(d1) / (turnRate * 0.8) + 0.15 : 0;
  const duration = turn0 + prof.total + turn1;
  const ARC = 0.7; // s over which a small heading change arcs in while walking
  return {
    duration,
    length: L,
    heading,
    sample(t, out = {}) {
      const tt = Math.max(0, t);
      out.done = tt >= duration;
      if (tt < turn0) {
        const k = tt / turn0;
        const e = k * k * (3 - 2 * k);
        out.x = from.x;
        out.z = from.z;
        out.yaw = yaw0 + d0 * e;
        out.speed = 0;
        out.turning = (d0 > 0 ? 1 : -1) * turnRate;
        return out;
      }
      const tw = tt - turn0;
      if (tw < prof.total || turn1 === 0) {
        const { d, v } = along(prof, Math.max(0.2, accel), L, Math.min(tw, prof.total));
        const u = L > 1e-3 ? d / L : 1;
        out.x = from.x + dx * u;
        out.z = from.z + dz * u;
        // small heading changes arc in while walking
        const k = turn0 > 0 ? 1 : Math.min(1, tw / ARC);
        out.yaw = turn0 > 0 ? heading : yaw0 + d0 * (k * k * (3 - 2 * k));
        if (tw >= prof.total && turn1 === 0) out.yaw = heading;
        out.speed = tw < prof.total ? v : 0;
        out.turning = 0;
        return out;
      }
      const k = Math.min(1, (tw - prof.total) / turn1);
      const e = k * k * (3 - 2 * k);
      out.x = to.x;
      out.z = to.z;
      out.yaw = heading + d1 * e;
      out.speed = 0;
      out.turning = k < 1 ? (d1 > 0 ? 1 : -1) * turnRate * 0.8 : 0;
      return out;
    },
  };
}
