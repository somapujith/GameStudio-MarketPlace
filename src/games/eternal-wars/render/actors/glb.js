// Eternal Wars (ACTORS): the real 3D swap. For a kind, try /models/eternal-wars/<kind>.glb ONCE (lazy, cached); a missing file (404,
// or the SPA's index.html fallback) resolves to null and the procedural stand-in stays. GLTFLoader, SkeletonUtils and the meshopt
// decoder are imported only when a model actually exists, so the stand-in build pays nothing for them.
// The models come from scripts/ew/models (Blender + meshopt): one skinned mesh on the 19 bones of rig.js, one colour texture, the
// clips of scripts/ew/bake-clips.mjs (the stand-in's own animation, baked at 60 fps). prepareModel() makes them easy to drive:
//   - clip times start at 0 and the constant position / scale tracks of every bone but the root are dropped (less mixer work);
//   - meshopt quantised positions are turned back into metres (the skin's inverse bind matrices hold the dequantisation): the ink
//     hull, the flash shells and the dash ghosts push along the normals by a width in metres;
//   - the rest skeleton gives the sockets (a hand frame matching the stand-in's, so a held blade sits where the stand-in's does).
import * as THREE from 'three';
import { chooseClip, ONE_SHOT } from './clips.js';

const BASE = '/models/eternal-wars/';
const cache = new Map(); // kind -> Promise<model | null>

const GLB_MAGIC = 0x46546c67; // 'glTF'

async function fetchBytes(kind) {
  try {
    if (typeof fetch !== 'function') return null;
    const res = await fetch(`${BASE}${kind}.glb`);
    if (!res.ok) return null;
    if ((res.headers.get('content-type') || '').includes('text/html')) return null;
    const buf = await res.arrayBuffer();
    return buf.byteLength >= 20 && new DataView(buf).getUint32(0, true) === GLB_MAGIC ? buf : null;
  } catch {
    return null; // no server (tests), offline: the stand-in, quietly
  }
}

async function fetchModel(kind) {
  const buf = await fetchBytes(kind);
  if (!buf) return null;
  try {
    const [{ GLTFLoader }, SkeletonUtils, { MeshoptDecoder }] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/utils/SkeletonUtils.js'),
      import('three/addons/libs/meshopt_decoder.module.js'),
    ]);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = await new Promise((resolve) => loader.parse(buf, BASE, resolve, () => resolve(null)));
    return gltf ? prepareModel({ gltf, SkeletonUtils, kind }) : null;
  } catch (err) {
    console.warn(`[eternal-wars] model ${kind} failed to load, keeping the stand-in`, err);
    return null;
  }
}

/** Promise of the loaded model for a kind, or null when there is none. Never rejects. */
export function loadModel(kind) {
  if (!cache.has(kind)) cache.set(kind, fetchModel(kind));
  return cache.get(kind);
}

/** The synchronously known result for a kind: undefined while loading or never asked, null when absent, the model when loaded. */
const settled = new Map();
export function modelNow(kind) {
  if (settled.has(kind)) return settled.get(kind);
  if (!cache.has(kind)) loadModel(kind).then((m) => settled.set(kind, m));
  return undefined;
}

// arms that keep the model's own pose in every clip: the generated NPC grips a prop (Vishasura's spear, Yama's mace) with an arm the
// stand-in animation would swing elsewhere; held at rest the prop stays upright in the hand as sculpted
export const HOLD = Object.freeze({ vishasura: ['uArmL', 'fArmL', 'handL'], yama: ['uArmR', 'fArmR', 'handR'] });

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

/** Make a loaded glTF easy to drive (see the header). Mutates and returns { gltf, SkeletonUtils, kind, sockets, k }. Pure of the DOM. */
export function prepareModel(model) {
  const { gltf } = model;
  // clips: start at 0; drop the constant translation / scale tracks of the non-root bones; held arms keep their rest rotation
  const hold = new Set(HOLD[model.kind] || []);
  for (const clip of gltf.animations || []) {
    if (hold.size) {
      clip.tracks = clip.tracks.map((tr) => {
        const [node, prop] = splitTrack(tr.name);
        const b = hold.has(node) && prop === 'quaternion' ? gltf.scene.getObjectByName(node) : null;
        return b ? new THREE.QuaternionKeyframeTrack(tr.name, [tr.times[0], tr.times[tr.times.length - 1]], [...b.quaternion.toArray(), ...b.quaternion.toArray()]) : tr;
      });
    }
    let t0 = Infinity;
    for (const tr of clip.tracks) if (tr.times.length) t0 = Math.min(t0, tr.times[0]);
    clip.tracks = clip.tracks.filter((tr) => {
      const [node, prop] = splitTrack(tr.name);
      if (node === 'root' || (prop !== 'position' && prop !== 'scale')) return true;
      return !constantTrack(tr);
    });
    if (t0 > 0 && t0 < Infinity) for (const tr of clip.tracks) for (let i = 0; i < tr.times.length; i++) tr.times[i] -= t0;
    clip.resetDuration();
  }
  // rest pose world matrices (the nodes' own TRS is the bind pose)
  gltf.scene.updateMatrixWorld(true);
  const skinned = [];
  gltf.scene.traverse((o) => o.isSkinnedMesh && skinned.push(o));
  for (const mesh of skinned) dequantize(mesh);
  // the skeleton scale k (the hips sit at 0.98 m on the 1.85 m skeleton) and the hand sockets
  const bone = (n) => gltf.scene.getObjectByName(n);
  const hips = bone('hips');
  model.k = hips ? hips.getWorldPosition(_v).y / 0.98 : 1;
  model.sockets = {};
  for (const s of ['L', 'R']) {
    const hand = bone(`hand${s}`);
    const fore = bone(`fArm${s}`);
    if (!hand || !fore) continue;
    // the stand-in's hand frame (identity rest, arm hanging down) relative to this bone: RB^-1 . q(down -> arm direction)
    const dir = hand.getWorldPosition(_v).sub(fore.getWorldPosition(_w)).normalize();
    const rest3 = new THREE.Quaternion().setFromUnitVectors(DOWN, dir);
    const rb = hand.getWorldQuaternion(_q).clone();
    const q = rb.invert().multiply(rest3);
    const p = new THREE.Vector3(0, -0.07 * model.k, 0).applyQuaternion(q);
    model.sockets[`hand${s}`] = { bone: `hand${s}`, position: p, quaternion: q };
  }
  return model;
}

