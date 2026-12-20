// The set-piece kit (WORLD agent): a builder that merges every static piece of a room into ONE geometry with vertex colours (one draw call
// for the stone of a whole chamber), and the pieces themselves (pillars, ruins, serpent statues, braziers, parapets, gate frames...).
// Each piece takes the builder and a place; colours are sRGB hex (stored linear); the ground ambient occlusion is baked into the colours.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pointsAlong } from './geometry.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();

/** Base shapes, made once per page and cloned into the builders. */
const SH = {};
function shapes() {
  if (SH.box) return SH;
  SH.box = new THREE.BoxGeometry(1, 1, 1);
  SH.cyl6 = new THREE.CylinderGeometry(0.5, 0.5, 1, 6);
  SH.cyl8 = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  SH.cyl12 = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  SH.taper12 = new THREE.CylinderGeometry(0.44, 0.5, 1, 12);
  SH.flare12 = new THREE.CylinderGeometry(0.62, 0.42, 1, 12);
  SH.cone8 = new THREE.ConeGeometry(0.5, 1, 8);
  SH.cone4 = new THREE.ConeGeometry(0.5, 1, 4);
  SH.ball = new THREE.IcosahedronGeometry(0.5, 1);
  SH.dome = new THREE.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  SH.torus = new THREE.TorusGeometry(0.5, 0.14, 6, 16);
  SH.gem = new THREE.OctahedronGeometry(0.5, 0);
  // a kalasha (temple pot finial): a lathe of a bulb with a neck and a lip
  const k = [[0, 0], [0.32, 0.02], [0.46, 0.22], [0.42, 0.42], [0.2, 0.55], [0.18, 0.62], [0.3, 0.68], [0.12, 0.78], [0.04, 0.98], [0, 1]];
  SH.kalasha = new THREE.LatheGeometry(k.map(([x, y]) => new THREE.Vector2(x, y)), 10);
  // a bowl (brazier, lamp)
  const b = [[0, 0], [0.16, 0], [0.2, 0.08], [0.42, 0.3], [0.5, 0.42], [0.46, 0.46], [0.36, 0.36], [0, 0.34]];
  SH.bowl = new THREE.LatheGeometry(b.map(([x, y]) => new THREE.Vector2(x, y)), 12);
  // a flame: a teardrop of unit height (uv.y 0 at the base, 1 at the tip)
  const f = [[0, 0], [0.32, 0.12], [0.42, 0.3], [0.32, 0.55], [0.14, 0.82], [0, 1]];
  SH.flame = new THREE.LatheGeometry(f.map(([x, y]) => new THREE.Vector2(x, y)), 7);
  for (const g of Object.values(SH)) if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  // which uv edges are inked (paint option edges): every face border of a box, the rims of the round shapes, nothing on the rest
  SH.box.userData.edge = 'uv';
  for (const k of ['cyl6', 'cyl8', 'cyl12', 'taper12', 'flare12', 'cone8', 'cone4']) SH[k].userData.edge = 'v';
  return SH;
}
export const kitShapes = () => shapes();

/**
 * A merge builder. b.add(geo, { x, y, z, rx, ry, rz, s | sx, sy, sz, color, jitter, ao, parent }) clones `geo`, places it, paints its vertices
 * (colour x a per-piece jitter x the ground occlusion) and keeps it; b.build() -> one BufferGeometry (position, normal, color) or null.
 * `parent` = a THREE.Matrix4 that places a whole composite piece. ao = false (no darkening) or the ground height (default 0).
 */
