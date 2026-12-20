// The gates of a chamber (WORLD agent): for each exit, two bronze door leaves that stay SHUT until run.state.doors lists the exit (a door
// entry with `open: false` stays shut too), then swing inward to show a shimmering veil in the reward's colour, and a reward emblem floating
// above the gate (concept art 11): a blessing orb in the giver's colour (Indra blue-white, Agni orange, Varuna teal, Vishasura violet),
// a Punya lotus seed, a gold coin, a lotus, a Soma cup, a forge ember, an iron crown (elite), Ashtadhatu (an ingot of eight metals).
// The frame itself is static and merged by the arena (kit.gateFrame); this module owns only what moves (3 draw calls a gate + 1 emblem).
import * as THREE from 'three';
import { createBuilder, kitShapes } from './kit.js';

export const GIVER_COLOR = Object.freeze({ indra: '#cfe6ff', agni: '#ff8a2a', varuna: '#2ec4c4', vishasura: '#a04bff' });
export const REWARD_COLOR = Object.freeze({
  punya: '#9fe07a', gold: '#ffc94a', gems: '#4fe0d0', lotus: '#ff8fb8', soma: '#bfe4ff', forge: '#ff6a2a', crown: '#9aa3b8', ashtadhatu: '#e0c070',
  deva: '#cfe6ff', asura: '#a04bff', blessing: '#ffe7a0', boss: '#ff4a4a', 'next-realm': '#ffe998',
});

/** The colour of a door's reward (veil + emblem glow). */
export function rewardColor(reward) {
  if (!reward) return '#ffe7a0';
  if (reward.giver && GIVER_COLOR[reward.giver]) return GIVER_COLOR[reward.giver];
  return REWARD_COLOR[reward.kind] || '#ffe7a0';
}

/** Which emblem shape a reward shows. */
export function emblemKind(reward) {
  if (!reward) return null;
  const k = reward.kind;
  if (reward.giver || k === 'deva' || k === 'asura' || k === 'blessing') return 'orb';
  if (k === 'elite' || k === 'crown') return 'crown';
  if (k === 'gems') return 'gems';
  if (['punya', 'gold', 'lotus', 'soma', 'forge', 'ashtadhatu'].includes(k)) return k;
  return null; // boss, next-realm: no emblem in slice 1
}

/** Is an exit open according to the run's doors list? A listed door is open unless it says `open: false`. */
export function doorOpen(doors, exitId) {
  const d = (doors || []).find((x) => x.exitId === exitId);
  return !!d && d.open !== false;
}

