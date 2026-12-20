// Hurtboxes (COMBAT agent): what of an enemy a blow can touch, separate from the circle it walks with (enemy.r, used for movement,
// separation and walls). Every kind's body on the floor is a few circles in the enemy's own frame (a = metres along its facing,
// c = metres across it, + = its left; the left of a facing (fx, fz) is (fz, -fx)), measured from the painted stand-ins
// (render/actors/designs.js) posed in the game: the mesh vertices from 0.2 to 2.6 m above the floor, projected onto it, in the
// idle / walk / wind-up poses (docs/eternal-wars/combat-events.md "Hurtboxes" has the footprints). The brute's round shield is a
// flat bar seen from above, held ahead and to its left; its mace arm reaches ahead on its right.
//
// The blow shapes (exact tests, no centre-only shortcuts):
//   sector  (the arcs of a swing)      a circle meets it when it overlaps the wedge out to `range`: inside the angle (the tolerance grows
//                                      by asin(r / d) for a body of radius r at distance d) or within r of either edge of the wedge
//   rect    (thrusts, chops)           a circle meets it when its centre is within r of the box [a0, a1] x [-w/2, w/2] along the facing
//   circle  (slams, bursts, zones)     a circle meets it when the centres are within the two radii
// Each test also gives the CONTACT point: where the shape first touches the body (the side of the body toward the blow, or the edge
// of the shape when only the rim of the body is reached). Hit sparks go there, so a blow lands where it looks like it lands.
// Pure and allocation-free (the caller passes `out`).

/** Per enemy kind: the body parts. part: { a, c, r, name: 'body'|'shield'|'arm'|'blades' }. */
export const HURTBOX = Object.freeze({
  spear: Object.freeze([Object.freeze({ a: 0.05, c: 0, r: 0.46, name: 'body' })]),
  dancer: Object.freeze([Object.freeze({ a: 0.02, c: 0, r: 0.46, name: 'body' })]),
  brute: Object.freeze([
    Object.freeze({ a: 0.08, c: 0, r: 0.72, name: 'body' }),
    Object.freeze({ a: 0.82, c: 0.18, r: 0.26, name: 'shield' }),
    Object.freeze({ a: 0.82, c: 0.62, r: 0.28, name: 'shield' }),
    Object.freeze({ a: 0.72, c: -0.62, r: 0.28, name: 'arm' }),
  ]),
  dummy: Object.freeze([Object.freeze({ a: 0, c: 0, r: 0.5, name: 'body' })]),
});

const fallback = new Map();
/** The parts of an enemy (its kind's hurtbox, else one body circle of its movement radius). */
export function partsOf(e) {
  const hb = HURTBOX[e.kind];
  if (hb) return hb;
  const r = e.r || 0.45;
  let f = fallback.get(r);
  if (!f) {
    f = Object.freeze([Object.freeze({ a: 0, c: 0, r, name: 'body' })]);
    fallback.set(r, f);
  }
  return f;
}

/** The farthest any part reaches from the enemy's centre (for broad-phase checks: range tests, aim assist). */
export function reachOf(e) {
  const parts = partsOf(e);
  let m = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const d = Math.sqrt(p.a * p.a + p.c * p.c) + p.r;
    if (d > m) m = d;
  }
  return m;
}

/** World position of a part of enemy e -> out {x, z}. */
export function partAt(e, part, out) {
  out.x = e.x + e.fx * part.a + e.fz * part.c;
  out.z = e.z + e.fz * part.a - e.fx * part.c;
  return out;
}

// ------------------------------------------------------------------------------------------------ shape vs circle (exact)

/**
 * A sector (origin ox, oz; unit facing fx, fz; radius R; half-angle h, 0..PI) against a circle (cx, cz, r).
 * Returns the distance from the circle's centre to the sector (<= r: they meet; 0 inside) and writes the contact point into out.
 */