export function createBuilder(rnd = Math.random) {
  shapes();
  const parts = [];
  let verts = 0;
  const api = {
    get count() {
      return parts.length;
    },
    get vertices() {
      return verts;
    },
    add(geo, o = {}) {
      const g = geo.clone();
      const mode = o.edge || geo.userData?.edge || 'none';
      const uvA = g.attributes.uv;
      const ea = new Float32Array(g.attributes.position.count * 2).fill(0.5);
      if (uvA && mode !== 'none') {
        for (let i = 0; i < uvA.count; i++) {
          if (mode === 'uv') ea[i * 2] = uvA.getX(i);
          ea[i * 2 + 1] = uvA.getY(i);
        }
      }
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      g.setAttribute('edge', new THREE.BufferAttribute(ea, 2));
      _e.set(o.rx || 0, o.ry || 0, o.rz || 0);
      _q.setFromEuler(_e);
      _s.set(o.sx ?? o.s ?? 1, o.sy ?? o.s ?? 1, o.sz ?? o.s ?? 1);
      _p.set(o.x || 0, o.y || 0, o.z || 0);
      _m.compose(_p, _q, _s);
      if (o.parent) _m.premultiply(o.parent);
      g.applyMatrix4(_m);
      _c.set(o.color || '#8a7a8a');
      const j = 1 + (rnd() - 0.5) * 2 * (o.jitter ?? 0.07);
      const ao = o.ao === false ? null : o.ao ?? 0;
      const pos = g.attributes.position;
      const arr = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        let k = j;
        if (ao !== null) {
          const h = pos.getY(i) - ao;
          k *= h <= 0 ? 0.5 : h >= 1.4 ? 1 : 0.5 + 0.5 * (h / 1.4) * (2 - h / 1.4);
        }
        arr[i * 3] = _c.r * k;
        arr[i * 3 + 1] = _c.g * k;
        arr[i * 3 + 2] = _c.b * k;
      }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      parts.push(g);
      verts += pos.count;
      return api;
    },
    build() {
      if (!parts.length) return null;
      const merged = mergeGeometries(parts, false);
      for (const p of parts) p.dispose();
      parts.length = 0;
      merged.computeBoundingSphere();
      return merged;
    },
  };
  return api;
}

/** A placement matrix: position, a turn about y and a uniform scale. */
export function place(x, y, z, ry = 0, s = 1) {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(s, s, s));
}

// ------------------------------------------------------------------------------------------------ palette of the stone and the metals
export const STONE = {
  paataala: { a: '#6a4a6c', b: '#5c4066', c: '#795a7a', dark: '#2e1c36', trim: '#c99a58', cloth: '#a8243e', bronze: '#b8893f' },
  hall: { a: '#2c2538', b: '#241e2e', c: '#352c44', dark: '#16121e', trim: '#d4a347', cloth: '#9a1f3a', bronze: '#c9963f' },
};
const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length) % arr.length];

// ------------------------------------------------------------------------------------------------ pieces

/** A carved pillar: plinth, tapered shaft with brass bands, a flared capital and an abacus. Smooth parts also go to `hull` (ink outlines). */
export function pillar(b, x, z, { h = 4.2, r = 0.45, pal = STONE.paataala, rnd = Math.random, ry = 0, hull = null, y = 0 } = {}) {
  const S = shapes();
  const P = place(x, y, z, ry);
  const stone = pick(rnd, [pal.a, pal.b, pal.c]);
  b.add(S.box, { parent: P, y: 0.18, sx: r * 3, sy: 0.36, sz: r * 3, color: pal.dark });
  b.add(S.box, { parent: P, y: 0.46, sx: r * 2.5, sy: 0.22, sz: r * 2.5, color: stone });
  const shaftH = h - 1.25;
  b.add(S.taper12, { parent: P, y: 0.57 + shaftH / 2, sx: r * 1.8, sy: shaftH, sz: r * 1.8, color: stone });
  hull?.add(S.taper12, { parent: P, y: 0.57 + shaftH / 2, sx: r * 1.8, sy: shaftH, sz: r * 1.8, ao: false });
  for (const t of [0.12, 0.55, 0.92]) b.add(S.cyl12, { parent: P, y: 0.57 + shaftH * t, sx: r * 2.0, sy: 0.12, sz: r * 2.0, color: pal.trim, jitter: 0.03 });
  b.add(S.flare12, { parent: P, y: h - 0.52, sx: r * 2.1, sy: 0.32, sz: r * 2.1, color: stone });
  b.add(S.box, { parent: P, y: h - 0.2, sx: r * 2.9, sy: 0.34, sz: r * 2.9, color: pal.dark });
  b.add(S.box, { parent: P, y: h - 0.02, sx: r * 2.6, sy: 0.06, sz: r * 2.6, color: pal.trim, jitter: 0.03 });
}

