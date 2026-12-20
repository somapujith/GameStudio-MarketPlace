// The painted surfaces' layout (WORLD agent): pure maths, no three, unit-tested (layout.test.js). arena/surfaces.js turns it into meshes.
//   tileGrid       where the floor's tile grid starts (the first full tiles begin just inside the border band)
//   bandStrips     the ornamental border band along the floor polygon's edges (mitred trapezoids, u along the edge centred on its middle)
//   bandCorners    the rosettes that cover the mitres
//   panelSpots     whole tiles of the grid replaced by inset ornamental panels (mirror pairs, clear of everything)
//   medallionSpot  the big mandala inset of a room (its centre, shrunk until it is clear)
//   scatterDecals  seeded cracks / rubble / moss / scorch / ink / petals / broken tiles / pebbles, each kind where it belongs
//   lavaStrip / lavaRect   the triangles of a molten channel with `bank` = metres to the nearest bank (for the hard bright edge)
//   cliffSkirt     the rock face under a platform's rim: a vertical course, then tapering and jagged as it falls into the abyss
import { centroid, insideConvex, offsetPolygon } from './geometry.js';

/** Decal kinds, in the atlas order (4 x 2 cells: decals.webp). */
export const DECALS = Object.freeze(['cracks', 'rubble', 'moss', 'scorch', 'ink', 'petals', 'tiles', 'pebbles']);

/** The tile grid's origin: the floor's min corner moved in by the band, so the first whole tiles start where the band ends. */
export function tileGrid(poly, size, band = 0) {
  let x0 = Infinity;
  let z0 = Infinity;
  for (const p of poly) {
    x0 = Math.min(x0, p.x);
    z0 = Math.min(z0, p.z);
  }
  return { size, origin: [x0 + band, z0 + band] };
}

/** Which tile a point lies in (the grid of tileGrid). */
export const tileOf = (grid, x, z) => [Math.floor((x - grid.origin[0]) / grid.size), Math.floor((z - grid.origin[1]) / grid.size)];

/**
 * The border band along every edge of a convex polygon: [{ a, b (outer corners), ia, ib (inner corners), ua, ub, uia, uib (u in metres along
 * the edge, 0 at its middle), len, nx, nz (outward normal) }]. v runs 0 at the outer edge to 1 at the inner one.
 */
export function bandStrips(poly, width) {
  if (!poly || poly.length < 3) return [];
  const inner = offsetPolygon(poly, -width);
  const c = centroid(poly);
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    const a = poly[i];
    const b = poly[j];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const ux = dx / len;
    const uz = dz / len;
    let nx = uz;
    let nz = -ux;
    if (((a.x + b.x) / 2 - c.x) * nx + ((a.z + b.z) / 2 - c.z) * nz < 0) {
      nx = -nx;
      nz = -nz;
    }
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    const u = (p) => (p.x - mx) * ux + (p.z - mz) * uz;
    out.push({ a, b, ia: inner[i], ib: inner[j], ua: u(a), ub: u(b), uia: u(inner[i]), uib: u(inner[j]), len, nx, nz });
  }
  return out;
}

/** A rosette at each corner of the band, half the band in from the corner along its bisector: [{ x, z, size }]. */
export function bandCorners(poly, width, scale = 1.5) {
  if (!poly || poly.length < 3) return [];
  return offsetPolygon(poly, -width / 2).map((p) => ({ x: p.x, z: p.z, size: width * scale }));
}

/** Is a circle (x, z, r) clear of the chamber's obstacles, hazards, exits, stations and entry (each with its own margin)? */
export function clearOf(ch, x, z, r, { obstacle = 0.3, hazard = 0.35, exit = 2.4, station = 0.4, entry = 1.2 } = {}) {
  for (const o of ch.obstacles || []) if (Math.hypot(o.x - x, o.z - z) < r + (o.r || 0.6) + obstacle) return false;
  for (const h of ch.hazards || []) {
    const dx = Math.max(h.x0 - x, 0, x - h.x1);
    const dz = Math.max(h.z0 - z, 0, z - h.z1);
    if (Math.hypot(dx, dz) < r + hazard) return false;
  }
  for (const e of ch.exits || []) if (Math.hypot(e.x - x, e.z - z) < r + exit) return false;
  for (const s of ch.stations || []) if (Math.hypot(s.x - x, s.z - z) < r + (s.r || 1) + station) return false;
  if (ch.entry && Math.hypot(ch.entry.x - x, ch.entry.z - z) < r + entry) return false;
  return true;
}

