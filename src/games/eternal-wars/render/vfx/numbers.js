// Eternal Wars (feel / UI motion): painted damage numbers in the three.js scene. createNumberLayer({ ctx, root }) -> { hit(d), heal(d, x, z),
// update(dt, player, hidden), clear(), dispose() }. One glyph atlas painted once on a canvas (ink outline + drop shadow, a brushed fill, our
// palette), every digit an instance of ONE InstancedBufferGeometry (one draw call), camera-facing, drawn over the scene. Pooled: no
// per-frame allocations. The motion follows kit/MOTION.md ("merge, don't spam"; "the UI runs on screen time"):
//   hold    a number lands at full size (one instant punch, settled in 0.17 s) and HOLDS on its foe for NUM.stackWindow (0.25 s), riding
//           with it. Another hit from the SAME source adds into it (the number pulses 1.1x) and keeps it holding 0.5 s more; a hit from a
//           different source opens its own column beside it (0, +, -, three to a row, rows stacking up)
//   leave   then it lets go: drifts up and to a random side on a jump-hang-glide curve, shrinks to 0.75 in 0.1 s and cools from its colour
//           to dark ink while it fades (life ~0.8 s)
//   crits   1.8x the size, crimson, collapse to half size in 75 ms and turn gold, a longer drift (life ~1.05 s)
//   prince  his own damage in crimson beside him: a quick rise, shrinks at once, gone in ~0.55 s
// Words from the same atlas: "BREAK!" when a shield's guard gives (`guard-break`), "DODGE" when a foe skips away (`dodge`): they stamp in
// over the foe's bar and rise straight up. dt is REAL time (hit-stop and slow motion never slow a number). Reduced motion: no pop, no
// jump, no shrink, a slow straight rise.
import * as THREE from 'three';

export const NUM = Object.freeze({
  cap: 32,
  glyphsPer: 6,
  life: 0.9,
  lifeBig: 1.15, // no number outlives this (unless merges keep it holding)
  stackWindow: 0.25, // s a fresh number holds on its foe; same-source hits inside the hold add into it
  holdExtend: 0.5, // s each merged hit keeps it holding past that hit
  holdMax: 2.5, // s: a never-ending combo still lets go
  fade: 0.25,
  size: Object.freeze({ small: 0.44, normal: 0.6, heavy: 0.78, big: 1.08 }), // glyph height, metres (a crit is 1.8x a normal number)
  colX: 1.1, // m: a second / third source's column beside the first (view space)
  rowY: 0.66, // m: rows of columns stack up
  dx: 1.5, // m: the most a number drifts sideways as it leaves (random side and amount)
  above: 0.75, // m above the head anchor (clear of the health bar)
  avoid: 0.12, // extra margin (NDC fraction of the prince's half-width) kept clear around him
});

/** Fill colours (the base palette #18152f #ff5367 #ffce94 #ffe998, plus the element colours of the vfx). */
export const NUM_COLOURS = Object.freeze({
  physical: '#fff4dc', heavy: '#ffc070', crit: '#ff5367', fire: '#ff9a4a', lightning: '#c4e6ff', water: '#7ae8dc', shadow: '#cfa6ff',
  venom: '#b6f06a', player: '#ff5367', heal: '#b9f27a', block: '#c9d3e0', break: '#ffd166', dodge: '#dfe6f2',
  ink: '#1a1430', gold: '#ffc83a',
});

/**
 * How each kind of number moves after it lands (s, m, scale). hold: s on the foe; tail: s from letting go to gone; rise / riseT: metres
 * up over riseT s on the 1-D Bezier `ease` (0.99, 0.1: a jump, a hang, a glide; 0.99, 1: fast start, soft landing); shrinkAt / shrinkDur /
 * shrinkTo: s after letting go, how fast, to what scale; inkAt / inkDur: when and how fast it cools to its end colour; fade: the last s;
 * peak: the landing punch (instant, settles in 0.17 s).
 */
