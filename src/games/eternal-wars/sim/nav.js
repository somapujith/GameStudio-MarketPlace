// Navigation (COMBAT agent): a coarse grid over the chamber floor holding the walking distance from every cell to the prince (Dijkstra,
// 8 neighbours, no corner cutting). Pillars and walls are blocked; damaging hazards cost 6x, so paths go around molten gold unless
// there is no other way. Enemies walk straight when the way is clear and follow the field when it is not (no getting stuck behind a
// pillar or across a gold channel). Rebuilt only when the prince changes cell, at most a few times a second. Typed arrays, no allocation
// after loadChamber.
import { floorDistance, segmentHitsCircle } from './geom.js';

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DZ = [0, 0, 1, -1, 1, -1, 1, -1];
const DC = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];
const HAZARD_COST = 6;

export function createNav(cell = 0.5) {
  return { cell, ox: 0, oz: 0, w: 0, h: 0, n: 0, blocked: null, cost: null, dist: null, heapI: null, heapK: null, size: 0, popK: 0, target: -1, ready: false };
}

/** Lay the grid over a chamber. inflate: the body radius the field is built for (cells closer than that to a wall / pillar are blocked). */
export function buildNav(nav, floor, points, obstacles, hazards, inflate = 0.45) {
  nav.ready = false;
  nav.target = -1;
  if (!floor || !Array.isArray(points) || points.length < 3) return nav;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const c = nav.cell;
  nav.ox = minX;
  nav.oz = minZ;
  nav.w = Math.max(1, Math.min(256, Math.ceil((maxX - minX) / c)));
  nav.h = Math.max(1, Math.min(256, Math.ceil((maxZ - minZ) / c)));
  const n = nav.w * nav.h;
  nav.n = n;
  if (!nav.blocked || nav.blocked.length < n) {
    nav.blocked = new Uint8Array(n);
    nav.cost = new Float32Array(n);
    nav.dist = new Float32Array(n);
    nav.heapI = new Int32Array(n * 8 + 8);
    nav.heapK = new Float32Array(n * 8 + 8);
  }
  for (let j = 0; j < nav.h; j++) {
    const z = nav.oz + (j + 0.5) * c;
    for (let i = 0; i < nav.w; i++) {
      const x = nav.ox + (i + 0.5) * c;
      const k = j * nav.w + i;
      let b = floorDistance(floor, x, z) < inflate ? 1 : 0;
      if (!b && obstacles) {
        for (let o = 0; o < obstacles.length; o++) {
          const ob = obstacles[o];
          const dx = x - ob.x;
          const dz = z - ob.z;
          const R = ob.r + inflate;
          if (dx * dx + dz * dz < R * R) {
            b = 1;
            break;
          }
        }
      }
      nav.blocked[k] = b;
      let cost = 1;
      if (hazards) {
        for (let h = 0; h < hazards.length; h++) {
          const hz = hazards[h];
          if (!(hz.dps > 0)) continue;
          const pad = inflate; // a body's width of margin: paths do not graze the corners
          if (x >= hz.minX - pad && x <= hz.maxX + pad && z >= hz.minZ - pad && z <= hz.maxZ + pad) {
            cost = HAZARD_COST;
            break;
          }
        }
      }
      nav.cost[k] = cost;
    }
  }
  nav.ready = true;
  return nav;
}

export function cellOf(nav, x, z) {
  const i = Math.floor((x - nav.ox) / nav.cell);
  const j = Math.floor((z - nav.oz) / nav.cell);
  if (i < 0 || j < 0 || i >= nav.w || j >= nav.h) return -1;
  return j * nav.w + i;
}

function push(nav, i, k) {
  let s = nav.size++;
  const hi = nav.heapI;
  const hk = nav.heapK;
  while (s > 0) {
    const parent = (s - 1) >> 1;
    if (hk[parent] <= k) break;
    hi[s] = hi[parent];
    hk[s] = hk[parent];
    s = parent;
  }
  hi[s] = i;
  hk[s] = k;
}

function pop(nav) {
  const hi = nav.heapI;
  const hk = nav.heapK;
  const top = hi[0];
  nav.popK = hk[0];
  const last = --nav.size;
  if (last > 0) {
    const li = hi[last];
    const lk = hk[last];
    let s = 0;
    for (;;) {
      let c = 2 * s + 1;
      if (c >= last) break;
      if (c + 1 < last && hk[c + 1] < hk[c]) c++;
      if (hk[c] >= lk) break;
      hi[s] = hi[c];
      hk[s] = hk[c];
      s = c;
    }
    hi[s] = li;
    hk[s] = lk;
  }
  return top;
}

/** Can one step from cell (i, j) in direction d (no squeezing diagonally between two blocked cells)? Returns the neighbour or -1. */
function neighbour(nav, i, j, d) {
  const ni = i + DX[d];
  const nj = j + DZ[d];
  if (ni < 0 || nj < 0 || ni >= nav.w || nj >= nav.h) return -1;
  const k = nj * nav.w + ni;
  if (nav.blocked[k]) return -1;
  if (d >= 4 && (nav.blocked[j * nav.w + ni] || nav.blocked[nj * nav.w + i])) return -1;
  return k;
}

