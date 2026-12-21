// The Dhanush (moves/index.js describes what a builder may return): the prince as an archer, the bow in his LEFT hand.
// Every shot reads in the archer's beats: NOCK (the bow comes up in front, the right hand takes the string), DRAW (side-on: the bow arm
// pushes out at the target while the right hand pulls back, the elbow high behind), RELEASE on the sim's active frame (the swing map
// below puts it there exactly), FOLLOW-THROUGH (the string hand flies back beside the neck, the bow rolls forward in the hand).
// The two quick shots snap to the chin; the third is the art's pose (w02-weapon-poses.png, figure 3): a deep draw held to the cheek,
// then loosed with a recoil step. The volley (the special) raises and cants the bow for a wide draw and looses the fan.
// The bowstring and the nocked arrow live in heldUpdate (dhanush-string.js): the string's middle follows the drawing hand while it holds
// the string and twangs back to rest when it lets go, the limbs flex with it; the arrow sits on the string from the nock to the release.
// The divine cast is thrown from the free right hand.
import { createStringRig } from './dhanush-string.js';

const HALF_PI = Math.PI / 2;
// the painted bow in the hand's socket frame (held.js; the mesh turned a quarter about its limbs so its string side is +y): the grip at
// the origin, the upper limb along +z, the string BRACE m from the grip at rest between the notches at STRING_TOP / STRING_BOTTOM (z).
// Measured from the drawing: the string's ends in scripts/ew/models/weapons.d/dhanush.json's crop through weapon_mesh.py's frame.
export const BRACE = 0.194;
const STRING_TOP = 0.619;
const STRING_BOTTOM = -0.631;

// ---- the bodies (sparse poses, the bow arm included; the drawing arm comes from RA below). Exported for the pose tools.
// side-on: the hips, spine and chest turn the chest ~83 deg to the right so the left shoulder points at the target, the head turns back
const SIDE = { hips: [0, -0.55, 0], spine: [0.08, -0.45, 0], chest: [0, -0.45, 0], head: [-0.05, 1.25, 0] };
// the archer's feet: across the line of the shot (the left foot toward the target), knees soft
const SIDE_LEGS = { thighL: [-0.5, 0, 0.14], shinL: [0.6, 0, 0], thighR: [0.2, 0, -0.16], shinR: [0.3, 0, 0], _y: -0.07 };
const DEEP_LEGS = { thighL: [-0.55, 0, 0.27], shinL: [0.75, 0, 0], thighR: [0.2, 0, -0.3], shinR: [0.36, 0, 0], _y: -0.11 };
// the bow arm out at the target, the bow upright, its string side square to the shot
const BOW_UP = { uArmL: [-1.92, 1.275, 0], fArmL: [-0.05, 0, 0], handL: [0, 0, 0.17], _shield: -HALF_PI };
const VOLLEY_LEGS = DEEP_LEGS;
/** A sparse pose part way from a to b (every channel either names; a channel only one names is kept as it is). */
export function mix(a, b, t) {
  const out = { ...a, ...b };
  for (const key of Object.keys(out)) {
    const x = a[key];
    const y = b[key];
    if (x == null || y == null) continue;
    out[key] = Array.isArray(x) ? x.map((v, i) => v + (y[i] - v) * t) : x + (y - x) * t;
  }
  return out;
}

