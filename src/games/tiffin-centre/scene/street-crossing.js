// Can a pedestrian cross here now? The traffic interface the crowd uses (crowd-sim.js asks it at the kerb and again at the centre line):
//
//   clearAhead(vehicles, x, z0, z1, seconds) -> true when no active vehicle in a lane between z0 and z1 will be on the crossing strip around x
//   (x +- STRIP_HALF, widened by half the vehicle's length) at any time in the next `seconds`.
//
// `vehicles` = [{ x, z, dir (+1 / -1 along x), v (m/s), len (m), on }]. The street's traffic runs at a constant speed per vehicle on a loop of
// LOOP metres, so the prediction is exact: a vehicle about to wrap round from the far end is seen coming as well. The traffic stream owns the vehicles;
// any traffic model that can answer this question can replace this one (the crowd only calls `traffic.clearAhead(x, z0, z1, seconds)`).
export const STRIP_HALF = 1.3; // half the width a walker needs on the zebra, plus a margin
export const LOOP = 84; // the traffic wraps at +-42 m

export function clearAhead(vehicles, x, z0, z1, seconds, { loop = LOOP, laneHalf = 0.9 } = {}) {
  const lo = Math.min(z0, z1) - laneHalf;
  const hi = Math.max(z0, z1) + laneHalf;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v.on || v.z < lo || v.z > hi) continue;
    const reach = (v.len || 4) / 2 + STRIP_HALF;
    // distance along the vehicle's way to the strip's centre (positive: still to come), and the same one lap later
    let d = (x - v.x) * v.dir;
    d = ((d % loop) + loop) % loop; // 0 .. loop: how far ahead the strip is
    const travel = Math.max(0, v.v) * seconds;
    // on the strip now (its tail has not cleared it), or arriving within the window
    if (d > loop - reach || d < travel + reach) return false;
  }
  return true;
}
