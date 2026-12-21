// Eternal Wars (ACTORS): procedural animation, PURE (no three): poses are Float32Arrays of bone Euler angles (order YXZ) + root channels.
// Conventions (model faces +z, its left is +x): a limb pitched FORWARD has a NEGATIVE x; a left arm raised outward has a POSITIVE z
// (right arm: negative); an elbow bends forward with a negative x, a knee backward with a positive x; the spine leans forward with a
// positive x; a positive y turns toward the model's left. `_blade` sets the right hand so the weapon along the hand's +z points at that
// pitch in chest space (0 forward, PI/2 down, -PI/2 up); `_shield` does the same for the left hand (0 = facing forward).
import { B, NB } from './rig.js';
import { MOVE_BUILDERS } from './moves/index.js';

export const R_Y = NB * 3; // root offset up (m)
export const R_Z = R_Y + 1; // root offset forward (m)
export const R_S = R_Y + 2; // stretch along the facing (1 = none)
export const R_P = R_Y + 3; // whole-body pitch (forward +)
export const R_YAW = R_Y + 4; // whole-body extra yaw (spins)
export const R_ROLL = R_Y + 5; // whole-body roll
export const PL = R_Y + 6; // pose length

const ROOT_KEYS = { _y: R_Y, _z: R_Z, _s: R_S, _p: R_P, _yaw: R_YAW, _r: R_ROLL };

/** Compile a sparse pose description { boneName: [x, y, z], _y, _z, ..., _blade, _shield } into a Float32Array. */
export function compilePose(desc = {}, base = null) {
  const out = base ? Float32Array.from(base) : new Float32Array(PL);
  if (!base) out[R_S] = 1;
  for (const [k, v] of Object.entries(desc)) {
    if (k in ROOT_KEYS) out[ROOT_KEYS[k]] = v;
    else if (k in B) out.set(v, B[k] * 3);
  }
  if (desc._blade != null) out[B.handR * 3] = desc._blade - out[B.uArmR * 3] - out[B.fArmR * 3];
  if (desc._shield != null) out[B.handL * 3] = desc._shield - out[B.uArmL * 3] - out[B.fArmL * 3];
  return out;
}

export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const smooth = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
export const easeIn = (t) => t * t * t;

