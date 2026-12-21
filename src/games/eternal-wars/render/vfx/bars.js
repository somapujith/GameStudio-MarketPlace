// Eternal Wars (UI): enemy health bars over their heads, in the three.js scene. createBarLayer({ ctx, root, anchors }) ->
// { update(enemies, dt, hidden, opts), clear(), dispose() }. Every bar is one instance of ONE instanced quad (one draw call); the
// fragment shader paints a slanted ink-framed bar: the health in coral, the pale recent-damage chunk behind it (it waits 0.25 s after the
// latest hit, then drains: a full bar in 0.39 s), a dark empty part.
// A bar appears when its enemy is first damaged, fades after BAR.show s without damage, drains and fades after a death.
// Variants: armour (an Asura with a shield: a steel frame and a shield pip, dim while the shield is broken), elite (a gold frame).
//   guard row  a shielded foe's guard (sim/tuning.js ENEMY[kind].guard blows) as a row of steel segments over the bar, leaning with
//              it: each blow on the shield dims one, `guard-break` shatters the row red and leaves it dark while the guard is
//              down, then it mends (another instance of the same quad)
//   statuses   burn / shock / slow / weaken as small inked diamond badges under the bar's left end (a second instanced quad over a
//              painted atlas: one more draw call): each pops in when applied and blinks in its last half second
// Bosses have the UI's boss bar instead. Hidden during cinematics, dialogue and transitions (the caller passes `hidden`).
import * as THREE from 'three';
import { ENEMY } from '../../sim/tuning.js';

export const BAR = Object.freeze({
  show: 3.2, // s a bar stays after the last damage
  fadeIn: 0.06,
  fadeOut: 0.45,
  deadShow: 0.55, // s a dead enemy's bar stays (its trail drains) before fading
  // the recent-damage chunk (kit/MOTION.md "merge, don't spam"): the fill drops at once; the pale chunk waits `hold` s after the LATEST
  // hit (each hit restarts the wait, so a combo grows one chunk), then drains at a constant rate: a full bar in 0.39 s
  hold: 0.25,
  chipRate: 1 / 0.39, // bar fractions per second
  chipAccel: 0,
  flash: 0.1, // s the fill flashes pale on a hit
  h: 0.2,
  w: Object.freeze({ spear: 1.25, dancer: 1.25, archer: 1.25, naga: 1.35, brute: 1.7, dummy: 1.3, default: 1.3 }),
  above: 0.38, // m above the head anchor
  cap: 32,
  guardH: 0.1, // the guard row: height and gap over the bar (m)
  guardGap: 0.045,
  guardMend: 3.5, // guard fraction per second the row refills at
  breakShow: 1.2, // s the row stays shattered after a guard break (ENEMY.brute.guardBreak)
  icon: 0.27, // status badge size (m) and the gap between badges
  iconGap: 0.04,
});
const LEAN = 0.45; // the bar's lean: x shifts 0.45 m per metre up (the shader's slant)

