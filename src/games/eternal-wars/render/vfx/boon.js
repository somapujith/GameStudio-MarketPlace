// Eternal Wars (vfx): a god's gift ARRIVING in a cleared chamber and being TAKEN. Used by pickups.js for every reward; the blessing
// (and Soma / forge) rewards get the whole show, the plain ones (lotus, coins ...) the beam, the shock ring and the floor light.
//
//   arrival  a beam of the giver's light falls from the sky (0.35 s, a hot comet head), lands with a flash and a shock ring on the floor,
//            a painted yantra is drawn on the floor under it (a quill-like sweep, then it turns slowly: lotus rings one way, the inner
//            star the other, the square gates hold still), the orb pops out with an overshoot and hovers, breathing, a wheel of short
//            rays flickering round it; motes rise from the yantra, sparks run down the thread of light that stays, now and then a spark
//            is flung from the orb; a pool of the giver's light lies on the floor.
//   take     the orb swells, the motes are pulled in, then everything collapses into it: the rays retract, the orb shrinks to a point
//            and pops (a star flash + a quick second ring), the thread snaps upward, the yantra spins fast and fades.
//
// Four draw calls (floor, beam, orb, sparks), no per-frame allocation: every motion is computed in the shaders from a few uniforms,
// the particles are 56 instanced quads whose paths come from per-instance seeds. The envelope (what is how big / bright when) is the
// pure boonEnvelope() below, unit-tested in boon.test.js. Reduced motion: no fall, no flash, no ring, no flicker; things fade.
import * as THREE from 'three';
import { VIEW_YAW } from '../../game/config.js';

export const BOON_T = Object.freeze({
  drop: 0.35, // the beam's fall (s)
  take: 0.85, // from the take to fully gone (s)
  beamH: 11, // how high the beam starts (m): just above the top of the view, so the whole fall is seen
  orbY: 1.15, // the orb's hover height (m)
});

const c01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const outC = (t) => 1 - (1 - t) * (1 - t) * (1 - t);
const inC = (t) => t * t * t;
const outBack = (t) => {
  const s = 2.2;
  const u = t - 1;
  return 1 + (s + 1) * u * u * u + s * u * u;
};

/**
 * The choreography (PURE). a: seconds since the gift appeared; k: seconds since it was taken (< 0: not taken); reduced: reduced motion.
 * Fills and returns `o`: beamDrop (0..1 of the fall done), beamLift (0..1 of the beam snapped away from the bottom), beamW (m, the core's
 * width), beamA, flash (0..1 the landing flash), ring / ringA (the shock ring radius m / alpha), orbS (the orb's scale), rays (0..1 length),
 * sigilDraw (0..1 the yantra's sweep), sigilA, glowA (the floor light), motes (0..1), pull (0..1 motes drawn into the orb), pop (0..1 the
 * take flash), ring2 / ring2A (the take ring), spin (the yantra's speed multiplier), done (fully gone after a take).
 */
