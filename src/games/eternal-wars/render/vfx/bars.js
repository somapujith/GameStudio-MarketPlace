// Eternal Wars (feel): enemy health bars over their heads, in the three.js scene. createBarLayer({ ctx, root, anchors }) ->
// { update(enemies, dt, hidden, opts), clear(), dispose() }. Every bar is one instance of ONE instanced quad (one draw call); the
// fragment shader paints a slanted ink-framed bar: the health in coral, a cream chip-away trail behind it, a dark empty part.
// A bar appears when its enemy is first damaged, fades after BAR.show s without damage, drains and fades after a death.
// Variants: armour (an Asura with a shield: a steel frame and a shield pip, dim while the shield is broken), elite (a gold frame).
// Bosses have the UI's boss bar instead. Hidden during cinematics, dialogue and transitions (the caller passes `hidden`).
import * as THREE from 'three';

export const BAR = Object.freeze({
  show: 3.2, // s a bar stays after the last damage
  fadeIn: 0.06,
  fadeOut: 0.45,
  deadShow: 0.55, // s a dead enemy's bar stays (its trail drains) before fading
  hold: 0.32, // s the chip trail waits before draining
  chipRate: 0.5, // health fraction per second (plus chipAccel x the gap): big chunks drain faster
  chipAccel: 2.4,
  flash: 0.12, // s the fill flashes white on a hit
  h: 0.14,
  w: Object.freeze({ spear: 0.95, dancer: 0.95, archer: 0.95, naga: 1.05, brute: 1.4, dummy: 1.0, default: 1.0 }),
  above: 0.4, // m above the head anchor
  cap: 32,
});

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** A bar's state (pure). since = s since the last damage (a fresh bar has never been damaged: invisible). */
export function createBar() {
  return { hp: 1, trail: 1, since: 1e9, hold: 0, alpha: 0, flash: 0, deadT: -1 };
}

/** One step of a bar toward health fraction `frac`. opts: { alive = true, hidden = false }. Returns the bar. */
export function stepBar(b, frac, dt, { alive = true, hidden = false } = {}) {
  const f = clamp01(Number.isFinite(frac) ? frac : 0);
  if (f < b.hp - 1e-4) {
    if (b.trail < b.hp) b.trail = b.hp;
    b.since = 0;
    b.hold = BAR.hold;
    b.flash = 1;
  } else if (f > b.hp) b.trail = Math.max(b.trail, f);
  b.hp = f;
  if (b.hold > 0) b.hold -= dt;
  else if (b.trail > b.hp) b.trail = Math.max(b.hp, b.trail - dt * (BAR.chipRate + (b.trail - b.hp) * BAR.chipAccel));
  if (b.since < 1e8) b.since += dt;
  b.flash = Math.max(0, b.flash - dt / BAR.flash);
  if (!alive) b.deadT = b.deadT < 0 ? 0 : b.deadT + dt;
  else b.deadT = -1;
  const want = !hidden && (alive ? b.since < BAR.show : b.since < 1e8 && b.deadT < BAR.deadShow);
  if (want) b.alpha = Math.min(1, b.alpha + dt / BAR.fadeIn);
  else b.alpha = Math.max(0, b.alpha - dt / BAR.fadeOut);
  return b;
}

/** Style code for the shader: bit 1 = armour, bit 2 = elite. */
export function barStyle(kind, elite) {
  return (kind === 'brute' ? 1 : 0) + (elite ? 2 : 0);
}