/** A broken pillar: the base, a jagged stump, a fallen drum and rubble around it. */
export function brokenPillar(b, x, z, { h = 2.2, r = 0.5, pal = STONE.paataala, rnd = Math.random, hull = null } = {}) {
  const S = shapes();
  const P = place(x, 0, z, rnd() * Math.PI);
  const stone = pick(rnd, [pal.a, pal.b, pal.c]);
  b.add(S.box, { parent: P, y: 0.2, sx: r * 3, sy: 0.4, sz: r * 3, color: pal.dark });
  const sh = h * (0.7 + rnd() * 0.3);
  b.add(S.taper12, { parent: P, y: 0.4 + sh / 2, sx: r * 1.9, sy: sh, sz: r * 1.9, color: stone });
  hull?.add(S.taper12, { parent: P, y: 0.4 + sh / 2, sx: r * 1.9, sy: sh, sz: r * 1.9, ao: false });
  b.add(S.cyl12, { parent: P, y: 0.4 + sh * 0.3, sx: r * 2.05, sy: 0.12, sz: r * 2.05, color: pal.trim, jitter: 0.03 });
  // the jagged top: two tilted wedges
  b.add(S.cone4, { parent: P, x: r * 0.3, y: 0.4 + sh + 0.12, sx: r * 1.3, sy: 0.5, sz: r * 1.1, rz: 0.4, ry: 0.5, color: stone });
  b.add(S.box, { parent: P, x: -r * 0.3, y: 0.4 + sh + 0.05, sx: r * 0.9, sy: 0.3, sz: r * 1.2, rz: -0.35, color: stone });
  rubble(b, x, z, { n: 6, spread: r * 3.2, pal, rnd });
}

/** A pillar lying on the floor where it fell, with its broken base. */
export function toppledPillar(b, x, z, { len = 3.6, r = 0.45, pal = STONE.paataala, rnd = Math.random, ry = rnd() * Math.PI } = {}) {
  const S = shapes();
  const P = place(x, 0, z, ry);
  const stone = pick(rnd, [pal.a, pal.b, pal.c]);
  b.add(S.taper12, { parent: P, y: r * 0.9, rz: Math.PI / 2, sx: r * 1.8, sy: len, sz: r * 1.8, color: stone });
  b.add(S.cyl12, { parent: P, x: len * 0.2, y: r * 0.9, rz: Math.PI / 2, sx: r * 2.0, sy: 0.12, sz: r * 2.0, color: pal.trim, jitter: 0.03 });
  b.add(S.flare12, { parent: P, x: len / 2 + 0.15, y: r * 0.95, rz: -Math.PI / 2, sx: r * 2.1, sy: 0.32, sz: r * 2.1, color: stone });
  rubble(b, x, z, { n: 5, spread: len * 0.6, pal, rnd });
}

/** Scattered stone blocks. */
export function rubble(b, x, z, { n = 6, spread = 1.5, pal = STONE.paataala, rnd = Math.random, size = 0.35 } = {}) {
  const S = shapes();
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const d = spread * (0.35 + rnd() * 0.65);
    const s = size * (0.5 + rnd());
    b.add(S.box, { x: x + Math.cos(a) * d, y: s * 0.35, z: z + Math.sin(a) * d, sx: s * (1 + rnd()), sy: s * 0.8, sz: s, ry: rnd() * 3, rx: (rnd() - 0.5) * 0.4, rz: (rnd() - 0.5) * 0.4, color: pick(rnd, [pal.a, pal.b, pal.dark]) });
  }
}