export function boonEnvelope(a, k = -1, reduced = false, o = {}) {
  const D = BOON_T.drop;
  const t = Math.max(0, a);
  if (reduced) {
    const f = c01(t / 0.45);
    o.beamDrop = 1;
    o.beamLift = 0;
    o.beamW = 0.07;
    o.beamA = 0.5 * f;
    o.flash = 0;
    o.ring = 0;
    o.ringA = 0;
    o.orbS = f;
    o.rays = f;
    o.sigilDraw = 1;
    o.sigilA = f;
    o.glowA = 0.75 * f;
    o.motes = f;
  } else {
    const land = t - D; // time since the beam touched the floor
    const fell = land >= 0;
    o.beamDrop = fell ? 1 : Math.pow(c01(t / D), 1.15);
    o.beamLift = 0;
    o.beamW = fell ? 0.07 + 0.38 * Math.exp(-land * 4.5) : 0.24;
    o.beamA = fell ? 0.6 + 0.4 * Math.exp(-land * 3) : 1;
    o.flash = fell ? Math.exp(-land * 9) : 0;
    o.ring = fell ? 0.3 + 3.1 * outC(c01(land / 0.6)) : 0;
    o.ringA = fell ? Math.pow(1 - c01(land / 0.6), 1.5) : 0;
    o.orbS = fell ? outBack(c01(land / 0.32)) : 0;
    o.rays = fell ? outC(c01((land - 0.06) / 0.45)) : 0;
    o.sigilDraw = fell ? c01((land - 0.04) / 0.85) : 0;
    o.sigilA = fell ? c01(land / 0.35) : 0;
    o.glowA = fell ? 0.75 + 0.7 * Math.exp(-land * 3) : 0.5 * o.beamDrop * o.beamDrop; // the spot brightens as the light falls toward it
    o.motes = fell ? c01((land - 0.15) / 0.6) : 0;
  }
  o.pull = 0;
  o.pop = 0;
  o.ring2 = 0;
  o.ring2A = 0;
  o.burst = 0;
  o.burstA = 0;
  o.spin = 1;
  o.done = false;
  if (k >= 0) {
    if (reduced) {
      const f = 1 - c01(k / 0.4);
      o.orbS *= f;
      o.rays *= f;
      o.beamA *= f;
      o.sigilA *= f;
      o.glowA *= f;
      o.motes *= f;
      o.pull = c01(k / 0.4);
    } else {
      const swell = k < 0.16 ? 1 + 0.35 * outC(k / 0.16) : 1.35 * (1 - inC(c01((k - 0.16) / 0.16)));
      o.orbS *= swell;
      o.rays *= k < 0.16 ? 1 + 0.35 * outC(k / 0.16) : 1 - outC(c01((k - 0.16) / 0.14));
      o.pull = outC(c01(k / 0.3));
      o.motes *= 1 - c01((k - 0.25) / 0.1);
      o.beamLift = inC(c01((k - 0.12) / 0.3));
      o.beamW *= 1 - 0.7 * c01((k - 0.1) / 0.3);
      o.beamA = Math.min(1, o.beamA + 0.6 * Math.exp(-k * 6)); // it flares as the gift is pulled up it
      o.pop = k >= 0.3 ? Math.exp(-(k - 0.3) * 9) : 0;
      o.ring2 = k >= 0.3 ? 0.2 + 2.3 * outC(c01((k - 0.3) / 0.42)) : 0;
      o.ring2A = k >= 0.3 ? 1 - c01((k - 0.3) / 0.42) : 0;
      o.burst = k >= 0.28 ? outC(c01((k - 0.28) / 0.32)) : 0; // rays of light thrown out from the point where it vanished
      o.burstA = k >= 0.28 ? 1 - c01((k - 0.28) / 0.4) : 0;
      o.sigilA *= 1 - c01((k - 0.25) / 0.55);
      o.glowA *= 1 - c01((k - 0.2) / 0.5);
      o.spin = 1 + 16 * outC(c01(k / 0.35)) * (1 - c01((k - 0.4) / 0.45));
      o.flash = 0;
      o.ringA = 0;
    }
    o.done = k >= (reduced ? 0.45 : BOON_T.take);
  }
  return o;
}

// ---------------------------------------------------------------- the yantra, drawn once on a canvas
// R = the lines of light, G = the wash inside the petals, B = the ink under the lines (a little wider): the floor shader tints them.
export const SIGIL_PX = 512;

function drawYantra(g, pass, S) {
  const c = S / 2;
  const R = S * 0.47; // the outer edge of the square gates
  const lw = (w) => (pass === 'ink' ? w * 2.6 + 9 : w * 2.6);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = '#fff';
  g.fillStyle = '#fff';
  const circle = (r, w) => {
    g.lineWidth = lw(w);
    g.beginPath();
    g.arc(c, c, r, 0, Math.PI * 2);
    g.stroke();
  };
  const petals = (n, r0, r1, w, rot, fill) => {
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2;
      const half = (Math.PI / n) * 0.92;
      const ax = Math.cos(a);
      const ay = Math.sin(a);
      const b0x = c + Math.cos(a - half) * r0;
      const b0y = c + Math.sin(a - half) * r0;
      const b1x = c + Math.cos(a + half) * r0;
      const b1y = c + Math.sin(a + half) * r0;
      const tx = c + ax * r1;
      const ty = c + ay * r1;
      const bulge = (r1 - r0) * 0.62;
      const m = r0 + (r1 - r0) * 0.45;
      g.beginPath();
      g.moveTo(b0x, b0y);
      g.quadraticCurveTo(c + Math.cos(a - half * 1.05) * (m + bulge * 0.4), c + Math.sin(a - half * 1.05) * (m + bulge * 0.4), tx, ty);
      g.quadraticCurveTo(c + Math.cos(a + half * 1.05) * (m + bulge * 0.4), c + Math.sin(a + half * 1.05) * (m + bulge * 0.4), b1x, b1y);
      if (pass === 'wash' && fill) g.fill();
      else if (pass !== 'wash') {
        g.lineWidth = lw(w);
        g.stroke();
        // the petal's midrib
        g.lineWidth = lw(w * 0.45);
        g.beginPath();
        g.moveTo(c + ax * (r0 + (r1 - r0) * 0.25), c + ay * (r0 + (r1 - r0) * 0.25));
        g.lineTo(c + ax * (r0 + (r1 - r0) * 0.7), c + ay * (r0 + (r1 - r0) * 0.7));
        g.stroke();
      }
    }
  };
  const tri = (r, up, w) => {
    g.lineWidth = lw(w);
    g.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = (up ? -Math.PI / 2 : Math.PI / 2) + (i / 3) * Math.PI * 2;
      const x = c + Math.cos(a) * r;
      const y = c + Math.sin(a) * r;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.closePath();
    if (pass === 'wash') g.fill();
    else g.stroke();
  };
  // inner star (interlocking triangles) and the bindu ring
  if (pass !== 'wash') {
    circle(R * 0.08, 3);
    tri(R * 0.3, true, 3.5);
    tri(R * 0.3, false, 3.5);
    tri(R * 0.2, true, 2.5);
    tri(R * 0.2, false, 2.5);
    circle(R * 0.36, 4);
  } else {
    g.globalAlpha = 0.5;
    tri(R * 0.3, true, 0);
    tri(R * 0.3, false, 0);
    g.globalAlpha = 1;
  }
  // eight petals, then sixteen
  petals(8, R * 0.37, R * 0.56, 3.5, -Math.PI / 2, true);
  if (pass !== 'wash') {
    circle(R * 0.585, 4.5);
    circle(R * 0.615, 2);
  }
  petals(16, R * 0.62, R * 0.74, 2.6, -Math.PI / 2 + Math.PI / 16, true);
  if (pass !== 'wash') {
    circle(R * 0.765, 4);
    circle(R * 0.79, 1.8);
    // ticks round the rim
    g.lineWidth = lw(1.8);
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const r0 = R * 0.79;
      const r1 = R * (i % 4 === 0 ? 0.845 : 0.815);
      g.beginPath();
      g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
      g.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
      g.stroke();
    }
    // the bhupura: the square with a gate on each side (stays still, along the floor's grid)
    const s = R * 0.88;
    const gw = R * 0.18;
    const gd = R * 0.1;
    for (const inset of [0, R * 0.05]) {
      const q = s - inset;
      g.lineWidth = lw(inset ? 2 : 3.5);
      g.beginPath();
      for (let side = 0; side < 4; side++) {
        // walk each side clockwise with its gate notch in the middle
        const pts = [
          [-q, -q],
          [-gw, -q],
          [-gw, -q - gd + inset],
          [gw, -q - gd + inset],
          [gw, -q],
          [q, -q],
        ];
        const ca = Math.cos((side * Math.PI) / 2);
        const sa = Math.sin((side * Math.PI) / 2);
        pts.forEach(([x, y], i) => {
          const X = c + x * ca - y * sa;
          const Y = c + x * sa + y * ca;
          if (i === 0 && side === 0) g.moveTo(X, Y);
          else g.lineTo(X, Y);
        });
      }
      g.closePath();
      g.stroke();
    }
  }
}

