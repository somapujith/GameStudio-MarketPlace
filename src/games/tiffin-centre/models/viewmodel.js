// First-person viewmodel: the cook's own forearms and hands, attached to the camera (+x right, +y up, -z forward). Rolled shirt sleeves,
// a steel kada on the right wrist, a red thread on the left, a checked gamchha hanging off the left forearm. Every action holds the right
// tool from tools.js (through toolhost.js) and moves it believably; phase 0..1 drives the pose of the action.
//
//   const vm = buildViewmodel(); camera.add(vm.group);
//   vm.setAction('tawa-flip', phase01); vm.setHands([{dish, q}]); vm.setLookDelta(dyaw, dpitch); vm.update(dt, t);
//
// MOTION (docs/people/hands.md). Everything is exact in dt (closed-form springs, exponentials, time ramps), so 30 and 144 fps look the same:
// - the pose an action asks for (or the rest pose) is the DESIRED pose; the hand shows desired + an OFFSET. Whenever the desired pose jumps (a
//   new action, the next segment of a sequence, the end of a sequence, a grip change inside an action, a phase that runs backwards) the offset
//   takes the jump (output stays where it was, with its velocity) and a critically damped spring brings it to zero in ~0.15 s ("inertialization").
//   Between jumps the offset is zero, so contacts land exactly where and when the action puts them;
// - the head-turn sway is driven by the head's angular VELOCITY through an underdamped spring (lag, a little overshoot when the head stops);
// - the hand trails its own motion at the wrist (a spring on the velocity, so it follows through on a stop), the fingers settle one after
//   the other, tools and carried dishes grow / shrink in the palm instead of popping, the idle hands breathe.
import {
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  TorusGeometry,
  Vector3,
} from 'three';
import { Hand, HAND_PRESETS, Limb, solveTwoBone } from './limbs.js';
import { cloneSkinMaterial, createSkinMaterial, SKIN_TONES } from './skin.js';
import { fabricMat } from './fabric.js';
import { disposeObject } from './util.js';
import { buildDish } from './dishes.js';
import { makeTool } from './toolhost.js';
import { TOOL_IDS } from './tools.js';
import { getCharacterDrawMode, getCharacterQuality, tierOf } from './charquality.js';
import { packPerson } from './pack.js';
import { createRealHands, realHandsAsset } from './hands-real.js';

export const VIEW_ACTIONS = ['tawa-oil', 'tawa-pour', 'tawa-spread', 'tawa-flip', 'tawa-fill', 'tawa-take', 'steamer', 'kadai', 'chai-pour', 'serve', 'collect', 'discard'];
export const ACTION_MS = 650;

const PI = Math.PI;
const TAU = PI * 2;
const E = Math.E;
const lerp = (a, b, k) => a + (b - a) * k;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const bump = (a, b, x) => sstep(a, (a + b) / 2, x) * (1 - sstep((a + b) / 2, b, x)); // 0 -> 1 -> 0 over [a, b]
/** 0 -> 1 with a small overshoot past 1 (follow-through), C1 at both ends. */
const settle = (a, b, x, over = 0.12) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return sstep(0, 1, t) + over * Math.sin(PI * t) * t * t * 1.8;
};

// ---------------------------------------------------------------------------------------------------------------------
// Springs, exact for any dt (the response to a step is the same at 30 and 144 fps).
/** Critically damped spring of `s.x` (velocity `s.v`) towards 0 for dt. */
export function decay(s, omega, dt) {
  const e = Math.exp(-omega * dt);
  const j = s.v + omega * s.x;
  s.x = e * (s.x + j * dt);
  s.v = e * (s.v - j * omega * dt);
  return s;
}
/** Underdamped spring (0 < zeta < 1) of `s.x` towards a constant goal g for dt. */
export function spring(s, g, omega, zeta, dt) {
  const y = s.x - g;
  const a = zeta * omega;
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  const e = Math.exp(-a * dt);
  const c = Math.cos(wd * dt);
  const sn = Math.sin(wd * dt);
  const B = (s.v + a * y) / wd;
  s.x = e * (y * c + B * sn) + g;
  s.v = e * ((-a * y + wd * B) * c + (-a * B - wd * y) * sn);
  return s;
}
const S0 = () => ({ x: 0, v: 0 });

// Transition rates (1/s) of the offset spring: a new action from rest, the next segment / a grip change inside one, back to rest. A big jump
// is slowed so the jump alone never sweeps the hand faster than V_LIM (m/s) or turns it faster than W_LIM (rad/s): the spring's peak speed is
// gap * omega / e. Starting an action may be brisk (it answers a tap), going back to rest is unhurried.
export const OMEGA = { start: 26, seg: 30, rest: 13, min: 10 };
const V_LIM = { start: 2.4, seg: 1.7, rest: 1.5 };
const W_LIM = 15;

// ---------------------------------------------------------------------------------------------------------------------
// Hand targets. mode: 0 free hand (wrist pos, finger dir, palm hint) | 1 power grip on a tool | 2 tray (plate, katori, box) | 3 upright (kettle, glass, bottle) | 4 pinch (note)
// For modes 1-4 (px, py, pz) is the GRIP point and (dx, dy, dz) the direction the tool's working end points.
const mkT = () => ({ mode: 0, px: 0, py: 0, pz: 0, dx: 0, dy: 0, dz: -1, ux: 0, uy: 1, uz: 0, hand: 'relaxed', tool: null, roll: 0 });
const T0 = (t, mode, px, py, pz, dx, dy, dz, ux, uy, uz, hand, tool = null, roll = 0) => {
  t.mode = mode;
  t.px = px;
  t.py = py;
  t.pz = pz;
  t.dx = dx;
  t.dy = dy;
  t.dz = dz;
  t.ux = ux;
  t.uy = uy;
  t.uz = uz;
  t.hand = hand;
  t.tool = tool;
  t.roll = roll;
};
const REST_R = [0.2, -0.3, -0.4];
const REST_L = [-0.2, -0.3, -0.4];
// the left hand out of the way, flat on the counter
const leftFlat = (L) => T0(L, 0, -0.2, -0.33, -0.46, 0.2, -0.1, -1, 1, 0.4, 0, 'flat');

/**
 * Fill the right/left targets of an action at phase u (0..1). Timed for the sequences the game plays (scene/interp.js SEQ: a tawa segment
 * lasts 0.22-0.4 s, a station action 0.65 s): no wrist faster than ~2.2 m/s, and one segment ends where the next one of its sequence starts
 * (oil -> pour -> spread over the tawa, flip -> take, fill -> take, take -> collect, discard -> collect) so the hand flows through.
 */
