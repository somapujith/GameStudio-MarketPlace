// The Chakra, the prince's war discus (moves/index.js describes what a builder may return): a thrower's weapon. Idle, it spins on his
// right index finger at the hip; each strike throws it (the effects fly the disc: sim/weapons.js CHAKRA, 'proj') and the hand is empty
// until it comes back and he catches it. strike1 a side-arm whip, strike2 a backhand, strike3 the big wound-up overhand throw with the
// whole body (the approved pose sheet w02, figure 4: the throwing arm out after the release, the other arm back); the dash carries it
// out at arm's length, spinning; the special (the wheel) is a two-handed heave from over the head that sends the grinding wheel ahead.
import { WEAPONS } from '../../../sim/weapons.js';

const CK = WEAPONS.chakra;
const TAU = Math.PI * 2;
// where each strike's throw leaves the hand in its track (hit) and where the track starts when the press lands (u0): the actors put
// `hit` on the sim's active frame (strike1 / 2: frame 5 of 24, strike3: 12 of 38)
export const CHAKRA_SWING = Object.freeze({
  strike1: Object.freeze({ u0: 0.12, hit: 0.34 }),
  strike2: Object.freeze({ u0: 0.12, hit: 0.34 }),
  strike3: Object.freeze({ u0: 0.05, hit: 0.42 }),
});
// how long a thrown disc is away (s): out for its life, back at 1.25 x its speed over the same distance (sim/combat.js turnBack)
const flight = (p) => p.life * (1 + 1 / 1.25);
const FLIGHT = Object.freeze({ strike1: flight(CK.strikes[0].proj), strike2: flight(CK.strikes[1].proj), strike3: flight(CK.strikes[2].proj) });
// the dash-strike plays strike1's clip (sim/player.js: combo 1) but keeps the chakra in the hand: told apart by its length
const DASH_DUR = CK.dashStrike.dur;
const STRIKE_DUR = CK.strikes[0].dur;
// the special: the wheel leaves the hands this far into the release clip (pose.js DUR.release 0.45 s; the sim spawns it lungeT in)
const WHEEL_U = 0.2;
// ... and grinds for its zone's life before the chakra comes back to the hand
const WHEEL_AWAY = CK.special.lungeT + CK.special.life - WHEEL_U * 0.45;
const TOOTH = TAU / 16; // the rim's 16 teeth: the spin steps a fraction of one per frame (a half step strobes into a blur)

// ---- feet on the floor: each leg's knee is solved so its ankle lands at the stance's height (rig.js: the hip joints 0.94 m over the
// root, thigh and shin 0.45 m each; the root drops by _y). The knee bends back (shin >= 0); a leg's drop grows until its shin is plumb
// (shin = -thigh) and shrinks after: the solve stays on the branch of the shin given (none: the bent one). lift[side] raises a heel.
const HIP_Y = 0.94;
const ANKLE = 0.035;
const SEG = 0.45;
function legDrop(x, z, s) {
  const cx = Math.cos(x);
  const cz = Math.cos(z);
  return SEG * cz * cx + SEG * (Math.cos(s) * cz * cx - Math.sin(s) * Math.sin(x));
}
export function plant(d, lift = null) {
  const out = { ...d };
  for (const side of ['L', 'R']) {
    const th = d[`thigh${side}`];
    if (!th) continue;
    const [x, , z] = th;
    const need = HIP_Y + (d._y || 0) - ANKLE - (lift?.[side] || 0);
    const plumb = Math.max(0, -x);
    const inc = (d[`shin${side}`]?.[0] ?? plumb + 0.1) < plumb;
    let lo = inc ? 0 : plumb;
    let hi = inc ? plumb : 2.6;
    for (let i = 0; i < 30; i++) {
      const m = (lo + hi) / 2;
      if ((legDrop(x, z, m) < need) === inc) lo = m;
      else hi = m;
    }
    out[`shin${side}`] = [(lo + hi) / 2, 0, 0];
  }
  return out;
}