export const PROFILES = Object.freeze({
  enemy: Object.freeze({ hold: 0.25, tail: 0.55, rise: 1.2, riseT: 1, ease: [0.99, 0.1], shrinkAt: 0.1, shrinkDur: 0.1, shrinkTo: 0.75, inkAt: 0.1, inkDur: 0.4, fade: 0.25, peak: 1.35 }),
  crit: Object.freeze({ hold: 0.25, tail: 0.8, rise: 2.4, riseT: 2, ease: [0.99, 0.1], shrinkAt: 0.1, shrinkDur: 0.075, shrinkTo: 0.5, inkAt: 0.1, inkDur: 0.5, fade: 0.25, peak: 1.22 }),
  heal: Object.freeze({ hold: 0.15, tail: 0.6, rise: 1.3, riseT: 1, ease: [0.99, 0.1], shrinkAt: 0.15, shrinkDur: 0.12, shrinkTo: 0.8, inkAt: 0, inkDur: 0, fade: 0.25, peak: 1.3 }),
  player: Object.freeze({ hold: 0.1, tail: 0.45, rise: 1.5, riseT: 0.5, ease: [0.99, 1], shrinkAt: 0, shrinkDur: 0.045, shrinkTo: 0.55, inkAt: 0, inkDur: 0, fade: 0.06, peak: 1.25 }),
});
const profileOf = (n) => (n.crit && n.kind !== 'heal' && n.kind !== 'player' ? PROFILES.crit : PROFILES[n.kind] || PROFILES.enemy);

/** The words a foe's moment shows (event -> text, colour, size). */
export const WORDS = Object.freeze({
  'guard-break': Object.freeze({ text: 'BREAK!', colour: NUM_COLOURS.break, size: 'heavy' }),
  dodge: Object.freeze({ text: 'DODGE', colour: NUM_COLOURS.dodge, size: 'small' }),
});

/** The glyphs in the atlas: digits, '+', '!', '#' drawn as a small shield (a blow stopped by armour), and the letters of WORDS. */
export const GLYPHS = '0123456789+!#BREAKDOG';

const TICK_SOURCES = new Set(['status', 'zone', 'hazard']);

/** How a `hit` event shows: { kind, size, colour } (kind: 'enemy' | 'player' | 'block' | 'tick'), or null for no number. */
export function classifyHit(d) {
  if (!d || !(d.amount > 0 || d.blocked)) return null;
  if (d.target === 'player') return { kind: 'player', size: TICK_SOURCES.has(d.source) ? 'small' : 'normal', colour: NUM_COLOURS.player };
  if (d.blocked) return { kind: 'block', size: 'small', colour: NUM_COLOURS.block };
  const el = NUM_COLOURS[d.element] && d.element !== 'physical' ? NUM_COLOURS[d.element] : null;
  if (TICK_SOURCES.has(d.source)) return { kind: 'tick', size: 'small', colour: el || NUM_COLOURS.physical };
  if (d.crit) return { kind: 'enemy', size: 'big', colour: NUM_COLOURS.crit };
  if (d.heavy) return { kind: 'enemy', size: 'heavy', colour: el || NUM_COLOURS.heavy };
  return { kind: 'enemy', size: 'normal', colour: el || NUM_COLOURS.physical };
}

// colours as linear rgb (the shader ends in colorspace_fragment), parsed once per hex
const RGB = new Map();
function rgbOf(hex, out) {
  let c = RGB.get(hex);
  if (!c) {
    const col = new THREE.Color(hex);
    c = [col.r, col.g, col.b];
    RGB.set(hex, c);
  }
  out[0] = c[0];
  out[1] = c[1];
  out[2] = c[2];
  return out;
}

/** The pure pool of numbers. */
export function createNumbers(cap = NUM.cap) {
  const list = [];
  for (let i = 0; i < cap; i++) {
    list.push({
      alive: false, target: '', source: '', kind: '', text: '', value: 0, crit: false, x: 0, y: 0, z: 0, age: 0, hold: NUM.stackWindow, life: 1,
      fade: NUM.fade, size: 0.4, colour: '#ffffff', c0: [1, 1, 1], c1: [1, 1, 1], vx: 0, dx: 0, col: 0, row: 0, slot: 0, repop: 0, last: 0,
      stacks: 0, push: 0, pushTo: 0, born: 0,
    });
  }
  return { list, clock: 0, seq: 0 };
}

