// Eternal Wars (ACTORS): LIVE posing of a 3D model from a pose array (pose.js), every frame - the runtime twin of the bake
// (scripts/ew/pod/bl_rig.py, "3. animation"), so the painted models move by the same code as the procedural stand-ins without a Blender
// round trip per change, and procedural layers (follow-through, foot plants, weapon stances) can ride on top.
// The maths, per bone n with canonical parent p (rig.js BASE, the same tree the bake used):
//   W_n = W_p . Euler_YXZ(pose[n])             the bone's world turn in the canonical rig (every rest is identity, arms hang down)
//   D_n = W_n . REST3_n^-1                     REST3 = the turn from "hanging down" to the model's rest arm direction (arms only)
//   q_n = (Rw_p^-1 . D_p^-1 . D_n . Rw_p) . q0_n   Rw = the bone's rest WORLD rotation in the model, q0 = its rest local rotation
// (the bake's L = rb^-1 . D_p^-1 . D_n . rb keyed as a pose-bone rotation is the same local rotation: q0 . L). The root also takes the
// pose's offset (R_Y up, R_Z forward, x k: the skeleton's scale) and its stretch along the facing (R_S).
// createLivePose(model, bones) -> { apply(pose) }: bones = the instance's bone map (instantiateModel().bones); held arms (glb.js HOLD)
// keep their rest pose, as the bake keeps them. Pure of the DOM; no allocation per call.
import * as THREE from 'three';
import { BONES } from './rig.js';
import { R_P, R_ROLL, R_S, R_Y, R_YAW, R_Z } from './pose.js';

// the canonical tree (rig.js BASE / bl_rig.py PARENT)
export const PARENT = Object.freeze({
  hips: 'root', spine: 'hips', chest: 'spine', head: 'chest',
  uArmL: 'chest', fArmL: 'uArmL', handL: 'fArmL', uArmR: 'chest', fArmR: 'uArmR', handR: 'fArmR',
  thighL: 'hips', shinL: 'thighL', thighR: 'hips', shinR: 'thighR',
  tail0: 'chest', tail1: 'tail0', tail2: 'tail1', hair: 'head',
});
const DOWN = new THREE.Vector3(0, -1, 0);
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _qe = new THREE.Quaternion();
const _m = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

/**
 * Rest data of a model, read once from its bind pose: per bone the rest local rotation q0, the rest world rotation Rw (of its parent in the
 * MODEL's hierarchy too), REST3 (arms), the root's rest position. model = prepareModel()'s result (k, gltf.scene); hold = bone names kept still.
 */
export function restOf(model, hold = []) {
  const scene = model.gltf.scene;
  scene.updateMatrixWorld(true);
  const rootQ = scene.getWorldQuaternion(new THREE.Quaternion()).invert(); // world rotations relative to the model's own root
  const rest = {};
  for (const name of BONES) {
    const b = scene.getObjectByName(name);
    if (!b) continue;
    const rw = rootQ.clone().multiply(b.getWorldQuaternion(new THREE.Quaternion()));
    const rwp = b.parent ? rootQ.clone().multiply(b.parent.getWorldQuaternion(new THREE.Quaternion())) : new THREE.Quaternion();
    rest[name] = { q0: b.quaternion.clone(), rw, rwp, rwpInv: rwp.clone().invert(), p0: b.position.clone(), s0: b.scale.clone(), rest3Inv: new THREE.Quaternion() };
  }
  for (const s of ['L', 'R']) {
    const u = scene.getObjectByName(`uArm${s}`);
    const f = scene.getObjectByName(`fArm${s}`);
    if (!u || !f) continue;
    const dir = f.getWorldPosition(_v).sub(u.getWorldPosition(_w)).applyQuaternion(rootQ).normalize();
    const inv = new THREE.Quaternion().setFromUnitVectors(DOWN, dir).invert();
    for (const n of [`uArm${s}`, `fArm${s}`, `hand${s}`]) if (rest[n]) rest[n].rest3Inv.copy(inv);
  }
  return { rest, k: model.k || 1, hold: new Set(hold) };
}

/** A live poser for one model instance. */
export function createLivePose(model, bones, hold = []) {
  const R = restOf(model, hold);
  const W = {};
  const D = {};
  const Dinv = {};
  for (const n of BONES) {
    W[n] = new THREE.Quaternion();
    D[n] = new THREE.Quaternion();
    Dinv[n] = new THREE.Quaternion();
  }
  const order = BONES; // parents always come before their children in BONES
  return {
    rest: R,
    /** Write the pose (a pose.js array) onto the bones. */
    apply(pose) {
      for (let i = 0; i < order.length; i++) {
        const n = order[i];
        const base = i * 3;
        if (n === 'root') {
          _e.set(pose[R_P] || 0, pose[R_YAW] || 0, pose[R_ROLL] || 0, 'YXZ');
          W.root.setFromEuler(_e);
          // the root bone's own channels are usually identity; the bake composes them with the body turns
          if (pose[base] || pose[base + 1] || pose[base + 2]) W.root.multiply(_qe.setFromEuler(_e.set(pose[base], pose[base + 1], pose[base + 2], 'YXZ')));
        } else {
          W[n].copy(W[PARENT[n]]).multiply(_qe.setFromEuler(_e.set(pose[base], pose[base + 1], pose[base + 2], 'YXZ')));
        }
        const r = R.rest[n];
        D[n].copy(W[n]);
        if (r) D[n].multiply(r.rest3Inv);
        Dinv[n].copy(D[n]).invert();
        const b = bones[n];
        if (!b || !r || R.hold.has(n)) continue;
        // M = D_p^-1 . D_n (the root: D_n), seen from the parent's rest frame, then the rest local rotation
        if (n === 'root') _m.copy(D[n]);
        else _m.copy(Dinv[PARENT[n]]).multiply(D[n]);
        b.quaternion.copy(r.rwpInv).multiply(_m).multiply(r.rwp).multiply(r.q0);
        if (n === 'root') {
          // offset: up R_Y, forward R_Z (the model faces +z), in the root's parent frame
          _v.set(0, (pose[R_Y] || 0) * R.k, (pose[R_Z] || 0) * R.k).applyQuaternion(r.rwpInv);
          b.position.copy(r.p0).add(_v);
          const st = pose[R_S] || 1;
          if (st !== 1) {
            // stretch along the facing (world z), squash across, mapped onto the root's own axes as the bake does
            const sx = 1 / Math.sqrt(st);
            const m = new THREE.Matrix4().makeRotationFromQuaternion(r.rw).elements;
            const ax = (c) => Math.abs(m[c * 4]) * sx + Math.abs(m[c * 4 + 1]) * sx + Math.abs(m[c * 4 + 2]) * st;
            b.scale.set(r.s0.x * ax(0), r.s0.y * ax(1), r.s0.z * ax(2));
          } else b.scale.copy(r.s0);
        }
      }
    },
  };
}
