// Person on a synthetic Bip01 skeleton (node-safe: no GLB, no WebGL): intent application, cross-fades, speed-matched walking, gestures, IK,
// look-at, face bones, props.
import { describe, expect, it } from 'vitest';
import { Group, Object3D, Quaternion, Vector3 } from 'three';
import { createPerson } from './person.js';

import { V, makeLib } from './rig.fixture.js';

const run = (p, sec, dt = 1 / 60) => {
  for (let t = 0; t < sec - 1e-9; t += dt) p.update(dt, t);
};
const weights = (p) => Object.fromEntries(p.state.weights);

describe('Person: clips', () => {
  it('starts on idle at full weight, cross-fades to a new base with the weights summing to 1', () => {
    const { lib, entry } = makeLib();
    const p = createPerson(lib, entry);
    run(p, 0.1);
    expect(weights(p)).toEqual({ idle: 1 });
    p.setBase('wait', 0.5);
    run(p, 0.2);
    const w = weights(p);
    expect(w.idle + w.wait).toBeCloseTo(1, 6);
    expect(w.wait).toBeGreaterThan(0.2);
    expect(w.wait).toBeLessThan(0.6);
    run(p, 0.5);
    expect(weights(p)).toEqual({ wait: 1 });
  });
  it('walks with the clip whose time scale makes the feet keep pace with the ground speed', () => {
    const { lib, entry } = makeLib();
    const p = createPerson(lib, entry);
    p.setMotion({ speed: 1.3 });
    run(p, 0.6);
    expect(p.state.playing).toBe('walk');
    const act = p.mixer._actions.find((a) => a.getClip().name === 'walk');
    expect(act.getEffectiveTimeScale()).toBeCloseTo(1.3, 6);
    p.setMotion({ speed: 0 });
    run(p, 0.6);
    expect(p.state.playing).toBe('idle');
  });
  it('a base that is a walk clip, while standing, stands (no walking on the spot)', () => {
    const { lib, entry } = makeLib();
    const p = createPerson(lib, entry);
    p.setBase('walk');
    run(p, 0.5);
    expect(p.state.playing).toBe('idle');
  });
  it('a gesture plays over the base and hands back to it before its end', () => {
    const { lib, entry } = makeLib();
    const p = createPerson(lib, entry);
    run(p, 0.1);
    expect(p.gesture('nod', 0.3)).toBe(true);
    run(p, 0.5);
    expect(weights(p).nod).toBe(1);
    run(p, 1.2);
    expect(p.state.gesture).toBeNull();
    expect(weights(p)).toEqual({ idle: 1 });
    expect(p.gesture('no-such-clip')).toBe(false);
  });
  it('play(intent) applies base, gesture (once per id), speed and gaze', () => {
    const { lib, entry } = makeLib();
    const p = createPerson(lib, entry);
    const intent = { base: 'wait', gesture: 'nod', gestureId: 1, fade: 0.3, speed: 0, gaze: 'cook', gazeX: 0, gazeY: 1.6, gazeZ: 3, face: { smile: 1, frown: 0, brow: 0, talk: 0 } };
    p.play(intent);
    run(p, 0.4);
    expect(p.state.gesture).toBe('nod');
    p.play(intent); // same id: not restarted
    run(p, 1.2);
    expect(p.state.gesture).toBeNull();
    expect(p.state.playing).toBe('wait');
  });
});

