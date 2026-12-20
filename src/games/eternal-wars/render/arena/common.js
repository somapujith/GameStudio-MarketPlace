// Shared arena parts (WORLD agent): the painted floor mesh, the platform rim, instanced flames and lamps, glowing ribbons (channels).
import * as THREE from 'three';
import { floorRect, floorUv } from './geometry.js';
import { floorTexture } from '../textures.js';
import { kitShapes } from './kit.js';

/** The walkable floor: a fan of the convex polygon, uv over its floorRect, painted texture. Returns { mesh, texture, material }. */
export function buildFloor(ch, materials, cfg, { mandala = null, pool = null, seed = 1, margin = 1.5, gloss = 0 } = {}) {
  const poly = ch.floor;
  const rect = floorRect(poly, margin);
  const n = poly.length;
  const pos = new Float32Array((n + 1) * 3);
  const uv = new Float32Array((n + 1) * 2);
  const nor = new Float32Array((n + 1) * 3);
  let cx = 0;
  let cz = 0;
  for (const p of poly) {
    cx += p.x / n;
    cz += p.z / n;
  }
  const put = (i, x, z) => {
    pos.set([x, 0, z], i * 3);
    uv.set(floorUv(rect, x, z), i * 2);
    nor.set([0, 1, 0], i * 3);
  };
  put(0, cx, cz);
  poly.forEach((p, i) => put(i + 1, p.x, p.z));
  // winding: make every triangle face up (+y)
  const idx = [];
  const a = poly[0];
  const b = poly[1];
  const up = (a.x - cx) * (b.z - cz) - (a.z - cz) * (b.x - cx) < 0; // counter-clockwise seen from above
  for (let i = 0; i < n; i++) {
    const j = ((i + 1) % n) + 1;
    if (up) idx.push(0, i + 1, j);
    else idx.push(0, j, i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  let texture = null;
  try {
    texture = floorTexture({ realm: ch.realm, seed, rect, size: cfg.floorTex, mandala, pool });
  } catch (err) {
    console.warn('[eternal-wars] floor texture failed', err);
  }
  const material = materials.paintRaw({ color: '#ffffff', map: texture, brush: 0.18, ink: 0, rim: 0, halftone: 0.7, gloss });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'floor';
  mesh.renderOrder = -1;
  return { mesh, texture, material, rect };
}

/**
 * Instanced painted flames: add(x, y, z, size) then build() -> InstancedMesh (one draw call) or null. Flicker is in the flame shader
 * (per-instance phase from its position).
 */
export function createFlames(materials) {
  const list = [];
  return {
    add(x, y, z, s = 0.35) {
      list.push([x, y, z, s]);
    },
    get count() {
      return list.length;
    },
    build() {
      if (!list.length) return null;
      const S = kitShapes();
      const mesh = new THREE.InstancedMesh(S.flame, materials.flame(), list.length);
      const m = new THREE.Matrix4();
      list.forEach(([x, y, z, s], i) => {
        m.makeScale(s * 0.75, s * 1.6, s * 0.75).setPosition(x, y, z);
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.name = 'flames';
      mesh.userData.sharedGeometry = true;
      return mesh;
    },
  };
}

let lampGeo = null;
/** One merged brass oil lamp on a short stand (diya), unit scale, base at y = 0, the wick at y ~0.62. */
export function lampGeometry() {
  if (lampGeo) return lampGeo;
  const S = kitShapes();
  const parts = [];
  const add = (g, x, y, z, sx, sy, sz) => {
    const c = g.clone();
    c.applyMatrix4(new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(x, y, z));
    for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal') c.deleteAttribute(k);
    parts.push(c);
  };
  add(S.cyl8, 0, 0.03, 0, 0.26, 0.06, 0.26);
  add(S.cyl6, 0, 0.3, 0, 0.06, 0.5, 0.06);
  add(S.bowl, 0, 0.52, 0, 0.36, 0.22, 0.36);
  lampGeo = mergeLamp(parts);
  return lampGeo;
}
function mergeLamp(parts) {
  let count = 0;
  for (const p of parts) count += p.attributes.position.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const idx = [];
  let o = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array, o * 3);
    nor.set(p.attributes.normal.array, o * 3);
    for (const i of p.index.array) idx.push(i + o);
    o += p.attributes.position.count;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Instanced oil lamps with their flames: add(x, z, s, y) then build(group, share) adds two InstancedMeshes (2 draw calls) to `group`. */
export function createLamps(materials, flames) {
  const list = [];
  return {
    add(x, z, s = 1, y = 0) {
      list.push([x, y, z, s]);
    },
    get count() {
      return list.length;
    },
    /** `share` 0..1 of them drawn (tier); every k-th is kept so the spacing stays even. Returns the lamps drawn. */
    build(group, share = 1) {
      if (!list.length) return [];
      const keep = list.filter((_, i) => Math.floor((i + 1) * share + 1e-9) > Math.floor(i * share + 1e-9));
      const mesh = new THREE.InstancedMesh(lampGeometry(), materials.paint({ color: '#c9963f', rim: 1.2, ink: 0.2, brush: 0.15 }), keep.length);
      const m = new THREE.Matrix4();
      keep.forEach(([x, y, z, s], i) => {
        m.makeScale(s, s, s).setPosition(x, y, z);
        mesh.setMatrixAt(i, m);
        flames.add(x, y + 0.6 * s, z, 0.17 * s);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.name = 'lamps';
      mesh.userData.sharedGeometry = true;
      group.add(mesh);
      return keep;
    },
  };
}

/**
 * A flat ribbon along a polyline of { x, z } (a channel of light, a river of gold): width w, at height y, uv.x across / uv.y along.
 * Returns a BufferGeometry.
 */
export function ribbon(points, w = 0.6, y = 0.02) {
  const n = points.length;
  const pos = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const nor = new Float32Array(n * 2 * 3);
  const idx = [];
  let along = 0;
  for (let i = 0; i < n; i++) {
    const p = points[i];
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n - 1, i + 1)];
    let dx = b.x - a.x;
    let dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    if (i > 0) along += Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z);
    const px = -dz * (w / 2);
    const pz = dx * (w / 2);
    pos.set([p.x + px, y, p.z + pz, p.x - px, y, p.z - pz], i * 6);
    uv.set([0, along, 1, along], i * 4);
    nor.set([0, 1, 0, 0, 1, 0], i * 6);
    if (i < n - 1) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx); // (left, next left, right) winds counter-clockwise seen from above: the ribbon faces up
  return g;
}

/** A smooth path through control points (CatmullRom), sampled every ~step m. */
export function smoothPath(ctrl, step = 0.5) {
  const curve = new THREE.CatmullRomCurve3(ctrl.map((p) => new THREE.Vector3(p.x, 0, p.z)));
  const n = Math.max(2, Math.ceil(curve.getLength() / step));
  return curve.getSpacedPoints(n).map((v) => ({ x: v.x, z: v.z }));
}

/** Dispose a group's geometries (materials are owned by the material factory or the caller). */
export function disposeGroup(group) {
  group.traverse((o) => {
    if (o.geometry && !o.userData.sharedGeometry) o.geometry.dispose();
    if (o.isInstancedMesh) o.dispose?.();
  });
}
