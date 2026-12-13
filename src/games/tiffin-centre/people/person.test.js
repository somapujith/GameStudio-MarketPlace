// Person on a synthetic Bip01 skeleton (node-safe: no GLB, no WebGL): intent application, cross-fades, speed-matched walking, gestures, IK,
// look-at, face bones, props.
import { describe, expect, it } from 'vitest';
import { AnimationClip, Bone, BoxGeometry, Float32BufferAttribute, Group, Object3D, Quaternion, QuaternionKeyframeTrack, Skeleton, SkinnedMesh, Vector3, VectorKeyframeTrack, MeshStandardMaterial } from 'three';
import { createPerson } from './person.js';

const V = (x, y, z) => new Vector3(x, y, z);
/** A small rig with the Rocketbox names (positions in metres, avatar space, facing +z). */
function makeTemplate() {
  const root = new Group();
  const bones = {};
  const mk = (name, parent, wx, wy, wz) => {
    const b = new Bone();
    b.name = name;
    const pw = parent ? bones[parent].userData.w : V(0, 0, 0);
    b.position.set(wx - pw.x, wy - pw.y, wz - pw.z);
    b.userData.w = V(wx, wy, wz);
    (parent ? bones[parent] : root).add(b);
    bones[name] = b;
    return b;
  };
  mk('Bip01_Pelvis', null, 0, 0.9, 0);
  mk('Bip01_Spine', 'Bip01_Pelvis', 0, 1.0, 0);
  mk('Bip01_Spine1', 'Bip01_Spine', 0, 1.15, 0);
  mk('Bip01_Spine2', 'Bip01_Spine1', 0, 1.3, 0);
  mk('Bip01_Neck', 'Bip01_Spine2', 0, 1.48, 0);
  mk('Bip01_Head', 'Bip01_Neck', 0, 1.58, 0.01);
  for (const [n, x, y, z] of [['LEye', 0.032, 1.68, 0.09], ['REye', -0.032, 1.68, 0.09], ['LEyeBlinkTop', 0.033, 1.69, 0.11], ['REyeBlinkTop', -0.033, 1.69, 0.11], ['LEyeBlinkBottom', 0.034, 1.676, 0.11], ['REyeBlinkBottom', -0.034, 1.676, 0.11], ['MJaw', 0, 1.62, 0.025], ['LMouthCorner', 0.028, 1.61, 0.12], ['RMouthCorner', -0.028, 1.61, 0.12], ['LInnerEyebrow', 0.026, 1.7, 0.12], ['RInnerEyebrow', -0.026, 1.7, 0.12], ['MMiddleEyebrow', 0, 1.698, 0.126]]) mk(`Bip01_${n}`, 'Bip01_Head', x, y, z);
  for (const [s, sx] of [['L', 1], ['R', -1]]) {
    mk(`Bip01_${s}_Clavicle`, 'Bip01_Spine2', 0.05 * sx, 1.42, 0);
    mk(`Bip01_${s}_UpperArm`, `Bip01_${s}_Clavicle`, 0.18 * sx, 1.42, 0);
    mk(`Bip01_${s}_Forearm`, `Bip01_${s}_UpperArm`, 0.2 * sx, 1.13, 0);
    mk(`Bip01_${s}_Hand`, `Bip01_${s}_Forearm`, 0.22 * sx, 0.88, 0.02);
    mk(`Bip01_${s}_Finger1`, `Bip01_${s}_Hand`, 0.23 * sx, 0.8, 0.045);
    mk(`Bip01_${s}_Finger2`, `Bip01_${s}_Hand`, 0.23 * sx, 0.79, 0.025);
    mk(`Bip01_${s}_Finger4`, `Bip01_${s}_Hand`, 0.23 * sx, 0.8, -0.01);
    mk(`Bip01_${s}_Thigh`, 'Bip01_Pelvis', 0.1 * sx, 0.88, 0);
  }
  const list = Object.values(bones);
  const geo = new BoxGeometry(0.3, 1.7, 0.2).translate(0, 0.85, 0);
  const n = geo.getAttribute('position').count;
  geo.setAttribute('skinIndex', new Float32BufferAttribute(new Array(n * 4).fill(0), 4));
  geo.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  const mesh = new SkinnedMesh(geo, new MeshStandardMaterial());
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new Skeleton(list));
  return { root, mesh };
}
const q = (axis, a) => new Quaternion().setFromAxisAngle(axis, a).toArray();
function clips() {
  const m = new Map();
  const rot = (bone, axis, a, dur = 1) => new QuaternionKeyframeTrack(`${bone}.quaternion`, [0, dur / 2, dur], [...q(axis, 0), ...q(axis, a), ...q(axis, 0)]);
  const pel = (dur = 1) => new VectorKeyframeTrack('Bip01_Pelvis.position', [0, dur], [0, 0.9, 0, 0, 0.9, 0]);
  // (as in the real libraries, every clip drives the arms: the mixer rewrites them every frame, so an IK correction never sticks)
  const arms = (dur) => ['L', 'R'].flatMap((s) => [rot(`Bip01_${s}_UpperArm`, V(0, 0, 1), 0.01, dur), rot(`Bip01_${s}_Forearm`, V(0, 0, 1), 0.01, dur)]);
  m.set('idle', new AnimationClip('idle', 4, [pel(4), rot('Bip01_Spine', V(1, 0, 0), 0.02, 4), ...arms(4)]));
  m.set('wait', new AnimationClip('wait', 4, [pel(4), rot('Bip01_Spine', V(0, 0, 1), 0.05, 4)]));
  m.set('walk', new AnimationClip('walk', 1, [pel(1), rot('Bip01_L_Thigh', V(1, 0, 0), 0.5), rot('Bip01_R_Thigh', V(1, 0, 0), -0.5)]));
  m.set('nod', new AnimationClip('nod', 1.2, [pel(1.2), rot('Bip01_Head', V(1, 0, 0), 0.3, 1.2)]));
  return m;
}
function makeLib(knobs = {}) {
  const C = clips();
  const meta = { idle: { loop: true }, wait: { loop: true }, walk: { loop: true, speed: 1.0 }, nod: { loop: false } };
  const { root, mesh } = makeTemplate();
  const entry = { def: { id: 't', sex: 'm', age: 'adult' }, template: root, meshes: [mesh], height: 1.75, hip: 0.9, sex: 'm', scale: 1, tris: 12 };
  const lib = { knobs: { peopleFace: 2, peopleLookAt: 2, ...knobs }, clipMetaFor: () => meta, hasClip: (s, n) => C.has(n), clipFor: (e, n) => C.get(n) || null };
  return { lib, entry };
}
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
