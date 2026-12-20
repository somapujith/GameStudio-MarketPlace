// Eternal Wars (ACTORS): the shared procedural skeleton and the skinned-geometry builder for the stand-in characters.
// Every character is ONE skinned geometry (rigid parts bound to bones, chains blended between bones) so it costs one draw call
// when the painted material takes vertex colours, or one per colour slot when it does not (see buildVisual in index.js).
// Built facing +z, y up, feet at the origin, 1 unit = 1 m. The character's LEFT is +x (it faces the camera in its bind pose).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const BONES = Object.freeze([
  'root', 'hips', 'spine', 'chest', 'head',
  'uArmL', 'fArmL', 'handL', 'uArmR', 'fArmR', 'handR',
  'thighL', 'shinL', 'thighR', 'shinR',
  'tail0', 'tail1', 'tail2', 'hair',
]);
export const NB = BONES.length;
export const B = Object.freeze(Object.fromEntries(BONES.map((n, i) => [n, i])));

/** The default bind skeleton (a 1.85 m prince): each bone's offset from its parent's joint. */
const BASE = {
  root: [null, 0, 0, 0],
  hips: ['root', 0, 0.98, 0],
  spine: ['hips', 0, 0.12, 0],
  chest: ['spine', 0, 0.22, 0],
  head: ['chest', 0, 0.27, 0],
  uArmL: ['chest', 0.25, 0.15, 0],
  fArmL: ['uArmL', 0, -0.3, 0],
  handL: ['fArmL', 0, -0.26, 0],
  uArmR: ['chest', -0.25, 0.15, 0],
  fArmR: ['uArmR', 0, -0.3, 0],
  handR: ['fArmR', 0, -0.26, 0],
  thighL: ['hips', 0.11, -0.04, 0],
  shinL: ['thighL', 0, -0.45, 0],
  thighR: ['hips', -0.11, -0.04, 0],
  shinR: ['thighR', 0, -0.45, 0],
  tail0: ['chest', 0, 0.12, -0.15],
  tail1: ['tail0', 0, -0.32, 0],
  tail2: ['tail1', 0, -0.32, 0],
  hair: ['head', 0, 0.12, -0.07],
};

/**
 * A skeleton layout: parents + local offsets + bind-space joint positions. `over` overrides offsets per bone
 * ({ tail0: ['hips', 0, 0, -0.14] } moves the cloth chain to the waist). Pure (no three).
 */
export function makeLayout(over = {}) {
  const parent = new Int8Array(NB);
  const offset = new Float32Array(NB * 3);
  const joint = new Float32Array(NB * 3);
  for (let i = 0; i < NB; i++) {
    const name = BONES[i];
    const [p, x, y, z] = over[name] || BASE[name];
    parent[i] = p == null ? -1 : B[p];
    offset.set([x, y, z], i * 3);
  }
  for (let i = 0; i < NB; i++) {
    // parents always come before children in BONES except when a layout re-parents: resolve recursively
    const resolve = (k) => {
      if (parent[k] < 0) return [offset[k * 3], offset[k * 3 + 1], offset[k * 3 + 2]];
      const pp = resolve(parent[k]);
      return [pp[0] + offset[k * 3], pp[1] + offset[k * 3 + 1], pp[2] + offset[k * 3 + 2]];
    };
    joint.set(resolve(i), i * 3);
  }
  return { parent, offset, joint };
}

/** A three.js Skeleton for a layout (bones in bind pose). Returns { root, bones, skeleton }. */
export function makeSkeleton(layout) {
  const bones = BONES.map((name) => {
    const b = new THREE.Bone();
    b.name = name;
    return b;
  });
  for (let i = 0; i < NB; i++) {
    bones[i].position.set(layout.offset[i * 3], layout.offset[i * 3 + 1], layout.offset[i * 3 + 2]);
    if (layout.parent[i] >= 0) bones[layout.parent[i]].add(bones[i]);
  }
  bones[0].updateMatrixWorld(true);
  return { root: bones[0], bones, skeleton: new THREE.Skeleton(bones) };
}

// ------------------------------------------------------------------ geometry helpers (bind space)

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

/** A rounded tapered limb along +y from 0 to len (radius r0 at the bottom, r1 at the top), smooth normals for the ink hull. */
export function taper(r0, r1, len, radial = 8) {
  const pts = [];
  const capN = 3;
  for (let i = 0; i <= capN; i++) {
    const a = (-Math.PI / 2) * (1 - i / capN);
    pts.push(new THREE.Vector2(Math.cos(a) * r0, r0 * 0.6 + Math.sin(a) * r0 * 0.6));
  }
  for (let i = 0; i <= capN; i++) {
    const a = (Math.PI / 2) * (i / capN);
    pts.push(new THREE.Vector2(Math.cos(a) * r1, len - r1 * 0.6 + Math.sin(a) * r1 * 0.6));
  }
  pts[0].x = 0.0001;
  pts[pts.length - 1].x = 0.0001;
  return new THREE.LatheGeometry(pts, radial);
}

/** A lathe from [radius, y] pairs (a skirt, a crown, a cup). */
export function lathe(profile, radial = 10) {
  // three's lathe faces outward when the profile runs upward: flip a downward profile
  const pts = profile[0][1] > profile[profile.length - 1][1] ? [...profile].reverse() : profile;
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y)), radial);
}

