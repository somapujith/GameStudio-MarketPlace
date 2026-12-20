// The Khadga's visible swing = its hit (sim/tuning.js PLAYER): forward kinematics of the prince's rig through each swing clip, on the
// sim's clock (heroSwingU), checked against the sim's active frame, reach and arc. The 3D model plays the same tracks (baked).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { STEP } from '../../game/config.js';
import { PLAYER } from '../../sim/tuning.js';
import { B, NB, makeLayout, makeSkeleton } from './rig.js';
import { HERO_SWING, PL, R_P, R_ROLL, R_S, R_Y, R_YAW, R_Z, clipPose, heroSwingU } from './pose.js';

const TIP = 1.14; // the held Khadga's tip along the hand socket's +z (held.js)
const layout = makeLayout();
const { root, bones } = makeSkeleton(layout);
for (const b of bones) b.rotation.order = 'YXZ';
const body = new THREE.Group();
body.add(root);
const v = new THREE.Vector3();
const pose = new Float32Array(PL);

/** The blade tip (body frame: facing +z, the body's left +x) for clip at normalised time u. */
function tipAt(clip, u) {
  clipPose(pose, 'hero', clip, u, { dur: 1 });
  for (let i = 1; i < NB; i++) bones[i].rotation.set(pose[i * 3], pose[i * 3 + 1], pose[i * 3 + 2]);
  const st = pose[R_S] || 1;
  body.position.set(0, pose[R_Y], pose[R_Z]);
  body.rotation.set(pose[R_P], pose[R_YAW], pose[R_ROLL], 'YXZ');
  body.scale.set(1 / Math.sqrt(st), 1 / Math.sqrt(st), st);
  body.updateMatrixWorld(true);
  v.set(0, 0, TIP).applyMatrix4(bones[B.handR].matrixWorld);
  return { ang: Math.atan2(v.x, v.z), reach: Math.hypot(v.x, v.z), y: v.y };
}

/** Metres of the swing's lunge still to come after its active frame. */
function lungeAfterHit(s) {
  const [t0, t1] = s.lungeAt;
  if (!(s.lunge > 0) || t1 <= t0) return 0;
  return (s.lunge * Math.max(0, t1 - Math.max(t0, s.hitAt))) / (t1 - t0);
}

const SWINGS = [
  ['strike1', PLAYER.strikes[0]],
  ['strike2', PLAYER.strikes[1]],
  ['strike3', PLAYER.strikes[2]],
  ['strike1', PLAYER.dashStrike, 'the dash-strike'],
];

describe("the prince's blade crosses the front on the sim's active frame, as far as the blow reaches", () => {
  for (const [clip, s, label = clip] of SWINGS) {
    it(`${label}: tip across the facing at hitAt, reach and arc as the hit's`, () => {
      const uHit = heroSwingU(clip, s.hitAt, s.hitAt, s.dur);
      expect(uHit).toBeCloseTo(HERO_SWING[clip].hit, 6);
      const hit = tipAt(clip, uHit);
      // crossing the front (within 10 degrees of the facing) at a height a blow lands at
      expect(Math.abs(hit.ang)).toBeLessThan(0.18);
      expect(hit.y).toBeGreaterThan(0.2);
      expect(hit.y).toBeLessThan(1.7);
      // reach: the hit reaches (to an enemy's edge) as far as the tip goes, give or take: never a blow far past the blade
      const visible = hit.reach + lungeAfterHit(s);
      expect(s.range).toBeGreaterThan(visible - 0.15);
      expect(s.range).toBeLessThan(visible + 0.45);
      if (s.shape === 'arc') {
        // within 3 frames either side of the active frame the blade sweeps through the whole hit arc
        let lo = 0;
        let hi = 0;
        for (let t = Math.max(0, s.hitAt - 3 * STEP); t <= s.hitAt + 3 * STEP + 1e-9; t += STEP / 4) {
          const a = tipAt(clip, heroSwingU(clip, t, s.hitAt, s.dur)).ang;
          lo = Math.min(lo, a);
          hi = Math.max(hi, a);
        }
        expect(lo).toBeLessThan(-s.arc / 2);
        expect(hi).toBeGreaterThan(s.arc / 2);
      } else {
        // a chop: the tip comes down along the facing (inside the hit band) and ends on the floor ahead of him
        const end = tipAt(clip, 1);
        expect(Math.abs(end.ang)).toBeLessThan(0.2);
        expect(end.reach).toBeGreaterThan(1.3);
        expect(end.y).toBeLessThan(0.45);
        expect(Math.abs(Math.sin(hit.ang)) * hit.reach).toBeLessThan(s.w / 2);
      }
    });
  }

  it('the swing clock starts part-wound, reaches the contact at hitAt and ends at 1', () => {
    const s = PLAYER.strikes[0];
    expect(heroSwingU('strike1', 0, s.hitAt, s.dur)).toBeCloseTo(HERO_SWING.strike1.u0, 6);
    expect(heroSwingU('strike1', s.dur, s.hitAt, s.dur)).toBeCloseTo(1, 6);
    expect(heroSwingU('strike1', s.hitAt / 2, s.hitAt, s.dur)).toBeLessThan(HERO_SWING.strike1.hit);
    // a clip without a map (or no active frame) is plain t / dur
    expect(heroSwingU('cast', 0.1, 0, 0.25)).toBeCloseTo(0.4, 6);
  });
});
