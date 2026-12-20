// The enemies' visible weapons land where their hits do (sim/tuning.js ENEMY): forward kinematics of the shipped models' rigs (the
// stand-in skeleton scaled by each model's fitted k, scripts/ew/pod/bl_rig.py) through the attack clips, with the held weapons of
// held.js (their tips measured from the built GLBs: scripts/ew/models/weapon_mesh.py).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ENEMY } from '../../sim/tuning.js';
import { B, NB, makeLayout, makeSkeleton } from './rig.js';
import { PL, R_P, R_ROLL, R_S, R_Y, R_YAW, R_Z, clipDur, clipPose } from './pose.js';
import { ARMS } from './held.js';

const K = { brute: 1.5, dancer: 0.896 }; // the shipped models' skeleton scale (bl_rig LANDMARKS k)
const TIP = { mace: 1.08, crescent: 0.563 }; // each weapon's tip along the socket's +z, before ARMS scale
const { root, bones } = makeSkeleton(makeLayout());
for (const b of bones) b.rotation.order = 'YXZ';
const body = new THREE.Group();
body.add(root);
const pose = new Float32Array(PL);
const v = new THREE.Vector3();

/** The weapon tip of a hand (body frame, metres, the model facing +z) for a family's clip at normalised time u. */
function tipAt(fam, clip, u, hand, weapon) {
  const k = K[fam];
  clipPose(pose, fam, clip, u * clipDur(fam, clip), {});
  for (let i = 1; i < NB; i++) bones[i].rotation.set(pose[i * 3], pose[i * 3 + 1], pose[i * 3 + 2]);
  const st = pose[R_S] || 1;
  body.position.set(0, pose[R_Y], pose[R_Z]);
  body.rotation.set(pose[R_P], pose[R_YAW], pose[R_ROLL], 'YXZ');
  body.scale.set(1 / Math.sqrt(st), 1 / Math.sqrt(st), st);
  body.updateMatrixWorld(true);
  const spec = ARMS[fam].find((a) => a.id === weapon);
  return v.set(0, -0.07, (TIP[weapon] * (spec.scale || 1)) / k).applyMatrix4(bones[hand].matrixWorld).multiplyScalar(k).clone();
}

describe("the enemies' weapons land on their hit areas", () => {
  it("the brute's mace comes down on the floor at the centre of its slam circle", () => {
    const { ahead } = ENEMY.brute;
    for (const u of [0.45, 0.62, 1]) {
      const t = tipAt('brute', 'attack', u, B.handR, 'mace');
      expect(t.y).toBeLessThan(0.25); // on the floor
      expect(t.y).toBeGreaterThan(-0.25);
      // the head (its centre ~0.15 m behind the tip) at the circle's centre
      expect(Math.abs(t.z - 0.15 - ahead)).toBeLessThan(0.3);
      expect(Math.abs(t.x)).toBeLessThan(0.4);
    }
    // and it starts high overhead (the telegraph's held extreme)
    expect(tipAt('brute', 'attack', 0, B.handR, 'mace').y).toBeGreaterThan(2.2);
  });
  it("the dancer's lunge carries her blades out to the edge of her cone", () => {
    const { coneR, lunge, attackT } = ENEMY.dancer;
    let far = 0;
    for (let u = 0; u <= 1.0001; u += 0.05) far = Math.max(far, tipAt('dancer', 'attack', u, B.handR, 'crescent').z);
    const reach = far + lunge * attackT; // the sim moves her lunge * attackT along the facing during the attack
    expect(reach).toBeGreaterThan(coneR - 0.2);
    expect(reach).toBeLessThan(coneR + 0.35);
  });
});