/** The statuses a badge is drawn for, left to right (also their atlas cells). */
export const STATUS_ORDER = Object.freeze(['burn', 'shock', 'slow', 'weaken']);

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** A bar's state (pure). since = s since the last damage (a fresh bar has never been damaged: invisible). */
export function createBar() {
  return { hp: 1, trail: 1, since: 1e9, hold: 0, alpha: 0, flash: 0, deadT: -1, guard: 1, gFlash: 0, broken: 0, st: null };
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

/**
 * The guard row, one step (pure; mutates b). left: the guard still standing, 0..1. A blow drops the row at once and flashes it (and
 * brings the bar up: a blocked blow is damage to the guard); a break (b.broken, set by `guard-break`) holds it empty for
 * BAR.breakShow s; then it mends at BAR.guardMend per second.
 */
export function stepGuard(b, left, dt) {
  const l = clamp01(Number.isFinite(left) ? left : 1);
  if (b.broken > 0) {
    b.broken = Math.max(0, b.broken - dt);
    b.guard = 0;
  } else if (l < b.guard - 1e-4) {
    b.guard = l;
    b.gFlash = 1;
    b.since = 0;
  } else if (l > b.guard) b.guard = Math.min(l, b.guard + dt * BAR.guardMend);
  b.gFlash = Math.max(0, b.gFlash - dt / 0.2);
  return b;
}

/** The guard a shielded foe still has, 0..1 (a published e.guard / e.guardMax, else the sim's e._guard blows of ENEMY[kind].guard); null: none. */
export function guardLeft(e) {
  const max = ENEMY[e?.kind]?.guard;
  if (!(max > 0)) return null;
  if (Number.isFinite(e.guard) && e.guardMax > 0) return clamp01(e.guard / e.guardMax);
  return clamp01(1 - (Number(e._guard) || 0) / max);
}

/** The badges to draw for a foe's statuses: [{ id, t (s left), cell }] in STATUS_ORDER, only the running ones. */
export function statusBadges(statuses) {
  const out = [];
  if (!statuses) return out;
  for (let i = 0; i < STATUS_ORDER.length; i++) {
    const t = Number(statuses[STATUS_ORDER[i]]);
    if (t > 0) out.push({ id: STATUS_ORDER[i], t, cell: i });
  }
  return out;
}

/** A badge's scale and opacity: it pops in over 0.2 s (age = s since applied) and blinks in its last half second (t = s left). */
export function badgeLook(age, t, reduced = false) {
  let s = 1;
  if (!reduced && age >= 0 && age < 0.2) {
    const k = age / 0.2;
    s = k < 0.5 ? 0.4 + 2.4 * k : 1.6 - 1.2 * (k - 0.5);
  }
  const a = t < 0.5 ? 0.45 + 0.55 * (0.5 + 0.5 * Math.cos(t * 28)) : 1;
  return { s, a };
}

/**
 * Where the guard row sits relative to its bar (view metres from the bar's centre) and how wide it is, so that its slanted left and
 * right edges continue the bar's: { dx, dy, w }. w: the bar's quad width, pip: the shield pip's width.
 */
export function guardRowBox(w, pip, h = BAR.h, gh = BAR.guardH, gap = BAR.guardGap) {
  const left = pip + LEAN * (h + gap);
  const gw = w - pip - LEAN * h + LEAN * gh;
  return { dx: -w / 2 + left + gw / 2, dy: h / 2 + gap + gh / 2, w: gw };
}

/** Style code for the shader: bit 1 = armour, bit 2 = elite (+ 4 for a guard row instance). */
export function barStyle(kind, elite) {
  return (kind === 'brute' ? 1 : 0) + (elite ? 2 : 0);
}

const VERT = /* glsl */ `
attribute vec3 aCenter;
attribute vec2 aOff;
attribute vec2 aSize;
attribute vec4 aHp;
attribute vec2 aStyle;
varying vec2 vUv;
varying vec4 vHp;
varying vec2 vStyle;
varying vec2 vSize;
void main() {
  vec4 mv = modelViewMatrix * vec4(aCenter, 1.0);
  mv.xy += aOff + position.xy * aSize;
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
uniform vec3 uBreak;
varying vec2 vUv;
varying vec4 vHp;   // bar: hp, trail, alpha, flash      guard row: guard left, segments, alpha, flash
varying vec2 vStyle; // style bits, armour broken
varying vec2 vSize;
void main() {
  float style = vStyle.x;
  bool armour = mod(style, 2.0) > 0.5;
  bool elite = mod(style, 4.0) > 1.5;
  vec2 m = vUv * vSize;                 // metres across the quad
  float H = vSize.y;
  float a = vHp.z;
  vec3 col;
  if (style > 3.5) {
    // the guard row: steel segments leaning with the bar; lit while the guard stands, dark when spent, red while broken
    float x = m.x - m.y * ${LEAN.toFixed(2)};
    float W = vSize.x - ${LEAN.toFixed(2)} * H;
    if (x < 0.0 || x > W) discard;
    float b = 0.022;
    bool inner = x > b && x < W - b && m.y > b && m.y < H - b;
    float n = max(1.0, vHp.y);
    float u = (x - b) / (W - 2.0 * b);
    float seg = fract(u * n);
    bool gap = (seg < 0.07 || seg > 0.93) && u > 0.01 && u < 0.99;
    if (!inner || gap) col = uInk;
    else {
      float v = (m.y - b) / (H - 2.0 * b);
      if (vStyle.y > 0.5) col = mix(uBreak * 0.42, uBreak, vHp.w);
      else if (u <= vHp.x + 1e-3) col = mix(uSteel * 0.72, uSteel * 1.1, step(0.5, v));
      else col = uEmpty;
      if (vStyle.y < 0.5) col = mix(col, vec3(1.0), vHp.w * 0.75);
    }
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
    return;
  }
  float pip = armour ? H * 1.05 : 0.0;  // room for the shield pip on the left
  // the slanted body of the bar (leaning like '/', the brush stroke of the painted UI)
  float x = m.x - pip - m.y * ${LEAN.toFixed(2)};
  float W = vSize.x - pip - ${LEAN.toFixed(2)} * H;
  float b = 0.03;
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

// ---------------------------------------------------------------------------------------------------------------- status badges
const CELL = 64;
const BADGE = Object.freeze({ burn: ['#ffb04a', '#d8401e'], shock: ['#e4f2ff', '#5f8fe8'], slow: ['#9ff3e8', '#1f8f9c'], weaken: ['#dcb8ff', '#6a2fb0'] });

function badgeGlyph(g, id) {
  g.beginPath();
  if (id === 'burn') {
    g.moveTo(0, -14);
    g.bezierCurveTo(10, -4, 11, 6, 0, 13);
    g.bezierCurveTo(-11, 6, -9, -3, -4, -7);
    g.bezierCurveTo(-4, -1, -1, 2, 0, 3);
    g.bezierCurveTo(2, -3, -1, -9, 0, -14);
  } else if (id === 'shock') {
    g.moveTo(4, -15);
    g.lineTo(-8, 2);
    g.lineTo(0, 2);
    g.lineTo(-4, 15);
    g.lineTo(9, -3);
    g.lineTo(1, -3);
    g.closePath();
  } else if (id === 'slow') {
    g.moveTo(0, -14);
    g.bezierCurveTo(6, -5, 10, 1, 10, 5);
    g.bezierCurveTo(10, 11, 5, 14, 0, 14);
    g.bezierCurveTo(-5, 14, -10, 11, -10, 5);
    g.bezierCurveTo(-10, 1, -6, -5, 0, -14);
  } else {
    // weaken: a blade snapped across, point down
    g.moveTo(-3.5, -14);
    g.lineTo(3.5, -14);
    g.lineTo(3.5, -2);
    g.lineTo(-3.5, 1);
    g.closePath();
    g.moveTo(-3.5, 4);
    g.lineTo(3.5, 1);
    g.lineTo(3.5, 7);
    g.lineTo(0, 14);
    g.lineTo(-3.5, 7);
    g.closePath();
  }
}

/** Paint the status badges (inked diamonds with a white glyph) on a canvas, one 64 px cell each; null without a canvas. */
export function paintStatusAtlas(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc?.createElement) return null;
  const c = doc.createElement('canvas');
  c.width = CELL * STATUS_ORDER.length;
  c.height = CELL;
  const g = c.getContext?.('2d');
  if (!g) return null;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  STATUS_ORDER.forEach((id, i) => {
    const cx = i * CELL + CELL / 2;
    const cy = CELL / 2;
    const r = CELL / 2 - 2;
    const diamond = (k) => {
      g.beginPath();
      g.moveTo(cx, cy - r * k);
      g.lineTo(cx + r * k, cy);
      g.lineTo(cx, cy + r * k);
      g.lineTo(cx - r * k, cy);
      g.closePath();
    };
    g.fillStyle = '#130f26';
    diamond(1);
    g.fill();
    const grad = g.createLinearGradient(cx, cy - r, cx, cy + r);
    grad.addColorStop(0, BADGE[id][0]);
    grad.addColorStop(1, BADGE[id][1]);
    g.fillStyle = grad;
    diamond(0.8);
    g.fill();
    g.save();
    g.translate(cx, cy + 1);
    g.scale(0.92, 0.92);
    badgeGlyph(g, id);
    g.strokeStyle = '#130f26';
    g.lineWidth = 5;
    g.stroke();
    g.fillStyle = '#fffaf0';
    g.fill();
    g.restore();
  });
  return c;
}

const ICON_VERT = /* glsl */ `
attribute vec3 aCenter;
attribute vec3 aOff;    // x, y (view metres), size
attribute vec2 aCell;   // atlas cell, alpha
varying vec2 vUv;
varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(aCenter, 1.0);
  mv.xy += aOff.xy + position.xy * aOff.z;
  gl_Position = projectionMatrix * mv;
  vUv = vec2((aCell.x + position.x + 0.5) / ${STATUS_ORDER.length.toFixed(1)}, position.y + 0.5);
  vA = aCell.y;
}`;
const ICON_FRAG = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vUv;
varying float vA;
void main() {
  vec4 s = texture2D(uAtlas, vUv);
  float a = s.a * vA;
  if (a < 0.02) discard;
  gl_FragColor = vec4(s.rgb, a);
  #include <colorspace_fragment>
}`;

