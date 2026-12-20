// Floating motes (WORLD agent): embers and dust drifting up through the light, one THREE.Points draw, moved in the vertex shader (no per-frame
// CPU work). Soft painted dots with normal blending (no additive glow). Count per tier: quality.dust (0 on low = not built).
import * as THREE from 'three';
import { prng } from '../textures.js';

const VERT = /* glsl */ `
uniform float uTime;
uniform float uSize;
attribute vec4 seed;
varying float vFade;
void main() {
  // rise and wrap over 7 m, sway a little
  float h = mod(position.y + uTime * (0.25 + seed.x * 0.35), 7.0);
  vec3 p = vec3(position.x + sin(uTime * 0.6 + seed.y * 6.28) * 0.4, h, position.z + cos(uTime * 0.5 + seed.z * 6.28) * 0.4);
  vFade = smoothstep(0.0, 1.0, h) * smoothstep(7.0, 4.5, h);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.6 + seed.w) * (20.0 / max(1.0, -mv.z));
}
`;
const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uExposure;
varying float vFade;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.2, length(q)) * vFade * 0.75;
  if (a < 0.02) discard;
  gl_FragColor = vec4(uColor * uExposure, a);
  #include <colorspace_fragment>
}
`;

/** count motes over a rect { x0, z0, x1, z1 }, colour (embers in Paataala, warm dust in the hall). */
export function createDust(materials, { count = 60, rect = { x0: -14, z0: -11, x1: 14, z1: 11 }, color = '#ffb27a', size = 3 } = {}) {
  if (!(count > 0)) return null;
  const r = prng(77);
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = rect.x0 + r() * (rect.x1 - rect.x0);
    pos[i * 3 + 1] = r() * 7;
    pos[i * 3 + 2] = rect.z0 + r() * (rect.z1 - rect.z0);
    seed.set([r(), r(), r(), r()], i * 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3((rect.x0 + rect.x1) / 2, 3.5, (rect.z0 + rect.z1) / 2), Math.hypot(rect.x1 - rect.x0, rect.z1 - rect.z0) / 2 + 4);
  const mat = new THREE.ShaderMaterial({
    name: 'ew-dust',
    uniforms: { uTime: materials.shared.uTime, uExposure: materials.shared.uExposure, uColor: { value: new THREE.Color(color) }, uSize: { value: size } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
  });
  const pts = new THREE.Points(g, mat);
  pts.name = 'dust';
  pts.renderOrder = 5;
  pts.userData.ownMaterial = mat;
  return pts;
}
