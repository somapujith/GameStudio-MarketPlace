// Eternal Wars (vfx): a fixed-capacity structure-of-arrays pool (PURE, no three). One Float32Array per field, allocated once.
// alloc() hands out the next slot; when full it RECYCLES the oldest (by birth order) so a burst never fails and never allocates.
// free(i) swap-removes: the last live slot moves into i (callers iterate i < n and re-test i after a free).

export function createSoA(cap, fields) {
  const p = { cap, n: 0, seq: 0, fields: fields.slice(), born: new Float64Array(cap) };
  for (const f of fields) p[f] = new Float32Array(cap);
  return p;
}

/** The slot of the oldest live entry (lowest birth number), or -1 when empty. */
export function oldest(p) {
  if (p.n === 0) return -1;
  let o = 0;
  for (let k = 1; k < p.n; k++) if (p.born[k] < p.born[o]) o = k;
  return o;
}

/**
 * The oldest live entry (lowest birth number) that still has more than `left` of its life to run (fields `age` and `life`), or -1: the one
 * to start fading next (entries already fading are skipped).
 */
export function oldestLasting(p, left) {
  let o = -1;
  for (let k = 0; k < p.n; k++) if (p.life[k] - p.age[k] > left && (o < 0 || p.born[k] < p.born[o])) o = k;
  return o;
}

/** A new slot (zeroed), or the oldest one recycled when full. */
export function alloc(p) {
  let i = p.n;
  if (i >= p.cap) i = oldest(p);
  else p.n++;
  const fs = p.fields;
  for (let k = 0; k < fs.length; k++) p[fs[k]][i] = 0;
  p.born[i] = ++p.seq;
  return i;
}

/** Remove slot i (the last live slot takes its place). */
export function free(p, i) {
  const last = --p.n;
  if (i !== last) {
    const fs = p.fields;
    for (let k = 0; k < fs.length; k++) {
      const a = p[fs[k]];
      a[i] = a[last];
    }
    p.born[i] = p.born[last];
  }
}

export function clearSoA(p) {
  p.n = 0;
}
