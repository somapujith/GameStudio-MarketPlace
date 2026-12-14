// What people hold: the game's own models where they exist (the steel chai glass, the parcel bag, the inspector's clipboard, the rider's bag, the rupee
// note), placed in a person's GRIP frame (person.js: origin in the palm, x along the fingers, y to the thumb side, z out of the palm).
//
//   makeProp(name, { seed }) -> { name, group, upright, update(dt, t), dispose() }
//   upright: the prop keeps the world's up whatever the hand does (a hanging bag, an umbrella): the actor turns it every frame.
// Names: phone, glass, note, umbrella, bag (parcel), delivery-bag, clipboard, paper.
import { AdditiveBlending, CircleGeometry, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SphereGeometry } from 'three';
import { onModelCacheReset, sharedGeo, sharedMat } from '../models/util.js';
import { buildTool } from '../models/tools.js';
import { buildParcelBag } from '../models/marks.js';
import { clipboard, deliveryBag } from '../models/inspector.js';
import { noteTexture } from '../models/textures.js';
import { patienceColor } from './ring.js';

export const PROP_NAMES = ['phone', 'glass', 'note', 'umbrella', 'bag', 'delivery-bag', 'clipboard', 'paper'];
const UMBRELLA_COLS = ['#1d2a4a', '#7a1f2b', '#2f5d3a', '#3a3a3c', '#6b3fa0'];
const _c = new Color();

function phone() {
  const g = new Group();
  const m = new Mesh(
    sharedGeo('cust:phone', () => new PlaneGeometry(0.07, 0.145)),
    sharedMat('cust:phoneMat', () => new MeshStandardMaterial({ color: '#111418', emissive: '#4a7cff', emissiveIntensity: 0.55, roughness: 0.3, side: DoubleSide })),
  );
  m.rotation.z = Math.PI / 2; // the long side along the fingers
  m.position.set(0.01, 0, 0.012);
  g.add(m);
  return { group: g };
}

// ONE steel glass is built (five lathe geometries: 1.3-1.9 ms warm in node, 5-14 ms cold, x4 on a slow CPU, plus their GPU uploads) and every customer's glass
// is a clone sharing its geometry and materials: a chai customer walking up used to build their own (docs/people/floor-hitch.md). Freed with the model cache.
let glassTpl = null;
onModelCacheReset(() => {
  glassTpl?.dispose?.();
  glassTpl = null;
});
function glass() {
  if (!glassTpl) glassTpl = buildTool('steel-glass', { fill: 0.85, drink: 'chai' });
  const g = new Group();
  const c = glassTpl.group.clone(true); // (meshes share the template's geometry and materials)
  c.position.copy(glassTpl.grip.position).negate();
  g.add(c);
  g.position.z = 0.032; // its wall rests in the palm
  return { group: g };
}

/** The rupee note of a customer who is paying: it glows (green -> amber -> red as the pay window runs out) and shrinks; setPatience(f) drives it. */
function note() {
  const g = new Group();
  const mat = new MeshStandardMaterial({ color: '#ffffff', map: noteTexture(), emissive: '#3dff8c', emissiveMap: noteTexture(), emissiveIntensity: 0.9, roughness: 0.6, side: DoubleSide });
  const m = new Mesh(sharedGeo('people:note', () => new PlaneGeometry(0.16, 0.075)), mat);
  m.position.set(0.075, 0.005, 0.008);
  g.add(m);
  const haloMat = new MeshBasicMaterial({ color: '#3dff8c', transparent: true, opacity: 0.3, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
  const halo = new Mesh(sharedGeo('cust:halo2', () => new CircleGeometry(0.17, 16)), haloMat);
  halo.position.set(0.075, 0.005, -0.004);
  g.add(halo);
  let f = 1;
  return {
    group: g,
    setPatience(v) {
      f = Math.max(0, Math.min(1, Number(v) || 0));
    },
    update(dt, t) {
      patienceColor(f, _c);
      mat.emissive.copy(_c);
      haloMat.color.copy(_c);
      const rate = f < 0.25 ? 14 : 4;
      mat.emissiveIntensity = 0.75 + 0.45 * Math.sin(t * rate);
      haloMat.opacity = 0.22 + 0.18 * Math.sin(t * rate + 1);
      const s = 0.7 + 0.3 * f; // the note visibly shrinks as the pay window runs out
      m.scale.setScalar(s);
      halo.scale.setScalar(0.6 + 0.4 * f);
    },
    dispose() {
      mat.dispose();
      haloMat.dispose();
    },
  };
}

function umbrella(seed) {
  const g = new Group();
  const cloth = sharedMat(`people:umb:${seed % UMBRELLA_COLS.length}`, () => new MeshStandardMaterial({ color: UMBRELLA_COLS[seed % UMBRELLA_COLS.length], roughness: 0.65, side: DoubleSide }));
  const dome = new Mesh(sharedGeo('people:umbDome', () => new SphereGeometry(0.52, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2.6)), cloth);
  dome.position.y = 0.62;
  dome.scale.y = 0.62;
  const stick = new Mesh(sharedGeo('people:umbStick', () => new CylinderGeometry(0.009, 0.009, 0.82, 6).translate(0, 0.27, 0)), sharedMat('people:umbStickM', () => new MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.5, metalness: 0.4 })));
  g.add(dome, stick);
  return { group: g, upright: true };
}

function bag(seed) {
  const b = buildParcelBag(seed);
  const g = new Group();
  b.group.rotation.y = 0;
  g.add(b.group);
  return { group: g, upright: true, dispose: () => b.dispose?.() };
}

function riderBag() {
  const g = new Group();
  const b = deliveryBag();
  b.scale.setScalar(0.95);
  g.add(b);
  return { group: g, upright: true, dispose: () => b.userData.own?.forEach((m) => m.dispose()) };
}

function board() {
  const g = new Group();
  const b = clipboard();
  b.position.set(0, -0.13, 0.02);
  b.rotation.y = Math.PI / 2; // the sheet faces sideways while it hangs at the side
  g.add(b);
  return { group: g, upright: true };
}

function paper() {
  const g = new Group();
  const m = new Mesh(sharedGeo('people:paper', () => new PlaneGeometry(0.28, 0.36)), sharedMat('people:paperM', () => new MeshStandardMaterial({ color: '#dcd6c6', roughness: 0.9, side: DoubleSide })));
  m.position.set(0.1, 0.05, 0.015);
  m.rotation.z = Math.PI / 2;
  g.add(m);
  return { group: g };
}

const MAKERS = { phone, glass, note, umbrella, bag, 'delivery-bag': riderBag, clipboard: board, paper };

/** A prop by name (null for an unknown one). */
export function makeProp(name, { seed = 0 } = {}) {
  const make = MAKERS[name];
  if (!make) return null;
  const p = make(Math.abs(seed | 0));
  p.name = name;
  p.group.name = `prop-${name}`;
  p.group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false; // small things in a hand: their shadow is a few pixels and a draw each
      o.receiveShadow = false;
    }
  });
  p.upright = !!p.upright;
  p.update = p.update || (() => {});
  const own = p.dispose;
  p.dispose = () => {
    p.group.removeFromParent();
    own?.();
  };
  return p;
}
