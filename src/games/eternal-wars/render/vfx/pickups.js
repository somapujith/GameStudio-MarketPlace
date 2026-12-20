// Eternal Wars (ACTORS / vfx): the reward pickup in a cleared chamber, from run.state.reward { kind, giver?, x, z, taken }.
// A blessing is the giver's light itself (boon.js): it falls from the sky as a beam, lands on a painted yantra and hovers as an orb
// in the giver's colour (Indra blue-white, Agni orange, Varuna teal, Vishasura violet) until it is taken, then collapses into a flash.
// The other rewards are models that land the same way (beam, shock ring, floor light) in their own colour: the lotus (pink, heals),
// Punya lotus seeds, gold coins, the Soma cup, a forge ember, an Ashtadhatu ingot. Built once per kind on first use and kept;
// solid parts use materials.paint, the small crisp glows materials.glow.
import * as THREE from 'three';
import { BOON_T, createBoonFx } from './boon.js';

export const GIVER_COLOURS = Object.freeze({ indra: '#d6ecff', agni: '#ff8a2a', varuna: '#2ed3c2', vishasura: '#a64dff' });

/** Which model a reward kind shows (pure). */
export function pickupModel(kind) {
  switch (kind) {
    case 'lotus':
      return 'lotus';
    case 'blessing':
    case 'deva':
    case 'asura':
      return 'shrine';
    case 'punya':
      return 'seeds';
    case 'gold':
    case 'gems':
    case 'coins':
      return 'coins';
    case 'soma':
      return 'soma';
    case 'forge':
      return 'forge';
    case 'ashtadhatu':
      return 'ingot';
    default:
      return null;
  }
}

/** The colour of a pickup's sparkle and collect burst. */
export function pickupColour(kind, giver) {
  if (giver && GIVER_COLOURS[giver]) return GIVER_COLOURS[giver];
  switch (pickupModel(kind)) {
    case 'lotus':
      return '#ff8fb8';
    case 'seeds':
      return '#d8ec8a';
    case 'coins':
      return '#ffd24a';
    case 'soma':
      return '#bfe8ff';
    case 'forge':
      return '#ff7a2e';
    case 'ingot':
      return '#ffe3a0';
    default:
      return '#ffe998';
  }
}

/** The player's reduced motion: the system's preference or the game's own setting (the UI root carries it as .is-reduced). */
function prefersReducedMotion() {
  try {
    if (typeof window === 'undefined') return false;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
    return !!document.querySelector?.('.ew-ui.is-reduced');
  } catch {
    return false;
  }
}

/**
 * The blessing's choice is on screen. A blessing reward is only marked taken when a card is chosen (run.js markTaken), but it is TAKEN
 * the moment the prince reaches for it and the offer opens: the UI root carries the open menu as data-menu. (Cheap: one attribute read
 * per frame while a gift waits. Cleaner would be the run state in update(): see the note in the report / index.js owner.)
 */
let uiRoot = null;
function offerOpen() {
  if (typeof document === 'undefined') return false;
  if (!uiRoot || !uiRoot.isConnected) uiRoot = document.querySelector('.ew-ui');
  return uiRoot?.getAttribute('data-menu') === 'offer';
}

