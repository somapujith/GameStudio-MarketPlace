// Set-dressing props from the GPU pod (WORLD agent): public/models/eternal-wars/props/<id>.glb (low tier: <id>-lo.glb), made web-ready by
// scripts/ew/surf/props.py (one mesh, base colour only, metres, Y up, feet at 0). Loaded lazily, once per page, never blocking a room: a room
// built before its props arrived draws the procedural stand-in and rebuilds itself when they land (arena/index.js). A missing file is
// remembered and the stand-in stays for good.
// OFF by default (setPropsEnabled): the rooms are painted plates traced from the procedural geometry (render/plate.js), and a model
// swapped in later would no longer match its plate. Turn them on for rooms that have no plate (the procedural pieces stay their fallback).
// The look: the model's own painted texture through the paint shader (banded key light, violet shadows, ink at the silhouette, warm rim),
// pulled toward the realm (PAINT_GRADE), with an inverted-hull ink outline on the high tier.
import * as THREE from 'three';

const BASE = '/models/eternal-wars/props/';
/** Every prop id, its realm, and the grade (tint of the realm, amount) its texture is pulled toward. */
export const PROPS = Object.freeze({
  'h-throne': { realm: 'hall' }, 'h-desk': { realm: 'hall' }, 'h-pool': { realm: 'hall' }, 'h-forge': { realm: 'hall' }, 'h-gate': { realm: 'hall' },
  'h-wheel': { realm: 'hall' }, 'h-lamp': { realm: 'hall' }, 'h-pillar': { realm: 'hall' },
  'r-shrine': { realm: 'paataala' }, 'r-door': { realm: 'paataala' }, 'r-ruin': { realm: 'paataala' }, 'r-crystal': { realm: 'paataala' },
  'r-brazier': { realm: 'paataala' }, 'r-statue': { realm: 'paataala' },
});
const GRADE = { hall: ['#8a78a8', 0.32], paataala: ['#9a789a', 0.3] }; // generated textures are bright: pulled down into the low-key palette

const cache = new Map(); // url -> { state: 'loading' | 'ready' | 'missing', geometry, texture, size }
let version = 0; // bumps whenever a prop finishes loading (rooms waiting on one compare it)
let enabled = false;
let lastTier = 'medium';
/** Use the pod's models instead of the procedural pieces (rooms built after this; a room waiting for one rebuilds when it lands). */
export function setPropsEnabled(on = true) {
  enabled = !!on;
  version++;
  if (enabled) preloadProps(null, lastTier);
}
export const propsEnabled = () => enabled;
let loader = null;
let loaderPromise = null;

async function getLoader() {
  if (loader) return loader;
  // the CSP-safe texture path: GLTFLoader's own fetch(blob:) is refused by the site's connect-src, which drew the props untextured
  if (!loaderPromise) loaderPromise = Promise.all([import('three/addons/loaders/GLTFLoader.js'), import('../../../../platform/gfx/gltf-blob-images.js')]).then(([m, b]) => (loader = b.registerBlobImages(new m.GLTFLoader())));
  return loaderPromise;
}

const urlOf = (id, lo) => `${BASE}${id}${lo ? '-lo' : ''}.glb`;

function load(id, lo) {
  const url = urlOf(id, lo);
  let e = cache.get(url);
  if (e) return e;
  e = { state: 'loading', geometry: null, texture: null, size: null };
  cache.set(url, e);
  if (typeof window === 'undefined') {
    e.state = 'missing';
    return e;
  }
  getLoader()
    .then((l) => l.loadAsync(url))
    .then((gltf) => {
      let mesh = null;
      gltf.scene.traverse((o) => {
        if (!mesh && o.isMesh) mesh = o;
      });
      if (!mesh) throw new Error('no mesh');
      mesh.updateWorldMatrix(true, false);
      const g = mesh.geometry.clone();
      g.applyMatrix4(mesh.matrixWorld);
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.normal) g.computeVertexNormals();
      g.computeBoundingBox();
      g.computeBoundingSphere();
      const tex = mesh.material?.map || null;
      if (tex) {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
      }
      e.geometry = g;
      e.texture = tex;
      e.size = g.boundingBox.getSize(new THREE.Vector3());
      e.state = 'ready';
      version++;
    })
    .catch(() => {
      e.state = 'missing';
    });
  return e;
}

/** Start loading every prop of a realm (and remember which are missing). */
export function preloadProps(realm, tier) {
  lastTier = tier || lastTier;
  if (!enabled) return;
  for (const [id, p] of Object.entries(PROPS)) if (!realm || p.realm === realm) load(id, tier === 'low');
}
/** How many props have finished loading so far (a room that drew stand-ins rebuilds when this moves). */
export const propsVersion = () => version;
/** Is a prop still on its way (not ready, not known missing)? */
export const propPending = (id, tier) => enabled && load(id, tier === 'low').state === 'loading';

