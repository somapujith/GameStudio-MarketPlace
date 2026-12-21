// Ambient souls (ambient lead): the departed of the hall of Yama and the lost shades of Paataala as ONE instanced draw. Every soul is a
// painted figure from the realm's atlas (assets-source/eternal-wars/ambient/make-souls.py: monochrome value studies, tinted here in hard
// bands per realm) on a screen-facing quad standing on its feet, plus a flat painted contact shadow on the floor (same draw, drawn first).
// ALL motion is in the vertex shader from the shared clock (no CPU work per frame): a small out-of-phase sway and bob, a turn now and
// then, patrols that turn first then move and wait at each end, a queue that shuffles a slot and waits, drifting shades that fade in and
// out along a curve, wisps rising out of the water or the abyss. One uniform with the prince's position makes souls ease out of his way
// (one in ten flinches) and fade where they would stand in front of him. Layout and behaviour tables: layout.js (pure).
import * as THREE from 'three';
import { SOUL_ATLAS } from './atlas.gen.js';

const STRIDE = 20;
const MAX_CELLS = 16;

/** The palettes per realm, two each (ink, deep, mid, light; sRGB hex): pale moonlit souls against the warm hall, violet / teal shades below. */
export const SOUL_PALETTE = Object.freeze({
  hall: Object.freeze([
    ['#1d4a66', '#5cc4cf', '#a4ecec', '#effffc'], // soft teal over indigo ink: the cool light of the departed against the warm hall
    ['#36306a', '#968ce0', '#cfc9f7', '#f8f5ff'], // moonlit lavender
  ]),
  paataala: Object.freeze([
    ['#22104a', '#8656dc', '#c2a0ff', '#f4eaff'], // violet
    ['#0a2e3e', '#22aaac', '#7aeedd', '#e8fffa'], // teal
  ]),
});
export const SOUL_SHADOW = Object.freeze({ hall: '#0a0614', paataala: '#05030c' });

/** Pack a soul list (layout.js) into the instance array: every shadow first (they lie on the floor), then the bodies in list order. Pure. */
export function soulInstances(list) {
  const withShadow = list.filter((s) => s.shadow);
  const count = withShadow.length + list.length;
  const arr = new Float32Array(Math.max(1, count) * STRIDE);
  let n = 0;
  const put = (s, type) => {
    const o = n * STRIDE;
    arr.set([s.ax, s.az, s.bx, s.bz, s.cx, s.cz, s.y, s.h, s.seed, s.beh, s.p0, s.p1, s.cell, s.alpha, s.face, type, s.p2, s.p3, s.tint, 0], o);
    n++;
  };
  for (const s of withShadow) put(s, 1);
  for (const s of list) put(s, 0);
  return { arr, count };
}

