// The Urumi (moves/index.js describes what a builder may return): the Kalaripayattu sword-whip, long springy steel ribbons on one hilt.
// Nothing about it moves like the Khadga: the wielder stands side-on with the hilt low at his right hip and the steel lying coiled on
// the floor behind his heel; every blow is a LASH (the arm cocks wide, the body unwinds, the steel follows the hand a beat late and
// cracks out straight on the active frame, the tip whipping past), the third a full turn of the body with the steel flung out flat all
// the way round and then wound about him (the approved sheet's pose: the arm raised, the blade spiralling round the body); the special
// raises the hilt overhead and whirls the steel round him in a widening cone. The blade itself is simulated (urumi-blade.js): the clips
// below author the body and the SHAPE the steel is pulled toward, the physics adds the lag, the drag and the overshoot.
import { NF, EASE, FR, bladeTrack, blendParams, sampleBlade, attachBlade, updateBlade } from './urumi-blade.js';

// the sim's active frames (sim/weapons.js URUMI: 9 of 26, 9 of 26, 16 of 44): each lash lands exactly there (swing below)
const H1 = 9 / 26;
const H3 = 16 / 44;
const LEG = 0.45;

/** Legs with both feet on the floor: the left leg's drop sets the hips' height, the right shin bends to match it. */
export function legs(thL, shL, thR) {
  const hL = LEG * Math.cos(thL[2]) * (Math.cos(thL[0]) + Math.cos(thL[0] + shL));
  const c = Math.max(-1, Math.min(1, hL / (LEG * Math.cos(thR[2])) - Math.cos(thR[0])));
  const shR = Math.max(0, Math.acos(c) - thR[0]);
  return { thighL: thL, shinL: [shL, 0, 0], thighR: thR, shinR: [shR, 0, 0], _y: hL - 2 * LEG };
}