/** The chakra's own clips and its life in the hand. L: the pose library (pose.js LIB). */
export default function chakra(L) {
  const { easeIn, easeOut, smooth } = L;
  const P = (d, base, lift) => L.P(plant(d, lift), base);

  // ---- the stance: light and balanced, weight even, knees soft; the right hand out at the hip with the chakra spinning on its finger,
  // the left hand loose in front
  const stand = P({
    spine: [0.1, 0.06, 0], chest: [0.02, -0.12, 0], head: [-0.1, 0.08, 0], hips: [0, -0.06, 0],
    uArmL: [-0.45, 0.1, 0.22], fArmL: [-0.9, 0, 0], handL: [0.2, 0, 0],
    uArmR: [-0.15, 0, -0.45], fArmR: [-1.25, 0.2, 0], _blade: 0,
    thighL: [-0.36, 0.1, 0.12], thighR: [0.18, -0.1, -0.12], _y: -0.07,
  });

  // ---- the strikes. Legs: the left foot steps into a right-handed throw (forehand, overhand), the right into the backhand
  const stepL = { thighL: [-0.74, 0.05, 0.1], thighR: [0.5, -0.05, -0.1], _y: -0.13 };
  const stepR = { thighR: [-0.74, -0.05, -0.1], thighL: [0.5, 0.05, 0.1], _y: -0.13 };
  const loadR = { thighL: [-0.5, 0.1, 0.12], thighR: [0.15, -0.1, -0.12], _y: -0.14 };
  const loadL = { thighR: [-0.5, -0.1, -0.12], thighL: [0.15, 0.1, 0.12], _y: -0.14 };

  // strike1, the side-arm whip: coiled to the right with the arm cocked back at hip height, the hips and shoulders unwind and the arm
  // whips flat across the front, letting go straight ahead; it follows through across the body to the left
  const S1_COIL = P({ ...loadR, _y: -0.16, spine: [0.18, -0.65, 0], chest: [0.06, -0.45, 0], head: [-0.15, 0.9, 0], hips: [0, -0.3, 0],
    uArmR: [-1.05, -1.65, 0], fArmR: [-0.35, 0, 0], _blade: -0.2, uArmL: [-1.35, -0.6, 0.1], fArmL: [-0.35, 0, 0] });
  const S1_REL = P({ ...stepL, spine: [0.3, 0.12, 0], chest: [0.06, 0.18, 0], head: [-0.2, -0.25, 0], hips: [0, 0.15, 0],
    uArmR: [-1.5, 0, 0], fArmR: [-0.05, 0, 0], _blade: -0.36, uArmL: [0.3, -0.2, 0.5], fArmL: [-0.6, 0, 0] });
  const S1_FOLLOW = P({ ...stepL, spine: [0.28, 0.5, 0], chest: [0.08, 0.38, 0], head: [-0.22, -0.65, 0], hips: [0, 0.32, 0],
    uArmR: [-1.2, 1.15, 0], fArmR: [-0.55, 0, 0], _blade: 0, uArmL: [0.5, 0, 0.5], fArmL: [-0.5, 0, 0] });
  const strike1 = [
    [0, null],
    [0.12, S1_COIL, easeOut],
    [0.34, S1_REL, easeIn],
    [0.6, S1_FOLLOW, easeOut],
    [1, null, smooth],
  ];

  // strike2, the backhand: the arm folds across the chest (the disc out past the left shoulder), the body coiled left, then it snaps
  // open and the disc leaves the hand ahead; the arm finishes out to the right, the left arm pulled back
  const S2_COIL = P({ ...loadL, _y: -0.16, spine: [0.16, 0.7, 0], chest: [0.05, 0.42, 0], head: [-0.15, -0.95, 0], hips: [0, 0.3, 0],
    uArmR: [-1.2, 1.0, 0], fArmR: [-1.2, 0, 0], _blade: -0.15, uArmL: [0.35, 0, 0.35], fArmL: [-0.8, 0, 0] });
  const S2_REL = P({ ...stepR, spine: [0.3, -0.1, 0], chest: [0.06, -0.16, 0], head: [-0.2, 0.25, 0], hips: [0, -0.15, 0],
    uArmR: [-1.5, 0.62, 0], fArmR: [-0.05, 0, 0], _blade: -0.36, uArmL: [0.55, 0, 0.5], fArmL: [-0.7, 0, 0] });
  const S2_FOLLOW = P({ ...stepR, spine: [0.22, -0.4, 0], chest: [0.06, -0.3, 0], head: [-0.22, 0.6, 0], hips: [0, -0.28, 0],
    uArmR: [-1.25, -1.05, 0], fArmR: [-0.2, 0, 0], _blade: 0, uArmL: [0.55, 0, 0.5], fArmL: [-0.8, 0, 0] });
  const strike2 = [
    [0, null],
    [0.12, S2_COIL, easeOut],
    [0.34, S2_REL, easeIn],
    [0.6, S2_FOLLOW, easeOut],
    [1, null, smooth],
  ];

  // strike3, the great throw: leaning back on the right leg, the chakra raised flat on the hand behind the head (spinning: it reads
  // from above) and the left arm aimed at the target, then the whole body drives over the front leg and the arm whips over and out;
  // after the release the throwing arm stays out toward the target and the left arm is flung back (w02 figure 4)
  const S3_WIND = P({ thighL: [-0.75, 0.1, 0.12], thighR: [0.2, -0.1, -0.12], _y: -0.15, spine: [-0.15, -0.35, 0], chest: [-0.08, -0.2, 0],
    head: [-0.05, 0.5, 0], hips: [0, -0.15, 0], uArmR: [-2.85, 0, -0.35], fArmR: [-1.6, 0, 0], _blade: -1.75, uArmL: [-1.55, -0.4, 0.05],
    fArmL: [-0.08, 0, 0] });
  const S3_WHIP = P({ ...stepL, spine: [0.2, -0.05, 0], chest: [0.05, -0.05, 0], head: [-0.15, 0.1, 0], hips: [0, -0.05, 0],
    uArmR: [-2.9, 0.05, -0.1], fArmR: [-0.6, 0, 0], _blade: -1.2, uArmL: [-0.4, -0.3, 0.3], fArmL: [-0.3, 0, 0] });
  const S3_REL = P({ thighL: [-0.95, 0.05, 0.1], thighR: [0.66, -0.05, -0.1], _y: -0.2,
    spine: [0.46, 0.2, 0], chest: [0.1, 0.2, 0], head: [-0.32, -0.2, 0], hips: [0, 0.1, 0],
    uArmR: [-2.05, -0.3, 0], fArmR: [-0.05, 0, 0], _blade: -0.5, uArmL: [0.75, 0.1, 0.35], fArmL: [-0.2, 0, 0] });
  const S3_END = P({ thighL: [-0.98, 0.05, 0.1], thighR: [0.66, -0.05, -0.1], _y: -0.21,
    spine: [0.48, 0.32, 0], chest: [0.12, 0.25, 0], head: [-0.4, -0.3, 0], hips: [0, 0.1, 0],
    uArmR: [-1.5, 0.35, 0], fArmR: [-0.15, 0, 0], _blade: 0.05, uArmL: [0.85, 0.1, 0.4], fArmL: [-0.25, 0, 0] });
  const strike3 = [
    [0, null],
    [0.05, P({ spine: [0.02, -0.2, 0], uArmR: [-1.6, -0.3, -0.3], fArmR: [-1.3, 0, 0], _blade: -1.2 }, S3_WIND), easeOut],
    [0.26, S3_WIND, smooth],
    [0.36, S3_WHIP, easeIn],
    [0.42, S3_REL, easeOut],
    [0.62, S3_END, easeOut],
    [1, P({ thighL: [-0.75, 0.05, 0.1], thighR: [0.5, -0.05, -0.1], _y: -0.14, spine: [0.3, 0.2, 0], uArmR: [-0.9, 0.2, -0.1],
      fArmR: [-0.5, 0, 0], _blade: 0.2, uArmL: [0.4, 0, 0.35] }, S3_END), smooth],
  ];

  // ---- the dash: low and driving, the chakra held out flat at arm's length to the right (spinning at full speed: heldUpdate)
  const dash = L.P({ spine: [0.55, 0, 0], chest: [0.1, 0.1, 0], head: [-0.38, -0.05, 0], uArmR: [-1.35, -1.45, 0], fArmR: [-0.1, 0, 0],
    _blade: -0.55, uArmL: [0.85, 0, 0.35], fArmL: [-0.35, 0, 0], thighL: [-1.0, 0, 0.05], shinL: [1.0, 0, 0], thighR: [0.65, 0, -0.05],
    shinR: [0.6, 0, 0], _s: 1.14, _y: 0.04 });

  // ---- the special, the wheel: both hands lift the chakra flat over the head, knees loaded, grinding faster the longer it is held;
  // the release heaves it two-handed forward and down at the floor ahead (the wheel lands sim/weapons.js special.ahead in front)
  const charge = P({ spine: [-0.12, 0, 0], chest: [-0.08, 0, 0], head: [-0.25, 0, 0], uArmR: [-2.9, 0.3, 0], fArmR: [-0.35, 0, 0],
    _blade: -1.6, uArmL: [-2.9, -0.3, 0], fArmL: [-0.35, 0, 0], thighL: [-0.6, 0.05, 0.2], thighR: [-0.25, -0.05, -0.2], _y: -0.16 });
  const release = P({ spine: [0.6, 0, 0], chest: [0.2, 0, 0], head: [-0.4, 0, 0], uArmR: [-1.2, 0.3, 0], fArmR: [-0.1, 0, 0], _blade: 0.2,
    uArmL: [-1.2, -0.3, 0], fArmL: [-0.1, 0, 0], thighL: [-1.0, 0.05, 0.15], thighR: [0.45, -0.05, -0.15], _y: -0.26 });

  // ---- the sprint: the chakra carried low at the right hip, spinning on the finger (the arm swings a little with the stride); every
  // frame, so nothing is allocated
  const UA = L.B.uArmR * 3;
  const FA = L.B.fArmR * 3;
  const HA = L.B.handR * 3;
  function carry(out, phase, a) {
    const c = Math.cos(phase);
    out[UA] += (0.25 - 0.12 * c - out[UA]) * a;
    out[UA + 1] -= out[UA + 1] * a;
    out[UA + 2] += (-0.42 - out[UA + 2]) * a;
    out[FA] += (-1.0 - 0.08 * c - out[FA]) * a;
    out[HA] = 0.1 - out[UA] - out[FA];
  }

  return { stand, carry, strike1, strike2, strike3, swing: CHAKRA_SWING, dash, charge, release, heldUpdate };
}

