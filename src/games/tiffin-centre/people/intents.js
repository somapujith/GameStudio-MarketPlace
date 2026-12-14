// A small stand-in for the brain stream's `brain.js` (same interface, docs/people/PLAN.md "Brain contract"): what a person wants to do this frame, from
// the game's state. The runtime uses it until `createBrain` lands, and keeps it as a fallback. Pure, node-safe, unit-tested; no allocation per call (the
// same intent object is returned every time).
//
//   createBasicBrain({ role, kind, seed, sex, age }) -> { update(dt, ctx) -> intent, intent }
//   ctx: { phase: 'arrive'|'wait'|'eat'|'pay'|'leave'|'idle'|'walk'|'work', mood, patience 0..1, served (count), quality, speaking, leave: 'happy'|'angry'|'unpaid',
//          events: { rain, power, cricket, festival }, verdict: 'pass'|'fail'|null, t }
//   intent: { base, gesture, gestureId, fade, speed, gaze, face: { smile, frown, brow, talk }, props: { right, left } }

/** mulberry32: a small seeded PRNG (0..1). */
export function prng(seed) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Patience band with hysteresis: 0 calm, 1 bored, 2 impatient, 3 angry. */
export function patienceBand(p, current = 0) {
  const edges = [0.62, 0.38, 0.18];
  let band = 0;
  for (let i = 0; i < edges.length; i++) if (p < edges[i]) band = i + 1;
  // move to a calmer band only when clearly above its edge
  if (band < current && p < edges[band] + 0.05) return current;
  return band;
}
const WAIT_BASE = ['idle', 'wait', 'impatient', 'angry_idle'];
const PHONE_KINDS = new Set(['student', 'techie', 'office', 'delivery']);

