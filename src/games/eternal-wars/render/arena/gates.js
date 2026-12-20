// The gates of a chamber (WORLD / lead): for each exit, two carved bronze leaves that stay SHUT behind a glowing sealing yantra until
// run.state.doors lists the exit (a door entry with `open: false` stays sealed), then OPEN as an event (timed to the 'run:doors' grind and
// its thud at 1.35 s, gate-fx DOOR):
//   0.00  the seal flares and takes the reward's colour; the leaves strain against the bolt (a rattle); grit sifts from the lintel
//   0.18  the seal shatters into shards and sparks; the lintel medallion ignites with the reward's painted icon; a puff at the seam
//   0.42  the leaves swing inward, heavy, gathering speed; the light beyond grows out of the seam; the ring knockers swing (pendulums
//         driven by the leaves' acceleration, clacking against the bronze)
//   1.35  they slam into the stops (dust rolls out over the threshold), rebound and settle; motes of the reward's light drift out
// Open: a painted veil of light (rising wisps, light leaking round the jambs), a ramp of light spilling onto the floor, the arena light in
// the reward's colour (the plates paint it as a pool), drifting motes; all brighter as the prince comes near. Sealed (in a fight): the
// crimson yantra turns slowly on the seam and in the medallion, so the medallion is never empty.
// The frame itself is static and merged by the arena (kit.gateFrame); this module owns only what moves. An elite crown with no painted icon
// still floats as a 3D emblem. Particles: two pooled THREE.Points for all the gates of the room (gate-fx).
import * as THREE from 'three';
import { createBuilder, kitShapes } from './kit.js';
import { DOOR, createGateParticles, deepOf, doorLeafAngle, rampGeometry, rampMaterial, sealTexture, veilMaterial } from './gate-fx.js';

export const GIVER_COLOR = Object.freeze({ indra: '#cfe6ff', agni: '#ff8a2a', varuna: '#2ec4c4', vishasura: '#a04bff' });
export const REWARD_COLOR = Object.freeze({
  punya: '#9fe07a', gold: '#ffc94a', gems: '#4fe0d0', lotus: '#ff8fb8', soma: '#bfe4ff', forge: '#ff6a2a', crown: '#9aa3b8', ashtadhatu: '#e0c070',
  deva: '#cfe6ff', asura: '#a04bff', blessing: '#ffe7a0', boss: '#ff4a4a', 'next-realm': '#ffe998',
});
const SEAL_COLOR = '#ff4a5c'; // a chamber's seal while it is fought
const SEAL_HELD = '#b08cff'; // a listed exit that stays shut (open: false)

/** The colour of a door's reward (veil + emblem glow). */
export function rewardColor(reward) {
  if (!reward) return '#ffe7a0';
  if (reward.giver && GIVER_COLOR[reward.giver]) return GIVER_COLOR[reward.giver];
  return REWARD_COLOR[reward.kind] || '#ffe7a0';
}

const ICON_ROOT = '/art/eternal-wars/icons';
/** The painted icon a door shows in its emblem medallion (null: the 3D emblem instead). */
export function emblemIcon(reward) {
  if (!reward) return null;
  const k = reward.kind;
  if (reward.giver) return `${ICON_ROOT}/givers/${reward.giver}.webp`;
  if (['punya', 'gold', 'lotus', 'soma', 'ashtadhatu'].includes(k)) return `${ICON_ROOT}/currency/${k}.webp`;
  if (k === 'forge') return `${ICON_ROOT}/weapons/khadga.webp`;
  if (k === 'gems') return `${ICON_ROOT}/slots/cast.webp`;
  return null;
}
const iconTex = new Map();
function iconTexture(url) {
  if (!iconTex.has(url)) {
    const t = new THREE.TextureLoader().load(url);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    iconTex.set(url, t);
  }
  return iconTex.get(url);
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
    case 'crown':
      b.add(S.cyl12, { ...o, sx: 0.85, sy: 0.22, sz: 0.85, color: '#6a6f80' });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        b.add(S.cone4, { ...o, x: Math.cos(a) * 0.38, y: 0.28, z: Math.sin(a) * 0.38, sx: 0.16, sy: 0.4, sz: 0.16, color: '#8a90a2' });
      }
      b.add(S.ball, { ...o, y: 0.0, z: 0.42, s: 0.14, color: '#ff3a4a' });
      break;
    default:
      b.add(S.ball, { ...o, s: 0.5, color });
  }
  const g = b.build();
  emblemCache.set(key, g);
  return g;
}