// ------------------------------------------------------------------ the steel's shapes (urumi-blade.js FIELDS)
const IDLE = bladeTrack([[0, { fb: 1, k: 4, pitch: -0.5 }]]);
const HURT = bladeTrack([[0, { fb: 1, k: 1.5 }]]);
const LIMP = bladeTrack([[0, { fb: 0, k: 0 }]]);
// the sprint: the hilt trails low and the steel streams out behind, rippling
const RUN = bladeTrack([[0, { yaw: Math.PI - 0.18, lag: 0.12, pitch: -0.1, droop: -0.16, k: 9, fb: 0, wave: 0.42, spread: 0.9 }]]);
const DASH = bladeTrack([[0, { yaw: Math.PI, lag: 0, pitch: 0.03, droop: -0.05, stretch: 1.04, k: 16, fb: 0, wave: 0.14 }]]);
// the forehand lash, right to left (yaw rises): cocked back and lifted off the floor, the root leads and the tip trails far behind,
// on the blow the steel is straight across the front at full reach, then the tip cracks past and it drapes away to his left
const STRIKE1 = bladeTrack([
  [0, { yaw: -2.3, lag: 0.5, pitch: -0.5, droop: -0.3, k: 6, fb: 0.5 }],
  [0.13, { yaw: -2.15, lag: 0.15, pitch: 0.2, droop: -0.25, k: 14, fb: 0 }, 'out'],
  [0.25, { yaw: -1.15, lag: 1.05, pitch: 0.06, droop: -0.14, k: 24 }, 'in'],
  [H1, { yaw: 0.6, lag: 0.25, pitch: -0.04, droop: -0.1, stretch: 1.12, k: 70 }, 'in'],
  [0.43, { yaw: 1.3, lag: -0.4, pitch: -0.1, droop: -0.2, stretch: 1.04, k: 30 }, 'out'],
  [0.62, { yaw: 1.85, lag: 0.35, pitch: -0.4, droop: -0.4, stretch: 1, k: 10 }],
  [1, { yaw: 1.7, lag: 0.3, pitch: -0.65, droop: -0.3, k: 5 }],
]);
// the backhand, left to right (yaw falls): the mirror of the forehand
const STRIKE2 = bladeTrack([
  [0, { yaw: 1.6, lag: -0.3, pitch: -0.45, droop: -0.3, k: 7, fb: 0 }],
  [0.13, { yaw: 2.1, lag: -0.15, pitch: 0.2, droop: -0.25, k: 14 }, 'out'],
  [0.25, { yaw: 1.15, lag: -1.05, pitch: 0.06, droop: -0.14, k: 24 }, 'in'],
  [H1, { yaw: -0.45, lag: -0.28, pitch: -0.04, droop: -0.1, stretch: 1.18, k: 65 }, 'in'],
  [0.43, { yaw: -1.15, lag: 0.4, pitch: -0.1, droop: -0.2, stretch: 1.04, k: 30 }, 'out'],
  [0.62, { yaw: -1.85, lag: -0.35, pitch: -0.4, droop: -0.4, stretch: 1, k: 10 }],
  [1, { yaw: -2.2, lag: -0.2, pitch: -0.6, droop: -0.3, k: 5, fb: 0.6 }],
]);
// the serpent coil: drawn back, then flung out flat and carried round by the body's turn (measured from the hand's own azimuth), the
// blow with the steel at full reach; as the turn ends the steel winds round him from the raised hand down
const STRIKE3 = bladeTrack([
  [0, { yaw: -2.3, lag: 0.4, pitch: -0.5, droop: -0.3, k: 6, fb: 0.4 }],
  [0.16, { yaw: -2.5, lag: 0.25, pitch: 0.15, droop: -0.2, k: 14, fb: 0 }, 'out'],
  [0.24, { yaw: -0.55, rel: 1, lag: 0.9, pitch: 0.06, droop: -0.12, k: 26 }, 'in'],
  [H3, { yaw: 0.05, lag: 0.45, pitch: -0.02, droop: -0.08, stretch: 1.12, k: 50 }, 'linear'],
  [0.5, { yaw: -0.15, lag: 0.7, pitch: -0.08, droop: -0.15, stretch: 1.06, k: 34 }, 'linear'],
  [0.62, { yaw: -0.5, lag: 1.3, pitch: -0.25, droop: -0.3, stretch: 1, k: 16, wrap: 0.5 }],
  [0.74, { wrap: 1, k: 14 }],
  [0.9, { wrap: 1, k: 10 }],
  [1, { wrap: 0.6, k: 6, fb: 0.4 }],
]);
// the dash-strike rides strike1's clip (shorter: sim 4 of 20 frames): a straight whip-crack along the facing (the sim's 'rect'), thrown
// OVER the shoulder from the streamer behind him rather than swept round: pitch runs from behind (PI) over the top to the front
const CRACK = bladeTrack([
  [0, { yaw: 0, lag: 0, pitch: Math.PI - 0.15, droop: 0, k: 14, fb: 0 }],
  [0.13, { pitch: 2.3, droop: 0.45, k: 24 }, 'out'],
  [0.24, { pitch: 1.1, droop: 0.8, k: 40 }, 'in'],
  [H1, { pitch: -0.3, droop: 0.05, stretch: 1.16, k: 90 }, 'in'],
  [0.45, { pitch: -0.12, droop: -0.4, stretch: 1.06, k: 30 }, 'out'],
  [0.7, { pitch: -0.4, droop: -0.3, stretch: 1, k: 9 }],
  [1, { pitch: -0.6, droop: -0.3, k: 5, fb: 0.3 }],
]);
// the cobra whirl: overhead, the steel whirls round him in a cone that widens and drops as the charge grows (charge: 0 -> 1)
const CHARGE0 = bladeTrack([[0, { yaw: 0, whirl: 1, spin: 9, lag: 0.6, pitch: -0.08, droop: -0.22, stretch: 0.92, k: 34, spread: 0.6, fb: 0 }]]);
const CHARGE1 = bladeTrack([[0, { yaw: 0, whirl: 1, spin: 20, lag: 0.55, pitch: -0.16, droop: -0.26, stretch: 1.04, k: 42, spread: 1.4, fb: 0 }]]);
// the release (0.45 s; the sim's two hits at 0.08 and 0.22 s): flung wide and low, the full disc, then it winds down and drops
const RELEASE = bladeTrack([
  [0, { yaw: 0, whirl: 1, spin: 22, lag: 0.55, pitch: -0.16, droop: -0.26, stretch: 1.04, k: 42, spread: 1.4, fb: 0 }],
  [0.14, { spin: 34, pitch: -0.3, droop: -0.3, stretch: 1.25, k: 55, spread: 2.6, lag: 0.5 }, 'out'],
  [0.6, { spin: 30 }],
  [0.82, { spin: 12, k: 14, pitch: -0.6, droop: -0.3, stretch: 1, spread: 0.6 }],
  [1, { spin: 4, k: 6, fb: 0.5, pitch: -0.7 }],
]);
const SPECIAL_WINDUP = 0.12; // sim/weapons.js URUMI.special.windup
const DASH_STRIKE_DUR = 0.38; // a strike1 shorter than this (s) is the dash-strike (20 frames, against the lash's 26)

