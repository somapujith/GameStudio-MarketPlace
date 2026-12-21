// The Dhanush's bowstring and nocked arrows (moves/dhanush.js heldUpdate): a few dozen triangles drawn twice, with the held weapons'
// ink hull and a gilt core pushed by a share of the same screen-space width, so the string reads as an inked gilt line of the bow's own
// outline weight at every zoom, on dark floors as on light ones.
// The string runs from the upper limb's notch to the middle (the nock point) to the lower limb's notch; while the right hand holds it
// the middle sits on the hand's string contact (the wrist + 0.27 of the forearm on), measured live from the model's bones in the bow's
// socket frame, so it follows whatever the pose does; let go, it twangs back to rest (an under-damped spring). The arrows lie from the
// nock over the grip; the volley's charge holds three in a fan. The painted bow's limbs flex with the draw (its vertices bent in place
// from a rest copy, the ink hull shares the geometry) and the notches ride the limb tips.
// No three import (pose.js, which builds the moves, stays free of it): the mesh is made from the held mesh's own constructors, once,
// and moved between held slots when the bow is re-attached. Nothing is allocated per frame.
const RINGS = 3; // string: top notch, nock point, bottom notch
const SIDES = 4;
const ARROWS = 3;
// an arrow: fletch (2 rings), shaft (2 rings), head base ring + tip
const ARROW_RINGS = [
  // [s along the arrow from the nock (m), radius (m)]
  [0.015, 0.012],
  [0.13, 0.012],
  [0.0, 0.005],
  [0.7, 0.005],
  [0.7, 0.017],
];
const ARROW_LEN = 0.78;
const ARROW_VERTS = ARROW_RINGS.length * SIDES + 1;
const STRING_VERTS = RINGS * SIDES;
const NV = STRING_VERTS + ARROWS * ARROW_VERTS;
const R_STRING = 0.0035;
const FAN = 0.17; // rad between the volley's arrows
const STRING_COLOR = '#f1dfa8'; // the drawing's gilt gut
const CORE_SHARE = 0.45; // the light core's push, a share of the ink's
const SNAP = 0.07; // the string's overshoot past rest on the loose, a share of the draw
const RISER = 0.13; // the rigid riser around the grip (|z| < RISER, m); the limbs bend beyond it
const FLEX = 0.15; // the limb tips' travel toward the string at the full draw (m)
const SHORTEN = 1.2; // the tips' pull along the limbs per squared metre of flex (the limb keeps its length)
const restCopies = new WeakMap(); // geometry -> its rest positions

/** The triangle list (outward winding) of the string + arrows mesh. Pure. */
export function stringIndex() {
  const idx = [];
  const tube = (a, b) => {
    // ring a -> ring b (vertex offsets), SIDES quads
    for (let k = 0; k < SIDES; k++) {
      const k1 = (k + 1) % SIDES;
      idx.push(a + k, b + k1, b + k, a + k, a + k1, b + k1);
    }
  };
  tube(0, SIDES);
  tube(SIDES, 2 * SIDES);
  for (let i = 0; i < ARROWS; i++) {
    const o = STRING_VERTS + i * ARROW_VERTS;
    tube(o, o + SIDES); // fletch
    tube(o + 2 * SIDES, o + 3 * SIDES); // shaft
    const base = o + 4 * SIDES;
    const tip = o + 5 * SIDES;
    for (let k = 0; k < SIDES; k++) idx.push(base + k, base + ((k + 1) % SIDES), tip);
  }
  return idx;
}

/**
 * The string's pull this frame: does the hand hold it? hold = { clip: [u from, u to] } for the strikes (the swing map's u, its `hit`
 * the release); the special holds once the bow is gathered up; its release lets go as the volley flies (u 0.11 of the release clip).
 */
export function holdsString(hold, clip, u, t) {
  const w = hold[clip];
  // (let go on the active frame itself, when the sim's arrow appears: a hair before `hit`, so the clock's rounding never holds it a frame)
  if (w) return u >= w[0] && u < w[1] - 0.004;
  // the charge pose is blended in by the gather (0.1 s) and the charge (pose.js clipPose): the hand is on the string once gathered, and
  // the charge deepens the draw (moves/dhanush.js aims its charge pose so the whole blend keeps the hand within reach of the string)
  if (clip === 'special') return t > 0.1;
  if (clip === 'release') return u < 0.11;
  return false;
}