const VERT = /* glsl */ `
attribute vec4 s0; // a.xz, b.xz (the path; a stander: a = b)
attribute vec4 s1; // c.xz (the curve's control point), ground y, height (m)
attribute vec4 s2; // seed, behaviour, p0, p1
attribute vec4 s3; // cell, alpha, face (+-1), type (0 body, 1 shadow)
attribute vec4 s4; // p2, p3, tint, -
uniform float uTime;
uniform vec4 uCellUV[${MAX_CELLS}];
uniform vec4 uCellQ[${MAX_CELLS}];
uniform vec4 uPlayer; // x, z, on
varying vec2 vUv;
varying vec2 vQ;
varying vec3 vI; // alpha, tint, type
varying vec3 vWorld;
vec2 bez(vec2 a, vec2 c, vec2 b, float u) { return mix(mix(a, c, u), mix(c, b, u), u); }
void main() {
  vec2 A = s0.xy;
  vec2 B = s0.zw;
  vec2 C = s1.xy;
  float H = s1.w;
  float seed = s2.x;
  float beh = s2.y;
  float p0 = s2.z;
  float p1 = s2.w;
  int cell = int(s3.x + 0.5);
  float face = s3.z;
  float type = s3.w;
  float p2 = s4.x;
  float p3 = s4.y;
  float t = mod(uTime, 3600.0);
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  // every soul sways and breathes a little, never in step with another (the reference: about +-2 px on 2.5-3 s cycles)
  float sw = sin(t * 6.2832 / (2.4 + fract(seed * 5.31) * 0.9) + seed * 40.0);
  float bob = sin(t * 6.2832 / (1.7 + fract(seed * 7.37) * 1.5) + seed * 23.0);
  float breathe = 0.88 + 0.12 * sin(t * 6.2832 / (4.0 + fract(seed * 3.7) * 3.0) + seed * 11.0);
  vec2 pos = A;
  float lift = 0.0;
  float vis = 1.0;
  float dir = face;
  float lean = 0.0;
  float grow = 1.0;
  float sdir = dot(B - A, vec2(0.7071, -0.7071)) >= 0.0 ? 1.0 : -1.0; // a -> b runs right (+1) or left on the screen
  if (beh < 0.5) {
    // STAND: a turn every p0 s for some (the sprite squashes through its edge: a 2D figure turning round), else still
    if (p0 > 0.0) {
      float k = floor((t + p1) / p0);
      float lt = t + p1 - k * p0;
      float d1 = mod(k, 2.0) < 0.5 ? 1.0 : -1.0;
      dir = face * mix(-d1, d1, smoothstep(0.0, 0.45, lt));
    }
    lift = bob * 0.008;
  } else if (beh < 1.5) {
    // PATROL between a and b: wait p2 s, turn (0.4 s), glide over at p0 m/s (quick start, soft landing), wait, turn, glide back
    float M = max(0.5, length(B - A) / max(0.1, p0));
    float leg = p2 + 0.4 + M;
    float lt = mod(t + p1, leg * 2.0);
    float back = step(leg, lt);
    float u = lt - back * leg;
    float m = clamp((u - p2 - 0.4) / M, 0.0, 1.0);
    float e = 1.0 - (1.0 - m) * (1.0 - m);
    pos = bez(A, C, B, mix(e, 1.0 - e, back));
    float go = mix(1.0, -1.0, back);
    dir = face * go * mix(-1.0, 1.0, smoothstep(p2, p2 + 0.4, u));
    float moving = step(0.0001, m) * step(m, 0.9999);
    lean = moving * 0.05 * sdir * go;
    lift = moving * 0.02 * sin(t * 6.0 + seed * 9.0) + bob * 0.008;
  } else if (beh < 2.5) {
    // QUEUE of p2 slots along a -> c -> b, p0 s a slot: shuffle one slot (0.47 of it), wait; fades in at the tail, out at the head
    float k = t / p0 + p1;
    float slot = mod(floor(k), p2);
    float f = fract(k);
    float mv = smoothstep(0.0, 0.47, f);
    pos = bez(A, C, B, (slot + mv) / p2);
    if (slot < 0.5) vis = smoothstep(0.05, 0.45, f);
    if (slot > p2 - 1.5) vis = 1.0 - smoothstep(0.05, 0.45, f);
    float moving = step(0.001, f) * step(f, 0.47);
    lean = moving * 0.035 * sdir;
    lift = bob * 0.008;
  } else if (beh < 3.5) {
    // DRIFT a -> c -> b over p0 s (phase p1), fading in and out at the ends, hovering p3 m with a slow float
    float u = fract(t / p0 + p1);
    pos = bez(A, C, B, u);
    vis = smoothstep(0.0, 0.14, u) * (1.0 - smoothstep(0.84, 1.0, u));
    lift = p3 + 0.07 * sin(t * 6.2832 / (2.6 + fract(seed * 9.1) * 1.6) + seed * 17.0);
    lean = 0.07 * sdir;
  } else {
    // RISE: once every p0 s (phase p1) a wisp rises p2 m out of the water / the dark over p3 of the cycle, growing, then fades
    float u = fract(t / p0 + p1);
    float a = u / max(0.05, p3);
    vis = step(a, 1.0) * smoothstep(0.0, 0.2, a) * (1.0 - smoothstep(0.62, 1.0, a));
    float ac = clamp(a, 0.0, 1.0);
    lift = p2 * (1.0 - (1.0 - ac) * (1.0 - ac));
    pos = mix(A, B, ac);
    grow = 0.65 + 0.35 * clamp(ac * 1.6, 0.0, 1.0);
    lean = 0.12 * sin(t * 2.3 + seed * 30.0);
  }
  // the prince walks among them: they ease out of his way (one in ten flinches), and fade where one would stand in front of him
  if (uPlayer.z > 0.5 && beh < 3.5) {
    vec2 d = pos - uPlayer.xy;
    float dl = length(d);
    pos += (dl > 1e-3 ? d / dl : vec2(0.7071, 0.7071)) * max(0.0, 1.5 - dl) * 0.75;
    if (fract(seed * 13.7) < 0.1) pos += vec2(0.7071, -0.7071) * sin(t * 47.0) * 0.035 * (1.0 - smoothstep(0.5, 1.4, dl));
    d = pos - uPlayer.xy;
    float front = dot(d, vec2(0.7071, 0.7071));
    float lat = abs(dot(d, vec2(0.7071, -0.7071)));
    vis *= 1.0 - 0.65 * step(0.0, front) * (1.0 - smoothstep(0.55, 1.05, lat)) * (1.0 - smoothstep(1.6, 2.6, front));
  }
  vec4 uvr = uCellUV[cell];
  vec4 cq = uCellQ[cell]; // quad w, h, the gap under the feet, the figure's height (units of H)
  vec2 q = position.xy;
  vec3 p;
  float bias;
  if (type < 0.5) {
    float Hs = H * grow;
    vec2 l = vec2(q.x * cq.x * Hs * dir, (q.y + 0.5) * cq.y * Hs - cq.z * Hs);
    float up = max(0.0, l.y) / max(0.05, cq.w * Hs); // 0 at the feet .. 1 at the head
    l.x += (sw * 0.022 * (0.7 + fract(seed * 13.1) * 0.6) + lean) * up * Hs; // the cloth sways from the feet up
    p = vec3(pos.x, s1.z + lift, pos.y) + camR * l.x + camU * l.y;
    vUv = mix(uvr.xy, uvr.zw, q + 0.5);
    vQ = vec2(q.x, up);
    bias = l.y * 0.577 + 0.02; // the depth of an upright figure (camera 30 degrees down): walls behind never cut its head
  } else {
    // the contact shadow: a flat ellipse under the feet, smaller and fainter the higher the soul floats
    float k = 1.0 - clamp(lift / 1.4, 0.0, 0.75);
    float R = H * cq.x * 0.36 * k;
    p = vec3(pos.x + q.x * 2.0 * R, s1.z + 0.02, pos.y + q.y * 2.0 * R);
    vUv = vec2(0.0);
    vQ = q * 2.0;
    vis *= k;
    bias = 0.04;
  }
  vI = vec3(s3.y * vis * breathe, s4.z, type);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.z += bias;
  vWorld = p;
  gl_Position = projectionMatrix * mv;
  if (vI.x < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // hidden this moment: collapsed off screen
}`;

