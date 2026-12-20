// Eternal Wars (ACTORS): the procedural stand-in characters, matching the final sheets in assets-source/eternal-wars/characters/final.
// Seen from ~24 m: big readable silhouettes and colour blocks (hair, horns, weapons a little oversized), no fine detail.
// Each design returns { layout, scale, geo: { all, slots }, sockets } and is built once per kind and shared by every actor of that kind.
import * as THREE from 'three';
import { B, between, createBuilder, lathe, makeLayout, taper, xform } from './rig.js';

const sphere = (r, w = 10, h = 8) => new THREE.SphereGeometry(r, w, h);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const cyl = (rt, rb, h, n = 8) => new THREE.CylinderGeometry(rt, rb, h, n);
const torus = (r, t, rs = 6, ts = 14, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, rs, ts, arc);
const cone = (r, h, n = 8) => new THREE.ConeGeometry(r, h, n);

const C = {
  princeSkin: '#c98656', hair: '#2b1812', red: '#b51f2b', gold: '#e2a632', cream: '#efe1c2', steel: '#dfe5ee', leather: '#6b3c22',
  beads: '#5b2a18', asura: '#9a5aac', asuraDark: '#6e3a80', horn: '#5d3b2c', orange: '#e0761f', bronze: '#c28a2f', bronzeDark: '#6d4416',
  vSkin: '#5f6890', violet: '#7c2a68', vBlade: '#a3315e', wood: '#4c3020', ochre: '#e9a424', yama: '#2b3247', yamaRed: '#a61d22',
  cSkin: '#c48a5c', saffron: '#e28a2c', grey: '#8c8790', palm: '#d9b26c', straw: '#d6b467', sack: '#c3a070', post: '#6a4a2a',
  magenta: '#a02a86', ink: '#1a0f14', eye: '#120a0a',
};

/** The bare body every humanoid shares. o: { skin, bulk, waist, legs (cloth colour of the thighs/shins or null = skin), feet }. */
function body(b, o) {
  const k = o.bulk || 1;
  const skin = o.skin;
  const at = b.at;
  b.add(xform(sphere(0.115, 12, 10), at('head', 0, 0.14, 0.01), null, [0.92, 1.08, 1]), 'head', skin);
  b.add(between(taper(0.055, 0.06, 0.14), at('head', 0, -0.04, 0), at('head', 0, 0.1, 0)), 'head', skin);
  b.add(xform(sphere(1, 12, 8), at('chest', 0, 0.06, 0), null, [0.25 * k, 0.22, 0.15 * k]), 'chest', o.torso || skin);
  b.add(xform(sphere(1, 10, 8), at('spine', 0, 0.05, 0.01), null, [0.19 * k, 0.17, 0.13 * k]), 'spine', o.belly || o.torso || skin);
  b.add(xform(sphere(1, 10, 6), at('hips', 0, -0.02, 0), null, [0.18 * k, 0.13, 0.13 * k]), 'hips', o.waist || skin);
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R';
    const sh = at(`uArm${L}`);
    const el = at(`fArm${L}`);
    const wr = at(`hand${L}`);
    b.add(xform(sphere(0.095 * k, 10, 8), [sh[0] + 0.01 * s, sh[1] - 0.02, sh[2]]), `uArm${L}`, o.shoulder || skin);
    b.add(between(taper(0.058 * k, 0.078 * k, 0.32), el, [sh[0], sh[1] + 0.02, sh[2]]), `uArm${L}`, o.arm || skin);
    b.add(between(taper(0.045 * k, 0.06 * k, 0.28), wr, el), `fArm${L}`, skin);
    b.add(xform(sphere(0.055 * k, 8, 6), [wr[0], wr[1] - 0.05, wr[2] + 0.01], null, [0.85, 1.1, 1]), `hand${L}`, skin);
    const hp = at(`thigh${L}`);
    const kn = at(`shin${L}`);
    const an = [kn[0], kn[1] - 0.43, kn[2]];
    const legCloth = o.legs || skin;
    b.add(between(taper(0.08 * k, 0.11 * k, 0.47), kn, [hp[0], hp[1] + 0.03, hp[2]]), `thigh${L}`, o.thigh || legCloth);
    b.add(between(taper(0.05 * k, 0.075 * k, 0.45), an, kn), `shin${L}`, o.shin || legCloth);
    b.add(xform(box(0.09 * k, 0.06, 0.22), [an[0], 0.03, an[2] + 0.05]), `shin${L}`, o.feet || C.leather);
  }
}

