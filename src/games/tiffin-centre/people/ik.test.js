import { describe, expect, it } from 'vitest';
import { Bone, Quaternion, Vector3 } from 'three';
import { aimAngles, makeIkOut, rotateBoneWorld, solveTwoBone } from './ik.js';

const V = (x, y, z) => new Vector3(x, y, z);

describe('two-bone IK', () => {
  const a = V(0, 1.4, 0);
  const b = V(0.3, 1.4, 0); // a straight arm along +x, 0.3 + 0.25
  const c = V(0.55, 1.4, 0);
  it('puts the hand on a reachable target and keeps the bone lengths', () => {
    const t = V(0.25, 1.2, 0.3);
    const o = solveTwoBone(a, b, c, t, V(0.2, 0.9, -0.4), makeIkOut());
    expect(o.hand.distanceTo(t)).toBeLessThan(1e-6);
    expect(o.elbow.distanceTo(a)).toBeCloseTo(0.3, 6);
    expect(o.hand.distanceTo(o.elbow)).toBeCloseTo(0.25, 6);
    // the rotations really move the bones there
    const e2 = b.clone().sub(a).applyQuaternion(o.q1).add(a);
    expect(e2.distanceTo(o.elbow)).toBeLessThan(1e-6);
    const h2 = c.clone().sub(b).applyQuaternion(o.q1).applyQuaternion(o.q2).add(e2);
    expect(h2.distanceTo(t)).toBeLessThan(1e-6);
  });
  it('bends the elbow towards the pole', () => {
    const t = V(0.3, 1.25, 0.2);
    const down = solveTwoBone(a, b, c, t, V(0.2, 0.5, 0), makeIkOut());
    const up = solveTwoBone(a, b, c, t, V(0.2, 2.5, 0), makeIkOut());
    expect(down.elbow.y).toBeLessThan(up.elbow.y);
  });
  it('reaches as far as it can towards an unreachable target (no NaN)', () => {
    const t = V(3, 1.4, 0);
    const o = solveTwoBone(a, b, c, t, V(0, 0, -1), makeIkOut());
    expect(Number.isFinite(o.hand.x)).toBe(true);
    expect(o.hand.distanceTo(a)).toBeLessThan(0.55 + 1e-6);
    expect(o.hand.x).toBeGreaterThan(0.54);
  });
});

describe('world rotation of a bone in its parent space', () => {
  it('rotates the bone in world space whatever the parent orientation, blended by weight', () => {
    const parent = new Bone();
    parent.quaternion.setFromAxisAngle(V(0, 0, 1), 0.7);
    const bone = new Bone();
    bone.position.set(1, 0, 0);
    parent.add(bone);
    parent.updateMatrixWorld(true);
    const before = new Quaternion();
    bone.getWorldQuaternion(before);
    const qW = new Quaternion().setFromAxisAngle(V(0, 1, 0), 0.5);
    rotateBoneWorld(bone, qW, parent.quaternion, 1);
    parent.updateMatrixWorld(true);
    const after = new Quaternion();
    bone.getWorldQuaternion(after);
    expect(after.angleTo(qW.clone().multiply(before))).toBeLessThan(1e-6);
    const half = new Bone();
    parent.add(half);
    rotateBoneWorld(half, qW, parent.quaternion, 0.5);
    parent.updateMatrixWorld(true);
    const hw = new Quaternion();
    half.getWorldQuaternion(hw);
    expect(hw.angleTo(parent.quaternion)).toBeCloseTo(0.25, 5);
  });
  it('aim angles: yaw to the person\'s left is positive, up is positive', () => {
    const r = aimAngles(1, 1, 1);
    expect(r.yaw).toBeCloseTo(Math.PI / 4, 6);
    expect(r.pitch).toBeCloseTo(Math.atan2(1, Math.SQRT2), 6);
  });
});