export default function urumi(L) {
  const { P, B } = L;

  // the stance: side-on, weight low over a long split stance, the off hand up and open in front (the Kalari guard), the whip hand low
  // and back at the right hip with the hilt hanging, the steel coiled on the floor behind the right heel
  const stand = P({
    ...legs([-0.62, 0.25, 0.12], 0.98, [0.42, -0.2, -0.14]),
    hips: [0, -0.42, 0], spine: [0.16, -0.12, 0.03], chest: [0.06, -0.14, 0], head: [-0.14, 0.6, 0],
    uArmL: [-1.3, 0.45, 0.15], fArmL: [-0.55, 0, 0], handL: [0.35, 0, 0],
    uArmR: [0.3, 0.15, -0.36], fArmR: [-0.42, 0, 0], _blade: 1.3,
  });

  // the forehand: cock wide and back (the torso wound to the right), unwind through the blow, the arm thrown across to the left
  const S1_COCK = P({
    ...legs([-0.4, 0.3, 0.12], 0.6, [0.42, -0.2, -0.12]),
    hips: [0, -0.35, 0], spine: [0.06, -0.35, 0], chest: [0, -0.3, 0], head: [-0.1, 0.85, 0],
    uArmR: [-1.4, -0.95, -0.1], fArmR: [-0.45, 0, 0], _blade: -0.25,
    uArmL: [-1.45, 0.6, 0.2], fArmL: [-0.15, 0, 0], handL: [0.3, 0, 0],
  });
  const S1_HIT = P({
    ...legs([-0.78, 0.1, 0.12], 0.88, [0.5, -0.1, -0.12]), _z: 0.1,
    hips: [0, 0.1, 0], spine: [0.22, 0.25, 0], chest: [0.06, 0.2, 0], head: [-0.12, -0.5, 0],
    uArmR: [-1.55, -0.4, 0], fArmR: [-0.08, 0, 0], _blade: 0.05,
    uArmL: [-0.35, 0.1, 0.7], fArmL: [-0.6, 0, 0],
  });
  const S1_THRU = P({
    ...legs([-0.8, 0.1, 0.12], 0.9, [0.5, -0.1, -0.12]), _z: 0.12,
    hips: [0, 0.2, 0], spine: [0.24, 0.5, 0], chest: [0.06, 0.4, 0], head: [-0.12, -0.85, 0],
    uArmR: [-1.3, 0.9, 0], fArmR: [-0.75, 0, 0], _blade: 0.25,
    uArmL: [0.3, 0, 0.6], fArmL: [-0.7, 0, 0],
  });
  const S1_END = P({
    ...legs([-0.7, 0.1, 0.12], 0.85, [0.45, -0.1, -0.12]), _z: 0.08,
    hips: [0, 0.15, 0], spine: [0.2, 0.42, 0], chest: [0.06, 0.32, 0], head: [-0.12, -0.7, 0],
    uArmR: [-0.8, 0.7, -0.1], fArmR: [-0.6, 0, 0], _blade: 0.9,
    uArmL: [-0.4, 0.2, 0.5], fArmL: [-0.8, 0, 0],
  });

  // the backhand: the arm folded across to the left shoulder, then thrown out to the right and back, the right foot stepping in
  const S2_COCK = P({
    ...legs([0.3, 0.2, 0.12], 0.4, [-0.5, -0.15, -0.12]),
    hips: [0, 0.3, 0], spine: [0.08, 0.35, 0], chest: [0.02, 0.3, 0], head: [-0.1, -0.85, 0],
    uArmR: [-1.45, 1.15, 0], fArmR: [-1.0, 0, 0], _blade: 0,
    uArmL: [-0.3, 0, 0.55], fArmL: [-0.9, 0, 0],
  });
  const S2_HIT = P({
    ...legs([0.45, 0.1, 0.12], 0.25, [-0.8, -0.1, -0.12]), _z: 0.1,
    hips: [0, -0.1, 0], spine: [0.2, -0.2, 0], chest: [0.06, -0.15, 0], head: [-0.12, 0.4, 0],
    uArmR: [-1.55, 0.3, 0], fArmR: [-0.08, 0, 0], _blade: 0.05,
    uArmL: [-0.9, 0.3, 0.3], fArmL: [-0.8, 0, 0],
  });
  const S2_THRU = P({
    ...legs([0.48, 0.1, 0.12], 0.25, [-0.85, -0.1, -0.12]), _z: 0.12,
    hips: [0, -0.3, 0], spine: [0.22, -0.4, 0], chest: [0.06, -0.3, 0], head: [-0.12, 0.85, 0],
    uArmR: [-1.4, -1.0, -0.1], fArmR: [-0.15, 0, 0], _blade: 0.1,
    uArmL: [-1.1, 0.4, 0.3], fArmL: [-0.9, 0, 0],
  });
  const S2_END = P({
    ...legs([0.4, 0.1, 0.12], 0.3, [-0.7, -0.1, -0.12]), _z: 0.08,
    hips: [0, -0.25, 0], spine: [0.18, -0.3, 0], chest: [0.06, -0.2, 0], head: [-0.12, 0.6, 0],
    uArmR: [-0.4, -0.6, -0.3], fArmR: [-0.5, 0, 0], _blade: 1.1,
    uArmL: [-1.0, 0.35, 0.25], fArmL: [-0.85, 0, 0],
  });

  // the serpent coil: wound down to the right, one full turn of the body with the arm flung out flat, then the hilt raised overhead as
  // the steel winds round him (the sheet's pose), held into the recovery
  const spinBody = {
    ...legs([-0.65, 0.05, 0.22], 0.95, [-0.2, -0.05, -0.22]),
    spine: [0.18, 0, 0], chest: [0.04, 0, 0], head: [-0.15, 0, 0],
    uArmR: [-1.55, -1.45, 0], fArmR: [-0.05, 0, 0], _blade: 0.02,
    uArmL: [-1.5, 1.35, 0], fArmL: [-0.2, 0, 0],
  };
  const S3_COIL = P({
    ...legs([-0.85, 0.1, 0.18], 1.15, [0.1, -0.1, -0.2]),
    hips: [0, -0.4, 0], spine: [0.3, -0.35, 0], chest: [0.08, -0.3, 0], head: [-0.2, 0.9, 0],
    uArmR: [-1.2, -0.65, -0.15], fArmR: [-0.25, 0, 0], _blade: 0.1,
    uArmL: [-1.3, 0.9, 0.1], fArmL: [-0.5, 0, 0],
    _yaw: -0.5,
  });
  const S3_ART = P({
    ...legs([-0.45, 0.1, 0.2], 0.6, [0.35, -0.1, -0.2]),
    spine: [0.02, -0.2, 0], chest: [-0.06, -0.15, 0], head: [-0.22, 0.32, 0],
    uArmR: [-2.95, -0.35, -0.25], fArmR: [-0.35, 0, 0], _blade: -2.9,
    uArmL: [-0.6, 0.2, 1.05], fArmL: [-0.6, 0, 0],
    _yaw: Math.PI * 2,
  });

  return {
    stand,
    // the sprint: the whip hand rides low and back, the hilt pointing behind him, the steel streaming out in his wake
    carry(out, phase, a) {
      const set = (i, v) => (out[i] += (v - out[i]) * a);
      const c = Math.cos(phase);
      set(B.uArmR * 3, 0.62 - 0.1 * c);
      set(B.uArmR * 3 + 1, 0);
      set(B.uArmR * 3 + 2, -0.36);
      set(B.fArmR * 3, -0.22);
      set(B.handR * 3, 2.3 + 0.05 * Math.sin(phase) - out[B.uArmR * 3] - out[B.fArmR * 3]);
    },
    strike1: [
      [0, null],
      [0.13, S1_COCK, EASE.out],
      [H1, S1_HIT, EASE.in],
      [0.56, S1_THRU, EASE.out],
      [1, S1_END, EASE.smooth],
    ],
    strike2: [
      [0, S1_END],
      [0.13, S2_COCK, EASE.out],
      [H1, S2_HIT, EASE.in],
      [0.56, S2_THRU, EASE.out],
      [1, S2_END, EASE.smooth],
    ],
    strike3: [
      [0, null],
      [0.16, S3_COIL, EASE.out],
      [0.24, P({ ...spinBody, hips: [0, -0.2, 0], _yaw: 0.3 }), EASE.in],
      [H3, P({ ...spinBody, _yaw: 2.5 }), EASE.linear],
      [0.48, P({ ...spinBody, _yaw: 4.3 }), EASE.linear],
      [0.62, P({ ...spinBody, uArmR: [-2.3, -1.0, -0.1], fArmR: [-0.2, 0, 0], _blade: -1.6, _yaw: Math.PI * 2 }), EASE.out],
      [0.78, S3_ART, EASE.smooth],
      [1, S3_ART],
    ],
    // each lash's blow on the sim's active frame; the first frames of the cock are skipped when the press lands (responsiveness)
    swing: { strike1: { u0: 0.08, hit: H1 }, strike2: { u0: 0.08, hit: H1 }, strike3: { u0: 0.06, hit: H3 } },
    // the dash: driven forward, the whip hand flung back, the steel a straight streamer behind
    dash: P({
      spine: [0.55, 0, 0], chest: [0.1, 0, 0], head: [-0.35, 0, 0],
      uArmR: [0.95, 0, -0.42], fArmR: [-0.15, 0, 0], _blade: 2.6,
      uArmL: [-0.6, 0.2, 0.3], fArmL: [-0.9, 0, 0],
      thighL: [-1.0, 0, 0.05], shinL: [1.0, 0, 0], thighR: [0.65, 0, -0.05], shinR: [0.6, 0, 0], _s: 1.14, _y: 0.04,
    }),
    // the special's hold: the hilt raised overhead stirring the whirl, the off arm out for balance, knees bent (the sheet's pose)
    charge: P({
      ...legs([-0.55, 0.1, 0.22], 0.85, [0.2, -0.1, -0.22]),
      spine: [0.08, -0.12, 0], chest: [-0.06, -0.1, 0], head: [-0.25, 0.22, 0],
      uArmR: [-2.9, -0.25, -0.1], fArmR: [-0.3, 0, 0], _blade: -3.05,
      uArmL: [-0.45, 0.1, 1.05], fArmL: [-0.55, 0, 0],
    }),
    // the release: dropped low under the whirl, the hilt still overhead driving it, the off arm flung wide
    release: P({
      ...legs([-0.95, 0.15, 0.3], 1.3, [-0.1, -0.15, -0.3]),
      spine: [0.3, 0, 0], chest: [0.08, 0, 0], head: [-0.3, 0, 0],
      uArmR: [-2.75, -0.3, -0.2], fArmR: [-0.15, 0, 0], _blade: -2.85,
      uArmL: [-0.3, 0, 1.35], fArmL: [-0.25, 0, 0],
    }),
    heldUpdate,
  };
}