/** A cobra statue on a pedestal (gold-bronze), facing +z by default. */
export function serpent(b, x, z, { ry = 0, s = 1, pal = STONE.paataala, rnd = Math.random, hull = null, metal = null } = {}) {
  const S = shapes();
  const P = place(x, 0, z, ry, s);
  const gold = metal || pal.bronze;
  b.add(S.box, { parent: P, y: 0.4, sx: 1.5, sy: 0.8, sz: 1.5, color: pal.dark });
  b.add(S.box, { parent: P, y: 0.84, sx: 1.6, sy: 0.12, sz: 1.6, color: pal.trim, jitter: 0.03 });
  for (let i = 0; i < 3; i++) b.add(S.torus, { parent: P, y: 1.02 + i * 0.2, rx: Math.PI / 2, s: 1.1 - i * 0.22, color: gold, jitter: 0.05 });
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0.1, 1.5, 0), new THREE.Vector3(-0.05, 2.1, -0.05), new THREE.Vector3(0.0, 2.7, 0.08), new THREE.Vector3(0, 3.3, 0.3)]);
  const body = new THREE.TubeGeometry(curve, 10, 0.2, 7, false);
  b.add(body, { parent: P, color: gold, jitter: 0.04 });
  hull?.add(body, { parent: P, ao: false });
  body.dispose();
  // the hood, flattened and tipped forward, and the head
  b.add(S.ball, { parent: P, y: 2.85, z: 0.1, sx: 1.35, sy: 1.25, sz: 0.32, rx: -0.2, color: gold, jitter: 0.03 });
  b.add(S.ball, { parent: P, y: 2.85, z: 0.2, sx: 0.8, sy: 0.85, sz: 0.2, rx: -0.2, color: pal.trim, jitter: 0.03 });
  for (const k of [-1, 1]) b.add(S.ball, { parent: P, x: k * 0.32, y: 2.95, z: 0.28, s: 0.12, color: '#2a1a1a', ao: false }); // the eye spots of the hood
  b.add(S.ball, { parent: P, y: 3.42, z: 0.36, sx: 0.4, sy: 0.26, sz: 0.55, color: gold });
  b.add(S.cone4, { parent: P, y: 3.36, z: 0.7, rx: Math.PI / 2, sx: 0.08, sy: 0.25, sz: 0.04, color: '#c0303a', ao: false }); // the forked tongue
}

/** A brazier on a stand. Returns the flame's world position (the caller adds the flame instance and the light). */
export function brazier(b, x, z, { s = 1, pal = STONE.paataala, tall = 1 } = {}) {
  const S = shapes();
  const P = place(x, 0, z, 0, s);
  b.add(S.box, { parent: P, y: 0.12, sx: 0.8, sy: 0.24, sz: 0.8, color: pal.dark });
  b.add(S.cyl8, { parent: P, y: 0.24 + (0.75 * tall) / 2, sx: 0.18, sy: 0.75 * tall, sz: 0.18, color: pal.bronze });
  b.add(S.torus, { parent: P, y: 0.24 + 0.75 * tall * 0.5, rx: Math.PI / 2, s: 0.32, color: pal.trim });
  b.add(S.bowl, { parent: P, y: 0.2 + 0.75 * tall, s: 1.05, color: pal.bronze, jitter: 0.03 });
  return { x, y: (0.2 + 0.75 * tall + 0.38) * s, z };
}

/** A small temple post with a kalasha on top (the parapet's finials). */
export function finial(b, x, z, { h = 1.15, pal = STONE.paataala, ry = 0 } = {}) {
  const S = shapes();
  const P = place(x, 0, z, ry);
  b.add(S.box, { parent: P, y: (h - 0.3) / 2, sx: 0.5, sy: h - 0.3, sz: 0.5, color: pal.c });
  b.add(S.box, { parent: P, y: h - 0.28, sx: 0.62, sy: 0.1, sz: 0.62, color: pal.dark });
  b.add(S.kalasha, { parent: P, y: h - 0.24, s: 0.5, color: pal.trim, jitter: 0.04 });
}

/**
 * A wall along a run (geometry.js wallRuns): stone blocks of varied length offset outward, a coping, finial posts. `kind`:
 *   'parapet' (~1 m, posts with kalashas), 'low' (broken, knee high: the near side), 'tall' (a ruined wall with a cornice: the far side).
 */
