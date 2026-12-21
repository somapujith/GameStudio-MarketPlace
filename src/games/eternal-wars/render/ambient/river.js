// The river Vaitarani (ambient lead): the dark river round the near sides of the hall of Yama comes alive.
//   flow     a painted layer over the water (one draw): long ripple strokes in two hard bands drifting slowly along the current, a lap
//            line where the water meets the ghat steps, and (tier 2) bright glints that travel faster and wink out;
//   lamps    the floating diyas (hall.js hands their spots over: they no longer stand frozen in the static lamp mesh) bob, tilt and
//            circle a little on the water, their painted flames riding with them (one instanced lamp draw + one flame-layer draw).
// The wisps that now and then rise out of the river are souls (layout.js 'river'). Knobs: quality.river (0 off, 1 strokes, 2 + glints
// and the lap line), quality.floatLamps (the share of floating lamps drawn).
import * as THREE from 'three';
import { offsetPolygon, wallRuns } from '../arena/geometry.js';
import { lampGeometry, ribbon, smoothPath } from '../arena/common.js';
import { FLAME_KIND, FLAME_TONE, createFlameLayer, flameSeed } from '../vfx/flames.js';

/** The water level of the hall's river (render/arena/hall.js 'vaitarani'). */
export const RIVER_Y = -1.12;

/**
 * The river's centre line round the near sides of a floor polygon: the near runs pushed out `d` m, in order, each end carried on `ext` m
 * so the water runs past the screen. Pure. Returns [{ x, z }] (a coarse polyline; smoothPath samples it).
 */
export function riverLine(poly, d = 5.6, ext = 14) {
  const runs = wallRuns(offsetPolygon(poly, d)).filter((r) => r.side === 'near');
  if (!runs.length) return [];
  // the near runs are consecutive edges of the polygon (wrapping round index 0): start at the one whose predecessor is not near
  const near = new Set(runs.map((r) => r.edge));
  const n = poly.length;
  let first = runs[0];
  for (const r of runs) if (!near.has((r.edge - 1 + n) % n)) first = r;
  const ordered = [first];
  while (ordered.length < runs.length) {
    const next = runs.find((r) => r.edge === (ordered[ordered.length - 1].edge + 1) % n);
    if (!next) break;
    ordered.push(next);
  }
  const pts = [];
  const a = ordered[0];
  const ua = { x: (a.x1 - a.x0) / a.len, z: (a.z1 - a.z0) / a.len };
  pts.push({ x: a.x0 - ua.x * ext, z: a.z0 - ua.z * ext });
  for (const r of ordered) pts.push({ x: r.x0, z: r.z0 });
  const b = ordered[ordered.length - 1];
  const ub = { x: (b.x1 - b.x0) / b.len, z: (b.z1 - b.z0) / b.len };
  pts.push({ x: b.x1, z: b.z1 }, { x: b.x1 + ub.x * ext, z: b.z1 + ub.z * ext });
  return pts;
}

/** A floating lamp's bob at time t (pure, allocation-free into `out`): rise (m), tilt x / z (rad), drift dx / dz (m). */
export function lampBob(t, seed, out = { y: 0, rx: 0, rz: 0, dx: 0, dz: 0 }) {
  const p = seed * 40;
  out.y = 0.03 * Math.sin(t * (1.1 + seed * 0.6) + p) + 0.012 * Math.sin(t * 2.7 + p * 1.3);
  out.rx = 0.07 * Math.sin(t * (0.9 + seed * 0.5) + p * 0.7);
  out.rz = 0.07 * Math.sin(t * (1.05 + seed * 0.4) + p * 1.9);
  const a = t * (0.12 + seed * 0.08) + p;
  out.dx = 0.22 * Math.cos(a);
  out.dz = 0.22 * Math.sin(a * 0.8);
  return out;
}