describe('Person: the procedural layer', () => {
  it('reaches a point with the hand (two-bone IK over the clip) and lets go', () => {
    const { lib, entry } = makeLib();
    const p = createPerson(lib, entry);
    const target = V(-0.15, 1.25, 0.4);
    const hand = p.bone('Bip01_R_Hand');
    const before = hand.getWorldPosition(new Vector3()).distanceTo(target);
    p.reach('right', target, 1);
    run(p, 1.5);
    p.group.updateMatrixWorld(true);
    const after = hand.getWorldPosition(new Vector3()).distanceTo(target);
    expect(before).toBeGreaterThan(0.3);
    expect(after).toBeLessThan(0.03);
    p.reach('right', null);
    run(p, 1.5);
    p.group.updateMatrixWorld(true);
    expect(hand.getWorldPosition(new Vector3()).distanceTo(target)).toBeGreaterThan(0.3);
  });
  it('turns the head towards a look target within the neck limits, never towards one behind', () => {
    const { lib, entry } = makeLib();
    const p = createPerson(lib, entry);
    const head = p.bone('Bip01_Head');
    const fwd = () => {
      p.group.updateMatrixWorld(true);
      return V(0, 0, 1).applyQuaternion(head.getWorldQuaternion(new Quaternion()));
    };
    p.lookAt(V(3, 1.6, 3)); // 45 degrees to the person's left
    run(p, 2);
    const f = fwd();
    const yaw = Math.atan2(f.x, f.z);
    expect(yaw).toBeGreaterThan(0.6);
    expect(yaw).toBeLessThan(0.9);
    p.lookAt(V(0, 1.6, -3)); // behind: the head comes back to the front
    run(p, 3);
    expect(Math.abs(Math.atan2(fwd().x, fwd().z))).toBeLessThan(0.1);
    // lookAt level 0 (a tier knob): no look-at at all
    const off = makeLib({ peopleLookAt: 0 });
    const p2 = createPerson(off.lib, off.entry);
    p2.lookAt(V(3, 1.6, 3));
    run(p2, 1);
    p2.group.updateMatrixWorld(true);
    const f2 = V(0, 0, 1).applyQuaternion(p2.bone('Bip01_Head').getWorldQuaternion(new Quaternion()));
    expect(Math.abs(Math.atan2(f2.x, f2.z))).toBeLessThan(0.05);
  });
  it('drives the face bones: the lid slides down in a blink, the jaw opens while speaking, the corners rise in a smile', () => {
    const { lib, entry } = makeLib();
    const p = createPerson(lib, entry);
    const lid = p.bone('Bip01_LEyeBlinkTop');
    const y0 = lid.position.y;
    p.debugFace({ lid: 1 });
    run(p, 0.05);
    expect(lid.position.distanceTo(lid.position.clone().setY(y0))).toBeGreaterThan(0.005);
    p.debugFace({});
    const jaw = p.bone('Bip01_MJaw');
    const j0 = jaw.quaternion.clone();
    p.setSpeaking(2000, 1);
    let maxA = 0;
    for (let i = 0; i < 60; i++) {
      p.update(1 / 60, i / 60);
      maxA = Math.max(maxA, jaw.quaternion.angleTo(j0));
    }
    expect(maxA).toBeGreaterThan(0.05);
    const c = p.bone('Bip01_LMouthCorner');
    const c0 = c.position.y;
    p.setFace({ smile: 1 });
    run(p, 1);
    expect(c.position.y).toBeGreaterThan(c0 + 0.004);
    // face level 0: nothing moves
    const off = makeLib({ peopleFace: 0 });
    const p2 = createPerson(off.lib, off.entry);
    const lid2 = p2.bone('Bip01_LEyeBlinkTop');
    const l0 = lid2.position.clone();
    p2.debugFace({ lid: 1 });
    run(p2, 0.1);
    expect(lid2.position.distanceTo(l0)).toBe(0);
  });
  it('holds a prop in the hand bone, in the palm\'s grip frame, and lets it go', () => {
    const { lib, entry } = makeLib();
    const p = createPerson(lib, entry);
    const prop = new Object3D();
    p.hold('right', prop);
    let a = prop.parent;
    while (a && a.name !== 'Bip01_R_Hand') a = a.parent;
    expect(a?.name).toBe('Bip01_R_Hand');
    // the grip sits in the palm, below the wrist
    p.group.updateMatrixWorld(true);
    const g = prop.getWorldPosition(new Vector3());
    expect(g.y).toBeLessThan(0.88);
    expect(g.y).toBeGreaterThan(0.75);
    p.hold('right', null);
    expect(prop.parent).toBeNull();
  });
  it('a turn clip steps the feet while its own body turn is cancelled on the root (the path turns the body)', () => {
    const { lib, entry } = makeLib();
    const p = createPerson(lib, entry);
    run(p, 0.3);
    p.setTurn('turn_l90', 1);
    run(p, 1.0);
    // the clip has turned the pelvis ~90 degrees; the root carries the opposite, weighted like the clip: the body still faces where the group faces
    p.group.updateMatrixWorld(true);
    const pelvis = p.bone('Bip01_Pelvis').getWorldQuaternion(new Quaternion());
    const f = new Vector3(0, 0, 1).applyQuaternion(pelvis);
    expect(Math.abs(Math.atan2(f.x, f.z))).toBeLessThan(0.05);
    expect(p.root.rotation.y).toBeLessThan(-1.2);
    p.setTurn(null);
    run(p, 1.0);
    expect(Math.abs(p.root.rotation.y)).toBeLessThan(1e-6);
  });
  it('disposes cleanly', () => {
    const { lib, entry } = makeLib();
    const p = createPerson(lib, entry);
    const g = new Group();
    g.add(p.group);
    run(p, 0.1);
    p.dispose();
    expect(p.group.parent).toBeNull();
    expect(() => p.update(0.016, 0)).not.toThrow();
  });
});
