// Eternal Wars (ACTORS): the real 3D swap. For a kind, try /models/eternal-wars/<kind>.glb ONCE (lazy, cached); a missing file (404,
// or the SPA's index.html fallback) resolves to null and the procedural stand-in stays. GLTFLoader and SkeletonUtils are imported
// only when a model actually exists, so the stand-in build pays nothing for them.
import * as THREE from 'three';
import { chooseClip, ONE_SHOT } from './clips.js';

const BASE = '/models/eternal-wars/';
const cache = new Map(); // kind -> Promise<{ gltf, SkeletonUtils } | null>

const GLB_MAGIC = 0x46546c67; // 'glTF'

async function fetchModel(kind) {
  try {
    if (typeof fetch !== 'function') return null;
    const url = `${BASE}${kind}.glb`;
    const res = await fetch(url);
    if (!res.ok) return null;
    if ((res.headers.get('content-type') || '').includes('text/html')) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== GLB_MAGIC) return null;
    const [{ GLTFLoader }, SkeletonUtils] = await Promise.all([
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/utils/SkeletonUtils.js'),
    ]);
    const gltf = await new Promise((resolve) => new GLTFLoader().parse(buf, BASE, resolve, () => resolve(null)));
    return gltf ? { gltf, SkeletonUtils } : null;
  } catch {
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

/** One actor's instance of a model: a skinned clone, its own mixer, actions by clip name, cross-faded by clip(). */
export function instantiateModel(model) {
  const root = model.SkeletonUtils.clone(model.gltf.scene);
  root.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = false;
      o.castShadow = false;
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
  let current = null;
  let currentKey = '';
  return {
    root,
    /** Play the model clip for an actor clip; key changes (a new strike in a combo) restart it. */
    play(clip, key = clip, fade = 0.15) {
      if (key === currentKey) return;
      currentKey = key;
      const name = chooseClip(clip, names);
      const next = name ? actions.get(name) : null;
      if (!next) return;
      if (next === current) {
        next.reset().play();
        return;
      }
      next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(fade).play();
      if (current) current.fadeOut(fade);
      current = next;
    },
    update(dt) {
      mixer.update(dt);
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };
}
