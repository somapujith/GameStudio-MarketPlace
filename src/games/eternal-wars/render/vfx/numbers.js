// Eternal Wars (feel): painted damage numbers in the three.js scene. createNumberLayer({ ctx, root }) -> { hit(d), heal(d, x, z), update(dt,
// player, hidden), clear(), dispose() }. One glyph atlas painted once on a canvas (ink outline + drop shadow, a brushed fill, our palette),
// every digit an instance of ONE InstancedBufferGeometry (one draw call), camera-facing, drawn over the scene. Pooled: no per-frame
// allocations. Numbers pop and rise on a slight random arc; rapid hits on one target stack into one growing number; heavy and critical
// blows are bigger (a crit shudders as it lands); a number never sits over the prince (it slides sideways off him). Words from the
// same atlas: "BREAK!" when a shield's guard gives (`guard-break`), "DODGE" when a foe skips away (`dodge`): they stamp in over the
// foe's bar and rise straight up. Reduced motion: no pop, no arc, no shudder, a slow rise.
import * as THREE from 'three';

export const NUM = Object.freeze({
  cap: 32,
  glyphsPer: 6,
  life: 0.9,
  lifeBig: 1.15,
  stackWindow: 0.45, // s: another hit on the same target within this adds to its number
  fade: 0.28,
  size: Object.freeze({ small: 0.44, normal: 0.6, heavy: 0.78, big: 0.96 }), // glyph height, metres
  rise: 2.3, // m/s up at the start (view space)
  grav: 3.4, // m/s^2 pulling it back: a short arc that peaks ~0.7 s in
  drift: Object.freeze([0.18, 0.5]), // m/s sideways, random side
  above: 0.75, // m above the head anchor (clear of the health bar)
  avoid: 0.12, // extra margin (NDC fraction of the prince's half-width) kept clear around him
});

/** Fill colours (the base palette #18152f #ff5367 #ffce94 #ffe998, plus the element colours of the vfx). */
export const NUM_COLOURS = Object.freeze({
  physical: '#ffe998', heavy: '#ffc070', crit: '#ff5367', fire: '#ff9a4a', lightning: '#c4e6ff', water: '#7ae8dc', shadow: '#cfa6ff',
  venom: '#b6f06a', player: '#ff5367', heal: '#b9f27a', block: '#c9d3e0', break: '#ffd166', dodge: '#dfe6f2',
});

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

/** The pure pool of numbers. */
export function createNumbers(cap = NUM.cap) {
  const list = [];
  for (let i = 0; i < cap; i++) {
    list.push({ alive: false, target: '', kind: '', text: '', value: 0, crit: false, x: 0, y: 0, z: 0, age: 0, life: 1, size: 0.4, colour: '#ffffff', vx: 0, pop: 0, repop: 0, last: 0, stacks: 0, push: 0, pushTo: 0, born: 0 });
  }
  return { list, clock: 0, seq: 0 };
}

/**
 * Add a number (or stack onto the live one of the same target and kind hit within NUM.stackWindow). Returns the entry.
 * o: { target, x, y, z, amount, kind, size ('small'|'normal'|'heavy'|'big'), colour, crit, rand () -> [0,1) }
 */
export function addNumber(nums, o) {
  const now = nums.clock;
  const list = nums.list;
  if (o.kind !== 'block' && o.kind !== 'word') {
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (!n.alive || n.target !== o.target || n.kind !== o.kind || now - n.last > NUM.stackWindow) continue;
      n.value += o.amount || 0;
      n.last = now;
      n.stacks++;
      n.repop = 1;
      n.age = Math.min(n.age, 0.12);
      n.crit = n.crit || !!o.crit;
      const s = NUM.size[o.size] || NUM.size.normal;
      n.size = Math.max(n.size, s) * (n.stacks < 6 ? 1.04 : 1);
      if (o.size === 'heavy' || o.size === 'big') n.colour = o.colour;
      n.life = Math.max(n.life, o.size === 'heavy' || o.size === 'big' ? NUM.lifeBig : NUM.life);
      return n;
    }
  }
  let slot = null;
  for (let i = 0; i < list.length; i++) if (!list[i].alive) {
    slot = list[i];
    break;
  }
  if (!slot) {
    slot = list[0];
    for (let i = 1; i < list.length; i++) if (list[i].born < slot.born) slot = list[i];
  }
  const r = typeof o.rand === 'function' ? o.rand : Math.random;
  const big = o.size === 'heavy' || o.size === 'big';
  slot.alive = true;
  slot.target = o.target || '';
  slot.kind = o.kind || 'enemy';
  slot.text = o.kind === 'word' ? String(o.text || '').slice(0, NUM.glyphsPer) : '';
  slot.value = o.amount || 0;
  slot.crit = !!o.crit;
  slot.x = o.x;
  slot.y = o.y;
  slot.z = o.z;
  slot.age = 0;
  slot.life = big ? NUM.lifeBig : NUM.life;
  slot.size = NUM.size[o.size] || NUM.size.normal;
  slot.colour = o.colour || NUM_COLOURS.physical;
  slot.vx = o.kind === 'word' ? 0 : (r() < 0.5 ? -1 : 1) * (NUM.drift[0] + r() * (NUM.drift[1] - NUM.drift[0]));
  if (o.kind === 'word') slot.life = NUM.lifeBig;
  slot.pop = 0;
  slot.repop = 0;
  slot.last = now;
  slot.stacks = 0;
  slot.push = 0;
  slot.pushTo = 0;
  slot.born = ++nums.seq;
  return slot;
}

