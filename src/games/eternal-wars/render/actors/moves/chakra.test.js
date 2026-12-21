// The Chakra's moves (moves/chakra.js): forward kinematics of the prince's rig through its clips (feet on the floor, the throw leaving
// the hand ahead of him on the sim's active frame) and its life in the hand (spun, hidden from the release until it is back, caught).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { WEAPONS } from '../../../sim/weapons.js';
import { B, NB, makeLayout, makeSkeleton } from '../rig.js';
import { PL, R_P, R_ROLL, R_S, R_Y, R_YAW, R_Z, clipPose, heroSet, heroSwingU, swingOf } from '../pose.js';
import { CHAKRA_SWING, heldUpdate, plant } from './chakra.js';

const CK = WEAPONS.chakra;
const layout = makeLayout();
const { root, bones } = makeSkeleton(layout);
for (const b of bones) b.rotation.order = 'YXZ';
const body = new THREE.Group();
body.add(root);
const v = new THREE.Vector3();
const pose = new Float32Array(PL);

function posed(clip, u, dur = 1) {
  clipPose(pose, 'hero', clip, u * dur, { dur, weapon: 'chakra', gather: 1, charge: 1 });
  for (let i = 1; i < NB; i++) bones[i].rotation.set(pose[i * 3], pose[i * 3 + 1], pose[i * 3 + 2]);
  const st = pose[R_S] || 1;
  body.position.set(0, pose[R_Y], pose[R_Z]);
  body.rotation.set(pose[R_P], pose[R_YAW], pose[R_ROLL], 'YXZ');
  body.scale.set(1 / Math.sqrt(st), 1 / Math.sqrt(st), st);
  body.updateMatrixWorld(true);
}
const ankle = (shin) => bones[shin].localToWorld(v.set(0, -0.45, 0)).y;
const hand = () => bones[B.handR].localToWorld(v.set(0, -0.07, 0)).clone();

function slot() {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  group.add(inner);
  return { id: 'chakra', group, inner, tip: new THREE.Vector3(), painted: true };
}
const ctx = { clip: 'idle', t: 0, u: 0, dt: 1 / 60, time: 0, speed: 0, charge: 0, combo: 1 };
/** One frame of the chakra in the hand; returns whether it is shown. */
function frame(held, clip, t, dur) {
  held[0].group.visible = true; // the actors show the held weapon every frame before heldUpdate
  ctx.clip = clip;
  ctx.t = t;
  ctx.u = Math.min(1, t / dur);
  ctx.time += ctx.dt;
  heldUpdate(held, ctx);
  return held[0].group.visible;
}

describe("the Chakra's clips", () => {
  const set = heroSet('chakra');
  const STRIKES = { strike1: CK.strikes[0], strike2: CK.strikes[1], strike3: CK.strikes[2] };

  it('is a moveset of its own: stance, carry, three throws on its swing map, the dash and the wheel', () => {
    for (const k of ['stand', 'carry', 'strike1', 'strike2', 'strike3', 'dash', 'charge', 'release', 'heldUpdate']) expect(set[k], k).toBeTruthy();
    expect(swingOf('chakra')).toBe(CHAKRA_SWING);
  });

  it('keeps both feet on the floor through the stance, every key of the throws and the wheel', () => {
    const keys = [['idle', 0]];
    for (const k of Object.keys(STRIKES)) for (const [u] of set[k]) keys.push([k, u]);
    keys.push(['special', 0.5], ['release', 0.5]);
    for (const [clip, u] of keys) {
      posed(clip, u);
      expect(ankle(B.shinL), `${clip} ${u} left`).toBeCloseTo(0.035, 2);
      expect(ankle(B.shinR), `${clip} ${u} right`).toBeCloseTo(0.035, 2);
    }
  });

  it("plant solves a leg's knee for its ankle, on the branch of the shin it was given", () => {
    const d = plant({ thighL: [-0.6, 0, 0], thighR: [0.3, 0, 0], _y: -0.12 });
    expect(d.shinL[0]).toBeGreaterThan(0.6); // bent past plumb
    expect(d.shinR[0]).toBeGreaterThan(0);
    const reach = plant({ thighL: [-0.5, 0, 0], shinL: [0.1, 0, 0], _y: -0.08 });
    expect(reach.shinL[0]).toBeLessThan(0.5); // the reaching leg stays ahead of plumb
  });

  for (const [clip, s] of Object.entries(STRIKES)) {
    it(`${clip}: the throw leaves the hand ahead of him, at a throwing height, on the sim's active frame`, () => {
      const dur = s.dur;
      const uHit = heroSwingU(clip, s.hitAt, s.hitAt, dur, CHAKRA_SWING);
      expect(uHit).toBeCloseTo(CHAKRA_SWING[clip].hit, 6);
      posed(clip, uHit, dur);
      const p = hand();
      expect(p.z).toBeGreaterThan(0.45);
      expect(Math.abs(Math.atan2(p.x, p.z))).toBeLessThan(0.3);
      expect(p.y).toBeGreaterThan(0.9);
      expect(p.y).toBeLessThan(1.5);
      // wound up before it: the hand starts behind or across him
      posed(clip, CHAKRA_SWING[clip].u0, dur);
      const w = hand();
      expect(w.z < 0.1 || Math.abs(w.x) > 0.3 || w.y > 1.5).toBe(true);
    });
  }
});