const FLOW_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FLOW_FRAG = /* glsl */ `
uniform float uTime;
uniform float uExposure;
uniform vec3 uFogColor;
uniform vec4 uFog;
uniform float uWidth;
uniform float uDetail; // 1 strokes, 2 + glints and the lap line
uniform vec3 uMid;
uniform vec3 uPale;
uniform vec3 uGlint;
varying vec2 vUv;
varying vec3 vWorld;
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), u.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  float t = mod(uTime, 2000.0);
  float across = vUv.x * uWidth; // m from the inner bank
  float along = vUv.y; // m along the current
  // long ripple strokes: noise stretched along the current, drifting with it, cut into two hard bands
  vec2 sp = vec2(across * 1.25, along * 0.16 - t * 0.055);
  float n = vn(sp) * 0.65 + vn(sp * vec2(2.1, 2.6) + vec2(3.7, -t * 0.04)) * 0.35;
  float wob = sin(along * 0.9 + across * 0.7 - t * 0.6) * 0.02;
  float fw = max(fwidth(n), 1e-3);
  float s1 = smoothstep(0.6 - fw, 0.6 + fw, n + wob) - smoothstep(0.67 - fw, 0.67 + fw, n + wob);
  float s2 = smoothstep(0.77 - fw, 0.77 + fw, n + wob);
  vec3 col = uMid;
  float a = s1 * 0.3;
  col = mix(col, uPale, s2);
  a = max(a, s2 * 0.42);
  // both banks fade the strokes out in a hard step (the water under the steps stays dark)
  float bank = step(0.04, vUv.x) * step(vUv.x, 0.97);
  a *= bank * (0.55 + 0.45 * step(0.12, vUv.x));
  if (uDetail > 1.5) {
    // the lap line: a pale band where the river laps the lowest step, rocking in and out
    float lap = 0.22 + 0.08 * sin(along * 1.3 - t * 1.1) + 0.05 * sin(along * 3.1 + t * 0.7);
    float lw = max(fwidth(across), 1e-3);
    float lapB = smoothstep(lap - lw, lap + lw, across) - smoothstep(lap + 0.09 - lw, lap + 0.09 + lw, across);
    col = mix(col, uPale, lapB);
    a = max(a, lapB * 0.55);
    // glints: a few short slivers of light riding the current faster than the strokes, scattered (one per big cell at most, at a
    // random spot in it), each winking in and out on its own beat
    vec2 gc = vec2(across * 0.55, along * 0.22 - t * 0.12);
    vec2 gi = floor(gc);
    vec2 gf = fract(gc);
    float r = h12(gi);
    vec2 at = vec2(0.2 + 0.6 * h12(gi + 7.1), 0.2 + 0.6 * h12(gi + 3.3));
    vec2 dd = (gf - at) * vec2(1.0 / 0.55, 1.0 / 0.22); // back to metres
    float on = step(0.55, r) * step(0.35, sin(t * (0.9 + r * 1.7) + r * 40.0));
    float dash = step(abs(dd.x), 0.035) * step(abs(dd.y), 0.18 + 0.2 * r);
    float g = dash * on;
    col = mix(col, uGlint, g);
    a = max(a, g * 0.7 * bank);
  }
  if (a < 0.004) discard;
  float fogD = smoothstep(uFog.z, uFog.w, length(cameraPosition - vWorld));
  col = mix(col, uFogColor, fogD * 0.7) * uExposure;
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}`;

/**
 * The hall's river life. ch: the hall chamber; deps: { materials, cfg, lamps: [[x, y, z, s], ...] (the floating lamps hall.js placed) }.
 * Returns { group, update(dt, time), dispose() } or null when the tier draws none of it.
 */