const BODY_KEYS = {
  // the idle: the weight low and a little side-on, the bow held low and forward in the left hand, the right hand by the hip (the quiver)
  STAND: {
    hips: [0, -0.35, 0], spine: [0.18, -0.25, 0], chest: [0.06, -0.2, 0], head: [-0.14, 0.7, 0],
    uArmL: [-0.55, 0.45, 0.25], fArmL: [-0.7, 0, 0], handL: [0, 0, 0.17], _shield: -1.05,
    uArmR: [0.3, 0, -0.32], fArmR: [-0.9, 0, 0], handR: [0.3, 0, 0],
    thighL: [-0.7, 0.1, 0.16], shinL: [0.95, 0, 0], thighR: [0.08, -0.1, -0.15], shinR: [0.6, 0, 0], _y: -0.125,
  },
  // the nock: the bow raised in front, its arm still bent, the body turning; the right hand takes the string
  NOCK: { hips: [0, -0.2, 0], spine: [0.1, -0.15, 0], chest: [0.02, -0.1, 0], head: [-0.05, 0.4, 0], uArmL: [-0.95, -0.1, 0], fArmL: [-1.25, 0, 0], handL: [0, 0, 0.17], _shield: -HALF_PI, ...SIDE_LEGS },
  QUICK: { ...SIDE, ...BOW_UP, ...SIDE_LEGS },
  QUICK_LOOSE: { ...SIDE, ...BOW_UP, _shield: -1.42, ...SIDE_LEGS },
  // the second quick shot canted (the bow tilted across the shot): the same draw, another silhouette
  CANT: { ...SIDE, ...BOW_UP, handL: [0, -0.45, 0.17], ...SIDE_LEGS },
  CANT_LOOSE: { ...SIDE, ...BOW_UP, handL: [0, -0.45, 0.17], _shield: -1.42, ...SIDE_LEGS },
  AIM: { ...SIDE, ...BOW_UP, _shield: -1.5, ...SIDE_LEGS },
  // the full draw (the art's pose): lower and wider, the head tipped to the string
  FULL: { ...SIDE, spine: [0.04, -0.47, 0], head: [-0.02, 1.25, -0.08], ...BOW_UP, ...DEEP_LEGS },
  FULL_LOOSE: { ...SIDE, spine: [-0.06, -0.47, 0], head: [-0.1, 1.2, -0.04], ...BOW_UP, uArmL: [-1.75, 1.3, 0], _shield: -1.3, ...DEEP_LEGS },
  // the volley: the bow raised and canted, a wide draw; then loosed, the bow arm sweeping across the fan
  CHARGE: { ...SIDE, spine: [-0.06, -0.45, 0], head: [-0.2, 1.2, 0], uArmL: [-2.02, 1.275, 0], fArmL: [-0.05, 0, 0], handL: [0, -0.5, 0.17], _shield: -2.07, ...VOLLEY_LEGS },
  RELEASE: { ...SIDE, spine: [-0.12, -0.4, 0], head: [-0.24, 1.1, 0], uArmL: [-1.95, 1.55, 0], fArmL: [-0.05, 0, 0], handL: [0, -0.5, 0.17], _shield: -1.9, ...VOLLEY_LEGS },
};
const NOCK2 = { ...BODY_KEYS.NOCK, handL: [0, -0.2, 0.17] };
export const BODY = {
  ...BODY_KEYS,
  NOCK2,
  // half drawn: the bow arm on its way out, the hand travelling back along the shot (keeps the hand on the string's plane)
  QUICK_HALF: mix(BODY_KEYS.NOCK, BODY_KEYS.QUICK, 0.5),
  CANT_HALF: mix(NOCK2, BODY_KEYS.CANT, 0.5),
  FULL_HALF: mix(BODY_KEYS.NOCK, BODY_KEYS.FULL, 0.5),
};

// where the right hand's string contact goes for each key (hand: the bow's socket frame; handRel: metres from the right shoulder, world
// axes with the shot along +z, x toward the back, y up: the follow-throughs, the hand flung back beside the neck) and where its elbow
// should sit (elbowRel, the same axes); the pose tools solve RA from these, each key seeded from `seed`
export const HAND = {
  NOCK: { hand: [0, BRACE + 0.06, 0.03], elbowRel: [-0.12, -0.16, 0.12] },
  NOCK2: { hand: [0, BRACE + 0.06, 0.03], elbowRel: [-0.12, -0.16, 0.12], seed: 'NOCK' },
  QUICK_HALF: { hand: [0, BRACE + 0.34, 0.05], elbowRel: [-0.14, -0.04, 0], seed: 'NOCK' },
  CANT_HALF: { hand: [0, BRACE + 0.34, 0.05], elbowRel: [-0.14, -0.04, 0], seed: 'NOCK2' },
  FULL_HALF: { hand: [0, BRACE + 0.4, 0.05], elbowRel: [-0.12, 0, -0.04], seed: 'NOCK' },
  QUICK: { hand: [0, BRACE + 0.66, 0.05], elbowRel: [-0.08, 0.1, -0.15], seed: 'NOCK' },
  QUICK_LOOSE: { handRel: [-0.09, 0.05, 0.1], elbowRel: [-0.05, -0.12, -0.2], seed: 'QUICK' },
  CANT: { hand: [0, BRACE + 0.66, 0.05], elbowRel: [-0.08, 0.1, -0.15], seed: 'QUICK' },
  CANT_LOOSE: { handRel: [-0.09, 0.05, 0.1], elbowRel: [-0.05, -0.12, -0.2], seed: 'CANT' },
  AIM: { hand: [-0.1, BRACE + 0.5, -0.12], elbowRel: [-0.1, -0.15, -0.05], seed: 'QUICK' },
  FULL: { hand: [0, BRACE + 0.79, 0.05], elbowRel: [0, 0.17, -0.2], seed: 'QUICK' },
  FULL_LOOSE: { handRel: [-0.1, 0.03, 0.06], elbowRel: [-0.04, -0.14, -0.22], seed: 'FULL' },
  // (the charge's hand a little across the bow: pose.js blends the stance into it by 84..100% through the charge, and this keeps the
  // whole blend within 10 cm of the string's plane, the draw deepening as it charges)
  CHARGE: { hand: [0.05, BRACE + 0.79, 0.05], elbowRel: [0, 0.17, -0.2], seed: 'FULL' },
  RELEASE: { handRel: [-0.1, 0.06, 0.06], elbowRel: [-0.04, -0.1, -0.22], seed: 'CHARGE' },
};

