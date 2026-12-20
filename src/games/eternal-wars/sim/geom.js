// Geometry for the combat simulation (COMBAT agent). Pure, allocation-free in the per-step functions.
// The floor is a convex polygon (either winding): it becomes a set of half-planes with inward normals; a circle of radius r
// stays inside when, for every edge, nx*x + nz*z - d >= r. Pushing out along the violated normals gives sliding for free.

/** Floor polygon -> { n, nx[], nz[], d[], cx, cz } (null when there is no usable polygon: then everything is "inside"). */
export function buildFloor(points) {
  if (!Array.isArray(points) || points.length < 3) return null;
  let cx = 0;
  let cz = 0;
  for (const p of points) {
    cx += p.x;
    cz += p.z;
  }
  cx /= points.length;
  cz /= points.length;
  const nx = [];
  const nz = [];
  const d = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const len = Math.hypot(ex, ez);
    if (len < 1e-6) continue;
    let ux = -ez / len;
    let uz = ex / len;
    let dd = ux * a.x + uz * a.z;
    if (ux * cx + uz * cz - dd < 0) {
      ux = -ux;
      uz = -uz;
      dd = -dd;
    }
    nx.push(ux);
    nz.push(uz);
    d.push(dd);
  }
  if (nx.length < 3) return null;
  return { n: nx.length, nx, nz, d, cx, cz };
}

/** Smallest signed distance from (x, z) to the floor's edges (>= 0 inside). Infinity without a floor. */
export function floorDistance(floor, x, z) {
  if (!floor) return Infinity;
  let m = Infinity;
  for (let i = 0; i < floor.n; i++) {
    const s = floor.nx[i] * x + floor.nz[i] * z - floor.d[i];
    if (s < m) m = s;
  }
  return m;
}

/** Push body {x, z} inside the floor by radius r (two passes settle corners). Returns true if it moved. */
export function pushInsideFloor(floor, body, r) {
  if (!floor) return false;
  let moved = false;
  for (let pass = 0; pass < 2; pass++) {
    let any = false;
    for (let i = 0; i < floor.n; i++) {
      const s = floor.nx[i] * body.x + floor.nz[i] * body.z - floor.d[i];
      if (s < r) {
        body.x += floor.nx[i] * (r - s);
        body.z += floor.nz[i] * (r - s);
        any = true;
      }
    }
    if (!any) break;
    moved = true;
  }
  return moved;
}

/** Push body {x, z} (radius r) out of solid circles [{x, z, r}]. Returns true if it moved. */
export function pushOutOfCircles(circles, body, r) {
  if (!circles) return false;
  let moved = false;
  for (let i = 0; i < circles.length; i++) {
    const o = circles[i];
    const dx = body.x - o.x;
    const dz = body.z - o.z;
    const min = o.r + r;
    const dd = dx * dx + dz * dz;
    if (dd >= min * min) continue;
    const dist = Math.sqrt(dd);
    if (dist < 1e-6) {
      body.x = o.x + min;
    } else {
      body.x = o.x + (dx / dist) * min;
      body.z = o.z + (dz / dist) * min;
    }
    moved = true;
  }
  return moved;
}

/** Full collision for a moving circle: obstacles, then the floor, twice (an obstacle near a wall cannot push you through it). */
export function collide(floor, circles, body, r) {
  pushOutOfCircles(circles, body, r);
  pushInsideFloor(floor, body, r);
  if (pushOutOfCircles(circles, body, r)) pushInsideFloor(floor, body, r);
}

/** Does the segment (x0,z0)-(x1,z1) pass within r of the circle centre (cx, cz) (radius cr)? */
export function segmentHitsCircle(x0, z0, x1, z1, cx, cz, cr) {
  const sx = x1 - x0;
  const sz = z1 - z0;
  const ll = sx * sx + sz * sz;
  let t = ll > 1e-9 ? ((cx - x0) * sx + (cz - z0) * sz) / ll : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = x0 + sx * t - cx;
  const qz = z0 + sz * t - cz;
  return qx * qx + qz * qz < cr * cr;
}

/** Is the line of sight between two points clear of solid circles (shrunk by `pad`)? */
export function lineOfSight(circles, x0, z0, x1, z1, pad = 0) {
  if (!circles) return true;
  for (let i = 0; i < circles.length; i++) {
    const o = circles[i];
    if (segmentHitsCircle(x0, z0, x1, z1, o.x, o.z, o.r + pad)) return false;
  }
  return true;
}

/**
 * Does a circle at (x, z) with radius r overlap a telegraph shape?
 *   circle: centre x,z radius r      line: from x,z along fx,fz for len, full width w      cone: apex x,z, radius r, facing fx,fz, full angle arc
 */
export function inShape(tg, x, z, r = 0) {
  const dx = x - tg.x;
  const dz = z - tg.z;
  if (tg.shape === 'circle') {
    const R = tg.r + r;
    return dx * dx + dz * dz <= R * R;
  }
  if (tg.shape === 'line') {
    const along = dx * tg.fx + dz * tg.fz;
    if (along < -r || along > tg.len + r) return false;
    const perp = Math.abs(dx * -tg.fz + dz * tg.fx);
    return perp <= tg.w / 2 + r;
  }
  if (tg.shape === 'cone') {
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist > tg.r + r) return false;
    if (dist <= r) return true;
    const cos = (dx * tg.fx + dz * tg.fz) / dist;
    const ang = Math.acos(cos > 1 ? 1 : cos < -1 ? -1 : cos);
    return ang <= tg.arc / 2 + Math.asin(Math.min(1, r / dist));
  }
  return false;
}

/** Point in an axis-aligned rect hazard (corners in any order; precomputed minX..maxZ when present). */
export function inRect(h, x, z) {
  return x >= h.minX && x <= h.maxX && z >= h.minZ && z <= h.maxZ;
}

/** Rotate the unit facing (fx, fz) of `o` toward (tx, tz) by at most `maxRad` radians (Infinity snaps). */
export function turnToward(o, tx, tz, maxRad) {
  const l = Math.hypot(tx, tz);
  if (l < 1e-6) return;
  const ux = tx / l;
  const uz = tz / l;
  if (maxRad === Infinity) {
    o.fx = ux;
    o.fz = uz;
    return;
  }
  const cur = Math.atan2(o.fx, o.fz);
  let diff = Math.atan2(ux, uz) - cur;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const a = cur + (diff > maxRad ? maxRad : diff < -maxRad ? -maxRad : diff);
  o.fx = Math.sin(a);
  o.fz = Math.cos(a);
}