export function wallAlong(b, run, { kind = 'parapet', thick = 0.6, pal = STONE.paataala, rnd = Math.random, h = null, posts = true } = {}) {
  const S = shapes();
  const dx = run.x1 - run.x0;
  const dz = run.z1 - run.z0;
  const len = Math.hypot(dx, dz);
  const ry = Math.atan2(-dz, dx); // box x axis along the run
  const ox = run.nx * (thick / 2);
  const oz = run.nz * (thick / 2);
  const base = h ?? (kind === 'tall' ? 2.6 : kind === 'low' ? 0.5 : 0.95);
  let t = 0;
  while (t < len - 0.05) {
    const seg = Math.min(len - t, 0.9 + rnd() * 0.9);
    const mid = t + seg / 2;
    const cx = run.x0 + (dx * mid) / len + ox;
    const cz = run.z0 + (dz * mid) / len + oz;
    let hh = base * (0.92 + rnd() * 0.16);
    const roll = rnd();
    if (kind === 'low') hh = base * (0.94 + roll * 0.12); // a regular balustrade: the near side reads as one clean line
    const collapsed = kind === 'tall' && roll < 0.22;
    if (collapsed) hh = base * (0.45 + rnd() * 0.3); // a collapsed stretch
    // two courses of blocks
    const c1 = hh * (0.45 + rnd() * 0.1);
    b.add(S.box, { x: cx, y: c1 / 2, z: cz, ry, sx: seg - 0.03, sy: c1, sz: thick, color: pick(rnd, [pal.a, pal.b, pal.c]) });
    b.add(S.box, { x: cx, y: c1 + (hh - c1) / 2, z: cz, ry, sx: seg - 0.08, sy: hh - c1, sz: thick * 0.94, color: pick(rnd, [pal.a, pal.b, pal.c]) });
    if (kind === 'low') {
      // the coping: a dark cap with a gold edge on the room side
      b.add(S.box, { x: cx, y: hh + 0.05, z: cz, ry, sx: seg, sy: 0.1, sz: thick * 1.18, color: pal.dark, jitter: 0.03 });
      b.add(S.box, { x: cx - run.nx * thick * 0.56, y: hh + 0.08, z: cz - run.nz * thick * 0.56, ry, sx: seg, sy: 0.05, sz: 0.06, color: pal.trim, jitter: 0.03, ao: false });
    } else b.add(S.box, { x: cx, y: hh + 0.06, z: cz, ry, sx: seg, sy: 0.12, sz: thick * 1.12, color: kind === 'tall' ? pal.trim : pal.dark, jitter: 0.04 });
    if (kind === 'tall' && !collapsed && seg > 0.9) {
      // the room-side face: a pilaster with a capital at the block's end, a recessed dark panel, a gold frieze under the cornice
      const ix = cx - run.nx * (thick / 2);
      const iz = cz - run.nz * (thick / 2);
      const ex = (dx / len) * (seg / 2 - 0.2);
      const ez = (dz / len) * (seg / 2 - 0.2);
      b.add(S.box, { x: ix + ex - run.nx * 0.08, y: hh / 2, z: iz + ez - run.nz * 0.08, ry, sx: 0.34, sy: hh, sz: 0.16, color: pal.c });
      b.add(S.box, { x: ix + ex - run.nx * 0.12, y: hh - 0.32, z: iz + ez - run.nz * 0.12, ry, sx: 0.46, sy: 0.16, sz: 0.22, color: pal.trim, jitter: 0.03, ao: false });
      b.add(S.box, { x: ix - ex * 0.15 - run.nx * 0.02, y: hh * 0.5, z: iz - ez * 0.15 - run.nz * 0.02, ry, sx: seg * 0.5, sy: hh * 0.5, sz: 0.04, color: pal.dark });
      b.add(S.box, { x: ix - run.nx * 0.03, y: hh - 0.14, z: iz - run.nz * 0.03, ry, sx: seg - 0.05, sy: 0.08, sz: 0.06, color: pal.trim, jitter: 0.03, ao: false });
    }
    t += seg;
  }
  if (posts && kind === 'parapet') {
    for (const p of pointsAlong(run, 3.2, 0.3)) finial(b, p.x + ox, p.z + oz, { h: base + 0.4, pal, ry });
  }
}

/**
 * A temple gate frame (the doorway of an exit, or the hall's great gate). Built around (x, z), facing +z, opening width `w`, opening height `oh`.
 * Returns { opening: { w, h, y, z }, top } (z in world: the plane of the doors; top: the highest point).
 */