const VERT = /* glsl */ `
attribute vec3 aCenter;
attribute vec2 aSize;
attribute vec4 aHp;
attribute vec2 aStyle;
varying vec2 vUv;
varying vec4 vHp;
varying vec2 vStyle;
varying vec2 vSize;
void main() {
  vec4 mv = modelViewMatrix * vec4(aCenter, 1.0);
  mv.xy += position.xy * aSize;
  gl_Position = projectionMatrix * mv;
  vUv = position.xy + 0.5;
  vHp = aHp;
  vStyle = aStyle;
  vSize = aSize;
}`;
const FRAG = /* glsl */ `
uniform vec3 uInk;
uniform vec3 uRed;
uniform vec3 uRedDeep;
uniform vec3 uChip;
uniform vec3 uEmpty;
uniform vec3 uGold;
uniform vec3 uSteel;
varying vec2 vUv;
varying vec4 vHp;   // hp, trail, alpha, flash
varying vec2 vStyle; // style bits, armour broken
varying vec2 vSize;
void main() {
  float style = vStyle.x;
  bool armour = mod(style, 2.0) > 0.5;
  bool elite = style > 1.5;
  vec2 m = vUv * vSize;                 // metres across the quad
  float H = vSize.y;
  float pip = armour ? H * 1.05 : 0.0;  // room for the shield pip on the left
  // the slanted body of the bar (leaning like '/', the brush stroke of the painted UI)
  float x = m.x - pip - m.y * 0.45;
  float W = vSize.x - pip - 0.45 * H;
  float b = 0.024;
  float a = vHp.z;
  vec3 col;
  if (armour && m.x < pip + 0.01) {
    // the shield pip: an ink-edged kite of steel (dim and cracked while the shield is broken)
    vec2 c = vec2(pip * 0.5, H * 0.5);
    vec2 d = (m - c) / vec2(pip * 0.46, H * 0.62);
    float shield = abs(d.x) + max(d.y, -d.y * 0.55) * 0.9;
    if (shield > 1.0) discard;
    col = shield > 0.72 ? uInk : uSteel * (vStyle.y > 0.5 ? 0.45 : 1.0) * (0.85 + 0.3 * (1.0 - vUv.y));
    if (vStyle.y > 0.5 && abs(d.x + d.y * 0.6) < 0.08) col = uInk;
  } else {
    if (x < 0.0 || x > W) discard;
    bool inner = x > b && x < W - b && m.y > b && m.y < H - b;
    if (!inner) {
      col = uInk;
      if (elite && m.y > H - b * 0.9) col = uGold;            // a gold top edge for elites
      if (armour && m.y < b * 0.9) col = uSteel * 0.8;       // a steel bottom edge for armour
    } else {
      float u = (x - b) / (W - 2.0 * b);
      float v = (m.y - b) / (H - 2.0 * b);
      if (u <= vHp.x) col = mix(uRedDeep, uRed, smoothstep(0.0, 0.75, v)) + vec3(0.12) * step(0.78, v);
      else if (u <= vHp.y) col = uChip;
      else col = uEmpty;
      col = mix(col, vec3(1.0), vHp.w * 0.8 * step(u, max(vHp.x, vHp.y)));
      if (elite) col = mix(col, uGold, 0.18 * step(0.82, v));
    }
  }
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

export function createBarLayer({ ctx, root, anchors = null }) {
  const bars = new Map(); // enemy id -> bar state
  const N = BAR.cap;
  const plane = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = plane.index;
  geo.setAttribute('position', plane.getAttribute('position'));
  const attr = (n) => new THREE.InstancedBufferAttribute(new Float32Array(N * n), n).setUsage(THREE.DynamicDrawUsage);
  const aCenter = attr(3);
  const aSize = attr(2);
  const aHp = attr(4);
  const aStyle = attr(2);
  geo.setAttribute('aCenter', aCenter);
  geo.setAttribute('aSize', aSize);
  geo.setAttribute('aHp', aHp);
  geo.setAttribute('aStyle', aStyle);
  geo.instanceCount = 0;
  const C = (hex) => new THREE.Color(hex);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uInk: { value: C('#130f26') }, uRed: { value: C('#ff5367') }, uRedDeep: { value: C('#b81f45') }, uChip: { value: C('#ffe998') },
      uEmpty: { value: C('#2a2240') }, uGold: { value: C('#ffce94') }, uSteel: { value: C('#a9bdd2') },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 997;
  mesh.name = 'ew-enemy-bars';
  root.add(mesh);
  let frame = 0;

  return {
    bars,
    /** enemies: sim enemies; dt: REAL seconds; hidden: hide all; elite: the chamber is an elite one; alpha: interpolation. */
    update(enemies, dt, hidden, { elite = false, alpha = 1 } = {}) {
      frame++;
      let n = 0;
      for (let i = 0; i < (enemies?.length || 0); i++) {
        const e = enemies[i];
        if (!e || e.boss || !(e.maxHp > 0)) continue;
        let b = bars.get(e.id);
        if (!b) {
          b = createBar();
          b.hp = b.trail = clamp01(e.hp / e.maxHp);
          bars.set(e.id, b);
        }
        b.frame = frame;
        stepBar(b, e.alive === false ? 0 : e.hp / e.maxHp, dt, { alive: e.alive !== false, hidden });
        if (b.alpha <= 0.005 || n >= N) continue;
        const x = e.px != null ? e.px + (e.x - e.px) * alpha : e.x;
        const z = e.pz != null ? e.pz + (e.z - e.pz) * alpha : e.z;
        const an = anchors?.get(e.id);
        const y = (an ? an.y : 1.8) + BAR.above;
        const style = barStyle(e.kind, elite);
        const w = (BAR.w[e.kind] || BAR.w.default) + (style & 1 ? BAR.h * 1.05 : 0);
        aCenter.setXYZ(n, x, y, z);
        aSize.setXY(n, w, BAR.h);
        aHp.setXYZW(n, b.hp, b.trail, b.alpha, b.flash);
        aStyle.setXY(n, style, e.kind === 'brute' && e.action === 'stagger' ? 1 : 0);
        n++;
      }
      // forget the bars of enemies that are gone
      if (frame % 30 === 0) for (const [id, b] of bars) if (b.frame !== frame) bars.delete(id);
      geo.instanceCount = n;
      if (n) {
        aCenter.needsUpdate = true;
        aSize.needsUpdate = true;
        aHp.needsUpdate = true;
        aStyle.needsUpdate = true;
      }
    },
    clear() {
      bars.clear();
      geo.instanceCount = 0;
    },
    dispose() {
      root.remove(mesh);
      geo.dispose();
      plane.dispose();
      mat.dispose();
    },
  };
}
