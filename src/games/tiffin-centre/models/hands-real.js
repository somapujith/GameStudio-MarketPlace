// Phase 2 of the first-person hands: the cook's REAL forearms and hands (public/models/tiffin/hands.glb: Microsoft Rocketbox Male_Adult_16,
// MIT, cut at the elbow, skinned to Bip01 L/R UpperArm, Forearm, Hand, Finger0..42, metres, rest pose). The viewmodel keeps computing the
// same pose it always did (shoulder, wrist, the hand's orientation with its wrist lag, the finger springs); this module turns that pose into
// bone rotations: a two-bone IK with the Rocketbox bone lengths, the forearm rolled with the hand (no twist at the wrist), the hand bone on
// the viewmodel's hand frame, each finger joint flexed about its own z axis. GPU skinning: nothing is written to the vertices on the CPU.
//
//   await preloadRealHands();                       // during the loading screen (scene/index.js), cached for the session
//   const real = createRealHands(realHandsAsset(), { scale });  rig.add(real.root);
//   real.pose('R', shoulder, wrist, handQuat, fingerSprings, pole);   every frame, per side
//
// Quality knob: QUALITY[tier].handsReal (scene/quality.js, owned by perf-floor) read through handsRealFor(), with HANDS_REAL_DEFAULT as
// the fallback while that table has no such key.
import { Matrix4, Quaternion, Vector3 } from 'three';
import { solveTwoBone } from './limbs.js';

export const HANDS_URL = '/models/tiffin/hands.glb';
/** Recommended per tier (see docs/people/hands.md): the real hands cost LESS main-thread time than the procedural ones and one small skinned draw. */
export const HANDS_REAL_DEFAULT = { min: false, lite: true, low: true, medium: true, high: true };
/** Should this tier show the real hands? QUALITY[tier].handsReal when the table has it, else the default above. */
export const handsRealFor = (cfg, tier) => (cfg && typeof cfg.handsReal === 'boolean' ? cfg.handsReal : HANDS_REAL_DEFAULT[tier] ?? true);

let asset = null;
let pending = null;

/**
 * Fetch and parse hands.glb once (GLTFLoader is loaded on demand). Resolves to the scene root, or null when it cannot load (offline, a 404) or `signal`
 * aborted it (the loading screen's deadline, a quit): an aborted load caches nothing, so the session keeps the procedural hands and the next one retries.
 */
export function preloadRealHands(url = HANDS_URL, { signal = null } = {}) {
  if (asset) return Promise.resolve(asset);
  if (signal?.aborted) return Promise.resolve(null);
  if (!pending) {
    const mine = (async () => {
      const [{ GLTFLoader }, { registerBlobImages }] = await Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('../people/blob-images.js')]);
      // the embedded WebP textures through createImageBitmap(Blob): GLTFLoader's own path fetch()es a blob: URL, which the site's CSP refuses (the hands
      // were drawn plain white, without their normal map, in production)
      const loader = new GLTFLoader();
      registerBlobImages(loader);
      const r = await fetch(url, signal ? { signal } : undefined);
      if (!r.ok) throw new Error(`hands.glb: HTTP ${r.status}`);
      const gltf = await loader.parseAsync(await r.arrayBuffer(), url.replace(/[^/]*$/, ''));
      if (signal?.aborted) throw Object.assign(new Error('hands.glb: aborted'), { name: 'AbortError' });
      asset = gltf.scene;
      return asset;
    })().catch((err) => {
      if (err?.name !== 'AbortError') console.warn('[tiffin] hands.glb did not load: the procedural hands stay', err);
      if (pending === mine) pending = null;
      return null;
    });
    pending = mine;
  }
  return pending;
}
/** The loaded hands (null until preloadRealHands resolved). */
export const realHandsAsset = () => asset;
/** Tests / tools: use an already parsed hands scene. */
export function setRealHandsAsset(root) {
  asset = root || null;
  pending = null;
}

// The Rocketbox hand bone: +x along the fingers, +y the palm side (the fingers curl towards +y about +z), +z the thumb side of the right hand
// (the left hand is mirrored: its thumb is on -z). The viewmodel's hand frame: +y fingers, +z palm, +x thumb (right; the left hand's thumb on -x).
// So the bone's x, y, z are the frame's y, z, x on both sides: hand bone = handQuat * MAP.
const MAP = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)));
// a finger joint's flexion per unit of curl (radians), base / middle / tip, as the procedural hand (limbs.js Hand._write); the thumb flexes less
const FLEX = [1.38, 1.5, 0.76];
const THUMB = [0.5, 0.65, 0.55];
const REST_CURL = 0.12; // the rest pose of the file is a hand curled about this much
const SPREAD = 0.3;

const _u = new Vector3();
const _f = new Vector3();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
const _e = new Vector3();
const _d = new Vector3();
const _m = new Matrix4();
const _qu = new Quaternion();
const _qf = new Quaternion();
const _qh = new Quaternion();
const _qi = new Quaternion();
const _qz = new Quaternion();
const _qy = new Quaternion();
const AZ = new Vector3(0, 0, 1);
const AY = new Vector3(0, 1, 0);

/** Rotation whose x axis is `x` and whose z axis is `zHint` made perpendicular to it (right-handed: y = z cross x). */
function frame(x, zHint, fallback, out) {
  _z.copy(zHint).addScaledVector(x, -zHint.dot(x));
  if (_z.lengthSq() < 1e-8) _z.copy(fallback).addScaledVector(x, -fallback.dot(x));
  _z.normalize();
  _y.crossVectors(_z, x);
  _m.makeBasis(x, _y, _z);
  return out.setFromRotationMatrix(_m);
}

