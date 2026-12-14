// Two-bone IK (upper arm -> forearm -> hand) and the bone-space helpers that apply a world-space correction on top of the animation.
// Pure maths on three's Vector3 / Quaternion (node-safe, unit-tested); no allocation per call (module scratch objects).
import { Quaternion, Vector3 } from 'three';

const _ab = new Vector3();
const _at = new Vector3();
const _dir = new Vector3();
const _perp = new Vector3();
const _bc = new Vector3();
const _q = new Quaternion();
const _pw = new Quaternion();

/**
 * Solve the arm a (shoulder) - b (elbow) - c (hand) so that c reaches `target` (as far as the arm allows), with the elbow bent towards `pole` (a world point:
 * behind and below the elbow for a natural arm). Writes the world-space rotations to apply: `out.q1` turns the upper arm about a, `out.q2` then turns the
 * forearm about the NEW elbow; `out.elbow` / `out.hand` are the resulting joint positions. Bone lengths never change. Returns out.
 */
export function solveTwoBone(a, b, c, target, pole, out) {
  const l1 = _ab.subVectors(b, a).length();
  const l2 = _bc.subVectors(c, b).length();
  _at.subVectors(target, a);
  let d = _at.length();
  const reach = l1 + l2;
  // clamp into the reachable shell (a straight arm is a singular IK: keep it a hair bent)
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-4, 1e-4), reach * 0.999);
  _dir.copy(_at).normalize();
  if (!Number.isFinite(_dir.x) || _dir.lengthSq() < 0.5) _dir.copy(_ab).normalize();
  // the bend plane: the pole's component orthogonal to the reach direction
  _perp.subVectors(pole, a);
  _perp.addScaledVector(_dir, -_perp.dot(_dir));
  if (_perp.lengthSq() < 1e-10) {
    // pole on the reach line: bend the way the arm already bends
    _perp.copy(_ab).addScaledVector(_dir, -_ab.dot(_dir));
    if (_perp.lengthSq() < 1e-10) _perp.set(0, -1, 0).addScaledVector(_dir, -_dir.y);
  }
  _perp.normalize();
  const cosA = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  out.elbow.copy(a).addScaledVector(_dir, cosA * l1).addScaledVector(_perp, sinA * l1);
  out.hand.copy(a).addScaledVector(_dir, d);
  // q1: old upper-arm direction -> new
  _at.subVectors(out.elbow, a).normalize();
  out.q1.setFromUnitVectors(_ab.normalize(), _at);
  // where the hand lands after q1, then q2 bends the forearm from there onto the target
  _bc.subVectors(c, b).applyQuaternion(out.q1).normalize();
  _at.subVectors(out.hand, out.elbow).normalize();
  out.q2.setFromUnitVectors(_bc, _at);
  return out;
}

/** A reusable output for solveTwoBone. */
export const makeIkOut = () => ({ q1: new Quaternion(), q2: new Quaternion(), elbow: new Vector3(), hand: new Vector3() });

/**
 * Rotate a bone by the WORLD-space rotation `qWorld` about its own pivot, blended by `w` (0 = the animation as it is, 1 = all of it): changes only
 * bone.quaternion (local), keeping the rest of the chain attached. `parentWorldQ` is the parent's current world quaternion.
 * local' = parent^-1 * slerp(1, qWorld, w) * parent * local
 */
export function rotateBoneWorld(bone, qWorld, parentWorldQ, w = 1) {
  if (w <= 0) return bone;
  _q.identity().slerp(qWorld, Math.min(1, w));
  _pw.copy(parentWorldQ).invert();
  bone.quaternion.premultiply(parentWorldQ).premultiply(_q).premultiply(_pw);
  return bone;
}

/** Spherical damping of an angle-like value towards a goal at `rate` per second (frame-rate independent). */
export const damp = (v, goal, rate, dt) => goal + (v - goal) * Math.exp(-rate * Math.max(0, dt));

/** Clamp x into [lo, hi]. */
export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

/**
 * Head / eye aim angles of a point in the BODY frame (x left, y up, z forward: the person faces +z): { yaw (+ = to the person's left), pitch (+ = up) }.
 * `dx, dy, dz` = target minus the head, already in the body frame.
 */
export function aimAngles(dx, dy, dz, out = { yaw: 0, pitch: 0 }) {
  out.yaw = Math.atan2(dx, dz);
  out.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  return out;
}
