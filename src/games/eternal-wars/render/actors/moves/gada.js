// The Gada (moves/index.js describes what a builder may return): the prince's two-handed war mace. Everything about it is weight: a wide,
// low guard with both fists on the haft and the head up by the right shoulder; every blow is a load (the hips coil away and the mace is
// drawn back), a short violent release driven from the hips (the hips lead, the shoulders follow, the arms last), then the mace keeps
// going and drags the body after it, drops toward the floor, and is heaved back up (Hades' heavy weapons: a clear anticipation, a fast
// hit, a long recovery). The grip is a right-hander's on a long haft: the left fist at the butt, the right fist above it.
//
// The poses are authored the way a two-hander is animated: the WEAPON is placed (the right fist's grip in the body frame: facing +z, the
// model's left +x, the feet at the origin; the haft as a yaw (0 ahead, + toward the left) and a pitch (+ up; past PI/2 it tips back over
// the top)) and both arms are solved onto it (a two-bone IK per arm), the feet are solved onto the floor (each placed in the body frame).
// A strike is baked at build time into a dense track: between its keys the torso, the feet and the weapon's path are interpolated (the
// grip in the chest's frame so it rides the torso's turn, the haft by its angles so the head sweeps a true arc) and the limbs re-solved
// at every sample, so the fists never leave the haft and the feet never leave the floor. The arithmetic is rig.js's skeleton (Euler
// YXZ, the hand socket 7 cm below the hand along its -y, the weapon along the hand's +z: held.js).
import * as THREE from 'three';
import { makeLayout } from '../rig.js';

const UP_HAFT = 0.14; // the right fist sits this far up the haft from the model's grip (the gada mesh: the butt 0.16 m below its grip)
const DL = -0.2; // the left fist on the haft from the right one (toward the butt)
const GRIP = 0.07; // the hand socket below the hand bone (glb.js sockets, designs.js)
// the haft lies diagonally across each fist (a hammer grip: tipped this far from square toward the fingers), so the wrists stay near
// neutral when the arms and the mace line up in a swing
const TILT = 0.6;
const CT = Math.cos(TILT);
const ST = Math.sin(TILT);
const FLOOR = 0.04; // the ankle's height when the foot is flat (the bind pose)
const POLE_HINT = 0.6; // how much a key's elbow hint weighs against the haft's own pull (reach)
const STEP_U = 0.01; // the baked tracks' sample spacing (the fastest blow covers ~0.05 of a track per frame)
const lin = (t) => t;

