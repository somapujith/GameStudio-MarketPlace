// Eternal Wars (ACTORS): the weapons the characters hold, gripped in the hand sockets of their models (glb.js sockets: the stand-in's
// hand frame, so a weapon sits and swings exactly where the stand-in's built-in one does). Socket space: the grip at the origin, the
// weapon along +z toward its tip, its flat side across x (a shield: its face toward +z, the drawing's up along +y).
// The weapons are the approved sheets' own drawings made solid (scripts/ew/models/build-weapons.mjs: cut out, inflated, painted with
// the drawing itself) in public/models/eternal-wars/weapons/<id>.glb, loaded once and shared by every holder; until one loads (or when
// it is missing) the prince keeps a procedural Khadga. Each held weapon: a painted toon mesh + its own thin ink hull (2 draw calls).
// The tip of the main weapon is exposed (actors.weaponTip(id), shared.weaponTip) so slash arcs and reach can follow the visible blade.
import * as THREE from 'three';
import { parseGlb } from '../../../../platform/gfx/gltf-blob-images.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { xform } from './rig.js';
import { heroSet } from './pose.js';

const STEEL = '#dfe5ee';
const GOLD = '#e2a632';
const LEATHER = '#6b3c22';
const BASE = '/models/eternal-wars/weapons/';
const GLB_MAGIC = 0x46546c67;

/**
 * What each kind holds: [{ hand: 'L'|'R', id, at?: [x, y, z] socket offset (m), rot?: [x, y, z] (rad, YXZ), mirror?, scale? }].
 * The first entry is the main weapon (its tip is the one exposed). Vishasura's spear and Yama's mace are part of their own models.
 */
export const ARMS = Object.freeze({
  prince: [{ hand: 'R', id: 'khadga' }],
  spear: [{ hand: 'R', id: 'spear' }],
  // the shield strapped along the forearm (up the arm from the fist, a little outward), not held out in front of the face
  brute: [{ hand: 'R', id: 'mace', scale: 1.1 }, { hand: 'L', id: 'shield', at: [0.07, 0.16, 0.1], scale: 0.92 }],
  dancer: [{ hand: 'R', id: 'crescent' }, { hand: 'L', id: 'crescent', mirror: true }],
});

// what the prince holds, by the weapon equipped (the first entry is the main weapon: its tip is the one exposed)
export const HERO_ARMS = Object.freeze({
  khadga: [{ hand: 'R', id: 'khadga' }],
  gada: [{ hand: 'R', id: 'gada' }],
  dhanush: [{ hand: 'L', id: 'dhanush' }],
  chakra: [{ hand: 'R', id: 'chakra' }],
  urumi: [{ hand: 'R', id: 'urumi' }],
  katar: [{ hand: 'R', id: 'katar' }, { hand: 'L', id: 'katar', mirror: true }],
});
/** The held specs of a kind (the prince: of his weapon). */
export function heldSpecs(kind, weapon = null) {
  // a weapon's moves file may say how it is held (moves/index.js `arms`)
  if (kind === 'prince') return (weapon && heroSet(weapon).arms) || HERO_ARMS[weapon] || HERO_ARMS.khadga;
  return ARMS[kind] || [];
}

