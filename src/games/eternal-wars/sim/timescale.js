// The presentation time-scale (COMBAT / feel): hit-stop dips, the last kill's slow motion, death defiance. PURE (no three, no DOM).
//
// The sim never freezes and never takes a variable step: it always steps a fixed STEP. Slow motion is how OFTEN it steps:
// createTimeScale() turns real (screen) time into whole sim steps through an accumulator, and the renderer interpolates between
// steps with alpha(). Same inputs per sim step -> the same fight, whatever the time-scale did on screen (the sim stays deterministic,
// and every per-sim-second number in tuning.js stays what calibration.test.js measured).
//
// An envelope (all times are SCREEN seconds):  1 for `delay`, eases to `scale` over `in`, holds it for `hold`, eases back to 1 over `out`.
// Several envelopes may run at once (a heavy hit during the last kill's slow motion): the time-scale is the smallest of them.

/**
 * The derived reference timings. Hit-stop is a dip, not a freeze: wait ~20 ms of screen time (the impact frame shows), drop, ease back.
 *   light      a landed light strike, a cast or dash burst landing           0.3 for 20 ms, back over 70 ms
 *   medium     a second-stage blow, a mace swing, a dash-pounce               0.2 for 30 ms, back over 80 ms
 *   heavy      the third strike, the special slam                             0.1 for 40 ms, back over 100 ms
 *   veryHeavy  a fully charged special, the kill of a big foe (brute, boss)   0.01 for 40 ms, back over 80 ms
 *   block      a blow stopped by a shield                                     0.3 for 20 ms, back over 60 ms
 *   hurt       the prince takes a blow (no delay: it lands at once)           0.1 for 50 ms, back over 90 ms
 *   lastKill   the final foe of the final wave: after 0.15 s ease (0.08 s) to 0.35, hold 0.6 s, back over 0.4 s
 *   defiance   death defiance / last stand: a near-freeze for a beat
 */
export const TIMESCALE = Object.freeze({
  light: Object.freeze({ delay: 0.02, in: 0, scale: 0.3, hold: 0.02, out: 0.07 }),
  medium: Object.freeze({ delay: 0.02, in: 0, scale: 0.2, hold: 0.03, out: 0.08 }),
  heavy: Object.freeze({ delay: 0.02, in: 0, scale: 0.1, hold: 0.04, out: 0.1 }),
  veryHeavy: Object.freeze({ delay: 0.02, in: 0, scale: 0.01, hold: 0.04, out: 0.08 }),
  block: Object.freeze({ delay: 0.02, in: 0, scale: 0.3, hold: 0.02, out: 0.06 }),
  hurt: Object.freeze({ delay: 0, in: 0, scale: 0.1, hold: 0.05, out: 0.09 }),
  lastKill: Object.freeze({ delay: 0.15, in: 0.08, scale: 0.35, hold: 0.6, out: 0.4 }),
  defiance: Object.freeze({ delay: 0, in: 0, scale: 0.005, hold: 0.3, out: 0.2 }),
});

/** With reduced motion every dip is half as deep (the beat is still felt; nothing lurches). */
export const REDUCED_DEPTH = 0.5;

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Total screen duration of an envelope (s). */
export const durationOf = (e) => (e.delay || 0) + (e.in || 0) + (e.hold || 0) + (e.out || 0);

/** The time-scale an envelope asks for `t` screen seconds after it was triggered. */
export function envelopeAt(e, t) {
  if (!(t >= 0)) return 1;
  let u = t - (e.delay || 0);
  if (u < 0) return 1;
  const s = e.scale;
  if (u < (e.in || 0)) return 1 + (s - 1) * smooth(u / e.in);
  u -= e.in || 0;
  if (u < (e.hold || 0)) return s;
  u -= e.hold || 0;
  if (u < (e.out || 0)) return s + (1 - s) * smooth(u / e.out);
  return 1;
}

/** Sim seconds that pass during an envelope (the integral of its time-scale; smoothstep ramps average to the midpoint). */
export function simSecondsOf(e) {
  const s = e.scale;
  return (e.delay || 0) + ((e.in || 0) + (e.out || 0)) * (1 + s) * 0.5 + (e.hold || 0) * s;
}

