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
import { parseGlb } from '../../../../platform/gfx/gltf-blob-images.js';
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
    // the CSP-safe path: textures through createImageBitmap, meshopt only for a file that still uses it (the site forbids its WebAssembly)
    const [SkeletonUtils, gltf] = await Promise.all([import('three/addons/utils/SkeletonUtils.js'), parseGlb(buf, BASE)]);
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

/** Start loading every kind now (the actor manager does it at start), so a kind's first appearance is its model, not its stand-in. */
export function preloadModels(kinds) {
  for (const k of kinds) modelNow(k);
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
    // the tracks of a clip share their times arrays (glTF channels share one input accessor): shift each array ONCE, or a shared one is
    // shifted once per track and the clip's keys pile up before 0 (most of the clip then plays as one frozen pose)
    if (t0 > 0 && t0 < Infinity) {
      const shifted = new Set();
      for (const tr of clip.tracks) {
        if (shifted.has(tr.times)) continue;
        shifted.add(tr.times);
        for (let i = 0; i < tr.times.length; i++) tr.times[i] -= t0;
      }
    }
    clip.resetDuration();
  }
  // rest pose world matrices (the nodes' own TRS is the bind pose)
  gltf.scene.updateMatrixWorld(true);
  const skinned = [];
  gltf.scene.traverse((o) => o.isSkinnedMesh && skinned.push(o));
  for (const mesh of skinned) {
    dequantize(mesh);
    smoothInkNormals(mesh.geometry);
  }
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

/**
 * 'inkNormal': the vertex normals averaged over the mesh's neighbourhood (positions welded, a few Laplacian passes), for the ink hull
 * (shells.js createInk smooth): a hull pushed along the raw normals of a generated model bristles at every hair strand and fold.
 */
export function smoothInkNormals(g, passes = 6) {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  if (!pos || !nor || g.attributes.inkNormal) return;
  const n = pos.count;
  // weld by position (UV seams split vertices; the hull must not crack along them)
  const key = new Map();
  const rep = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos.getX(i) * 2000)},${Math.round(pos.getY(i) * 2000)},${Math.round(pos.getZ(i) * 2000)}`;
    let r = key.get(k);
    if (r === undefined) key.set(k, (r = i));
    rep[i] = r;
  }
  let a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = rep[i] * 3;
    a[r] += nor.getX(i);
    a[r + 1] += nor.getY(i);
    a[r + 2] += nor.getZ(i);
  }
  const idx = g.index ? g.index.array : null;
  const tri = idx ? idx.length : n;
  let b = new Float32Array(n * 3);
  for (let p = 0; p < passes; p++) {
    b.set(a);
    for (let t = 0; t < tri; t += 3) {
      const i0 = rep[idx ? idx[t] : t] * 3;
      const i1 = rep[idx ? idx[t + 1] : t + 1] * 3;
      const i2 = rep[idx ? idx[t + 2] : t + 2] * 3;
      for (let c = 0; c < 3; c++) {
        const s = a[i0 + c] + a[i1 + c] + a[i2 + c];
        b[i0 + c] += s;
        b[i1 + c] += s;
        b[i2 + c] += s;
      }
    }
    for (let i = 0; i < n; i++) {
      if (rep[i] !== i) continue;
      const o = i * 3;
      const l = Math.hypot(b[o], b[o + 1], b[o + 2]) || 1;
      b[o] /= l;
      b[o + 1] /= l;
      b[o + 2] /= l;
    }
    [a, b] = [b, a];
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const r = rep[i] * 3;
    out[i * 3] = a[r];
    out[i * 3 + 1] = a[r + 1];
    out[i * 3 + 2] = a[r + 2];
  }
  g.setAttribute('inkNormal', new THREE.BufferAttribute(out, 3));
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
