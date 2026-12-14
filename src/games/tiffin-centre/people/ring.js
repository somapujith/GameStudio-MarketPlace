// The patience ring on the ground in front of a customer's feet, as ONE draw: the dark coin, its gold edge and the coloured arc that empties as patience
// runs out (the procedural customers drew the same picture with three meshes). One small ShaderMaterial program shared by every ring.
import { Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial } from 'three';

let geo = null;
const C_GREEN = new Color('#3ddc84');
const C_AMBER = new Color('#ffb02e');
const C_RED = new Color('#ef3b2d');

/** Patience 0..1 -> the arc colour (green, amber, red), as in models/customers.js. */
export function patienceColor(f, out) {
  if (f > 0.5) return out.copy(C_AMBER).lerp(C_GREEN, (f - 0.5) / 0.5);
  return out.copy(C_RED).lerp(C_AMBER, Math.min(1, f / 0.5));
}

const VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAG = /* glsl */ `
uniform float uFill;
uniform float uOpacity;
uniform vec3 uColor;
uniform vec3 uCoin;
uniform vec3 uEdge;
varying vec2 vP;
void main() {
  float r = length(vP);
  if (r > 0.485) discard;
  float aa = 0.006;
  // the coin (dark, translucent), the gold edge, the arc: clockwise from the far side as seen from above
  vec4 c = vec4(uCoin, 0.55);
  float edge = smoothstep(0.44 - aa, 0.44, r);
  c = mix(c, vec4(uEdge, 1.0), edge);
  float a = atan(vP.x, -vP.y) / 6.2831853;
  a = a < 0.0 ? a + 1.0 : a;
  float inArc = step(a, uFill) * smoothstep(0.31 - aa, 0.31, r) * (1.0 - smoothstep(0.41, 0.41 + aa, r));
  c = mix(c, vec4(uColor, uOpacity), inArc);
  gl_FragColor = c;
  #include <colorspace_fragment>
}`;

/** createPatienceRing() -> { mesh, set(patience, t), dispose } (the mesh lies flat; place it at y ~0.03 under the person). */
export function createPatienceRing() {
  if (!geo) geo = new PlaneGeometry(0.97, 0.97).rotateX(-Math.PI / 2);
  const mat = new ShaderMaterial({
    name: 'patience-ring',
    uniforms: { uFill: { value: 1 }, uOpacity: { value: 0.95 }, uColor: { value: C_GREEN.clone() }, uCoin: { value: new Color('#241a14') }, uEdge: { value: new Color('#ffc83d') } },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    fog: false,
  });
  mat.toneMapped = false;
  const mesh = new Mesh(geo, mat);
  mesh.name = 'patience-ring';
  mesh.renderOrder = 2;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return {
    mesh,
    set(f, t) {
      const p = Math.max(0, Math.min(1, Number(f) || 0));
      mat.uniforms.uFill.value = p;
      patienceColor(p, mat.uniforms.uColor.value);
      const low = p < 0.25;
      const pulse = low ? 1 + 0.07 * Math.sin(t * 11) : 1;
      mesh.scale.set(pulse, 1, pulse);
      mesh.rotation.y = p < 0.1 ? Math.sin(t * 40) * 0.05 : 0;
      mat.uniforms.uOpacity.value = low ? 0.7 + 0.3 * Math.sin(t * 11) : 0.95;
    },
    dispose() {
      mat.dispose();
      mesh.removeFromParent();
    },
  };
}