/** The big mandala inset: centred on the floor (or `at`), radius shrunk (down to minR) until it is clear; null when nothing fits. */
export function medallionSpot(ch, { r = 3, minR = 1.6, at = null, inset = 1, ignore = [] } = {}) {
  const c = at || centroid(ch.floor);
  const inner = offsetPolygon(ch.floor, -inset);
  const probe = { ...ch, stations: (ch.stations || []).filter((s) => !ignore.includes(s.id)), entry: null };
  for (let rr = r; rr >= minR - 1e-6; rr -= 0.2) {
    const ring = [0, 1, 2, 3, 4, 5, 6, 7].every((k) => insideConvex(inner, c.x + Math.cos((k * Math.PI) / 4) * rr, c.z + Math.sin((k * Math.PI) / 4) * rr));
    if (ring && clearOf(probe, c.x, c.z, rr, { obstacle: 0.1, hazard: 0.2, exit: 1.5, station: 0.1 })) return { x: c.x, z: c.z, r: +rr.toFixed(2) };
  }
  return null;
}

/**
 * Whole tiles turned into inset ornamental panels: up to `count`, in mirror pairs about the room's centre (left/right), each fully inside the
 * floor (clear of the band) and clear of everything else and of the medallion. Returns [{ x, z (tile centre), size }].
 */
export function panelSpots(ch, grid, { count = 4, band = 1, medallion = null, rnd = Math.random } = {}) {
  const inner = offsetPolygon(ch.floor, -(band + 0.15));
  const c = centroid(ch.floor);
  const s = grid.size;
  const [ci, cj] = tileOf(grid, c.x, c.z);
  const cand = [];
  for (let dj = -6; dj <= 6; dj++) {
    for (let di = 1; di <= 8; di++) {
      for (const sgn of [-1, 1]) {
        const i = ci + sgn * di;
        const j = cj + dj;
        const x = grid.origin[0] + (i + 0.5) * s;
        const z = grid.origin[1] + (j + 0.5) * s;
        const inside = [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => insideConvex(inner, x + (a * s) / 2, z + (b * s) / 2));
        if (!inside) continue;
        if (!clearOf(ch, x, z, s * 0.72, { exit: 2.2, entry: 0.8 })) continue;
        if (medallion && Math.hypot(medallion.x - x, medallion.z - z) < medallion.r + s * 0.75) continue;
        cand.push({ x, z, di, dj, sgn });
      }
    }
  }
  const pairs = [];
  for (const p of cand) {
    if (p.sgn !== -1) continue;
    const q = cand.find((o) => o.sgn === 1 && o.di === p.di && o.dj === p.dj);
    if (q) pairs.push([p, q, Math.abs(p.di - 3) + Math.abs(p.dj) * 0.7 + rnd() * 1.5]);
  }
  pairs.sort((a, b) => a[2] - b[2]);
  const out = [];
  for (const [p, q] of pairs) {
    if (out.length + 2 > count) break;
    if (out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < s * 2.5)) continue;
    out.push({ x: p.x, z: p.z, size: s }, { x: q.x, z: q.z, size: s });
  }
  return out;
}

/**
 * Seeded floor decals. For each kind a weight and where it likes to be: near the walls (rubble, moss, pebbles, broken tiles), by fire (scorch,
 * petals at shrines / braziers / the throne), anywhere (cracks, ink). Points stay inside the floor, off the obstacles, hazards, exits, the
 * entry and the medallion, `spacing` apart. Returns [{ x, z, kind (index into DECALS), size (m), rot, tone }].
 */