/** The end colour a kind cools to: dark ink for foes' numbers, gold for a crit; heals and the prince's own keep theirs. */
function endColour(kind, crit, colour) {
  if (kind === 'heal' || kind === 'player' || kind === 'word') return colour;
  return crit ? NUM_COLOURS.gold : NUM_COLOURS.ink;
}

/**
 * Add a number, or merge it into the live one of the same target, kind and source that is still holding (crits, blocks and words
 * never merge). Returns the entry. o: { target, source, x, y, z, amount, kind, size ('small'|'normal'|'heavy'|'big'), colour, crit,
 * text (words), rand () -> [0,1) }
 */
export function addNumber(nums, o) {
  const now = nums.clock;
  const list = nums.list;
  const kind = o.kind || 'enemy';
  const src = o.source || '';
  if (kind !== 'block' && kind !== 'word' && !o.crit) {
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (!n.alive || n.crit || n.target !== (o.target || '') || n.kind !== kind || n.source !== src || n.age > n.hold) continue;
      n.value += o.amount || 0;
      n.last = now;
      n.stacks++;
      n.repop = 1;
      n.hold = Math.min(NUM.holdMax, Math.max(n.hold, n.age + NUM.holdExtend));
      n.life = n.hold + profileOf(n).tail;
      const s = NUM.size[o.size] || NUM.size.normal;
      if (s > n.size) n.size = s;
      if (o.size === 'heavy' && o.colour) {
        n.colour = o.colour;
        rgbOf(o.colour, n.c0);
      }
      return n;
    }
  }
  let slot = null;
  for (let i = 0; i < list.length; i++)
    if (!list[i].alive) {
      slot = list[i];
      break;
    }
  if (!slot) {
    slot = list[0];
    for (let i = 1; i < list.length; i++) if (list[i].born < slot.born) slot = list[i];
  }
  const r = typeof o.rand === 'function' ? o.rand : Math.random;
  slot.alive = true;
  slot.target = o.target || '';
  slot.source = src;
  slot.kind = kind;
  slot.text = kind === 'word' ? String(o.text || '').slice(0, NUM.glyphsPer) : '';
  slot.value = o.amount || 0;
  slot.crit = !!o.crit;
  slot.x = o.x;
  slot.y = o.y;
  slot.z = o.z;
  slot.age = 0;
  slot.size = NUM.size[o.size] || NUM.size.normal;
  slot.colour = o.colour || NUM_COLOURS.physical;
  rgbOf(slot.colour, slot.c0);
  rgbOf(endColour(kind, slot.crit, slot.colour), slot.c1);
  slot.vx = 0;
  slot.repop = 0;
  slot.last = now;
  slot.stacks = 0;
  slot.push = 0;
  slot.pushTo = 0;
  slot.col = 0;
  slot.row = 0;
  slot.slot = 0;
  slot.born = ++nums.seq;
  if (kind === 'word') {
    slot.hold = 0;
    slot.life = NUM.lifeBig;
    slot.fade = NUM.fade;
    slot.dx = 0;
    return slot;
  }
  const p = profileOf(slot);
  slot.hold = p.hold;
  slot.life = p.hold + p.tail;
  slot.fade = p.fade;
  // where it drifts as it leaves: a random side and amount (the prince's own: straight up beside him)
  slot.dx = kind === 'player' ? 0 : (r() * 2 - 1) * NUM.dx * (slot.crit ? 0.45 : 1);
  // a different source on a foe that already shows a holding number opens the next free column (0, +, -; three to a row, rows up)
  if (kind !== 'player' && slot.target) {
    let used = 0;
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (n !== slot && n.alive && n.target === slot.target && n.kind !== 'word' && n.age <= n.hold) used |= 1 << Math.min(30, n.slot);
    }
    let k = 0;
    while (used & (1 << k) && k < 30) k++;
    slot.slot = k;
    slot.col = [0, 1, -1][k % 3] * NUM.colX;
    slot.row = Math.floor(k / 3) * NUM.rowY;
    if (slot.crit) {
      // crits jitter a little in their row
      slot.col += (r() * 2 - 1) * 0.18;
      slot.row += (r() * 2 - 1) * 0.05;
    }
  }
  return slot;
}

