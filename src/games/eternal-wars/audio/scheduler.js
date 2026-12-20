// Eternal Wars audio (AUDIO agent): the lookahead step clock of the music. Called once per rendered frame, it returns the grid steps
// that fall inside [now, now + ahead) so their notes can be scheduled sample-accurately on the AudioContext clock. After a stall
// (a hitch, a throttled tab) it skips the missed steps instead of firing them all at once. PURE: unit-tested in scheduler.test.js.

/** A clock of `sub` steps per beat at `bpm`, its first step at `start` (AudioContext seconds). */
export function createStepClock({ bpm = 60, sub = 2, start = 0 } = {}) {
  return { bpm, sub, dur: 60 / bpm / sub, next: start, index: 0, skipped: 0 };
}

/**
 * The steps due before `now + ahead`: [{ index, time }] (at most `max`). Steps older than `maxLate` are skipped (counted in
 * clock.skipped), so a long frame never produces a burst of stale notes.
 */
export function dueSteps(clock, now, ahead = 0.25, { maxLate = 0.05, max = 64 } = {}) {
  const out = [];
  if (clock.next < now - maxLate) {
    const missed = Math.ceil((now - maxLate - clock.next) / clock.dur);
    clock.next += missed * clock.dur;
    clock.index += missed;
    clock.skipped += missed;
  }
  const horizon = now + ahead;
  while (clock.next < horizon && out.length < max) {
    out.push({ index: clock.index, time: clock.next });
    clock.index++;
    clock.next += clock.dur;
  }
  return out;
}

/** The first step boundary at or after `t` for a clock (to start a new layer on the grid). */
export function nextStepTime(clock, t) {
  if (t <= clock.next) return clock.next;
  const n = Math.ceil((t - clock.next) / clock.dur - 1e-9);
  return clock.next + n * clock.dur;
}