export function scatterDecals(ch, { count = 14, rnd = Math.random, band = 1, medallion = null, realm = 'paataala', spacing = 2.1, avoid = [] } = {}) {
  const poly = ch.floor;
  if (!poly || poly.length < 3 || count <= 0) return [];
  const inner = offsetPolygon(poly, -(band * 0.55));
  const deep = offsetPolygon(poly, -(band + 2.2));
  // [kind, weight, size range (m), placement]
  const table =
    realm === 'hall'
      ? [[0, 2, [1.4, 2.0], 'any'], [4, 1.2, [1.0, 1.5], 'any'], [5, 2.5, [1.1, 1.6], 'fire'], [7, 1, [0.9, 1.3], 'wall'], [6, 0.8, [1.2, 1.6], 'wall']]
      : [[0, 3, [1.6, 2.4], 'any'], [1, 1.5, [1.1, 1.6], 'wall'], [2, 1.4, [1.2, 1.9], 'wall'], [3, 1.2, [1.4, 2.0], 'fire'], [4, 0.8, [1.0, 1.5], 'any'], [5, 1, [1.0, 1.4], 'fire'], [6, 2, [1.4, 2.0], 'any'], [7, 1.6, [1.0, 1.4], 'wall']];
  const fires = [...(ch.obstacles || []).filter((o) => o.kind === 'brazier' || o.kind === 'shrine'), ...(ch.stations || []).filter((s) => ['shrine', 'throne', 'pool'].includes(s.id))];
  const total = table.reduce((a, t) => a + t[1], 0);
  const pickKind = () => {
    let r = rnd() * total;
    for (const t of table) if ((r -= t[1]) <= 0) return t;
    return table[0];
  };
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
  const out = [];
  let tries = 0;
  while (out.length < count && tries++ < count * 60) {
    const t = pickKind();
    const size = t[2][0] + rnd() * (t[2][1] - t[2][0]);
    let x;
    let z;
    if (t[3] === 'fire' && fires.length && rnd() < 0.8) {
      const f = fires[Math.floor(rnd() * fires.length)];
      const a = rnd() * Math.PI * 2;
      const d = (f.r || 0.8) + 0.6 + rnd() * 1.4;
      x = f.x + Math.cos(a) * d;
      z = f.z + Math.sin(a) * d;
    } else {
      x = x0 + rnd() * (x1 - x0);
      z = z0 + rnd() * (z1 - z0);
    }
    if (!insideConvex(inner, x, z)) continue;
    if (t[3] === 'wall' && insideConvex(deep, x, z)) continue;
    if (!clearOf(ch, x, z, size * 0.35, { obstacle: 0.05, hazard: 0.2, exit: 1.6, station: 0.0, entry: 0.6 })) continue;
    if (medallion && Math.hypot(medallion.x - x, medallion.z - z) < medallion.r + size * 0.3) continue;
    if (avoid.some((a) => Math.abs(a.x - x) < (a.size + size) * 0.5 && Math.abs(a.z - z) < (a.size + size) * 0.5)) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.z - z) < Math.max(spacing, (o.size + size) * 0.45))) continue;
    out.push({ x, z, kind: t[0], size: +size.toFixed(3), rot: rnd() * Math.PI * 2, tone: 0.85 + rnd() * 0.25 });
  }
  return out;
}

/**
 * A molten channel along a polyline: three vertices across (bank, middle, bank) so `bank` (metres to the nearest bank) interpolates exactly.
 * Returns { positions (xyz), uvs (across 0..1, along m), banks, indices } (triangles facing up).
 */
export function lavaStrip(points, width, y = 0) {
  const n = points.length;
  const positions = [];
  const uvs = [];
  const banks = [];
  const indices = [];
  let along = 0;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n - 1, i + 1)];
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    if (i > 0) along += Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z);
    const px = -dz * (width / 2);
    const pz = dx * (width / 2);
    positions.push(p.x + px, y, p.z + pz, p.x, y, p.z, p.x - px, y, p.z - pz);
    uvs.push(0, along, 0.5, along, 1, along);
    banks.push(0, width / 2, 0);
    if (i < n - 1) {
      const k = i * 3;
      indices.push(k, k + 3, k + 1, k + 1, k + 3, k + 4, k + 1, k + 4, k + 2, k + 2, k + 4, k + 5);
    }
  }
  return { positions, uvs, banks, indices };
}