const emblemCache = new Map();
/** One merged, vertex-coloured emblem geometry per shape (unit size ~1 m), cached for the page. */
function emblemGeometry(kind, color) {
  const key = `${kind}:${color}`;
  if (emblemCache.has(key)) return emblemCache.get(key);
  const S = kitShapes();
  const b = createBuilder(() => 0.5);
  const o = { ao: false, jitter: 0 };
  const gold = '#f2c55a';
  switch (kind) {
    case 'orb':
      b.add(S.ball, { ...o, s: 0.62, color });
      b.add(S.torus, { ...o, s: 0.95, rx: Math.PI / 2.4, color: gold });
      b.add(S.torus, { ...o, s: 0.82, ry: Math.PI / 2, rx: 0.3, color: gold });
      break;
    case 'punya': // a lotus seed pod
      b.add(S.flare12, { ...o, sy: 0.4, sx: 0.7, sz: 0.7, color: '#8fb85a' });
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        b.add(S.ball, { ...o, x: Math.cos(a) * 0.22, y: 0.2, z: Math.sin(a) * 0.22, s: 0.13, color: '#e8d87a' });
      }
      b.add(S.ball, { ...o, y: 0.2, s: 0.14, color: '#e8d87a' });
      break;
    case 'gold':
      b.add(S.cyl12, { ...o, sx: 0.9, sy: 0.12, sz: 0.9, rx: Math.PI / 2, color: gold });
      b.add(S.cyl12, { ...o, sx: 0.62, sy: 0.14, sz: 0.62, rx: Math.PI / 2, color: '#ffe08a' });
      break;
    case 'gems':
      for (const [x, y, s, c] of [[0, 0.1, 0.55, '#4fe0d0'], [-0.3, -0.1, 0.38, '#ff4f8a'], [0.32, -0.12, 0.4, '#8f6bff']]) b.add(S.gem, { ...o, x, y, sx: s * 0.7, sy: s * 1.3, sz: s * 0.7, color: c });
      break;
    case 'lotus':
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        b.add(S.ball, { ...o, x: Math.cos(a) * 0.3, y: 0.08, z: Math.sin(a) * 0.3, sx: 0.22, sy: 0.12, sz: 0.5, ry: -a + Math.PI / 2, rx: -0.6, color: '#ff8fb8' });
      }
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        b.add(S.ball, { ...o, x: Math.cos(a) * 0.15, y: 0.2, z: Math.sin(a) * 0.15, sx: 0.16, sy: 0.12, sz: 0.36, ry: -a + Math.PI / 2, rx: -1.0, color: '#ffc2d8' });
      }
      b.add(S.ball, { ...o, y: 0.16, s: 0.2, color: gold });
      break;
    case 'soma': // a goblet with the pale blue drink
      b.add(S.cyl8, { ...o, y: -0.4, sx: 0.5, sy: 0.06, sz: 0.5, color: '#d8d8e8' });
      b.add(S.cyl8, { ...o, y: -0.2, sx: 0.1, sy: 0.4, sz: 0.1, color: '#d8d8e8' });
      b.add(S.bowl, { ...o, y: -0.02, s: 0.9, color: gold });
      b.add(S.cyl12, { ...o, y: 0.3, sx: 0.7, sy: 0.04, sz: 0.7, color: '#bfe4ff' });
      break;
    case 'forge': // an ember in an iron cradle
      b.add(S.gem, { ...o, sx: 0.55, sy: 0.75, sz: 0.55, color: '#ff6a2a' });
      b.add(S.torus, { ...o, y: -0.18, rx: Math.PI / 2, s: 0.7, color: '#4a4048' });
      for (let i = 0; i < 4; i++) b.add(S.box, { ...o, x: Math.cos(i * 1.57) * 0.3, y: -0.05, z: Math.sin(i * 1.57) * 0.3, sx: 0.06, sy: 0.4, sz: 0.06, color: '#4a4048' });
      break;
    case 'crown':
      b.add(S.cyl12, { ...o, sx: 0.85, sy: 0.22, sz: 0.85, color: '#6a6f80' });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        b.add(S.cone4, { ...o, x: Math.cos(a) * 0.38, y: 0.28, z: Math.sin(a) * 0.38, sx: 0.16, sy: 0.4, sz: 0.16, color: '#8a90a2' });
      }
      b.add(S.ball, { ...o, y: 0.0, z: 0.42, s: 0.14, color: '#ff3a4a' });
      break;
    case 'ashtadhatu':
      ['#e0c070', '#c0c0d0', '#b87333', '#8a8a96'].forEach((c, i) => b.add(S.box, { ...o, x: (i % 2) * 0.36 - 0.18, y: Math.floor(i / 2) * 0.22 - 0.1, sx: 0.34, sy: 0.2, sz: 0.5, color: c }));
      break;
    default:
      b.add(S.ball, { ...o, s: 0.5, color });
  }
  const g = b.build();
  emblemCache.set(key, g);
  return g;
}

/**
 * The moving parts of the gates. specs = [{ exitId, x, z (the doors' plane), w, h }]. update(dt, time, doors) animates them.
 * lights = the light rig: an open veil lights the floor in front of it.
 */