const leafCache = new Map();
/**
 * One carved bronze leaf (hinge at x = 0, the meeting edge at x = L, front face +z), merged and vertex coloured: a dark slab in a raised
 * frame, three raised panels with lotus bosses, studded rails, iron hinge straps ending in knobs, a bead on the meeting edge and the
 * knocker's boss. The right leaf is the same geometry mirrored.
 */
function leafGeometry(L, H) {
  const key = `${L.toFixed(3)}:${H.toFixed(3)}`;
  if (leafCache.has(key)) return leafCache.get(key);
  const S = kitShapes();
  const b = createBuilder(() => 0.5);
  const dark = '#5c3a1c';
  const bronze = '#a87a36';
  const panel = '#86592a';
  const gold = '#e0b050';
  const iron = '#3a2a2c';
  b.add(S.box, { x: L / 2, y: H / 2, sx: L, sy: H, sz: 0.12, color: dark, jitter: 0.02 });
  // the frame: top and bottom rails, the hinge stile, two middle rails
  const rails = [0.07, H * 0.36, H * 0.68, H - 0.07];
  for (const y of rails) b.add(S.box, { x: L / 2, y, sx: L, sy: y === rails[0] || y === rails[3] ? 0.14 : 0.1, sz: 0.17, color: bronze, jitter: 0.03 });
  b.add(S.box, { x: 0.07, y: H / 2, sx: 0.14, sy: H, sz: 0.17, color: bronze, jitter: 0.03 });
  // three raised panels, each with a lotus boss
  for (let i = 0; i < 3; i++) {
    const y0 = rails[i] + 0.07;
    const y1 = rails[i + 1] - 0.07;
    const cy = (y0 + y1) / 2;
    const cx = L * 0.52;
    b.add(S.box, { x: cx, y: cy, sx: L - 0.36, sy: y1 - y0 - 0.12, sz: 0.15, color: panel, jitter: 0.03 });
    b.add(S.ball, { x: cx, y: cy, z: 0.085, sx: 0.24, sy: 0.24, sz: 0.08, color: gold, ao: false, jitter: 0.02 });
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      b.add(S.ball, { x: cx + Math.cos(a) * 0.16, y: cy + Math.sin(a) * 0.16, z: 0.08, sx: 0.07, sy: 0.13, sz: 0.04, rz: a + Math.PI / 2, color: gold, ao: false, jitter: 0.02 });
    }
  }
  // studs along the rails
  for (const y of rails) for (let k = 0; k < 4; k++) b.add(S.ball, { x: 0.2 + (k / 3) * (L - 0.34), y, z: 0.1, s: 0.075, color: gold, ao: false, jitter: 0.03 });
  // iron hinge straps with a knob at the end
  for (const y of [H * 0.17, H * 0.5, H * 0.83]) {
    b.add(S.box, { x: L * 0.27, y, sx: L * 0.54, sy: 0.085, sz: 0.19, color: iron, jitter: 0.02 });
    b.add(S.ball, { x: L * 0.54, y, z: 0.03, s: 0.13, color: iron, jitter: 0.02 });
  }
  // the bead where the leaves meet, and the knocker's boss (a lion mask, kirtimukha, in brief)
  b.add(S.box, { x: L - 0.03, y: H / 2, sx: 0.06, sy: H, sz: 0.2, color: '#c9973f', jitter: 0.02 });
  b.add(S.ball, { x: L - 0.27, y: H * 0.52, z: 0.1, sx: 0.2, sy: 0.22, sz: 0.1, color: gold, ao: false, jitter: 0.02 });
  b.add(S.torus, { x: L - 0.27, y: H * 0.52, z: 0.11, s: 0.34, color: bronze, ao: false, jitter: 0.02 });
  const g = b.build();
  leafCache.set(key, g);
  return g;
}

// knocker rings: pendulums on the leaves
const RING_R = 0.11; // m: the pendulum length (pivot to the ring's centre)
const G = 9.8;

