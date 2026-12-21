// Low mist (ambient lead): a few large translucent mist sheets lying low over the river Vaitarani (the hall) and in the abyss under the
// near edge (Paataala), as ONE instanced draw. Painted, not soft: the density is value noise cut into three flat bands with crisp edges,
// eaten at its rim by noise, drifting slowly along the edge, and each sheet breathes on its own slow loop (~4.6 s, random start: the
// reference's ground fog is a 4.6 s hand-drawn loop). Knob: quality.mist (sheets per room; 0 = none).
import * as THREE from 'three';
import { pointsAlong, wallRuns } from '../arena/geometry.js';
import { rngOf } from './layout.js';
import { noiseTexture } from './noise.js';

const STRIDE = 12;

/**
 * Where a room's mist sheets lie: along its near edges, beyond them (over the hall's river, down in Paataala's abyss). Pure.
 * Returns [{ x, y, z, w (m along the edge), d (m across), ang (rad: the long axis is (cos ang, -sin ang) on the floor), seed, alpha }].
 */
export function mistSheets(ch, count, { realm = 'hall', arrival = false } = {}) {
  if (!(count > 0) || !ch?.floor?.length) return [];
  const r = rngOf((ch.seed || 1) * 71 + 3);
  const hall = realm === 'hall';
  const runs = wallRuns(ch.floor).filter((w) => w.side === 'near' || (arrival && w.side === 'side'));
  const spots = [];
  for (const run of runs) {
    for (const p of pointsAlong(run, hall ? 5.5 : 6, 1.0)) {
      const o = hall ? 3.6 + r() * 1.8 : 3.2 + r() * 2.2;
      spots.push({
        x: p.x + run.nx * o,
        z: p.z + run.nz * o,
        y: hall ? -1.12 + 0.18 + r() * 0.25 : -1.7 - r() * 0.8,
        w: hall ? 10 + r() * 4 : 8 + r() * 3,
        d: hall ? 3.6 + r() * 1.6 : 3.8 + r() * 1.6,
        ang: Math.atan2(-(run.z1 - run.z0), run.x1 - run.x0),
        seed: r(),
        alpha: (0.8 + r() * 0.3) * (hall ? 1 : 0.7), // the abyss is darker: the same mist would read as a cloud
      });
    }
  }
  // an even pick along the edges when the tier wants fewer than there are spots
  if (count >= spots.length) return spots;
  return Array.from({ length: count }, (_, i) => spots[Math.floor(((i + 0.5) * spots.length) / count)]);
}

const VERT = /* glsl */ `
attribute vec4 m0; // x, y, z, angle
attribute vec4 m1; // w, d, seed, alpha
attribute vec4 m2; // tint, -, -, -
uniform float uTime;
varying vec2 vUv;
varying vec4 vI; // seed, alpha, loop (0..1), tint
varying vec3 vWorld;
varying vec2 vP;
void main() {
  vec2 q = position.xy; // -0.5..0.5
  float c = cos(m0.w);
  float s = sin(m0.w);
  vec2 l = vec2(q.x * m1.x, q.y * m1.y);
  // the sheet lies flat: its long axis turned by angle about y
  vec3 p = vec3(m0.x + l.x * c + l.y * s, m0.y, m0.z - l.x * s + l.y * c);
  float loop = fract(uTime / (4.2 + m1.z * 0.9) + m1.z * 7.0);
  vUv = q + 0.5;
  vP = l;
  vI = vec4(m1.z, m1.w, loop, m2.x);
  vWorld = p;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.z += 0.05;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uExposure;
uniform vec3 uFogColor;
uniform vec4 uFog;
uniform vec3 uCol[2];
uniform sampler2D uNoise; // ambient/noise.js: R 8 cells a tile, G 16, B 4
varying vec2 vUv;
varying vec4 vI;
varying vec3 vWorld;
varying vec2 vP;
void main() {
  float t = mod(uTime, 2000.0);
  float seed = vI.x;
  // the sheet's outline: an ellipse eaten by slow noise (nothing to paint well outside it: leave before any texture fetch)
  vec2 e = (vUv - 0.5) * 2.0;
  if (dot(e, e) > 1.6) discard;
  float rim = texture2D(uNoise, (vP * 0.45 + vec2(seed * 31.0, t * 0.05)) / 8.0).r;
  float r = length(e) + (rim - 0.5) * 0.55;
  // drifting density, breathing on its loop (a slow swell and ebb)
  float breathe = 0.5 + 0.5 * sin(vI.z * 6.2832);
  vec2 dp = vP * 0.32 + vec2(t * 0.07 + seed * 17.0, seed * 9.0);
  float n = texture2D(uNoise, dp / 8.0).r * 0.6 + texture2D(uNoise, (dp * 2.3 - vec2(t * 0.05, 0.0)) / 16.0).g * 0.4;
  n += (breathe - 0.5) * 0.12 - smoothstep(0.55, 1.0, r) * 0.45;
  float fw = max(fwidth(n), 1e-3);
  float b1 = smoothstep(0.42 - fw, 0.42 + fw, n);
  float b2 = smoothstep(0.56 - fw, 0.56 + fw, n);
  float b3 = smoothstep(0.7 - fw, 0.7 + fw, n);
  float a = (b1 * 0.1 + b2 * 0.08 + b3 * 0.08) * step(r, 1.0) * vI.y;
  if (a < 0.004) discard;
  vec3 col = mix(uCol[0], uCol[1], b3);
  float fogD = smoothstep(uFog.z, uFog.w, length(cameraPosition - vWorld));
  col = mix(col, uFogColor, fogD * 0.6) * uExposure;
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}`;

/** The mist colours per realm (body, the densest band). */
export const MIST_COLOR = Object.freeze({ hall: ['#8e86c4', '#c9c4ec'], paataala: ['#5e4aa8', '#8c7ad0'] });

/** deps: { shared (materials.shared), count, realm, arrival }. Returns { mesh, dispose() } or null. */
export function buildMist(ch, { shared = null, count = 0, realm = 'hall', arrival = false } = {}) {
  const list = mistSheets(ch, count, { realm, arrival });
  if (!list.length) return null;
  const arr = new Float32Array(list.length * STRIDE);
  list.forEach((s, i) => arr.set([s.x, s.y, s.z, s.ang, s.w, s.d, s.seed, s.alpha, 0, 0, 0, 0], i * STRIDE));
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  const ib = new THREE.InstancedInterleavedBuffer(arr, STRIDE, 1);
  for (let k = 0; k < 3; k++) geo.setAttribute(`m${k}`, new THREE.InterleavedBufferAttribute(ib, 4, k * 4));
  geo.instanceCount = list.length;
  const cols = (MIST_COLOR[realm] || MIST_COLOR.paataala).map((h) => new THREE.Color(h));
  const material = new THREE.ShaderMaterial({
    name: 'ew-mist',
    uniforms: {
      uTime: shared?.uTime || { value: 0 },
      uExposure: shared?.uExposure || { value: 1 },
      uFogColor: shared?.uFogColor || { value: new THREE.Color('#000000') },
      uFog: shared?.uFog || { value: new THREE.Vector4(0, 1, 1e4, 2e4) },
      uCol: { value: cols },
      uNoise: { value: noiseTexture() },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'mist';
  mesh.frustumCulled = false;
  mesh.renderOrder = 0;
  mesh.userData.dynamic = true;
  return {
    mesh,
    count: list.length,
    dispose() {
      mesh.removeFromParent();
      geo.dispose();
      quad.dispose();
      material.dispose();
    },
  };
}