export function actionTargets(kind, u, R, L) {
  switch (kind) {
    case 'tawa-oil': {
      // one quick loop over the tawa with the oil-soaked onion on its fork, the left hand tips a little oil from the bottle
      const a = TAU * sstep(0, 1, u);
      const k = 0.04 * sstep(0, 0.25, u);
      const press = bump(0.1, 0.9, u);
      T0(R, 1, 0.03 + k * Math.sin(a), -0.295 - 0.006 * press, -0.6 + 0.7 * k * (Math.cos(a) - 1), 0.1, -0.28, -1, 0, 1, -0.1, 'grip', 'onion-fork');
      const tilt = bump(0.0, 0.75, u);
      T0(L, 3, -0.16 - 0.02 * tilt, -0.25 + 0.035 * tilt, -0.48, 0.1 - 0.6 * tilt, -0.5 * tilt - 0.1, -1, 0, 1, 0, 'grip', 'oil-bottle');
      break;
    }
    case 'tawa-pour': {
      // a little dip into the batter (anticipation), the ladle rises, tips, and comes back level over the tawa
      const dip = bump(0, 0.26, u);
      const lift = sstep(0.12, 0.42, u) * (1 - sstep(0.76, 1, u));
      const tip = sstep(0.3, 0.62, u) * (1 - sstep(0.72, 1, u));
      T0(R, 1, 0.04 + 0.02 * lift, -0.29 + 0.05 * lift - 0.012 * dip, -0.6 - 0.02 * lift - 0.025 * tip, 0.05 - 0.12 * tip, -0.3 - 0.45 * tip, -1, -0.15 * tip, 1, 0.22 * tip, 'grip', 'ladle');
      leftFlat(L);
      break;
    }
    case 'tawa-spread': {
      // the ladle turns over and its base spreads the batter in an outward spiral that slows down as it reaches the rim
      const th = TAU * 1.3 * (1 - (1 - u) * (1 - u));
      const rr = lerp(0.012, 0.08, sstep(0.05, 0.95, u));
      const over = sstep(0, 0.25, u);
      T0(R, 1, 0.03 + rr * Math.cos(th), -0.29 - 0.01 * over, -0.6 + rr * 0.8 * Math.sin(th), 0.05 - 0.05 * over - Math.sin(th) * 0.12 * over, -0.3 - 0.45 * over, -1, 0, 1, 0, 'grip', 'ladle');
      leftFlat(L);
      break;
    }
    case 'tawa-flip': {
      // the spatula slides under the dosa, pushes in (anticipation), lifts and rolls it over, lays it down with a small settle and starts to roll
      // back (the take that follows finishes the roll back)
      const slide = sstep(0, 0.3, u);
      const push = bump(0.2, 0.36, u);
      const lift = sstep(0.3, 0.52, u) * (1 - sstep(0.68, 0.94, u));
      const turn = sstep(0.36, 0.64, u) * (1 - 0.55 * sstep(0.7, 1, u));
      const land = bump(0.86, 1, u);
      T0(R, 1, lerp(0.06, 0.03, slide), -0.31 - 0.008 * push + 0.07 * lift - 0.006 * land, lerp(-0.54, -0.62, slide) + 0.015 * lift, 0, -0.22 + 0.25 * lift, -1, 0, 1, 0, 'grip', 'spatula', turn * PI * 0.62);
      leftFlat(L);
      break;
    }
    case 'tawa-fill': {
      // a spoon of masala from the katori in the left hand onto the dosa, then the scraper folds it
      const go = sstep(0.12, 0.5, u);
      const fold = sstep(0.5, 1, u);
      const dip = bump(0, 0.18, u);
      T0(R, 1, lerp(-0.04, 0.04, go) + 0.03 * fold, -0.27 - 0.012 * dip + 0.03 * Math.sin(go * PI) - 0.02 * fold, lerp(-0.5, -0.62, go), 0.1, -0.4 - 0.2 * fold, -1, 0, 1, 0, 'grip', 'scraper', fold * 0.5);
      T0(L, 2, -0.12, -0.27, -0.46, 0.3, -0.1, -1, 0, 1, 0, 'tray', 'katori');
      break;
    }
    case 'tawa-take': {
      // slide the spatula under the dosa, carry it over to the plate the left hand holds out, tip it off
      const slide = sstep(0, 0.25, u);
      const carry = sstep(0.28, 0.75, u);
      const rel = sstep(0.75, 0.95, u);
      T0(R, 1, lerp(0.03, -0.07, carry), lerp(-0.315, -0.27, carry) + 0.05 * Math.sin(carry * PI), lerp(-0.62 - 0.04 * slide, -0.52, carry), 0, -0.2 + 0.2 * carry, -1, 0, 1, 0, 'grip', 'spatula', carry * 0.12 + rel * 0.25);
      T0(L, 2, -0.1, -0.31, -0.52, 0.1, 0, -1, 0, 1, 0, 'tray', 'plate');
      break;
    }
    case 'steamer': {
      // the left hand lifts the lid in a cloud of steam, the right taps the trays with the spatula, then scoops the idlis out
      const lid = bump(0, 0.6, u);
      T0(L, 0, lerp(-0.1, -0.22, lid), lerp(-0.2, -0.04, lid), lerp(-0.5, -0.45, lid), 0.4 * lid, 0.8 * lid + 0.1, -1 + 0.4 * lid, 1, -0.2, 0, lid > 0.25 ? 'grip' : 'open');
      const tap = bump(0.12, 0.22, u) + bump(0.24, 0.34, u) + bump(0.36, 0.46, u);
      const scoop = sstep(0.55, 1, u);
      const arc = Math.sin(scoop * PI);
      T0(R, 1, lerp(0.04, 0.0, scoop), -0.22 - 0.012 * tap + 0.07 * arc, -0.52 - 0.08 * arc, 0, -0.3 + 0.3 * scoop, -1, 0, 1, 0, 'grip', 'spatula');
      break;
    }
    case 'kadai': {
      // drop the batter in with the fingers, then the jhara swirls the fritters and lifts them out golden
      const drop = bump(0, 0.28, u);
      const sw = sstep(0.3, 0.45, u) * (1 - sstep(0.6, 0.68, u));
      const lift = sstep(0.62, 0.95, u);
      const a = (u - 0.3) * TAU * 2;
      if (u < 0.3) T0(R, 4, 0.03, -0.17 + 0.02 * drop, -0.56, 0, -0.35, -1, 0, 1, 0, 'pinch', null);
      else T0(R, 1, 0.03 + 0.04 * sw * Math.cos(a), -0.24 + 0.12 * lift, -0.58 + 0.03 * sw * Math.sin(a), 0, -0.45 + 0.45 * lift, -1, 0, 1, 0, 'grip', 'jhara');
      T0(L, 0, -0.2, -0.32, -0.44, 0.2, -0.1, -1, 1, 0.4, 0, 'relaxed');
      break;
    }
    case 'chai-pour': {
      // the long Irani pour: the kettle is raised and tipped over the glass held low, the stream swinging a little between the two
      const up = sstep(0, 0.3, u) * (1 - sstep(0.74, 1, u));
      const pour = bump(0.18, 0.86, u);
      T0(R, 3, lerp(0.17, 0.1, up), lerp(-0.3, -0.09, up) + 0.015 * Math.sin(u * 14) * pour, lerp(-0.42, -0.5, up), -0.3 * up, -0.1 - 0.7 * pour, -1, 0, 1, 0, 'grip', 'chai-kettle');
      T0(L, 3, -0.08, -0.3 + 0.008 * Math.sin(u * 18) * pour, -0.52, 0.3, 0, -1, 0, 1, 0, 'grip', 'steel-glass');
      break;
    }
    case 'serve': {
      // a small pull back (anticipation), slide the plate across the counter to the customer (it overshoots a touch), let go, come back
      const pull = bump(0, 0.2, u);
      const s = settle(0.08, 0.62, u, 0.06);
      const rel = sstep(0.6, 0.8, u);
      const back = sstep(0.72, 1, u);
      const z = lerp(-0.42, -0.78, s) + 0.025 * pull + 0.2 * back;
      const hand = rel > 0.4 ? 'flat' : 'tray';
      T0(R, 2, lerp(0.12, 0.06, s), -0.31, z, -0.3, 0, -1, 0, 1, 0, hand, rel > 0.4 ? null : 'plate');
      T0(L, 2, lerp(-0.12, -0.06, s), -0.31, z, 0.3, 0, -1, 0, 1, 0, hand, null); // one plate between the two hands: the right carries it, the left steadies
      break;
    }
    case 'collect': {
      // take the note from the customer's hand, tuck it into the money box the left hand holds
      const take = sstep(0, 0.36, u);
      const tuck = sstep(0.38, 0.9, u);
      const lift = Math.sin(take * PI);
      T0(R, 4, lerp(0.12, -0.06, tuck), lerp(-0.22, -0.29, tuck) + 0.03 * lift, lerp(lerp(-0.66, -0.72, take), -0.52, tuck), lerp(0, -0.9, tuck), -0.2 * tuck - 0.05, -1 + 0.3 * tuck, 0, 1, 0, 'pinch', u < 0.86 ? 'note' : null);
      T0(L, 2, -0.12, -0.33, -0.48, 0.3, 0, -1, 0, 1, 0, 'tray', 'money-box');
      break;
    }
    case 'discard': {
      // carry the burnt dish over to the bin on the right and tip it
      const mv = sstep(0, 0.4, u);
      const tip = sstep(0.35, 0.7, u) * (1 - sstep(0.75, 1, u));
      T0(R, 2, lerp(0.2, 0.32, mv), lerp(-0.3, -0.22, mv) + 0.03 * tip, lerp(-0.42, -0.5, mv), 0, 0, -1, 0, 1, 0, 'tray', 'plate', tip * 1.6);
      T0(L, 0, -0.18, -0.32, -0.42, 0.2, -0.1, -1, 1, 0.4, 0, 'relaxed');
      break;
    }
    default:
  }
}