export default function gada(L) {
  const { P, B, R_Y, R_Z, R_P, R_YAW, R_ROLL, easeIn, easeOut, smooth } = L;
  const LAY = makeLayout();
  const off = (n) => new THREE.Vector3(LAY.offset[B[n] * 3], LAY.offset[B[n] * 3 + 1], LAY.offset[B[n] * 3 + 2]);
  const UPPER = -off('fArmR').y;
  const FORE = -off('handR').y;
  const THIGH = -off('shinL').y;
  const SHIN = 0.45; // the ankle below the knee (rig.js has no foot bone; the bind pose's ankle sits FLOOR above the ground)
  const eu = new THREE.Euler(0, 0, 0, 'YXZ');
  const q = (x, y, z) => new THREE.Quaternion().setFromEuler(eu.set(x, y, z, 'YXZ'));
  const qb = (pose, n) => q(pose[B[n] * 3], pose[B[n] * 3 + 1], pose[B[n] * 3 + 2]);
  const toEuler = (quat) => (eu.setFromQuaternion(quat, 'YXZ'), [eu.x, eu.y, eu.z]);
  const vec = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const perp = (v, axis) => v.clone().sub(axis.clone().multiplyScalar(v.dot(axis)));
  const haftDir = ([yaw, pitch]) => new THREE.Vector3(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw));
  const report = []; // the solver's misses (m), for the checks: gada.report

  // the chest's (or the hips') frame in the body frame for a compiled pose: joint position + world rotation
  function frameOf(pose, upto) {
    const pos = new THREE.Vector3(0, pose[R_Y], pose[R_Z]);
    const rot = q(pose[R_P], pose[R_YAW], pose[R_ROLL]);
    for (const n of upto === 'hips' ? ['hips'] : ['hips', 'spine', 'chest']) {
      pos.add(off(n).applyQuaternion(rot));
      rot.multiply(qb(pose, n));
    }
    return { pos, rot, inv: rot.clone().invert() };
  }

  // the upper arm and forearm reaching from the shoulder S to the wrist W, the elbow toward `pole` (chest frame)
  function arm(S, W, pole) {
    const d = W.clone().sub(S);
    const n = d.clone().normalize();
    const len = Math.min(Math.max(d.length(), Math.abs(UPPER - FORE) + 1e-3), UPPER + FORE - 1e-4);
    const cosA = (UPPER * UPPER + len * len - FORE * FORE) / (2 * UPPER * len);
    let m = perp(pole, n);
    if (m.lengthSq() < 1e-8) m = perp(new THREE.Vector3(0, 0, 1), n);
    m.normalize();
    const E = S.clone().addScaledVector(n, UPPER * cosA).addScaledVector(m, UPPER * Math.sqrt(Math.max(0, 1 - cosA * cosA)));
    const Wr = S.clone().addScaledVector(n, len);
    const uDir = E.clone().sub(S).normalize();
    const fDir = Wr.clone().sub(E).normalize();
    // the upper arm: its -y along the bone, its +z the way the forearm folds (a negative forearm x folds it toward +z)
    let zA = perp(fDir, uDir);
    if (zA.lengthSq() < 1e-6) zA = perp(m, uDir);
    zA.normalize();
    const yA = uDir.clone().negate();
    const qU = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(yA, zA), yA, zA));
    const bend = Math.acos(Math.max(-1, Math.min(1, uDir.dot(fDir))));
    return { qU, bend, qF: qU.clone().multiply(q(-bend, 0, 0)), miss: Wr.distanceTo(W) };
  }

  // one arm onto a grip point G with the haft along D (both in the chest frame): writes the upper arm, forearm and hand angles and
  // returns how far the wrist fell short (0 when reached). The fist's roll about the haft is the one nearest the forearm's own frame
  // (the least wrist turn: no flipped or wound-up hands).
  function reach(out, side, G, D, poleHint) {
    const S = off(`uArm${side}`);
    // the elbow points away from the haft (a fist's thumb side faces the inside of the elbow), nudged by the key's hint
    const pole = vec(poleHint).normalize().multiplyScalar(POLE_HINT).sub(D);
    let a = perp(S.clone().sub(G), D);
    if (a.lengthSq() < 1e-8) a = perp(new THREE.Vector3(0, 1, 0), D);
    a.normalize();
    const b = new THREE.Vector3().crossVectors(D, a);
    let yw = a.clone(); // the fist's side across the haft, toward the wrist
    let fr = null;
    for (let it = 0; it < 4; it++) {
      fr = arm(S, G.clone().addScaledVector(yw, GRIP * CT).addScaledVector(D, -GRIP * ST), pole);
      if (it === 3) break; // the last pass keeps the roll its wrist was solved for
      // the hand's columns: x = yw x D, y = CT yw - ST D, z = ST yw + CT D; maximise trace(forearm^T hand) over yw = cos(p) a + sin(p) b
      const fx = new THREE.Vector3(1, 0, 0).applyQuaternion(fr.qF);
      const fy = new THREE.Vector3(0, 1, 0).applyQuaternion(fr.qF);
      const fz = new THREE.Vector3(0, 0, 1).applyQuaternion(fr.qF);
      const A = -fx.dot(b) + CT * fy.dot(a) + ST * fz.dot(a);
      const Bs = fx.dot(a) + CT * fy.dot(b) + ST * fz.dot(b);
      const ph = Math.atan2(Bs, A);
      yw = a.clone().multiplyScalar(Math.cos(ph)).addScaledVector(b, Math.sin(ph));
    }
    const qW = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(yw, D), yw, D));
    const qH = qW.multiply(q(-TILT, 0, 0));
    out.set(toEuler(fr.qU), B[`uArm${side}`] * 3);
    out.set([-fr.bend, 0, 0], B[`fArm${side}`] * 3);
    out.set(toEuler(fr.qF.clone().invert().multiply(qH)), B[`hand${side}`] * 3);
    return fr.miss;
  }

  // the weapon in a pose: the right fist at w.grip (body frame) or w.gripC (chest frame), the haft along w.haft ([yaw, pitch], body frame)
  // or w.dirC (chest frame); w.poleR / w.poleL the elbows' directions (chest frame); w.one = the right hand only
  function wield(out, w, name) {
    const F = frameOf(out, 'chest');
    const G = w.gripC ? vec(w.gripC) : vec(w.grip).sub(F.pos).applyQuaternion(F.inv);
    const D = w.dirC ? vec(w.dirC).normalize() : haftDir(w.haft).applyQuaternion(F.inv);
    const missR = reach(out, 'R', G, D, w.poleR || [-1, -0.7, -0.15]);
    const missL = w.one ? 0 : reach(out, 'L', G.clone().addScaledVector(D, DL), D, w.poleL || [1, -0.7, -0.15]);
    if (name && (missR > 0.005 || missL > 0.005)) report.push({ name, missR: +missR.toFixed(3), missL: +missL.toFixed(3) });
    return out;
  }

  // the legs: each foot flat on the floor at [x, z] in the body frame (lifted: [x, z, height])
  function legFK(tx, tz, sx) {
    const qt = q(tx, 0, tz);
    return new THREE.Vector3(0, -THIGH, 0).applyQuaternion(qt).add(new THREE.Vector3(0, -SHIN, 0).applyQuaternion(qt.multiply(q(sx, 0, 0))));
  }
  function plant(out, side, foot) {
    const H = frameOf(out, 'hips');
    const hip = H.pos.clone().add(off(`thigh${side}`).applyQuaternion(H.rot));
    const T = new THREE.Vector3(foot[0], FLOOR + (foot[2] || 0), foot[1]).sub(hip).applyQuaternion(H.inv);
    T.setLength(Math.min(T.length(), THIGH + SHIN - 2e-3));
    // from the planar solution (the knee forward), a few Newton steps on (thigh x, thigh z, shin x)
    const beta = Math.acos(Math.min(1, T.length() / (THIGH + SHIN)));
    const v = [-(Math.atan2(T.z, Math.hypot(T.x, T.y)) + beta), Math.atan2(T.x, -T.y), 2 * beta];
    for (let it = 0; it < 24; it++) {
      const f0 = legFK(v[0], v[1], v[2]).sub(T);
      if (f0.length() < 1e-5) break;
      const J = [];
      for (let k = 0; k < 3; k++) {
        const w2 = v.slice();
        w2[k] += 1e-4;
        J.push(legFK(w2[0], w2[1], w2[2]).sub(T).sub(f0).divideScalar(1e-4));
      }
      const M = new THREE.Matrix3().set(J[0].x, J[1].x, J[2].x, J[0].y, J[1].y, J[2].y, J[0].z, J[1].z, J[2].z);
      if (Math.abs(M.determinant()) < 1e-9) break;
      const step = f0.applyMatrix3(M.invert());
      v[0] -= step.x;
      v[1] -= step.y;
      v[2] = Math.max(0.02, v[2] - step.z);
    }
    out.set([v[0], 0, v[1]], B[`thigh${side}`] * 3);
    out.set([v[2], 0, 0], B[`shin${side}`] * 3);
  }

  // the arms' angles of a baked sample written whole turns nearest the previous sample's, so blending two neighbouring samples never
  // spins a limb the long way round (three's YXZ keeps x within +-PI/2: where a wrist's x passes the gimbal, y and z step by PI together,
  // which near the gimbal is the same hand)
  const ARM_BONES = ['uArmL', 'fArmL', 'handL', 'uArmR', 'fArmR', 'handR'].map((n) => B[n] * 3);
  const near = (v, ref) => v + Math.round((ref - v) / (2 * Math.PI)) * 2 * Math.PI;
  function unwrapArms(out, prev) {
    for (const i of ARM_BONES) for (let c = 0; c < 3; c++) out[i + c] = near(out[i + c], prev[i + c]);
  }

  // the unwrapping can leave a wrist that passed its gimbal (forearm-relative x near +-PI/2) whole turns of y and z away from the end
  // key's own numbers (the same hand): the turns are dropped at the sample nearest the gimbal, where y and z turning together leaves the
  // hand where it is (x near +PI/2: only y - z counts; near -PI/2: y + z), so the track ends on its end key's numbers exactly
  function anchorEnd(track, name) {
    const last = track[track.length - 1][1];
    const end = solve(KEYS[name]);
    for (const i of ARM_BONES) {
      const d = [last[i] - end[i], last[i + 1] - end[i + 1], last[i + 2] - end[i + 2]];
      if (Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]) < 1e-4) continue;
      const g = Math.sign(d[1]) === Math.sign(d[2]) ? Math.PI / 2 : -Math.PI / 2;
      let best = 1;
      for (let k = 1; k < track.length; k++) if (Math.cos(track[k][1][i] - g) > Math.cos(track[best][1][i] - g)) best = k;
      if (Math.abs(d[0]) > 1e-3 || Math.abs(Math.abs(d[1]) - Math.abs(d[2])) > 1e-3) report.push({ name: `${name} end`, d });
      // the step happens between a sample and its own copy a sliver later (the same hand, renumbered), so no frame blends across it
      const [u0, p0] = track[best - 1];
      const twin = Float32Array.from(p0);
      track.splice(best, 0, [Math.min(u0 + 5e-4, (u0 + track[best][0]) / 2), twin, lin]);
      for (let k = best; k < track.length; k++) for (let c = 0; c < 3; c++) track[k][1][i + c] -= d[c];
    }
  }

  // a key: { name, torso (sparse: hips spine chest head _y _z ...), feet { L, R }, grip, haft, poleR?, poleL? }
  const KEYS = {};
  const key = (name, torso, feet, grip, haft, o = {}) => (KEYS[name] = { name, torso, feet, grip, haft, ...o });
  function solve(k, w = k) {
    const out = P(k.torso);
    plant(out, 'L', k.feet.L);
    plant(out, 'R', k.feet.R);
    return wield(out, w, k.name);
  }
  // a strike track baked from [[u, key, ease], ...]: torso channels, feet, the grip (chest frame), the haft angles and the elbows blended
  function bake(keys) {
    const ks = keys.map(([u, k, ease]) => {
      const torso = P(k.torso);
      const F = frameOf(torso, 'chest');
      const gripC = vec(k.grip).sub(F.pos).applyQuaternion(F.inv);
      return { u, k, ease: ease || smooth, torso, gripC };
    });
    const us = new Set(ks.map((x) => x.u));
    for (let u = 0; u < 1; u += STEP_U) us.add(Math.round(u * 1000) / 1000);
    const track = [];
    for (const u of [...us].sort((a, b) => a - b)) {
      let i = 1;
      while (i < ks.length - 1 && u > ks[i].u) i++;
      const a = ks[i - 1];
      const b = ks[i];
      const f = b.ease(Math.min(1, Math.max(0, (u - a.u) / (b.u - a.u))));
      const out = new Float32Array(a.torso.length);
      for (let c = 0; c < out.length; c++) out[c] = a.torso[c] + (b.torso[c] - a.torso[c]) * f;
      const mix = (x, y) => x.map((v, j) => v + ((y[j] ?? 0) - v) * f);
      plant(out, 'L', mix([...a.k.feet.L, 0].slice(0, 3), [...b.k.feet.L, 0].slice(0, 3)));
      plant(out, 'R', mix([...a.k.feet.R, 0].slice(0, 3), [...b.k.feet.R, 0].slice(0, 3)));
      const def = { poleR: [-1, -0.7, -0.15], poleL: [1, -0.7, -0.15] };
      wield(out, {
        gripC: a.gripC.clone().lerp(b.gripC, f).toArray(),
        dirC: null,
        haft: mix(a.k.haft, b.k.haft),
        poleR: mix(a.k.poleR || def.poleR, b.k.poleR || def.poleR),
        poleL: mix(a.k.poleL || def.poleL, b.k.poleL || def.poleL),
      }, f === 0 || f === 1 ? (f === 0 ? a : b).k.name : `${a.k.name}>${b.k.name}`);
      if (track.length) unwrapArms(out, track[track.length - 1][1]);
      track.push([u, out, lin]);
    }
    anchorEnd(track, ks[ks.length - 1].k.name);
    return track;
  }

  // ---------------------------------------------------------------- the guard
  // feet wide and split (the left forward), knees bent, turned a little side-on; the left fist low at the belly, the right across the
  // chest, the haft rising past the right shoulder (the head's weight hangs over the back foot, ready to be thrown)
  const OVER = { poleR: [-0.8, 0.1, 0.6], poleL: [0.8, 0.1, 0.6] }; // the elbows of the overhead raise: forward and out
  const K_STAND = key('stand',
    { hips: [0, -0.32, 0], spine: [0.16, 0.08, 0], chest: [0.06, -0.06, 0], head: [-0.12, 0.28, 0], _y: -0.15 },
    { L: [0.2, 0.26], R: [-0.24, -0.2] }, [-0.12, 1.08, 0.33], [-1.75, 0.95]);
  const STAND = solve(K_STAND);

  // ---------------------------------------------------------------- strike 1: the side swing (right to left), the blow lands at 9 of 30
  const K1 = {
    coil: key('s1 coil', { hips: [0, -0.62, 0], spine: [0.2, -0.34, 0.04], chest: [0.04, -0.24, 0], head: [-0.1, 0.9, 0], _y: -0.18 },
      { L: [0.2, 0.28], R: [-0.24, -0.22] }, [-0.32, 1.22, 0.02], [-2.5, 0.9], { poleR: [-0.5, -0.8, -0.2], poleL: [0.3, -1, 0.2] }),
    mid: key('s1 mid', { hips: [0, -0.1, 0], spine: [0.24, -0.2, 0], chest: [0.05, -0.15, 0], head: [-0.15, 0.4, 0], _y: -0.19 },
      { L: [0.22, 0.36, 0.06], R: [-0.24, -0.27] }, [-0.15, 1.1, 0.45], [-1.6, 0.15]),
    hit: key('s1 hit', { hips: [0, 0.35, 0], spine: [0.28, -0.03, -0.04], chest: [0.06, -0.02, 0], head: [-0.2, -0.3, 0], _y: -0.21 },
      { L: [0.24, 0.46], R: [-0.24, -0.32] }, [0.12, 1.08, 0.55], [-0.25, -0.1]),
    thru: key('s1 thru', { hips: [0, 0.62, 0], spine: [0.24, 0.3, -0.05], chest: [0.06, 0.18, 0], head: [-0.16, -0.9, 0], _y: -0.21 },
      { L: [0.24, 0.46], R: [-0.24, -0.32] }, [0.33, 1.0, 0.26], [1.7, -0.25], { poleR: [-0.3, -1, 0.3], poleL: [0.8, -0.8, -0.2] }),
    drop: key('s1 drop', { hips: [0, 0.64, 0], spine: [0.36, 0.34, -0.08], chest: [0.08, 0.22, 0], head: [-0.3, -0.95, 0], _y: -0.25 },
      { L: [0.24, 0.46], R: [-0.24, -0.32] }, [0.365, 0.9, 0.163], [2.1, -0.75], { poleR: [-0.3, -1, 0.3], poleL: [0.8, -0.8, -0.2] }),
    hold: key('s1 hold', { hips: [0, 0.55, 0], spine: [0.3, 0.28, -0.05], chest: [0.07, 0.17, 0], head: [-0.24, -0.8, 0], _y: -0.22 },
      { L: [0.23, 0.42], R: [-0.24, -0.3] }, [0.36, 0.95, 0.22], [1.95, -0.55], { poleR: [-0.3, -1, 0.3], poleL: [0.8, -0.8, -0.2] }),
    lift: key('s1 lift', { hips: [0, 0, 0], spine: [0.2, 0, 0], chest: [0.05, 0, 0], head: [-0.15, 0, 0], _y: -0.18 },
      { L: [0.22, 0.34], R: [-0.24, -0.25] }, [-0.04, 1.05, 0.38], [0.6, 0.9]),
  };

  // ---------------------------------------------------------------- strike 2: the backswing (left to right), lands at 11 of 34
  const K2 = {
    coil: key('s2 coil', { hips: [0, 0.66, 0], spine: [0.18, 0.34, -0.04], chest: [0.04, 0.22, 0], head: [-0.1, -0.95, 0], _y: -0.18 },
      { L: [0.22, 0.34], R: [-0.24, -0.26] }, [0.3, 1.22, 0.036], [2.5, 0.9], { poleR: [-0.2, -1, 0.3], poleL: [0.6, -0.8, -0.3] }),
    mid: key('s2 mid', { hips: [0, 0.1, 0], spine: [0.22, 0.2, 0], chest: [0.05, 0.15, 0], head: [-0.15, -0.45, 0], _y: -0.2 },
      { L: [0.22, 0.4, 0.05], R: [-0.24, -0.3] }, [0.15, 1.12, 0.45], [1.6, 0.15]),
    hit: key('s2 hit', { hips: [0, -0.25, 0], spine: [0.28, 0.15, 0.04], chest: [0.06, 0.1, 0], head: [-0.2, 0, 0], _y: -0.21 },
      { L: [0.24, 0.48], R: [-0.24, -0.34] }, [-0.12, 1.1, 0.5], [0.25, -0.1]),
    thru: key('s2 thru', { hips: [0, -0.6, 0], spine: [0.24, -0.25, 0.05], chest: [0.06, -0.15, 0], head: [-0.16, 0.9, 0], _y: -0.21 },
      { L: [0.24, 0.48], R: [-0.24, -0.34] }, [-0.329, 1.0, 0.261], [-1.7, -0.25], { poleR: [-0.9, -0.7, -0.2], poleL: [0.3, -1, 0.3] }),
    drop: key('s2 drop', { hips: [0, -0.66, 0], spine: [0.36, -0.3, 0.08], chest: [0.08, -0.19, 0], head: [-0.3, 1.0, 0], _y: -0.25 },
      { L: [0.24, 0.46], R: [-0.24, -0.33] }, [-0.365, 0.9, 0.163], [-2.1, -0.75], { poleR: [-0.9, -0.7, -0.2], poleL: [0.3, -1, 0.3] }),
    heave: key('s2 heave', { hips: [0, -0.4, 0], spine: [0.16, -0.06, 0.03], chest: [0.02, -0.04, 0], head: [-0.1, 0.5, 0], _y: -0.15 },
      { L: [0.22, 0.36], R: [-0.24, -0.26] }, [-0.181, 1.2, 0.264], [-2.4, 0.85], { poleR: [-0.8, -0.6, 0], poleL: [0.5, -1, 0.3] }),
  };

  // ---------------------------------------------------------------- strike 3: the crushing blow, lands at 22 of 54
  // raised to the art's stance (both fists over the head, the mace head high and back over the right shoulder, the back arched), a
  // breath at the top, then over the top and down into the floor at the centre of the blow (sim: a circle 1.3 m ahead)
  const K3 = {
    // the second blow's heave, its haft written over the top (pitch past PI/2) so the raise continues up rather than round
    start: { ...K2.heave, name: 's3 start', haft: [0.742, 2.29] },
    rise: key('s3 rise', { hips: [0, -0.2, 0], spine: [0, -0.03, 0], chest: [-0.04, -0.02, 0], head: [0, 0.25, 0], _y: -0.1 },
      { L: [0.2, 0.3], R: [-0.24, -0.24] }, [-0.097, 1.45, 0.23], [0.84, 1.94], { poleR: [-1, -0.3, 0.3], poleL: [0.9, -0.4, 0.4] }),
    raised: key('s3 raised', { hips: [0, -0.06, 0], spine: [-0.22, 0, 0], chest: [-0.12, 0, 0], head: [0.22, 0.06, 0], _y: -0.05 },
      { L: [0.2, 0.34], R: [-0.24, -0.26] }, [-0.04, 1.92, -0.08], [0.9, 2.29], OVER),
    peak: key('s3 peak', { hips: [0, -0.04, 0], spine: [-0.3, 0, 0], chest: [-0.16, 0, 0], head: [0.32, 0.04, 0], _y: -0.03 },
      { L: [0.2, 0.42, 0.08], R: [-0.24, -0.28] }, [-0.04, 1.88, -0.14], [0.75, 2.55], OVER),
    hit: key('s3 hit', { hips: [0, -0.04, 0], spine: [0.62, 0, 0], chest: [0.2, 0, 0], head: [-0.5, 0, 0], _y: -0.36 },
      { L: [0.2, 0.62], R: [-0.24, -0.46] }, [0, 0.59, 0.58], [0, -0.6], { poleR: [-1, -0.4, 0.2], poleL: [1, -0.4, 0.2] }),
    squash: key('s3 squash', { hips: [0, -0.04, 0], spine: [0.7, 0, 0], chest: [0.22, 0, 0], head: [-0.55, 0, 0], _y: -0.41 },
      { L: [0.2, 0.62], R: [-0.24, -0.46] }, [0, 0.56, 0.56], [0, -0.46], { poleR: [-1, -0.4, 0.2], poleL: [1, -0.4, 0.2] }),
    hold: key('s3 hold', { hips: [0, -0.06, 0], spine: [0.6, 0, 0], chest: [0.18, 0, 0], head: [-0.42, 0.05, 0], _y: -0.35 },
      { L: [0.2, 0.6], R: [-0.24, -0.44] }, [-0.02, 0.6, 0.57], [-0.03, -0.6], { poleR: [-1, -0.4, 0.2], poleL: [1, -0.4, 0.2] }),
    heave: key('s3 heave', { hips: [0, -0.2, 0], spine: [0.3, 0.02, 0], chest: [0.08, -0.02, 0], head: [-0.2, 0.2, 0], _y: -0.22 },
      { L: [0.2, 0.42], R: [-0.24, -0.32] }, [-0.1, 0.95, 0.42], [-0.6, 0.5]),
  };

  // ---------------------------------------------------------------- the dash: a shoulder charge, the mace tucked tight across the body
  const DASH = solve(key('dash', { hips: [0, -0.45, 0], spine: [0.5, -0.2, -0.06], chest: [0.1, -0.1, 0], head: [-0.4, 0.55, 0], _s: 1.12 },
    { L: [0.14, 0.5, 0.04], R: [-0.16, -0.5, 0.12] }, [-0.2, 1.2, 0.35], [-2.0, 0.8]));

  // ---------------------------------------------------------------- the special (the slam): raised overhead and held, then the smash
  const CHARGE = solve(key('charge', { hips: [0, -0.06, 0], spine: [-0.26, 0, 0], chest: [-0.14, 0, 0], head: [0.26, 0.04, 0], _y: -0.16 },
    { L: [0.28, 0.28], R: [-0.3, -0.26] }, [-0.04, 1.8, -0.1], [0.8, 2.35], OVER));
  const RELEASE = solve(key('release', { hips: [0, 0, 0], spine: [0.72, 0, 0], chest: [0.22, 0, 0], head: [-0.58, 0, 0], _y: -0.44 },
    { L: [0.28, 0.58], R: [-0.3, -0.44] }, [0, 0.54, 0.56], [0, -0.5], { poleR: [-1, -0.4, 0.2], poleL: [1, -0.4, 0.2] }));

  // ---------------------------------------------------------------- the sprint: the mace on the right shoulder in the right fist
  const CARRY = wield(P({}), { one: true, gripC: [-0.2, 0.04, 0.24], dirC: [-0.22, 0.55, -0.81], poleR: [-0.7, -0.7, 0] }, 'carry');
  const CARRY_ARM = ['uArmR', 'fArmR', 'handR'].flatMap((n) => [0, 1, 2].map((k) => [B[n] * 3 + k, CARRY[B[n] * 3 + k]]));
  const UARM_R = B.uArmR * 3;
  function carry(out, phase, a) {
    for (const [i, v] of CARRY_ARM) out[i] += (v - out[i]) * a;
    // the mace's weight bounces on the shoulder with each footfall
    out[UARM_R] += Math.sin(phase * 2) * 0.05 * a;
  }

  const set = {
    stand: STAND,
    carry,
    // a quick load (the hips coil away, the mace drawn back), the release whipped from the hips, then the mace pulls him round and drops
    strike1: bake([
      [0, K_STAND],
      [0.19, K1.coil, easeOut],
      [0.3, K1.mid, easeIn],
      [0.36, K1.hit, lin],
      [0.5, K1.thru, easeOut],
      [0.62, K1.drop, smooth],
      [0.84, K1.hold, smooth],
      [0.93, K1.lift, smooth],
      [1, K_STAND, smooth],
    ]),
    // from where the first blow left the mace: drawn up over the left shoulder, whipped back across, dropped, heaved onto the shoulder
    strike2: bake([
      [0, K1.hold],
      [0.22, K2.coil, easeOut],
      [0.35, K2.mid, easeIn],
      [0.42, K2.hit, lin],
      [0.56, K2.thru, easeOut],
      [0.68, K2.drop, smooth],
      [0.86, K2.heave, smooth],
      [1, K_STAND, smooth],
    ]),
    // raised over the head, a breath at the top, brought down into the floor; it stays planted while he crouches over it, then is dragged
    // up into the guard
    strike3: bake([
      [0, K3.start],
      [0.12, K3.rise, easeOut],
      [0.3, K3.raised, smooth],
      [0.37, K3.peak, easeOut],
      [0.43, K3.hit, easeIn],
      [0.49, K3.squash, easeOut],
      [0.7, K3.hold, smooth],
      [0.88, K3.heave, smooth],
      [1, K_STAND, smooth],
    ]),
    // the blow lands on the sim's active frame: the head crosses the facing (strikes 1, 2) or meets the floor (strike 3)
    swing: {
      strike1: { u0: 0.03, hit: 0.36 },
      strike2: { u0: 0.02, hit: 0.42 },
      strike3: { u0: 0.02, hit: 0.43 },
    },
    dash: DASH,
    charge: CHARGE,
    release: RELEASE,
    // held a hand's width up the haft from the model's grip (so the left fist fits below the right one), tipped across the fist
    arms: [{ hand: 'R', id: 'gada', at: [0, UP_HAFT * ST, -UP_HAFT * CT], rot: [TILT, 0, 0] }],
  };
  gada.report = report;
  return set;
}
