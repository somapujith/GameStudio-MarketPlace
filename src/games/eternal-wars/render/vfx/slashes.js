// Eternal Wars (feel): the ink slash a blade leaves across a struck enemy, along the swing's arc. createSlashes({ root, ctx }) ->
// { spawn(x, y, z, tx, ty, tz, len, heavy), update(dt), clear(), dispose() }. A dark brush stroke (normal blending) with a hot core
// (additive) drawn from tail to head in ~40 ms, then wiped thin: two InstancedMeshes, a fixed pool, camera-facing around the stroke.
import * as THREE from 'three';
import { swingArc } from './shapes.js';

/**
 * The direction the blade travels at a target (world unit vector on the floor) for a swing { combo, heavy, x, z, fx, fz }: the tangent of
 * the swing's arc (render/vfx/shapes.js swingArc) at the target's angle round the prince. Swing 2 sweeps the other way. Pure.
 * Returns { x, z, drop } where drop is the blade's height change along the stroke (-1..1: a downward cut is negative).
 */
export function slashTangent(swing, ex, ez, out = { x: 0, z: 0, drop: 0 }) {
  const fx = swing?.fx ?? 0;
  const fz = swing?.fz ?? 1;
  const rx = fz; // local +x in world (rotYFor convention: local x = (fz, -fx))
  const rz = -fx;
  let dx = ex - (swing?.x ?? 0);
  let dz = ez - (swing?.z ?? 0);
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  const lx = dx * rx + dz * rz;
  const lz = dx * fx + dz * fz;
  const th = Math.atan2(lx, lz);
  const arc = swingArc(swing?.combo || 1, !!swing?.heavy);
  const sign = arc.a1 >= arc.a0 ? 1 : -1;
  // d/dθ of (sin θ, cos θ) = (cos θ, -sin θ), in local axes, then to world
  const tlx = Math.cos(th) * sign;
  const tlz = -Math.sin(th) * sign;
  out.x = tlx * rx + tlz * fx;
  out.z = tlx * rz + tlz * fz;
  out.drop = Math.max(-1, Math.min(1, (arc.y1 - arc.y0) * 1.6));
  return out;
}

const SEG = 16;

function strokeGeometry() {
  // a crescent lens from x = 0 (tail) to x = 1 (head), y = width (+-0.5 at its widest), bowed a little
  const pos = [];
  const idx = [];
  for (let i = 0; i <= SEG; i++) {
    const x = i / SEG;
    const w = Math.pow(Math.sin(Math.PI * Math.min(1, x * 1.08)), 0.75) * 0.5 * (0.55 + 0.45 * x);
    const bow = 0.22 * Math.sin(Math.PI * x);
    pos.push(x, bow + w, 0, x, bow - w, 0);
  }
  for (let i = 0; i < SEG; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

export function createSlashes({ root, ctx, cap = 14 }) {
  const geo = strokeGeometry();
  const inkMat = new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, depthWrite: false, side: THREE.DoubleSide });
  const coreMat = new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const ink = new THREE.InstancedMesh(geo, inkMat, cap);
  const core = new THREE.InstancedMesh(geo, coreMat, cap);
  for (const m of [ink, core]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.count = 0;
    m.frustumCulled = false;
    root.add(m);
  }
  ink.renderOrder = 6;
  core.renderOrder = 7;
  const colInk = new THREE.Color('#0e0816');
  ink.setColorAt(0, colInk);
  core.setColorAt(0, colInk);
  const list = [];
  for (let i = 0; i < cap; i++) list.push({ alive: false, x: 0, y: 0, z: 0, tx: 1, ty: 0, tz: 0, len: 1, w: 0.2, age: 0, life: 0.2, heavy: false, born: 0 });
  let seq = 0;
  const m4 = new THREE.Matrix4();
  const X = new THREE.Vector3();
  const Y = new THREE.Vector3();
  const Z = new THREE.Vector3();
  const V = new THREE.Vector3();
  const P = new THREE.Vector3();
  const XS = new THREE.Vector3();
  const YS = new THREE.Vector3();
  const hot = new THREE.Color();
  const hotLight = new THREE.Color('#ffd6c8');
  const hotHeavy = new THREE.Color('#fff0c4');

  return {
    /** A stroke centred at (x, y, z) along the unit direction (tx, ty, tz), `len` metres long. */
    spawn(x, y, z, tx, ty, tz, len = 1.3, heavy = false) {
      let s = list.find((e) => !e.alive);
      if (!s) s = list.reduce((a, b) => (b.born < a.born ? b : a));
      const l = Math.hypot(tx, ty, tz) || 1;
      Object.assign(s, { alive: true, x, y, z, tx: tx / l, ty: ty / l, tz: tz / l, len, w: heavy ? 0.5 : 0.36, age: 0, life: heavy ? 0.26 : 0.2, heavy, born: ++seq });
    },
    update(dt) {
      const cam = ctx?.view?.camera;
      let n = 0;
      if (cam) cam.getWorldDirection(V);
      for (const s of list) {
        if (!s.alive) continue;
        s.age += dt;
        if (s.age >= s.life) s.alive = false;
        if (!s.alive || !cam) continue;
        const u = s.age / s.life;
        const head = 1 - (1 - Math.min(1, u / 0.25)) ** 3; // drawn in the first quarter
        const tail = u < 0.35 ? 0 : ((u - 0.35) / 0.65) ** 1.6; // then wiped from the tail
        const thin = Math.max(0.05, 1 - tail) ** 0.6;
        // basis: X along the stroke, Z toward the camera (orthogonal to X), Y = Z x X
        X.set(s.tx, s.ty, s.tz);
        Z.copy(V).multiplyScalar(-1);
        Z.addScaledVector(X, -Z.dot(X)).normalize();
        Y.crossVectors(Z, X);
        const L = s.len * Math.max(0.02, head - tail);
        P.set(s.x, s.y, s.z).addScaledVector(X, -s.len / 2 + s.len * tail);
        m4.makeBasis(XS.copy(X).multiplyScalar(L), YS.copy(Y).multiplyScalar(s.w * thin), Z);
        m4.setPosition(P);
        ink.setMatrixAt(n, m4);
        ink.setColorAt(n, colInk);
        m4.makeBasis(XS.copy(X).multiplyScalar(L), YS.copy(Y).multiplyScalar(s.w * thin * 0.42), Z);
        m4.setPosition(P.addScaledVector(Y, s.w * 0.06));
        core.setMatrixAt(n, m4);
        hot.copy(s.heavy ? hotHeavy : hotLight).multiplyScalar(1.6 * Math.max(0, 1 - u * 0.8));
        core.setColorAt(n, hot);
        n++;
      }
      ink.count = n;
      core.count = n;
      for (const m of [ink, core]) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    },
    clear() {
      for (const s of list) s.alive = false;
      ink.count = core.count = 0;
    },
    count: () => ink.count,
    dispose() {
      root.remove(ink, core);
      geo.dispose();
      inkMat.dispose();
      coreMat.dispose();
    },
  };
}