export function stepNumbers(nums, dt) {
  nums.clock += dt;
  const list = nums.list;
  for (let i = 0; i < list.length; i++) {
    const n = list[i];
    if (!n.alive) continue;
    n.age += dt;
    if (n.repop > 0) n.repop = Math.max(0, n.repop - dt / 0.1);
    n.push += (n.pushTo - n.push) * (1 - Math.exp(-dt * 22));
    if (n.age >= n.life) n.alive = false;
  }
}

/** What a number reads: '12', '+5', '30!', '#' (the shield), or its word ('BREAK!'). */
export function numberText(n) {
  if (n.kind === 'block') return '#';
  if (n.kind === 'word') return n.text || '';
  const v = Math.max(1, Math.round(n.value));
  if (n.kind === 'heal') return `+${v}`;
  return n.crit ? `${v}!` : `${v}`;
}

/** A 1-D cubic Bezier from 0 to 1 with control values a, b (the curves of kit/MOTION.md: 0.99/0.1 jump-hang-glide). */
export function bez(t, a, b) {
  const x = t <= 0 ? 0 : t >= 1 ? 1 : t;
  const m = 1 - x;
  return 3 * m * m * x * a + 3 * m * x * x * b + x * x * x;
}

/**
 * The landing punch and the merge pulse: a number lands too big (instant), settles by 0.17 s; every merged hit pulses it 1.1x. Words
 * stamp in from 2.2x. Reduced motion: none.
 */
export function popScale(n, reduced = false) {
  if (reduced) return 1;
  const a = n.age;
  if (n.kind === 'word') {
    const s = a < 0.06 ? 2.2 + (1.75 - 2.2) * (a / 0.06) : a < 0.17 ? 1.75 - 0.75 * ((a - 0.06) / 0.11) : 1;
    return s;
  }
  const peak = profileOf(n).peak;
  const s = a < 0.06 ? peak : a < 0.17 ? peak - (peak - 1) * ((a - 0.06) / 0.11) : 1;
  return s * (1 + 0.1 * (n.repop || 0));
}

/** The exit shrink: 1 while holding, then down to the kind's shrinkTo (0.75; a crit collapses to 0.5 in 75 ms). Reduced motion: 1. */
export function shrinkOf(n, reduced = false) {
  if (reduced || n.kind === 'word') return 1;
  const p = profileOf(n);
  const u = n.age - (n.hold ?? NUM.stackWindow) - p.shrinkAt;
  if (u <= 0) return 1;
  const k = p.shrinkDur > 0 ? Math.min(1, u / p.shrinkDur) : 1;
  return 1 + (p.shrinkTo - 1) * k;
}

/** The colour now (linear rgb into out): its own while holding, cooling to its end colour (ink; gold for a crit) as it leaves. */
export function tintOf(n, out = [0, 0, 0]) {
  const p = n.kind === 'word' ? null : profileOf(n);
  let k = 0;
  if (p && p.inkDur > 0) k = Math.min(1, Math.max(0, (n.age - (n.hold ?? NUM.stackWindow) - p.inkAt) / p.inkDur));
  out[0] = n.c0[0] + (n.c1[0] - n.c0[0]) * k;
  out[1] = n.c0[1] + (n.c1[1] - n.c0[1]) * k;
  out[2] = n.c0[2] + (n.c1[2] - n.c0[2]) * k;
  return out;
}

/** Fully there from the first frame (no fade in), fading over its kind's last `fade` s. */
export function alphaOf(n) {
  if (!n.alive) return 0;
  const left = n.life - n.age;
  return Math.max(0, Math.min(1, left / (n.fade || NUM.fade)));
}

/**
 * View-space offset (metres) of a number from its anchor: its column while it holds, then the drift up and aside on its kind's curve
 * (reduced motion: a slow straight rise). Words rise straight up.
 */