export function gateFrame(b, x, z, { w = 2.4, oh = 3.3, pal = STONE.paataala, rnd = Math.random, s = 1, hull = null } = {}) {
  const S = shapes();
  const P = place(x, 0, z, 0, s);
  const jw = 0.62; // jamb width
  const dep = 1.1;
  const W = w + jw * 2;
  // threshold steps toward the camera
  b.add(S.box, { parent: P, y: 0.08, z: 0.55, sx: W + 0.4, sy: 0.16, sz: 1.0, color: pal.dark });
  b.add(S.box, { parent: P, y: 0.2, z: 0.2, sx: W, sy: 0.12, sz: 0.6, color: pal.c });
  for (const sx of [-1, 1]) {
    const jx = sx * (w / 2 + jw / 2);
    b.add(S.box, { parent: P, x: jx, y: oh / 2, sx: jw, sy: oh, sz: dep, color: pal.a });
    for (const y of [0.35, oh * 0.5, oh - 0.3]) b.add(S.box, { parent: P, x: jx, y, z: 0.02, sx: jw + 0.06, sy: 0.12, sz: dep + 0.06, color: pal.trim, jitter: 0.03 });
    // a half pillar on the face of each jamb
    b.add(S.cyl12, { parent: P, x: jx + sx * 0.05, y: oh / 2, z: dep / 2 + 0.05, sx: 0.36, sy: oh - 0.2, sz: 0.36, color: pal.c });
    hull?.add(S.cyl12, { parent: P, x: jx + sx * 0.05, y: oh / 2, z: dep / 2 + 0.05, sx: 0.36, sy: oh - 0.2, sz: 0.36, ao: false });
  }
  // lintel and the stepped tower above
  b.add(S.box, { parent: P, y: oh + 0.32, sx: W + 0.3, sy: 0.64, sz: dep + 0.15, color: pal.b });
  b.add(S.box, { parent: P, y: oh + 0.68, sx: W + 0.5, sy: 0.12, sz: dep + 0.3, color: pal.trim, jitter: 0.03 });
  let y = oh + 0.74;
  let ww = W - 0.1;
  for (let i = 0; i < 3; i++) {
    const hh = 0.5 - i * 0.08;
    b.add(S.box, { parent: P, y: y + hh / 2, sx: ww, sy: hh, sz: dep * (0.9 - i * 0.12), color: i % 2 ? pal.b : pal.a });
    // little domed turrets at the corners of each tier
    for (const sx of [-1, 1]) b.add(S.dome, { parent: P, x: sx * (ww / 2 - 0.12), y: y + hh, sx: 0.32, sy: 0.4, sz: 0.32, color: pal.trim, jitter: 0.04 });
    y += hh;
    ww *= 0.72;
  }
  b.add(S.dome, { parent: P, y, sx: ww * 1.1, sy: ww * 0.9, sz: ww * 0.9, color: pal.a });
  b.add(S.kalasha, { parent: P, y: y + ww * 0.42, s: 0.55, color: pal.trim, jitter: 0.03 });
  // a lotus medallion on the lintel
  b.add(S.ball, { parent: P, y: oh + 0.32, z: dep / 2 + 0.1, sx: 0.55, sy: 0.4, sz: 0.12, color: pal.trim, jitter: 0.02 });
  // disc: the lotus medallion on the lintel, which the painted plates show as the door's round emblem frame (the reward icon sits in it)
  return { opening: { w: w * s, h: oh * s, y: (oh * s) / 2, z }, top: (y + ww * 0.42 + 0.55) * s, disc: { y: (oh + 0.62) * s, r: 0.58 * s } };
}

/** A hanging cloth banner (double sided; added to a separate cloth builder by the caller). */
export function banner(b, x, y, z, { w = 0.9, h = 2.2, ry = 0, color = '#a8243e', trim = '#d9a441' } = {}) {
  const S = shapes();
  b.add(S.box, { x, y: y - h / 2, z, ry, sx: w, sy: h, sz: 0.04, color, ao: false });
  b.add(S.box, { x, y: y - h + 0.08, z, ry, sx: w * 1.02, sy: 0.14, sz: 0.05, color: trim, ao: false });
  b.add(S.cone4, { x, y: y - h - 0.2, z, ry: ry + Math.PI / 4, sx: w * 0.7, sy: 0.4, sz: w * 0.06, rx: Math.PI, color, ao: false });
}