/** Long wavy hair: a cap, side masses and a hanging mane on the hair bone (it sways). */
function hairMane(b, color, { len = 0.42, width = 1, bun = false, top = 0 } = {}) {
  const at = b.at;
  b.add(xform(sphere(0.135, 10, 8), at('head', 0, 0.19 + top, -0.02), null, [1.05 * width, 0.9, 1.08]), 'head', color);
  for (const s of [1, -1]) b.add(xform(sphere(0.085, 8, 6), at('head', 0.1 * s * width, 0.1, -0.04), null, [0.9, 1.3, 1]), 'head', color);
  b.add(xform(taper(0.09 * width, 0.15 * width, len), at('hair', 0, -len + 0.06, -0.02), null, [1.25, 1, 0.65]), 'hair', color);
  if (bun) b.add(xform(sphere(0.075, 8, 6), at('head', 0, 0.3 + top, -0.04)), 'head', color);
}

/** Curved horns. broken: 'L'|'R'|null (that side is a short jagged stump). */
function horns(b, color, { size = 1, broken = null, up = 0.12 } = {}) {
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R';
    const base = b.at('head', 0.08 * s, 0.24, 0);
    if (broken === L) {
      b.add(xform(cone(0.04 * size, 0.1 * size, 6), [base[0] + 0.03 * s, base[1] + 0.03, base[2]], [0, 0, -0.9 * s]), 'head', color);
      continue;
    }
    // a swept horn: an arc of a torus, thick at the root
    const arc = torus(0.13 * size, 0.034 * size, 5, 8, Math.PI * 0.75);
    xform(arc, [base[0] + 0.12 * s * size, base[1] + up * 0.2, base[2] - 0.02], [0, s > 0 ? 0 : Math.PI, Math.PI * 0.05]);
    b.add(arc, 'head', color);
    b.add(xform(cone(0.03 * size, 0.1 * size, 6), [base[0] + 0.25 * s * size, base[1] + 0.1 * size + up * 0.2, base[2] - 0.02], [0, 0, -0.2 * s]), 'head', color);
  }
}

function dhoti(b, color, { flare = 1, len = 0.3, border = null } = {}) {
  const hp = b.at('hips');
  b.add(xform(lathe([[0.17 * flare, 0.06], [0.21 * flare, -0.04], [0.25 * flare, -0.16], [0.26 * flare, -len]], 12), hp), 'hips', color);
  if (border) b.add(xform(torus(0.255 * flare, 0.018, 4, 16), [hp[0], hp[1] - len + 0.01, hp[2]], [Math.PI / 2, 0, 0]), 'hips', border);
}

function bands(b, color, bones, r = 0.075) {
  for (const [bone, dy] of bones) {
    for (const s of [1, -1]) {
      const L = s > 0 ? 'L' : 'R';
      b.add(xform(torus(r, 0.02, 4, 12), b.at(`${bone}${L}`, 0, dy, 0), [Math.PI / 2, 0, 0]), `${bone}${L}`, color);
    }
  }
}

/** A cloth strip hanging down the tail chain from the chain's first joint (smoothly skinned). */
function tailStrip(b, color, { w = 0.22, len = 0.9, segs = 8, edge = null, taperTo = 0.7, dz = -0.02 } = {}) {
  const top = b.at('tail0');
  const g = new THREE.PlaneGeometry(w, len, 1, segs);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i); // +len/2 .. -len/2
    const f = 0.5 - y / len; // 0 at the top, 1 at the tip
    p.setX(i, p.getX(i) * (1 - (1 - taperTo) * f));
  }
  xform(g, [top[0], top[1] - len / 2, top[2] + dz]);
  // two-sided: add the back face too (the same cloth), and a border stripe near the tip in the edge colour
  const back = g.clone();
  back.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI));
  back.translate(top[0] * 2, 0, (top[2] + dz) * 2);
  b.chain(g, ['tail0', 'tail1', 'tail2'], color);
  b.chain(back, ['tail0', 'tail1', 'tail2'], color);
  if (edge) {
    const bw = w * taperTo * 1.02;
    const tip = new THREE.BoxGeometry(bw, 0.07, 0.022);
    xform(tip, [top[0], top[1] - len + 0.09, top[2] + dz]);
    b.chain(tip, ['tail0', 'tail1', 'tail2'], edge);
  }
}