export function sectorCircle(ox, oz, fx, fz, R, h, cx, cz, r, out) {
  const dx = cx - ox;
  const dz = cz - oz;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < 1e-9) {
    out.x = ox;
    out.z = oz;
    return 0;
  }
  const cos = (dx * fx + dz * fz) / d;
  const ang = Math.acos(cos > 1 ? 1 : cos < -1 ? -1 : cos);
  if (ang <= h) {
    // inside the angle: the distance is past the rim, else 0 (inside)
    if (d <= R) {
      // contact: the side of the body facing the blow (pulled in by its radius, never behind the origin)
      const k = Math.max(0, d - r * 0.8) / d;
      out.x = ox + dx * k;
      out.z = oz + dz * k;
      return 0;
    }
    out.x = ox + (dx / d) * R;
    out.z = oz + (dz / d) * R;
    return d - R;
  }
  if (h >= Math.PI - 1e-9) {
    // a full circle
    out.x = ox + (dx / d) * Math.min(d, R);
    out.z = oz + (dz / d) * Math.min(d, R);
    return Math.max(0, d - R);
  }
  // outside the angle: the nearer edge segment (origin -> R along the edge direction on the body's side)
  const side = dx * -fz + dz * fx >= 0 ? 1 : -1; // which edge: the one turned toward the body
  const ch = Math.cos(h);
  const sh = Math.sin(h) * side;
  // the edge direction: the facing turned by h toward the body (rotation in the x-z plane: (x, z) -> (x cos - z sin, x sin + z cos))
  const ex = fx * ch - fz * sh;
  const ez = fx * sh + fz * ch;
  let t = dx * ex + dz * ez;
  if (t < 0) t = 0;
  else if (t > R) t = R;
  const qx = ox + ex * t;
  const qz = oz + ez * t;
  out.x = qx;
  out.z = qz;
  return Math.sqrt((cx - qx) * (cx - qx) + (cz - qz) * (cz - qz));
}

/**
 * A rectangle along the facing (origin ox, oz; unit facing fx, fz; from a0 to a1 metres ahead; full width w) against a circle (cx, cz, r).
 * Returns the distance from the circle's centre to the box (0 inside) and writes the contact point into out.
 */
export function rectCircle(ox, oz, fx, fz, a0, a1, w, cx, cz, r, out) {
  const dx = cx - ox;
  const dz = cz - oz;
  const along = dx * fx + dz * fz;
  const across = dx * -fz + dz * fx;
  const hw = w / 2;
  const ca = along < a0 ? a0 : along > a1 ? a1 : along;
  const cc = across < -hw ? -hw : across > hw ? hw : across;
  const inside = ca === along && cc === across;
  // contact: the box's point nearest the body; inside it, the body's near side (toward the origin along the facing)
  const ka = inside ? Math.max(a0, along - r * 0.8) : ca;
  out.x = ox + fx * ka - fz * cc;
  out.z = oz + fz * ka + fx * cc;
  if (inside) return 0;
  const ea = along - ca;
  const ec = across - cc;
  return Math.sqrt(ea * ea + ec * ec);
}

/** A circle (ox, oz, R) against a circle (cx, cz, r): the distance from (cx, cz) to the disc (0 inside); the contact into out. */
export function circleCircle(ox, oz, R, cx, cz, r, out) {
  const dx = cx - ox;
  const dz = cz - oz;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d <= R) {
    const k = d > 1e-9 ? Math.max(0, d - r * 0.8) / d : 0;
    out.x = ox + dx * k;
    out.z = oz + dz * k;
    return 0;
  }
  out.x = ox + (dx / d) * R;
  out.z = oz + (dz / d) * R;
  return d - R;
}

// ------------------------------------------------------------------------------------------------ a blow shape vs an enemy's hurtbox

/**
 * A blow shape: { kind: 'sector'|'rect'|'circle', x, z (origin / centre), fx, fz (unit facing), range (sector radius / rect far end),
 * near (rect near end, default 0), half (sector half-angle), w (rect full width), r (circle radius), pad (extra reach for every part,
 * e.g. the half body of the prince for a blade that cannot miss a body pressed against him) }.
 */
export function makeShape() {
  return { kind: 'sector', x: 0, z: 0, fx: 0, fz: 1, range: 0, near: 0, half: 0, w: 0, r: 0, pad: 0 };
}

const P = { x: 0, z: 0 };
const Q = { x: 0, z: 0 };