/** Transform a geometry in place: scale, then rotate (Euler xyz), then translate. */
export function xform(geo, pos = null, rot = null, scale = null) {
  _s.set(1, 1, 1);
  if (scale != null) typeof scale === 'number' ? _s.setScalar(scale) : _s.set(scale[0], scale[1], scale[2]);
  _q.identity();
  if (rot) _q.setFromEuler(_e.set(rot[0] || 0, rot[1] || 0, rot[2] || 0));
  _p.set(0, 0, 0);
  if (pos) _p.set(pos[0] || 0, pos[1] || 0, pos[2] || 0);
  _m.compose(_p, _q, _s);
  geo.applyMatrix4(_m);
  return geo;
}

/** Orient a +y-built geometry (taper, cylinder) to run from point a to point b (bind space). */
export function between(geo, a, b) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length() || 1e-4;
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.multiplyScalar(1 / len));
  _m.compose(new THREE.Vector3(a[0], a[1], a[2]), q, _s.set(1, 1, 1));
  geo.applyMatrix4(_m);
  return geo;
}

function normaliseAttributes(geo) {
  if (!geo.index) {
    const n = geo.attributes.position.count;
    const idx = new (n > 65535 ? Uint32Array : Uint16Array)(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
  geo.morphAttributes = {};
  return geo;
}

/**
 * Collects parts and produces skinned geometries. Parts are placed in bind space (world coordinates of the bind pose):
 *   b.add(geo, 'chest', '#c98a5a')                     rigid: every vertex follows one bone
 *   b.chain(geo, ['tail0','tail1','tail2'], '#b8202c') blended along the chain by each vertex's distance down from the first joint
 * b.at('head', dx, dy, dz) -> [x, y, z] the bind-space point at an offset from a bone's joint.
 */
export function createBuilder(layout) {
  const parts = [];
  const j = layout.joint;
  const api = {
    layout,
    at(bone, dx = 0, dy = 0, dz = 0) {
      const i = B[bone];
      return [j[i * 3] + dx, j[i * 3 + 1] + dy, j[i * 3 + 2] + dz];
    },
    add(geo, bone, color, { mirror = false } = {}) {
      normaliseAttributes(geo);
      parts.push({ geo, bones: [B[bone]], color: new THREE.Color(color) });
      if (mirror) {
        const g2 = geo.clone();
        g2.applyMatrix4(new THREE.Matrix4().makeScale(-1, 1, 1));
        flipWinding(g2);
        const other = mirrorBone(bone);
        parts.push({ geo: g2, bones: [B[other]], color: new THREE.Color(color) });
      }
      return api;
    },
    chain(geo, chainBones, color) {
      normaliseAttributes(geo);
      parts.push({ geo, chain: chainBones.map((n) => B[n]), color: new THREE.Color(color) });
      return api;
    },
    /** Merge everything. Returns { all: BufferGeometry with color/skinIndex/skinWeight, slots: [{ color: hex, geometry }] }. */
    build() {
      const prepared = parts.map((p) => skinPart(p, layout));
      const all = mergeGeometries(prepared.map((p) => p.geo), false);
      const byColor = new Map();
      for (const p of prepared) {
        const key = p.color.getHexString();
        if (!byColor.has(key)) byColor.set(key, []);
        byColor.get(key).push(p.geo);
      }
      const slots = [];
      for (const [hex, list] of byColor) slots.push({ color: `#${hex}`, geometry: mergeGeometries(list, false) });
      for (const p of prepared) p.geo.dispose();
      all.computeBoundingSphere();
      return { all, slots };
    },
  };
  return api;
}

function mirrorBone(name) {
  if (name.endsWith('L')) return `${name.slice(0, -1)}R`;
  if (name.endsWith('R')) return `${name.slice(0, -1)}L`;
  return name;
}

function flipWinding(geo) {
  const idx = geo.index.array;
  for (let i = 0; i < idx.length; i += 3) {
    const t = idx[i + 1];
    idx[i + 1] = idx[i + 2];
    idx[i + 2] = t;
  }
  geo.index.needsUpdate = true;
  const n = geo.attributes.normal;
  // normals were mirrored by the matrix already (applyMatrix4 uses the normal matrix); nothing else to do
  n.needsUpdate = true;
}

function skinPart(p, layout) {
  const geo = p.geo;
  const n = geo.attributes.position.count;
  const si = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  const col = new Float32Array(n * 3);
  const pos = geo.attributes.position.array;
  if (p.bones) {
    for (let v = 0; v < n; v++) {
      si[v * 4] = p.bones[0];
      sw[v * 4] = 1;
    }
  } else {
    // a hanging chain: weight by the vertex's height below the chain's first joint, blended between consecutive bones
    const ch = p.chain;
    const ys = ch.map((b) => layout.joint[b * 3 + 1]);
    for (let v = 0; v < n; v++) {
      const y = pos[v * 3 + 1];
      let k = 0;
      while (k < ch.length - 1 && y < ys[k + 1]) k++;
      if (k >= ch.length - 1) {
        si[v * 4] = ch[ch.length - 1];
        sw[v * 4] = 1;
      } else {
        const span = ys[k] - ys[k + 1] || 1;
        const f = Math.min(1, Math.max(0, (ys[k] - y) / span));
        // weight toward the joint at the segment's top (bone k) fading into bone k+1
        si[v * 4] = ch[k];
        si[v * 4 + 1] = ch[k + 1];
        sw[v * 4] = 1 - f;
        sw[v * 4 + 1] = f;
      }
    }
  }
  for (let v = 0; v < n; v++) {
    col[v * 3] = p.color.r;
    col[v * 3 + 1] = p.color.g;
    col[v * 3 + 2] = p.color.b;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return { geo, color: p.color };
}