describe('the Chakra in the hand', () => {
  it('spins on the finger while idle (the ring turns, nothing else moves it)', () => {
    const held = [slot()];
    frame(held, 'idle', 0.5, 4);
    const a = held[0].inner.rotation.y;
    expect(frame(held, 'idle', 0.52, 4)).toBe(true);
    expect(held[0].inner.rotation.y).not.toBeCloseTo(a, 3);
  });

  it('leaves the hand on the active frame of a throw, is away for its flight and is caught when it is back', () => {
    const held = [slot()];
    frame(held, 'idle', 0, 4);
    const s = CK.strikes[0];
    const steps = Math.round(s.dur * 60);
    const hitStep = Math.round(s.hitAt * 60);
    let back = -1;
    for (let i = 0; i <= steps; i++) {
      const t = i / 60;
      const shown = frame(held, 'strike1', heroSwingU('strike1', t, s.hitAt, s.dur, CHAKRA_SWING) * s.dur, s.dur);
      expect(shown, `frame ${i}`).toBe(i < hitStep);
    }
    // out for its life, back at 1.25 x its speed (sim/combat.js): about 0.65 s after the release, while he stands
    for (let i = 1; i < 90 && back < 0; i++) if (frame(held, 'idle', i / 60, 4)) back = (steps - hitStep + i) / 60;
    expect(back).toBeGreaterThan(0.55);
    expect(back).toBeLessThan(0.75);
    // the catch pops it in bigger than it is, then it settles
    expect(held[0].inner.scale.x).toBeGreaterThan(1);
    for (let i = 0; i < 20; i++) frame(held, 'idle', 2 + i / 60, 4);
    expect(held[0].inner.scale.x).toBeCloseTo(1, 3);
  });

  it("leaves held.js's procedural ring as it is built until the painted one has loaded (still hidden while thrown)", () => {
    const held = [slot()];
    held[0].painted = false;
    frame(held, 'idle', 0.5, 4);
    expect(held[0].inner.position.length()).toBe(0);
    expect(held[0].inner.rotation.y).toBe(0);
    const s = CK.strikes[0];
    for (let i = 0; i <= 8; i++) frame(held, 'strike1', heroSwingU('strike1', i / 60, s.hitAt, s.dur, CHAKRA_SWING) * s.dur, s.dur);
    expect(held[0].group.visible).toBe(false);
  });

  it('the dash-strike (strike1 on a shorter clock) keeps it in the hand', () => {
    const held = [slot()];
    const s = CK.dashStrike;
    for (let i = 0; i <= Math.round(s.dur * 60); i++) {
      const t = heroSwingU('strike1', i / 60, s.hitAt, s.dur, CHAKRA_SWING) * s.dur;
      expect(frame(held, 'strike1', t, s.dur), `frame ${i}`).toBe(true);
    }
  });

  it('a throw while the last disc is still out gathers a fresh one in the hand, then throws it', () => {
    const held = [slot()];
    const s = CK.strikes[0];
    for (let i = 0; i <= 18; i++) frame(held, 'strike1', heroSwingU('strike1', i / 60, s.hitAt, s.dur, CHAKRA_SWING) * s.dur, s.dur);
    expect(held[0].group.visible).toBe(false);
    const s2 = CK.strikes[1];
    expect(frame(held, 'strike2', heroSwingU('strike2', 0, s2.hitAt, s2.dur, CHAKRA_SWING) * s2.dur, s2.dur)).toBe(true);
    expect(held[0].inner.scale.x).toBeLessThan(1);
    for (let i = 1; i <= 6; i++) frame(held, 'strike2', heroSwingU('strike2', i / 60, s2.hitAt, s2.dur, CHAKRA_SWING) * s2.dur, s2.dur);
    expect(held[0].group.visible).toBe(false);
  });

  it('the wheel, called while a thrown disc is still out, gathers a fresh chakra over the head', () => {
    const held = [slot()];
    const s = CK.strikes[2];
    for (let i = 0; i <= 16; i++) frame(held, 'strike3', heroSwingU('strike3', i / 60, s.hitAt, s.dur, CHAKRA_SWING) * s.dur, s.dur);
    expect(held[0].group.visible).toBe(false);
    expect(frame(held, 'special', 0, 1)).toBe(true);
    for (let i = 1; i < 8; i++) frame(held, 'special', i / 60, 1);
    expect(held[0].inner.scale.x).toBeCloseTo(1, 3);
  });

  it('the wheel leaves the hands early in the release and comes back after it has ground', () => {
    const held = [slot()];
    for (let i = 0; i < 20; i++) frame(held, 'special', i / 60, 1);
    expect(held[0].group.visible).toBe(true);
    let gone = -1;
    for (let i = 0; i < 27; i++) if (!frame(held, 'release', i / 60, 0.45) && gone < 0) gone = i;
    expect(gone).toBeGreaterThan(3);
    expect(gone).toBeLessThan(14);
    let back = -1;
    for (let i = 0; i < 90 && back < 0; i++) if (frame(held, 'idle', i / 60, 4)) back = (27 - gone + i) / 60;
    expect(back).toBeGreaterThan(0.7);
    expect(back).toBeLessThan(1.0);
  });
});