/** A temple urn (a big kalasha pot) on a low plinth: dark glazed body, gold bands at the shoulder and lip. */
export function urn(b, x, z, { s = 1, pal = STONE.paataala, rnd = Math.random, body = null } = {}) {
  const S = shapes();
  const P = place(x, 0, z, rnd() * Math.PI, s);
  const glaze = body || pick(rnd, ['#3a2446', '#2e2a4a', '#4a2034']);
  b.add(S.box, { parent: P, y: 0.09, sx: 0.78, sy: 0.18, sz: 0.78, color: pal.dark });
  b.add(S.kalasha, { parent: P, y: 0.18, sx: 1.25, sy: 1.15, sz: 1.25, color: glaze, jitter: 0.05 });
  b.add(S.torus, { parent: P, y: 0.66, rx: Math.PI / 2, sx: 1.0, sy: 1.0, sz: 0.5, color: pal.trim, jitter: 0.03, ao: false });
  b.add(S.torus, { parent: P, y: 0.92, rx: Math.PI / 2, sx: 0.5, sy: 0.5, sz: 0.4, color: pal.trim, jitter: 0.03, ao: false });
}

/** A cluster of glowing crystals growing from the floor at a wall's foot (add to an emissive builder): 3..5 shards leaning outward. */
export function crystals(b, x, z, { s = 1, color = '#3fe0d0', rnd = Math.random, n = 4 } = {}) {
  const S = shapes();
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2;
    const d = i === 0 ? 0 : 0.2 + rnd() * 0.25;
    const h = (i === 0 ? 1.3 : 0.55 + rnd() * 0.6) * s;
    b.add(S.gem, { x: x + Math.cos(a) * d * s, y: h * 0.42, z: z + Math.sin(a) * d * s, sx: 0.28 * s, sy: h, sz: 0.28 * s, rx: Math.cos(a) * 0.35 * (i ? 1 : 0.2), rz: -Math.sin(a) * 0.35 * (i ? 1 : 0.2), ry: rnd() * 3, color, jitter: 0.12, ao: false });
  }
}

/**
 * Dark rock formations rising from the abyss (foreground framing): angular, flat-faced chunks (pyramids, wedges, slabs), a tall leaning
 * shard, all near-black violet so they read as silhouettes with lit tops. y0 = their foot, top = the highest point.
 */
export function rockCluster(b, x, z, { s = 1, y0 = -2, top = 0.6, color = '#170f20', rnd = Math.random, hull = null } = {}) {
  const S = shapes();
  const H = top - y0;
  const P = place(x, y0, z, rnd() * Math.PI, 1);
  const add = (geo, o) => {
    b.add(geo, { parent: P, color, jitter: 0.18, ao: false, ...o });
    hull?.add(geo, { parent: P, ao: false, ...o });
  };
  // the main crag: a wide pyramid, tipped
  add(S.cone4, { y: H * 0.5, sx: 2.2 * s, sy: H, sz: 1.8 * s, ry: rnd() * 3, rx: (rnd() - 0.5) * 0.25, rz: (rnd() - 0.5) * 0.25 });
  // a leaning shard beside it, taller and thin
  const a = rnd() * Math.PI * 2;
  add(S.cone4, { x: Math.cos(a) * 0.8 * s, y: H * 0.55, z: Math.sin(a) * 0.8 * s, sx: 0.8 * s, sy: H * (1.0 + rnd() * 0.25), sz: 0.7 * s, rx: Math.sin(a) * 0.3, rz: -Math.cos(a) * 0.3, ry: rnd() * 3 });
  // broken slabs and angular stones around the foot
  for (let i = 0; i < 3; i++) {
    const t = rnd() * Math.PI * 2;
    const d = (1.0 + rnd() * 0.6) * s;
    add(i % 2 ? S.gem : S.box, { x: Math.cos(t) * d, y: H * (0.25 + rnd() * 0.2), z: Math.sin(t) * d, sx: (0.7 + rnd() * 0.5) * s, sy: (0.4 + rnd() * 0.4) * s * (i % 2 ? 1.4 : 1), sz: (0.6 + rnd() * 0.5) * s, rx: (rnd() - 0.5) * 0.7, rz: (rnd() - 0.5) * 0.7, ry: rnd() * 3 });
  }
}