// the drawing arm of each key: [uArmR x, y, z, fArmR x], solved from HAND by forward kinematics on the painted prince's proportions
// (prince.glb's rest joints: the stand-in skeleton x 0.911, the shoulders at +-0.319 m; the string contact = the wrist + 0.27 of the
// forearm on, as dhanush-string.js measures it), seeded and deterministic
const RA = {
  NOCK: [-0.768, 2.278, -1.226, -0.623],
  NOCK2: [-0.605, 2.265, -1.279, -0.701],
  QUICK_HALF: [-0.278, 2.742, -1.71, -0.616],
  CANT_HALF: [-0.269, 2.415, -1.621, -0.953],
  FULL_HALF: [0.027, 2.632, -1.852, -0.843],
  QUICK: [-0.124, 1.704, -2.759, -1.755],
  QUICK_LOOSE: [-0.358, 0.56, -1.183, -2.609],
  CANT: [0.022, 1.408, -2.45, -1.78],
  CANT_LOOSE: [-0.354, 0.555, -1.17, -2.609],
  AIM: [-0.708, 2.034, -1.196, -1.293],
  FULL: [-0.538, 1.448, -3.135, -2.106],
  FULL_LOOSE: [-0.133, 0.331, -1.108, -2.613],
  CHARGE: [1.003, 1.399, -3.444, -2.014],
  RELEASE: [-0.299, 0.255, -1.356, -2.61],
};

/** When the right hand holds the string, per strike clip, in the clip's u (the swing map's u: `hit` is the release). */
export const HOLD = Object.freeze({
  strike1: [0.18, 0.42],
  strike2: [0.16, 0.42],
  strike3: [0.1, 0.46],
});

