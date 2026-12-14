// A synthetic Bip01 rig and a fake people library around it, for the node tests (no GLB, no WebGL).
import { AnimationClip, Bone, BoxGeometry, Float32BufferAttribute, Group, MeshStandardMaterial, Quaternion, QuaternionKeyframeTrack, Skeleton, SkinnedMesh, Vector3, VectorKeyframeTrack } from 'three';
import { createPerson } from './person.js';

export const V = (x, y, z) => new Vector3(x, y, z);
/** A small rig with the Rocketbox names (positions in metres, avatar space, facing +z). */
export function makeTemplate() {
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
export function clips() {
  const m = new Map();
  const rot = (bone, axis, a, dur = 1) => new QuaternionKeyframeTrack(`${bone}.quaternion`, [0, dur / 2, dur], [...q(axis, 0), ...q(axis, a), ...q(axis, 0)]);
  const pel = (dur = 1) => new VectorKeyframeTrack('Bip01_Pelvis.position', [0, dur], [0, 0.9, 0, 0, 0.9, 0]);
  // (as in the real libraries, every clip drives the arms: the mixer rewrites them every frame, so an IK correction never sticks)
  const arms = (dur) => ['L', 'R'].flatMap((s) => [rot(`Bip01_${s}_UpperArm`, V(0, 0, 1), 0.01, dur), rot(`Bip01_${s}_Forearm`, V(0, 0, 1), 0.01, dur)]);
  m.set('idle', new AnimationClip('idle', 4, [pel(4), rot('Bip01_Spine', V(1, 0, 0), 0.02, 4), ...arms(4)]));
  m.set('wait', new AnimationClip('wait', 4, [pel(4), rot('Bip01_Spine', V(0, 0, 1), 0.05, 4)]));
  m.set('walk', new AnimationClip('walk', 1, [pel(1), rot('Bip01_L_Thigh', V(1, 0, 0), 0.5), rot('Bip01_R_Thigh', V(1, 0, 0), -0.5)]));
  // a turn in place: the pelvis turns 90 degrees left about +y over the clip (as the library's turn_l90)
  m.set('turn_l90', new AnimationClip('turn_l90', 1, [pel(1), new QuaternionKeyframeTrack('Bip01_Pelvis.quaternion', [0, 0.5, 1], [...q(V(0, 1, 0), 0), ...q(V(0, 1, 0), Math.PI / 4), ...q(V(0, 1, 0), Math.PI / 2)]), ...arms(1)]));
  m.set('nod', new AnimationClip('nod', 1.2, [pel(1.2), rot('Bip01_Head', V(1, 0, 0), 0.3, 1.2)]));
  return m;
}
export function makeLib(knobs = {}) {
  const C = clips();
  const meta = { idle: { loop: true }, wait: { loop: true }, walk: { loop: true, speed: 1.0 }, nod: { loop: false }, turn_l90: { loop: false, turn: 90 } };
  const { root, mesh } = makeTemplate();
  const entry = { def: { id: 't', sex: 'm', age: 'adult' }, template: root, meshes: [mesh], height: 1.75, hip: 0.9, sex: 'm', scale: 1, tris: 12 };
  const kid = { ...entry, def: { id: 'kid', sex: 'f', age: 'child' }, height: 1.2, hip: 0.6, sex: 'f', scale: 0.67 };
  const entries = { t: entry, kid };
  const lib = {
    knobs: { peopleFace: 2, peopleLookAt: 2, ...knobs },
    manifest: { avatars: [{ id: 't', age: 'adult', roles: ['office', 'family', 'cook', 'inspector', 'delivery'] }, { id: 'kid', age: 'child', roles: ['child'] }] },
    clipMetaFor: () => meta,
    hasClip: (s, n) => C.has(n),
    clipFor: (e, n) => C.get(n) || null,
    entry: (id) => entries[id] || null,
    pick: ({ role }) => (role === 'child' ? kid.def : entry.def),
    spawn: (which, opts) => createPerson(lib, entries[typeof which === 'string' ? which : lib.pick(which).id], opts),
  };
  return { lib, entry };
}