export function stepNumbers(nums, dt) {
  nums.clock += dt;
  const list = nums.list;
  for (let i = 0; i < list.length; i++) {
    const n = list[i];
    if (!n.alive) continue;
    n.age += dt;
    if (n.repop > 0) n.repop = Math.max(0, n.repop - dt / 0.12);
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

/** Scale over a number's life: pops past full size and settles (stacking re-pops it a little). Reduced motion: none. */
export function popScale(n, reduced = false) {
  if (reduced) return 1;
  const a = n.age;
  // words and crits stamp in from bigger
  const peak = n.kind === 'word' ? 1.75 : n.crit ? 1.6 : 1.38;
  const from = n.kind === 'word' ? 2.2 : 0.55;
  let s;
  if (a < 0.06) s = from + (peak - from) * (a / 0.06);
  else if (a < 0.17) s = peak - (peak - 1) * ((a - 0.06) / 0.11);
  else s = 1;
  return s * (1 + 0.22 * n.repop);
}

/** A crit's shudder as it lands (view metres, sideways): a few fast swings that die out in 0.22 s. 0 for anything else. */
export function shudderOf(n, reduced = false) {
  if (reduced || !n.crit || n.age > 0.22) return 0;
  return Math.sin(n.age * 95) * 0.06 * (1 - n.age / 0.22);
}

export function alphaOf(n) {
  if (!n.alive) return 0;
  const left = n.life - n.age;
  return Math.max(0, Math.min(1, n.age / 0.03, left / NUM.fade));
}

/** View-space offset (metres) of a number from its anchor: a short arc (reduced motion: a slow straight rise). */
export function offsetOf(n, reduced = false, out = { x: 0, y: 0 }) {
  const t = n.age;
  if (reduced) {
    out.x = n.push;
    out.y = 0.45 * t;
    return out;
  }
  if (n.kind === 'word') {
    // straight up, easing out
    out.x = n.push;
    out.y = 0.9 * (1 - Math.exp(-t * 2.2));
    return out;
  }
  out.x = n.vx * t + n.push + shudderOf(n);
  out.y = NUM.rise * t - 0.5 * NUM.grav * t * t;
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
  const tint = new THREE.Color();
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
    addNumber(nums, { target: d.target === 'player' ? 'player' : d.id || '', x, y: anchorY(d.target === 'player' ? 'player' : d.id) + NUM.above, z, amount: d.amount || 0, kind: cls.kind, size: cls.size, colour: cls.colour, crit: !!d.crit, rand });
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
        const s = n.size * popScale(n, red);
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
        tint.set(n.colour);
        let x0 = off.x - width / 2;
        for (let c = 0; c < text.length && c < NUM.glyphsPer && gi < G; c++) {
          const gIdx = glyphIndex(text[c]);
          const adv = (atlas.advance[gIdx] || 0.6) * s;
          aCenter.setXYZ(gi, n.x, n.y, n.z);
          aOff.setXY(gi, x0 + adv / 2, off.y);
          aSize.setX(gi, s);
          aU.setXY(gi, gIdx / GLYPHS.length, (gIdx + 1) / GLYPHS.length);
          aTint.setXYZW(gi, tint.r, tint.g, tint.b, a);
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