/**
 * The skinned hands, ready to pose: { root, mesh, sides: { R, L }, pose(side, shoulder, wrist, handQuat, fingers, pole), setVisible(b), dispose() }.
 * `root` goes into the viewmodel's rig (camera space), scaled by `scale`; it is the loaded asset itself (one viewmodel at a time), never disposed here.
 */
export function createRealHands(root, { scale = 1 } = {}) {
  const bones = {};
  let mesh = null;
  root.traverse((o) => {
    if (o.isBone) {
      bones[o.name.replace(/_/g, ' ')] = o; // GLTFLoader writes 'Bip01_R_Hand' for 'Bip01 R Hand'
      // the asset is cached for the session and posed by every viewmodel built on it: its rest pose is captured ONCE (the first time) and restored
      // here, so a rebuild (Graphics "Apply now", a new shift) never takes the last posed fingers for the rest pose (the curl compounded)
      const rest = (o.userData.tcRest ??= { q: o.quaternion.clone(), p: o.position.clone() });
      o.quaternion.copy(rest.q);
      o.position.copy(rest.p);
    }
    if (o.isSkinnedMesh) mesh = o;
  });
  if (!mesh || !bones['Bip01 R Hand'] || !bones['Bip01 L Hand']) throw new Error('hands.glb: no skinned hands with Bip01 bones');
  root.name = 'viewmodel-real-hands';
  root.position.set(0, 0, 0);
  root.quaternion.identity();
  root.scale.setScalar(scale);
  root.userData.noPack = true; // a skinned mesh: never folded into the packed (CPU) arms
  // whatever holds the arms (Bip01) sits at the origin: the arm bones are placed in rig space below
  const top = bones['Bip01 R UpperArm'].parent;
  for (let p = top; p && p !== root; p = p.parent) {
    p.position.set(0, 0, 0);
    p.quaternion.identity();
    p.scale.set(1, 1, 1);
  }
  mesh.frustumCulled = false; // its bounds are the bind pose's; it is always in front of the eye
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const sides = {};
  for (const s of ['R', 'L']) {
    const b = (n) => bones[`Bip01 ${s} ${n}`];
    const fingers = [1, 2, 3, 4, 0].map((f) => [b(`Finger${f}`), b(`Finger${f}1`), b(`Finger${f}2`)].map((bone) => ({ bone, rest: bone.userData.tcRest.q })));
    sides[s] = {
      upper: b('UpperArm'),
      fore: b('Forearm'),
      hand: b('Hand'),
      fingers,
      l1: b('Forearm').position.length() * scale, // shoulder -> elbow
      l2: b('Hand').position.length() * scale, // elbow -> wrist
      thumbSign: s === 'R' ? 1 : -1,
      elbow: new Vector3(),
    };
  }
  const inv = 1 / scale;
  const api = {
    root,
    mesh,
    sides,
    /**
     * Pose one arm (rig space): the shoulder, the wrist target, the hand's orientation in the viewmodel's hand frame, the finger springs
     * ([index, middle, ring, little, thumb, spread] objects with .x) and the IK pole (where the elbow points).
     */
    pose(side, shoulder, wrist, handQuat, fingers, pole) {
      const S = sides[side];
      solveTwoBone(shoulder, wrist, S.l1, S.l2, pole, S.elbow);
      _u.copy(S.elbow).sub(shoulder).normalize();
      _f.copy(wrist).sub(S.elbow).normalize();
      _qh.copy(handQuat).multiply(MAP);
      // the forearm rolls with the hand (its z axis is the hand's, made perpendicular): the wrist only bends, it never twists
      _d.copy(AZ).applyQuaternion(_qh);
      _x.crossVectors(_u, _f); // the elbow's own hinge, when the hand's axis runs along the forearm
      frame(_f, _d, _x.lengthSq() > 1e-8 ? _x : AY, _qf);
      _d.copy(AZ).applyQuaternion(_qf);
      frame(_u, _d, AY, _qu);
      // locals: the upper arm hangs off the root (scaled by `scale`), the others off their parent
      S.upper.position.copy(shoulder).multiplyScalar(inv);
      S.upper.quaternion.copy(_qu);
      _qi.copy(_qu).invert();
      S.fore.position.copy(S.elbow).sub(shoulder).applyQuaternion(_qi).multiplyScalar(inv);
      S.fore.quaternion.copy(_qi).multiply(_qf);
      _qi.copy(_qf).invert();
      S.hand.position.copy(wrist).sub(S.elbow).applyQuaternion(_qi).multiplyScalar(inv);
      S.hand.quaternion.copy(_qi).multiply(_qh);
      // fingers: each joint flexes about its own z by the curl (relative to the curl of the rest pose); the knuckles also spread about y
      const spread = fingers[5] ? fingers[5].x : 0.1;
      for (let f = 0; f < 5; f++) {
        const cu = fingers[f] ? fingers[f].x : 0.2;
        const k = f === 4 ? THUMB : FLEX;
        const joints = S.fingers[f];
        for (let j = 0; j < 3; j++) {
          _qz.setFromAxisAngle(AZ, (cu - REST_CURL) * k[j]);
          const q = joints[j].bone.quaternion.copy(joints[j].rest).multiply(_qz);
          if (j === 0 && f < 4) q.multiply(_qy.setFromAxisAngle(AY, -S.thumbSign * (1.5 - f) * (spread - 0.1) * SPREAD));
        }
      }
    },
    setVisible(b) {
      root.visible = !!b;
    },
    dispose() {
      root.removeFromParent(); // the asset stays (it is cached for the session and shared by the next viewmodel)
    },
  };
  return api;
}