// ---------------------------------------------------------------------------------------------------------------------
const _q = new Quaternion();
const _q2 = new Quaternion();
const _m = new Matrix4();
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _w = new Vector3();
const _g = new Vector3();
const _elb = new Vector3();
const _pole = new Vector3();
const _sh = new Vector3();
const _roll = new Quaternion();
const _hx = new Vector3();
const _hy = new Vector3();
const _hz = new Vector3();
const _rv = new Vector3();
const _fy = new Vector3();
const _rp = new Vector3();
const _rq = new Quaternion();

/** Grip frames in hand-group coordinates: [X, Y, Z] columns of the tool, grip point. `side` +1 right hand (unmirrored thumb +x), -1 left. */
function gripFrame(mode, side, out) {
  const s2 = 0.70710678;
  if (mode === 1) {
    // diagonal power grip: the working end leaves the fist forward and to the thumb side, the tool's up is the back of the hand
    out.X.set(-s2, s2 * side, 0);
    out.Y.set(0, 0, -1);
    out.Z.set(-s2 * side, -s2, 0);
    out.p.set(0, 0.052, 0.014);
  } else if (mode === 3) {
    // upright (kettle, glass, bottle): the vessel stands along the hand's thumb axis, the spout leads forward
    out.Y.set(side, 0, 0);
    out.Z.set(0, -1, 0);
    out.X.crossVectors(out.Y, out.Z);
    out.p.set(0, 0.05, 0.016);
  } else if (mode === 4) {
    // pinch: the note lies flat between thumb and index tips
    out.Y.set(0, 0, 1);
    out.Z.set(0, -1, 0);
    out.X.crossVectors(out.Y, out.Z);
    out.p.set(0.012, 0.1, 0.005);
  } else {
    // tray: plate or box lies flat on the open fingers
    out.Y.set(0, 0, 1);
    out.Z.set(0, -1, 0);
    out.X.crossVectors(out.Y, out.Z);
    out.p.set(0, 0.07, 0.02);
  }
  return out;
}
const GF = { X: new Vector3(), Y: new Vector3(), Z: new Vector3(), p: new Vector3() };

/** Resolve a hand target to a wrist position and orientation (hand group frame: +y fingers, +z palm, +x thumb for the right hand). */
function solveHand(t, side, scale, outPos, outQuat) {
  if (t.mode === 0) {
    _a.set(t.dx, t.dy, t.dz).normalize();
    _b.set(t.ux, t.uy, t.uz);
    _b.addScaledVector(_a, -_b.dot(_a)).normalize();
    _c.crossVectors(_a, _b);
    _m.makeBasis(_c, _a, _b);
    outQuat.setFromRotationMatrix(_m);
    outPos.set(t.px, t.py, t.pz);
    return;
  }
  gripFrame(t.mode, side, GF);
  // tool frame in the world: Z = -dir, Y = up (orthogonalised), X = Y x Z
  _a.set(t.dx, t.dy, t.dz).normalize().negate(); // Z
  _b.set(t.ux, t.uy, t.uz);
  _b.addScaledVector(_a, -_b.dot(_a)).normalize(); // Y
  _c.crossVectors(_b, _a); // X
  if (t.roll) {
    // roll about the tool axis (turns the dosa, tips the plate)
    _roll.setFromAxisAngle(_w.copy(_a).negate(), t.roll * side);
    _b.applyQuaternion(_roll);
    _c.applyQuaternion(_roll);
  }
  // H = M * G^T : hand axes in the world are the tool axes combined with the grip frame's transpose
  _hx.set(0, 0, 0).addScaledVector(_c, GF.X.x).addScaledVector(_b, GF.Y.x).addScaledVector(_a, GF.Z.x);
  _hy.set(0, 0, 0).addScaledVector(_c, GF.X.y).addScaledVector(_b, GF.Y.y).addScaledVector(_a, GF.Z.y);
  _hz.set(0, 0, 0).addScaledVector(_c, GF.X.z).addScaledVector(_b, GF.Y.z).addScaledVector(_a, GF.Z.z);
  _m.makeBasis(_hx, _hy, _hz);
  outQuat.setFromRotationMatrix(_m);
  // wrist = grip point - H * gripLocal
  _g.copy(GF.p).multiplyScalar(scale).applyQuaternion(outQuat);
  outPos.set(t.px, t.py, t.pz).sub(_g);
}