export function createGates(specs, materials, lights) {
  const group = new THREE.Group();
  group.name = 'gates';
  const S = kitShapes();
  const leafGeo = new THREE.BoxGeometry(1, 1, 1);
  const veilGeo = new THREE.PlaneGeometry(1, 1);
  const doorMat = materials.paint({ color: '#a87a36', rim: 1.3, ink: 0.4, brush: 0.4 });
  const studMat = doorMat;
  const gates = specs.map((sp) => {
    const g = new THREE.Group();
    g.position.set(sp.x, 0, sp.z);
    const leaves = [-1, 1].map((side) => {
      const hinge = new THREE.Group();
      hinge.position.set((side * sp.w) / 2, 0, 0);
      const leaf = new THREE.Mesh(leafGeo, doorMat);
      leaf.scale.set(sp.w / 2 - 0.02, sp.h - 0.05, 0.14);
      leaf.position.set((-side * sp.w) / 4, sp.h / 2, 0);
      hinge.add(leaf);
      // studs: a lotus boss on each leaf
      const stud = new THREE.Mesh(S.ball, studMat);
      stud.scale.set(0.35, 0.35, 0.12);
      stud.position.set((-side * sp.w) / 4, sp.h * 0.55, 0.09);
      hinge.add(stud);
      g.add(hinge);
      return { hinge, side };
    });
    const veil = new THREE.Mesh(veilGeo, materials.veilRaw('#ffe7a0'));
    veil.material.uniforms.uOpen.value = 0;
    veil.scale.set(sp.w - 0.05, sp.h - 0.05, 1);
    veil.position.set(0, sp.h / 2, -0.25);
    veil.visible = false;
    g.add(veil);
    const emblem = new THREE.Mesh(new THREE.BufferGeometry(), null);
    emblem.visible = false;
    emblem.userData.sharedGeometry = true;
    emblem.position.set(0, sp.h + 1.5, 0.9);
    g.add(emblem);
    group.add(g);
    const light = lights?.add({ x: sp.x, y: 1.2, z: sp.z + 1.2, r: 5, color: '#ffe7a0', intensity: 0 });
    return { sp, g, leaves, veil, emblem, light, open: 0, key: '', phase: sp.x * 0.37 };
  });

  // everything here moves or changes per visit: the painted plates leave it live
  group.traverse((o) => {
    if (o.isMesh) o.userData.dynamic = true;
  });
  return {
    group,
    gates,
    /** doors = run.state.doors (or null). */
    update(dt, time, doors) {
      for (const gt of gates) {
        const d = (doors || []).find((x) => x.exitId === gt.sp.exitId) || null;
        const want = doorOpen(doors, gt.sp.exitId) ? 1 : 0;
        gt.open += (want - gt.open) * Math.min(1, dt * 2.2);
        if (Math.abs(want - gt.open) < 0.002) gt.open = want;
        const a = gt.open * 1.75;
        for (const l of gt.leaves) l.hinge.rotation.y = l.side < 0 ? a : -a; // both leaves swing inward, away from the camera
        // reward look
        const kind = emblemKind(d?.reward);
        const color = rewardColor(d?.reward);
        const key = `${kind}:${color}`;
        if (key !== gt.key) {
          gt.key = key;
          if (kind) {
            gt.emblem.geometry = emblemGeometry(kind, color);
            // a gentle self-light, not a halo: the emissive is the reward colour at a third
            gt.emblem.material = materials.paint({ color: '#ffffff', vertexColors: true, emissive: dim(color, 0.32), rim: 1.6, ink: 0.2, halftone: 0.4, brush: 0.1 });
          }
          gt.veil.material.uniforms.uTint.value.set(color);
          if (gt.light) gt.light.col.set(color);
        }
        gt.emblem.visible = !!kind;
        if (kind) {
          gt.emblem.position.y = gt.sp.h + 1.45 + Math.sin(time * 1.7 + gt.phase) * 0.12;
          gt.emblem.rotation.y = kind === 'gold' || kind === 'crown' ? time * 1.2 : Math.sin(time * 0.8 + gt.phase) * 0.5;
          const s = 0.95 + Math.sin(time * 2.3 + gt.phase) * 0.04;
          gt.emblem.scale.setScalar(s);
        }
        gt.veil.visible = gt.open > 0.01;
        gt.veil.material.uniforms.uOpen.value = gt.open;
        if (gt.light) gt.light.intensity = gt.open * 0.9;
      }
    },
    dispose() {
      leafGeo.dispose();
      veilGeo.dispose();
      for (const gt of gates) materials.release(gt.veil.material);
    },
  };
}

const dim = (hex, k) => {
  const c = new THREE.Color(hex);
  return '#' + c.multiplyScalar(k).getHexString();
};