export function createPickups({ scene, materials }) {
  const root = new THREE.Group();
  root.name = 'ew-pickup';
  root.visible = false;
  scene.add(root);
  const models = new Map();
  const geos = [];
  const keep = (g) => (geos.push(g), g);
  const P = (c) => materials.paint({ color: c });
  const G = (c) => materials.glow(c);

  function mesh(geo, mat, pos, rot, scale) {
    const m = new THREE.Mesh(keep(geo), mat);
    if (pos) m.position.set(pos[0], pos[1], pos[2]);
    if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
    if (scale != null) typeof scale === 'number' ? m.scale.setScalar(scale) : m.scale.set(scale[0], scale[1], scale[2]);
    return m;
  }

  function build(model) {
    const g = new THREE.Group();
    const spin = new THREE.Group(); // the part that bobs and turns
    g.add(spin);
    g.userData.spin = spin;
    switch (model) {
      case 'lotus': {
        const petal = new THREE.SphereGeometry(0.16, 8, 6);
        for (let ring = 0; ring < 2; ring++) {
          const n = ring ? 6 : 8;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + ring * 0.3;
            const m = new THREE.Mesh(petal, P(ring ? '#ffb3cf' : '#f46f9c'));
            m.scale.set(0.55, 0.35, 1.25);
            m.position.set(Math.sin(a) * (ring ? 0.1 : 0.17), ring ? 0.1 : 0.05, Math.cos(a) * (ring ? 0.1 : 0.17));
            m.rotation.set(ring ? -0.9 : -0.45, a, 0);
            spin.add(m);
          }
        }
        keep(petal);
        spin.add(mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.06, 10), P('#ffd54a'), [0, 0.13, 0]));
        spin.add(mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.03, 14), P('#3f8f5a'), [0, -0.02, 0]));
        spin.position.y = 0.55;
        break;
      }
      case 'shrine':
        // the blessing is light, not an object: boon.js draws the beam, the yantra and the orb
        root.add(g);
        return g;
      case 'seeds': {
        spin.add(mesh(new THREE.CylinderGeometry(0.22, 0.12, 0.16, 10), P('#9db654'), [0, 0, 0]));
        const seed = new THREE.SphereGeometry(0.045, 6, 5);
        keep(seed);
        for (let i = 0; i < 7; i++) {
          const a = (i / 6) * Math.PI * 2;
          const m = new THREE.Mesh(seed, P('#5b4a2a'));
          m.position.set(i === 6 ? 0 : Math.sin(a) * 0.12, 0.08, i === 6 ? 0 : Math.cos(a) * 0.12);
          spin.add(m);
        }
        spin.add(mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 5), P('#5f8a3a'), [0, -0.27, 0]));
        spin.position.y = 0.7;
        break;
      }
      case 'coins': {
        const coin = new THREE.CylinderGeometry(0.11, 0.11, 0.025, 12);
        keep(coin);
        const spots = [[0, 0.015, 0], [0.16, 0.015, 0.05], [-0.13, 0.015, 0.1], [0.04, 0.04, 0.03], [-0.05, 0.065, -0.02], [0.08, 0.015, -0.15], [-0.1, 0.04, -0.1]];
        for (const [x, y, z] of spots) {
          const m = new THREE.Mesh(coin, P('#f0b62a'));
          m.position.set(x, y, z);
          m.rotation.set((x + z) * 1.5, 0, (x - z) * 1.2);
          g.add(m);
        }
        const up = new THREE.Mesh(coin, P('#ffd24a'));
        up.rotation.x = Math.PI / 2;
        spin.add(up);
        spin.position.y = 0.45;
        break;
      }
      case 'soma': {
        spin.add(mesh(new THREE.LatheGeometry([[0.001, 0], [0.12, 0.01], [0.05, 0.05], [0.04, 0.16], [0.16, 0.24], [0.17, 0.36]].map(([r, y]) => new THREE.Vector2(r, y)), 12), P('#e3ad3a')));
        const drink = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 12), G('#bfe8ff'), [0, 0.33, 0]);
        spin.add(drink);
        spin.position.y = 0.35;
        break;
      }
      case 'forge': {
        spin.add(mesh(new THREE.DodecahedronGeometry(0.17, 0), P('#4a2a1e'), [0, 0, 0], null, [1.2, 0.8, 1]));
        spin.add(mesh(new THREE.DodecahedronGeometry(0.12, 0), G('#ff7a2e'), [0.02, 0.06, 0.02]));
        spin.position.y = 0.5;
        break;
      }
      case 'ingot': {
        spin.add(mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.14, 8), P('#c9a35a')));
        spin.add(mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.03, 8), P('#b0b6c4'), [0, 0.02, 0]));
        spin.add(mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.03, 8), P('#b46a3a'), [0, 0.075, 0]));
        spin.position.y = 0.5;
        break;
      }
      default:
        return null;
    }
    // a small crisp ring of light on the floor under every pickup
    const ring = mesh(new THREE.RingGeometry(0.42, 0.5, 28), G('#ffe998'), [0, 0.03, 0], [-Math.PI / 2, 0, 0]);
    ring.userData.glowTint = true;
    g.add(ring);
    root.add(g);
    return g;
  }

  const boon = createBoonFx({ root: scene });
  boon.warm(2);
  let current = null;
  let currentKey = '';
  let t = 0;
  let age = 0; // since the current reward appeared (s)
  let gone = 0; // since it was taken (s), -1 while it waits
  const outBack = (x) => {
    const u = Math.min(1, Math.max(0, x)) - 1;
    return 1 + 2.7 * u * u * u + 1.7 * u * u;
  };
  return {
    /** Show / animate the pickup for a run reward (or hide it). */
    update(reward, dt) {
      t += dt;
      const model = reward ? pickupModel(reward.kind) : null;
      const key = model ? `${model}:${reward.giver || ''}:${Math.round(reward.x * 20)}:${Math.round(reward.z * 20)}` : '';
      if (key !== currentKey) {
        if (current) current.visible = false;
        current = null;
        currentKey = key;
        if (!model || reward.taken) {
          // a reward already taken when first seen (or none): nothing lands
          boon.hide();
          currentKey = model ? key : '';
        } else {
          if (!models.has(model)) models.set(model, build(model));
          current = models.get(model);
          const colour = pickupColour(reward.kind, reward.giver);
          if (current) {
            current.visible = true;
            current.traverse((o) => {
              if (o.userData.tint) o.material = materials.paint({ color: colour });
              if (o.userData.glowTint) o.material = materials.glow(colour);
            });
          }
          age = 0;
          gone = -1;
          boon.show(reward.x, reward.z, colour, { full: model === 'shrine', reduced: prefersReducedMotion() });
        }
      }
      age += dt;
      if (current && gone < 0 && (reward?.taken || offerOpen())) {
        gone = 0;
        boon.take();
      }
      if (gone >= 0) gone += dt;
      boon.update(dt);
      if (!current) {
        root.visible = boon.active;
        return;
      }
      // the model lands with the beam and shrinks away into the light when taken
      const land = boon.reduced ? 1 : outBack((age - BOON_T.drop) / 0.3);
      const leave = gone < 0 ? 1 : Math.max(0, 1 - gone / 0.22);
      current.scale.setScalar(Math.max(0.0001, land * leave));
      current.visible = leave > 0;
      root.visible = true;
      current.position.set(reward ? reward.x : current.position.x, 0, reward ? reward.z : current.position.z);
      const spin = current.userData.spin;
      spin.rotation.y = t * 1.2;
      spin.position.y = (spin.userData.baseY ??= spin.position.y) + Math.sin(t * 2.2) * 0.06;
      if (!reward || (gone >= 0 && !boon.active && leave <= 0)) {
        current.visible = false;
        current = null;
      }
    },
    /** Debug / screenshots: the effect's state and draw calls. */
    stats: () => boon.stats(),
    dispose() {
      boon.dispose();
      scene.remove(root);
      for (const g of geos) g.dispose();
    },
  };
}