const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform float uReady;
uniform float uExposure;
uniform vec3 uFogColor;
uniform vec4 uFog;
uniform vec3 uPal[8];
uniform vec3 uShadowCol;
varying vec2 vUv;
varying vec2 vQ;
varying vec3 vI;
varying vec3 vWorld;
void main() {
  float alpha = vI.x * uReady;
  vec3 col;
  float a;
  float add = 0.0;
  if (vI.z < 0.5) {
    vec4 tx = texture2D(uMap, vUv);
    if (tx.a < 0.08) discard;
    float v = tx.r;
    // the painted value in the realm's hard bands: ink, deep, mid, light
    int o = vI.y > 0.5 ? 4 : 0;
    float fw = 0.025;
    float b1 = smoothstep(0.3 - fw, 0.3 + fw, v);
    float b2 = smoothstep(0.56 - fw, 0.56 + fw, v);
    float b3 = smoothstep(0.8 - fw, 0.8 + fw, v);
    col = mix(uPal[o], uPal[o + 1], b1);
    col = mix(col, uPal[o + 2], b2);
    col = mix(col, uPal[o + 3], b3);
    // a translucent shroud over firmer ink; the hem dissolves in two hard steps (no airbrush). The lighter bands are partly ADDED
    // (flat, hard-edged, never blurred): the figure reads as cool light without a glow
    float body = mix(0.74, 0.46, b1) + 0.08 * b2 + 0.14 * b3;
    float hem = mix(0.3, 1.0, step(0.07, vQ.y)) * mix(0.68, 1.0, step(0.16, vQ.y));
    a = smoothstep(0.3, 0.62, tx.a) * body * hem * alpha;
    add = 0.25 * b2 + 0.2 * b3;
  } else {
    // the shadow: two flat translucent rings, a crisp painted edge
    float r = length(vQ);
    float fw = max(fwidth(r), 1e-3);
    a = (1.0 - smoothstep(1.0 - fw, 1.0, r)) * (0.2 + 0.16 * (1.0 - smoothstep(0.56 - fw, 0.56 + fw, r))) * alpha;
    col = uShadowCol;
  }
  if (a < 0.004) discard;
  float fogD = smoothstep(uFog.z, uFog.w, length(cameraPosition - vWorld));
  col = mix(col, uFogColor, fogD * 0.7) * uExposure;
  gl_FragColor = vec4(col * a, a * (1.0 - add));
  #include <colorspace_fragment>
}`;

const atlasCache = new Map(); // url -> { tex, ready }

/** The realm's soul atlas texture (loaded once, kept for the session: two small images). onReady fires when it is usable. */
function atlasTexture(url, onReady) {
  let e = atlasCache.get(url);
  if (!e) {
    e = { tex: null, ready: false, waiters: [] };
    atlasCache.set(url, e);
    e.tex = new THREE.TextureLoader().load(
      url,
      () => {
        e.ready = true;
        for (const f of e.waiters.splice(0)) f();
      },
      undefined,
      () => {
        e.failed = true;
      },
    );
    e.tex.colorSpace = THREE.NoColorSpace; // the VALUE is data, not a colour
    e.tex.anisotropy = 2;
  }
  if (e.ready) onReady();
  else e.waiters.push(onReady);
  return e.tex;
}

/**
 * The souls of a room as one mesh: list from layout.js (already chosen for the tier and sorted far to near). opts: { realm ('hall' |
 * 'paataala'), shared (materials.shared: uTime, uExposure, uFog, uFogColor) }. Returns { mesh, setPlayer(x, z, on), dispose() } or null.
 */
export function buildSouls(list, { realm = 'hall', shared = null } = {}) {
  if (!list?.length) return null;
  const atlas = SOUL_ATLAS[realm] || SOUL_ATLAS.paataala;
  const { arr, count } = soulInstances(list);
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  const ib = new THREE.InstancedInterleavedBuffer(arr, STRIDE, 1);
  for (let k = 0; k < 5; k++) geo.setAttribute(`s${k}`, new THREE.InterleavedBufferAttribute(ib, 4, k * 4));
  geo.instanceCount = count;
  const cellUV = [];
  const cellQ = [];
  for (let i = 0; i < MAX_CELLS; i++) {
    const c = atlas.cells[i] || atlas.cells[0];
    cellUV.push(new THREE.Vector4(...c.uv));
    cellQ.push(new THREE.Vector4(c.w, c.h, c.foot, c.fig));
  }
  const pal = [];
  for (const set of SOUL_PALETTE[realm] || SOUL_PALETTE.paataala) for (const hex of set) pal.push(new THREE.Color(hex));
  const uniforms = {
    uTime: shared?.uTime || { value: 0 },
    uExposure: shared?.uExposure || { value: 1 },
    uFogColor: shared?.uFogColor || { value: new THREE.Color('#000000') },
    uFog: shared?.uFog || { value: new THREE.Vector4(0, 1, 1e4, 2e4) },
    uMap: { value: null },
    uReady: { value: 0 },
    uCellUV: { value: cellUV },
    uCellQ: { value: cellQ },
    uPlayer: { value: new THREE.Vector4(0, 0, 0, 0) },
    uPal: { value: pal },
    uShadowCol: { value: new THREE.Color(SOUL_SHADOW[realm] || SOUL_SHADOW.paataala) },
  };
  const material = new THREE.ShaderMaterial({
    name: 'ew-souls',
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'souls';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1; // before the flames (2): a lamp in front of a soul draws over it
  mesh.userData.dynamic = true; // they move: never projected into a painted plate
  mesh.userData.ownMaterial = material;
  let alive = true;
  let fadeFrom = -1;
  uniforms.uMap.value = atlasTexture(atlas.url, () => {
    if (alive) fadeFrom = 0;
  });
  return {
    mesh,
    count: list.length,
    /** The prince's floor position (on = false: nobody to make way for). Once per frame. */
    setPlayer(x, z, on = true) {
      uniforms.uPlayer.value.set(x, z, on ? 1 : 0, 0);
    },
    /** Per frame: the fade-in once the atlas has arrived. */
    update(dt) {
      if (fadeFrom >= 0 && uniforms.uReady.value < 1) uniforms.uReady.value = Math.min(1, uniforms.uReady.value + dt / 0.6);
    },
    dispose() {
      alive = false;
      mesh.removeFromParent();
      geo.dispose();
      quad.dispose();
      material.dispose();
    },
  };
}