/** Distance from one part (world centre cx, cz, radius r) to the shape; contact into out. */
function shapePart(s, cx, cz, r, out) {
  switch (s.kind) {
    case 'rect':
      return rectCircle(s.x, s.z, s.fx, s.fz, s.near || 0, s.range, s.w, cx, cz, r, out);
    case 'circle':
      return circleCircle(s.x, s.z, s.r, cx, cz, r, out);
    default:
      return sectorCircle(s.x, s.z, s.fx, s.fz, s.range, s.half, cx, cz, r, out);
  }
}

/**
 * Does the blow shape s touch enemy e's hurtbox? Returns the part touched first (the one the shape reaches deepest), or null.
 * out (optional) gets { x, z } the contact point and `part` its name.
 */
export function shapeHits(s, e, out = null) {
  const parts = partsOf(e);
  let best = null;
  let bestSlack = 0;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    partAt(e, part, P);
    // the prince's own body: a part pressed against him is always reached (pad = half his radius for blades)
    if (s.pad > 0) {
      const ddx = P.x - s.x;
      const ddz = P.z - s.z;
      const lim = part.r + s.pad;
      if (ddx * ddx + ddz * ddz <= lim * lim) {
        const slack = lim;
        if (!best || slack > bestSlack) {
          best = part;
          bestSlack = slack;
          if (out) {
            const dd = Math.sqrt(ddx * ddx + ddz * ddz);
            const k = dd > 1e-9 ? Math.max(0, dd - part.r * 0.8) / dd : 0;
            out.x = s.x + ddx * k;
            out.z = s.z + ddz * k;
            out.part = part.name;
          }
        }
        continue;
      }
    }
    const dist = shapePart(s, P.x, P.z, part.r, Q);
    if (dist > part.r) continue;
    const slack = part.r - dist;
    if (!best || slack > bestSlack) {
      best = part;
      bestSlack = slack;
      if (out) {
        out.x = Q.x;
        out.z = Q.z;
        out.part = part.name;
      }
    }
  }
  return best;
}

/** Does a circle (a projectile, a zone, a burst) at (x, z) with radius r touch enemy e's hurtbox? Contact into out. */
export function circleHits(x, z, r, e, out = null) {
  const parts = partsOf(e);
  let hit = null;
  let bestD = Infinity;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    partAt(e, part, P);
    const dx = P.x - x;
    const dz = P.z - z;
    const R = r + part.r;
    const dd = dx * dx + dz * dz;
    if (dd > R * R) continue;
    const d = Math.sqrt(dd);
    if (d - part.r < bestD) {
      bestD = d - part.r;
      hit = part;
      if (out) {
        // the point of the part's rim nearest the circle's centre (or the centre itself when inside the part)
        const k = d > part.r ? (d - part.r) / d : 0;
        out.x = x + dx * k;
        out.z = z + dz * k;
        out.part = part.name;
      }
    }
  }
  return hit;
}

/**
 * The angular test the aim assist uses: from (ox, oz) facing (fx, fz), is any part of e inside the cone of cosine `cos` (the tolerance
 * grows by asin(r / d) per part) and within `range` of its rim? Returns the score of the best part (lower = better) or Infinity.
 */
export function coneScore(ox, oz, fx, fz, cos, range, e) {
  const parts = partsOf(e);
  const half = Math.acos(cos > 1 ? 1 : cos < -1 ? -1 : cos);
  let best = Infinity;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    partAt(e, part, P);
    const dx = P.x - ox;
    const dz = P.z - oz;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d - part.r > range) continue;
    let ang = 0;
    if (d > part.r) {
      const c = (dx * fx + dz * fz) / d;
      ang = Math.acos(c > 1 ? 1 : c < -1 ? -1 : c) - Math.asin(Math.min(1, part.r / d));
      if (ang < 0) ang = 0;
    }
    if (ang > half) continue;
    // nearer and straighter ahead wins: the angle counts as much as ~2 m of distance at the cone's edge
    const score = Math.max(0, d - part.r) + (ang / Math.max(0.05, half)) * 2;
    if (score < best) best = score;
  }
  return best;
}