// ------------------------------------------------------------------ the designs

function prince() {
  const layout = makeLayout();
  const b = createBuilder(layout);
  body(b, { skin: C.princeSkin, bulk: 1.08, waist: C.cream, legs: C.cream, thigh: C.cream, feet: C.leather });
  hairMane(b, C.hair, { len: 0.46, width: 1.08 });
  b.add(xform(sphere(1, 8, 6), b.at('head', 0, 0.06, 0.08), null, [0.075, 0.07, 0.05]), 'head', C.hair); // full beard
  b.add(xform(box(0.02, 0.045, 0.01), b.at('head', 0, 0.2, 0.115)), 'head', C.red); // the tilak
  // rudraksha beads, the red sash over the left shoulder, the waist wrap and its hanging front panel
  b.add(xform(torus(0.13, 0.022, 5, 16), b.at('chest', 0, 0.2, 0.02), [Math.PI / 2 - 0.35, 0, 0], [1, 1.2, 1]), 'chest', C.beads);
  b.add(xform(box(0.15, 0.62, 0.05), b.at('chest', 0.02, 0.04, 0.12), [0, 0, -0.62]), 'chest', C.red);
  b.add(xform(box(0.17, 0.64, 0.04), b.at('chest', 0.02, 0.04, -0.12), [0, 0, 0.62]), 'chest', C.red);
  b.add(xform(torus(0.2, 0.05, 5, 16), b.at('hips', 0, 0.06, 0), [Math.PI / 2, 0, 0], [1.05, 0.8, 1]), 'hips', C.red);
  b.add(xform(torus(0.205, 0.018, 4, 16), b.at('hips', 0, 0.11, 0), [Math.PI / 2, 0, 0], [1.05, 0.8, 1]), 'hips', C.gold);
  b.add(xform(box(0.16, 0.5, 0.03), b.at('hips', 0.02, -0.2, 0.15), [0.12, 0, 0]), 'hips', C.red);
  b.add(xform(box(0.17, 0.04, 0.035), b.at('hips', 0.02, -0.44, 0.18), [0.12, 0, 0]), 'hips', C.gold);
  dhoti(b, C.cream, { flare: 1.05, len: 0.34, border: C.gold });
  bands(b, C.gold, [['uArm', -0.1], ['fArm', -0.22]], 0.072);
  // the trailing end of the sash (spring physics on the tail chain)
  tailStrip(b, C.red, { w: 0.2, len: 1.0, edge: C.gold, taperTo: 0.55 });
  // the Khadga: straight blade along the hand's +z, gold guard and pommel
  const f = b.at('handR', 0, -0.07, 0);
  b.add(xform(box(0.085, 0.02, 0.84), [f[0], f[1], f[2] + 0.5]), 'handR', C.steel);
  b.add(xform(cone(0.045, 0.14, 4), [f[0], f[1], f[2] + 0.99], [Math.PI / 2, Math.PI / 4, 0], [1, 1, 0.3]), 'handR', C.steel);
  b.add(xform(box(0.2, 0.04, 0.04), [f[0], f[1], f[2] + 0.08]), 'handR', C.gold);
  b.add(xform(cyl(0.022, 0.022, 0.16, 6), [f[0], f[1], f[2]], [Math.PI / 2, 0, 0]), 'handR', C.leather);
  b.add(xform(sphere(0.035, 6, 5), [f[0], f[1], f[2] - 0.1]), 'handR', C.gold);
  return { layout, scale: 1, geo: b.build(), sockets: { blade: { bone: B.handR, from: [0, -0.07, 0.1], to: [0, -0.07, 0.95] } } };
}