// ------------------------------------------------------------------ the chakra in the hand
// Socket space (held.js): the grip at the origin, +z the hand's weapon direction; the painted ring lies in the socket's x-z plane
// (its face along y) and is centred on its own origin. Each clip holds it its own way: a grip = where its centre sits in the socket
// and how its face turns (rx, rz; the rotation is set in XZY order so the spin about the face is the innermost turn). The static ones
// are solved for their pose (the ring flat, or as noted) with forward kinematics; the throws hold it at the rim, out along +z.
const G = (x, y, z, rx, rz) => Object.freeze({ x, y, z, rx, rz });
const GRIPS = Object.freeze({
  finger: G(-0.072, 0.089, 0.015, -0.086, 0.584), // the stance: flat on the fingertip over the fist, tipped a little out and forward
  carry: G(-0.057, 0.087, -0.029, -0.493, 0.277), // the sprint: flat on the fingertip at the hip
  rim: G(0, 0, 0.17, 0, 0), // strike1 / 2: flat, held at the rim (a frisbee)
  raised: G(0.011, -0.046, 0.14, 1.856, -0.278), // strike3: raised flat over the hand behind the head (solved at the wind-up)
  dash: G(-0.017, -0.132, 0.145, 0.296, 0.612), // the dash: flat, out past the hand at arm's length
  over: G(0.188, -0.129, 0.118, 2.073, 0.14), // the wheel: flat over the head between the hands, tipped toward his front
});
const GRIP_OF = Object.freeze({ idle: GRIPS.finger, run: GRIPS.carry, strike1: GRIPS.rim, strike2: GRIPS.rim, strike3: GRIPS.raised,
  dash: GRIPS.dash, special: GRIPS.over, release: GRIPS.over });
