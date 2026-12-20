// Pure geometry helpers for the arenas (WORLD agent): no three, unit-tested (geometry.test.js).
// The floor polygon is convex, points in order, either winding (ARCHITECTURE.md "Chamber data"). The camera is the fixed isometric view
// turned VIEW_YAW (45 degrees): it sits toward +x +z, so the walls facing +x / +z are the NEAR ones (bottom of the screen) and the walls facing
// -x / -z the FAR ones (top of the screen).
import { VIEW_YAW } from '../../game/config.js';

/** Centroid of a polygon's vertices. */
export function centroid(poly) {
  let x = 0;
  let z = 0;
  for (const p of poly) {
    x += p.x;
    z += p.z;
  }
  const n = Math.max(1, poly.length);
  return { x: x / n, z: z / n };
}

/**
 * The side an outward normal (nx, nz) faces, by its dot with the direction toward the camera (sin yaw, cos yaw): above 0.6 'near' (toward
 * the camera, the bottom of the screen: keep it low), below -0.6 'far' (away, the top of the screen, where the doors are), else 'side'.
 * With the 45-degree view both walls of a corner facing away are far: a rectangle has two far and two near walls.
 */
export function sideOf(nx, nz, yaw = VIEW_YAW) {
  const d = nx * Math.sin(yaw) + nz * Math.cos(yaw);
  return d > 0.6 ? 'near' : d < -0.6 ? 'far' : 'side';
}

/**
 * The edges of a polygon as wall runs, with the openings cut out. gaps = [{ x, z, w }] (an exit: a gap of width w where it sits on an edge,
 * within `snap` m of it). Returns [{ x0, z0, x1, z1, nx, nz (outward unit normal), len, side, edge (index) }], degenerate pieces (< minLen) dropped.
 */
export function wallRuns(poly, { gaps = [], snap = 1.6, minLen = 0.25 } = {}) {
  if (!poly || poly.length < 3) return [];
  const c = centroid(poly);
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const ux = dx / len;
    const uz = dz / len;
    let nx = uz;
    let nz = -ux;
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    if ((mx - c.x) * nx + (mz - c.z) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    // the cut intervals along this edge (t in metres from a)
    const cuts = [];
    for (const g of gaps) {
      const t = (g.x - a.x) * ux + (g.z - a.z) * uz;
      const d = Math.abs((g.x - a.x) * nx + (g.z - a.z) * nz);
      if (d > snap || t < -g.w / 2 || t > len + g.w / 2) continue;
      cuts.push([t - g.w / 2, t + g.w / 2]);
    }
    cuts.sort((p, q) => p[0] - q[0]);
    let t0 = 0;
    const pushRun = (s, e) => {
      if (e - s < minLen) return;
      out.push({ x0: a.x + ux * s, z0: a.z + uz * s, x1: a.x + ux * e, z1: a.z + uz * e, nx, nz, len: e - s, side: sideOf(nx, nz), edge: i });
    };
    for (const [s, e] of cuts) {
      if (s > t0) pushRun(t0, Math.min(s, len));
      t0 = Math.max(t0, e);
    }
    if (t0 < len) pushRun(t0, len);
  }
  return out;
}

/** A polygon pushed outward (positive d) or inward (negative) by d metres along its vertex bisectors (convex polygons). */
export function offsetPolygon(poly, d) {
  const c = centroid(poly);
  const n = poly.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = poly[(i - 1 + n) % n];
    const q = poly[i];
    const r = poly[(i + 1) % n];
    const norm = (ax, az, bx, bz) => {
      const dx = bx - ax;
      const dz = bz - az;
      const l = Math.hypot(dx, dz) || 1;
      let nx = dz / l;
      let nz = -dx / l;
      if (((ax + bx) / 2 - c.x) * nx + ((az + bz) / 2 - c.z) * nz < 0) {
        nx = -nx;
        nz = -nz;
      }
      return [nx, nz];
    };
    const [n1x, n1z] = norm(p.x, p.z, q.x, q.z);
    const [n2x, n2z] = norm(q.x, q.z, r.x, r.z);
    let bx = n1x + n2x;
    let bz = n1z + n2z;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl;
    bz /= bl;
    const cos = Math.max(0.25, bx * n1x + bz * n1z); // miter, limited at sharp corners
    out.push({ x: q.x + (bx * d) / cos, z: q.z + (bz * d) / cos });
  }
  return out;
}

/** Is (x, z) inside a convex polygon (either winding)? */
export function insideConvex(poly, x, z) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const cr = (b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x);
    if (Math.abs(cr) < 1e-9) continue;
    if (sign === 0) sign = Math.sign(cr);
    else if (Math.sign(cr) !== sign) return false;
  }
  return true;
}

/** The floor texture's rectangle: the polygon's bounds plus a margin (metres). */
export function floorRect(poly, margin = 1.5) {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const p of poly) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    z0 = Math.min(z0, p.z);
    z1 = Math.max(z1, p.z);
  }
  return { x0: x0 - margin, z0: z0 - margin, x1: x1 + margin, z1: z1 + margin };
}

/** World (x, z) -> floor texture uv for a floorRect (canvas top = the far side; a CanvasTexture's v runs bottom-up). */
export const floorUv = (rect, x, z) => [(x - rect.x0) / (rect.x1 - rect.x0), 1 - (z - rect.z0) / (rect.z1 - rect.z0)];

/** Evenly spaced points along a run, `step` m apart, inset `pad` m from both ends (posts on a parapet). */
export function pointsAlong(run, step, pad = 0) {
  const len = Math.hypot(run.x1 - run.x0, run.z1 - run.z0);
  const usable = len - pad * 2;
  if (usable < 0) return [];
  const n = Math.max(1, Math.floor(usable / step) + 1);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : (pad + (usable * i) / (n - 1)) / len;
    pts.push({ x: run.x0 + (run.x1 - run.x0) * t, z: run.z0 + (run.z1 - run.z0) * t, t });
  }
  return pts;
}