/** Rotation vector (axis * angle) of quaternion q, shortest way round. */
function rotVec(q, out) {
  let { x, y, z, w } = q;
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }
  const s = Math.sqrt(x * x + y * y + z * z);
  if (s < 1e-9) return out.set(2 * x, 2 * y, 2 * z);
  const k = (2 * Math.atan2(s, w)) / s;
  return out.set(x * k, y * k, z * k);
}
/** Quaternion of a rotation vector. */
function quatOf(v, out) {
  const a = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (a < 1e-9) return out.set(v.x * 0.5, v.y * 0.5, v.z * 0.5, 1).normalize();
  const s = Math.sin(a * 0.5) / a;
  return out.set(v.x * s, v.y * s, v.z * s, Math.cos(a * 0.5));
}
const V3S = () => ({ x: new Vector3(), v: new Vector3() });
/** decay() on each component of a vector spring { x: Vector3, v: Vector3 } (one exp for the three). */
function decay3(s, omega, dt) {
  const e = Math.exp(-omega * dt);
  const ex = s.x;
  const ev = s.v;
  let j = ev.x + omega * ex.x;
  ex.x = e * (ex.x + j * dt);
  ev.x = e * (ev.x - j * omega * dt);
  j = ev.y + omega * ex.y;
  ex.y = e * (ex.y + j * dt);
  ev.y = e * (ev.y - j * omega * dt);
  j = ev.z + omega * ex.z;
  ex.z = e * (ex.z + j * dt);
  ev.z = e * (ev.z - j * omega * dt);
}
/** spring() on each component of a vector spring towards the vector g (the constants once for the three). */
function spring3(s, g, omega, zeta, dt) {
  const a = zeta * omega;
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  const e = Math.exp(-a * dt);
  const c = Math.cos(wd * dt);
  const sn = Math.sin(wd * dt);
  const X = s.x;
  const V = s.v;
  let y = X.x - g.x;
  let B = (V.x + a * y) / wd;
  X.x = e * (y * c + B * sn) + g.x;
  V.x = e * ((-a * y + wd * B) * c + (-a * B - wd * y) * sn);
  y = X.y - g.y;
  B = (V.y + a * y) / wd;
  X.y = e * (y * c + B * sn) + g.y;
  V.y = e * ((-a * y + wd * B) * c + (-a * B - wd * y) * sn);
  y = X.z - g.z;
  B = (V.z + a * y) / wd;
  X.z = e * (y * c + B * sn) + g.z;
  V.z = e * ((-a * y + wd * B) * c + (-a * B - wd * y) * sn);
}

// fingers settle one after another: index first, little finger last (rates 1/s), thumb, spread
const FINGER_OMEGA = [27, 23, 20, 17, 24];
const FINGER_E = new Float64Array(5); // exp(-omega dt) of this frame
const still = (q) => Math.abs(q.x) < 1e-6 && Math.abs(q.v) < 1e-5;
// idle breathing: ~14 breaths a minute, inhale quicker than exhale
const BREATH_T = 4.3;
const breath = (t) => {
  const s = (t / BREATH_T) % 1;
  return sstep(0, 0.4, s) * (1 - sstep(0.4, 1, s));
};
// slow wander of a resting hand: three incommensurate sines per axis, a few millimetres
const drift = (t, ph) => 0.5 * Math.sin(0.61 * t + ph) + 0.3 * Math.sin(1.37 * t + ph * 2.3) + 0.2 * Math.sin(2.71 * t + ph * 4.1);

// sway: target = SWAY_K * head angular velocity (rad/s), then an underdamped spring
const SWAY_K = 0.047;
const SWAY_MAX = 0.25;
const SWAY_W = 11;
const SWAY_Z = 0.6;
// wrist lag: the hand trails the velocity of the wrist (rad per m/s), capped, through an underdamped spring (follow-through on a stop)
const LAG_K = 0.035;
const LAG_MAX = 0.08;
// metres a plate / box held flat is lifted off the palm when the real (thicker) hands show
const REAL_TRAY_LIFT = 0.016;
// metres the wrist may wander before the forearm tube is rebuilt (0.25 mm at ~0.45 m from the eye: well under a pixel)
const LIMB_EPS = 0.00025;
// seconds the hands hold the last pose of an action before going back to rest (a sequence that follows at once does not dip towards rest)
const REST_GRACE = 0.06;
// the serve lets go of the plate here (actionTargets 'serve': rel > 0.4)
const SERVE_RELEASE = 0.68;