/** The three Paataala Asura soldiers share a base: purple skin, horns, leather vest, orange-red kilt, cream pants. */
function asuraBase(b, { bulk = 1, hornSize = 1, hair = C.hair, mane = 0.36 } = {}) {
  body(b, { skin: C.asura, bulk, waist: C.leather, torso: C.asura, legs: C.cream, shin: C.asura, feet: C.leather });
  hairMane(b, hair, { len: mane, width: 1 });
  horns(b, C.horn, { size: hornSize });
  b.add(xform(sphere(1, 10, 8), b.at('chest', 0, 0.04, 0), null, [0.255 * bulk, 0.2, 0.158 * bulk]), 'chest', C.leather); // vest
  b.add(xform(sphere(1, 10, 6), b.at('chest', 0, -0.02, 0.07), null, [0.12 * bulk, 0.1, 0.1]), 'chest', C.asura); // open front
  b.add(xform(torus(0.19 * bulk, 0.035, 4, 16), b.at('hips', 0, 0.07, 0), [Math.PI / 2, 0, 0], [1, 0.8, 1]), 'hips', C.gold);
  b.add(xform(box(0.2 * bulk, 0.36, 0.03), b.at('hips', 0, -0.15, 0.15 * bulk), [0.1, 0, 0]), 'hips', C.red);
  b.add(xform(box(0.13 * bulk, 0.3, 0.03), b.at('hips', 0.13 * bulk, -0.13, 0.11 * bulk), [0.1, 0.5, 0]), 'hips', C.orange);
  b.add(xform(box(0.13 * bulk, 0.3, 0.03), b.at('hips', -0.13 * bulk, -0.13, 0.11 * bulk), [0.1, -0.5, 0]), 'hips', C.orange);
  dhoti(b, C.cream, { flare: bulk, len: 0.26, border: C.orange });
  bands(b, C.gold, [['uArm', -0.08], ['fArm', -0.2]], 0.07 * bulk);
}

function spear() {
  const layout = makeLayout({ tail0: ['hips', 0, 0.02, -0.15] });
  const b = createBuilder(layout);
  asuraBase(b, { bulk: 0.98 });
  // quiver of spare spears on the back
  b.add(xform(cyl(0.06, 0.05, 0.5, 6), b.at('chest', 0.08, 0.02, -0.18), [0.25, 0, -0.35]), 'chest', C.leather);
  for (let i = 0; i < 3; i++) b.add(xform(cone(0.025, 0.12, 4), b.at('chest', 0.18 + i * 0.03, 0.3 + i * 0.02, -0.24 + i * 0.02), [0.25, 0, -0.35]), 'chest', C.steel);
  // the spear in the right hand along +z (thrown from the shoulder)
  const f = b.at('handR', 0, -0.07, 0);
  b.add(xform(cyl(0.018, 0.018, 1.9, 5), [f[0], f[1], f[2] + 0.35], [Math.PI / 2, 0, 0]), 'handR', C.wood);
  b.add(xform(cone(0.05, 0.22, 4), [f[0], f[1], f[2] + 1.39], [Math.PI / 2, 0, 0], [1, 1, 0.35]), 'handR', C.steel);
  for (const z of [1.25, 0.1, -0.55]) b.add(xform(cyl(0.026, 0.026, 0.05, 6), [f[0], f[1], f[2] + z], [Math.PI / 2, 0, 0]), 'handR', C.gold);
  tailStrip(b, C.red, { w: 0.16, len: 0.5, edge: C.orange, taperTo: 0.6, dz: -0.01 });
  return { layout, scale: 1, geo: b.build(), sockets: { tip: { bone: B.handR, from: [0, -0.07, -0.6], to: [0, -0.07, 1.4] } } };
}