export function offsetOf(n, reduced = false, out = { x: 0, y: 0 }) {
  const t = n.age;
  const col = n.col || 0;
  const row = n.row || 0;
  const u = t - (n.hold ?? NUM.stackWindow);
  if (reduced) {
    out.x = n.push + col;
    out.y = row + 0.45 * Math.max(0, u);
    return out;
  }
  if (n.kind === 'word') {
    // straight up, easing out
    out.x = n.push;
    out.y = 0.9 * (1 - Math.exp(-t * 2.2));
    return out;
  }
  const p = profileOf(n);
  const k = u > 0 ? bez(u / p.riseT, p.ease[0], p.ease[1]) : 0;
  out.x = col + (n.vx || 0) * t + (n.dx || 0) * k + n.push;
  out.y = row + p.rise * k;
  return out;
}

/**
 * Sideways push (metres, signed) that keeps a number's box clear of the prince's box, both in NDC: number centre (nx, ny) and
 * half-size (nw, nh); prince centre x px, his vertical span [py0, py1], half-width pw. mPerNdc converts NDC x to metres. 0 when clear.
 */
export function avoidPush(nx, ny, nw, nh, px, py0, py1, pw, mPerNdc) {
  if (ny + nh < py0 || ny - nh > py1) return 0;
  const gap = Math.abs(nx - px) - (nw + pw);
  if (gap >= 0) return 0;
  const side = nx >= px ? 1 : -1;
  return side * -gap * mPerNdc;
}

// ---------------------------------------------------------------------------------------------------------------- the painted atlas
const CELL_W = 80;
const CELL_H = 104;
const FONT = '"Bricolage Grotesque Variable", "Plus Jakarta Sans Variable", "Arial Black", sans-serif';

function drawShield(g, cx, cy, s) {
  g.beginPath();
  g.moveTo(cx, cy - s);
  g.quadraticCurveTo(cx + s * 0.9, cy - s * 0.85, cx + s * 0.82, cy - s * 0.2);
  g.quadraticCurveTo(cx + s * 0.7, cy + s * 0.7, cx, cy + s);
  g.quadraticCurveTo(cx - s * 0.7, cy + s * 0.7, cx - s * 0.82, cy - s * 0.2);
  g.quadraticCurveTo(cx - s * 0.9, cy - s * 0.85, cx, cy - s);
  g.closePath();
}

/**
 * Paint the atlas into RGBA bytes (rows bottom-up, ready for a DataTexture): R = fill brightness (brushed), G = fill mask, A = coverage
 * (fill + ink outline + ink drop shadow). Returns { data, width, height, advance: [per glyph, in cell heights] } or null without a canvas.
 */