/** Recompute the distances to (tx, tz) if it is in a new cell. Returns true if the field changed. */
export function updateNav(nav, tx, tz) {
  if (!nav.ready) return false;
  const start = cellOf(nav, tx, tz);
  if (start < 0 || start === nav.target) return false;
  nav.target = start;
  const dist = nav.dist;
  dist.fill(Infinity, 0, nav.n);
  dist[start] = 0;
  nav.size = 0;
  push(nav, start, 0);
  while (nav.size > 0) {
    const cur = pop(nav);
    const k = nav.popK;
    if (k > dist[cur]) continue;
    const i = cur % nav.w;
    const j = (cur - i) / nav.w;
    for (let d = 0; d < 8; d++) {
      const nb = neighbour(nav, i, j, d);
      if (nb < 0) continue;
      const nd = k + DC[d] * 0.5 * (nav.cost[cur] + nav.cost[nb]);
      if (nd < dist[nb]) {
        dist[nb] = nd;
        push(nav, nb, nd);
      }
    }
  }
  return true;
}

/** The next cell downhill from cell c (or -1 at the target / with no way down). Works from a blocked cell too (a body against a wall). */
function downhill(nav, c) {
  const i = c % nav.w;
  const j = (c - i) / nav.w;
  let best = -1;
  let bestD = nav.dist[c];
  for (let d = 0; d < 8; d++) {
    const ni = i + DX[d];
    const nj = j + DZ[d];
    if (ni < 0 || nj < 0 || ni >= nav.w || nj >= nav.h) continue;
    const k = nj * nav.w + ni;
    if (nav.blocked[k]) continue;
    if (d >= 4 && !nav.blocked[c] && (nav.blocked[j * nav.w + ni] || nav.blocked[nj * nav.w + i])) continue;
    if (nav.dist[k] < bestD) {
      bestD = nav.dist[k];
      best = k;
    }
  }
  return best;
}

/** Unit direction (into out.x, out.z) from (x, z) along the field toward the target. False when there is no field or no way. */
export function navDir(nav, x, z, out) {
  if (!nav.ready || nav.target < 0) return false;
  const c = cellOf(nav, x, z);
  if (c < 0) return false;
  const next = downhill(nav, c);
  if (next < 0) return false;
  const ni = next % nav.w;
  const nj = (next - ni) / nav.w;
  const dx = nav.ox + (ni + 0.5) * nav.cell - x;
  const dz = nav.oz + (nj + 0.5) * nav.cell - z;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l < 1e-6) return false;
  out.x = dx / l;
  out.z = dz / l;
  return true;
}

/**
 * The first waypoint FROM the target toward (x, z) (the reverse of the downhill path from (x, z)): where the prince should head to
 * reach a body at (x, z). Into out.x, out.z (a cell centre). False when there is no path.
 */
export function stepTowardFromTarget(nav, x, z, out, maxSteps = 600) {
  if (!nav.ready || nav.target < 0) return false;
  let c = cellOf(nav, x, z);
  if (c < 0) return false;
  let prev = -1;
  for (let s = 0; s < maxSteps; s++) {
    if (c === nav.target) break;
    const next = downhill(nav, c);
    if (next < 0) return false;
    prev = c;
    c = next;
  }
  if (prev < 0 || c !== nav.target) return false;
  const i = prev % nav.w;
  const j = (prev - i) / nav.w;
  out.x = nav.ox + (i + 0.5) * nav.cell;
  out.z = nav.oz + (j + 0.5) * nav.cell;
  return true;
}

/** Is the straight walk from (x0, z0) to (x1, z1) clear for a body of radius r (no pillar, no damaging hazard on the way)? */
export function clearWalk(obstacles, hazards, x0, z0, x1, z1, r) {
  if (obstacles) {
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      if (segmentHitsCircle(x0, z0, x1, z1, o.x, o.z, o.r + r)) return false;
    }
  }
  if (hazards) {
    for (let i = 0; i < hazards.length; i++) {
      const h = hazards[i];
      if (!(h.dps > 0)) continue;
      // already standing in it (or the target is): no detour helps, walk
      if (x0 >= h.minX && x0 <= h.maxX && z0 >= h.minZ && z0 <= h.maxZ) continue;
      if (x1 >= h.minX && x1 <= h.maxX && z1 >= h.minZ && z1 <= h.maxZ) continue;
      if (segmentHitsRect(x0, z0, x1, z1, h.minX - r * 0.5, h.minZ - r * 0.5, h.maxX + r * 0.5, h.maxZ + r * 0.5)) return false;
    }
  }
  return true;
}

/** Segment vs axis-aligned rect (slab test). */
export function segmentHitsRect(x0, z0, x1, z1, minX, minZ, maxX, maxZ) {
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dz = z1 - z0;
  if (Math.abs(dx) < 1e-9) {
    if (x0 < minX || x0 > maxX) return false;
  } else {
    const a = (minX - x0) / dx;
    const b = (maxX - x0) / dx;
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    if (lo > t0) t0 = lo;
    if (hi < t1) t1 = hi;
    if (t0 > t1) return false;
  }
  if (Math.abs(dz) < 1e-9) {
    if (z0 < minZ || z0 > maxZ) return false;
  } else {
    const a = (minZ - z0) / dz;
    const b = (maxZ - z0) / dz;
    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    if (lo > t0) t0 = lo;
    if (hi < t1) t1 = hi;
    if (t0 > t1) return false;
  }
  return true;
}
