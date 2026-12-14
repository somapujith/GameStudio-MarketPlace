// The weights of a person's animation layers, as plain data (node-safe, unit-tested): which clip is on top and how far each fade has got.
//
// Every full-body clip a person plays (the base: idle / walk ...; a one-shot gesture: nod, wave ...) is an entry with a weight; the weights always sum to 1,
// so three.js's mixer never fills a gap with the bind pose (a sum < 1 pulls every bone towards the T-pose: the "pop" of a naive cross-fade). The entry being
// faded in rises at 1 / fade per second, everything else shares what is left in proportion to what it had: a fade that is interrupted by another simply
// continues from where it is, with no jump. A fade is never shorter than MIN_FADE.
export const MIN_FADE = 0.25;
const EPS = 1e-4;

/** A blend state: { top, rate, list: [{ key, w }] } (one entry per clip that has any weight). */
export function createBlend() {
  return { top: null, rate: 4, list: [] };
}

/** Make `key` the top layer, reached over `fade` seconds (>= MIN_FADE). A key that is already on top keeps its fade. */
export function blendTo(b, key, fade = MIN_FADE) {
  if (key == null) return b;
  const f = Math.max(MIN_FADE, Number(fade) || 0);
  if (b.top === key) return b;
  b.top = key;
  b.rate = 1 / f;
  if (!b.list.some((e) => e.key === key)) b.list.push({ key, w: b.list.length ? 0 : 1 });
  return b;
}

/** Advance the fades by dt seconds. Entries that reach weight 0 are dropped. Returns the state. */
export function stepBlend(b, dt) {
  const L = b.list;
  if (!L.length) return b;
  const top = L.find((e) => e.key === b.top) || L[L.length - 1];
  const before = top.w;
  top.w = Math.min(1, top.w + Math.max(0, dt) * b.rate);
  // the others share 1 - top.w in proportion to their weights
  const rest = 1 - before;
  const left = 1 - top.w;
  for (const e of L) {
    if (e === top) continue;
    e.w = rest > EPS ? (e.w / rest) * left : 0;
  }
  for (let i = L.length - 1; i >= 0; i--) if (L[i] !== top && L[i].w <= EPS) L.splice(i, 1);
  if (L.length === 1) L[0].w = 1;
  return b;
}

/** The weight of `key` now (0 when it has none). */
export const weightOf = (b, key) => b.list.find((e) => e.key === key)?.w ?? 0;

/** Sum of the weights (1 whenever anything plays: a test invariant). */
export const totalWeight = (b) => b.list.reduce((s, e) => s + e.w, 0);

// ---------------------------------------------------------------------------------------------------------------------------------
// locomotion: which walk clip and how fast
/** Below this ground speed (m/s) a person stands (the base idle plays, no walk cycle). */
export const STAND_SPEED = 0.12;
const LOCO = ['walk_slow', 'walk', 'walk_fast', 'run'];

/**
 * The walk clip for a ground speed and its time scale, so the feet travel exactly as fast as the body: timeScale = speed / clip.speed (the clip's own
 * ground speed, measured by the asset stream). `clips` = { name: { speed } } (the manifest's clip table or the loaded clips' userData). The clip whose own
 * speed is nearest wins, with a little hysteresis towards `current` (no flip-flop at a boundary), clamped to a 0.35 .. 1.6 time scale (the brain's speed ramps from rest: a
 * floor any higher would slide the feet in the first and last steps).
 * Returns { name, timeScale } or null when standing (or when no walk clip is known).
 */
export function pickLocomotion(speed, clips, current = null) {
  const v = Math.abs(Number(speed) || 0);
  if (v < STAND_SPEED) return null;
  let best = null;
  let bestD = Infinity;
  for (const name of LOCO) {
    const s = Number(clips?.[name]?.speed) || 0;
    if (!(s > 0)) continue;
    let d = Math.abs(Math.log(v / s));
    if (name === current) d -= 0.12; // keep the clip we have unless another fits clearly better
    if (d < bestD) {
      bestD = d;
      best = { name, speed: s };
    }
  }
  if (!best) return null;
  return { name: best.name, timeScale: Math.min(1.6, Math.max(0.35, v / best.speed)) };
}

/** Phase-matched start time for a new walk clip (feet in step across a walk -> walk_fast switch): the old clip's normalised phase on the new one's length. */
export const matchPhase = (oldTime, oldDur, newDur) => (oldDur > 0 && newDur > 0 ? ((((oldTime / oldDur) % 1) + 1) % 1) * newDur : 0);
