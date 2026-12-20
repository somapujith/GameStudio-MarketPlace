// Eternal Wars (ACTORS): the six weapons of Mayasura's forge shown on the hall's weapon rack (station 'rack'): Khadga, Gada, Dhanush,
// Chakra, Urumi, Katar, standing upright in a row facing +z. Locked weapons are drawn dark; the equipped one gets a small gold ring.
// All six are ONE static mesh (vertex colours) rebuilt only when the forge state changes. The WORLD agent draws the rack itself.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { xform } from './rig.js';

export const WEAPONS = Object.freeze(['khadga', 'gada', 'dhanush', 'chakra', 'urumi', 'katar']);
const STEEL = '#dfe5ee';
const GOLD = '#e2a632';
const WOOD = '#5a3a24';
const LEATHER = '#6b3c22';

/** Parts of one weapon standing upright with its base at y=0: [geometry, colour]. */
function parts(id) {
  const out = [];
  const add = (g, c) => out.push([g, c]);
  switch (id) {
    case 'khadga':
      add(xform(new THREE.BoxGeometry(0.085, 0.84, 0.02), [0, 0.68, 0]), STEEL);
      add(xform(new THREE.ConeGeometry(0.045, 0.14, 4), [0, 1.17, 0], null, [1, 1, 0.3]), STEEL);
      add(xform(new THREE.BoxGeometry(0.22, 0.04, 0.05), [0, 0.25, 0]), GOLD);
      add(xform(new THREE.CylinderGeometry(0.022, 0.022, 0.18, 6), [0, 0.13, 0]), LEATHER);
      add(xform(new THREE.SphereGeometry(0.04, 6, 5), [0, 0.03, 0]), GOLD);
      break;
    case 'gada':
      add(xform(new THREE.CylinderGeometry(0.03, 0.035, 0.75, 6), [0, 0.38, 0]), WOOD);
      add(xform(new THREE.SphereGeometry(0.17, 10, 8), [0, 0.9, 0], null, [1, 1.2, 1]), GOLD);
      add(xform(new THREE.ConeGeometry(0.05, 0.14, 6), [0, 1.15, 0]), GOLD);
      break;
    case 'dhanush': {
      const bow = new THREE.TorusGeometry(0.55, 0.025, 4, 16, Math.PI * 0.8);
      add(xform(bow, [0.32, 0.65, 0], [0, 0, Math.PI * 0.6]), WOOD);
      add(xform(new THREE.CylinderGeometry(0.006, 0.006, 1.06, 3), [-0.05, 0.65, 0]), '#e9dcc0');
      add(xform(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 6), [-0.21, 0.65, 0]), GOLD);
      break;
    }
    case 'chakra':
      add(xform(new THREE.TorusGeometry(0.24, 0.035, 4, 20), [0, 0.6, 0]), STEEL);
      add(xform(new THREE.TorusGeometry(0.17, 0.02, 4, 18), [0, 0.6, 0.01]), GOLD);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        add(xform(new THREE.ConeGeometry(0.03, 0.09, 4), [Math.cos(a) * 0.29, 0.6 + Math.sin(a) * 0.29, 0], [0, 0, a - Math.PI / 2], [1, 1, 0.4]), STEEL);
      }
      add(xform(new THREE.CylinderGeometry(0.02, 0.025, 0.36, 5), [0, 0.18, 0]), WOOD);
      break;
    case 'urumi':
      // the coiled whip-sword: a few loops of thin steel hanging from a hilt
      add(xform(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 6), [0, 1.1, 0]), LEATHER);
      add(xform(new THREE.BoxGeometry(0.14, 0.03, 0.04), [0, 1.01, 0]), GOLD);
      for (let i = 0; i < 4; i++) add(xform(new THREE.TorusGeometry(0.13 - i * 0.012, 0.008, 3, 14), [0, 0.85 - i * 0.2, 0], [0, (i % 2) * 0.6, 0]), STEEL);
      break;
    case 'katar':
      add(xform(new THREE.ConeGeometry(0.06, 0.42, 4), [0, 0.62, 0], null, [1, 1, 0.25]), STEEL);
      for (const s of [1, -1]) add(xform(new THREE.BoxGeometry(0.025, 0.26, 0.03), [0.08 * s, 0.31, 0]), GOLD);
      add(xform(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 5), [0, 0.28, 0], [0, 0, Math.PI / 2]), LEATHER);
      add(xform(new THREE.BoxGeometry(0.2, 0.03, 0.04), [0, 0.42, 0]), GOLD);
      break;
    default:
      break;
  }
  return out;
}

/** Normalise the forge state into [{ id, unlocked, equipped }] (pure). Missing data: the Khadga unlocked and equipped, the rest locked. */
export function rackState(forge) {
  const list = Array.isArray(forge?.weapons) ? forge.weapons : [];
  return WEAPONS.map((id) => {
    const w = list.find((x) => x?.id === id);
    const unlocked = w ? !!w.unlocked : id === 'khadga';
    const equipped = w ? !!w.equipped : id === 'khadga';
    return { id, unlocked, equipped };
  });
}

export function createRack({ scene, material }) {
  const group = new THREE.Group();
  group.name = 'ew-weapon-rack';
  group.visible = false;
  scene.add(group);
  let mesh = null;
  let key = '';
  const ringGeo = new THREE.RingGeometry(0.2, 0.25, 24).rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffd77a', transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.visible = false;
  group.add(ring);
  const col = new THREE.Color();

  function rebuild(state) {
    if (mesh) {
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    const geos = [];
    state.forEach((w, i) => {
      const x = (i - (WEAPONS.length - 1) / 2) * 0.42;
      for (const [g, c] of parts(w.id)) {
        g.translate(x, 0.25, 0);
        if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        const n = g.attributes.position.count;
        const arr = new Float32Array(n * 3);
        col.set(c);
        if (!w.unlocked) col.lerp(new THREE.Color('#1c1622'), 0.7);
        for (let v = 0; v < n; v++) arr.set([col.r, col.g, col.b], v * 3);
        g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
        geos.push(g);
      }
      if (w.equipped) {
        ring.position.set(x, 0.04, 0);
        ring.visible = true;
      }
    });
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    mesh = new THREE.Mesh(merged, material);
    group.add(mesh);
  }

  return {
    /** Place the weapons at the chamber's 'rack' station (or hide them), refreshing when the forge state changes. */
    update(chamber, forge) {
      const st = chamber?.stations?.find((s) => s.id === 'rack');
      group.visible = !!st && !!material;
      if (!group.visible) return;
      group.position.set(st.x, 0, st.z);
      group.rotation.y = Math.atan2(st.fx ?? 0, st.fz ?? 1);
      const state = rackState(forge);
      const k = state.map((w) => `${w.id}${+w.unlocked}${+w.equipped}`).join();
      if (k !== key) {
        key = k;
        ring.visible = false;
        rebuild(state);
      }
    },
    dispose() {
      scene.remove(group);
      mesh?.geometry.dispose();
      ringGeo.dispose();
      ringMat.dispose();
    },
  };
}