// the spin, in teeth per drawn frame (frame-based so a slow frame never strobes the rim backward; a half tooth strobes into a blur)
const SPIN = Object.freeze({ idle: 0.42, run: 0.45, dash: 0.5, special: 0.5, release: 0.5, strike1: 0.45, strike2: 0.45, strike3: 0.45 });
const CATCH = 0.2; // s: the pop of a catch
const SUMMON = 0.06; // s: a fresh chakra gathering in the hand for a throw while the last one is still out
// 1/s: how fast the hold follows a clip change (a strike snaps; the dash and the wheel's lift are quick)
const GRIP_RATE = Object.freeze({ dash: 30, special: 30, release: 30 });

function state(h) {
  return h.ck || (h.ck = { spin: 0, x: 0, y: 0, z: 0, rx: 0, rz: 0, fresh: true, away: 0, catchT: 1, summonT: 1, clip: '', u: 0, thrown: false });
}

const easeOut01 = (t) => 1 - (1 - t) * (1 - t) * (1 - t);

/** Every frame, for the prince holding the chakra (moves/index.js heldUpdate): the spin, the hold, the throw and the catch. */
export function heldUpdate(held, ctx) {
  const h = held[0];
  if (!h) return;
  const s = state(h);
  const clip = ctx.clip;
  const strike = clip === 'strike1' || clip === 'strike2' || clip === 'strike3';
  const dashStrike = clip === 'strike1' && ctx.u > 0 && Math.abs(ctx.t / ctx.u - DASH_DUR) < 0.005 && DASH_DUR !== STRIKE_DUR;
  const throwing = strike && !dashStrike;
  const grip = GRIP_OF[clip] || GRIPS.finger;
  // a new action (or the same strike again: its clock went back)
  if (clip !== s.clip || ctx.u < s.u - 0.02) {
    s.thrown = false;
    if (strike) s.fresh = true; // the strikes are 5 frames from the press to the release: straight into the throwing grip
  }
  s.clip = clip;
  s.u = ctx.u;
  const dt = ctx.dt > 0 ? Math.min(ctx.dt, 0.1) : 0;
  // a move that needs it in the hand while the last one is still out (a throw, the dash-strike, the wheel) gathers a fresh one there
  const needs = dashStrike || ((throwing || clip === 'special' || clip === 'release') && !s.thrown);
  if (needs && s.away > 0) {
    s.away = 0;
    s.summonT = 0;
  }
  // the throw leaves the hand on the strike's active frame; the wheel early in the release
  if (throwing && !s.thrown && ctx.u >= CHAKRA_SWING[clip].hit - 1e-4) {
    s.thrown = true;
    s.away = FLIGHT[clip];
  } else if (clip === 'release' && !s.thrown && ctx.u >= WHEEL_U) {
    s.thrown = true;
    s.away = WHEEL_AWAY;
  }
  if (s.away > 0) {
    s.away -= dt;
    if (s.away <= 0) {
      s.away = 0;
      s.catchT = 0; // back: caught
    }
  }
  if (s.away > 0) {
    h.group.visible = false;
    s.fresh = true; // it comes back straight into the hold of whatever he is doing then
    return;
  }
  // until the painted ring has loaded the hand holds held.js's procedural one, built at its rim: shown as it is built
  if (!h.painted) {
    h.inner.position.set(0, 0, 0);
    h.inner.rotation.set(0, 0, 0);
    h.inner.scale.set(1, 1, 1);
    s.fresh = true;
    return;
  }
  // the hold follows the clip's grip
  const f = s.fresh ? 1 : Math.min(1, dt * (GRIP_RATE[clip] || 14));
  s.fresh = false;
  s.x += (grip.x - s.x) * f;
  s.y += (grip.y - s.y) * f;
  s.z += (grip.z - s.z) * f;
  s.rx += (grip.rx - s.rx) * f;
  s.rz += (grip.rz - s.rz) * f;
  if (dt > 0) s.spin = (s.spin + (dashStrike ? 0.5 : SPIN[clip] ?? 0.42) * TOOTH) % TAU;
  // a catch pops it in from ahead with a burst of size; a fresh one for a throw grows in the hand
  if (s.catchT < 1) s.catchT = Math.min(1, s.catchT + dt / CATCH);
  if (s.summonT < 1) s.summonT = Math.min(1, s.summonT + dt / SUMMON);
  const pop = s.catchT < 1 ? Math.sin(Math.PI * s.catchT) * (1 - s.catchT) : 0;
  const k = 1 - easeOut01(s.catchT);
  const sc = (1 + 0.35 * pop) * (0.35 + 0.65 * easeOut01(s.summonT));
  h.inner.scale.set(sc, sc, sc);
  // the wobble of a disc spun by hand (strongest on the finger)
  const wob = grip === GRIPS.finger || grip === GRIPS.carry ? 0.07 : 0.02;
  const w = ctx.time * 9;
  h.inner.position.set(s.x, s.y, s.z + 0.18 * k);
  h.inner.rotation.set(s.rx + Math.sin(w) * wob, s.spin, s.rz + Math.cos(w) * wob, 'XZY');
}