/**
 * heldUpdate for the bow: { brace (string's rest distance from the grip, m), top / bottom (the notches' z, m), hold (holdsString's
 * windows), maxDraw (m) } -> (held, ctx) => void.
 */
export function createStringRig({ brace, top, bottom, hold, maxDraw = 0.8 }) {
  let rig = null; // { mesh, core, pos, nor, slot, handR, fArmR, wrist, elbow, painted, still }
  // the string's middle (socket frame) and its velocity; raw = the hand's contact before clamping (debug: heldUpdate.state)
  const mid = { x: 0, y: brace, z: 0, vx: 0, vy: 0, vz: 0, held: false, rx: 0, ry: 0, rz: 0 };
  const k = { top, bottom, brace, tipY: 0, tipZ: 0, flex: 0 };

  function build(h) {
    const src = h.inkMesh;
    const G = src.geometry.constructor;
    const A = src.geometry.attributes.position.constructor;
    const geo = new G();
    const pos = new A(new Float32Array(NV * 3), 3);
    const nor = new A(new Float32Array(NV * 3), 3);
    pos.setUsage?.(35048); // DynamicDrawUsage
    nor.setUsage?.(35048);
    geo.setAttribute('position', pos);
    geo.setAttribute('normal', nor);
    geo.setIndex(stringIndex());
    // two draws of the same few triangles: the held ink hull (a dark edge of the weapons' outline weight) and a gut-coloured core
    // pushed out by a share of the same screen-space width, so the string reads on the dark floors and keeps its weight at every zoom
    const ink = src.material;
    const coreMat = new ink.constructor({ color: STRING_COLOR });
    const push = ink.userData?.push || { value: 0.01 };
    coreMat.onBeforeCompile = (sh) => {
      sh.uniforms.uPush = push;
      sh.vertexShader = `uniform float uPush;\n${sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n\ttransformed += normal * uPush * ${CORE_SHARE.toFixed(2)};`)}`;
    };
    coreMat.customProgramCacheKey = () => 'ew-bowstring-core';
    const mesh = new src.constructor(geo, ink);
    const core = new src.constructor(geo, coreMat);
    mesh.name = 'ew-bowstring';
    core.name = 'ew-bowstring-core';
    mesh.userData.string = mid; // debug: the string's state, findable in the scene
    for (const m of [mesh, core]) m.frustumCulled = false;
    const V = src.position.constructor;
    return { mesh, core, pos, nor, slot: null, handR: null, fArmR: null, wrist: new V(), elbow: new V() };
  }

  function findArm(h) {
    // the hand bone the bow hangs from -> up the skeleton until the right arm is found
    for (let o = h.group.parent; o; o = o.parent) {
      const hr = o.getObjectByName?.('handR');
      if (hr) return [hr, o.getObjectByName('fArmR') || hr.parent];
    }
    return [null, null];
  }

  // write one ring of SIDES vertices around (cx, cy, cz) square to the direction (tx, ty, tz); across = x, around it
  function ring(pos, nor, v0, cx, cy, cz, tx, ty, tz, r) {
    // a = x minus its part along t; b = t x a
    let ax = 1 - tx * tx;
    let ay = -tx * ty;
    let az = -tx * tz;
    let n = Math.hypot(ax, ay, az) || 1;
    ax /= n;
    ay /= n;
    az /= n;
    const bx = ty * az - tz * ay;
    const by = tz * ax - tx * az;
    const bz = tx * ay - ty * ax;
    n = Math.hypot(bx, by, bz) || 1;
    for (let s = 0; s < SIDES; s++) {
      const ang = (s / SIDES) * Math.PI * 2;
      const c = Math.cos(ang);
      const sn = Math.sin(ang);
      const nx = ax * c + (bx / n) * sn;
      const ny = ay * c + (by / n) * sn;
      const nz = az * c + (bz / n) * sn;
      const i = (v0 + s) * 3;
      pos.array[i] = cx + nx * r;
      pos.array[i + 1] = cy + ny * r;
      pos.array[i + 2] = cz + nz * r;
      nor.array[i] = nx;
      nor.array[i + 1] = ny;
      nor.array[i + 2] = nz;
    }
  }

  function writeString() {
    const { pos, nor } = rig;
    // the segment directions (top -> mid, mid -> bottom) and the middle's average
    let ux = mid.x;
    const ny0 = k.brace + k.tipY;
    const zt = k.top - k.tipZ;
    const zb = k.bottom + k.tipZ;
    let uy = mid.y - ny0;
    let uz = mid.z - zt;
    let n = Math.hypot(ux, uy, uz) || 1;
    ux /= n;
    uy /= n;
    uz /= n;
    let dx = -mid.x;
    let dy = ny0 - mid.y;
    let dz = zb - mid.z;
    n = Math.hypot(dx, dy, dz) || 1;
    dx /= n;
    dy /= n;
    dz /= n;
    let mx = ux + dx;
    let my = uy + dy;
    let mz = uz + dz;
    n = Math.hypot(mx, my, mz) || 1;
    ring(pos, nor, 0, 0, ny0, zt, ux, uy, uz, R_STRING);
    ring(pos, nor, SIDES, mid.x, mid.y, mid.z, mx / n, my / n, mz / n, R_STRING);
    ring(pos, nor, 2 * SIDES, 0, ny0, zb, dx, dy, dz, R_STRING);
  }

  // the limbs bent toward the string by d (the share of the full draw; a little negative while the string rings out). Mesh frame (before
  // the quarter turn): z along the limbs, +x toward the string. A parabola from the riser to the notch, straight on through the tip.
  function flexBow(h, d) {
    const geo = h.mesh.geometry;
    const attr = geo.attributes.position;
    let rest = restCopies.get(geo);
    if (!rest) {
      rest = Float32Array.from(attr.array);
      restCopies.set(geo, rest);
    }
    const a = attr.array;
    const f = FLEX * d;
    for (let i = 0; i < a.length; i += 3) {
      const z = rest[i + 2];
      const az = z < 0 ? -z : z;
      if (az <= RISER) {
        a[i] = rest[i];
        a[i + 2] = z;
        continue;
      }
      const span = (z < 0 ? -k.bottom : k.top) - RISER;
      const t = (az - RISER) / span;
      const dx = f * (t <= 1 ? t * t : 2 * t - 1);
      a[i] = rest[i] + dx;
      a[i + 2] = z - (z < 0 ? -1 : 1) * SHORTEN * dx * dx;
    }
    attr.needsUpdate = true;
    k.tipY = f;
    k.tipZ = SHORTEN * f * f;
    k.flex = d;
  }

  // the arrows from the nock (the string's middle) over the arrow rest above the grip; count 0 hides them (collapsed to the nock).
  // The volley's fan turns about the world's vertical (up = it in the socket frame), so it splays across the floor however the bow cants
  function writeArrows(count, ux, uy, uz) {
    const { pos, nor } = rig;
    let fx = -mid.x;
    let fy = 0.0 - mid.y;
    let fz = 0.035 - mid.z;
    const n = Math.hypot(fx, fy, fz) || 1;
    fx /= n;
    fy /= n;
    fz /= n;
    for (let i = 0; i < ARROWS; i++) {
      const o = STRING_VERTS + i * ARROW_VERTS;
      if (i >= count) {
        for (let v = 0; v < ARROW_VERTS; v++) {
          const j = (o + v) * 3;
          pos.array[j] = mid.x;
          pos.array[j + 1] = mid.y;
          pos.array[j + 2] = mid.z;
        }
        continue;
      }
      // Rodrigues: the shot's direction turned by a about up
      const a = count > 1 ? (i - (count - 1) / 2) * FAN : 0;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const dot = (ux * fx + uy * fy + uz * fz) * (1 - ca);
      const ax = fx * ca + (uy * fz - uz * fy) * sa + ux * dot;
      const ay = fy * ca + (uz * fx - ux * fz) * sa + uy * dot;
      const az = fz * ca + (ux * fy - uy * fx) * sa + uz * dot;
      for (let r = 0; r < ARROW_RINGS.length; r++) {
        const s = ARROW_RINGS[r][0];
        ring(pos, nor, o + r * SIDES, mid.x + ax * s, mid.y + ay * s, mid.z + az * s, ax, ay, az, ARROW_RINGS[r][1]);
      }
      const j = (o + ARROW_RINGS.length * SIDES) * 3;
      pos.array[j] = mid.x + ax * ARROW_LEN;
      pos.array[j + 1] = mid.y + ay * ARROW_LEN;
      pos.array[j + 2] = mid.z + az * ARROW_LEN;
      nor.array[j] = ax;
      nor.array[j + 1] = ay;
      nor.array[j + 2] = az;
    }
  }

  function heldUpdate(held, ctx) {
    const h = held[0];
    if (!h || !h.inkMesh) return;
    if (!rig) rig = build(h);
    if (rig.slot !== h) {
      // (re)attached: the string goes onto this slot's socket; the arm bones of this model
      rig.slot = h;
      h.group.add(rig.mesh, rig.core);
      [rig.handR, rig.fArmR] = findArm(h);
      mid.x = 0;
      mid.y = k.brace;
      mid.z = 0;
      mid.vx = mid.vy = mid.vz = 0;
      mid.held = false;
      rig.painted = null;
    }
    if (rig.painted !== h.painted) {
      rig.painted = h.painted;
      // the painted bow: its drawing's string side (+x of the mesh) turned to +y; the procedural fallback (built string side +y) keeps its
      // own straight string and no live one
      h.inner.rotation.z = h.painted ? Math.PI / 2 : 0;
      rig.mesh.visible = rig.core.visible = !!h.painted;
      k.flex = 0;
      k.tipY = k.tipZ = 0;
      rig.still = false;
    }
    if (!rig.mesh.visible) return;
    const holding = !!rig.handR && holdsString(hold, ctx.clip, ctx.u, ctx.t);
    if (holding) {
      // the hand's string contact in the bow's socket frame (world matrices brought up to date for these two chains only)
      const { handR, fArmR, wrist, elbow } = rig;
      handR.updateWorldMatrix(true, false);
      h.group.updateWorldMatrix(true, false);
      wrist.setFromMatrixPosition(handR.matrixWorld);
      elbow.setFromMatrixPosition(fArmR.matrixWorld);
      wrist.x += (wrist.x - elbow.x) * 0.27;
      wrist.y += (wrist.y - elbow.y) * 0.27;
      wrist.z += (wrist.z - elbow.z) * 0.27;
      h.group.worldToLocal(wrist);
      mid.rx = wrist.x;
      mid.ry = wrist.y;
      mid.rz = wrist.z;
      mid.x = Math.max(-0.1, Math.min(0.1, wrist.x));
      mid.y = Math.max(k.brace, Math.min(k.brace + maxDraw, wrist.y));
      mid.z = Math.max(-0.25, Math.min(0.3, wrist.z));
      mid.vx = mid.vy = mid.vz = 0;
      mid.held = true;
    } else {
      if (mid.held) {
        // the loose: the string is back at rest within the frame, just past it toward the bow; what is left rings out below
        mid.x *= -SNAP;
        mid.y = k.brace - (mid.y - k.brace) * SNAP;
        mid.z *= -SNAP;
      }
      // an under-damped spring back to rest (~9 Hz, the twang), stepped finely so a slow frame stays stable
      const dt = Math.min(0.05, ctx.dt || 0);
      const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h2 = dt / steps;
      const w = 2 * Math.PI * 9;
      const z = 0.22;
      for (let s = 0; s < steps; s++) {
        mid.vx += (-w * w * mid.x - 2 * z * w * mid.vx) * h2;
        mid.vy += (-w * w * (mid.y - k.brace) - 2 * z * w * mid.vy) * h2;
        mid.vz += (-w * w * mid.z - 2 * z * w * mid.vz) * h2;
        mid.x += mid.vx * h2;
        mid.y += mid.vy * h2;
        mid.z += mid.vz * h2;
      }
      mid.held = false;
    }
    // the limbs follow the string's pull (and its ring-out); nothing is rewritten while the bow rests
    const d = (mid.y - k.brace) / maxDraw;
    const still = !holding && Math.abs(d) < 2e-4 && Math.abs(mid.vy) < 1e-3;
    if (still && rig.still) return;
    rig.still = still;
    if (Math.abs(d - k.flex) > 1e-4 || still) flexBow(h, still ? 0 : d);
    writeString();
    // the world's up in the socket frame (the group's world matrix: its rows' y parts), for the volley's fan
    const e = h.group.matrixWorld.elements;
    const un = Math.hypot(e[1], e[5], e[9]) || 1;
    writeArrows(holding ? (ctx.clip === 'special' || ctx.clip === 'release' ? 3 : 1) : 0, e[1] / un, e[5] / un, e[9] / un);
    rig.pos.needsUpdate = true;
    rig.nor.needsUpdate = true;
  }
  heldUpdate.state = mid;
  return heldUpdate;
}