export function createBasicBrain({ role = 'office', kind = role, seed = 0, age = 'adult' } = {}) {
  const r = prng(seed * 7919 + 17);
  const child = role === 'child' || age === 'child';
  const intent = {
    base: 'idle', gesture: null, gestureId: 0, fade: 0.4, speed: 0, gaze: 'cook', gazeX: NaN, gazeY: NaN, gazeZ: NaN,
    face: { smile: 0, frown: 0, brow: 0, talk: 0 }, props: { right: null, left: null },
  };
  let t = 0;
  let phase = null;
  let band = 0;
  let nextFidget = 2 + r() * 6;
  let served = 0;
  let verdict = null;
  let gazeUntil = 0;
  let gazeAlt = null;
  let phoneUntil = 0;
  let leaveDone = false;
  let greeted = false;
  let eventCd = 4 + r() * 6;
  const gesture = (name) => {
    intent.gesture = name;
    intent.gestureId++;
  };
  const props = (right, left) => {
    intent.props.right = right;
    intent.props.left = left;
  };
  const roleProps = () => {
    if (role === 'delivery') props(null, 'delivery-bag');
    else if (role === 'inspector') props(null, 'clipboard');
    else props(null, null);
  };

  return {
    intent,
    update(dt, ctx = {}) {
      t += Math.max(0, Number(dt) || 0);
      const ev = ctx.events || {};
      const p = Number.isFinite(ctx.patience) ? ctx.patience : 1;
      intent.gesture = null;
      intent.fade = 0.4;
      roleProps();
      const f = intent.face;
      f.talk = ctx.speaking ? 0.8 : 0;
      if (ctx.phase !== phase) {
        const was = phase;
        phase = ctx.phase;
        if (phase === 'wait' && was === 'arrive' && !greeted && !child) {
          greeted = true;
          gesture(r() < 0.5 ? 'nod' : 'wave'); // hello to the cook
        }
        if (phase === 'leave') leaveDone = false;
      }
      // served: a nod, a smile for good food
      if ((ctx.served | 0) > served) {
        served = ctx.served | 0;
        if (!child) gesture('nod');
        f.smile = ctx.quality === 'perfect' ? 1 : ctx.quality === 'burnt' ? 0 : 0.6;
      }
      switch (phase) {
        case 'arrive':
        case 'walk':
          intent.base = 'walk';
          intent.gaze = phase === 'arrive' ? 'cook' : 'street';
          if (ev.rain > 0.5 && role !== 'inspector' && role !== 'delivery' && !child) intent.props.right = 'umbrella';
          f.frown = 0;
          f.brow = 0;
          break;
        case 'leave': {
          intent.base = 'walk';
          intent.gaze = 'street';
          if (!leaveDone) {
            leaveDone = true;
            if (ctx.leave === 'happy') gesture('wave');
            else if (ctx.leave === 'angry') gesture('headshake');
          }
          f.smile = ctx.leave === 'happy' ? 0.9 : 0;
          f.frown = ctx.leave === 'happy' ? 0 : 0.8;
          f.brow = ctx.leave === 'angry' ? 1 : 0;
          if (ev.rain > 0.5 && role !== 'inspector' && role !== 'delivery' && !child && ctx.leave !== 'unpaid') intent.props.right = 'umbrella';
          break;
        }
        case 'eat':
          intent.base = 'idle';
          intent.gaze = t < gazeUntil && gazeAlt ? gazeAlt : 'plate';
          if (t > gazeUntil + 3 + r() * 4) {
            gazeAlt = r() < 0.5 ? 'cook' : 'street';
            gazeUntil = t + 1 + r() * 1.5;
          }
          f.frown = 0;
          f.brow = 0;
          break;
        case 'pay':
          intent.base = 'idle';
          intent.gaze = 'cook';
          intent.props.right = 'note';
          f.frown = p < 0.3 ? 0.5 : 0;
          break;
        case 'idle': // an official standing at the counter
          intent.base = role === 'delivery' ? 'phone_text' : 'idle';
          intent.gaze = role === 'delivery' && t % 9 < 6 ? 'phone' : 'cook';
          if (role === 'delivery') intent.props.right = 'phone';
          if (ctx.verdict && ctx.verdict !== verdict) {
            verdict = ctx.verdict;
            gesture(verdict === 'pass' ? 'nod' : 'headshake');
          }
          f.smile = verdict === 'pass' ? 0.8 : 0;
          f.brow = verdict === 'fail' ? 1 : 0;
          f.frown = verdict === 'fail' ? 0.6 : 0;
          break;
        case 'wait':
        default: {
          band = patienceBand(p, band);
          intent.base = child ? (band >= 2 ? 'wait' : 'idle') : WAIT_BASE[band];
          intent.gaze = 'cook';
          f.frown = [0, 0.2, 0.6, 1][band];
          f.brow = [0, 0, 0.5, 1][band];
          if (served === 0) f.smile = band === 0 ? 0.25 : 0;
          // a calm customer checks the phone now and then (only kinds that carry one)
          if (band <= 1 && PHONE_KINDS.has(kind) && !child && t > phoneUntil + 6 && r() < dt * 0.08) phoneUntil = t + 5 + r() * 6;
          if (t < phoneUntil && band <= 1) {
            intent.base = 'phone_text';
            intent.props.right = 'phone';
            intent.gaze = 'phone';
          }
          // fidgets: never in step with a neighbour (own random clock), less often when calm
          if (t > nextFidget) {
            nextFidget = t + (band === 0 ? 7 : 4) + r() * 7;
            if (band <= 1) gesture(r() < 0.6 ? 'look_around' : 'idle2');
            else if (band === 2) gesture(r() < 0.5 ? 'impatient' : 'headshake');
          }
          // the street's events
          eventCd -= dt;
          if (eventCd <= 0) {
            eventCd = 6 + r() * 8;
            if (ev.cricket > 0.5 && r() < 0.6) gesture('cheer');
            else if (ev.festival > 0.5 && r() < 0.6) gesture('clap');
          }
          if (ev.power > 0.5 && t % 7 < 2) intent.gaze = 'up';
          if (t < gazeUntil && gazeAlt) intent.gaze = gazeAlt;
          else if (band === 0 && r() < dt * 0.12) {
            gazeAlt = r() < 0.5 ? 'menu' : 'street';
            gazeUntil = t + 1.2 + r() * 2;
          }
        }
      }
      return intent;
    },
  };
}
