// Eternal Wars (ACTORS): the weapon a real 3D model holds in a hand socket (glb.js sockets: the stand-in's hand frame, so the blade sits
// and swings exactly where the stand-in's built-in Khadga does). Socket space: the grip at the origin, the blade along +z.
// One geometry per weapon (vertex colours, shared by every holder); each holder adds a painted mesh and its ink hull (2 draw calls).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { xform } from './rig.js';

const STEEL = '#dfe5ee';
const GOLD = '#e2a632';
const LEATHER = '#6b3c22';

const PARTS = {
  // the Khadga of the stand-in prince (designs.js), a touch longer and broader so it reads at gameplay scale
  khadga: () => [
    [xform(new THREE.BoxGeometry(0.095, 0.022, 0.9), [0, 0, 0.53]), STEEL],
    [xform(new THREE.ConeGeometry(0.05, 0.16, 4), [0, 0, 1.06], [Math.PI / 2, Math.PI / 4, 0], [1, 1, 0.3]), STEEL],
    [xform(new THREE.BoxGeometry(0.22, 0.045, 0.045), [0, 0, 0.08]), GOLD],
    [xform(new THREE.CylinderGeometry(0.024, 0.024, 0.16, 6), [0, 0, 0], [Math.PI / 2, 0, 0]), LEATHER],
    [xform(new THREE.SphereGeometry(0.038, 6, 5), [0, 0, -0.1]), GOLD],
  ],
};

const cache = new Map();

/** The merged, vertex-coloured geometry of a held weapon (socket space), or null for an unknown id. Cached; disposeHeld() frees them. */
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
    merged.computeBoundingSphere();
    cache.set(id, merged);
  }
  return cache.get(id);
}

/** A held weapon on a model's bone: { group, mesh, inkMesh }. material: the painted vertex-colour material; ink: the shared ink hull. */
export function attachHeld(bone, socket, id, material, ink) {
  const geo = heldGeometry(id);
  if (!bone || !socket || !geo || !material) return null;
  const group = new THREE.Group();
  group.name = `ew-held:${id}`;
  group.position.copy(socket.position);
  group.quaternion.copy(socket.quaternion);
  const mesh = new THREE.Mesh(geo, material);
  const inkMesh = new THREE.Mesh(geo, ink);
  for (const m of [mesh, inkMesh]) {
    m.frustumCulled = false;
    group.add(m);
  }
  bone.add(group);
  return { group, mesh, inkMesh };
}

export function disposeHeld() {
  for (const g of cache.values()) g.dispose();
  cache.clear();
}
