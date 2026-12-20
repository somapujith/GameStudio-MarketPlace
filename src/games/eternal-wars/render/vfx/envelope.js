// Eternal Wars (vfx): the life of one painted shape (PURE, no three). A shape GROWS with an overshoot (back ease-out), HOLDS, then ERODES:
// the dissolve threshold runs 0 -> 1 over the last part of its life, so the paint breaks up from its edges and thin parts inward
// (the shader reads the baked erosion field, render/vfx/atlas-index.js). A white-hot FLASH on birth decays over the first few frames.
// No fades of opacity: a painted shape is either there or eaten away, which is what keeps it reading as paint and not as a glow.
//
// A preset: { grow (s), from (scale at birth, 0..1), over (back-ease overshoot, 0 = none), flash (s), erode (s at the end, or a fraction of
// the life when < 0: -0.4 = the last 40 %), pow (erode curve: > 1 holds longer then goes fast), drift (extra scale gained over the life),
// fadeIn (s of alpha at birth, for persistent decals that should not pop) }.

/** back ease-out: overshoots past 1 by about `s` * 0.1 and settles at exactly 1. */
export function easeOutBack(x, s = 1.70158) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const t = x - 1;
  return 1 + (s + 1) * t * t * t + s * t * t;
}

export const easeOutCubic = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : 1 - (1 - x) ** 3);

/** The presets, by name. Every effect picks one; the index is what the per-instance arrays store. */
export const ENVELOPES = Object.freeze({
  // a strike arc: snaps out in 50 ms, tiny hold, eaten from the tail
  slash: Object.freeze({ grow: 0.05, from: 0.55, over: 2.2, flash: 0.06, erode: -0.62, pow: 1.15, drift: 0.08, fadeIn: 0 }),
  // a hit star: pops huge then is gone
  pop: Object.freeze({ grow: 0.035, from: 0.3, over: 2.6, flash: 0.05, erode: -0.55, pow: 1.0, drift: 0.12, fadeIn: 0 }),
  // a heavier burst: a longer hold
  burst: Object.freeze({ grow: 0.07, from: 0.35, over: 2.0, flash: 0.08, erode: -0.5, pow: 1.3, drift: 0.18, fadeIn: 0 }),
  // a ring / shockwave lying on the floor: grows the whole life
  ring: Object.freeze({ grow: 0.12, from: 0.25, over: 0.6, flash: 0.05, erode: -0.6, pow: 1.0, drift: 0.55, fadeIn: 0 }),
  // smoke and dust: soft swell, no flash, a long erode
  puff: Object.freeze({ grow: 0.12, from: 0.35, over: 1.2, flash: 0, erode: -0.7, pow: 0.9, drift: 0.3, fadeIn: 0 }),
  // a particle (shard, droplet, ember): there at once, eaten at the end
  particle: Object.freeze({ grow: 0.02, from: 0.6, over: 0, flash: 0.03, erode: -0.45, pow: 1.0, drift: 0, fadeIn: 0 }),
  // a floor decal that stays (splat, scorch, crack): spreads, lies there, eaten in the last second
  decal: Object.freeze({ grow: 0.1, from: 0.45, over: 1.4, flash: 0, erode: 1.0, pow: 1.0, drift: 0, fadeIn: 0 }),
  // a projectile or a zone body (driven by its own clock): no overshoot drama
  body: Object.freeze({ grow: 0.08, from: 0.5, over: 1.0, flash: 0.04, erode: 0.18, pow: 1.0, drift: 0, fadeIn: 0 }),
  // the last kill: a big burst with a long held beat
  finale: Object.freeze({ grow: 0.09, from: 0.25, over: 2.4, flash: 0.12, erode: -0.4, pow: 1.4, drift: 0.22, fadeIn: 0 }),
  // a flipbook: the frames do the growing; erode only over the last frame
  flip: Object.freeze({ grow: 0, from: 1, over: 0, flash: 0.04, erode: -0.16, pow: 1.0, drift: 0.05, fadeIn: 0 }),
});
export const ENV_NAMES = Object.freeze(Object.keys(ENVELOPES));
export const ENV_LIST = Object.freeze(ENV_NAMES.map((k) => ENVELOPES[k]));
export const envIndex = (name) => Math.max(0, ENV_NAMES.indexOf(name));

/**
 * Evaluate a preset at age t of a life (seconds). Writes { scale, erode (0..1 dissolve threshold), flash (0..1), alpha } into out.
 * reduced (motion): no overshoot, no flash, gentler growth.
 */
export function envelope(spec, t, life, out, reduced = false) {
  const L = life > 0 ? life : 1e-3;
  const age = t < 0 ? 0 : t;
  // grow
  let scale = 1;
  if (spec.grow > 0 && age < spec.grow) {
    const g = age / spec.grow;
    const k = reduced ? easeOutCubic(g) : easeOutBack(g, spec.over);
    const from = reduced ? Math.max(spec.from, 0.7) : spec.from;
    scale = from + (1 - from) * k;
  }
  if (spec.drift) scale *= 1 + spec.drift * Math.min(1, age / L);
  // erode
  const span = spec.erode < 0 ? -spec.erode * L : Math.min(spec.erode, L);
  const start = L - span;
  let erode = 0;
  if (age >= L) erode = 1;
  else if (span > 0 && age > start) erode = ((age - start) / span) ** (spec.pow || 1);
  // flash
  let flash = 0;
  if (!reduced && spec.flash > 0 && age < spec.flash) {
    const f = 1 - age / spec.flash;
    flash = f * f;
  }
  const alpha = spec.fadeIn > 0 ? Math.min(1, age / spec.fadeIn) : 1;
  out.scale = scale;
  out.erode = erode > 1 ? 1 : erode;
  out.flash = flash;
  out.alpha = alpha;
  return out;
}

/** Which frame of an n-frame flipbook shows at age t of a life (the last frame holds while it erodes). */
export function flipFrame(t, life, n) {
  if (n <= 1 || !(life > 0)) return 0;
  const f = Math.floor((Math.max(0, t) / life) * n);
  return f < 0 ? 0 : f >= n ? n - 1 : f;
}