function brute() {
  const layout = makeLayout({ tail0: ['hips', 0, 0.02, -0.18] });
  const b = createBuilder(layout);
  asuraBase(b, { bulk: 1.3, hornSize: 1.45, mane: 0.4 });
  b.add(xform(sphere(0.12, 8, 6), b.at('uArmL', 0.03, -0.02, 0), null, [1.1, 0.8, 1.1]), 'uArmL', C.bronze); // pauldrons
  b.add(xform(sphere(0.12, 8, 6), b.at('uArmR', -0.03, -0.02, 0), null, [1.1, 0.8, 1.1]), 'uArmR', C.bronze);
  b.add(xform(sphere(0.07, 8, 6), b.at('chest', 0, 0.02, 0.17)), 'chest', C.gold); // the medallion
  for (const s of [1, -1]) b.add(xform(cyl(0.085, 0.075, 0.26, 8), b.at(s > 0 ? 'shinL' : 'shinR', 0, -0.2, 0.01)), s > 0 ? 'shinL' : 'shinR', C.bronze); // greaves
  // the spiked mace in the right hand (along +z, swung overhead)
  const f = b.at('handR', 0, -0.07, 0);
  b.add(xform(cyl(0.03, 0.035, 0.6, 6), [f[0], f[1], f[2] + 0.22], [Math.PI / 2, 0, 0]), 'handR', C.wood);
  b.add(xform(sphere(0.13, 8, 6), [f[0], f[1], f[2] + 0.6], null, [1, 1, 1.45]), 'handR', C.bronze);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.add(xform(cone(0.035, 0.08, 4), [f[0] + Math.cos(a) * 0.13, f[1] + Math.sin(a) * 0.13, f[2] + 0.6], [0, 0, a - Math.PI / 2]), 'handR', C.gold);
  }
  // the big round bronze shield with a face, held in the left hand; the poses keep the hand level (_shield) so it faces forward
  const w = b.at('handL', -0.02, -0.06, 0.12);
  const sh = cyl(0.56, 0.56, 0.07, 18);
  b.add(xform(sh, w, [Math.PI / 2, 0, 0]), 'handL', C.bronze);
  b.add(xform(torus(0.53, 0.03, 4, 22), [w[0], w[1], w[2] + 0.04]), 'handL', C.gold);
  const face = [w[0], w[1], w[2] + 0.06];
  b.add(xform(sphere(0.2, 10, 6), face, null, [1, 1, 0.35]), 'handL', C.gold);
  for (const s of [1, -1]) b.add(xform(sphere(0.055, 6, 5), [face[0] + 0.11 * s, face[1] + 0.07, face[2] + 0.06], null, [1.2, 0.8, 0.5]), 'handL', C.bronzeDark);
  b.add(xform(box(0.22, 0.06, 0.04), [face[0], face[1] - 0.1, face[2] + 0.07]), 'handL', C.bronzeDark);
  for (const s of [1, -1]) b.add(xform(cone(0.022, 0.07, 4), [face[0] + 0.07 * s, face[1] - 0.15, face[2] + 0.08], [Math.PI, 0, 0]), 'handL', C.cream);
  tailStrip(b, C.red, { w: 0.24, len: 0.5, edge: C.orange, taperTo: 0.7, dz: -0.02 });
  return { layout, scale: 1.3, geo: b.build(), sockets: { mace: { bone: B.handR, from: [0, -0.07, 0.3], to: [0, -0.07, 0.75] } } };
}

function crescentBlade(f, flip) {
  const g = torus(0.24, 0.022, 3, 10, Math.PI * 0.55);
  g.scale(1, 1, 0.5);
  return xform(g, [f[0] - 0.22 * flip, f[1], f[2] + 0.08], [Math.PI / 2, 0, flip > 0 ? -0.2 : Math.PI + 0.2]);
}

function dancer() {
  const layout = makeLayout({ tail0: ['hips', 0, 0.06, -0.14] });
  const b = createBuilder(layout);
  asuraBase(b, { bulk: 0.9, hornSize: 0.75, mane: 0.5 });
  b.add(xform(sphere(0.08, 8, 6), b.at('head', 0, 0.33, -0.05)), 'head', C.hair); // the top knot
  // a flowing magenta sash (the tail chain) and the twin curved blades
  b.add(xform(torus(0.18, 0.04, 4, 16), b.at('hips', 0, 0.02, 0), [Math.PI / 2, 0, 0], [1, 0.8, 1]), 'hips', C.magenta);
  tailStrip(b, C.magenta, { w: 0.2, len: 0.95, edge: C.orange, taperTo: 0.5, dz: -0.02 });
  for (const [hand, s] of [['handR', 1], ['handL', -1]]) {
    const f = b.at(hand, 0, -0.07, 0);
    b.add(xform(cyl(0.02, 0.02, 0.14, 5), [f[0], f[1], f[2]], [Math.PI / 2, 0, 0]), hand, C.gold);
    b.add(crescentBlade(f, s), hand, C.steel);
  }
  return { layout, scale: 0.96, geo: b.build(), sockets: {} };
}

