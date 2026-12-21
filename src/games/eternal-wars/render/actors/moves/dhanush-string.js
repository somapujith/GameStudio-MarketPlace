// The Dhanush's bowstring and nocked arrows (moves/dhanush.js heldUpdate): one small mesh drawn with the held weapons' ink material,
// so the string reads as a pen line of the same weight as the bow's own outline at every zoom (the ink pushes its hull out by pixels).
// The string runs from the upper limb's notch to the middle (the nock point) to the lower limb's notch; while the right hand holds it
// the middle sits on the hand's string contact (the wrist + 0.27 of the forearm on), measured live from the model's bones in the bow's
// socket frame, so it follows whatever the pose does; let go, it twangs back to rest (an under-damped spring). The arrows lie from the
// nock over the grip; the volley's charge holds three in a fan.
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
 * the release); the special's charge holds once the bow is up; its release lets go as the volley flies (u 0.11 of the release clip).
 */
export function holdsString(hold, clip, u, t) {
  const w = hold[clip];
  if (w) return u >= w[0] && u < w[1];
  if (clip === 'special') return t > 0.06;
  if (clip === 'release') return u < 0.11;
  return false;
}

/**
 * heldUpdate for the bow: { brace (string's rest distance from the grip, m), top / bottom (the notches' z, m), hold (holdsString's
 * windows), maxDraw (m) } -> (held, ctx) => void.
 */
export function createStringRig({ brace, top, bottom, hold, maxDraw = 0.8, fallback = null }) {
  let rig = null; // { mesh, pos, nor, handR, fArmR, slot, v: temps }
  const mid = { x: 0, y: brace, z: 0, vx: 0, vy: 0, vz: 0, held: false };
  const k = { top, bottom, brace };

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
    const mesh = new src.constructor(geo, src.material);
    mesh.name = 'ew-bowstring';
    mesh.frustumCulled = false;
    const V = src.position.constructor;
    return { mesh, pos, nor, slot: null, handR: null, fArmR: null, wrist: new V(), elbow: new V() };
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
    let uy = mid.y - k.brace;
    let uz = mid.z - k.top;
    let n = Math.hypot(ux, uy, uz) || 1;
    ux /= n;
    uy /= n;
    uz /= n;
    let dx = -mid.x;
    let dy = k.brace - mid.y;
    let dz = k.bottom - mid.z;
    n = Math.hypot(dx, dy, dz) || 1;
    dx /= n;
    dy /= n;
    dz /= n;
    let mx = ux + dx;
    let my = uy + dy;
    let mz = uz + dz;
    n = Math.hypot(mx, my, mz) || 1;
    ring(pos, nor, 0, 0, k.brace, k.top, ux, uy, uz, R_STRING);
    ring(pos, nor, SIDES, mid.x, mid.y, mid.z, mx / n, my / n, mz / n, R_STRING);
    ring(pos, nor, 2 * SIDES, 0, k.brace, k.bottom, dx, dy, dz, R_STRING);
  }

  // the arrows from the nock (the string's middle) over the arrow rest above the grip; count 0 hides them (collapsed to the nock)
  function writeArrows(count) {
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
      // the fan: turned about the bow's limb axis (z), so the volley's arrows splay across the shot
      const a = count > 1 ? (i - (count - 1) / 2) * FAN : 0;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const ax = fx * ca - fy * sa;
      const ay = fx * sa + fy * ca;
      const az = fz;
      for (let r = 0; r < ARROW_RINGS.length; r++) {
        const [s, rad] = ARROW_RINGS[r];
        ring(pos, nor, o + r * SIDES, mid.x + ax * s, mid.y + ay * s, mid.z + az * s, ax, ay, az, rad);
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

  return function heldUpdate(held, ctx) {
    const h = held[0];
    if (!h || !h.inkMesh) return;
    if (!rig) rig = build(h);
    if (rig.slot !== h) {
      // (re)attached: the string goes onto this slot's socket; the arm bones of this model
      rig.slot = h;
      h.group.add(rig.mesh);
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
      // the painted bow: its drawing's string side (+x of the mesh) turned to +y; the procedural fallback has its own straight string
      const spec = h.painted ? null : fallback;
      h.inner.rotation.z = h.painted ? Math.PI / 2 : 0;
      k.top = spec ? spec.top : top;
      k.bottom = spec ? spec.bottom : bottom;
      k.brace = spec ? spec.brace : brace;
      rig.mesh.visible = !!h.painted;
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
      mid.x = Math.max(-0.1, Math.min(0.1, wrist.x));
      mid.y = Math.max(k.brace, Math.min(k.brace + maxDraw, wrist.y));
      mid.z = Math.max(-0.25, Math.min(0.3, wrist.z));
      mid.vx = mid.vy = mid.vz = 0;
      mid.held = true;
    } else {
      // let go: an under-damped spring back to rest (~9 Hz, the twang), stepped finely so a slow frame stays stable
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
    writeString();
    writeArrows(holding ? (ctx.clip === 'special' || ctx.clip === 'release' ? 3 : 1) : 0);
    rig.pos.needsUpdate = true;
    rig.nor.needsUpdate = true;
  };
}