const WOOD = '#7a2a1a';
const PARTS = {
  // the fallbacks of the rack's other weapons (socket space: the grip at the origin, the weapon along +z), until their painted models load
  gada: () => [
    [xform(new THREE.CylinderGeometry(0.03, 0.035, 0.95, 8), [0, 0, 0.36], [Math.PI / 2, 0, 0]), WOOD],
    [xform(new THREE.SphereGeometry(0.15, 10, 8), [0, 0, 0.92]), GOLD],
    [xform(new THREE.SphereGeometry(0.045, 6, 5), [0, 0, -0.14]), GOLD],
  ],
  dhanush: () => {
    // a recurved bow held at its middle, its limbs up and down the hand's +z / -z, bellied away from the archer (+y)
    const curve = new THREE.CatmullRomCurve3([[0, 0.16, -0.72], [0, 0.03, -0.42], [0, 0, 0], [0, 0.03, 0.42], [0, 0.16, 0.72]].map((v) => new THREE.Vector3(...v)));
    return [
      [new THREE.TubeGeometry(curve, 24, 0.022, 5, false), WOOD],
      [xform(new THREE.BoxGeometry(0.006, 0.006, 1.43), [0, 0.16, 0]), '#e8dcc0'],
      [xform(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 6), [0, 0, 0], [Math.PI / 2, 0, 0]), GOLD],
    ];
  },
  chakra: () => [
    // the war discus held at its rim: the ring in the hand's y-z plane, its centre ahead of the grip
    [xform(new THREE.TorusGeometry(0.2, 0.028, 5, 24), [0, 0, 0.2], [0, Math.PI / 2, 0]), STEEL],
    [xform(new THREE.TorusGeometry(0.15, 0.02, 4, 24), [0, 0, 0.2], [0, Math.PI / 2, 0]), GOLD],
  ],
  urumi: () => [
    [xform(new THREE.CylinderGeometry(0.024, 0.024, 0.16, 6), [0, 0, 0], [Math.PI / 2, 0, 0]), LEATHER],
    [xform(new THREE.TorusGeometry(0.06, 0.012, 4, 12, Math.PI), [0, 0.02, 0.06], [0, Math.PI / 2, 0]), GOLD],
    [xform(new THREE.BoxGeometry(0.03, 0.004, 1.5), [0, 0, 0.84]), STEEL],
  ],
  katar: () => [
    // the punch dagger: two side bars along the forearm, the grip across the fist, the blade straight ahead of the knuckles
    [xform(new THREE.BoxGeometry(0.012, 0.03, 0.2), [0.05, 0, -0.02]), GOLD],
    [xform(new THREE.BoxGeometry(0.012, 0.03, 0.2), [-0.05, 0, -0.02]), GOLD],
    [xform(new THREE.CylinderGeometry(0.016, 0.016, 0.1, 6), [0, 0, 0], [0, 0, Math.PI / 2]), LEATHER],
    [xform(new THREE.ConeGeometry(0.045, 0.36, 4), [0, 0, 0.27], [Math.PI / 2, Math.PI / 4, 0], [1, 1, 0.25]), STEEL],
  ],
  // the stand-in prince's Khadga (designs.js), a touch longer and broader so it reads at gameplay scale: the fallback until the
  // painted model has loaded
  khadga: () => [
    [xform(new THREE.BoxGeometry(0.095, 0.022, 0.9), [0, 0, 0.53]), STEEL],
    [xform(new THREE.ConeGeometry(0.05, 0.16, 4), [0, 0, 1.06], [Math.PI / 2, Math.PI / 4, 0], [1, 1, 0.3]), STEEL],
    [xform(new THREE.BoxGeometry(0.22, 0.045, 0.045), [0, 0, 0.08]), GOLD],
    [xform(new THREE.CylinderGeometry(0.024, 0.024, 0.16, 6), [0, 0, 0], [Math.PI / 2, 0, 0]), LEATHER],
    [xform(new THREE.SphereGeometry(0.038, 6, 5), [0, 0, -0.1]), GOLD],
  ],
};

const cache = new Map();

/** The merged, vertex-coloured fallback geometry of a held weapon (socket space), or null for an unknown id. Cached. */
export function heldGeometry(id) {
  if (!PARTS[id]) return null;
  if (!cache.has(id)) {
    const geos = PARTS[id]().map(([g, c]) => {
      const geo = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
      const col = new THREE.Color(c);
      const n = geo.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      return geo;
    });
    const merged = mergeGeometries(geos, false);
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    cache.set(id, merged);
  }
  return cache.get(id);
}

// ------------------------------------------------------------------ the painted weapon models
const models = new Map(); // id -> Promise<{ geometry, map, tip } | null>
const settled = new Map();

async function fetchWeapon(id) {
  try {
    if (typeof fetch !== 'function') return null;
    const res = await fetch(`${BASE}${id}.glb`);
    if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== GLB_MAGIC) return null;
    const gltf = await parseGlb(buf, BASE); // the CSP-safe path (textures through createImageBitmap, meshopt only if the file uses it)
    if (!gltf) return null;
    let mesh = null;
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if (!mesh && o.isMesh) mesh = o;
    });
    if (!mesh) return null;
    return { ...bakeGeometry(mesh), map: mesh.material?.map || null };
  } catch (err) {
    console.warn(`[eternal-wars] weapon ${id} failed to load`, err);
    return null;
  }
}