function vishasura() {
  const layout = makeLayout({ tail0: ['chest', 0.05, 0.14, -0.16] });
  const b = createBuilder(layout);
  body(b, { skin: C.vSkin, bulk: 1.02, waist: C.leather, legs: C.cream, shin: C.vSkin, feet: C.vSkin });
  hairMane(b, '#231a26', { len: 0.7, width: 1.05, bun: true });
  horns(b, C.horn, { size: 1.25, broken: 'L', up: 0.4 });
  b.add(xform(sphere(1, 8, 6), b.at('head', 0, 0.06, 0.08), null, [0.06, 0.05, 0.045]), 'head', '#231a26');
  b.add(xform(box(0.09, 0.018, 0.01), b.at('head', 0, 0.2, 0.112)), 'head', C.ochre); // the ochre stripe
  for (const s of [1, -1]) b.add(xform(sphere(0.115, 8, 6), b.at(s > 0 ? 'uArmL' : 'uArmR', 0.02 * s, 0.0, 0), null, [1.1, 0.75, 1.1]), s > 0 ? 'uArmL' : 'uArmR', C.bronze);
  // the violet cloak over the left shoulder, down the back, ragged
  b.add(xform(box(0.2, 0.6, 0.05), b.at('chest', 0.05, 0.02, 0.13), [0, 0, -0.55]), 'chest', C.violet);
  b.add(xform(box(0.42, 0.35, 0.06), b.at('chest', 0.02, 0.08, -0.12)), 'chest', C.violet);
  tailStrip(b, C.violet, { w: 0.42, len: 1.15, edge: C.ochre, taperTo: 0.85, dz: -0.03 });
  b.add(xform(torus(0.2, 0.055, 5, 16), b.at('hips', 0, 0.05, 0), [Math.PI / 2, 0, 0], [1.05, 0.82, 1]), 'hips', C.leather);
  dhoti(b, C.cream, { flare: 1.02, len: 0.4, border: C.ochre });
  bands(b, C.ochre, [['fArm', -0.08], ['fArm', -0.14]], 0.06);
  bands(b, C.gold, [['shin', -0.38]], 0.06);
  // the glaive: a long staff along the hand's +y/-y (held upright), curved magenta blade on top
  const f = b.at('handR', 0, -0.07, 0);
  b.add(xform(cyl(0.022, 0.022, 2.1, 6), [f[0], f[1] + 0.25, f[2]]), 'handR', C.wood);
  for (const y of [0.9, 0.45, -0.35, -0.75]) b.add(xform(cyl(0.03, 0.03, 0.05, 6), [f[0], f[1] + y, f[2]]), 'handR', C.gold);
  const blade = torus(0.3, 0.045, 3, 10, Math.PI * 0.6);
  blade.scale(1, 1, 0.35);
  b.add(xform(blade, [f[0] + 0.22, f[1] + 1.25, f[2]], [0, 0, Math.PI * 0.42]), 'handR', C.vBlade);
  b.add(xform(cone(0.04, 0.2, 4), [f[0], f[1] + 1.4, f[2]], null, [1, 1, 0.4]), 'handR', C.vBlade);
  return { layout, scale: 1.08, geo: b.build(), sockets: {} };
}