let yantraCache = null;
/** The yantra texture (built once per page; null without a DOM). */
function yantraTexture() {
  if (yantraCache) return yantraCache;
  if (typeof document === 'undefined') return null;
  const S = SIGIL_PX;
  const passes = {};
  for (const pass of ['line', 'wash', 'ink']) {
    const cv = document.createElement('canvas');
    cv.width = S;
    cv.height = S;
    const g = cv.getContext('2d');
    if (!g) return null;
    drawYantra(g, pass, S);
    passes[pass] = g.getImageData(0, 0, S, S).data;
  }
  const out = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    out[i * 4] = passes.line[i * 4 + 3];
    out[i * 4 + 1] = passes.wash[i * 4 + 3];
    out[i * 4 + 2] = passes.ink[i * 4 + 3];
    out[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.flipY = false;
  tex.needsUpdate = true;
  yantraCache = tex;
  return tex;
}

// ---------------------------------------------------------------- shaders
const BLEND = {
  transparent: true,
  depthWrite: false,
  depthTest: true,
  premultipliedAlpha: true,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  fog: false,
};

const FLOOR_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
// the floor: the pool of light, the yantra (3 samples turning at their own speeds), the shock rings and the landing flash
const FLOOR_FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform vec3 uColor;
uniform vec3 uLight;
uniform vec3 uInk;
uniform float uTime, uRotA, uRotB, uDraw, uSigil, uGlow, uRing, uRingA, uRing2, uRing2A, uFlash, uRadius, uHasSigil;
varying vec2 vP;
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
void main() {
  // vP: metres on the floor (x right, y = -z: the plane lies on the floor)
  float r = length(vP);
  vec3 col = vec3(0.0);
  float a = 0.0;
  // the pool of light: painted in flat bands, breathing
  float breath = 0.9 + 0.1 * sin(uTime * 2.2);
  float g = exp(-r / (0.95 * breath)) * uGlow;
  float band = floor(g * 4.0 + 0.5) / 4.0;
  col += uColor * mix(g, band, 0.55) * 0.5;
  // the yantra
  if (uHasSigil > 0.5 && r < uRadius * 1.02) {
    vec2 q = vP / (2.0 * uRadius);
    float rn = r / uRadius;
    vec2 qa = rot(q, uRotA);
    vec2 qb = rot(q, uRotB);
    vec3 sa = texture2D(uTex, qa + 0.5).rgb;
    vec3 sb = texture2D(uTex, qb + 0.5).rgb;
    vec3 sc = texture2D(uTex, q + 0.5).rgb;
    float inner = 1.0 - smoothstep(0.355, 0.37, rn * 0.94);
    float outer = smoothstep(0.80, 0.815, rn * 0.94);
    vec3 s = mix(mix(sb, sa, inner), sc, outer);
    // drawn in like a quill: an angular sweep, the inner star first
    float ang = fract(atan(vP.x, -vP.y) / 6.2831853 + 1.0);
    float sweep = uDraw * 1.25 - rn * 0.25;
    float drawn = smoothstep(ang - 0.03, ang, sweep);
    float ink = s.b * drawn * uSigil;
    float line = s.r * drawn * uSigil;
    float wash = s.g * drawn * uSigil;
    float shimmer = 0.82 + 0.18 * sin(uTime * 3.0 - rn * 9.0);
    // ink first (it darkens the floor), then light on top
    a += ink * 0.55;
    col = col * (1.0 - ink * 0.55) + uInk * ink * 0.55;
    col += uColor * wash * 0.22;
    a += wash * 0.08;
    col += mix(uLight, uColor, 0.45) * line * shimmer * 1.3;
  }
  // the shock rings
  float w1 = 0.07 + 0.16 * (1.0 - uRingA);
  float r1 = (1.0 - smoothstep(0.0, w1, abs(r - uRing))) * uRingA;
  float t1 = (1.0 - smoothstep(0.0, w1 * 3.0, uRing - r)) * step(r, uRing) * uRingA * 0.35;
  float w2 = 0.06 + 0.1 * (1.0 - uRing2A);
  float r2 = (1.0 - smoothstep(0.0, w2, abs(r - uRing2))) * uRing2A;
  col += (uLight * 1.2 + vec3(0.25)) * (r1 + r2) + uColor * t1;
  // the landing flash on the floor
  col += (uLight + vec3(0.4)) * exp(-r * 2.2) * uFlash * 1.6;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  #include <colorspace_fragment>
}`;

// the beam: a vertical plane turned to face the camera; y in metres above the floor
const BEAM_VERT = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const BEAM_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uLight;
uniform float uTime, uBottom, uW, uA, uHead, uH;
varying vec2 vP;
void main() {
  float y = vP.y;
  if (y < uBottom - (uHead > 0.0 ? 0.7 : 0.0)) discard;
  float ax = abs(vP.x);
  float w = max(uW, 0.001);
  // a hard core of white light, a painted halo in two flat steps, a soft falloff beyond
  float core = 1.0 - smoothstep(w * 0.16, w * 0.24, ax);
  float halo1 = 1.0 - smoothstep(w * 0.42, w * 0.47, ax);
  float halo2 = exp(-ax / (w * 0.9 + 0.02));
  float flick = 0.78 + 0.22 * sin(y * 2.7 - uTime * 41.0) * sin(y * 0.9 + uTime * 17.0);
  float ripple = 0.85 + 0.15 * sin(y * 11.0 - uTime * 25.0);
  float top = 1.0 - smoothstep(uH * 0.55, uH, y);
  float foot = smoothstep(uBottom, uBottom + 0.12, y);
  float edge = 1.0 - smoothstep(0.5, 0.78, ax); // nothing at the quad's sides
  vec3 col = (uLight * 1.35 * core + uColor * (halo1 * 0.45 + halo2 * 0.35) * ripple) * flick * top * foot * edge * uA;
  // the falling head: a hot round comet at the bottom of the beam while it drops, its tail fading up the beam
  float dy = y - uBottom;
  float blob = exp(-length(vec2(ax, dy < 0.0 ? dy * 1.6 : dy * 0.35)) / 0.2);
  float tail = exp(-max(dy, 0.0) * 1.4) * (1.0 - smoothstep(w * 0.5, w * 2.0, ax)) * step(0.0, dy);
  col += (uLight * 1.6 + vec3(0.3)) * (blob * 1.6 + tail) * uHead * edge;
  gl_FragColor = vec4(col, 0.0);
  #include <colorspace_fragment>
}`;

// a camera-facing quad (orthographic camera: offset in view space)
const SPRITE_VERT = /* glsl */ `
uniform float uSize;
varying vec2 vP;
void main() {
  vP = position.xy * uSize;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += vP;
  gl_Position = projectionMatrix * mv;
}`;
// the orb: a white-hot disc with an eight-spoked wheel in it, an ink rim, a ring of the giver's colour, a halo in flat steps, a wheel of
// rays that flicker and turn, the flashes
const ORB_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uLight;
uniform vec3 uInk;
uniform float uTime, uScale, uRays, uFlash, uPop, uSpin, uHalo, uSize, uBurst, uBurstA;
varying vec2 vP;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  vec2 p = vP;
  float r = length(p);
  float s = max(uScale, 0.0001);
  float R0 = 0.27 * s;
  vec3 col = vec3(0.0);
  float a = 0.0;
  float ang = atan(p.y, p.x);
  // rays: ten short spikes and seven long thin ones turning the other way
  float rays = 0.0;
  for (int k = 0; k < 2; k++) {
    float n = k == 0 ? 10.0 : 7.0;
    float sp = k == 0 ? uSpin : -uSpin * 0.6;
    float sec = 6.2831853 / n;
    float x = ang - sp;
    float i = floor(x / sec + 0.5);
    float local = x - i * sec;
    float h = hash(i + float(k) * 31.0);
    float fl = 0.7 + 0.3 * sin(uTime * (6.0 + 6.0 * h) + h * 40.0);
    float len = (k == 0 ? (0.5 + 0.3 * h) : (0.8 + 0.4 * h)) * fl * uRays * (0.6 + 0.4 * s);
    float th = (k == 0 ? 0.055 : 0.02) * (1.0 - smoothstep(R0 * 0.8, len, r));
    float dist = abs(local) * r;
    float on = (1.0 - smoothstep(th * 0.6, th, dist)) * step(R0 * 0.85, r) * step(r, len);
    rays += on * (k == 0 ? 1.0 : 0.65) * (1.0 - r / max(len, 0.001) * 0.6);
  }
  col += mix(uLight * 1.6, uColor * 1.3, clamp(r / 0.9, 0.0, 1.0) * 0.8 + 0.1) * rays;
  // the halo in two flat steps + a soft tail
  float hb = (1.0 - smoothstep(R0 * 1.85, R0 * 1.92, r)) * 0.32 + (1.0 - smoothstep(R0 * 2.6, R0 * 2.7, r)) * 0.16;
  col += uColor * (hb + exp(-r / (R0 * 1.6)) * 0.45) * uHalo * step(R0 * 1.3, r);
  // the disc
  if (r < R0 * 1.32) {
    float d = r / R0;
    float rim = smoothstep(1.0, 1.04, d) * (1.0 - smoothstep(1.13, 1.17, d));   // ink
    float ring = smoothstep(1.13, 1.17, d) * (1.0 - smoothstep(1.27, 1.32, d)); // the giver's colour
    vec3 disc = mix(vec3(1.0, 0.99, 0.95) * 1.25, uLight * 1.1, smoothstep(0.35, 1.0, d));
    // the wheel: hub, eight spokes, the felloe, eight tiny buds outside it
    float sa = ang + uSpin * 0.5;
    float spoke = abs(sin(sa * 4.0)) * d;
    float wheel = (1.0 - smoothstep(0.035, 0.06, spoke)) * step(0.2, d) * step(d, 0.72);
    wheel = max(wheel, (1.0 - smoothstep(0.035, 0.07, abs(d - 0.74))));
    wheel = max(wheel, 1.0 - smoothstep(0.13, 0.17, d));
    float bud = (1.0 - smoothstep(0.05, 0.09, length(vec2(d - 0.88, (fract(sa / 0.7853982 + 0.5) - 0.5) * 0.7))));
    float hub = 1.0 - smoothstep(0.06, 0.08, d);
    vec3 em = mix(uColor * 0.55, uInk, 0.35);
    vec3 dc = mix(disc, em, (wheel + bud * 0.8) * (1.0 - hub) * 0.85);
    float inside = 1.0 - smoothstep(1.0, 1.04, d);
    col = col * (1.0 - inside) + dc * inside;
    a = max(a, inside);
    col = mix(col, uInk, rim);
    a = max(a, rim);
    col += uColor * 1.2 * ring;
    a = max(a, ring * 0.6);
  }
  // the take: sixteen long rays thrown out, alternating the giver's colour and white
  if (uBurstA > 0.001) {
    float sec = 6.2831853 / 16.0;
    float x = ang + 0.2;
    float i = floor(x / sec + 0.5);
    float local = x - i * sec;
    float h = hash(i + 91.0);
    float len = (0.6 + 1.6 * uBurst) * (0.65 + 0.35 * h);
    float inner = len * 0.25 * uBurst;
    float th = 0.045 * (1.0 - smoothstep(inner, len, r)) * (0.6 + 0.4 * h);
    float on = (1.0 - smoothstep(th * 0.5, th, abs(local) * r)) * step(inner, r) * step(r, len);
    vec3 rc = mod(i, 2.0) < 0.5 ? uColor * 1.5 : uLight * 1.7;
    col += rc * on * uBurstA;
  }
  // flashes: a four-pointed star
  float fl = uFlash + uPop;
  if (fl > 0.001) {
    float star = exp(-abs(p.x) * 26.0) * exp(-abs(p.y) * 2.2) + exp(-abs(p.y) * 26.0) * exp(-abs(p.x) * 2.2);
    col += (uLight + vec3(0.5)) * (exp(-r * 5.0) * 1.5 + star * 1.2) * fl;
  }
  float fade = 1.0 - smoothstep(uSize * 0.8, uSize * 0.98, r); // nothing at the quad's edge
  gl_FragColor = vec4(col * fade, a * fade);
  #include <colorspace_fragment>
}`;

// the sparks: 56 instanced quads; kind 0 rising motes, 1 sparks running down the beam, 2 sparks flung from the orb
const SPARK_VERT = /* glsl */ `
attribute vec4 aSeed;
attribute float aKind;
uniform float uTime, uPull, uMotes, uBeam, uBottom, uH, uOrbY, uRadius;
varying vec2 vQ;
varying float vA;
varying float vHot;
void main() {
  vec3 pos = vec3(0.0);
  float alpha = 0.0;
  float size = 0.08;
  vec3 orb = vec3(0.0, uOrbY, 0.0);
  if (aKind < 0.5) {
    float t = fract(uTime * (0.2 + 0.18 * aSeed.w) + aSeed.x);
    float dir = aSeed.y > 0.5 ? 1.0 : -1.0;
    float ang = aSeed.z * 6.2831853 + uTime * (0.35 + 0.35 * aSeed.w) * dir;
    float rad = mix(0.3, uRadius * 0.95, fract(aSeed.y * 7.31)) * (1.0 - 0.4 * t);
    pos = vec3(cos(ang) * rad, 0.05 + t * (1.6 + 1.4 * aSeed.w), sin(ang) * rad);
    alpha = sin(t * 3.1415927) * uMotes;
    size = 0.07 + 0.06 * aSeed.w;
    vHot = 0.3;
  } else if (aKind < 1.5) {
    float t = fract(uTime * (0.7 + 0.9 * aSeed.w) + aSeed.x);
    float y = mix(uH * 0.5, 0.15, t);
    pos = vec3((aSeed.y - 0.5) * 0.18, y, (aSeed.z - 0.5) * 0.18);
    alpha = uBeam * step(uBottom, y) * smoothstep(0.0, 0.1, t) * (1.0 - t * 0.6);
    size = 0.05 + 0.04 * aSeed.w;
    vHot = 0.8;
  } else {
    float cyc = 1.6 + aSeed.w * 2.2;
    float t = mod(uTime + aSeed.x * cyc, cyc) / 0.55;
    float ang = aSeed.z * 6.2831853;
    vec3 d = normalize(vec3(cos(ang), 0.5 + aSeed.y, sin(ang)));
    pos = orb + d * t * 1.1 - vec3(0.0, 0.9 * t * t, 0.0);
    alpha = (1.0 - t) * step(t, 1.0) * uMotes;
    size = 0.06;
    vHot = 1.0;
  }
  pos = mix(pos, orb, uPull);
  vA = alpha;
  vQ = position.xy * 2.0;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  mv.xy += position.xy * size * 2.0;
  gl_Position = projectionMatrix * mv;
  if (alpha <= 0.001) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off the screen: nothing to shade
}`;
const SPARK_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uLight;
varying vec2 vQ;
varying float vA;
varying float vHot;
void main() {
  // a small four-pointed star
  vec2 q = abs(vQ);
  float diamond = 1.0 - smoothstep(0.35, 0.5, q.x + q.y);
  float cross = exp(-q.x * 9.0) * (1.0 - q.y) + exp(-q.y * 9.0) * (1.0 - q.x);
  float v = clamp(diamond + cross * 0.6, 0.0, 1.5) * vA;
  vec3 col = mix(uColor, uLight * 1.3, vHot) * v;
  gl_FragColor = vec4(col, 0.0);
  #include <colorspace_fragment>
}`;