// ------------------------------------------------------------------ the steel, every frame
const PB = new Float32Array(NF);
const PA = new Float32Array(NF);

/** The shape the steel is pulled toward for this clip and moment (into out): ctx = heldUpdate's ({ clip, t, u, speed, charge }). */
export function bladeShape(out, ctx) {
  const u = ctx.u || 0;
  switch (ctx.clip) {
    case 'run':
      // from the coil to the streamer as he gathers speed
      sampleBlade(PA, IDLE, 0);
      sampleBlade(PB, RUN, 0);
      return blendParams(out, PA, PB, Math.max(0, Math.min(1, ((ctx.speed || 0) - 0.8) / 4)));
    case 'dash':
      return sampleBlade(out, DASH, u);
    case 'strike1': {
      const cd = u > 0.001 ? ctx.t / u : 1;
      return sampleBlade(out, cd < DASH_STRIKE_DUR ? CRACK : STRIKE1, u);
    }
    case 'strike2':
      return sampleBlade(out, STRIKE2, u);
    case 'strike3':
    case 'strike4':
    case 'strike5':
      return sampleBlade(out, STRIKE3, u);
    case 'special': {
      const ch = Math.max(0, Math.min(1, ctx.charge || 0));
      sampleBlade(PA, CHARGE0, 0);
      sampleBlade(PB, CHARGE1, 0);
      blendParams(PB, PA, PB, ch);
      sampleBlade(PA, IDLE, 0);
      const g = Math.max(0, Math.min(1, (ctx.t || 0) / SPECIAL_WINDUP));
      return blendParams(out, PA, PB, g * g * (3 - 2 * g));
    }
    case 'release':
      return sampleBlade(out, RELEASE, u);
    case 'hurt':
    case 'stagger':
      return sampleBlade(out, HURT, 0);
    case 'dead':
      return sampleBlade(out, LIMP, 0);
    default:
      return sampleBlade(out, IDLE, 0);
  }
}

const SHAPE = new Float32Array(NF);

/** moves/index.js heldUpdate: the urumi's steel follows the hand (urumi-blade.js), shaped by the clip. */
function heldUpdate(held, ctx) {
  const h = held[0];
  if (!h || !h.inner) return;
  const st = attachBlade(h);
  // the whirl starts where the steel already points (no snap on the special's first frame)
  if (ctx.clip === 'special' && st.clip !== 'special' && st.clip !== 'release') st.b.whirl = steelAzimuth(st.b);
  st.clip = ctx.clip;
  bladeShape(SHAPE, ctx);
  updateBlade(h, SHAPE, ctx.dt, ctx.time);
}

/** The body-frame azimuth of the longest ribbon (its root to its middle). */
function steelAzimuth(b) {
  const fr = b.fr;
  const m = Math.floor(b.N / 2) * 3;
  const x = b.pos[m] - b.pos[0];
  const z = b.pos[m + 2] - b.pos[2];
  return Math.atan2(x * fr[FR.EXX] + z * fr[FR.EXZ], x * fr[FR.EZX] + z * fr[FR.EZZ]);
}