/** A loaded mesh's geometry in plain float metres of socket space (meshopt quantisation and the node transform applied). */
export function bakeGeometry(mesh) {
  const src = mesh.geometry;
  const g = new THREE.BufferGeometry();
  const m = mesh.matrixWorld;
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  const p = src.attributes.position;
  const pos = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m);
    pos.set([v.x, v.y, v.z], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const n = src.attributes.normal;
  if (n) {
    const nor = new Float32Array(n.count * 3);
    for (let i = 0; i < n.count; i++) {
      v.set(n.getX(i), n.getY(i), n.getZ(i)).applyMatrix3(nm).normalize();
      nor.set([v.x, v.y, v.z], i * 3);
    }
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  } else g.computeVertexNormals();
  const uv = src.attributes.uv;
  if (uv) {
    const a = new Float32Array(uv.count * 2);
    for (let i = 0; i < uv.count; i++) a.set([uv.getX(i), uv.getY(i)], i * 2);
    g.setAttribute('uv', new THREE.BufferAttribute(a, 2));
  }
  if (src.index) g.setIndex(Array.from(src.index.array));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  // the tip: the far end along +z (a shield has none worth tracking: its centre)
  const tip = new THREE.Vector3(0, 0, g.boundingBox.max.z > 0.3 ? g.boundingBox.max.z : 0);
  return { geometry: g, tip };
}

export function loadWeapon(id) {
  if (!models.has(id)) {
    const pr = fetchWeapon(id);
    models.set(id, pr);
    pr.then((w) => settled.set(id, w));
  }
  return models.get(id);
}

/** undefined while loading, null when absent, the weapon when loaded. */
export function weaponNow(id) {
  if (settled.has(id)) return settled.get(id);
  loadWeapon(id);
  return undefined;
}

/**
 * A held weapon on a model's bone: { id, spec, group, inner, mesh, inkMesh, tip (inner space), painted }.
 * materialFor(weapon | null) -> the material (null: the vertex-coloured fallback); ink: the weapons' thin ink hull.
 * The weapon's model is used when already loaded, else the fallback (setHeldModel swaps the model in when it arrives).
 */
export function attachHeld(bone, socket, spec, materialFor, ink) {
  if (!bone || !socket || !spec) return null;
  const group = new THREE.Group();
  group.name = `ew-held:${spec.id}`;
  group.position.copy(socket.position);
  group.quaternion.copy(socket.quaternion);
  const inner = new THREE.Group();
  if (spec.at) inner.position.fromArray(spec.at);
  if (spec.rot) inner.rotation.set(spec.rot[0], spec.rot[1], spec.rot[2], 'YXZ');
  const s = spec.scale || 1;
  inner.scale.set(spec.mirror ? -s : s, s, s);
  group.add(inner);
  bone.add(group);
  const h = { id: spec.id, spec, group, inner, mesh: null, inkMesh: null, tip: new THREE.Vector3(), painted: false };
  setHeldModel(h, weaponNow(spec.id) || null, materialFor, ink);
  return h;
}

/** Put a weapon's model (or its fallback) on a held slot; false when there is nothing to show yet. */
export function setHeldModel(h, weapon, materialFor, ink) {
  const geo = weapon?.geometry || heldGeometry(h.id);
  if (!geo) return false;
  for (const m of [h.mesh, h.inkMesh]) if (m) h.inner.remove(m);
  const mesh = new THREE.Mesh(geo, materialFor(weapon));
  const inkMesh = new THREE.Mesh(geo, ink);
  for (const m of [mesh, inkMesh]) {
    m.frustumCulled = false;
    h.inner.add(m);
  }
  h.mesh = mesh;
  h.inkMesh = inkMesh;
  h.painted = !!weapon;
  if (weapon) h.tip.copy(weapon.tip);
  else h.tip.set(0, 0, geo.boundingBox ? geo.boundingBox.max.z : 1);
  return true;
}

/** Take a held weapon off its bone (the prince's weapon changed). */
export function detachHeld(h) {
  if (!h) return;
  h.group.parent?.remove(h.group);
}

/** The spearman's javelin leaves his hand as he throws (the effects fly it) and he draws the next one from his quiver. */
export function heldShown(kind, clip, u) {
  if (kind !== 'spear') return true;
  if (clip === 'attack') return u < 0.42;
  if (clip === 'recover') return u > 0.55;
  return true;
}

/** The world position of a held weapon's tip (the caller has updated the actor's world matrices). */
export function heldTip(h, out) {
  return h.inner.localToWorld(out.copy(h.tip));
}

export function disposeHeld() {
  for (const g of cache.values()) g.dispose();
  cache.clear();
  for (const w of settled.values()) {
    w?.geometry?.dispose();
    w?.map?.dispose();
  }
  settled.clear();
  models.clear();
}