const matCache = new WeakMap(); // materials -> Map(key -> { mat, hull })
function propMaterial(materials, id, e, realm) {
  let m = matCache.get(materials);
  if (!m) matCache.set(materials, (m = new Map()));
  const key = `${id}:${realm}:${e.texture?.uuid}`;
  if (!m.has(key)) {
    const grade = GRADE[realm] || GRADE.paataala;
    // double sided: generated meshes have holes; their inside then reads as a dark interior, not as a see-through gap
    m.set(key, materials.paintRaw({ color: '#b0a6ba', map: e.texture, grade, ink: 0.6, rim: 1.0, brush: 0.18, halftone: 0.8, side: THREE.DoubleSide }));
  }
  return m.get(key);
}

/**
 * A placed prop: a Group holding the prop's mesh (shared geometry and material) and, on the high tier, its ink hull; or null when the prop is
 * not ready (draw the stand-in). opts: { x, z, y, ry (turn), h (wanted height, m; default: as modelled), fit: { w, d } (scale down to fit a
 * footprint), realm, tier, hull (bool) }.
 */
export function placeProp(id, materials, { x = 0, z = 0, y = 0, ry = 0, h = null, w = null, fit = null, realm = PROPS[id]?.realm, tier = materials.quality, hull = false } = {}) {
  if (!enabled) return null;
  const e = load(id, tier === 'low');
  if (e.state !== 'ready') return null;
  const size = e.size;
  let s = h ? h / Math.max(size.y, 1e-3) : 1;
  if (fit) s = Math.min(s, fit.w / Math.max(size.x, 1e-3), fit.d / Math.max(size.z, 1e-3));
  // w: the footprint wanted (then h only sets the height: a squat basin, a slender column)
  const sxz = w ? w / Math.max(size.x, size.z, 1e-3) : s;
  const g = new THREE.Group();
  g.name = `prop:${id}`;
  const mesh = new THREE.Mesh(e.geometry, propMaterial(materials, id, e, realm));
  mesh.userData.sharedGeometry = true;
  g.add(mesh);
  if (hull) {
    const hm = new THREE.Mesh(e.geometry, materials.hull(0.035 / s));
    hm.userData.sharedGeometry = true;
    g.add(hm);
  }
  g.position.set(x, y - (e.geometry.boundingBox.min.y * s), z);
  g.rotation.y = ry;
  g.scale.set(sxz, s, sxz);
  g.userData.scale = { xz: sxz, y: s };
  return g;
}

/**
 * Many copies of one prop in one draw (colonnades, braziers): list = [{ x, z, y, ry, h }]. Returns a Group (the instanced mesh + its hull
 * on the high tier) or null when the prop is not ready.
 */
export function instanceProps(id, materials, list, { realm = PROPS[id]?.realm, tier = materials.quality, hull = false } = {}) {
  if (!enabled) return null;
  const e = load(id, tier === 'low');
  if (e.state !== 'ready' || !list.length) return null;
  const g = new THREE.Group();
  g.name = `props:${id}`;
  const mat = propMaterial(materials, id, e, realm);
  const mesh = new THREE.InstancedMesh(e.geometry, mat, list.length);
  const hm = hull ? new THREE.InstancedMesh(e.geometry, materials.hull(0.035), list.length) : null;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  list.forEach((it, i) => {
    // h: the height; w (optional): the widest footprint, then the model is stretched upright (a squat pillar made a slender column)
    const s = it.h ? it.h / Math.max(e.size.y, 1e-3) : it.s || 1;
    const sxz = it.w ? it.w / Math.max(e.size.x, e.size.z, 1e-3) : s;
    q.setFromAxisAngle(up, it.ry || 0);
    m.compose(new THREE.Vector3(it.x, (it.y || 0) - e.geometry.boundingBox.min.y * s, it.z), q, new THREE.Vector3(sxz, s, sxz));
    mesh.setMatrixAt(i, m);
    hm?.setMatrixAt(i, m);
  });
  for (const x of [mesh, hm]) {
    if (!x) continue;
    x.instanceMatrix.needsUpdate = true;
    x.computeBoundingSphere();
    x.userData.sharedGeometry = true;
    g.add(x);
  }
  return g;
}

/**
 * A room's prop helper: put(id, opts, standIn) places the prop, or runs standIn() (the procedural piece) and remembers the id when the
 * file is still on its way (the room rebuilds when it lands). waitsFor: the ids still pending.
 */
export function propPlacer(materials, group, cfg) {
  const waitsFor = new Set();
  const tier = materials.quality;
  return {
    waitsFor,
    put(id, opts, standIn) {
      const g = placeProp(id, materials, { hull: !!cfg.hull, ...opts });
      if (g) {
        group.add(g);
        return g;
      }
      if (propPending(id, tier)) waitsFor.add(id);
      standIn?.();
      return null;
    },
    many(id, list, standIn) {
      const g = instanceProps(id, materials, list, { hull: !!cfg.hull });
      if (g) {
        group.add(g);
        return g;
      }
      if (propPending(id, tier)) waitsFor.add(id);
      for (const it of list) standIn?.(it);
      return null;
    },
  };
}