// ---------------------------------------------------------------------------------------------------------------------
/** buildViewmodel({ quality }) -> { group, setAction, setHands, setLookDelta, update, dispose, triangles, probe } */
export function buildViewmodel(opts = {}) {
  const tier = tierOf(opts.quality || getCharacterQuality());
  const group = new Group();
  group.name = 'viewmodel';
  const rig = new Group(); // sways with the head
  rig.name = 'viewmodel-rig';
  group.add(rig);
  const K = 1.12; // first-person arms are a little bigger than life
  const tone = opts.tone || SKIN_TONES[2];
  const base = createSkinMaterial({ tone, age: 0.2, quality: tier.id });
  const skin = cloneSkinMaterial(base, null, { body: true });
  const handMat = cloneSkinMaterial(base, null, { body: true });
  const shirt = fabricMat({ color: '#e9e4d6', color2: '#cfc8b4', pattern: 'stripe', quality: tier.id });
  const arms = [];
  const l1 = 0.3 * K;
  const l2 = 0.26 * K;
  for (const side of [1, -1]) {
    // side +1 = the player's right (+x in camera space)
    const limb = new Limb(14);
    const prof = [
      [0, 0.052, 0.05],
      [0.3, 0.046, 0.044],
      [0.52, 0.039, 0.037],
      [0.62, 0.0385, 0.037],
      [0.82, 0.0315, 0.029],
      [1, 0.025, 0.022],
    ];
    const rad = (s) => {
      let i = 0;
      while (i < prof.length - 2 && s > prof[i + 1][0]) i++;
      const a = prof[i];
      const b = prof[i + 1];
      const t = clamp((s - a[0]) / (b[0] - a[0]), 0, 1);
      return [lerp(a[1], b[1], t) * K * 0.93, lerp(a[2], b[2], t) * K * 0.93];
    };
    limb.addLayer({ s0: 0, s1: 1, rings: 12, sides: tier.id === 'low' ? 8 : 12, material: skin, name: 'forearm', uv: [2, 3], rad });
    // rolled sleeve: the upper arm in cloth and a thick rolled cuff
    limb.addLayer({ s0: 0, s1: 0.5, rings: 6, sides: 12, material: shirt, name: 'sleeve', uv: [3, 2], rad: (s) => [rad(s)[0] + 0.011, rad(s)[1] + 0.011], fold: (s, phi) => 0.002 * Math.sin(phi * 4 + s * 18) });
    limb.addLayer({ s0: 0.47, s1: 0.55, rings: 3, sides: 12, material: shirt, name: 'cuff', uv: [3, 1], caps: [true, true], rad: (s) => [rad(s)[0] * 1.2 + 0.014, rad(s)[1] * 1.2 + 0.014], fold: (s, phi) => 0.003 * Math.sin(phi * 6) });
    rig.add(limb.group);
    const hand = new Hand({ side, scale: K * 1.06, material: handMat, quality: tier.id });
    rig.add(hand.group);
    // jewellery: a steel kada on the right wrist, a red thread on the left
    const jm = new MeshStandardMaterial({ color: side > 0 ? '#c9d1d6' : '#c0201f', roughness: side > 0 ? 0.25 : 0.9, metalness: side > 0 ? 1 : 0 });
    const ring = new Mesh(new TorusGeometry(0.029 * K, side > 0 ? 0.0048 : 0.0026, 5, 18), jm);
    ring.rotation.x = PI / 2;
    ring.position.y = 0.012 * K;
    hand.group.add(ring);
    if (side > 0) {
      const ring2 = new Mesh(new TorusGeometry(0.0285 * K, 0.0026, 4, 14), new MeshStandardMaterial({ color: '#c0201f', roughness: 0.9 }));
      ring2.rotation.x = PI / 2;
      ring2.position.y = -0.006 * K;
      hand.group.add(ring2);
    }
    arms.push({
      side,
      limb,
      hand,
      tools: new Map(),
      toolList: [], // { id, t, w (0..1 shown), held (pose set this frame) }
      // fingers: [index, middle, ring, little, thumb] + spread, each a critically damped spring
      fs: [S0(), S0(), S0(), S0(), S0(), S0()],
      curlQ: new Int16Array(6).fill(-1), // the curls last handed to the mesh, in steps of 0.02 (~1.6 degrees, 2 mm at a fingertip): a hand that barely moves costs nothing
      dPos: new Vector3(), // desired pose this frame
      dQuat: new Quaternion(),
      oPos: new Vector3(), // output pose (what is shown)
      oQuat: new Quaternion(),
      oVel: new Vector3(), // output velocity (m/s) and angular velocity (rad/s)
      oAng: new Vector3(),
      off: V3S(), // the position offset (output - desired) and its velocity
      rot: V3S(), // the rotation offset (rotation vector) and its angular velocity
      omega: OMEGA.seg,
      lag: V3S(), // wrist lag rotation (rotation vector) spring
      lagV: new Vector3(), // smoothed wrist velocity that drives it
      key: -1, // kind x mode: a change is a jump of the desired pose
      shown: false, // the output pose is valid (false until the first update)
      limbW: new Vector3(9, 9, 9), // the wrist the forearm tube was last built for
      shoulder: new Vector3(side * 0.2 * K, -0.22 * K, 0.1 * K),
    });
  }

  // Phase 2: the real (skinned) forearms and hands of hands.glb, when it was loaded (models/hands-real.js). They follow the same pose as the
  // procedural ones, which stay as the fallback; the procedural hand and forearm skin are hidden while they show (the sleeves, the kada, the
  // thread, the gamchha and the tools stay: the tools are held in the hand frame both share).
  let real = null;
  let realOn = false;
  const forearms = arms.map((A) => A.limb.layers.find((L) => L.name === 'forearm') || null);
  const realAsset = opts.realHands === false ? null : opts.realHands || realHandsAsset();
  if (realAsset) {
    try {
      real = createRealHands(realAsset, { scale: K });
      real.setVisible(true); // attached to the rig only while it shows (a detached skeleton costs no matrix updates)
    } catch (err) {
      console.warn('[tiffin] real hands unusable, the procedural ones stay', err);
      real = null;
    }
  }
  const setReal = (on) => {
    const want = !!on && !!real;
    if (want === realOn) return realOn;
    realOn = want;
    if (want) rig.add(real.root);
    else real?.root.removeFromParent();
    for (let i = 0; i < 2; i++) {
      const A = arms[i];
      A.hand.mesh.visible = !want;
      const L = forearms[i];
      if (L) {
        L.mesh.visible = !want;
        const at = A.limb.layers.indexOf(L);
        if (want && at >= 0) A.limb.layers.splice(at, 1); // a hidden tube is not rebuilt either
        else if (!want && at < 0) A.limb.layers.unshift(L);
      }
      A.limbW.set(9, 9, 9);
      A.curlQ.fill(-1);
    }
    return realOn;
  };

  // the gamchha: a checked cotton cloth hanging off the left wrist; it swings with the hand (a pendulum spring driven by the wrist's velocity)
  const gam = fabricMat({ color: '#c0392b', color2: '#f3ede0', pattern: 'gamchha', quality: tier.id });
  const cloth = new Mesh(new PlaneGeometry(0.15, 0.34, 3, 6).translate(0, -0.17, 0), gam);
  cloth.frustumCulled = false;
  rig.add(cloth); // hangs straight down in camera space from the left wrist
  const clothPos = cloth.geometry.attributes.position;
  const clothRest = new Float32Array(clothPos.array);
  const swingX = S0();
  const swingZ = S0();

  // carried dishes (idle pose and serving): a holder per hand, shown by scale (they grow / shrink in the palm instead of popping)
  const holders = [];
  for (let i = 0; i < 2; i++) {
    const h = new Group();
    h.name = i === 0 ? 'carry-R' : 'carry-L';
    h.rotation.x = PI / 2;
    h.position.set(0, 0.06 * K, 0.04 * K);
    h.scale.setScalar(0);
    h.visible = false;
    arms[i].hand.grip.add(h);
    // cur: the dish shown; next: the dish wanted (null = none) once the current one has shrunk away; w: 0..1 shown
    holders.push({ g: h, key: '', next: null, nextKey: '', w: 0, swap: false });
  }
  let handCount = 0;
  let serveHold = false; // a dish that was just served stays on the plate until the hands let go of it (the serve slides it to the customer)

  const TR = mkT();
  const TL = mkT();
  const XR = mkT(); // where a new action / segment starts (u = 0): a jump is measured from there, the action's own motion since then adds on
  const XL = mkT();
  const IR = mkT();
  const IL = mkT();
  let kind = null;
  let phase = 0;
  let autoT = -1;
  let cut = false; // the same action was started again (its phase ran backwards)
  let poseKind = null; // the action the hands show (it outlives `kind` by REST_GRACE, so the next sequence can follow on without a dip to rest)
  let holding = false;
  let restIn = 0;
  const sway = { yaw: S0(), pitch: S0() };
  let lookYaw = 0;
  let lookPitch = 0;
  let disposed = false;

  const getTool = (arm, id) => {
    let e = arm.tools.get(id);
    if (!e) {
      const t = makeTool(id, id === 'steel-glass' ? { fill: 0.8, drink: 'chai' } : id === 'note' ? { value: 100 } : undefined);
      t.group.visible = false;
      t.group.scale.setScalar(0);
      arm.hand.grip.add(t.group);
      e = { id, t, w: 0 };
      arm.tools.set(id, e);
      arm.toolList.push(e);
    }
    return e;
  };

  const buildInto = (h, spec) => {
    while (h.g.children.length) disposeObject(h.g.children[h.g.children.length - 1]);
    h.key = spec ? spec.key : '';
    if (spec && spec.dish) {
      try {
        h.g.add(buildDish(spec.dish, spec.q || 'good'));
      } catch {
        /* a missing dish model must not break the hands */
      }
    }
  };

  /** Start a transition of arm A: the output keeps its pose and velocity, the offset takes the jump of the desired pose. */
  function jump(A, omega, vlim, refPos, refQuat) {
    if (!A.shown) return;
    A.off.x.copy(A.oPos).sub(refPos);
    A.off.v.copy(A.oVel);
    _q.copy(refQuat).invert();
    _q2.copy(A.oQuat).multiply(_q);
    rotVec(_q2, A.rot.x);
    A.rot.v.copy(A.oAng);
    // a big jump is slowed down: the spring's peak speed is about gap * omega / e
    const gap = A.off.x.length();
    const ang = A.rot.x.length();
    let w = omega;
    if (gap > 1e-4) w = Math.min(w, (vlim * E) / gap);
    if (ang > 1e-4) w = Math.min(w, (W_LIM * E) / ang);
    A.omega = Math.max(OMEGA.min, w);
  }

  const api = {
    group,
    get action() {
      return kind;
    },
    /** Builds every tool once, hidden in the right hand: their materials and shader programs exist before the first action (no compile mid-shift). */
    warmTools(ids = TOOL_IDS) {
      for (const id of ids) {
        try {
          getTool(arms[0], id);
        } catch {
          /* a tool that cannot be built is not worth a failed load */
        }
      }
    },
    /** kind: one of VIEW_ACTIONS or null (hands return to rest); phase01 drives the animation (undefined: it runs on its own for 0.65 s). */
    setAction(k, p) {
      const next = VIEW_ACTIONS.includes(k) ? k : null;
      const hasP = typeof p === 'number' && Number.isFinite(p);
      if (next !== kind) {
        autoT = hasP ? -1 : 0;
        cut = true;
      } else if (next && hasP && p < phase - 0.02) cut = true; // the same action started again
      kind = next;
      if (hasP) {
        phase = clamp(p, 0, 1);
        autoT = -1;
      } else if (next && autoT < 0) autoT = 0;
    },
    /** dishes: [{ dish, q }] carried in the hands while no action runs (and slid across the counter by 'serve'). */
    setHands(dishes) {
      const list = Array.isArray(dishes) ? dishes.slice(0, 2) : [];
      handCount = list.filter((d) => d && d.dish).length;
      for (let i = 0; i < 2; i++) {
        const h = holders[i];
        const d = list[i];
        const key = d && d.dish ? `${d.dish}:${d.q}` : '';
        if (key === (h.swap ? h.nextKey : h.key)) continue;
        // a dish that leaves the hands during a serve stays on the plate until the hands let go of it
        if (!key && kind === 'serve' && h.key && phase < SERVE_RELEASE) serveHold = true;
        if (!h.key || h.w <= 1e-3) {
          buildInto(h, key ? { key, dish: d.dish, q: d.q } : null);
          h.swap = false;
        } else {
          // shrink the one in the hand away first, then grow the new one
          h.swap = true;
          h.next = key ? { key, dish: d.dish, q: d.q } : null;
          h.nextKey = key;
        }
      }
    },
    /** The head's turn since the last frame (radians, yaw > 0 right, pitch > 0 up): the hands lag a little behind the head's angular velocity. */
    setLookDelta(dyaw, dpitch) {
      lookYaw = Number.isFinite(dyaw) ? dyaw : 0;
      lookPitch = Number.isFinite(dpitch) ? dpitch : 0;
    },
    update(dt, t) {
      if (disposed) return;
      const d = clamp(Number.isFinite(dt) ? dt : 0.016, 0, 0.1);
      const tt = Number.isFinite(t) ? t : 0;
      if (kind && autoT >= 0) {
        autoT += d;
        phase = clamp(autoT / (ACTION_MS / 1000), 0, 1);
        if (autoT > ACTION_MS / 1000 + 0.05) {
          kind = null;
          autoT = -1;
          cut = true;
        }
      }
      // head-turn sway: angular velocity (rad/s) -> a lag target -> underdamped spring. A jump of the head (a scene cut) is not a turn.
      if (d > 1e-5 && !(lookYaw === 0 && lookPitch === 0 && still(sway.yaw) && still(sway.pitch))) {
        const wy = Math.abs(lookYaw) > 0.6 ? 0 : lookYaw / d;
        const wp = Math.abs(lookPitch) > 0.6 ? 0 : lookPitch / d;
        spring(sway.yaw, clamp(SWAY_K * wy, -SWAY_MAX, SWAY_MAX), SWAY_W, SWAY_Z, d);
        spring(sway.pitch, clamp(SWAY_K * wp, -SWAY_MAX * 0.8, SWAY_MAX * 0.8), SWAY_W, SWAY_Z, d);
      }
      lookYaw = lookPitch = 0;
      const sy = clamp(sway.yaw.x, -SWAY_MAX, SWAY_MAX);
      const sp = clamp(sway.pitch.x, -SWAY_MAX, SWAY_MAX);
      // breathing: the shoulders rise and come forward a little on the in-breath
      const br = breath(tt);
      rig.position.set(-sy * 0.09 + 0.0015 * drift(tt * 0.5, 0.3), sp * 0.06 + 0.0032 * br, -0.002 * br);
      rig.rotation.set(sp * 0.25 - 0.006 * br, sy * 0.25, 0);

      // idle: hands rest on the counter edge (wandering a few millimetres), or hold the carried plates (only needed when no action runs)
      const carrying = handCount > 0;
      if (!kind) {
        const nR = 0.0022 * drift(tt, 0.0);
        const nL = 0.0022 * drift(tt, 2.1);
        const nRy = 0.0018 * drift(tt * 0.8, 4.0);
        const nLy = 0.0018 * drift(tt * 0.8, 5.3);
        if (carrying) {
          T0(IR, 2, REST_R[0] - 0.03 + nR, REST_R[1] + 0.02 + nRy, REST_R[2], -0.1, 0.1, -1, 0, 1, 0, 'tray');
          T0(IL, 2, REST_L[0] + 0.03 + nL, REST_L[1] + 0.02 + nLy, REST_L[2], 0.1, 0.1, -1, 0, 1, 0, 'tray');
        } else {
          T0(IR, 0, REST_R[0] + nR, REST_R[1] + nRy, REST_R[2], -0.15, -0.2, -1, -1, 0.2, 0, 'relaxed');
          T0(IL, 0, REST_L[0] + nL, REST_L[1] + nLy, REST_L[2], 0.15, -0.2, -1, 1, 0.2, 0, 'relaxed');
        }
        IR.tool = IL.tool = null;
      }
      for (let f = 0; f < 5; f++) FINGER_E[f] = Math.exp(-FINGER_OMEGA[f] * d);
      // a jump of the whole pose this frame: 'start' (an action from rest, or a new sequence), 'seg' (the next segment), 'rest' (back to rest).
      // When an action ends the hands hold its last pose for REST_GRACE before they go back to rest, so a sequence that follows at once flows on.
      let how = null;
      let since = d; // how long ago (s) the jump happened: the hold ends inside a frame, the offset decays only from then on
      if (kind) {
        if (kind !== poseKind || cut) how = poseKind && !holding ? 'seg' : 'start';
        poseKind = kind;
        holding = false;
        actionTargets(kind, phase, TR, TL);
      } else if (poseKind) {
        if (!holding) {
          holding = true;
          restIn = REST_GRACE;
        }
        restIn -= d;
        if (restIn <= 0) {
          poseKind = null;
          holding = false;
          how = 'rest';
          since = Math.min(d, -restIn);
        }
      }
      cut = false;
      if (how === 'start' || how === 'seg') actionTargets(kind, 0, XR, XL);
      const pk = poseKind ? VIEW_ACTIONS.indexOf(poseKind) + 1 : 0;
      for (let i = 0; i < 2; i++) {
        const A = arms[i];
        const tg = poseKind ? (i === 0 ? TR : TL) : i === 0 ? IR : IL;
        solveHand(tg, A.side, K, A.dPos, A.dQuat);
        const key = pk * 8 + tg.mode;
        if (how === 'start' || how === 'seg') {
          solveHand(i === 0 ? XR : XL, A.side, K, _rp, _rq);
          jump(A, OMEGA[how], V_LIM[how], _rp, _rq);
        } else if (how || key !== A.key) jump(A, OMEGA[how || 'seg'], V_LIM[how || 'seg'], A.dPos, A.dQuat);
        A.key = key;
        // the offset decays (exact in dt), the shown pose is desired + offset
        decay3(A.off, A.omega, how ? since : d);
        decay3(A.rot, A.omega, how ? since : d);
        _w.copy(A.dPos).add(A.off.x);
        quatOf(A.rot.x, _q).multiply(A.dQuat);
        if (A.shown && d > 1e-5) {
          A.oVel.copy(_w).sub(A.oPos).multiplyScalar(1 / d);
          _q2.copy(A.oQuat).invert().premultiply(_q);
          rotVec(_q2, A.oAng).multiplyScalar(1 / d);
        }
        A.oPos.copy(_w);
        A.oQuat.copy(_q);
        A.shown = true;
        // wrist lag: the hand trails the wrist's velocity (fingers lag behind the motion), with follow-through when it stops
        const kl = 1 - Math.exp(-22 * d);
        A.lagV.lerp(A.oVel, kl);
        _fy.set(0, 1, 0).applyQuaternion(A.oQuat);
        _rv.crossVectors(A.lagV, _fy).multiplyScalar(LAG_K); // rotates the fingers back against the motion
        const lm = _rv.length();
        if (lm > LAG_MAX) _rv.multiplyScalar(LAG_MAX / lm);
        spring3(A.lag, _rv, 18, 0.55, d);
        quatOf(A.lag.x, _q2);
        A.hand.group.quaternion.copy(_q2).multiply(A.oQuat);
        A.hand.group.position.copy(A.oPos);
        A.hand.group.updateMatrix();
        // fingers follow the target's hand preset, one after the other
        const pr = HAND_PRESETS[realOn && tg.hand === 'tray' ? 'flat' : tg.hand] || HAND_PRESETS.relaxed; // real fingers under a plate stay flat
        let changed = false;
        for (let f = 0; f < 6; f++) {
          const goal = f < 4 ? pr.curl[f] : f === 4 ? pr.thumb : pr.spread;
          const s = A.fs[f];
          if (!A.shown || A.curlQ[f] < 0) {
            s.x = goal;
            s.v = 0;
          }
          // critically damped towards the goal (decay() with the frame's exp shared by both hands)
          const w = FINGER_OMEGA[f < 4 ? f : 4];
          const e = FINGER_E[f < 4 ? f : 4];
          const y = s.x - goal;
          const j = s.v + w * y;
          s.x = goal + e * (y + j * d);
          s.v = e * (s.v - j * w * d);
          const q = Math.round(clamp(s.x, -0.1, 1.2) * 50);
          if (q !== A.curlQ[f]) {
            A.curlQ[f] = q;
            changed = true;
          }
        }
        if (changed && !realOn) {
          const c = A.fs;
          A.hand.setCurls(clamp(c[0].x, 0, 1.1), clamp(c[1].x, 0, 1.1), clamp(c[2].x, 0, 1.1), clamp(c[3].x, 0, 1.1), clamp(c[4].x, 0, 1.1), clamp(c[5].x, 0, 0.5));
        }
        // arm IK from the shoulder to the wrist. The forearm tube is rebuilt on the CPU (and re-packed) only when the wrist has moved more than
        // LIMB_EPS since the last rebuild: a resting hand that wanders a few millimetres costs a rebuild every few frames, not every frame.
        if (realOn) {
          // the skinned arm: bones every frame (cheap, the GPU skins), the sleeve tubes around ITS elbow only when the wrist moved
          _pole.set(A.side * 0.5, -1, 0.35);
          real.pose(i === 0 ? 'R' : 'L', A.shoulder, A.oPos, A.hand.group.quaternion, A.fs, _pole);
          if (A.limbW.distanceToSquared(A.oPos) > LIMB_EPS * LIMB_EPS) {
            A.limbW.copy(A.oPos);
            A.limb.setPath(A.shoulder, real.sides[i === 0 ? 'R' : 'L'].elbow, A.oPos, _a.set(A.side * 0.4, 0.2, 1));
            A.limb.update();
          }
        } else if (A.limbW.distanceToSquared(A.oPos) > LIMB_EPS * LIMB_EPS) {
          A.limbW.copy(A.oPos);
          _sh.copy(A.shoulder);
          _w.copy(A.oPos);
          _pole.set(A.side * 0.5, -1, 0.35);
          solveTwoBone(_sh, _w, l1, l2, _pole, _elb);
          A.limb.setPath(_sh, _elb, _w, _a.set(A.side * 0.4, 0.2, 1));
          A.limb.update();
        }
        // tools: the wanted one grows in the palm (0.1 s), any other shrinks away (0.08 s) where it was
        const want = poseKind ? tg.tool : null;
        if (want && !A.tools.has(want)) getTool(A, want);
        for (let q = 0; q < A.toolList.length; q++) {
          const e = A.toolList[q];
          const on = e.id === want;
          e.w = clamp(e.w + (on ? d / 0.1 : -d / 0.08), 0, 1);
          const g = e.t.group;
          g.visible = e.w > 0;
          if (!g.visible) continue;
          if (on) {
            gripFrame(tg.mode, A.side, GF);
            _m.makeBasis(GF.X, GF.Y, GF.Z);
            g.quaternion.setFromRotationMatrix(_m);
            g.position.copy(GF.p).multiplyScalar(K).sub(A.hand.grip.position);
            if (realOn && tg.mode === 2) g.position.z += REAL_TRAY_LIFT; // the real palm and fingers are thicker: the plate rests on them, not through them
          }
          g.scale.setScalar(K * 0.95 * sstep(0, 1, e.w));
        }
      }
      // carried dishes show while idle (and during serve; a dish that was just served stays on the plate until the hands let go)
      if (kind !== 'serve' || phase >= SERVE_RELEASE) serveHold = false;
      for (let i = 0; i < 2; i++) {
        const h = holders[i];
        const want = h.g.children.length > 0 && (h.swap ? serveHold && !h.nextKey : carrying && (!poseKind || poseKind === 'serve'));
        h.w = clamp(h.w + (want ? d / 0.12 : -d / 0.08), 0, 1);
        if (h.swap && h.w <= 0) {
          buildInto(h, h.next);
          h.swap = false;
          h.next = null;
          h.nextKey = '';
        }
        h.g.visible = h.w > 0;
        h.g.scale.setScalar(0.62 * K * sstep(0, 1, h.w));
        h.g.position.z = 0.04 * K + (realOn ? REAL_TRAY_LIFT : 0);
      }
      // the gamchha swings with the left hand: a pendulum (natural period ~0.9 s) pushed by the wrist's velocity
      const vL = arms[1].oVel;
      spring(swingX, clamp(-vL.x * 0.05, -0.05, 0.05), 7, 0.25, d);
      spring(swingZ, clamp(-vL.z * 0.04, -0.04, 0.04), 7, 0.25, d);
      const wx = swingX.x + 0.006 * drift(tt * 1.3, 1.7);
      const wz = swingZ.x;
      for (let i = 0; i < clothPos.count; i++) {
        const y = clothRest[i * 3 + 1];
        const k2 = Math.min(1, -y / 0.34);
        clothPos.setXYZ(i, clothRest[i * 3] + wx * k2 * 3 + 0.008 * Math.sin(y * 30 + tt * 2.4) * k2, y, clothRest[i * 3 + 2] + wz * k2 * 3 + 0.015 * Math.sin(y * 24 + tt * 1.7) * k2);
      }
      clothPos.needsUpdate = true; // (normals stay flat: computeVertexNormals would allocate every frame)
      cloth.position.copy(arms[1].oPos);
      cloth.position.y += 0.02;
      cloth.position.z += 0.035;
      cloth.position.x += 0.045;
      api.pack?.update(); // the packed arms follow the IK (models/pack.js)
    },
    /**
     * Where the hands are (tests, the motion probe of docs/people/hands.md): per side the wrist (camera space), the desired wrist, the offset
     * still being absorbed and the tool in the hand. Allocation-free when `out` is passed back in.
     */
    probe(out = { R: { pos: new Vector3(), want: new Vector3(), off: 0, tool: null }, L: { pos: new Vector3(), want: new Vector3(), off: 0, tool: null }, kind: null, phase: 0 }) {
      for (let i = 0; i < 2; i++) {
        const A = arms[i];
        const o = i === 0 ? out.R : out.L;
        o.pos.copy(A.oPos);
        o.want.copy(A.dPos);
        o.off = A.off.x.length();
        let best = null;
        for (const e of A.toolList) if (e.w > 0 && (!best || e.w > best.w)) best = e;
        o.tool = best ? best.id : null;
      }
      out.kind = kind;
      out.phase = phase;
      return out;
    },
    /** Triangles of the cook's own arms, hands and cloth (tools and carried dishes excluded). */
    get triangles() {
      const c = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
      let n = c(cloth.geometry);
      for (const A of arms) {
        if (!realOn) n += c(A.hand.geometry);
        for (const L of A.limb.layers) n += c(L.geometry);
      }
      if (realOn) n += c(real.mesh.geometry);
      return Math.round(n + 120);
    },
    /** Phase 2: show the real (skinned) hands when they were loaded (true) or the procedural ones (false). Returns whether the real ones show. */
    setRealHands(on) {
      return setReal(on);
    },
    /** Are the real hands loaded / showing? */
    get realHands() {
      return { loaded: !!real, on: realOn };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      real?.dispose(); // detached first: the asset is cached for the session, not disposed with this viewmodel
      api.pack?.dispose();
      for (const A of arms) for (const e of A.toolList) e.t.dispose?.();
      disposeObject(group);
    },
  };
  // the real hands show whenever they were loaded (the tier decides whether they are loaded at all, and setRealHands switches them on a tier change)
  if (real) setReal(opts.realOn !== false);
  // settle into the rest pose
  api.update(0.016, 0);
  // the arms, hands, sleeves and jewellery are a handful of dynamic meshes (models/pack.js); the camera-space group is always in front of the eye: never culled
  if (getCharacterDrawMode().pack) api.pack = packPerson(group, { noCull: true });
  return api;
}