/**
 * The moving parts of the gates. specs = [{ exitId, x, z (the doors' plane), w, h, disc }]. update(dt, time, doors, player) animates them;
 * lights = the light rig (an open veil lights the floor in front of it); opts.fx = 'full' | 'lite' (the low tier: no light ramp, no
 * knockers, fewer particles).
 */
export function createGates(specs, materials, lights, { fx = 'full', emit = null } = {}) {
  const full = fx !== 'lite';
  const group = new THREE.Group();
  group.name = 'gates';
  const shared = materials.shared || null;
  const particles = createGateParticles(shared, full ? {} : { dust: 90, glow: 120 });
  group.add(particles.group);
  const doorMat = materials.paint({ color: '#ffffff', vertexColors: true, rim: 1.4, ink: 0.55, brush: 0.4, halftone: 0.6 });
  const ringMat = materials.paint({ color: '#e0b050', rim: 1.6, ink: 0.3, brush: 0.2 });
  const ringGeo = new THREE.TorusGeometry(RING_R, 0.024, 6, 14);
  const veilGeo = new THREE.PlaneGeometry(1, 1);
  const discGeo = new THREE.PlaneGeometry(1, 1);
  const seal = sealTexture();
  const owned = []; // materials made here
  const basic = (o) => {
    const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, ...o });
    owned.push(m);
    return m;
  };

  const gates = specs.map((sp, index) => {
    const g = new THREE.Group();
    g.name = `gate:${sp.exitId}`;
    g.userData.gate = { exitId: sp.exitId, w: sp.w, h: sp.h };
    g.position.set(sp.x, 0, sp.z);
    const L = sp.w / 2 - 0.02;
    const H = sp.h - 0.05;
    const leafGeo = leafGeometry(L, H);
    const leaves = [-1, 1].map((side) => {
      const hinge = new THREE.Group();
      hinge.position.set((side * sp.w) / 2, 0, 0);
      const root = new THREE.Group();
      root.scale.x = side < 0 ? 1 : -1; // the right leaf is the mirror of the left
      hinge.add(root);
      root.add(new THREE.Mesh(leafGeo, doorMat));
      let pivot = null;
      if (full) {
        pivot = new THREE.Group();
        pivot.position.set(L - 0.27, H * 0.52 - 0.02, 0.15);
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.y = -RING_R;
        pivot.add(ring);
        root.add(pivot);
      }
      g.add(hinge);
      return { hinge, side, pivot, a: 0, va: 0, th: 0, w: 0, lag: side < 0 ? 0 : 0.05 };
    });
    // the doorway's light and the ramp of light on the floor
    const veilMat = veilMaterial(shared);
    owned.push(veilMat);
    const veil = new THREE.Mesh(veilGeo, veilMat);
    veil.scale.set(sp.w - 0.05, sp.h - 0.05, 1);
    veil.position.set(0, sp.h / 2, -0.45);
    veil.visible = false;
    veil.renderOrder = 2;
    g.add(veil);
    let ramp = null;
    if (full) {
      const rm = rampMaterial(shared);
      owned.push(rm);
      ramp = new THREE.Mesh(rampGeometry(sp.w, sp.h), rm);
      ramp.visible = false;
      ramp.renderOrder = 3;
      g.add(ramp);
    }
    // the seal on the seam
    const sealMesh = new THREE.Mesh(discGeo, basic({ map: seal, blending: THREE.AdditiveBlending, color: SEAL_COLOR, opacity: 0.6 }));
    sealMesh.scale.setScalar(1.25);
    sealMesh.position.set(0, sp.h * 0.55, 0.14);
    sealMesh.renderOrder = 5;
    g.add(sealMesh);
    // the lintel medallion: the seal's glyph while sealed, the reward's painted icon once open, a bloom of the yantra between
    const disc = sp.disc || { y: sp.h + 0.62, r: 0.58 };
    const medalSize = disc.r * 2 * 0.9;
    const glyph = new THREE.Mesh(discGeo, basic({ map: seal, blending: THREE.AdditiveBlending, color: SEAL_COLOR, opacity: 0.5 }));
    const dx = disc.dx || 0;
    glyph.position.set(dx, disc.y, 0.8);
    glyph.scale.setScalar(medalSize * 0.92);
    glyph.renderOrder = 5;
    g.add(glyph);
    const icon = new THREE.Mesh(discGeo, basic({}));
    icon.position.set(dx, disc.y, 0.82);
    icon.scale.setScalar(medalSize);
    icon.visible = false;
    icon.renderOrder = 6;
    g.add(icon);
    const bloom = new THREE.Mesh(discGeo, basic({ map: seal, blending: THREE.AdditiveBlending, opacity: 0 }));
    bloom.position.set(dx, disc.y, 0.84);
    bloom.visible = false;
    bloom.renderOrder = 7;
    g.add(bloom);
    // a 3D emblem for rewards without a painted icon (an elite's crown)
    const emblem = new THREE.Mesh(new THREE.BufferGeometry(), doorMat);
    emblem.visible = false;
    emblem.userData.sharedGeometry = true;
    emblem.position.set(0, sp.h + 1.5, 0.9);
    g.add(emblem);
    group.add(g);
    const light = lights?.add({ x: sp.x, y: 1.3, z: sp.z + 1.4, r: 6, color: '#ffe7a0', intensity: 0 });
    return {
      sp, g, leaves, veil, ramp, sealMesh, glyph, icon, bloom, emblem, light, L, H, disc, medalSize,
      mode: null, t: 0, fired: 0, delay: index * 0.12, flash: 0, near: 0, key: '', iconUrl: null, phase: sp.x * 0.37, closeFrom: 0,
      tint: new THREE.Color('#ffe7a0'), sealCol: new THREE.Color(SEAL_COLOR), siftAcc: 0, moteAcc: 0, breakT: -1,
    };
  });

  // everything here moves or changes per visit: the painted plates leave it live
  group.traverse((o) => {
    if (o.isMesh || o.isPoints) o.userData.dynamic = true;
  });

  const tmpC = new THREE.Color();
  const white = new THREE.Color('#ffffff');
  const dustC = new THREE.Color('#cdb8c4');
  const gritC = new THREE.Color('#ffffff');

  // ------------------------------------------------------------------------------------------------- the moments of an opening
  function onBreak(gt) {
    const { sp } = gt;
    const cx = sp.x;
    const cy = sp.h * 0.55;
    const cz = sp.z + 0.2;
    const nS = full ? 14 : 8;
    for (let i = 0; i < nS; i++) {
      const a = (i / nS) * Math.PI * 2 + Math.random() * 0.4;
      const v = 2.2 + Math.random() * 2.6;
      particles.emit({ glow: true, x: cx + Math.cos(a) * 0.2, y: cy + Math.sin(a) * 0.2, z: cz, vx: Math.cos(a) * v * 0.7, vy: Math.sin(a) * v + 1, vz: 0.6 + Math.random() * 1.4, life: 0.55 + Math.random() * 0.35, size0: 0.22, size1: 0.1, color: gt.tint, alpha: 1, gravity: 7, drag: 1.2, spin: (Math.random() - 0.5) * 14, cell: 2 });
    }
    for (let i = 0; i < (full ? 26 : 12); i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 3 + Math.random() * 4;
      particles.emit({ glow: true, x: cx, y: cy, z: cz, vx: Math.cos(a) * v * 0.6, vy: Math.sin(a) * v, vz: Math.random() * 2, life: 0.3 + Math.random() * 0.35, size0: 0.12, size1: 0.03, color: white, alpha: 0.9, gravity: 4, drag: 2.5, cell: 1 });
    }
    // the latch lets go: a breath of dust at the seam's foot
    for (let i = 0; i < 6; i++) {
      particles.emit({ x: cx + (Math.random() - 0.5) * 0.3, y: 0.3, z: sp.z + 0.25, vx: (Math.random() - 0.5) * 1.4, vy: 0.2 + Math.random() * 0.3, vz: 0.6 + Math.random() * 0.8, life: 0.8 + Math.random() * 0.4, size0: 0.2, size1: 0.55, color: dustC, alpha: 0.45, drag: 2.4, cell: 0 });
    }
    gt.flash = 1;
    gt.breakT = 0;
  }
  function onSlam(gt) {
    const { sp } = gt;
    // the air the leaves pushed rolls out over the threshold
    const n = full ? 14 : 7;
    for (let i = 0; i < n; i++) {
      const x = sp.x + (Math.random() - 0.5) * sp.w;
      particles.emit({ x, y: 0.28 + Math.random() * 0.15, z: sp.z + 0.35, vx: (x - sp.x) * 0.9 + (Math.random() - 0.5) * 0.6, vy: 0.15 + Math.random() * 0.25, vz: 1.2 + Math.random() * 1.3, life: 1 + Math.random() * 0.5, size0: 0.3, size1: 1.0, color: dustC, alpha: 0.42, drag: 1.8, cell: 0 });
    }
    // and the light pours out
    for (let i = 0; i < (full ? 12 : 6); i++) emitMote(gt, 1.4);
    gt.flash = Math.max(gt.flash, 0.55);
  }
  function emitSift(gt) {
    const { sp } = gt;
    particles.emit({ x: sp.x + (Math.random() - 0.5) * sp.w * 0.95, y: sp.h - 0.05, z: sp.z + 0.12 + Math.random() * 0.1, vx: (Math.random() - 0.5) * 0.15, vy: -0.2, vz: 0.05, life: 1.2, size0: 0.035 + Math.random() * 0.04, size1: 0.02, color: gritC, alpha: 0.75, gravity: 3.5, drag: 1.5, cell: 3, spin: (Math.random() - 0.5) * 6, floor: 0.05 });
  }
  function emitPebble(gt) {
    const { sp } = gt;
    particles.emit({ x: sp.x + (Math.random() - 0.5) * sp.w * 0.8, y: sp.h + 0.1, z: sp.z + 0.3, vx: (Math.random() - 0.5) * 0.4, vy: 0.4, vz: 0.4 + Math.random() * 0.4, life: 2, size0: 0.1 + Math.random() * 0.06, size1: 0.1, color: gritC, alpha: 1, gravity: 9.8, drag: 0.1, cell: 3, spin: (Math.random() - 0.5) * 10, floor: 0.05, puff: true });
  }
  function emitMote(gt, boost = 1) {
    const { sp } = gt;
    particles.emit({ glow: true, x: sp.x + (Math.random() - 0.5) * sp.w * 0.85, y: 0.2 + Math.random() * sp.h * 0.75, z: sp.z - 0.3, vx: (Math.random() - 0.5) * 0.3, vy: 0.25 + Math.random() * 0.35, vz: (0.35 + Math.random() * 0.6) * boost, life: 2 + Math.random() * 1.6, size0: 0.05 + Math.random() * 0.05, size1: 0.02, color: gt.tint, alpha: 0.9, drag: 0.4, cell: 1, fadeIn: 0.4 });
  }

  const ease = (u) => u * u * (3 - 2 * u);
  return {
    group,
    gates,
    particles,
    /** doors = run.state.doors (or null); player = { x, z } (or null). */
    update(dt, time, doors, player = null) {
      dt = Math.min(dt, 0.1);
      for (const gt of gates) {
        const d = (doors || []).find((x) => x.exitId === gt.sp.exitId) || null;
        const want = doorOpen(doors, gt.sp.exitId);
        // the mode machine: sealed -> opening -> open (-> closing -> sealed); a room that starts open starts open
        if (gt.mode === null) gt.mode = want ? 'open' : 'sealed';
        if (want && (gt.mode === 'sealed' || gt.mode === 'closing')) {
          gt.mode = 'opening';
          gt.t = -gt.delay;
          gt.fired = 0;
          gt.siftAcc = 0;
        } else if (!want && (gt.mode === 'open' || gt.mode === 'opening')) {
          gt.mode = 'closing';
          gt.t = 0;
          gt.closeFrom = gt.leaves[0].a;
        }
        gt.t += dt;

        // reward look
        const color = d ? rewardColor(d.reward) : '#ffe7a0';
        const kind = emblemKind(d?.reward);
        const key = `${kind}:${color}`;
        if (key !== gt.key) {
          gt.key = key;
          gt.tint.set(color);
          if (kind) gt.emblem.geometry = emblemGeometry(kind, color);
          gt.veil.material.uniforms.uTint.value.set(color);
          deepOf(gt.veil.material.uniforms.uTint.value, gt.veil.material.uniforms.uDeep.value);
          if (gt.ramp) gt.ramp.material.uniforms.uTint.value.set(color);
          if (gt.light) gt.light.col.set(color);
        }
        const iconUrl = emblemIcon(d?.reward);
        if (iconUrl !== gt.iconUrl) {
          gt.iconUrl = iconUrl;
          if (iconUrl) {
            gt.icon.material.map = iconTexture(iconUrl);
            gt.icon.material.needsUpdate = true;
          }
        }

        // the leaves
        const t = gt.t;
        for (const lf of gt.leaves) {
          let a;
          if (gt.mode === 'opening') a = doorLeafAngle(t - lf.lag);
          else if (gt.mode === 'open') a = DOOR.open;
          else if (gt.mode === 'closing') a = gt.closeFrom * (1 - ease(Math.min(1, t / 0.8)));
          else a = 0;
          const va = (a - lf.a) / Math.max(dt, 1e-3);
          const acc = Math.max(-240, Math.min(240, (va - lf.va) / Math.max(dt, 1e-3)));
          lf.a = a;
          lf.va = va;
          lf.hinge.rotation.y = lf.side < 0 ? a : -a; // inward, away from the camera
          // the knocker: a pendulum hanging against the leaf, thrown out by the leaf's acceleration, clacking back
          if (lf.pivot) {
            const r = gt.L - 0.27;
            const h = dt / 4;
            for (let k = 0; k < 4; k++) {
              const ax = (-G / RING_R) * Math.sin(lf.th) + ((r * acc) / RING_R) * Math.cos(lf.th) - 3 * lf.w;
              lf.w += ax * h;
              lf.th += lf.w * h;
              if (lf.th < 0) {
                lf.th = 0;
                if (lf.w < 0) lf.w = -lf.w * 0.35;
              }
              if (lf.th > 1.3) {
                lf.th = 1.3;
                lf.w = Math.min(0, lf.w);
              }
            }
            lf.pivot.rotation.x = -lf.th;
          }
        }

        // the moments of the opening (once each)
        if (gt.mode === 'opening') {
          if (t >= 0.18 && !(gt.fired & 1)) {
            gt.fired |= 1;
            onBreak(gt);
          }
          if (t >= DOOR.slam && !(gt.fired & 2)) {
            gt.fired |= 2;
            onSlam(gt);
          }
          for (const [bit, at] of [[4, 0.22], [8, 0.33], [16, 0.5], [32, 0.71]]) {
            if (t >= at && !(gt.fired & bit) && (full || bit < 16)) {
              gt.fired |= bit;
              emitPebble(gt);
            }
          }
          if (t > 0.05 && t < 1.5) {
            gt.siftAcc += dt * (full ? 34 : 16);
            while (gt.siftAcc >= 1) {
              gt.siftAcc -= 1;
              emitSift(gt);
            }
          }
          if (t > 2.6) gt.mode = 'open';
        } else if (gt.mode === 'closing' && t > 0.8) gt.mode = 'sealed';

        // how open the light is: it grows as the leaves part
        const openK = gt.mode === 'open' ? 1 : gt.mode === 'sealed' ? 0 : Math.min(1, gt.leaves[0].a / 1.1);
        // the prince nearby: brighter
        let nearT = 0;
        if (player && openK > 0) {
          const dz = player.z - (gt.sp.z + 0.8);
          const dx = player.x - gt.sp.x;
          const dd = Math.hypot(dx, dz);
          nearT = dd < 1.5 ? 1 : dd > 4.5 ? 0 : 1 - (dd - 1.5) / 3;
        }
        gt.near += (nearT - gt.near) * Math.min(1, dt * 4);
        gt.flash = Math.max(0, gt.flash - dt * 2.2);

        // the seal on the seam: turning slowly while sealed; flaring into the reward's colour, then gone
        const sealed = gt.mode === 'sealed' || gt.mode === 'closing';
        const sealTarget = d && d.open === false ? SEAL_HELD : SEAL_COLOR;
        if (sealed) {
          gt.sealCol.set(sealTarget);
          gt.sealMesh.visible = gt.mode === 'sealed';
          gt.sealMesh.material.opacity = 0.5 + 0.12 * Math.sin(time * 1.7 + gt.phase);
          gt.sealMesh.scale.setScalar(1.25);
        } else if (gt.mode === 'opening' && t < 0.18) {
          const u = Math.max(0, t) / 0.18;
          gt.sealCol.set(sealTarget).lerp(gt.tint, u);
          gt.sealMesh.visible = true;
          gt.sealMesh.material.opacity = 0.6 + 0.4 * u;
          gt.sealMesh.scale.setScalar(1.25 * (1 + 0.3 * u * u) + Math.sin(t * 60) * 0.02);
        } else gt.sealMesh.visible = false;
        gt.sealMesh.material.color.copy(gt.sealCol).multiplyScalar(1.6);
        gt.sealMesh.rotation.z = time * 0.12 + gt.phase;

        // the medallion: the glyph while sealed, the icon once the seal breaks (popping in), the yantra blooming outward
        const showIcon = !!gt.iconUrl && (gt.mode === 'open' || (gt.mode === 'opening' && t >= 0.18));
        gt.icon.visible = showIcon;
        gt.glyph.visible = !showIcon && !(gt.iconUrl === null && kind && !sealed);
        gt.glyph.material.color.copy(gt.sealCol).multiplyScalar(1.3);
        gt.glyph.material.opacity = 0.45 + 0.15 * Math.sin(time * 1.7 + gt.phase + 1);
        gt.glyph.rotation.z = -time * 0.2 - gt.phase;
        if (gt.breakT >= 0) gt.breakT += dt;
        if (showIcon) {
          const bt = gt.breakT;
          let s = 1;
          if (bt >= 0 && bt < 0.12) s = 0.4 + (1.25 - 0.4) * (bt / 0.12);
          else if (bt >= 0.12 && bt < 1.2) s = 1 + 0.25 * Math.exp(-(bt - 0.12) * 9) * Math.cos((bt - 0.12) * 20);
          const breathe = gt.mode === 'open' ? 1 + Math.sin(time * 2.4 + gt.phase) * 0.035 : 1;
          gt.icon.scale.setScalar(gt.medalSize * s * breathe);
          gt.icon.material.color.setScalar(1 + gt.flash * 0.6 + gt.near * 0.15);
        }
        const bt = gt.breakT;
        gt.bloom.visible = bt >= 0 && bt < 0.6;
        if (gt.bloom.visible) {
          const u = bt / 0.6;
          gt.bloom.scale.setScalar(gt.medalSize * (0.9 + 2.2 * Math.sqrt(u)));
          gt.bloom.material.opacity = (1 - u) * (1 - u);
          gt.bloom.material.color.copy(gt.tint).multiplyScalar(1.8);
          gt.bloom.rotation.z = u * 1.2;
        }
        gt.emblem.visible = !!kind && !gt.iconUrl && !sealed;
        if (gt.emblem.visible) {
          gt.emblem.position.y = gt.sp.h + 1.45 + Math.sin(time * 1.7 + gt.phase) * 0.12;
          gt.emblem.rotation.y = time * 1.2;
          gt.emblem.scale.setScalar(0.95 + Math.sin(time * 2.3 + gt.phase) * 0.04);
        }

        // the light beyond, the ramp, the floor light, the motes
        gt.veil.visible = openK > 0.01;
        const vu = gt.veil.material.uniforms;
        vu.uOpen.value = openK;
        vu.uNear.value = gt.near;
        vu.uFlash.value = gt.flash * 0.35;
        if (gt.ramp) {
          gt.ramp.visible = openK > 0.05;
          const ru = gt.ramp.material.uniforms;
          ru.uOpen.value = openK * openK;
          ru.uNear.value = gt.near;
          ru.uFlash.value = gt.flash * 0.4;
        }
        if (gt.light) {
          const breathe = 1 + Math.sin(time * 1.9 + gt.phase) * 0.08;
          gt.light.intensity = openK * 0.95 * breathe * (1 + gt.near * 0.4) + gt.flash * 1.6;
        }
        if (openK > 0.4) {
          gt.moteAcc += dt * (full ? 6 : 3) * (1 + gt.near * 1.5);
          while (gt.moteAcc >= 1) {
            gt.moteAcc -= 1;
            emitMote(gt);
          }
        }
      }
      particles.update(dt);
    },
    dispose() {
      ringGeo.dispose();
      veilGeo.dispose();
      discGeo.dispose();
      for (const gt of gates) gt.ramp?.geometry.dispose();
      for (const m of owned) m.dispose();
      particles.dispose();
    },
  };
}