export function paintAtlas(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc?.createElement) return null;
  const W = CELL_W * GLYPHS.length;
  const H = CELL_H;
  const mk = () => {
    const c = doc.createElement('canvas');
    c.width = W;
    c.height = H;
    return c;
  };
  const cf = mk();
  const co = mk();
  const cl = mk();
  const gf = cf.getContext?.('2d');
  const go = co.getContext?.('2d');
  const gl = cl.getContext?.('2d');
  if (!gf || !go || !gl) return null;
  const font = `800 74px ${FONT}`;
  const advance = [];
  let seed = 7;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (const g of [gf, go, gl]) {
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineCap = 'round';
  }
  for (let i = 0; i < GLYPHS.length; i++) {
    const ch = GLYPHS[i];
    const cx = i * CELL_W + CELL_W / 2;
    const cy = CELL_H / 2 + 3;
    const shape = (g, mode) => {
      if (ch === '#') {
        drawShield(g, cx, cy, 30);
        if (mode === 'fill') g.fill();
        else g.stroke();
      } else if (mode === 'fill') g.fillText(ch, cx, cy);
      else g.strokeText(ch, cx, cy);
    };
    // the ink: a thick outline and a drop shadow down-right
    go.strokeStyle = '#fff';
    go.fillStyle = '#fff';
    go.lineWidth = 15;
    go.save();
    go.translate(4, 5);
    shape(go, 'stroke');
    shape(go, 'fill');
    go.restore();
    shape(go, 'stroke');
    // the fill mask
    gf.fillStyle = '#fff';
    shape(gf, 'fill');
    // the fill brightness: a top-lit gradient with dry brush streaks, clipped to the glyph
    gl.save();
    gl.beginPath();
    gl.rect(i * CELL_W, 0, CELL_W, CELL_H);
    gl.clip();
    const grad = gl.createLinearGradient(0, cy - 34, 0, cy + 34);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.45, '#d8d8d8');
    grad.addColorStop(1, '#8a8a8a');
    gl.fillStyle = grad;
    shape(gl, 'fill');
    gl.globalCompositeOperation = 'source-atop';
    for (let k = 0; k < 9; k++) {
      const y = cy - 34 + rnd() * 68;
      gl.strokeStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.55)' : 'rgba(60,60,60,0.35)';
      gl.lineWidth = 2 + rnd() * 3;
      gl.beginPath();
      gl.moveTo(i * CELL_W, y + 6);
      gl.lineTo(i * CELL_W + CELL_W, y - 6 - rnd() * 6);
      gl.stroke();
    }
    gl.restore();
    advance.push(ch === '#' ? 0.66 : Math.min(0.78, (gf.measureText(ch).width + 10) / CELL_H));
  }
  const f = gf.getImageData(0, 0, W, H).data;
  const o = go.getImageData(0, 0, W, H).data;
  const l = gl.getImageData(0, 0, W, H).data;
  const data = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const src = y * W * 4;
    const dst = (H - 1 - y) * W * 4; // bottom-up rows: v = 0 is the bottom of the glyph
    for (let x = 0; x < W * 4; x += 4) {
      const fa = f[src + x + 3];
      const oa = o[src + x + 3];
      data[dst + x] = l[src + x];
      data[dst + x + 1] = fa;
      data[dst + x + 2] = 0;
      data[dst + x + 3] = Math.max(fa, oa);
    }
  }
  return { data, width: W, height: H, advance };
}