export default function dhanush(L) {
  const { P, B, easeIn, easeOut, smooth } = L;
  const pose = (name, extra = {}) => {
    const d = { ...BODY[name], ...extra };
    const ra = RA[name];
    if (ra && !('uArmR' in extra)) {
      d.uArmR = [ra[0], ra[1], ra[2]];
      d.fArmR = [ra[3], 0, 0];
    }
    // the drawing hand in line with its forearm, the fingers hooked on the string
    if (!d.handR) d.handR = [0.25, 0, 0];
    return P(d);
  };
  // the held anchor: the body leans a little deeper into the draw, the head settles onto the string (the string stays on the hand:
  // heldUpdate measures it)
  const settle = (p, k = 0.03) => {
    const out = Float32Array.from(p);
    out[B.spine * 3] += k;
    out[B.head * 3 + 2] -= k;
    return out;
  };
  const stand = pose('STAND');
  const nock = pose('NOCK');
  const nock2 = pose('NOCK2');
  const quickHalf = pose('QUICK_HALF');
  const cantHalf = pose('CANT_HALF');
  const fullHalf = pose('FULL_HALF');
  const quick = pose('QUICK');
  const quickLoose = pose('QUICK_LOOSE');
  const cant = pose('CANT');
  const cantLoose = pose('CANT_LOOSE');
  const aim = pose('AIM');
  const full = pose('FULL');
  const fullLoose = pose('FULL_LOOSE');

  return {
    stand,
    // the quick shots: the bow up and the string taken in ~2 frames, the anchor reached and held a beat, loosed on the active frame
    strike1: [
      [0, null],
      [0.18, nock, easeOut],
      [0.26, quickHalf, smooth],
      [0.34, quick, easeOut],
      [0.42, settle(quick), smooth],
      [0.5, quickLoose, easeOut],
      [1, aim, smooth],
    ],
    strike2: [
      [0, aim],
      [0.16, nock2, easeOut],
      [0.25, cantHalf, smooth],
      [0.34, cant, easeOut],
      [0.42, settle(cant), smooth],
      [0.5, cantLoose, easeOut],
      [1, aim, smooth],
    ],
    // the full draw: nocked, drawn deep to the cheek, held (the body sinks into it), loosed with a recoil, the follow-through held
    strike3: [
      [0, aim],
      [0.1, nock, easeOut],
      [0.19, fullHalf, smooth],
      [0.3, full, easeOut],
      [0.46, settle(full, 0.05), smooth],
      [0.53, fullLoose, easeOut],
      [0.78, P({ spine: [0.02, -0.47, 0], head: [-0.06, 1.2, -0.02] }, fullLoose), smooth],
      [1, null, smooth],
    ],
    swing: {
      strike1: { u0: 0.08, hit: 0.42 },
      strike2: { u0: 0.06, hit: 0.42 },
      strike3: { u0: 0, hit: 0.46 },
    },
    // the dash: a low slide, the bow already out in front and upright (a shot can leave it: the dash-strike rides strike1), the string
    // hand back at the quiver
    dash: P({
      hips: [0, -0.4, 0], spine: [0.5, -0.3, 0], chest: [0.12, -0.25, 0], head: [-0.4, 0.8, 0],
      uArmL: [-1.45, 0.9, 0], fArmL: [-0.3, 0, 0], handL: [0, 0, 0.17], _shield: -1.3,
      uArmR: [0.6, 0, -0.3], fArmR: [-0.6, 0, 0], handR: [0.2, 0, 0],
      thighL: [-1.0, 0, 0.1], shinL: [1.1, 0, 0], thighR: [0.7, 0, -0.1], shinR: [0.1, 0, 0], _s: 1.1, _y: -0.22,
    }),
    // the divine cast thrown from the free (right) hand, the bow swung low and out of the way in the left
    cast: [
      [0, null],
      [0.35, P({ ...L.lungeR, hips: [0, 0.1, 0], spine: [0.05, 0.3, 0], chest: [0, 0.15, 0], head: [-0.15, -0.25, 0], uArmR: [-2.05, -0.2, -0.1], fArmR: [-0.1, 0, 0], handR: [0.4, 0, 0], uArmL: [0.15, 0.2, 0.32], fArmL: [-0.45, 0, 0], handL: [0, 0, 0.17], _shield: -1.35 }), easeOut],
      [1, P({ ...L.lungeR, hips: [0, 0.1, 0], spine: [0.08, 0.3, 0], chest: [0, 0.15, 0], head: [-0.12, -0.25, 0], uArmR: [-1.75, -0.2, -0.1], fArmR: [-0.2, 0, 0], handR: [0.6, 0, 0], uArmL: [0.12, 0.2, 0.32], fArmL: [-0.5, 0, 0], handL: [0, 0, 0.17], _shield: -1.35 })],
    ],
    charge: pose('CHARGE'),
    release: pose('RELEASE'),
    // the bow carried low in the left hand along the run (its string up), the right arm pumping against the right leg
    carry(out, phase, a) {
      const set = (i, v) => (out[i] += (v - out[i]) * a);
      const c = Math.cos(phase);
      set(B.uArmR * 3, -0.7 * c);
      set(B.uArmR * 3 + 1, 0);
      set(B.uArmR * 3 + 2, -0.16);
      set(B.fArmR * 3, -1.3 + 0.25 * c);
      set(B.handR * 3, 0.1);
      set(B.uArmL * 3, 0.12 + 0.22 * c);
      set(B.uArmL * 3 + 1, 0);
      set(B.uArmL * 3 + 2, 0.2);
      set(B.fArmL * 3, -0.45);
      set(B.handL * 3 + 2, 0.17);
      // the bow level along the run in the world (the sprint leans the chest ~0.4 rad forward)
      set(B.handL * 3, -0.4 - out[B.uArmL * 3] - out[B.fArmL * 3]);
    },
    // the painted bow's string side turned to the hand's +y (the fallback is built that way; the string rig turns it back)
    arms: [{ hand: 'L', id: 'dhanush', rot: [0, 0, HALF_PI] }],
    heldUpdate: createStringRig({ brace: BRACE, top: STRING_TOP, bottom: STRING_BOTTOM, hold: HOLD, maxDraw: 0.84 }),
  };
}