/** An envelope softened for reduced motion (same timing, half the depth). */
export function softened(e, depth = REDUCED_DEPTH) {
  return { ...e, scale: 1 - (1 - e.scale) * depth };
}

/**
 * The clock between real time and the fixed-step sim.
 *   advance(realDt, base = 1) -> how many whole sim steps to run for this real step (0 while time is slowed between steps)
 *   alpha(realAlpha)          -> the interpolation alpha for the renderer (how far the sim clock is into its next step)
 *   trigger(nameOrEnvelope, { reduced }) -> starts an envelope; returns it (or null for an unknown name)
 *   scale                     the time-scale right now (base x the deepest running envelope): presentation can slow particles by it
 *   active                    true while an envelope runs;   reset() drops every envelope and the carried fraction (new chamber)
 * No allocations per step (a fixed set of slots).
 */
export function createTimeScale({ step = 1 / 60, slots = 6 } = {}) {
  const list = [];
  for (let i = 0; i < slots; i++) list.push({ env: null, t: 0, end: 0 });
  let acc = 0; // sim seconds owed but not stepped yet (0 <= acc < step)
  let live = 0;
  const SUB = 4;

  function scaleAt(dt) {
    let s = 1;
    for (let i = 0; i < list.length; i++) {
      const sl = list[i];
      if (!sl.env) continue;
      const v = envelopeAt(sl.env, sl.t + dt);
      if (v < s) s = v;
    }
    return s;
  }

  const clock = {
    scale: 1,
    get active() {
      return live > 0;
    },
    /** Sim seconds owed (for tests and the debug panel). */
    get lag() {
      return acc;
    },
    trigger(what, { reduced = false } = {}) {
      const base = typeof what === 'string' ? TIMESCALE[what] : what;
      if (!base || !(base.scale >= 0)) return null;
      const env = reduced ? softened(base) : base;
      // a free slot, else the one closest to its end
      let pick = null;
      for (let i = 0; i < list.length; i++) if (!list[i].env) {
        pick = list[i];
        break;
      }
      if (!pick) {
        pick = list[0];
        for (let i = 1; i < list.length; i++) if (list[i].end - list[i].t < pick.end - pick.t) pick = list[i];
      } else live++;
      pick.env = env;
      pick.t = 0;
      pick.end = durationOf(env);
      return env;
    },
    advance(dt, base = 1) {
      const b = Number.isFinite(base) && base >= 0 ? base : 1;
      let simDt;
      if (live === 0) simDt = dt * b;
      else {
        // integrate the time-scale over this real step (midpoint samples: a 20 ms hold inside a 16.7 ms step still counts right)
        simDt = 0;
        for (let k = 0; k < SUB; k++) simDt += scaleAt(((k + 0.5) / SUB) * dt);
        simDt *= (dt / SUB) * b;
        for (let i = 0; i < list.length; i++) {
          const sl = list[i];
          if (!sl.env) continue;
          sl.t += dt;
          if (sl.t >= sl.end) {
            sl.env = null;
            live--;
          }
        }
      }
      acc += simDt;
      let n = Math.floor((acc + 1e-9) / step);
      acc -= n * step;
      if (acc < 0) acc = 0;
      if (live === 0 && b === 1 && acc > 0) {
        // the slow motion is over: settle the carried fraction (round to the nearer step) so normal play interpolates as before
        if (acc >= step * 0.5) n++;
        acc = 0;
      }
      clock.scale = (live ? scaleAt(0) : 1) * b;
      return n;
    },
    alpha(realAlpha) {
      if (acc === 0 && clock.scale === 1) return realAlpha;
      const a = (acc + realAlpha * step * clock.scale) / step;
      return a < 0 ? 0 : a > 1 ? 1 : a;
    },
    reset() {
      for (let i = 0; i < list.length; i++) list[i].env = null;
      live = 0;
      acc = 0;
      clock.scale = 1;
    },
  };
  return clock;
}
