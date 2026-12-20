// Eternal Wars (ACTORS): the few materials the characters need beyond materials.paint: the ink outline (an inverted hull pushed along
// the normals, one shared material), the hit-flash / ember shells (front faces pushed a little out, additive, a handful of levels so
// actors share them) and the soft blob shadows (one InstancedMesh for every actor). All shared: no per-actor materials.
import * as THREE from 'three';

function pushed(material, width, key, along = 'normal') {
  const u = { value: width };
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uPush = u;
    const decl = along === 'normal' ? 'uniform float uPush;\n' : `uniform float uPush;\nattribute vec3 ${along};\n`;
    sh.vertexShader = `${decl}${sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n\ttransformed += ${along} * uPush;`)}`;
  };
  material.customProgramCacheKey = () => key;
  material.userData.push = u;
  return material;
}

/**
 * The ink outline (back faces of a hull pushed out by `width` metres). smooth: push along the geometry's 'inkNormal' attribute (a
 * heavily smoothed normal, glb.js), so a detailed model's hair and cloth edges get one clean contour instead of spikes.
 */
export function createInk(color = '#1a0f14', width = 0.028, { smooth = false } = {}) {
  return pushed(new THREE.MeshBasicMaterial({ color, side: THREE.BackSide }), width, smooth ? 'ew-ink-smooth' : 'ew-ink', smooth ? 'inkNormal' : 'normal');
}

/** Additive shells in `levels` brightness steps of a colour (index 0 = brightest). */
export function createShellLevels(color, levels = 4, width = 0.012) {
  const c = new THREE.Color(color);
  const out = [];
  for (let i = 0; i < levels; i++) {
    const k = 1 - i / levels;
    const m = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(k), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    out.push(pushed(m, width, 'ew-shell'));
  }
  return out;
}

/** A crisp, OPAQUE flash shell (the hit flash: one or two frames of a solid colour under the ink outline, no glow). */
export function createFlash(color, width = 0.014) {
  return pushed(new THREE.MeshBasicMaterial({ color, depthWrite: true }), width, 'ew-shell');
}

/** Ink shells in `levels` opacity steps (index 0 = solid ink): a dying body dissolving into ink. */
export function createInkLevels(color = '#0e0816', levels = 4, width = 0.014) {
  const out = [];
  for (let i = 0; i < levels; i++) {
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 - i / levels, depthWrite: false });
    out.push(pushed(m, width, 'ew-shell'));
  }
  return out;
}

/**
 * The struck body's offset (metres, along the blow's direction) `t` s after a hit: a quick shove out and back (`amp` at ~40 ms) plus
 * a decaying 28 Hz shiver that reads through the hit-stop. Pure. Returns { along, across }.
 */
export function recoilAt(t, amp, out = { along: 0, across: 0 }) {
  if (!(t >= 0) || t > 0.3 || !(amp > 0)) {
    out.along = 0;
    out.across = 0;
    return out;
  }
  const shove = t < 0.04 ? t / 0.04 : Math.max(0, 1 - (t - 0.04) / 0.22) ** 2;
  out.along = amp * shove;
  out.across = amp * 0.45 * Math.exp(-t / 0.05) * Math.sin(t * Math.PI * 2 * 28);
  return out;
}

/** The level index (0 brightest) for an intensity 0..1, or -1 when it is too faint to draw. */
export function shellLevel(intensity, levels = 4) {
  if (!(intensity > 0.08)) return -1;
  return Math.max(0, Math.min(levels - 1, Math.floor((1 - Math.min(1, intensity)) * levels)));
}

/** Soft dark ellipses under every actor in ONE draw call. begin(); add(x, z, r, k); end(). */
export function createShadows(scene, cap = 48) {
  const geo = new THREE.CircleGeometry(1, 20);
  geo.rotateX(-Math.PI / 2);
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 4);
  const p = geo.attributes.position;
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(p.getX(i), p.getZ(i));
    col.set([0.04, 0.02, 0.07, d < 0.01 ? 0.5 : 0], i * 4);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.name = 'ew-actor-shadows';
  scene.add(mesh);
  const m = new THREE.Matrix4();
  let i = 0;
  return {
    begin() {
      i = 0;
    },
    add(x, z, r, k = 1) {
      if (i >= cap || !(k > 0.01)) return;
      const s = r * k;
      m.makeScale(s, 1, s * 0.85);
      m.setPosition(x, 0.025, z);
      mesh.setMatrixAt(i++, m);
    },
    end() {
      mesh.count = i;
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      scene.remove(mesh);
      geo.dispose();
      mat.dispose();
    },
  };
}