function yama() {
  const layout = makeLayout({ tail0: ['chest', 0, 0.12, -0.16] });
  const b = createBuilder(layout);
  body(b, { skin: C.yama, bulk: 1.15, waist: C.yamaRed, legs: C.yamaRed, shin: C.yamaRed, feet: C.gold });
  hairMane(b, '#1b1418', { len: 0.5, width: 1.12 });
  // the big moustache, gold crown with a halo of points, necklaces, belt medallion
  for (const s of [1, -1]) b.add(xform(sphere(1, 6, 5), b.at('head', 0.045 * s, 0.08, 0.1), [0, 0, 0.5 * s], [0.06, 0.022, 0.025]), 'head', '#140c10');
  b.add(xform(lathe([[0.13, 0], [0.135, 0.08], [0.1, 0.16], [0.05, 0.24], [0.012, 0.3]], 10), b.at('head', 0, 0.2, 0)), 'head', C.gold);
  const halo = b.at('head', 0, 0.36, -0.06);
  b.add(xform(torus(0.16, 0.025, 4, 18), halo), 'head', C.gold);
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (0.1 + (0.8 * i) / 6);
    b.add(xform(cone(0.03, 0.12, 4), [halo[0] + Math.cos(a) * 0.2, halo[1] + Math.sin(a) * 0.2, halo[2]], [0, 0, a - Math.PI / 2]), 'head', C.gold);
  }
  b.add(xform(sphere(0.04, 6, 5), b.at('head', 0, 0.27, 0.12)), 'head', C.yamaRed);
  for (const [dy, r] of [[0.15, 0.15], [0.07, 0.19]]) b.add(xform(torus(r, 0.02, 4, 18), b.at('chest', 0, dy, 0.03), [Math.PI / 2 - 0.4, 0, 0], [1.1, 1, 1]), 'chest', C.gold);
  b.add(xform(box(0.18, 0.66, 0.05), b.at('chest', 0, 0.0, 0.14), [0, 0, -0.6]), 'chest', C.yamaRed);
  b.add(xform(torus(0.22, 0.045, 4, 16), b.at('hips', 0, 0.08, 0), [Math.PI / 2, 0, 0], [1.08, 0.82, 1]), 'hips', C.gold);
  b.add(xform(cyl(0.075, 0.075, 0.03, 10), b.at('hips', 0, 0.08, 0.2), [Math.PI / 2, 0, 0]), 'hips', C.gold);
  b.add(xform(box(0.2, 0.5, 0.035), b.at('hips', 0, -0.2, 0.17)), 'hips', C.gold);
  dhoti(b, C.yamaRed, { flare: 1.15, len: 0.36, border: C.gold });
  bands(b, C.gold, [['uArm', -0.1], ['fArm', -0.2]], 0.085);
  tailStrip(b, C.yamaRed, { w: 0.36, len: 0.85, edge: C.gold, taperTo: 0.85, dz: -0.02 });
  // the gold staff (gada-topped) upright in the right hand and the noose in the left
  const f = b.at('handR', 0, -0.07, 0);
  b.add(xform(cyl(0.03, 0.03, 1.9, 6), [f[0], f[1] + 0.2, f[2]]), 'handR', C.gold);
  b.add(xform(sphere(0.1, 8, 6), [f[0], f[1] + 1.2, f[2]], null, [1, 1.15, 1]), 'handR', C.gold);
  b.add(xform(cone(0.05, 0.16, 6), [f[0], f[1] + 1.38, f[2]]), 'handR', C.gold);
  const g = b.at('handL', 0, -0.1, 0.02);
  b.add(xform(torus(0.13, 0.018, 4, 14), [g[0], g[1] - 0.16, g[2]], [0, Math.PI / 2, 0]), 'handL', C.gold);
  b.add(xform(torus(0.07, 0.016, 4, 12), [g[0], g[1] - 0.34, g[2]], [0, Math.PI / 2, 0]), 'handL', C.gold);
  return { layout, scale: 1.45, geo: b.build(), sockets: {} };
}