/**
 * A molten pool in an axis-aligned rect (a hazard): an outer ring at bank 0 and an inner rect inset by half the short side (the rect's
 * straight skeleton), so `bank` is exactly the distance to the nearest side. uv: across the short side 0..1, along the long side in metres.
 */
export function lavaRect(x0, z0, x1, z1, y = 0) {
  const w = x1 - x0;
  const d = z1 - z0;
  const h = Math.min(w, d) / 2;
  const long = w >= d;
  const o = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const i = [[x0 + h, z0 + h], [x1 - h, z0 + h], [x1 - h, z1 - h], [x0 + h, z1 - h]];
  const positions = [];
  const uvs = [];
  const banks = [];
  const uvOf = (x, z) => (long ? [(z - z0) / d, x - x0] : [(x - x0) / w, z - z0]);
  for (const [x, z] of o) {
    positions.push(x, y, z);
    uvs.push(...uvOf(x, z));
    banks.push(0);
  }
  for (const [x, z] of i) {
    positions.push(x, y, z);
    uvs.push(...uvOf(x, z));
    banks.push(h);
  }
  const indices = [];
  for (let k = 0; k < 4; k++) {
    const a = k;
    const b = (k + 1) % 4;
    indices.push(a, 4 + a, b, b, 4 + a, 4 + b);
  }
  indices.push(4, 7, 5, 5, 7, 6);
  return { positions, uvs, banks, indices };
}

/**
 * The rock face under a platform: rings of vertices around `poly` (convex, any winding) going down from y = top: a straight course of `course`
 * m, then `depth` more m tapering inward by `taper` (share of the distance to the centre), every vertex pushed out / in by a seeded jag.
 * u = metres around the perimeter / tileU, v = metres down / tileV. Returns { positions, uvs, indices } (faces outward).
 */
export function cliffSkirt(poly, { top = 0, course = 1.2, depth = 9, taper = 0.35, rings = 6, seg = 1.4, jag = 0.35, tileU = 5, tileV = 5, rnd = Math.random } = {}) {
  if (!poly || poly.length < 3) return { positions: [], uvs: [], indices: [] };
  const pts = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / seg));
    for (let k = 0; k < n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  pts.push({ ...pts[0] });
  const c = centroid(poly);
  const us = [0];
  for (let i = 1; i < pts.length; i++) us.push(us[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const ys = [top, top - course];
  for (let r = 1; r <= rings; r++) ys.push(top - course - (depth * r) / rings);
  const cols = pts.length;
  const jags = ys.map((_, r) => {
    const row = pts.slice(0, -1).map(() => (r < 2 ? 0 : (rnd() - 0.5) * 2 * jag * (0.4 + r / ys.length)));
    row.push(row[0]);
    return row;
  });
  const positions = [];
  const uvs = [];
  ys.forEach((y, r) => {
    const sink = r < 2 ? 0 : (top - course - y) / depth;
    const k = 1 - taper * sink * sink;
    pts.forEach((p, i) => {
      const dx = p.x - c.x;
      const dz = p.z - c.z;
      const l = Math.hypot(dx, dz) || 1;
      positions.push(c.x + dx * k + (dx / l) * jags[r][i], y, c.z + dz * k + (dz / l) * jags[r][i]);
      uvs.push(us[i] / tileU, (top - y) / tileV);
    });
  });
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area += a.x * b.z - b.x * a.z;
  }
  const ccw = area > 0;
  const indices = [];
  for (let r = 0; r < ys.length - 1; r++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = r * cols + i;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      if (ccw) indices.push(a, b, d, b, e, d);
      else indices.push(a, d, b, b, d, e);
    }
  }
  return { positions, uvs, indices };
}
