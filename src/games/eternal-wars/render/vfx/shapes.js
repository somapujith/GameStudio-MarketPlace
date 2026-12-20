// Eternal Wars (ACTORS / vfx): flat floor shapes written into preallocated triangle buffers (PURE, no three).
// Coordinates are LOCAL to the shape: x right, z forward along its facing (the mesh is then turned by rotYFor(fx, fz) and placed),
// written as (x, 0, z) triples, non-indexed triangles. Each writer returns the number of VERTICES written.

export const SEGS = 40;
/** Floats a buffer needs for the biggest shape we write (an arc band of SEGS quads + the end caps). */
export const SHAPE_FLOATS = (SEGS * 6 + 24) * 3;

function tri(out, o, ax, az, bx, bz, cx, cz) {
  out[o] = ax; out[o + 1] = 0; out[o + 2] = az;
  out[o + 3] = bx; out[o + 4] = 0; out[o + 5] = bz;
  out[o + 6] = cx; out[o + 7] = 0; out[o + 8] = cz;
  return o + 9;
}

/** A band between radii r0 and r1 over angles a0..a1 (radians, 0 = forward +z, positive toward +x). */
export function writeBand(out, r0, r1, a0, a1, segs = SEGS) {
  let o = 0;
  for (let i = 0; i < segs; i++) {
    const t0 = a0 + ((a1 - a0) * i) / segs;
    const t1 = a0 + ((a1 - a0) * (i + 1)) / segs;
    const s0 = Math.sin(t0);
    const c0 = Math.cos(t0);
    const s1 = Math.sin(t1);
    const c1 = Math.cos(t1);
    o = tri(out, o, s0 * r0, c0 * r0, s0 * r1, c0 * r1, s1 * r1, c1 * r1);
    o = tri(out, o, s0 * r0, c0 * r0, s1 * r1, c1 * r1, s1 * r0, c1 * r0);
  }
  return o / 3;
}

/** A filled sector (a disc when the span is 2*PI). */
export function writeSector(out, r, a0, a1, segs = SEGS) {
  let o = 0;
  for (let i = 0; i < segs; i++) {
    const t0 = a0 + ((a1 - a0) * i) / segs;
    const t1 = a0 + ((a1 - a0) * (i + 1)) / segs;
    o = tri(out, o, 0, 0, Math.sin(t0) * r, Math.cos(t0) * r, Math.sin(t1) * r, Math.cos(t1) * r);
  }
  return o / 3;
}

/** An axis-aligned rectangle x0..x1, z0..z1. */
export function writeRect(out, x0, z0, x1, z1, o = 0) {
  o = tri(out, o, x0, z0, x1, z0, x1, z1);
  o = tri(out, o, x0, z0, x1, z1, x0, z1);
  return o / 3;
}

/** A rectangular frame of thickness e around x0..x1, z0..z1. */
export function writeFrame(out, x0, z0, x1, z1, e) {
  let n = 0;
  n = writeRect(out, x0, z0, x1, z0 + e, 0);
  n = writeRect(out, x0, z1 - e, x1, z1, n * 3);
  n = writeRect(out, x0, z0 + e, x0 + e, z1 - e, n * 3);
  n = writeRect(out, x1 - e, z0 + e, x1, z1 - e, n * 3);
  return n;
}

/**
 * A telegraph: { shape: 'circle'|'line'|'cone', r, len, w, t } -> writes the outline into edge and the fill (grown by t, 0..1) into fill.
 * circle: centred on the shape's x, z, radius r. line: from the origin forward len, width w. cone: radius r, full angle w (radians;
 * w > PI means a width in metres was given and it is converted). Returns { edge, fill } vertex counts.
 */
export function writeTelegraph(tg, edge, fill, res = { edge: 0, fill: 0 }) {
  const t = Math.max(0, Math.min(1, tg.t || 0));
  const e = 0.09;
  if (tg.shape === 'line') {
    const len = tg.len || 6;
    const w = (tg.w || 0.8) / 2;
    res.edge = writeFrame(edge, -w, 0, w, len, e);
    res.fill = t > 0 ? writeRect(fill, -w, 0, w, len * t) : 0;
  } else if (tg.shape === 'cone') {
    const r = tg.r || 3;
    const ang = coneAngle(tg);
    res.edge = writeBand(edge, r - e, r, -ang / 2, ang / 2, 24);
    // the two straight sides as thin sectors
    const side = e / r;
    const n1 = writeBand(edge.subarray(res.edge * 3), 0, r, -ang / 2, -ang / 2 + side, 1);
    const n2 = writeBand(edge.subarray((res.edge + n1) * 3), 0, r, ang / 2 - side, ang / 2, 1);
    res.edge += n1 + n2;
    res.fill = t > 0 ? writeSector(fill, r * t, -ang / 2, ang / 2, 24) : 0;
  } else {
    const r = tg.r || 1.5;
    res.edge = writeBand(edge, Math.max(0, r - e), r, 0, Math.PI * 2, SEGS);
    res.fill = t > 0 ? writeSector(fill, r * t, 0, Math.PI * 2, SEGS) : 0;
  }
  return res;
}

export function coneAngle(tg) {
  const w = tg.w || 1.2;
  if (w <= Math.PI * 1.9) return w;
  return 2 * Math.atan2(w / 2, tg.r || 3); // a width in metres at the far edge
}

/** The area covered by a fill buffer of n vertices (tests: the fill grows with t). */
export function fillArea(buf, n) {
  let a = 0;
  for (let i = 0; i < n; i += 3) {
    const ax = buf[i * 3];
    const az = buf[i * 3 + 2];
    const bx = buf[(i + 1) * 3];
    const bz = buf[(i + 1) * 3 + 2];
    const cx = buf[(i + 2) * 3];
    const cz = buf[(i + 2) * 3 + 2];
    a += Math.abs((bx - ax) * (cz - az) - (cx - ax) * (bz - az)) / 2;
  }
  return a;
}

/**
 * The slash ribbon of a swing (local frame, y up): returns the arc for a combo.
 * { a0, a1 (radians, 0 = forward, + toward the model's left = +x), r0, r1, y0, y1 (height at start/end), dur (s), delay (s), vertical }
 */
export function swingArc(combo, heavy) {
  if (combo >= 3 || heavy) return { a0: -2.2, a1: 2.3, r0: 0.45, r1: 2.25, y0: 1.25, y1: 0.55, dur: 0.17, delay: 0.1, heavy: true };
  if (combo === 2) return { a0: 1.65, a1: -1.45, r0: 0.5, r1: 1.85, y0: 1.25, y1: 0.95, dur: 0.12, delay: 0.05, heavy: false };
  return { a0: -1.75, a1: 1.45, r0: 0.5, r1: 1.85, y0: 1.0, y1: 1.15, dur: 0.12, delay: 0.05, heavy: false };
}