export function createBarLayer({ ctx, root, anchors = null }) {
  const bars = new Map(); // enemy id -> bar state
  const N = BAR.cap * 2; // a bar and (for a shielded foe) its guard row
  const plane = new THREE.PlaneGeometry(1, 1);
  const attr = (n, count) => new THREE.InstancedBufferAttribute(new Float32Array(count * n), n).setUsage(THREE.DynamicDrawUsage);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = plane.index;
  geo.setAttribute('position', plane.getAttribute('position'));
  const aCenter = attr(3, N);
  const aOff = attr(2, N);
  const aSize = attr(2, N);
  const aHp = attr(4, N);
  const aStyle = attr(2, N);
  geo.setAttribute('aCenter', aCenter);
  geo.setAttribute('aOff', aOff);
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
      uEmpty: { value: C('#2a2240') }, uGold: { value: C('#ffce94') }, uSteel: { value: C('#c3d3e4') }, uBreak: { value: C('#ff6a4a') },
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

  // the status badges: their own instanced quad over the painted atlas
  const NI = BAR.cap * STATUS_ORDER.length;
  const igeo = new THREE.InstancedBufferGeometry();
  igeo.index = plane.index;
  igeo.setAttribute('position', plane.getAttribute('position'));
  const iCenter = attr(3, NI);
  const iOff = attr(3, NI);
  const iCell = attr(2, NI);
  igeo.setAttribute('aCenter', iCenter);
  igeo.setAttribute('aOff', iOff);
  igeo.setAttribute('aCell', iCell);
  igeo.instanceCount = 0;
  const canvas = paintStatusAtlas();
  const itex = canvas ? new THREE.CanvasTexture(canvas) : null;
  if (itex) {
    itex.colorSpace = THREE.SRGBColorSpace;
    itex.generateMipmaps = false;
    itex.minFilter = THREE.LinearFilter;
  }
  const imat = new THREE.ShaderMaterial({
    vertexShader: ICON_VERT,
    fragmentShader: ICON_FRAG,
    uniforms: { uAtlas: { value: itex } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const imesh = new THREE.Mesh(igeo, imat);
  imesh.frustumCulled = false;
  imesh.renderOrder = 997;
  imesh.name = 'ew-enemy-statuses';
  imesh.visible = !!itex;
  root.add(imesh);

  let frame = 0;
  const offs = [];
  if (typeof ctx?.on === 'function') {
    offs.push(
      ctx.on('guard-break', (d) => {
        const b = d && bars.get(d.id);
        if (!b) return;
        b.broken = BAR.breakShow;
        b.gFlash = 1;
        b.since = 0;
      }),
    );
  }
  const reduced = () => !!ctx?.quality?.reducedMotion;

  return {
    bars,
    /** enemies: sim enemies; dt: REAL seconds; hidden: hide all; elite: the chamber is an elite one; alpha: interpolation. */
    update(enemies, dtIn, hidden, { elite = false, alpha = 1 } = {}) {
      const dt = dtIn * (ctx?.__hudSlow || 1); // (debug captures slow the read-outs down with the page's animations)
      frame++;
      let n = 0;
      let ni = 0;
      const red = reduced();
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
        const alive = e.alive !== false;
        const gl = guardLeft(e);
        if (gl != null) stepGuard(b, alive ? gl : 0, dt);
        stepBar(b, alive ? e.hp / e.maxHp : 0, dt, { alive, hidden });
        // how long each status has been on (the badge's pop-in), kept on the bar
        const st = (b.st ||= { burn: -1, shock: -1, slow: -1, weaken: -1 });
        for (let k = 0; k < STATUS_ORDER.length; k++) {
          const id = STATUS_ORDER[k];
          st[id] = Number(e.statuses?.[id]) > 0 ? (st[id] < 0 ? 0 : st[id] + dt) : -1;
        }
        if (b.alpha <= 0.005 || n >= N - 1) continue;
        const x = e.px != null ? e.px + (e.x - e.px) * alpha : e.x;
        const z = e.pz != null ? e.pz + (e.z - e.pz) * alpha : e.z;
        const an = anchors?.get(e.id);
        const y = (an ? an.y : 1.8) + BAR.above;
        const style = barStyle(e.kind, elite);
        const pip = style & 1 ? BAR.h * 1.05 : 0;
        const w = (BAR.w[e.kind] || BAR.w.default) + pip;
        const shieldDown = b.broken > 0 || (style & 1 && e.action === 'stagger' && gl != null && b.guard < 0.01);
        aCenter.setXYZ(n, x, y, z);
        aOff.setXY(n, 0, 0);
        aSize.setXY(n, w, BAR.h);
        aHp.setXYZW(n, b.hp, b.trail, b.alpha, b.flash);
        aStyle.setXY(n, style, shieldDown ? 1 : 0);
        n++;
        if (gl != null && alive) {
          const box = guardRowBox(w, pip);
          aCenter.setXYZ(n, x, y, z);
          aOff.setXY(n, box.dx, box.dy);
          aSize.setXY(n, box.w, BAR.guardH);
          aHp.setXYZW(n, b.guard, ENEMY[e.kind].guard, b.alpha, b.gFlash);
          aStyle.setXY(n, 4 + style, b.broken > 0 ? 1 : 0);
          n++;
        }
        // status badges under the bar's left end
        if (itex && alive) {
          const list = statusBadges(e.statuses);
          for (let k = 0; k < list.length && ni < NI; k++) {
            const bd = list[k];
            const look = badgeLook(st[bd.id], bd.t, red);
            iCenter.setXYZ(ni, x, y, z);
            iOff.setXYZ(ni, -w / 2 + pip + BAR.icon / 2 + k * (BAR.icon + BAR.iconGap), -(BAR.h / 2 + 0.05 + BAR.icon / 2), BAR.icon * look.s);
            iCell.setXY(ni, bd.cell, b.alpha * look.a);
            ni++;
          }
        }
      }
      // forget the bars of enemies that are gone
      if (frame % 30 === 0) for (const [id, b] of bars) if (b.frame !== frame) bars.delete(id);
      geo.instanceCount = n;
      if (n) {
        aCenter.needsUpdate = true;
        aOff.needsUpdate = true;
        aSize.needsUpdate = true;
        aHp.needsUpdate = true;
        aStyle.needsUpdate = true;
      }
      igeo.instanceCount = ni;
      if (ni) {
        iCenter.needsUpdate = true;
        iOff.needsUpdate = true;
        iCell.needsUpdate = true;
      }
    },
    clear() {
      bars.clear();
      geo.instanceCount = 0;
      igeo.instanceCount = 0;
    },
    dispose() {
      for (const off of offs) off?.();
      offs.length = 0;
      root.remove(mesh);
      root.remove(imesh);
      geo.dispose();
      igeo.dispose();
      plane.dispose();
      mat.dispose();
      imat.dispose();
      itex?.dispose();
    },
  };
}