const VERT = /* glsl */ `
attribute vec3 aCenter;
attribute vec2 aOff;
attribute float aSize;
attribute vec2 aU;
attribute vec4 aTint;
varying vec2 vUv;
varying vec4 vTint;
void main() {
  vec4 mv = modelViewMatrix * vec4(aCenter, 1.0);
  mv.xy += aOff + position.xy * vec2(aSize * ${(CELL_W / CELL_H).toFixed(4)}, aSize);
  gl_Position = projectionMatrix * mv;
  vUv = vec2(mix(aU.x, aU.y, position.x + 0.5), position.y + 0.5);
  vTint = aTint;
}`;
const FRAG = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uInk;
varying vec2 vUv;
varying vec4 vTint;
void main() {
  vec4 s = texture2D(uAtlas, vUv);
  float a = s.a * vTint.a;
  if (a < 0.02) discard;
  vec3 fill = vTint.rgb * (0.66 + 0.5 * s.r);
  gl_FragColor = vec4(mix(uInk, fill, s.g), a);
  #include <colorspace_fragment>
}`;

export function createNumberLayer({ ctx, root, anchors = null }) {
  const nums = createNumbers(NUM.cap);
  const reduced = () => !!ctx?.quality?.reducedMotion;
  let atlas = paintAtlas();
  if (!atlas) return { hit() {}, heal() {}, update() {}, clear() {}, dispose() {}, nums };
  const tex = new THREE.DataTexture(atlas.data, atlas.width, atlas.height, THREE.RGBAFormat);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  // repaint once the bundled display font has loaded (the first paint may have used the fallback)
  try {
    document.fonts?.load?.(`800 74px "Bricolage Grotesque Variable"`).then(() => {
      const again = paintAtlas();
      if (!again || disposed) return;
      atlas = again;
      tex.image.data.set(again.data);
      tex.needsUpdate = true;
    }, () => {});
  } catch {
    /* no font loading api */
  }

  const G = NUM.cap * NUM.glyphsPer;
  const plane = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = plane.index;
  geo.setAttribute('position', plane.getAttribute('position'));
  const attr = (n) => new THREE.InstancedBufferAttribute(new Float32Array(G * n), n).setUsage(THREE.DynamicDrawUsage);
  const aCenter = attr(3);
  const aOff = attr(2);
  const aSize = attr(1);
  const aU = attr(2);
  const aTint = attr(4);
  geo.setAttribute('aCenter', aCenter);
  geo.setAttribute('aOff', aOff);
  geo.setAttribute('aSize', aSize);
  geo.setAttribute('aU', aU);
  geo.setAttribute('aTint', aTint);
  geo.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: { uAtlas: { value: tex }, uInk: { value: new THREE.Color('#130f26') } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 998;
  mesh.name = 'ew-damage-numbers';
  root.add(mesh);
  let disposed = false;

  let seed = 0x2545f491;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const anchorY = (id) => {
    const an = id ? anchors?.get(id) : null;
    return an ? an.y : 1.75;
  };
  const glyphIndex = (ch) => {
    const i = GLYPHS.indexOf(ch);
    return i < 0 ? 0 : i;
  };
  const tint = [1, 1, 1];
  const v = new THREE.Vector3();
  const off = { x: 0, y: 0 };

  /** A word over a foe (WORDS[type]) at (x, z), above where its bar sits. */
  function word(type, d) {
    const w = WORDS[type];
    if (!w || !d || !Number.isFinite(d.x) || !Number.isFinite(d.z)) return;
    addNumber(nums, { target: d.id || '', x: d.x, y: anchorY(d.id) + NUM.above + 0.35, z: d.z, amount: 0, kind: 'word', text: w.text, size: w.size, colour: w.colour, rand });
  }
  const offs = [];
  if (typeof ctx?.on === 'function') for (const type of Object.keys(WORDS)) offs.push(ctx.on(type, (d) => word(type, d)));

  function place(d, cls, x, z) {
    // the source keys the merge: a combo of strikes grows one number, a cast landing at the same time gets its own column
    const source = cls.kind === 'tick' ? `tick:${d.element || d.source || ''}` : String(d.source || d.weapon || '');
    addNumber(nums, { target: d.target === 'player' ? 'player' : d.id || '', source, x, y: anchorY(d.target === 'player' ? 'player' : d.id) + NUM.above, z, amount: d.amount || 0, kind: cls.kind, size: cls.size, colour: cls.colour, crit: !!d.crit, rand });
  }

  return {
    nums,
    /** A `hit` event (enemy or prince). */
    hit(d) {
      const cls = classifyHit(d);
      if (!cls || !Number.isFinite(d.x) || !Number.isFinite(d.z)) return;
      place(d, cls, d.x, d.z);
    },
    /** A heal on the prince at (x, z). */
    heal(amount, x, z) {
      if (!(amount >= 1)) return;
      addNumber(nums, { target: 'player-heal', x, y: anchorY('player') + NUM.above, z, amount, kind: 'heal', size: 'normal', colour: NUM_COLOURS.heal, rand });
    },
    clear() {
      for (const n of nums.list) n.alive = false;
      geo.instanceCount = 0;
    },
    /** dt: REAL seconds (numbers are read in screen time). player: {x, z} interpolated, or null. hidden: hide them all. */
    update(dtIn, player, hidden) {
      const dt = dtIn * (ctx?.__hudSlow || 1); // (debug captures slow the read-outs down with the page's animations)
      stepNumbers(nums, dt);
      const cam = ctx?.view?.camera;
      if (hidden || !cam) {
        geo.instanceCount = 0;
        return;
      }
      const red = reduced();
      // the prince's box on screen (NDC): feet to head, a body's width
      let pIn = false;
      let px = 0;
      let py0 = 0;
      let py1 = 0;
      let pw = 0;
      if (player) {
        v.set(player.x, 0.05, player.z).project(cam);
        px = v.x;
        py0 = v.y;
        v.set(player.x, 2.05, player.z).project(cam);
        py1 = v.y;
        if (py1 < py0) {
          const t = py0;
          py0 = py1;
          py1 = t;
        }
        // half-width from a point 0.5 m to the camera's right
        const e = cam.matrixWorld.elements;
        v.set(player.x + e[0] * 0.5, 1.0 + e[1] * 0.5, player.z + e[2] * 0.5).project(cam);
        pw = Math.abs(v.x - px) * (1 + NUM.avoid);
        pIn = Number.isFinite(px) && Number.isFinite(pw);
      }
      const P = cam.projectionMatrix.elements;
      let gi = 0;
      for (let i = 0; i < nums.list.length; i++) {
        const n = nums.list[i];
        if (!n.alive) continue;
        const text = numberText(n);
        // while it holds, a foe's number rides with its foe (the anchor is the drawn head); then it lets go where it was
        if (n.age <= n.hold && n.kind !== 'word' && n.kind !== 'heal' && n.target) {
          const an = anchors?.get(n.target === 'player' ? 'player' : n.target);
          if (an && Number.isFinite(an.x) && Number.isFinite(an.z)) {
            n.x = an.x;
            n.z = an.z;
            if (Number.isFinite(an.y)) n.y = an.y + NUM.above;
          }
        }
        const s = n.size * popScale(n, red) * shrinkOf(n, red);
        let width = 0;
        for (let c = 0; c < text.length && c < NUM.glyphsPer; c++) width += (atlas.advance[glyphIndex(text[c])] || 0.6) * s;
        width *= 0.88; // (the glyphs overlap, below)
        offsetOf(n, red, off);
        // keep it off the prince: compare boxes in NDC, push sideways in view space
        if (pIn && n.kind !== 'player') {
          v.set(n.x, n.y, n.z).applyMatrix4(cam.matrixWorldInverse);
          const depth = cam.isOrthographicCamera ? 1 : Math.max(0.1, -v.z);
          const mPerNdc = depth / Math.max(1e-6, P[0]);
          // (tested where it is heading, so the push does not overshoot while it eases in)
          const nx = (v.x + off.x - n.push + n.pushTo) / mPerNdc + (cam.isOrthographicCamera ? P[12] : 0);
          const mPerNdcY = depth / Math.max(1e-6, P[5]);
          const ny = (v.y + off.y) / mPerNdcY + (cam.isOrthographicCamera ? P[13] : 0);
          const need = avoidPush(nx, ny, width / 2 / mPerNdc, (s * 0.5) / mPerNdcY, px, py0, py1, pw, mPerNdc);
          if (need !== 0 && Math.abs(n.pushTo + need) > Math.abs(n.pushTo)) n.pushTo += need;
        } else if (n.kind === 'player' && n.pushTo === 0) {
          // the prince's own damage: beside him, never on him
          n.pushTo = n.vx >= 0 ? 0.75 : -0.75;
        }
        const a = alphaOf(n);
        tintOf(n, tint);
        let x0 = off.x - width / 2;
        for (let c = 0; c < text.length && c < NUM.glyphsPer && gi < G; c++) {
          const gIdx = glyphIndex(text[c]);
          const adv = (atlas.advance[gIdx] || 0.6) * s;
          aCenter.setXYZ(gi, n.x, n.y, n.z);
          aOff.setXY(gi, x0 + adv / 2, off.y);
          aSize.setX(gi, s);
          aU.setXY(gi, gIdx / GLYPHS.length, (gIdx + 1) / GLYPHS.length);
          aTint.setXYZW(gi, tint[0], tint[1], tint[2], a);
          x0 += adv * 0.88; // the ink outlines overlap a little, like hand lettering
          gi++;
        }
      }
      geo.instanceCount = gi;
      if (gi) {
        aCenter.needsUpdate = true;
        aOff.needsUpdate = true;
        aSize.needsUpdate = true;
        aU.needsUpdate = true;
        aTint.needsUpdate = true;
      }
    },
    dispose() {
      disposed = true;
      for (const off of offs) off?.();
      offs.length = 0;
      root.remove(mesh);
      geo.dispose();
      plane.dispose();
      mat.dispose();
      tex.dispose();
    },
  };
}
