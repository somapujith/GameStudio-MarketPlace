// The Katar (moves/index.js describes what a builder may return): twin punch-daggers, a brawler's weapon. Where the Khadga swings wide
// arcs from a sword stance, the Katar fights from a boxer's guard close in: both fists up, the blades forward; jabs that snap out in two
// or three frames, the hips and shoulders turning into each, the feet barely moving; a twin thrust from a deep lunge to finish (the
// approved pose sheet's Katar: the lead blade thrust forward and up, the other drawn back to the hip); a flying punch for the dash; a
// coiled crouch that whirls one whole turn into a burst of blades for the special.
//
// The katar is held as it really is: the blade continues the forearm past the knuckles, the side bars run back along the wrist (`arms`
// turns the weapon's +z down the hand), so a straight arm IS a straight thrust. `_kR` / `_kL` below set a katar's pitch in the chest
// frame like `_blade` (0 forward, PI/2 down, -PI/2 up); the shins are solved so both feet stay on the floor at the pose's hip height.
export default function katar(L) {
  const { P, B, R_Y, R_Z, HALF_PI, easeIn, easeOut, smooth } = L;
  const LEG = 0.45; // thigh and shin (rig.js)
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  // the knee that puts the foot on the floor: thigh pitch t (abduction z) with the hips at the root offset y
  const shinFor = (t, z, y) => Math.max(0, Math.acos(clamp((2 * LEG + y) / Math.cos(z) / LEG - Math.cos(t), -1, 1)) - t);
  /** A pose: P's sparse format plus _kR / _kL (the katars' pitch); shins not given are solved onto the floor. */
  const K = (d, base) => {
    const { _kR, _kL, ...rest } = d;
    const o = P(rest, base);
    if (!d.shinL) o[B.shinL * 3] = shinFor(o[B.thighL * 3], o[B.thighL * 3 + 2], o[R_Y]);
    if (!d.shinR) o[B.shinR * 3] = shinFor(o[B.thighR * 3], o[B.thighR * 3 + 2], o[R_Y]);
    if (_kR != null) o[B.handR * 3] = _kR - HALF_PI - o[B.uArmR * 3] - o[B.fArmR * 3];
    if (_kL != null) o[B.handL * 3] = _kL - HALF_PI - o[B.uArmL * 3] - o[B.fArmL * 3];
    return o;
  };

  // ---- the guard: low, the left foot and shoulder leading, both fists up before the chin, the blades forward and a little up
  const STAND = K({
    hips: [0, -0.25, 0], spine: [0.2, -0.04, 0], chest: [0.06, -0.1, 0], head: [-0.2, 0.36, 0],
    uArmL: [-0.76, 0.22, 0.14], fArmL: [-2.12, 0, 0], _kL: -0.42,
    uArmR: [-0.62, 0.6, -0.12], fArmR: [-2.3, 0, 0], _kR: -0.46,
    thighL: [-0.5, 0.12, 0.1], thighR: [0.32, -0.12, -0.12], _y: -0.14,
  });

  // ---- the jabs: one katar driven straight out along the facing, the shoulders turned into it, the other fist kept at the chin.
  // turn: the shoulders' yaw at full extension (negative: the left shoulder forward); drop: the knees' dip; aim: the arm's pitch below
  // level (world); the lead (left) hand jabs from the guard, the rear (right) one crosses with the whole torso.
  const lean = 0.26;
  const jabL = ({ turn = -0.95, hips = -0.38, drop = 0, aim = 0.12, reach = 0, fwd = 0.06 } = {}) => {
    const sc = turn - hips; // the spine + chest share of the turn
    const cp = lean + 0.06 + drop * 0.6; // the chest's pitch
    return K({
      hips: [0, hips, 0], spine: [lean + drop * 0.6, sc * 0.4, 0], chest: [0.06, sc * 0.6, 0], head: [-0.22 - drop * 0.4, -turn * 0.9, 0],
      uArmL: [-HALF_PI - cp + aim - reach, -turn - 0.18, 0.04], fArmL: [-0.04, 0, 0], _kL: -cp + aim,
      uArmR: [-0.62, -turn * 0.95 + 0.12, -0.08], fArmR: [-2.3, 0, 0], _kR: -0.46,
      thighL: [-0.58 - drop * 0.6, 0.12, 0.1], thighR: [0.3, -0.12, -0.12], _y: -0.16 - drop * 0.12, _z: fwd,
    });
  };
  const jabR = ({ turn = 0.7, hips = -0.04, drop = 0, aim = 0.1, reach = 0, fwd = 0.08 } = {}) => {
    const sc = turn - hips;
    const cp = lean + 0.1 + drop * 0.6;
    return K({
      hips: [0, hips, 0], spine: [lean + 0.04 + drop * 0.6, sc * 0.45, 0], chest: [0.06, sc * 0.55, 0], head: [-0.24 - drop * 0.4, -turn * 0.9, 0],
      uArmR: [-HALF_PI - cp + aim - reach, -turn + 0.16, -0.04], fArmR: [-0.04, 0, 0], _kR: -cp + aim,
      uArmL: [-0.85, -turn * 0.95 - 0.1, 0.12], fArmL: [-2.05, 0, 0], _kL: -0.45,
      // the rear heel turns out as the hip drives through (the thigh's twist), the weight onto the front foot
      thighL: [-0.62 - drop * 0.6, 0.1, 0.1], thighR: [0.36, -0.35, -0.1], _y: -0.17 - drop * 0.12, _z: fwd,
    });
  };
  // the chamber a jab starts from (the punching shoulder a hair back: the cross-fade from the last blow lands here)
  const COIL_L = K({ hips: [0, -0.2, 0], spine: [0.22, 0.02, 0], chest: [0.06, 0.02, 0], uArmL: [-0.7, 0.16, 0.12], fArmL: [-2.15, 0, 0], _kL: -0.38 }, STAND);
  const COIL_R = K({ hips: [0, -0.3, 0], spine: [0.22, -0.1, 0], chest: [0.06, -0.2, 0], uArmR: [-0.45, 0.62, -0.1], fArmR: [-2.4, 0, 0], _kR: -0.44 }, STAND);
  // the punch's end: the shoulder a touch further through, held a frame or two
  const past = (p, dir) => K({ _z: p[R_Z] + 0.03, chest: [p[B.chest * 3], p[B.chest * 3 + 1] + dir * 0.05, 0] }, p);
  const jab = (coil, hit, over) => [
    [0, null],
    [0.12, coil, easeOut],
    [0.3, hit, easeIn], // the snap: accelerating into the full extension on the active frame
    [0.42, over, easeOut],
    [0.72, STAND, smooth], // back in the guard by the time the next press chains (8 frames)
    [1, null, smooth],
  ];
  const S1 = jabL();
  const S2 = jabR();
  const S3 = jabL({ turn: -1.02, hips: -0.42, drop: 0.12, aim: 0.24, fwd: 0.09 }); // the second left digs lower, into the body
  const S4 = jabR({ turn: 0.78, hips: 0.02, drop: 0.06, aim: 0.04, fwd: 0.12 }); // the second right drives through higher, stepping in

  // ---- the finisher, a twin thrust: both fists chambered at the hips in a crouch, then a deep lunge driving both blades out together,
  // settling into the sheet's pose (the left blade thrust forward and up, the right drawn back low by the hip)
  const S5_CHAMBER = K({
    hips: [0, -0.15, 0], spine: [0.1, -0.15, 0], chest: [0.02, -0.12, 0], head: [-0.1, 0.4, 0],
    uArmL: [0.35, 0.1, 0.18], fArmL: [-1.75, 0, 0], _kL: -0.05, uArmR: [0.4, -0.1, -0.18], fArmR: [-1.75, 0, 0], _kR: -0.05,
    thighL: [-0.75, 0.12, 0.14], thighR: [0.3, -0.1, -0.14], _y: -0.24,
  });
  const S5_HIT = K({
    hips: [0, 0, 0], spine: [0.42, 0, 0], chest: [0.1, 0, 0], head: [-0.42, 0, 0],
    uArmL: [-2.06, -0.2, 0.02], fArmL: [-0.04, 0, 0], _kL: -0.5, uArmR: [-2.06, 0.2, -0.02], fArmR: [-0.04, 0, 0], _kR: -0.5,
    thighL: [-1.15, 0.1, 0.12], thighR: [0.82, -0.08, -0.12], _y: -0.3, _z: 0.1,
  });
  const S5_OVER = K({ spine: [0.48, 0, 0], _z: 0.14, uArmL: [-2.1, -0.18, 0.02], uArmR: [-2.1, 0.18, -0.02], _kL: -0.55, _kR: -0.55 }, S5_HIT);
  const S5_ART = K({
    hips: [0, -0.12, 0], spine: [0.38, -0.12, 0], chest: [0.08, -0.2, 0], head: [-0.36, 0.3, 0],
    uArmL: [-2.45, 0.22, 0.08], fArmL: [-0.18, 0, 0], _kL: -0.92, uArmR: [0.42, 0.05, -0.3], fArmR: [-0.5, 0, 0], _kR: 2.0,
    thighL: [-1.12, 0.12, 0.12], thighR: [0.8, -0.1, -0.12], _y: -0.3, _z: 0.14,
  });
  const S5_HOLD = K({ spine: [0.34, -0.12, 0], uArmL: [-2.38, 0.22, 0.08], _kL: -0.88, _y: -0.28 }, S5_ART);

  // ---- the run: both fists pump against the legs like a sprinter's, the elbows bent, the blades carried forward
  const carry = (out, phase, a) => {
    const c = Math.cos(phase);
    const set = (i, v) => (out[i] += (v - out[i]) * a);
    set(B.uArmL * 3, -0.25 + 0.72 * c);
    set(B.uArmL * 3 + 1, 0);
    set(B.uArmL * 3 + 2, 0.14);
    set(B.fArmL * 3, -1.5 + 0.3 * c);
    set(B.uArmR * 3, -0.25 - 0.72 * c);
    set(B.uArmR * 3 + 1, 0);
    set(B.uArmR * 3 + 2, -0.14);
    set(B.fArmR * 3, -1.5 - 0.3 * c);
    // the blades level in the world (the sprint leans the chest ~0.4): half from the wrist, half riding with the forearm's pump
    const kp = -0.45 - HALF_PI;
    set(B.handL * 3, (kp - out[B.uArmL * 3] - out[B.fArmL * 3]) * 0.55);
    set(B.handR * 3, (kp - out[B.uArmR * 3] - out[B.fArmR * 3]) * 0.55);
  };

  // ---- the guard is never still: a boxer's bounce on the balls of the feet (twice a second, sharp at the floor, round at the top; the
  // toes stay planted, the shins re-solved), a slow weight shift, the fists bobbing a beat behind. A layer for the idle as carry is for
  // the run: idle(out, time, a). (pose.js addLayers does not call a weapon's idle yet: until it does the guard is held still.)
  const idle = (out, time, a = 1) => {
    if (!(a > 0.001)) return out;
    const h = Math.abs(Math.sin(TAU * time));
    const sway = Math.sin(Math.PI * time);
    const y = out[R_Y] + (0.04 * h - 0.018) * a;
    out[R_Y] = y;
    out[R_Z] += 0.055 * (0.33 - h) * a; // the knees' flex would slide the feet: the body moves over them instead
    out[B.shinL * 3] = shinFor(out[B.thighL * 3], out[B.thighL * 3 + 2], y);
    out[B.shinR * 3] = shinFor(out[B.thighR * 3], out[B.thighR * 3 + 2], y);
    out[B.hips * 3 + 2] += 0.03 * sway * a;
    out[B.spine * 3 + 2] -= 0.025 * sway * a;
    out[B.uArmL * 3] -= 0.07 * (1 - h) * a;
    out[B.uArmR * 3] -= 0.05 * (1 - h) * a;
    return out;
  };

  return {
    stand: STAND,
    carry,
    idle,
    strike1: jab(COIL_L, S1, past(S1, -1)),
    strike2: jab(COIL_R, S2, past(S2, 1)),
    strike3: jab(COIL_L, S3, past(S3, -1)),
    strike4: jab(COIL_R, S4, past(S4, 1)),
    strike5: [
      [0, null],
      [0.04, STAND],
      [0.17, S5_CHAMBER, easeOut],
      [0.32, S5_HIT, easeIn],
      [0.42, S5_OVER, easeOut],
      [0.6, S5_ART, smooth],
      [0.86, S5_HOLD, smooth],
      [1, null, smooth],
    ],
    // each blow lands on the sim's active frame (sim/weapons.js: jabs at 2-3 of 12 frames, the twin thrust at 6 of 26)
    swing: {
      strike1: { u0: 0.12, hit: 0.3 },
      strike2: { u0: 0.12, hit: 0.3 },
      strike3: { u0: 0.12, hit: 0.3 },
      strike4: { u0: 0.12, hit: 0.3 },
      strike5: { u0: 0.04, hit: 0.32 },
    },
    // the dash: a flying punch, diving low behind the right katar, the left fist tucked at the chest
    dash: K({
      spine: [0.62, 0.1, 0], chest: [0.12, 0.12, 0], head: [-0.55, -0.2, 0],
      uArmR: [-2.3, -0.12, -0.02], fArmR: [-0.04, 0, 0], _kR: -0.74, uArmL: [-1.0, -0.45, 0.15], fArmL: [-1.55, 0, 0], _kL: -0.7,
      thighL: [-1.05, 0, 0.05], shinL: [1.2, 0, 0], thighR: [0.75, 0, -0.05], shinR: [0.55, 0, 0], _s: 1.12, _y: 0.03,
    }),
    // the special: a crouch coiled to the right, the arms wound across (charge, a whole turn behind: its way back is the whirl), then
    // the release: one full turn to the left out of the coil, opening into both blades flung out in a wide V (the burst around him: it reads
    // from the side as a double thrust and from the front as the burst)
    charge: K({
      _yaw: -TAU, hips: [0, -0.3, 0], spine: [0.45, -0.3, 0], chest: [0.15, -0.3, 0], head: [-0.3, 0.55, 0],
      uArmR: [0.45, 0, -0.5], fArmR: [-0.9, 0, 0], _kR: 1.3, uArmL: [-1.15, -0.85, 0.1], fArmL: [-1.3, 0, 0], _kL: 0.4,
      thighL: [-0.85, 0.15, 0.25], thighR: [-0.45, -0.15, -0.3], _y: -0.3,
    }),
    release: K({
      spine: [0.3, 0, 0], chest: [0.04, 0, 0], head: [-0.3, 0, 0],
      uArmL: [-HALF_PI - 0.24, 0.82, 0], fArmL: [-0.08, 0, 0], _kL: -0.2, uArmR: [-HALF_PI - 0.24, -0.82, 0], fArmR: [-0.08, 0, 0], _kR: -0.2,
      thighL: [-0.85, 0.25, 0.3], thighR: [0.3, -0.25, -0.3], _y: -0.32,
    }),
    // a katar in each fist, the blade down the hand (past the knuckles) and the side bars back along the wrist; the left one mirrored
    arms: [
      { hand: 'R', id: 'katar', rot: [HALF_PI, 0, 0] },
      { hand: 'L', id: 'katar', rot: [HALF_PI, 0, 0], mirror: true },
    ],
  };
}