const N_MOTES = 30;
const N_BEAM = 16;
const N_FLING = 10;

/**
 * createBoonFx({ root }) -> { show(x, z, colour, { full, reduced }), take(), update(dt) -> still showing, hide(), warm(), stats(), dispose() }
 * full: the whole show (orb, yantra, motes); otherwise the beam, the rings and the floor light only (the gift is a model of its own).
 */
export function createBoonFx({ root }) {
  const group = new THREE.Group();
  group.name = 'ew-boon';
  group.visible = false;
  root.add(group);
  const H = BOON_T.beamH;
  const SIGIL_R = 1.35;
  const lin = () => new THREE.Color();
  const shared = {
    uColor: { value: lin() },
    uLight: { value: lin() },
    uInk: { value: lin() },
    uTime: { value: 0 },
  };

  // floor
  const floorGeo = new THREE.PlaneGeometry(7.2, 7.2); // laid on the floor by the mesh's turn: the shader's vP = (x, -z) in metres
  const floorMat = new THREE.ShaderMaterial({
    name: 'ew-boon-floor',
    uniforms: {
      ...shared,
      uTex: { value: yantraTexture() },
      uRotA: { value: 0 },
      uRotB: { value: 0 },
      uDraw: { value: 0 },
      uSigil: { value: 0 },
      uGlow: { value: 0 },
      uRing: { value: 0 },
      uRingA: { value: 0 },
      uRing2: { value: 0 },
      uRing2A: { value: 0 },
      uFlash: { value: 0 },
      uRadius: { value: SIGIL_R },
      uHasSigil: { value: 1 },
    },
    vertexShader: FLOOR_VERT,
    fragmentShader: FLOOR_FRAG,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    ...BLEND,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2; // the plane's xy onto the floor's x, -z
  floor.position.y = 0.024;
  floor.renderOrder = 1;
  floor.frustumCulled = false;
  group.add(floor);

  // beam
  const beamGeo = new THREE.PlaneGeometry(1.6, H).translate(0, H / 2, 0);
  const beamMat = new THREE.ShaderMaterial({
    name: 'ew-boon-beam',
    uniforms: { ...shared, uBottom: { value: 0 }, uW: { value: 0.2 }, uA: { value: 0 }, uHead: { value: 0 }, uH: { value: H } },
    vertexShader: BEAM_VERT,
    fragmentShader: BEAM_FRAG,
    side: THREE.DoubleSide,
    ...BLEND,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.rotation.y = VIEW_YAW; // its face toward the camera (which sits toward +x +z)
  beam.renderOrder = 6;
  beam.frustumCulled = false;
  group.add(beam);

  // orb
  const orbGeo = new THREE.PlaneGeometry(2, 2);
  const orbMat = new THREE.ShaderMaterial({
    name: 'ew-boon-orb',
    uniforms: {
      ...shared,
      uSize: { value: 1.35 },
      uScale: { value: 0 },
      uRays: { value: 0 },
      uFlash: { value: 0 },
      uPop: { value: 0 },
      uSpin: { value: 0 },
      uHalo: { value: 1 },
      uBurst: { value: 0 },
      uBurstA: { value: 0 },
    },
    vertexShader: SPRITE_VERT,
    fragmentShader: ORB_FRAG,
    ...BLEND,
  });
  const orb = new THREE.Mesh(orbGeo, orbMat);
  orb.renderOrder = 7;
  orb.frustumCulled = false;
  group.add(orb);

  // sparks
  const N = N_MOTES + N_BEAM + N_FLING;
  const quad = new THREE.PlaneGeometry(1, 1);
  const sparkGeo = new THREE.InstancedBufferGeometry();
  sparkGeo.index = quad.index;
  sparkGeo.setAttribute('position', quad.getAttribute('position'));
  const seeds = new Float32Array(N * 4);
  const kinds = new Float32Array(N);
  let h = 7;
  const rnd = () => ((h = (h * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < 4; j++) seeds[i * 4 + j] = rnd();
    kinds[i] = i < N_MOTES ? 0 : i < N_MOTES + N_BEAM ? 1 : 2;
  }
  sparkGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  sparkGeo.setAttribute('aKind', new THREE.InstancedBufferAttribute(kinds, 1));
  sparkGeo.instanceCount = N;
  const sparkMat = new THREE.ShaderMaterial({
    name: 'ew-boon-sparks',
    uniforms: {
      ...shared,
      uPull: { value: 0 },
      uMotes: { value: 0 },
      uBeam: { value: 0 },
      uBottom: { value: 0 },
      uH: { value: H },
      uOrbY: { value: BOON_T.orbY },
      uRadius: { value: SIGIL_R },
    },
    vertexShader: SPARK_VERT,
    fragmentShader: SPARK_FRAG,
    ...BLEND,
  });
  const sparks = new THREE.Mesh(sparkGeo, sparkMat);
  sparks.renderOrder = 8;
  sparks.frustumCulled = false;
  group.add(sparks);

  const env = {};
  const st = { on: false, a: 0, k: -1, time: 0, full: true, reduced: false, rotA: 0, rotB: 0, spin: 0, warm: 0 };
  const tmp = new THREE.Color();

  const hsl = { h: 0, s: 0, l: 0 };
  function setColour(hex) {
    // the accent: the giver's colour made deep and saturated (Indra's blue-white -> sky blue) for rims, rays and the halo;
    // the light: the giver's colour lifted toward white (cores, lines); the ink: the accent sunk into the night
    tmp.set(hex).getHSL(hsl, THREE.SRGBColorSpace);
    shared.uColor.value.setHSL(hsl.h, Math.max(hsl.s, 0.85), Math.min(hsl.l, 0.6), THREE.SRGBColorSpace);
    shared.uLight.value.set(hex).lerp(tmp.set('#ffffff'), 0.35);
    shared.uInk.value.copy(shared.uColor.value).lerp(tmp.set('#0c0716'), 0.85);
  }

  function apply() {
    const e = boonEnvelope(st.a, st.k, st.reduced, env);
    const u = shared;
    u.uTime.value = st.time;
    const fu = floorMat.uniforms;
    fu.uRotA.value = st.rotA;
    fu.uRotB.value = st.rotB;
    fu.uDraw.value = e.sigilDraw;
    fu.uSigil.value = st.full ? e.sigilA : 0;
    fu.uHasSigil.value = st.full ? 1 : 0;
    fu.uGlow.value = e.glowA * (st.full ? 1 : 0.7);
    fu.uRing.value = e.ring;
    fu.uRingA.value = e.ringA;
    fu.uRing2.value = e.ring2;
    fu.uRing2A.value = e.ring2A;
    fu.uFlash.value = e.flash;
    const bu = beamMat.uniforms;
    bu.uBottom.value = Math.max(H * (1 - e.beamDrop), H * e.beamLift);
    bu.uW.value = e.beamW;
    bu.uA.value = e.beamA * (st.full ? 1 : 0.8);
    bu.uHead.value = e.beamDrop < 1 ? 1 : 0;
    beam.visible = e.beamA > 0.002 && e.beamLift < 0.999;
    const ou = orbMat.uniforms;
    const bob = st.reduced ? 0 : Math.sin(st.time * 1.7) * 0.07;
    const breath = st.reduced ? 1 : 1 + Math.sin(st.time * 2.6) * 0.06;
    orb.position.y = BOON_T.orbY + bob;
    ou.uScale.value = e.orbS * breath;
    ou.uRays.value = e.rays;
    ou.uFlash.value = st.full ? e.flash : 0;
    ou.uPop.value = e.pop;
    ou.uSpin.value = st.spin;
    ou.uHalo.value = st.full ? 1 : 0;
    ou.uBurst.value = e.burst;
    ou.uBurstA.value = e.burstA;
    ou.uSize.value = e.burstA > 0 ? 2.4 : 1.35; // the quad grows only while the rays are thrown
    orb.visible = (st.full && e.orbS > 0.001) || e.pop > 0.01 || e.burstA > 0.001;
    const su = sparkMat.uniforms;
    su.uPull.value = e.pull;
    su.uMotes.value = st.full ? e.motes : e.motes * 0.4;
    su.uBeam.value = e.beamDrop >= 1 && e.beamLift < 0.5 ? e.beamA : 0;
    su.uBottom.value = bu.uBottom.value;
    su.uOrbY.value = orb.position.y;
    sparks.visible = e.motes > 0.001 || su.uBeam.value > 0.001;
    floor.visible = e.glowA > 0.001 || e.ringA > 0.001 || e.ring2A > 0.001 || e.flash > 0.001 || e.sigilA > 0.001;
    return e;
  }

  return {
    get active() {
      return st.on;
    },
    /** A gift lands at (x, z). */
    show(x, z, colour, { full = true, reduced = false } = {}) {
      setColour(colour);
      st.on = true;
      st.a = 0;
      st.k = -1;
      st.time = 0;
      st.full = full;
      st.reduced = reduced;
      st.rotA = 0;
      st.rotB = 0;
      st.spin = 0;
      group.position.set(x, 0, z);
      group.visible = true;
      apply();
    },
    /** Skip the arrival (a gift that was already there, e.g. after a reload of the chamber's state). */
    settle() {
      if (st.on && st.k < 0) st.a = Math.max(st.a, 3);
    },
    /** The gift is taken: the collapse. */
    take() {
      if (st.on && st.k < 0) st.k = 0;
    },
    get taking() {
      return st.on && st.k >= 0;
    },
    get reduced() {
      return st.reduced;
    },
    /** Advance; returns false once nothing is left to draw. */
    update(dt) {
      if (st.warm > 0) {
        // the first frames after creation: everything drawn invisibly once so the shaders compile before the first gift lands
        st.warm--;
        if (st.warm === 0 && !st.on) group.visible = false;
        return st.on;
      }
      if (!st.on) return false;
      st.a += dt;
      st.time += dt;
      if (st.k >= 0) st.k += dt;
      const sp = st.reduced ? 0.05 : 0.16;
      st.rotA += dt * sp * env.spin;
      st.rotB -= dt * sp * 0.7 * env.spin;
      st.spin += dt * (st.reduced ? 0.15 : 0.55) * env.spin;
      const e = apply();
      if (e.done) {
        st.on = false;
        group.visible = false;
      }
      return st.on;
    },
    hide() {
      st.on = false;
      group.visible = false;
    },
    /** Draw everything once, fully transparent, for the next `frames` frames (shader compile ahead of need). */
    warm(frames = 2) {
      if (st.on) return;
      st.warm = frames;
      group.visible = true;
      group.position.set(0, -50, 0);
      for (const m of [floorMat, orbMat, sparkMat]) for (const k of ['uGlow', 'uSigil', 'uRingA', 'uRing2A', 'uFlash', 'uScale', 'uRays', 'uMotes', 'uBeam', 'uPop']) if (m.uniforms[k]) m.uniforms[k].value = 0;
      beamMat.uniforms.uA.value = 0;
      beam.visible = orb.visible = sparks.visible = floor.visible = true;
    },
    stats() {
      let calls = 0;
      if (group.visible) for (const m of [floor, beam, orb, sparks]) if (m.visible) calls++;
      return { drawCalls: calls, active: st.on, a: st.a, k: st.k };
    },
    dispose() {
      root.remove(group);
      for (const g of [floorGeo, beamGeo, orbGeo, quad, sparkGeo]) g.dispose();
      for (const m of [floorMat, beamMat, orbMat, sparkMat]) m.dispose();
    },
  };
}