function splitTrack(name) {
  const i = name.lastIndexOf('.');
  return [name.slice(0, i), name.slice(i + 1)];
}

function constantTrack(tr) {
  const v = tr.values;
  const n = tr.getValueSize();
  for (let i = n; i < v.length; i++) if (Math.abs(v[i] - v[i % n]) > 1e-5) return false;
  return true;
}

/** Quantised positions (KHR_mesh_quantization through meshopt) back to float metres; the inverse bind matrices lose the dequantisation. */
function dequantize(mesh) {
  const g = mesh.geometry;
  const pos = g.attributes.position;
  if (!pos || (!pos.normalized && pos.array instanceof Float32Array)) return;
  const sk = mesh.skeleton;
  // at rest: bone.matrixWorld . boneInverse' = bindMatrix . D
  const D = new THREE.Matrix4().copy(mesh.bindMatrixInverse).multiply(sk.bones[0].matrixWorld).multiply(sk.boneInverses[0]);
  const f = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    _v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(D);
    f[i * 3] = _v.x;
    f[i * 3 + 1] = _v.y;
    f[i * 3 + 2] = _v.z;
  }
  g.setAttribute('position', new THREE.BufferAttribute(f, 3));
  const inv = _m.copy(D).invert();
  for (const bi of sk.boneInverses) bi.multiply(inv);
  g.computeBoundingBox();
  g.computeBoundingSphere();
}

/**
 * One actor's instance of a model: a skinned clone, its own mixer, actions by clip name.
 * opts.materialFor(srcMaterial) -> the material to draw with (the painted look); shared per kind, never disposed here.
 * play(clip, key, fade) cross-fades to the model clip for an actor clip (a key change restarts it: a new strike in a combo).
 * update(dt, u): advance the mixer; u (0..1) drives the current clip's time (one-shots follow the sim's clock, the run its stride),
 * null lets a loop run on its own.
 */
export function instantiateModel(model, opts = {}) {
  const root = model.SkeletonUtils.clone(model.gltf.scene);
  const skinned = [];
  root.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = false;
      o.castShadow = false;
      if (opts.materialFor) o.material = opts.materialFor(o.material);
      if (o.isSkinnedMesh) skinned.push(o);
    }
  });
  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map();
  for (const clip of model.gltf.animations || []) {
    const a = mixer.clipAction(clip);
    if (ONE_SHOT.has(clip.name)) {
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
    }
    actions.set(clip.name, a);
  }
  const names = new Set(actions.keys());
  const bones = {};
  root.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
  });
  let current = null;
  let currentKey = '';
  let currentName = '';
  return {
    root,
    skinned,
    bones,
    sockets: model.sockets || {},
    get clip() {
      return currentName;
    },
    /** Play the model clip for an actor clip; key changes (a new strike in a combo) restart it. */
    play(clip, key = clip, fade = 0.15) {
      if (key === currentKey) return;
      currentKey = key;
      const name = chooseClip(clip, names);
      const next = name ? actions.get(name) : null;
      if (!next) return;
      currentName = name;
      if (next === current) {
        next.reset().play();
        return;
      }
      next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(fade).play();
      if (current) current.fadeOut(fade);
      current = next;
    },
    update(dt, u = null) {
      if (current && u != null && Number.isFinite(u)) {
        // driven: frozen on the mixer's clock, placed by the caller (the fade weights still advance)
        current.timeScale = 0;
        const d = current.getClip().duration;
        current.time = Math.min(d, Math.max(0, u * d));
      } else if (current && current.timeScale === 0) current.timeScale = 1;
      mixer.update(dt);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };
}