export function buildRiver(ch, { materials, cfg = {}, lamps = [] } = {}) {
  const detail = cfg.river ?? 1;
  const share = cfg.floatLamps ?? 1;
  if (!(detail > 0) && !(share > 0 && lamps.length)) return null;
  const group = new THREE.Group();
  group.name = 'vaitarani-life';
  const shared = materials?.shared || {};
  const owned = [];
  if (detail > 0) {
    const line = riverLine(ch.floor);
    if (line.length >= 2) {
      const width = 7.0;
      const path = smoothPath(line, 0.8);
      const geo = ribbon(path, width, RIVER_Y + 0.015);
      const mat = new THREE.ShaderMaterial({
        name: 'ew-river-flow',
        uniforms: {
          uTime: shared.uTime || { value: 0 },
          uExposure: shared.uExposure || { value: 1 },
          uFogColor: shared.uFogColor || { value: new THREE.Color('#000000') },
          uFog: shared.uFog || { value: new THREE.Vector4(0, 1, 1e4, 2e4) },
          uWidth: { value: width },
          uDetail: { value: detail },
          uMid: { value: new THREE.Color('#5c4f94') },
          uPale: { value: new THREE.Color('#a9a2dc') },
          uGlint: { value: new THREE.Color('#f2ecff') },
        },
        vertexShader: FLOW_VERT,
        fragmentShader: FLOW_FRAG,
        transparent: true,
        depthWrite: false,
        premultipliedAlpha: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
        side: THREE.DoubleSide,
      });
      const flow = new THREE.Mesh(geo, mat);
      flow.name = 'vaitarani-flow';
      flow.renderOrder = 0;
      flow.userData.dynamic = true;
      group.add(flow);
      owned.push(geo, mat);
      // uv.x 0 must be the inner bank (next to the steps): ribbon() puts it on the left of the travel direction, which side that is
      // depends on the polygon's winding
      const i0 = Math.floor(path.length / 2);
      const mid = path[i0];
      const nxt = path[i0 + 1] || mid;
      const leftX = -(nxt.z - mid.z); // the travel direction turned toward ribbon()'s uv.x = 0 side
      const leftZ = nxt.x - mid.x;
      if (leftX * -mid.x + leftZ * -mid.z < 0) {
        const uv = geo.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
        uv.needsUpdate = true;
      }
    }
  }
  // the floating lamps: an even share of them, bobbing on the water
  const keep = share >= 1 ? lamps : lamps.filter((_, i) => Math.floor((i + 1) * share + 1e-9) > Math.floor(i * share + 1e-9));
  let body = null;
  let fire = null;
  const seeds = keep.map(([x, , z]) => flameSeed(x, z));
  if (keep.length) {
    body = new THREE.InstancedMesh(lampGeometry(), materials.paint({ color: '#c9963f', rim: 1.2, ink: 0.2, brush: 0.15 }), keep.length);
    body.name = 'floating-lamps';
    body.userData.sharedGeometry = true;
    body.userData.dynamic = true;
    body.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    body.frustumCulled = false;
    group.add(body);
    fire = createFlameLayer({ cap: keep.length * 2, tier: () => materials.quality, shared });
    fire.mesh.name = 'floating-lamp-flames';
    fire.mesh.userData.dynamic = true;
    fire.mesh.renderOrder = 2;
    group.add(fire.mesh);
  }
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const up = new THREE.Vector3();
  const bob = { y: 0, rx: 0, rz: 0, dx: 0, dz: 0 };
  const place = (time) => {
    if (!body) return;
    fire.begin();
    for (let i = 0; i < keep.length; i++) {
      const [x, y, z, s] = keep[i];
      lampBob(time, seeds[i], bob);
      e.set(bob.rx, 0, bob.rz);
      q.setFromEuler(e);
      pos.set(x + bob.dx, y + bob.y, z + bob.dz);
      scl.set(s, s, s);
      m.compose(pos, q, scl);
      body.setMatrixAt(i, m);
      // the wick rides the tilt: 0.6 s up the lamp's own axis
      up.set(0, 0.6 * s, 0).applyQuaternion(q);
      const fx = pos.x + up.x;
      const fy = pos.y + up.y;
      const fz = pos.z + up.z;
      fire.halo(fx, fy, fz, 0.17 * s, seeds[i], FLAME_KIND.lamp, 1, FLAME_TONE.candle);
      fire.flame(fx, fy, fz, 0.17 * s, seeds[i], FLAME_KIND.lamp, -bob.rz * 0.8, 0.85 * (0.88 + seeds[i] * 0.3), 1, FLAME_TONE.candle);
    }
    body.instanceMatrix.needsUpdate = true;
    fire.end();
  };
  place(0);
  return {
    group,
    lamps: keep.length,
    update(dt, time) {
      place(time);
    },
    dispose() {
      group.removeFromParent();
      for (const o of owned) o.dispose();
      body?.dispose();
      fire?.dispose();
    },
  };
}