function chitragupta() {
  const layout = makeLayout({ tail0: ['chest', 0, 0.12, -0.15] });
  const b = createBuilder(layout);
  body(b, { skin: C.cSkin, bulk: 0.92, waist: C.red, torso: C.red, shoulder: C.saffron, arm: C.cream, legs: C.cream, feet: C.leather });
  b.add(xform(sphere(0.13, 10, 8), b.at('head', 0, 0.2, -0.02), null, [1.02, 0.85, 1.05]), 'head', C.grey);
  b.add(xform(sphere(0.07, 8, 6), b.at('head', 0, 0.32, -0.03)), 'head', '#2a2024'); // the bun
  b.add(xform(torus(0.06, 0.012, 3, 10), b.at('head', 0, 0.32, -0.03), [Math.PI / 2, 0, 0]), 'head', C.gold);
  b.add(xform(sphere(1, 6, 5), b.at('head', 0, 0.06, 0.08), null, [0.06, 0.05, 0.04]), 'head', '#3a2a26');
  for (const s of [1, -1]) b.add(xform(torus(0.03, 0.008, 3, 8), b.at('head', 0.045 * s, 0.15, 0.115)), 'head', C.gold); // spectacles
  // saffron shawl over both shoulders, a red under-robe, cream dhoti, leather pouches
  b.add(xform(sphere(1, 10, 6), b.at('chest', 0, 0.1, 0), null, [0.29, 0.16, 0.18]), 'chest', C.saffron);
  b.add(xform(box(0.5, 0.5, 0.05), b.at('chest', 0, -0.05, -0.15)), 'chest', C.saffron);
  dhoti(b, C.saffron, { flare: 1.0, len: 0.42, border: C.red });
  for (const s of [1, -1]) b.add(xform(box(0.11, 0.12, 0.06), b.at('hips', 0.14 * s, -0.08, 0.15)), 'hips', C.leather);
  b.add(xform(sphere(0.05, 6, 5), b.at('hips', 0.2, -0.22, 0.1)), 'hips', C.gold); // the hanging pot
  tailStrip(b, C.saffron, { w: 0.3, len: 0.7, edge: C.red, taperTo: 0.9, dz: -0.02 });
  // the palm-leaf book held flat in the left hand, the stylus in the right
  const g = b.at('handL', 0, -0.07, 0.02);
  b.add(xform(box(0.34, 0.05, 0.1), [g[0] - 0.12, g[1] + 0.02, g[2] + 0.05]), 'handL', C.palm);
  b.add(xform(cyl(0.012, 0.012, 0.36, 4), [g[0] - 0.12, g[1] + 0.05, g[2] + 0.05], [0, 0, Math.PI / 2]), 'handL', C.leather);
  const f = b.at('handR', 0, -0.07, 0);
  b.add(xform(cyl(0.008, 0.004, 0.18, 4), [f[0], f[1] - 0.05, f[2] + 0.04], [0.5, 0, 0]), 'handR', C.gold);
  return { layout, scale: 0.97, geo: b.build(), sockets: {} };
}

function dummy() {
  const layout = makeLayout();
  const b = createBuilder(layout);
  b.add(xform(cyl(0.05, 0.06, 1.75, 6), [0, 0.88, 0]), 'hips', C.post);
  b.add(xform(box(0.7, 0.05, 0.1), [0, 0.04, 0]), 'root', C.post);
  b.add(xform(box(0.1, 0.05, 0.7), [0, 0.04, 0]), 'root', C.post);
  b.add(xform(lathe([[0.05, 0], [0.2, 0.08], [0.23, 0.3], [0.2, 0.52], [0.06, 0.6]], 10), b.at('spine', 0, -0.12, 0)), 'chest', C.straw);
  b.add(xform(cyl(0.035, 0.035, 0.95, 6), b.at('chest', 0, 0.16, 0), [0, 0, Math.PI / 2]), 'chest', C.post);
  for (const s of [1, -1]) b.add(xform(sphere(0.07, 6, 5), b.at('chest', 0.47 * s, 0.16, 0)), 'chest', C.straw);
  b.add(xform(sphere(0.14, 10, 8), b.at('head', 0, 0.14, 0)), 'head', C.sack);
  b.add(xform(torus(0.1, 0.018, 3, 10), b.at('head', 0, 0.03, 0), [Math.PI / 2, 0, 0]), 'head', C.leather);
  for (const y of [0.1, 0.32]) b.add(xform(torus(0.215, 0.015, 3, 14), b.at('spine', 0, y, 0), [Math.PI / 2, 0, 0]), 'chest', C.leather);
  b.add(xform(box(0.12, 0.02, 0.01), b.at('head', 0, 0.16, 0.14)), 'head', C.red); // a painted target mark
  return { layout, scale: 1, geo: b.build(), sockets: {} };
}

export const DESIGNS = Object.freeze({ prince, spear, brute, dancer, vishasura, yama, chitragupta, dummy });
export const KINDS = Object.freeze(Object.keys(DESIGNS));

/** Kinds without a stand-in of their own borrow one (future enemies until they get designs). */
export function designKindFor(kind) {
  if (DESIGNS[kind]) return kind;
  if (kind === 'player') return 'prince';
  return 'spear';
}