/** out = a + (b - a) * t for every channel. */
export function blendPose(out, a, b, t) {
  for (let i = 0; i < PL; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  return out;
}

/**
 * Sample a keyframed track at normalised time u. track: [[u0, pose, ease?], [u1, pose, ease?], ...] (u ascending); the ease of a key
 * shapes the segment that ENDS at it.
 */
export function sampleTrack(out, track, u) {
  if (u <= track[0][0]) return out.set(track[0][1]), out;
  for (let i = 1; i < track.length; i++) {
    const [u1, p1, ease] = track[i];
    if (u <= u1) {
      const [u0, p0] = track[i - 1];
      const f = (u - u0) / Math.max(1e-6, u1 - u0);
      return blendPose(out, p0, p1, (ease || smooth)(clamp01(f)));
    }
  }
  out.set(track[track.length - 1][1]);
  return out;
}

// ------------------------------------------------------------------ the poses

const P = (d, base) => compilePose(d, base);

// the fighting stance (the reference's idle is never upright): knees bent, weight low and split (left foot forward), the blade held out
// in front a little low, the off hand up on guard; the feet stay on the floor (each leg's drop matches the hips' _y)
const HERO_STAND = P({
  spine: [0.16, 0.1, 0], chest: [0.04, -0.16, 0], head: [-0.14, 0.12, 0],
  uArmL: [-0.4, 0, 0.3], fArmL: [-1.05, 0, 0],
  uArmR: [-0.5, 0, -0.26], fArmR: [-0.5, 0, 0], _blade: 0.3,
  hips: [0, -0.12, 0],
  thighL: [-0.62, 0.12, 0.12], shinL: [1.0, 0, 0], thighR: [0.4, -0.12, -0.12], shinR: [0.2, 0, 0], _y: -0.12,
});
// the sprint's base (heroRun in addLayers moves the limbs on top): driven forward from the hips, head up, the blade trailing back and low
const HERO_RUN = P({ spine: [0.34, 0, 0], chest: [0.06, 0, 0], head: [-0.3, 0, 0], uArmR: [0.45, 0, -0.2], fArmR: [-0.3, 0, 0], _blade: 1.7, uArmL: [0, 0, 0.18], fArmL: [-1.25, 0, 0], _y: -0.03 });
const lunge = { thighL: [-0.5, 0, 0.08], shinL: [0.4, 0, 0], thighR: [0.4, 0, -0.08], shinR: [0.35, 0, 0], _y: -0.08 };
const lungeR = { thighR: [-0.5, 0, -0.08], shinR: [0.4, 0, 0], thighL: [0.4, 0, 0.08], shinL: [0.35, 0, 0], _y: -0.08 };
const HALF_PI = Math.PI / 2;
// the third swing's arms and blade (radians in chest space; the chop is measured by actors' reach test against sim/tuning.js)
const S3_ARM = -1.72;
const S3_HIT = -0.3;
const S3_END = P({ spine: [0.5, 0, 0], chest: [0.16, 0, 0], head: [0.08, 0, 0], uArmR: [-1.45, 0.22, 0], fArmR: [-0.1, 0, 0], _blade: -0.12, uArmL: [-1.45, -0.27, 0], fArmL: [-0.15, 0, 0], thighL: [-0.85, 0, 0.12], shinL: [0.9, 0, 0], thighR: [0.55, 0, -0.1], shinR: [0.6, 0, 0], _y: -0.22 });

export const HERO = {
  stand: HERO_STAND,
  run: HERO_RUN,
  strike1: [
    [0, HERO_STAND],
    [0.28, P({ ...lunge, spine: [0.1, -0.45, 0], chest: [0, -0.35, 0], uArmR: [-1.45, -1.15, 0], fArmR: [-0.2, 0, 0], handR: [HALF_PI, 0, 0], uArmL: [-0.6, 0.4, 0.3], fArmL: [-0.8, 0, 0] }), easeOut],
    [0.52, P({ ...lunge, spine: [0.15, 0.35, 0], chest: [0, 0.35, 0], uArmR: [-1.5, 0.75, 0], fArmR: [-0.1, 0, 0], handR: [HALF_PI, 0, 0], uArmL: [-0.2, 0, 0.6], fArmL: [-0.5, 0, 0] }), easeIn],
    [1, P({ ...lunge, spine: [0.12, 0.5, 0], chest: [0, 0.4, 0], uArmR: [-1.2, 1.1, 0], fArmR: [-0.5, 0, 0], handR: [HALF_PI, 0, 0], uArmL: [-0.2, 0, 0.5], fArmL: [-0.5, 0, 0] }), easeOut],
  ],
  strike2: [
    [0, HERO_STAND],
    [0.26, P({ ...lungeR, spine: [0.1, 0.45, 0], chest: [0, 0.3, 0], uArmR: [-1.5, 0.95, 0], fArmR: [-0.6, 0, 0], handR: [HALF_PI, 0, 0], uArmL: [-0.2, 0, 0.5], fArmL: [-0.6, 0, 0] }), easeOut],
    [0.5, P({ ...lungeR, spine: [0.15, -0.4, 0], chest: [0, -0.35, 0], uArmR: [-1.45, -0.95, 0], fArmR: [-0.05, 0, 0], handR: [HALF_PI, 0, 0], uArmL: [-0.7, 0.3, 0.3], fArmL: [-0.7, 0, 0] }), easeIn],
    [1, P({ ...lungeR, spine: [0.12, -0.5, 0], chest: [0, -0.4, 0], uArmR: [-1.25, -1.3, 0], fArmR: [-0.4, 0, 0], handR: [HALF_PI, 0, 0], uArmL: [-0.6, 0.3, 0.3], fArmL: [-0.8, 0, 0] }), easeOut],
  ],
  // the overhead chop: raised high, brought down along the facing so the blade crosses the front at full reach (arms out, tip ~1.8 m ahead
  // at waist height: the sim's 'rect' blow) and ends with the tip on the floor ahead of him, not buried at his feet
  strike3: [
    [0, HERO_STAND],
    [0.42, P({ spine: [-0.25, 0, 0], chest: [-0.15, 0, 0], head: [-0.2, 0, 0], uArmR: [-2.85, 0.15, 0], fArmR: [-0.5, 0, 0], _blade: -3.4, uArmL: [-2.75, -0.2, 0], fArmL: [-0.6, 0, 0], thighL: [-0.25, 0, 0.1], thighR: [0.2, 0, -0.1], _y: 0.06 }), easeOut],
    [0.54, P({ spine: [0.42, 0, 0], chest: [0.14, 0, 0], head: [0.05, 0, 0], uArmR: [S3_ARM, 0.22, 0], fArmR: [-0.08, 0, 0], _blade: S3_HIT, uArmL: [S3_ARM, -0.27, 0], fArmL: [-0.12, 0, 0], thighL: [-0.85, 0, 0.12], shinL: [0.9, 0, 0], thighR: [0.55, 0, -0.1], shinR: [0.6, 0, 0], _y: -0.2 }), easeIn],
    [0.64, S3_END, easeOut],
    [1, P({ _y: -0.2, spine: [0.48, 0, 0] }, S3_END)],
  ],
  dash: P({ spine: [0.55, 0, 0], chest: [0.1, 0, 0], head: [-0.35, 0, 0], uArmR: [0.75, 0, -0.35], fArmR: [-0.25, 0, 0], _blade: 2.4, uArmL: [0.8, 0, 0.35], fArmL: [-0.3, 0, 0], thighL: [-1.0, 0, 0.05], shinL: [1.0, 0, 0], thighR: [0.65, 0, -0.05], shinR: [0.6, 0, 0], _s: 1.14, _y: 0.04 }),
  // the dash in three beats over its 0.2 s: a coiled push off the back foot (the body drops and drives forward), the long low glide
  // (stretched along the facing, arms and blade swept back), the legs coming back under him to land running
  dashTrack: [
    [0, P({ spine: [0.62, 0, 0], chest: [0.12, 0, 0], head: [-0.42, 0, 0], uArmR: [0.55, 0, -0.3], fArmR: [-0.4, 0, 0], _blade: 2.0, uArmL: [0.4, 0, 0.3], fArmL: [-0.9, 0, 0], thighL: [-0.85, 0, 0.06], shinL: [1.3, 0, 0], thighR: [0.75, 0, -0.06], shinR: [0.45, 0, 0], _y: -0.14 })],
    [0.22, P({ spine: [0.72, 0, 0], chest: [0.12, 0, 0], head: [-0.5, 0, 0], uArmR: [0.95, 0, -0.32], fArmR: [-0.15, 0, 0], _blade: 2.55, uArmL: [0.95, 0, 0.35], fArmL: [-0.25, 0, 0], thighL: [-1.05, 0, 0.05], shinL: [1.1, 0, 0], thighR: [0.85, 0, -0.05], shinR: [0.75, 0, 0], _s: 1.18, _y: -0.04 }), easeOut],
    [0.75, P({ spine: [0.66, 0, 0], chest: [0.1, 0, 0], head: [-0.45, 0, 0], uArmR: [0.85, 0, -0.32], fArmR: [-0.2, 0, 0], _blade: 2.45, uArmL: [0.85, 0, 0.35], fArmL: [-0.3, 0, 0], thighL: [-0.95, 0, 0.05], shinL: [1.0, 0, 0], thighR: [0.7, 0, -0.05], shinR: [0.65, 0, 0], _s: 1.12, _y: -0.02 })],
    [1, P({ spine: [0.38, 0, 0], chest: [0.06, 0, 0], head: [-0.3, 0, 0], uArmR: [0.45, 0, -0.2], fArmR: [-0.3, 0, 0], _blade: 1.8, uArmL: [0.3, 0, 0.18], fArmL: [-1.2, 0, 0], thighL: [-0.45, 0, 0.04], shinL: [0.55, 0, 0], thighR: [0.35, 0, -0.04], shinR: [0.4, 0, 0], _y: -0.06 }), smooth],
  ],
  cast: [
    [0, HERO_STAND],
    [0.35, P({ spine: [0.05, -0.3, 0], chest: [0, -0.15, 0], head: [-0.15, 0.25, 0], uArmL: [-2.05, 0.2, 0.1], fArmL: [-0.1, 0, 0], handL: [0.4, 0, 0], uArmR: [0.15, 0, -0.3], fArmR: [-0.4, 0, 0], _blade: 1.0, ...lunge }), easeOut],
    [1, P({ spine: [0.08, -0.3, 0], chest: [0, -0.15, 0], head: [-0.12, 0.25, 0], uArmL: [-1.75, 0.2, 0.1], fArmL: [-0.2, 0, 0], handL: [0.6, 0, 0], uArmR: [0.1, 0, -0.3], fArmR: [-0.5, 0, 0], _blade: 1.0, ...lunge })],
  ],
  charge: P({ spine: [0.3, 0, 0], chest: [0.1, 0, 0], head: [-0.1, 0, 0], uArmR: [-1.75, 0.4, 0], fArmR: [-0.95, 0, 0], _blade: HALF_PI, uArmL: [-1.75, -0.4, 0], fArmL: [-0.95, 0, 0], thighL: [-0.65, 0, 0.2], shinL: [1.0, 0, 0], thighR: [-0.65, 0, -0.2], shinR: [1.0, 0, 0], _y: -0.2 }),
  release: P({ spine: [0.55, 0, 0], chest: [0.2, 0, 0], head: [-0.25, 0, 0], uArmR: [-0.75, 0.35, 0], fArmR: [-0.35, 0, 0], _blade: HALF_PI, uArmL: [-0.75, -0.35, 0], fArmL: [-0.35, 0, 0], thighL: [-1.05, 0, 0.3], shinL: [1.35, 0, 0], thighR: [-0.9, 0, -0.3], shinR: [1.45, 0, 0], _y: -0.36 }),
  hurt: P({ spine: [-0.3, 0.1, 0], chest: [-0.15, 0, 0], head: [-0.3, 0, 0], uArmL: [0.25, 0, 0.55], fArmL: [-0.6, 0, 0], uArmR: [0.2, 0, -0.5], fArmR: [-0.7, 0, 0], _blade: 1.6, thighL: [-0.2, 0, 0.08], shinL: [0.3, 0, 0], thighR: [0.25, 0, -0.08], shinR: [0.2, 0, 0], _z: -0.1 }),
  kneel: P({ spine: [0.55, 0, 0], chest: [0.2, 0, 0], head: [0.6, 0, 0], uArmL: [-0.4, 0, 0.1], fArmL: [-0.3, 0, 0], uArmR: [-0.4, 0, -0.1], fArmR: [-0.3, 0, 0], _blade: 1.4, thighL: [-1.45, 0, 0.12], shinL: [2.2, 0, 0], thighR: [-0.2, 0, -0.1], shinR: [1.9, 0, 0], _y: -0.42 }),
};
HERO.dead = [
  [0, HERO.hurt],
  [0.35, HERO.kneel, easeOut],
  [1, P({ _p: 1.35, _y: -0.42, _z: 0.25 }, HERO.kneel), easeIn],
];
HERO.rise = [
  [0, P({ _y: -1.7 }, HERO.kneel)],
  [0.45, HERO.kneel, easeOut],
  [0.75, P({ spine: [0.2, 0, 0], head: [-0.25, 0, 0], uArmL: [-0.2, 0, 0.5], uArmR: [-0.2, 0, -0.5], thighL: [-0.5, 0, 0.1], shinL: [0.7, 0, 0], thighR: [0.1, 0, -0.1], shinR: [0.4, 0, 0], _y: -0.12 }, HERO_STAND)],
  [1, HERO_STAND],
];

// ---- the Paataala enemies (ACTORS). Every attack reads in four beats, the genre's grammar: a quick COIL away from the blow, a slow
// DRAW to an extreme held with a tremble (the telegraph: the shape on the floor fills at the same time), a SNAP through the strike
// (the fastest frames of the clip, eased in like a whip) past the target into an OVERSHOOT, and a SETTLE back to the stance.
// Hits snap the body back in ~40 ms and let it fall forward again with a little overshoot; deaths fling, buckle, hit the floor with
// a bounce and lie still (the sink and the ink flood are index.js's). Clip lengths come from the sim (sim/tuning.js ENEMY), clipDur.
const EASE_SNAP = (t) => 1 - (1 - t) ** 4; // reaches the pose almost at once: a recoil, an impact
const EASE_WHIP = (t) => t * t * t * t; // slow start, violent finish: the strike's acceleration into the hit

const ASURA_STAND = P({ spine: [0.16, 0, 0], head: [-0.08, 0, 0], uArmL: [-0.15, 0, 0.26], fArmL: [-0.55, 0, 0], uArmR: [-0.25, 0, -0.32], fArmR: [-0.85, 0, 0], _blade: -1.3, thighL: [-0.3, 0, 0.15], shinL: [0.38, 0, 0], thighR: [0.18, 0, -0.15], shinR: [0.32, 0, 0], _y: -0.06 });
const SPEAR_DRAW = P({ hips: [0, -0.25, 0], spine: [-0.18, -0.6, 0.06], chest: [-0.06, -0.3, 0], head: [0.06, 0.9, -0.04], uArmR: [-2.55, -0.35, -0.5], fArmR: [-0.75, 0, 0], _blade: -0.55, uArmL: [-1.6, 0.35, 0.25], fArmL: [-0.05, 0, 0], thighL: [-0.6, 0, 0.16], shinL: [0.3, 0, 0], thighR: [0.42, 0, -0.16], shinR: [0.6, 0, 0], _y: -0.09, _z: -0.06 });
const SPEAR_THROWN = P({ hips: [0, 0.3, 0], spine: [0.62, 0.55, -0.06], chest: [0.2, 0.32, 0], head: [0.04, -0.65, 0], uArmR: [-1.05, 0.65, 0.1], fArmR: [-0.1, 0, 0], _blade: 0.85, uArmL: [0.6, -0.2, 0.5], fArmL: [-0.6, 0, 0], thighL: [-0.85, 0, 0.16], shinL: [0.6, 0, 0], thighR: [0.62, 0, -0.12], shinR: [0.22, 0, 0], _y: -0.16, _z: 0.22 });
const SPEAR_HURT = P({ spine: [-0.42, 0.18, 0.1], chest: [-0.16, 0, 0], head: [-0.45, 0.1, 0.12], uArmL: [0.35, 0, 0.8], fArmL: [-0.4, 0, 0], uArmR: [0.3, 0, -0.75], fArmR: [-0.5, 0, 0], _blade: 1.2, thighL: [-0.15, 0, 0.14], shinL: [0.28, 0, 0], thighR: [0.32, 0, -0.12], shinR: [0.2, 0, 0], _y: -0.04, _z: -0.17, _p: -0.07 });
const KNEEL = { spine: [0.35, 0, 0], chest: [0.15, 0, 0], head: [0.35, 0, 0], thighL: [-1.4, 0, 0.14], shinL: [2.2, 0, 0], thighR: [-0.3, 0, -0.12], shinR: [1.95, 0, 0], _y: -0.42 };
export const SPEAR = {
  stand: ASURA_STAND,
  run: P({ spine: [0.32, 0, 0], head: [-0.2, 0, 0], uArmR: [-0.45, 0, -0.22], fArmR: [-1.05, 0, 0], _blade: -0.15, fArmL: [-0.7, 0, 0], _y: -0.03 }, ASURA_STAND),
  // the javelin throw: draw back on the back leg with the off hand aimed at the prince, then whip the spear arm through
  windup: SPEAR_DRAW,
  windupTrack: [
    [0, null],
    [0.14, P({ spine: [0.3, -0.2, 0], chest: [0.06, -0.1, 0], head: [-0.12, 0.25, 0], uArmR: [-0.6, 0, -0.45], fArmR: [-1.25, 0, 0], _blade: -0.5, thighL: [-0.4, 0, 0.16], shinL: [0.55, 0, 0], thighR: [0.25, 0, -0.16], shinR: [0.5, 0, 0], _y: -0.11 }, ASURA_STAND), EASE_SNAP],
    [0.62, SPEAR_DRAW],
    [0.86, P({ spine: [-0.27, -0.72, 0.08], uArmR: [-2.78, -0.42, -0.56], fArmR: [-0.92, 0, 0], _blade: -0.7, _z: -0.11 }, SPEAR_DRAW), easeOut],
  ],
  attack: [
    [0, P({ spine: [-0.27, -0.72, 0.08], uArmR: [-2.78, -0.42, -0.56], fArmR: [-0.92, 0, 0], _blade: -0.7, _z: -0.11 }, SPEAR_DRAW)],
    [0.4, P({ hips: [0, 0.2, 0], spine: [0.45, 0.45, -0.05], chest: [0.15, 0.28, 0], head: [0, -0.5, 0], uArmR: [-1.7, 0.3, -0.1], fArmR: [-0.05, 0, 0], _blade: 0.05, uArmL: [0.5, -0.2, 0.45], fArmL: [-0.6, 0, 0], thighL: [-0.78, 0, 0.16], shinL: [0.55, 0, 0], thighR: [0.55, 0, -0.12], shinR: [0.2, 0, 0], _y: -0.13, _z: 0.16 }), EASE_WHIP],
    [1, SPEAR_THROWN, easeOut],
  ],
  recover: [
    [0, SPEAR_THROWN],
    [0.3, P({ spine: [0.42, 0.3, 0], uArmR: [-0.75, 0.25, -0.15], fArmR: [-0.6, 0, 0], _blade: 0.45, _y: -0.12, _z: 0.14 }, SPEAR_THROWN), easeOut],
    [0.72, P({ spine: [0.08, -0.06, 0], _y: -0.04 }, ASURA_STAND), smooth],
    [1, ASURA_STAND, smooth],
  ],
  hurtTrack: [
    [0, null],
    [0.14, SPEAR_HURT, EASE_SNAP],
    [0.5, P({ spine: [-0.2, 0.08, 0.04], head: [-0.2, 0, 0.05], _z: -0.12 }, SPEAR_HURT), smooth],
    [0.82, P({ spine: [0.26, 0, 0], head: [0.02, 0, 0], _z: -0.08 }, ASURA_STAND), smooth],
    [1, P({ _z: -0.07 }, ASURA_STAND), smooth],
  ],
  // struck from the front: flung back, buckles to the knees, topples backward, bounces once
  dead: [
    [0, null],
    [0.08, P({ spine: [-0.5, 0.2, 0.1], head: [-0.55, 0.15, 0], uArmL: [-0.5, 0, 1.3], fArmL: [-0.3, 0, 0], uArmR: [-0.5, 0, -1.3], fArmR: [-0.3, 0, 0], _blade: 1.4, _z: -0.2 }, SPEAR_HURT), EASE_SNAP],
    [0.26, P({ ...KNEEL, spine: [-0.2, 0.1, 0], head: [-0.3, 0, 0], uArmL: [0.2, 0, 0.6], uArmR: [0.2, 0, -0.6], fArmL: [-0.4, 0, 0], fArmR: [-0.4, 0, 0], _blade: 1.5, _z: -0.25 }), easeIn],
    [0.42, P({ ...KNEEL, spine: [-0.3, 0.1, 0], head: [-0.35, 0, 0], uArmL: [-0.6, 0, 1.2], uArmR: [-0.6, 0, -1.2], fArmL: [-0.2, 0, 0], fArmR: [-0.2, 0, 0], _blade: 1.5, _p: -1.3, _y: -0.5, _z: -0.3 }), easeIn],
    [0.48, P({ ...KNEEL, spine: [-0.25, 0.1, 0], head: [-0.25, 0, 0], uArmL: [-0.7, 0, 1.25], uArmR: [-0.7, 0, -1.25], _blade: 1.5, _p: -1.16, _y: -0.45, _z: -0.3 }), easeOut],
    [0.56, P({ ...KNEEL, spine: [-0.3, 0.1, 0], head: [-0.4, 0.3, 0], uArmL: [-0.6, 0, 1.25], uArmR: [-0.6, 0, -1.25], _blade: 1.5, _p: -1.36, _y: -0.5, _z: -0.3 }), smooth],
  ],
};

const BRUTE_STAND = P({ spine: [0.16, 0, 0], head: [-0.12, 0, 0], uArmL: [-0.22, -0.15, 0.32], fArmL: [-0.95, 0, 0], _shield: -0.2, uArmR: [-0.15, 0, -0.34], fArmR: [-0.6, 0, 0], _blade: 0.7, thighL: [-0.12, 0, 0.2], shinL: [0.24, 0, 0], thighR: [0.08, 0, -0.2], shinR: [0.22, 0, 0], _y: -0.07 });
const BRUTE_RAISED = P({ spine: [-0.3, -0.15, 0], chest: [-0.12, 0, 0], head: [0.12, 0.12, 0], uArmR: [-2.95, 0.05, -0.15], fArmR: [-0.8, 0, 0], _blade: -2.6, uArmL: [-0.3, -0.2, 0.42], fArmL: [-1.0, 0, 0], _shield: -0.15, thighL: [-0.3, 0, 0.22], shinL: [0.3, 0, 0], thighR: [0.24, 0, -0.2], shinR: [0.28, 0, 0], _y: -0.02 });
// the slam's contact: the mace head on the floor at the centre of the slam circle (sim/tuning.js ENEMY.brute.ahead, 0.9 m), tested
const BRUTE_IMPACT = P({ spine: [0.75, 0.1, 0], chest: [0.2, 0, 0], head: [-0.22, 0, 0], uArmR: [-0.5, 0.12, 0], fArmR: [-0.05, 0, 0], _blade: -0.4, uArmL: [0.22, -0.2, 0.6], fArmL: [-0.85, 0, 0], _shield: -0.6, thighL: [-0.88, 0, 0.24], shinL: [1.05, 0, 0], thighR: [0.26, 0, -0.2], shinR: [0.95, 0, 0], _y: -0.36, _z: 0 });
const BRUTE_HURT = P({ spine: [-0.24, 0.12, 0.06], chest: [-0.1, 0, 0], head: [-0.32, 0.1, 0.08], uArmL: [-0.2, -0.2, 0.45], fArmL: [-1.0, 0, 0], _shield: -0.3, uArmR: [0.25, 0, -0.55], fArmR: [-0.4, 0, 0], _blade: 1.0, thighL: [-0.1, 0, 0.2], shinL: [0.25, 0, 0], thighR: [0.2, 0, -0.18], shinR: [0.2, 0, 0], _y: -0.06, _z: -0.1, _p: -0.04 });
export const BRUTE = {
  stand: BRUTE_STAND,
  run: P({ spine: [0.26, 0, 0], head: [-0.18, 0, 0], uArmR: [-0.25, 0, -0.38], fArmR: [-0.75, 0, 0], _blade: 0.3 }, BRUTE_STAND),
  // the overhead slam: brace behind the shield, heave the mace up and back onto the toes, hold, then bring it down into the floor
  windup: BRUTE_RAISED,
  windupTrack: [
    [0, null],
    [0.16, P({ spine: [0.32, 0, 0], head: [-0.2, 0, 0], uArmL: [-0.9, -0.35, 0.2], fArmL: [-1.15, 0, 0], _shield: -0.3, uArmR: [0.35, 0, -0.4], fArmR: [-0.5, 0, 0], _blade: 1.0, thighL: [-0.4, 0, 0.22], shinL: [0.6, 0, 0], thighR: [0.15, 0, -0.2], shinR: [0.55, 0, 0], _y: -0.16 }, BRUTE_STAND), EASE_SNAP],
    [0.66, BRUTE_RAISED, smooth],
    [0.88, P({ spine: [-0.38, -0.18, 0], chest: [-0.16, 0, 0], uArmR: [-3.12, 0.05, -0.1], _blade: -2.9, _y: 0.02 }, BRUTE_RAISED), easeOut],
  ],
  attack: [
    [0, P({ spine: [-0.38, -0.18, 0], chest: [-0.16, 0, 0], uArmR: [-3.12, 0.05, -0.1], _blade: -2.9, _y: 0.02 }, BRUTE_RAISED)],
    [0.45, BRUTE_IMPACT, EASE_WHIP],
    [0.62, P({ spine: [0.8, 0.1, 0], _blade: -0.36, _y: -0.4 }, BRUTE_IMPACT), EASE_SNAP],
    [1, P({ spine: [0.73, 0.1, 0], _blade: -0.42, _y: -0.35 }, BRUTE_IMPACT), smooth],
  ],
  recover: [
    [0, P({ spine: [0.73, 0.1, 0], _blade: -0.42, _y: -0.35 }, BRUTE_IMPACT)],
    [0.42, P({ spine: [0.7, 0.05, 0], head: [-0.3, 0, 0], _blade: -0.45, _y: -0.34 }, BRUTE_IMPACT), smooth],
    [0.78, P({ spine: [0.3, 0, 0], uArmR: [-0.4, 0, -0.38], fArmR: [-0.95, 0, 0], _blade: 0.15, _y: -0.13 }, BRUTE_STAND), smooth],
    [1, BRUTE_STAND, smooth],
  ],
  block: P({ spine: [0.32, 0, 0], chest: [0.06, 0, 0], head: [0.12, 0, 0], uArmL: [-1.3, -0.5, 0], fArmL: [-0.95, 0, 0], _shield: -0.28, uArmR: [0.2, 0, -0.38], fArmR: [-0.6, 0, 0], _blade: 1.3, thighL: [-0.55, 0, 0.2], shinL: [0.75, 0, 0], thighR: [0.32, 0, -0.2], shinR: [0.65, 0, 0], _y: -0.18 }),
  hurtTrack: [
    [0, null],
    [0.12, BRUTE_HURT, EASE_SNAP],
    [0.45, P({ spine: [-0.1, 0.06, 0.03], _z: -0.08 }, BRUTE_HURT), smooth],
    [0.8, P({ spine: [0.24, 0, 0], _z: -0.05 }, BRUTE_STAND), smooth],
    [1, P({ _z: -0.05 }, BRUTE_STAND), smooth],
  ],
  // too heavy to be flung: rocks back, drops to the knees, then falls forward like a felled tree and shakes the floor
  dead: [
    [0, null],
    [0.1, P({ spine: [-0.3, 0.15, 0], head: [-0.45, 0, 0], _z: -0.12 }, BRUTE_HURT), EASE_SNAP],
    [0.28, P({ ...KNEEL, spine: [0.5, 0, 0], head: [0.3, 0, 0], uArmL: [-0.2, -0.1, 0.4], fArmL: [-0.8, 0, 0], _shield: 0.4, uArmR: [0.1, 0, -0.3], fArmR: [-0.3, 0, 0], _blade: 1.4 }), easeIn],
    [0.46, P({ ...KNEEL, spine: [0.6, 0, 0], head: [0.4, 0, 0], uArmL: [-1.4, 0, 0.6], fArmL: [-0.3, 0, 0], _shield: 0.6, uArmR: [-1.4, 0, -0.6], fArmR: [-0.3, 0, 0], _blade: 1.2, _p: 1.38, _y: -0.5, _z: 0.32 }), easeIn],
    [0.52, P({ ...KNEEL, spine: [0.55, 0, 0], head: [0.25, 0, 0], uArmL: [-1.5, 0, 0.7], fArmL: [-0.3, 0, 0], _shield: 0.6, uArmR: [-1.5, 0, -0.7], fArmR: [-0.3, 0, 0], _blade: 1.2, _p: 1.24, _y: -0.46, _z: 0.32 }), easeOut],
    [0.6, P({ ...KNEEL, spine: [0.6, 0, 0], head: [0.5, 0.3, 0], uArmL: [-1.45, 0, 0.7], fArmL: [-0.3, 0, 0], _shield: 0.6, uArmR: [-1.45, 0, -0.7], fArmR: [-0.3, 0, 0], _blade: 1.2, _p: 1.42, _y: -0.5, _z: 0.32 }), smooth],
  ],
};

const DANCER_STAND = P({ spine: [0.28, 0, 0], head: [-0.24, 0, 0], uArmL: [-0.55, 0, 0.8], fArmL: [-0.95, 0, 0], _shield: 0.55, uArmR: [-0.55, 0, -0.8], fArmR: [-0.95, 0, 0], _blade: 0.55, thighL: [-0.5, 0, 0.32], shinL: [0.78, 0, 0], thighR: [-0.12, 0, -0.32], shinR: [0.62, 0, 0], _y: -0.15 });
const DANCER_COIL = P({ spine: [0.42, -0.8, 0], chest: [0.12, -0.25, 0], head: [-0.24, 0.85, 0], uArmL: [-1.3, -0.65, 0], fArmL: [-1.05, 0, 0], _shield: -0.4, uArmR: [-1.3, 0.65, 0], fArmR: [-1.05, 0, 0], _blade: -0.4, thighL: [-0.85, 0, 0.36], shinL: [1.25, 0, 0], thighR: [-0.3, 0, -0.36], shinR: [1.05, 0, 0], _y: -0.3 });
const DANCER_THROUGH = P({ spine: [0.4, 0.62, 0], chest: [0.12, 0.25, 0], head: [-0.2, -0.5, 0], uArmL: [-1.25, 0.95, 1.1], fArmL: [-0.1, 0, 0], _shield: 0.15, uArmR: [-1.6, 0.25, -1.1], fArmR: [-0.08, 0, 0], _blade: 0.15, thighL: [-1.1, 0, 0.2], shinL: [0.6, 0, 0], thighR: [0.7, 0, -0.2], shinR: [0.3, 0, 0], _y: -0.2, _z: 0.42 });
const DANCER_HURT = P({ spine: [-0.3, 0.35, 0.1], chest: [-0.12, 0.1, 0], head: [-0.4, 0.2, 0.1], uArmL: [0.3, 0, 0.9], fArmL: [-0.5, 0, 0], uArmR: [0.3, 0, -0.9], fArmR: [-0.5, 0, 0], thighL: [-0.3, 0, 0.3], shinL: [0.5, 0, 0], thighR: [0.1, 0, -0.3], shinR: [0.4, 0, 0], _y: -0.08, _z: -0.15 });
export const DANCER = {
  stand: DANCER_STAND,
  run: P({ spine: [0.48, 0, 0], head: [-0.35, 0, 0], uArmL: [0.75, 0, 0.55], uArmR: [0.75, 0, -0.55], fArmL: [-0.35, 0, 0], fArmR: [-0.35, 0, 0], _y: -0.09 }, DANCER_STAND),
  // the lunge: coil low with the blades crossed, hold, then explode forward through the prince with both blades sweeping across;
  // the momentum carries her round in a full whirl before she lands back in her crouch (the recovery is where she is open)
  windup: DANCER_COIL,
  windupTrack: [
    [0, null],
    [0.22, P({ spine: [0.42, -0.45, 0], head: [-0.3, 0.45, 0], _y: -0.24 }, DANCER_COIL), EASE_SNAP],
    [0.7, DANCER_COIL, smooth],
    [0.88, P({ spine: [0.46, -0.92, 0], chest: [0.14, -0.3, 0], _y: -0.34 }, DANCER_COIL), easeOut],
  ],
  attack: [
    [0, P({ spine: [0.46, -0.92, 0], chest: [0.14, -0.3, 0], _y: -0.34 }, DANCER_COIL)],
    [0.4, P({ spine: [0.36, 0.1, 0], chest: [0.1, 0, 0], head: [-0.22, 0, 0], uArmL: [-1.55, 0.3, 0.75], fArmL: [-0.1, 0, 0], _shield: 0.1, uArmR: [-1.55, -0.3, -0.75], fArmR: [-0.1, 0, 0], _blade: 0.1, thighL: [-1.05, 0, 0.2], shinL: [0.6, 0, 0], thighR: [0.65, 0, -0.2], shinR: [0.3, 0, 0], _y: -0.18, _z: 0.45 }), EASE_WHIP],
    [1, DANCER_THROUGH, easeOut],
  ],
  recover: [
    [0, DANCER_THROUGH],
    [0.42, P({ spine: [0.2, 0, 0], chest: [0.05, 0, 0], head: [-0.15, 0, 0], uArmL: [-0.25, 0, 1.4], fArmL: [-0.1, 0, 0], _shield: 1.2, uArmR: [-0.25, 0, -1.4], fArmR: [-0.1, 0, 0], _blade: 1.2, thighL: [-0.3, 0, 0.25], shinL: [0.4, 0, 0], thighR: [-0.1, 0, -0.25], shinR: [0.35, 0, 0], _y: -0.06, _z: 0.42 }), smooth],
    [0.66, P({ spine: [0.42, 0, 0], _y: -0.26, _z: 0.42 }, DANCER_STAND), EASE_SNAP],
    [1, P({ _z: 0.42 }, DANCER_STAND), smooth],
  ],
  hurtTrack: [
    [0, null],
    [0.16, DANCER_HURT, EASE_SNAP],
    [0.55, P({ spine: [-0.1, 0.2, 0.05], _z: -0.12 }, DANCER_HURT), smooth],
    [1, P({ _z: -0.1 }, DANCER_STAND), smooth],
  ],
  // spun by the blow, she crumples sideways and lies curled
  dead: [
    [0, null],
    [0.1, P({ spine: [-0.35, 0.7, 0.15], head: [-0.45, 0.4, 0.15], _z: -0.18, _yaw: 0.9 }, DANCER_HURT), EASE_SNAP],
    [0.3, P({ ...KNEEL, spine: [0.5, 0.4, 0.2], head: [0.4, 0.2, 0], uArmL: [0.1, 0, 0.4], fArmL: [-1.0, 0, 0], uArmR: [0.1, 0, -0.4], fArmR: [-1.0, 0, 0], _yaw: 1.3, _r: 0.25 }), easeIn],
    [0.46, P({ ...KNEEL, spine: [0.6, 0.4, 0.25], head: [0.5, 0.3, 0], uArmL: [-1.0, 0, 0.9], fArmL: [-0.6, 0, 0], uArmR: [-0.6, 0, -0.6], fArmR: [-1.0, 0, 0], _yaw: 1.45, _p: 1.1, _r: 0.55, _y: -0.5, _z: 0.2 }), easeIn],
    [0.52, P({ ...KNEEL, spine: [0.55, 0.4, 0.25], head: [0.4, 0.3, 0], uArmL: [-1.1, 0, 1.0], fArmL: [-0.6, 0, 0], uArmR: [-0.7, 0, -0.6], fArmR: [-1.0, 0, 0], _yaw: 1.45, _p: 0.98, _r: 0.5, _y: -0.46, _z: 0.2 }), easeOut],
    [0.6, P({ ...KNEEL, spine: [0.65, 0.4, 0.25], head: [0.6, 0.4, 0], uArmL: [-1.0, 0, 0.95], fArmL: [-0.6, 0, 0], uArmR: [-0.6, 0, -0.6], fArmR: [-1.0, 0, 0], _yaw: 1.45, _p: 1.14, _r: 0.56, _y: -0.5, _z: 0.2 }), smooth],
  ],
};

const GENERIC_HURT = P({ spine: [-0.3, 0.1, 0], chest: [-0.12, 0, 0], head: [-0.3, 0, 0], uArmL: [0.3, 0, 0.6], fArmL: [-0.5, 0, 0], uArmR: [0.3, 0, -0.6], fArmR: [-0.5, 0, 0], _z: -0.12 });
const GENERIC_KNEEL = P({ spine: [0.6, 0, 0], chest: [0.2, 0, 0], head: [0.6, 0, 0], uArmL: [-0.3, 0, 0.15], uArmR: [-0.3, 0, -0.15], thighL: [-1.4, 0, 0.12], shinL: [2.2, 0, 0], thighR: [-0.25, 0, -0.1], shinR: [1.9, 0, 0], _y: -0.42 });
export const COMMON = {
  hurt: GENERIC_HURT,
  dead: [
    [0, GENERIC_HURT],
    [0.3, GENERIC_KNEEL, easeOut],
    [1, P({ _p: 1.3, _y: -0.45, _z: 0.2 }, GENERIC_KNEEL), easeIn],
  ],
  rise: [
    [0, P({ _y: -1.9 }, GENERIC_KNEEL)],
    [0.6, P({ _y: -0.1 }, GENERIC_KNEEL), easeOut],
    [1, null],
  ],
};

export const VISHASURA = {
  stand: P({ hips: [0, 0, 0.05], spine: [0.02, 0.1, -0.04], head: [-0.08, -0.15, 0.08], uArmR: [-0.35, 0, -0.42], fArmR: [-0.95, 0, 0], handR: [1.3, 0, 0.42], uArmL: [0.25, 0, 0.55], fArmL: [-1.55, 0, 0], handL: [0, 0, 0.3], thighL: [-0.12, 0, 0.12], shinL: [0.2, 0, 0], thighR: [0.05, 0, -0.04], shinR: [0, 0, 0] }),
};
VISHASURA.talk = P({ head: [-0.12, -0.05, 0.04], uArmL: [-0.95, 0.25, 0.45], fArmL: [-0.85, 0, 0], handL: [0.3, 0, 0] }, VISHASURA.stand);
VISHASURA.run = P({ spine: [0.2, 0, 0], hips: [0, 0, 0], head: [-0.1, 0, 0], uArmL: [0.1, 0, 0.2], fArmL: [-0.6, 0, 0] }, VISHASURA.stand);

const SEAT = { thighL: [-1.5, 0, 0.14], shinL: [1.45, 0, 0], thighR: [-1.5, 0, -0.14], shinR: [1.45, 0, 0], _y: -0.42 };
export const YAMA = {
  stand: P({ ...SEAT, spine: [-0.04, 0, 0], head: [0.06, 0, 0], uArmR: [-0.45, 0, -0.4], fArmR: [-0.95, 0, 0], handR: [1.4, 0, 0.4], uArmL: [-0.45, 0, 0.22], fArmL: [-1.05, 0, 0], handL: [0.6, 0, 0] }),
};
YAMA.talk = P({ head: [-0.02, 0, 0], spine: [0.05, 0, 0], uArmL: [-1.15, 0.2, 0.35], fArmL: [-0.8, 0, 0], handL: [0.3, 0, 0] }, YAMA.stand);

export const CHITRA = {
  stand: P({ spine: [0.2, 0, 0], chest: [0.05, 0, 0], head: [0.45, 0, 0], uArmL: [-0.45, -0.45, 0.1], fArmL: [-1.35, 0, 0], handL: [0.3, 0.2, 0], uArmR: [-0.5, 0.35, -0.1], fArmR: [-1.25, 0, 0], handR: [0.4, 0, 0], thighL: [-0.05, 0, 0.06], thighR: [0.05, 0, -0.06] }),
};
CHITRA.talk = P({ spine: [0.05, 0, 0], head: [-0.12, 0, 0], uArmR: [-0.9, 0.3, -0.35], fArmR: [-0.9, 0, 0] }, CHITRA.stand);

export const DUMMY = { stand: P({}) };

/** Which pose set a kind uses. */
export function familyOf(kind) {
  switch (kind) {
    case 'prince':
    case 'player':
      return 'hero';
    case 'brute':
      return 'brute';
    case 'dancer':
      return 'dancer';
    case 'vishasura':
      return 'vishasura';
    case 'yama':
      return 'yama';
    case 'chitragupta':
      return 'chitra';
    case 'dummy':
      return 'dummy';
    default:
      return 'spear';
  }
}

const SETS = { hero: HERO, spear: SPEAR, brute: BRUTE, dancer: DANCER, vishasura: VISHASURA, yama: YAMA, chitra: CHITRA, dummy: DUMMY };

// the prince's set for a weapon (moves/<id>.js over the Khadga's HERO), built once on first use; an unknown weapon is the Khadga
const heroSets = new Map();
const LIB = Object.freeze({ P, HERO, HERO_STAND, B, R_Y, R_Z, R_S, R_P, R_YAW, R_ROLL, HALF_PI, easeIn, easeOut, smooth, lunge, lungeR });
export function heroSet(weapon) {
  if (!heroSets.has(weapon)) {
    const build = MOVE_BUILDERS[weapon];
    let own = {};
    try {
      own = build ? build(LIB) || {} : {};
    } catch (err) {
      console.warn(`[eternal-wars] the ${weapon}'s moves failed to build, the Khadga's are used`, err);
    }
    heroSets.set(weapon, Object.freeze({ ...HERO, ...own, id: weapon }));
  }
  return heroSets.get(weapon);
}

const STRIKES = ['strike1', 'strike2', 'strike3', 'strike4', 'strike5'];

/** The enemies' own action lengths (s): the sim's (sim/tuning.js ENEMY windup / attackT / recover / flinch; a test keeps them equal),
 * so a strike's snap, overshoot and settle play whole instead of being cut when the sim moves on. */
export const ENEMY_DUR = Object.freeze({
  spear: Object.freeze({ windup: 0.7, attack: 0.15, recover: 0.45, stagger: 0.3, hurt: 0.3 }),
  brute: Object.freeze({ windup: 0.9, attack: 0.2, recover: 0.9, stagger: 0.6, hurt: 0.6 }),
  dancer: Object.freeze({ windup: 0.45, attack: 0.14, recover: 0.8, stagger: 0.22, hurt: 0.22 }),
});

/** A clip's length (s) for a family: the enemy's own when it has one, else DUR. */
export function clipDur(family, clip) {
  return ENEMY_DUR[family]?.[clip] ?? DUR[clip] ?? 0.4;
}

/**
 * Default action lengths (s) when the sim does not say (entity.actionDur wins). The prince's follow sim/tuning.js PLAYER: swings 17 / 24
 * / 42 frames, the cast 0.25 s, the dash 0.2 s, the flinch 0.22 s, the special's lunge + recovery 0.15 + 0.3 s.
 */
export const DUR = { strike1: 17 / 60, strike2: 24 / 60, strike3: 42 / 60, cast: 0.25, dash: 0.2, hurt: 0.22, attack: 0.4, windup: 0.6, recover: 0.4, stagger: 0.4, dead: 0.9, rise: 1.4, release: 0.45, spawn: 0.8 };

/**
 * The prince's swings on the sim's clock. Per clip: u0 = where in the clip (0..1) a swing starts (its wind-up already under way: the
 * sim's wind-up is only 4-15 frames) and hit = where the Khadga's tip crosses the front (measured by forward kinematics in
 * hero-reach.test.js). heroSwingU(clip, t, hitAt, dur) maps the sim's time in a swing to the clip so the blade crosses the front on the
 * sim's active frame exactly, then follows through to the end of the swing. The baked model clips are the same tracks, so the 3D prince
 * is driven through the same map.
 */
export const HERO_SWING = Object.freeze({
  strike1: Object.freeze({ u0: 0.2, hit: 0.483 }),
  strike2: Object.freeze({ u0: 0.2, hit: 0.444 }),
  strike3: Object.freeze({ u0: 0.15, hit: 0.54 }),
});
/** The swing map of a weapon's strikes (the Khadga's HERO_SWING, or moves/<id>.js `swing`; null = its tracks run on the sim's clock). */
export function swingOf(weapon) {
  if (!weapon || weapon === 'khadga') return HERO_SWING;
  return heroSet(weapon).swing || null;
}
export function heroSwingU(clip, t, hitAt, dur, map = HERO_SWING) {
  const k = map?.[clip];
  if (!k || !(hitAt > 0) || !(dur > hitAt)) return clamp01(t / (dur || DUR[clip] || 0.4));
  if (t <= hitAt) return k.u0 + (k.hit - k.u0) * clamp01(t / hitAt);
  return k.hit + (1 - k.hit) * clamp01((t - hitAt) / (dur - hitAt));
}

/** The special's wind-up before the slam (sim/tuning.js PLAYER.special.windup): the gather pose is reached in it, a hold powers it up. */
export const HERO_SPECIAL_WINDUP = 0.1;

/**
 * The animation "clip" an entity is in, from its sim fields: one of
 * idle run strike1 strike2 strike3 dash cast special release hurt dead rise talk windup attack recover stagger block spawn.
 * v: { action, combo, speed, rising, talking, releasing, spawning, alive } (the actor's view of the entity).
 */
export function clipOf(v) {
  if (v.rising) return 'rise';
  if (v.spawning) return 'spawn';
  if (v.alive === false || v.action === 'dead') return 'dead';
  if (v.releasing) return 'release';
  switch (v.action) {
    case 'strike':
      return STRIKES[Math.min(5, Math.max(1, v.combo || 1)) - 1];
    case 'run':
    case 'move':
      return 'run';
    case 'dash':
    case 'cast':
    case 'hurt':
    case 'windup':
    case 'attack':
    case 'recover':
    case 'stagger':
    case 'block':
      return v.action;
    case 'special':
      return 'special';
    default:
      if (v.talking) return 'talk';
      return (v.speed || 0) > 0.4 ? 'run' : 'idle';
  }
}

const tmpA = new Float32Array(PL);

/**
 * The target pose for a clip at time t (s in the clip) for a family. Writes into out and returns it. Pure.
 * ex: { speed, charge, telegraphT, dur } extra inputs.
 */
export function clipPose(out, family, clip, t, ex = {}) {
  const set = family === 'hero' && ex.weapon ? heroSet(ex.weapon) : SETS[family] || SPEAR;
  const stand = set.stand;
  const dur = ex.dur || clipDur(family, clip);
  const u = clamp01(t / dur);
  const track = (tr) => {
    // a track whose first or last pose is null starts or ends at the stand pose
    const first = tr[0][1] || stand;
    const last = tr[tr.length - 1][1] || stand;
    if (first === tr[0][1] && last === tr[tr.length - 1][1]) return sampleTrack(out, tr, u);
    const fixed = tr.map(([k, p, e], i) => [k, p || (i === 0 ? first : last), e]);
    return sampleTrack(out, fixed, u);
  };
  switch (clip) {
    case 'run':
      out.set(set.run || stand);
      return out;
    case 'strike1':
    case 'strike2':
    case 'strike3':
    case 'strike4':
    case 'strike5':
      if (set[clip]) return track(set[clip]);
      if (set.attack) return track(set.attack);
      break;
    case 'dash':
      // a dash track (launch, glide, recovery) when the set has one, else its one dash pose
      if (set.dashTrack) return track(set.dashTrack);
      out.set(set.dash || set.run || stand);
      return out;
    case 'cast':
      if (set.cast) return track(set.cast);
      break;
    case 'special':
      // ex.gather (0..1, the wind-up's progress; 1 when not given, as in the baked loop) brings in 3/4 of the pose, the charge the rest
      if (set.charge) return blendPose(out, stand, set.charge, smooth(clamp01((ex.gather ?? 1) * (0.75 + 0.25 * (ex.charge ?? 1)))));
      if (set.windup) return out.set(set.windup), out;
      break;
    case 'release':
      // a release in several beats (the katar's three-hit burst) when the set has a track, else its one blow pose
      if (set.releaseTrack) return track(set.releaseTrack);
      if (set.release) {
        if (u < 0.25) return blendPose(out, set.charge, set.release, easeIn(u / 0.25));
        out.set(set.release);
        if (u > 0.7) blendPose(out, set.release, stand, smooth((u - 0.7) / 0.3));
        return out;
      }
      break;
    case 'windup': {
      const wu = clamp01(ex.telegraphT != null ? ex.telegraphT : u);
      if (set.windupTrack) {
        sampleTrack(out, set.windupTrack.map(([k, p, e], i) => [k, p || stand, e]), wu);
        // the held extreme trembles (the last beat of the telegraph: it is about to go)
        const k = clamp01((wu - 0.84) / 0.16) * 0.035;
        if (k > 0) {
          const s = Math.sin(wu * Math.PI * 2 * 11);
          out[B.spine * 3] += s * k;
          out[B.chest * 3 + 1] -= s * k * 0.8;
          out[B.uArmR * 3] -= s * k * 1.2;
          out[R_Y] -= Math.abs(s) * k * 0.3;
        }
        return out;
      }
      const w = set.windup;
      if (w) return blendPose(out, stand, w, easeOut(clamp01(wu * 1.4)));
      break;
    }
    case 'attack':
      if (set.attack) {
        const tr = set.attack;
        const fixed = tr[0][1] ? tr : [[0, set.windup || stand], ...tr.slice(1)];
        return track(fixed);
      }
      break;
    case 'recover':
      if (set.recover) {
        track(set.recover);
        // the twin-blade dancer's lunge carries her round one whole turn (she ends facing where she started)
        if (family === 'dancer') out[R_YAW] += Math.PI * 2 * easeOut(clamp01(u / 0.62));
        return out;
      }
      if (set.attack) {
        const tr = set.attack;
        return blendPose(out, tr[tr.length - 1][1] || stand, stand, smooth(u));
      }
      break;
    case 'block':
      if (set.block) return blendPose(out, stand, set.block, easeOut(clamp01(u * 3)));
      break;
    case 'hurt':
    case 'stagger':
      if (set.hurtTrack) return track(set.hurtTrack);
      return blendPose(out, stand, set.hurt || COMMON.hurt, Math.sin(Math.PI * Math.min(1, u)) * 0.9 + (u < 0.5 ? 0.1 : 0));
    case 'dead':
      if (family === 'dummy') return out.set(stand), out;
      return track(set.dead || COMMON.dead);
    case 'rise':
      return track(set.rise || COMMON.rise);
    case 'spawn':
      return track(COMMON.rise);
    case 'talk':
      if (set.talk) return out.set(set.talk), out;
      break;
    default:
      break;
  }
  out.set(stand);
  return out;
}

/**
 * Procedural layers on top of a pose (pure): the run cycle (phase in radians, amount 0..1), breathing, talking gestures.
 * time: s since the actor appeared (for breathing / gestures).
 */
export function addLayers(out, family, clip, { phase = 0, amount = 0, time = 0, talk = 0, hurt = 0, stop = 0, weapon = null } = {}) {
  if (family === 'hero' && (clip === 'run' || clip === 'idle')) {
    if (clip === 'run') heroRun(out, phase, amount, weapon);
    // the weapon's own life in its stance (the katar's bounce on the toes, ...): moves/<id>.js idle(out, time, a)
    if (clip === 'idle' && weapon && weapon !== 'khadga') {
      const il = heroSet(weapon).idle;
      if (il) il(out, time, 1 - stop);
    }
    // the stop: the lead foot plants, the body rocks back over it and the blade swings through to guard (stop 1 -> 0 over the settle);
    // the Khadga's only: another weapon has its own stance and grip (the gada's fists would slide off its haft)
    if (stop > 0.001 && (!weapon || weapon === 'khadga')) {
      const k = Math.sin(stop * Math.PI) * 0.6 + stop * 0.4;
      out[B.thighL * 3] -= 0.32 * k;
      out[B.shinL * 3] += 0.22 * k;
      out[B.thighR * 3] += 0.25 * k;
      out[B.spine * 3] -= 0.2 * k;
      out[R_Y] -= 0.035 * k;
      out[B.uArmR * 3] -= 0.25 * k;
      out[B.handR * 3] += 0.35 * k;
    }
  } else if (amount > 0.001) {
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    const a = amount;
    const legA = family === 'brute' ? 0.55 : 0.75;
    out[B.thighL * 3] += -s * legA * a;
    out[B.thighR * 3] += s * legA * a;
    out[B.shinL * 3] += Math.max(0, c) * 1.0 * a + 0.15 * a;
    out[B.shinR * 3] += Math.max(0, -c) * 1.0 * a + 0.15 * a;
    out[B.uArmL * 3] += s * 0.55 * a;
    if (family !== 'hero' || clip === 'run') out[B.uArmR * 3] += -s * (family === 'hero' ? 0.25 : 0.45) * a;
    out[B.hips * 3 + 1] += s * 0.12 * a;
    out[B.chest * 3 + 1] += -s * 0.14 * a;
    out[R_Y] += (Math.abs(c) * 0.07 - 0.03) * a;
  }
  // breathing (and a slow weight shift) everywhere
  const br = Math.sin(time * 2.1);
  out[B.chest * 3] += br * 0.025;
  out[B.uArmL * 3 + 2] += br * 0.02;
  out[B.uArmR * 3 + 2] -= br * 0.02;
  out[B.head * 3] += Math.sin(time * 0.7) * 0.03;
  if (talk > 0.001) {
    const g = Math.sin(time * 5.3) * 0.5 + Math.sin(time * 3.1) * 0.5;
    out[B.head * 3] += g * 0.08 * talk;
    out[B.head * 3 + 1] += Math.sin(time * 1.9) * 0.12 * talk;
    const arm = family === 'chitra' ? B.uArmR : B.uArmL;
    out[arm * 3] += Math.sin(time * 2.7) * 0.25 * talk;
    out[(arm + 1) * 3] += Math.sin(time * 3.4 + 1) * 0.2 * talk;
  }
  // the enemies' idles are never still: the brute's shoulders heave, the dancer bounces on her toes, the spearman shifts his weight
  // (periods that divide the 4 s idle loop, so a baked loop has no seam)
  if (clip === 'idle' && amount <= 0.001) {
    const w = (Math.PI * 2) / 4;
    if (family === 'brute') {
      const h = Math.sin(time * w * 3);
      out[B.chest * 3] -= h * 0.05;
      out[B.uArmL * 3 + 2] += h * 0.04;
      out[B.uArmR * 3 + 2] -= h * 0.04;
      out[R_Y] += h * 0.012;
    } else if (family === 'dancer') {
      const h = Math.abs(Math.sin(time * w * 4));
      out[R_Y] += h * 0.035 - 0.02;
      out[B.thighL * 3] -= h * 0.08;
      out[B.shinL * 3] += h * 0.12;
      out[B.thighR * 3] -= h * 0.08;
      out[B.shinR * 3] += h * 0.12;
      out[B.uArmL * 3 + 1] += Math.sin(time * w * 2) * 0.12;
      out[B.uArmR * 3 + 1] += Math.sin(time * w * 2) * 0.12;
    } else if (family === 'spear') {
      const h = Math.sin(time * w);
      out[B.hips * 3 + 2] += h * 0.05;
      out[B.spine * 3 + 2] -= h * 0.04;
      out[B.head * 3 + 1] += Math.sin(time * w * 2) * 0.1;
    }
  }
  if (family === 'chitra' && clip !== 'talk') {
    // the stylus scratching at the palm leaves
    out[B.fArmR * 3 + 1] += Math.sin(time * 9) * 0.12;
    out[B.handR * 3] += Math.sin(time * 13) * 0.15;
  }
  if (hurt > 0.001) {
    out[B.spine * 3] -= 0.25 * hurt;
    out[B.head * 3] -= 0.2 * hurt;
    out[R_Z] -= 0.06 * hurt;
  }
  return out;
}

/** Run-cycle phase speed (rad/s) for a ground speed (m/s): one cycle (two steps) covers STRIDE m, so feet do not skate. */
export const STRIDE = Object.freeze({ hero: 2.6, default: 1.7 });
export function runPhaseRate(speed, scale = 1, family = null) {
  return (speed / ((STRIDE[family] || STRIDE.default) * scale)) * Math.PI * 2;
}

/**
 * The prince's sprint (pure; amount 0..1 blends it in): each leg sweeps -0.75..0.75 rad (forward = negative), straight-ish under the body
 * through its stance and tucked high (heel to the seat) through its swing; the pelvis sinks at mid-stance and turns with the forward leg
 * while the shoulders turn against it; the free (left) arm pumps against the left leg; the blade arm rides back with a small sway.
 * phase 0 = the left foot's contact.
 */
export function heroRun(out, phase, a, weapon = null) {
  if (!(a > 0.001)) return out;
  const set = (i, v) => (out[i] += (v - out[i]) * a);
  const leg = (thigh, shin, p) => {
    const c = Math.cos(p);
    const sw = Math.sin(p);
    set(thigh * 3, -0.75 * c + 0.06);
    // stance (p in 0..pi): a soft knee, deepest at mid-stance; swing (pi..2 pi): the high tuck
    set(shin * 3, sw >= 0 ? 0.22 + 0.38 * sw : 0.22 + 1.6 * Math.pow(-sw, 1.3));
  };
  leg(B.thighL, B.shinL, phase);
  leg(B.thighR, B.shinR, phase + Math.PI);
  const c = Math.cos(phase);
  const c2 = Math.cos(phase * 2);
  set(R_Y, -0.03 + 0.032 * c2); // lowest at mid-stance, highest around the contacts
  set(B.hips * 3 + 1, -0.17 * c); // the pelvis turns with the forward leg
  set(B.hips * 3 + 2, 0.04 * Math.sin(phase * 2));
  set(B.chest * 3 + 1, 0.26 * c); // the shoulders against it
  set(B.spine * 3, 0.34 + 0.035 * c2);
  set(B.head * 3 + 1, -0.08 * c); // the head steadies against the shoulders
  set(B.uArmL * 3, 0.78 * c); // the free arm pumps against the left leg (back while it is forward)
  set(B.fArmL * 3, -1.25 - 0.25 * c);
  set(B.uArmR * 3, 0.45 - 0.12 * c);
  set(B.uArmR * 3 + 2, -0.2);
  set(B.fArmR * 3, -0.3 - 0.06 * c);
  // the blade trails back and DOWN, close to the leg (the sprint's forward lean adds ~0.5 rad, so 1.7 in the chest is ~2.2 in the world)
  out[B.handR * 3] = 1.7 + 0.05 * Math.sin(phase) - out[B.uArmR * 3] - out[B.fArmR * 3];
  // another weapon carries itself its own way (the gada on the shoulder, the bow low in the left hand, ...)
  const carry = weapon && weapon !== 'khadga' ? heroSet(weapon).carry : null;
  if (carry) carry(out, phase, a);
  return out;
}

/**
 * A critically damped spring, in place on s = { x, v }: one step toward target. Pure, frame-rate independent enough for dt <= 0.05.
 * Returns s.x.
 */
export function spring(s, target, stiffness, dt) {
  const w = stiffness;
  const f = 1 + 2 * dt * w;
  const oo = w * w;
  const hoo = dt * oo;
  const hhoo = dt * hoo;
  const det = 1 / (f + hhoo);
  const x = det * (f * s.x + dt * s.v + hhoo * target);
  const v = det * (s.v + hoo * (target - s.x));
  s.x = x;
  s.v = v;
  return x;
}

/**
 * Cloth-chain state for the trailing sash / cloak / hair: three bones lagging more and more.
 * update(chain, localVelX, localVelZ, turnRate, dt, time) -> writes chain.out [pitch0, roll0, pitch1, roll1, pitch2, roll2] (LOCAL angles).
 */
export function createChain() {
  return {
    p: [{ x: 0, v: 0 }, { x: 0, v: 0 }, { x: 0, v: 0 }],
    r: [{ x: 0, v: 0 }, { x: 0, v: 0 }, { x: 0, v: 0 }],
    hair: { x: 0, v: 0 },
    out: new Float32Array(7),
  };
}

const CHAIN_K = [14, 9, 6];
export function updateChain(ch, vx, vz, turn, dt, time, { rest = 0.12, gain = 0.16, max = 1.45 } = {}) {
  // forward speed swings the cloth back (positive pitch = toward -z); sideways speed and turning swing it across
  const fwd = Math.max(-2, Math.min(14, vz));
  const flutter = Math.min(1, Math.abs(fwd) / 8);
  let prevP = 0;
  let prevR = 0;
  for (let i = 0; i < 3; i++) {
    const tgtP = Math.min(max, rest + fwd * gain * (1 + i * 0.25)) + Math.sin(time * 11 - i * 1.3) * 0.12 * flutter;
    const tgtR = Math.max(-0.9, Math.min(0.9, -vx * 0.1 - turn * 0.12)) + Math.sin(time * 7 - i) * 0.05 * flutter;
    const p = spring(ch.p[i], tgtP, CHAIN_K[i], dt);
    const r = spring(ch.r[i], tgtR, CHAIN_K[i], dt);
    ch.out[i * 2] = p - prevP;
    ch.out[i * 2 + 1] = r - prevR;
    prevP = p;
    prevR = r;
  }
  ch.out[6] = spring(ch.hair, Math.min(0.7, Math.max(-0.2, fwd * 0.07)), 10, dt);
  return ch.out;
}
