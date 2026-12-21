// Eternal Wars (ACTORS): the Urumi's flexible blade. Three thin steel ribbons on one hilt, each a chain of NODES points simulated in
// world space every frame (verlet + gravity + air drag, inextensible by follow-the-leader projection with Müller's velocity correction,
// the floor and a body cylinder to rest on), pulled toward a SHAPE the clip authors: where the ribbons should be this frame (a lash's
// sweep with its tip lagging and then cracking past, a coil on the floor, a helix wound around the body, a whirl). The pull's stiffness
// is part of the shape: soft in the stance so the steel lies and drags, hard on a strike's active frame so the blow lands where the sim
// says, loose after it so the follow-through overshoots and settles by itself.
//
// Two halves: the chain maths (createBlade / bladeTrack / sampleBlade / stepBlade: plain numbers, no three, tested) and the mesh
// (attachBlade / updateBlade: the hilt and the ribbons as ONE vertex-coloured geometry rebuilt in place, drawn by the held slot's own
// mesh and ink hull, so the urumi costs the same two draw calls as any held weapon). Nothing here allocates per frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ------------------------------------------------------------------ the ribbons
/** The ribbons: rest length (m), width (m), their fan (yaw / pitch offsets, rad), how much more or less the tip lags, the cup offset
 * along the hilt's flat axis (m), and how each lies coiled on the floor (a0: the heading it leaves the hilt with, body frame; curl). */
export const STRANDS = Object.freeze([
  Object.freeze({ len: 2.35, w: 0.058, yaw: 0, pitch: 0, lag: 1, off: 0, a0: -1.9, curl: -1.45, phase: 0 }),
  Object.freeze({ len: 2.12, w: 0.051, yaw: 0.14, pitch: 0.06, lag: 1.18, off: 0.012, a0: -1.55, curl: -2.0, phase: 2.1 }),
  Object.freeze({ len: 1.9, w: 0.046, yaw: -0.13, pitch: -0.05, lag: 0.86, off: -0.012, a0: -2.3, curl: -1.1, phase: 4.2 }),
]);
export const NODES = 12;
export const ROOT_Z = 0.11; // the ribbons leave the hilt's cup here (socket space, m along +z)
const GRAV = 9.8;
const DRAG = 0.985; // velocity kept per 60 Hz frame (air drag, world space: a moving prince trails his steel)
const FLOOR = 0.008; // the ribbons' half thickness above the floor
const FRICTION = 0.32; // horizontal velocity lost per frame while a node lies on the floor
const BODY_R = 0.24; // the body cylinder the ribbons slide around (m from the body's axis)
const BODY_Y0 = 0.12;
const BODY_Y1 = 1.75;
const WRAP_R = 0.55; // the helix radius when the steel winds round him
const FTL_DAMP = 0.9; // follow-the-leader velocity correction (Müller et al. 2012)
const BASE_STIFF = 0.55; // how firmly the first link keeps to the hilt's axis (the steel's stiff base)
const TELEPORT = 2.5; // a root jump larger than this (m) in one frame resets the chain

// ------------------------------------------------------------------ the shape parameters
/** The shape's channels, each a number (a track interpolates them all). */
export const FIELDS = Object.freeze(['yaw', 'lag', 'pitch', 'droop', 'stretch', 'k', 'fb', 'rel', 'wrap', 'spread', 'wave', 'whirl', 'spin', 'lift']);
export const F = Object.freeze(Object.fromEntries(FIELDS.map((n, i) => [n, i])));
export const NF = FIELDS.length;
/**
 * yaw     the sweep's direction (body frame: 0 = the facing, + toward his left), of the ribbons' root
 * lag     how far (rad) the tip trails behind the root's direction (+ = toward smaller yaw); negative = the tip cracks past
 * pitch   the root's elevation (rad, + up); droop: added toward the tip
 * stretch the steel's length scale (a lash reaches a little past its rest length on the blow)
 * k       the pull toward the shape (1/s): 0 = pure physics
 * fb      0..1 blend toward the coil on the floor (the stance); wrap: toward the helix round the body
 * rel     0..1: yaw is measured from the hand's own azimuth round the body (the spin) instead of the facing
 * spread  widens the fan (the whirl spreads the three ribbons into a disc)
 * wave    a travelling ripple along the steel (the sprint); whirl: 0..1 adds the whirl's running angle to yaw; spin: its speed (rad/s)
 * lift    raises the floor coil's hanging part (0 = it falls straight from the hilt)
 */
const DEFAULTS = Object.freeze({ yaw: -2.4, lag: 0, pitch: -0.4, droop: -0.2, stretch: 1, k: 5, fb: 1, rel: 0, wrap: 0, spread: 0, wave: 0, whirl: 0, spin: 0, lift: 0 });

const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const smooth = (t) => t * t * (3 - 2 * t);
export const EASE = Object.freeze({
  linear: (t) => t,
  smooth,
  in: (t) => t * t,
  out: (t) => 1 - (1 - t) * (1 - t),
  in3: (t) => t * t * t,
  out3: (t) => 1 - (1 - t) ** 3,
});

/**
 * A shape track: keys [[u, { field: value, ... }, ease?], ...] (u ascending; a key's unnamed fields carry over from the key before it,
 * the first key's from the defaults; the ease shapes the segment that ENDS at the key). Built once.
 */
export function bladeTrack(keys) {
  let prev = DEFAULTS;
  return keys.map(([u, v, ease]) => {
    const full = { ...prev, ...v };
    prev = full;
    return { u, v: Float32Array.from(FIELDS, (n) => full[n]), ease: typeof ease === 'function' ? ease : EASE[ease] || smooth };
  });
}

/** Sample a shape track at u into out (a Float32Array(NF)). */
export function sampleBlade(out, track, u) {
  if (u <= track[0].u) return out.set(track[0].v), out;
  for (let i = 1; i < track.length; i++) {
    const k1 = track[i];
    if (u <= k1.u) {
      const k0 = track[i - 1];
      const t = k1.ease(Math.max(0, Math.min(1, (u - k0.u) / Math.max(1e-6, k1.u - k0.u))));
      for (let f = 0; f < NF; f++) out[f] = k0.v[f] + (k1.v[f] - k0.v[f]) * t;
      return out;
    }
  }
  out.set(track[track.length - 1].v);
  return out;
}

/** out = a + (b - a) * t over every channel. */
export function blendParams(out, a, b, t) {
  for (let f = 0; f < NF; f++) out[f] = a[f] + (b[f] - a[f]) * t;
  return out;
}

// ------------------------------------------------------------------ the chain
// the frame the shapes are written in (filled every frame by updateBlade, or by a test): the root (the hilt's cup), the hilt's axis D
// (toward the steel) and its flat axis X, the body's origin (between the feet, on the floor) and its left (ex) and facing (ez) axes,
// the world scale of the hilt, the hand's azimuth round the body, the time
export const FR = Object.freeze({ RX: 0, RY: 1, RZ: 2, DX: 3, DY: 4, DZ: 5, XX: 6, XY: 7, XZ: 8, OX: 9, OY: 10, OZ: 11, EXX: 12, EXZ: 13, EZX: 14, EZZ: 15, SC: 16, HAZ: 17, TIME: 18 });

/** A blade's state: positions, previous positions and targets of every node (strand-major), all preallocated. */
export function createBlade(strands = STRANDS, nodes = NODES) {
  const n = strands.length * nodes * 3;
  return {
    strands,
    S: strands.length,
    N: nodes,
    pos: new Float64Array(n),
    prev: new Float64Array(n),
    tgt: new Float64Array(n),
    corr: new Float64Array(nodes * 3),
    fr: new Float64Array(19),
    whirl: 0, // the whirl's running angle (rad)
    ready: false,
    lastRX: 0,
    lastRY: 0,
    lastRZ: 0,
  };
}

/** Write the frame from plain numbers (tests, tools): root, hilt axis, flat axis, body origin, facing yaw (rad), scale, time. */
export function setFrame(b, { root, dir, flat = [1, 0, 0], origin = [0, 0, 0], yaw = 0, scale = 1, time = 0 }) {
  const f = b.fr;
  [f[FR.RX], f[FR.RY], f[FR.RZ]] = root;
  [f[FR.DX], f[FR.DY], f[FR.DZ]] = dir;
  [f[FR.XX], f[FR.XY], f[FR.XZ]] = flat;
  [f[FR.OX], f[FR.OY], f[FR.OZ]] = origin;
  // the body's left (+x) and facing (+z) turned by yaw about up
  f[FR.EXX] = Math.cos(yaw);
  f[FR.EXZ] = -Math.sin(yaw);
  f[FR.EZX] = Math.sin(yaw);
  f[FR.EZZ] = Math.cos(yaw);
  f[FR.SC] = scale;
  const bx = (root[0] - origin[0]) * f[FR.EXX] + (root[2] - origin[2]) * f[FR.EXZ];
  const bz = (root[0] - origin[0]) * f[FR.EZX] + (root[2] - origin[2]) * f[FR.EZZ];
  f[FR.HAZ] = Math.atan2(bx, bz);
  f[FR.TIME] = time;
  return b;
}

/** Where every node should be this frame (b.tgt), from the shape P. Pure. */
export function writeTargets(b, P) {
  const { S, N, tgt, strands, fr } = b;
  const rx = fr[FR.RX];
  const ry = fr[FR.RY];
  const rz = fr[FR.RZ];
  const dx = fr[FR.DX];
  const dy = fr[FR.DY];
  const dz = fr[FR.DZ];
  const ox = fr[FR.OX];
  const oy = fr[FR.OY];
  const oz = fr[FR.OZ];
  const exx = fr[FR.EXX];
  const exz = fr[FR.EXZ];
  const ezx = fr[FR.EZX];
  const ezz = fr[FR.EZZ];
  const sc = fr[FR.SC] || 1;
  const time = fr[FR.TIME];
  const fb = P[F.fb];
  const wrap = P[F.wrap];
  const stretch = P[F.stretch];
  const spread = 1 + P[F.spread];
  const yawBase = P[F.yaw] + P[F.rel] * fr[FR.HAZ] + P[F.whirl] * b.whirl;
  for (let s = 0; s < S; s++) {
    const st = strands[s];
    const seg = (st.len / (N - 1)) * sc;
    const base = s * N * 3;
    // the root of this ribbon: the cup, a hair to the side along the flat axis
    const r0x = rx + fr[FR.XX] * st.off * sc;
    const r0y = ry + fr[FR.XY] * st.off * sc;
    const r0z = rz + fr[FR.XZ] * st.off * sc;
    tgt[base] = r0x;
    tgt[base + 1] = r0y;
    tgt[base + 2] = r0z;
    // the root in the body frame (for the floor coil and the helix)
    const qx = r0x - ox;
    const qz = r0z - oz;
    const bx = qx * exx + qz * exz;
    const by = r0y - oy;
    const bz = qx * ezx + qz * ezz;
    const hang = Math.max(0, by - FLOOR) * (1 - P[F.lift]);
    // the floor walker and the helix walker
    let fx = bx;
    let fz = bz;
    let head = st.a0;
    let sPrev = 0;
    const phi0 = Math.atan2(bx, bz);
    const rr0 = Math.hypot(bx, bz);
    const drop = Math.max(0, by - 0.22);
    const vfrac = Math.min(0.85, drop / (st.len * sc));
    const hfrac = Math.sqrt(1 - vfrac * vfrac);
    let phi = phi0;
    // the polar walker
    let px = r0x;
    let py = r0y;
    let pz = r0z;
    const yawS = yawBase + st.yaw * spread;
    const pitchS = P[F.pitch] + st.pitch * spread;
    for (let j = 1; j < N; j++) {
      const f = j / (N - 1);
      const fm = (j - 0.5) / (N - 1); // the segment's middle
      // the polar shape: a sweep with the tip lagging, a ripple, a droop; the first stretch leaves along the hilt's own axis
      const psi = yawS - P[F.lag] * st.lag * fm ** 1.4 + P[F.wave] * fm * Math.sin(fm * 7 - time * 10 + st.phase);
      const th = pitchS + P[F.droop] * fm ** 1.2;
      const ct = Math.cos(th);
      const lx = Math.sin(psi) * ct; // body frame
      const ly = Math.sin(th);
      const lz = Math.cos(psi) * ct;
      const w = smoothstep(0, 0.42, fm);
      let ux = dx * (1 - w) + (lx * exx + lz * ezx) * w;
      let uy = dy * (1 - w) + ly * w;
      let uz = dz * (1 - w) + (lx * exz + lz * ezz) * w;
      let ul = Math.hypot(ux, uy, uz);
      if (ul < 1e-4) {
        ux = lx * exx + lz * ezx;
        uy = ly;
        uz = lx * exz + lz * ezz;
        ul = 1;
      }
      const step = (seg * stretch) / ul;
      px += ux * step;
      py += uy * step;
      pz += uz * step;
      let tx = px;
      let ty = py;
      let tz = pz;
      if (fb > 0) {
        // the coil on the floor: hanging from the hilt, then lying in a loose curl behind his right heel
        const sj = j * seg;
        let cx;
        let cy;
        let cz;
        if (sj <= hang) {
          cx = bx;
          cy = by - sj;
          cz = bz;
        } else {
          const ds = sj - Math.max(sPrev, hang);
          const along = sj - hang;
          head += st.curl * ds * (1 + (along / (st.len * sc)) * 1.4);
          fx += Math.sin(head) * ds;
          fz += Math.cos(head) * ds;
          cx = fx;
          cy = FLOOR;
          cz = fz;
        }
        sPrev = sj;
        const wx = ox + cx * exx + cz * ezx;
        const wy = oy + cy;
        const wz = oz + cx * exz + cz * ezz;
        tx += (wx - tx) * fb;
        ty += (wy - ty) * fb;
        tz += (wz - tz) * fb;
      }
      if (wrap > 0) {
        // the helix round the body, from the hand down, winding the way the spin went
        const rr = rr0 + (WRAP_R * sc - rr0) * smoothstep(0, 0.35, f);
        phi += (hfrac * seg) / Math.max(0.2, rr);
        const cx = Math.sin(phi) * rr;
        const cz = Math.cos(phi) * rr;
        const cy = by - vfrac * seg * j;
        const wx = ox + cx * exx + cz * ezx;
        const wy = oy + cy;
        const wz = oz + cx * exz + cz * ezz;
        tx += (wx - tx) * wrap;
        ty += (wy - ty) * wrap;
        tz += (wz - tz) * wrap;
      }
      const i = base + j * 3;
      tgt[i] = tx;
      tgt[i + 1] = ty;
      tgt[i + 2] = tz;
    }
  }
  return b;
}

/** Put every node on its target, at rest (the first frame, a teleport). */
export function resetBlade(b) {
  b.pos.set(b.tgt);
  b.prev.set(b.tgt);
  b.lastRX = b.fr[FR.RX];
  b.lastRY = b.fr[FR.RY];
  b.lastRZ = b.fr[FR.RZ];
  b.ready = true;
  return b;
}

/**
 * One frame of the steel: the shape's targets, then verlet (gravity, drag), the pull toward the targets, follow-the-leader lengths,
 * the floor and the body. dt <= 0 (the hit-stop) freezes it. Pure (numbers in, numbers out).
 */
export function stepBlade(b, P, dt) {
  const fr = b.fr;
  const jump = Math.hypot(fr[FR.RX] - b.lastRX, fr[FR.RY] - b.lastRY, fr[FR.RZ] - b.lastRZ);
  if (!b.ready || !(jump < TELEPORT * (fr[FR.SC] || 1))) {
    writeTargets(b, P);
    resetBlade(b);
    return b;
  }
  if (!(dt > 0)) return b;
  dt = Math.min(dt, 0.05);
  b.whirl += P[F.spin] * dt;
  if (b.whirl > 1e4 || b.whirl < -1e4) b.whirl %= Math.PI * 2;
  writeTargets(b, P);
  const steps = dt > 0.021 ? 2 : 1;
  const h = dt / steps;
  for (let k = 0; k < steps; k++) integrate(b, P, h);
  b.lastRX = fr[FR.RX];
  b.lastRY = fr[FR.RY];
  b.lastRZ = fr[FR.RZ];
  return b;
}

function integrate(b, P, h) {
  const { S, N, pos, prev, tgt, corr, strands, fr } = b;
  const sc = fr[FR.SC] || 1;
  const damp = Math.pow(DRAG, h * 60);
  const g = GRAV * sc * h * h;
  const k = Math.max(0, P[F.k]);
  const stretch = P[F.stretch];
  const ox = fr[FR.OX];
  const oy = fr[FR.OY];
  const oz = fr[FR.OZ];
  const floorY = oy + FLOOR * sc;
  const bodyR = BODY_R * sc;
  for (let s = 0; s < S; s++) {
    const base = s * N * 3;
    const seg = (strands[s].len / (N - 1)) * sc * stretch;
    // the root rides the hilt
    for (let c = 0; c < 3; c++) {
      pos[base + c] = tgt[base + c];
      prev[base + c] = tgt[base + c];
    }
    for (let j = 1; j < N; j++) {
      const i = base + j * 3;
      const f = j / (N - 1);
      const vx = (pos[i] - prev[i]) * damp;
      const vy = (pos[i + 1] - prev[i + 1]) * damp;
      const vz = (pos[i + 2] - prev[i + 2]) * damp;
      prev[i] = pos[i];
      prev[i + 1] = pos[i + 1];
      prev[i + 2] = pos[i + 2];
      pos[i] += vx;
      pos[i + 1] += vy - g;
      pos[i + 2] += vz;
      // the pull toward the shape (the tip a little looser: it lags and whips)
      const a = 1 - Math.exp(-k * (1 - 0.35 * f) * h);
      pos[i] += (tgt[i] - pos[i]) * a;
      pos[i + 1] += (tgt[i + 1] - pos[i + 1]) * a;
      pos[i + 2] += (tgt[i + 2] - pos[i + 2]) * a;
    }
    // the steel's stiff base: the first link leaves along the hilt's axis
    {
      const i = base + 3;
      const l = seg;
      const ax = pos[base] + fr[FR.DX] * l;
      const ay = pos[base + 1] + fr[FR.DY] * l;
      const az = pos[base + 2] + fr[FR.DZ] * l;
      pos[i] += (ax - pos[i]) * BASE_STIFF;
      pos[i + 1] += (ay - pos[i + 1]) * BASE_STIFF;
      pos[i + 2] += (az - pos[i + 2]) * BASE_STIFF;
    }
    // follow the leader, root to tip: every link back to its length, then the floor (with friction) and the body (a cylinder round his
    // axis) with the link re-measured after a push, remembering each node's whole move for the velocity correction
    for (let j = 1; j < N; j++) {
      const i = base + j * 3;
      const p = i - 3;
      const x0 = pos[i];
      const y0 = pos[i + 1];
      const z0 = pos[i + 2];
      project(pos, i, p, seg);
      if (j >= 2) {
        const y = pos[i + 1] - oy;
        if (y > BODY_Y0 * sc && y < BODY_Y1 * sc) {
          const qx = pos[i] - ox;
          const qz = pos[i + 2] - oz;
          const r = Math.hypot(qx, qz);
          if (r < bodyR) {
            if (r > 1e-4) {
              pos[i] = ox + (qx * bodyR) / r;
              pos[i + 2] = oz + (qz * bodyR) / r;
            } else {
              pos[i] -= fr[FR.EZX] * bodyR;
              pos[i + 2] -= fr[FR.EZZ] * bodyR;
            }
            project(pos, i, p, seg);
          }
        }
      }
      if (pos[i + 1] < floorY) {
        // on the floor: it slides out level from its leader to keep its length (a link hanging straight down would be cut short)
        pos[i + 1] = floorY;
        const hy = pos[p + 1] - floorY;
        const need = seg * seg - hy * hy;
        if (need > 0) {
          let hx = pos[i] - pos[p];
          let hz = pos[i + 2] - pos[p + 2];
          let hl = Math.hypot(hx, hz);
          if (hl < 1e-5) {
            hx = pos[i] - prev[i];
            hz = pos[i + 2] - prev[i + 2];
            hl = Math.hypot(hx, hz);
            if (hl < 1e-7) {
              hx = -fr[FR.EZX];
              hz = -fr[FR.EZZ];
              hl = 1;
            }
          }
          const kk = Math.sqrt(need) / hl;
          pos[i] = pos[p] + hx * kk;
          pos[i + 2] = pos[p + 2] + hz * kk;
        }
        if (prev[i + 1] < floorY) prev[i + 1] = floorY;
        prev[i] += (pos[i] - prev[i]) * FRICTION;
        prev[i + 2] += (pos[i + 2] - prev[i + 2]) * FRICTION;
      }
      corr[j * 3] = pos[i] - x0;
      corr[j * 3 + 1] = pos[i + 1] - y0;
      corr[j * 3 + 2] = pos[i + 2] - z0;
    }
    for (let j = 1; j < N - 1; j++) {
      const i = base + j * 3;
      prev[i] += FTL_DAMP * corr[(j + 1) * 3];
      prev[i + 1] += FTL_DAMP * corr[(j + 1) * 3 + 1];
      prev[i + 2] += FTL_DAMP * corr[(j + 1) * 3 + 2];
    }
  }
}

/** Put node i at distance len from node p, along the line between them. */
function project(pos, i, p, len) {
  let ex = pos[i] - pos[p];
  let ey = pos[i + 1] - pos[p + 1];
  let ez = pos[i + 2] - pos[p + 2];
  let l = Math.hypot(ex, ey, ez);
  if (l < 1e-6) {
    ex = 0;
    ey = -1;
    ez = 0;
    l = 1;
  }
  const k = len / l;
  pos[i] = pos[p] + ex * k;
  pos[i + 1] = pos[p + 1] + ey * k;
  pos[i + 2] = pos[p + 2] + ez * k;
}

/** The tip of the longest ribbon (world), into out [x, y, z]. */
export function bladeTip(b, out) {
  const i = (b.N - 1) * 3;
  out[0] = b.pos[i];
  out[1] = b.pos[i + 1];
  out[2] = b.pos[i + 2];
  return out;
}

// ------------------------------------------------------------------ the mesh
// cool grey steel like the Khadga's painted blade (pure white read as cloth): a bright honed line along both edges, the flat faces
// darker, one face darker again so a ribbon turning over flickers light / dark like the drawing
const STEEL = new THREE.Color('#bfc7d4');
const STEEL_BACK = new THREE.Color('#8a93a6');
const STEEL_EDGE = new THREE.Color('#f2f5fa');
const STEEL_ROOT = new THREE.Color('#7f8798');
const GOLD = '#e2a632';
const GOLD_DARK = '#b97a1c';
const LEATHER = '#6a2c1e';
const RING = 6;
// the ribbon's section (across: width; through: thickness) and its normals: a flat blade with honed edges
const SEC_X = [1, 0.45, -0.45, -1, -0.45, 0.45];
const SEC_Y = [0, 1, 1, 0, -1, -1];
const NRM_X = [1, 0.24, -0.24, -1, -0.24, 0.24];
const NRM_Y = [0, 0.97, 0.97, 0, -0.97, -0.97];
const THICK = 0.0055;
const FACE_UP = 0.85; // how strongly the flat faces turn up toward the camera (the isometric view reads a ribbon by its width)

/** The hilt (socket space: the grip at the origin, the steel along +z): a gold pommel, a gold knuckle-bow, the wrapped grip, the cup. */
function hiltParts() {
  const T = THREE;
  const tr = (g, p, r, s) => {
    if (s) g.scale(...s);
    if (r) g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...r)));
    if (p) g.translate(...p);
    return g;
  };
  return [
    [tr(new T.CylinderGeometry(0.021, 0.023, 0.15, 7), [0, 0, 0], [Math.PI / 2, 0, 0]), LEATHER],
    [tr(new T.TorusGeometry(0.0225, 0.0045, 3, 8), [0, 0, -0.035]), GOLD],
    [tr(new T.TorusGeometry(0.0225, 0.0045, 3, 8), [0, 0, 0.03]), GOLD],
    [tr(new T.SphereGeometry(0.032, 8, 6), [0, 0, -0.1]), GOLD],
    [tr(new T.ConeGeometry(0.012, 0.035, 6), [0, 0, -0.142], [-Math.PI / 2, 0, 0]), GOLD_DARK],
    // the knuckle-bow: a flattened half ring from the pommel to the cup on the fingers' side
    [tr(new T.TorusGeometry(0.092, 0.0075, 4, 14, Math.PI), [0, 0, 0], [0, Math.PI / 2, 0], [1, 0.62, 1]), GOLD],
    // the cup the steel leaves from, flaring toward the blade
    [tr(new T.CylinderGeometry(0.034, 0.022, 0.045, 8), [0, 0, 0.092], [Math.PI / 2, 0, 0]), GOLD],
    [tr(new T.TorusGeometry(0.034, 0.006, 3, 10), [0, 0, 0.114]), GOLD_DARK],
  ];
}

let hiltCache = null;
function hiltGeometry() {
  if (hiltCache) return hiltCache;
  const geos = hiltParts().map(([g, c]) => {
    const geo = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k);
    const col = new THREE.Color(c);
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return geo;
  });
  hiltCache = mergeGeometries(geos, false);
  return hiltCache;
}

/** One geometry for the hilt (static, first) and the ribbons (rewritten every frame). */
export function createBladeGeometry(b) {
  const hilt = hiltGeometry();
  const H = hilt.attributes.position.count;
  const R = b.S * b.N * RING;
  const pos = new Float32Array((H + R) * 3);
  const nor = new Float32Array((H + R) * 3);
  const col = new Float32Array((H + R) * 3);
  pos.set(hilt.attributes.position.array);
  nor.set(hilt.attributes.normal.array);
  col.set(hilt.attributes.color.array);
  for (let s = 0; s < b.S; s++) {
    for (let j = 0; j < b.N; j++) {
      const f = j / (b.N - 1);
      for (let c = 0; c < RING; c++) {
        const v = H + (s * b.N + j) * RING + c;
        const k = j === 0 ? 0 : Math.min(1, f * 4);
        const tint = c === 0 || c === 3 ? STEEL_EDGE : c < 3 ? STEEL : STEEL_BACK;
        col[v * 3] = STEEL_ROOT.r + (tint.r - STEEL_ROOT.r) * k;
        col[v * 3 + 1] = STEEL_ROOT.g + (tint.g - STEEL_ROOT.g) * k;
        col[v * 3 + 2] = STEEL_ROOT.b + (tint.b - STEEL_ROOT.b) * k;
      }
    }
  }
  const idx = [];
  for (let i = 0; i < H; i++) idx.push(i);
  for (let s = 0; s < b.S; s++) {
    for (let j = 0; j < b.N - 1; j++) {
      for (let c = 0; c < RING; c++) {
        const a = H + (s * b.N + j) * RING;
        const n = a + RING;
        const c1 = (c + 1) % RING;
        idx.push(a + c, a + c1, n + c1, a + c, n + c1, n + c);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  const pa = new THREE.BufferAttribute(pos, 3);
  const na = new THREE.BufferAttribute(nor, 3);
  pa.setUsage(THREE.DynamicDrawUsage);
  na.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', pa);
  geo.setAttribute('normal', na);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  // the steel can reach ~3 m from the hand: a fixed generous bound (the held meshes are never frustum-culled anyway)
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3.6);
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(-3.6, -3.6, -3.6), new THREE.Vector3(3.6, 3.6, 3.6));
  geo.userData.hiltCount = H;
  // only the ribbons are sent to the GPU each frame (the hilt never changes): one preallocated range per attribute
  geo.userData.ranges = [{ start: H * 3, count: R * 3 }, { start: H * 3, count: R * 3 }];
  return geo;
}

/**
 * Write the ribbons into the geometry, in the space of the mesh (inv = the inverse of its world matrix, elements array): each node a
 * ring of RING vertices across a frame carried along the steel (parallel transport from the hilt's flat axis, turned face-up toward the
 * camera where the steel runs level, with a slow twist travelling down it), the width tapering to the point.
 */
export function writeRibbons(b, geo, inv) {
  const H = geo.userData.hiltCount;
  const pa = geo.attributes.position.array;
  const na = geo.attributes.normal.array;
  const { S, N, pos, strands, fr } = b;
  const e = inv;
  const sc = fr[FR.SC] || 1;
  const time = fr[FR.TIME];
  for (let s = 0; s < S; s++) {
    const st = strands[s];
    const base = s * N * 3;
    // the carried width axis starts as the hilt's flat axis
    let nx = fr[FR.XX];
    let ny = fr[FR.XY];
    let nz = fr[FR.XZ];
    for (let j = 0; j < N; j++) {
      const i = base + j * 3;
      const ia = j > 0 ? i - 3 : i;
      const ib = j < N - 1 ? i + 3 : i;
      let tx = pos[ib] - pos[ia];
      let ty = pos[ib + 1] - pos[ia + 1];
      let tz = pos[ib + 2] - pos[ia + 2];
      let tl = Math.hypot(tx, ty, tz);
      if (tl < 1e-6) {
        tx = fr[FR.DX];
        ty = fr[FR.DY];
        tz = fr[FR.DZ];
        tl = 1;
      }
      tx /= tl;
      ty /= tl;
      tz /= tl;
      // transport the previous axis onto this node's normal plane
      let d = nx * tx + ny * ty + nz * tz;
      let ax = nx - tx * d;
      let ay = ny - ty * d;
      let az = nz - tz * d;
      let al = Math.hypot(ax, ay, az);
      if (al < 1e-5) {
        // degenerate: any axis across the tangent
        ax = tz;
        ay = 0;
        az = -tx;
        al = Math.hypot(ax, az) || 1;
        if (al < 1e-5) {
          ax = 1;
          az = 0;
          al = 1;
        }
      }
      ax /= al;
      ay /= al;
      az /= al;
      // face up: the level axis across the steel (up x t), signed to agree with the carried one
      const cx = tz;
      const cz = -tx;
      const cl = Math.hypot(cx, cz);
      const wgt = smoothstep(0.15, 0.5, cl) * FACE_UP * (j === 0 ? 0 : 1);
      if (wgt > 0) {
        const sg = cx * ax + cz * az < 0 ? -1 : 1;
        ax += ((sg * cx) / cl - ax) * wgt;
        ay += (0 - ay) * wgt;
        az += ((sg * cz) / cl - az) * wgt;
        d = ax * tx + ay * ty + az * tz;
        ax -= tx * d;
        ay -= ty * d;
        az -= tz * d;
        al = Math.hypot(ax, ay, az) || 1;
        ax /= al;
        ay /= al;
        az /= al;
      }
      nx = ax;
      ny = ay;
      nz = az;
      // b = t x n, then the twist
      let bx = ty * az - tz * ay;
      let by = tz * ax - tx * az;
      let bz = tx * ay - ty * ax;
      const f = j / (N - 1);
      const tw = 0.6 * Math.sin(f * 6.9 + time * 1.7 + st.phase) * Math.min(1, f * 3);
      const ct = Math.cos(tw);
      const stw = Math.sin(tw);
      const wx = ax * ct + bx * stw;
      const wy = ay * ct + by * stw;
      const wz = az * ct + bz * stw;
      bx = ty * wz - tz * wy;
      by = tz * wx - tx * wz;
      bz = tx * wy - ty * wx;
      const width = st.w * sc * (j === N - 1 ? 0.22 : 1 - 0.4 * f * f);
      const th = THICK * sc * (j === N - 1 ? 0.5 : 1);
      const px = pos[i];
      const py = pos[i + 1];
      const pz = pos[i + 2];
      for (let c = 0; c < RING; c++) {
        const v = (H + (s * N + j) * RING + c) * 3;
        const qx = px + wx * SEC_X[c] * width + bx * SEC_Y[c] * th;
        const qy = py + wy * SEC_X[c] * width + by * SEC_Y[c] * th;
        const qz = pz + wz * SEC_X[c] * width + bz * SEC_Y[c] * th;
        pa[v] = e[0] * qx + e[4] * qy + e[8] * qz + e[12];
        pa[v + 1] = e[1] * qx + e[5] * qy + e[9] * qz + e[13];
        pa[v + 2] = e[2] * qx + e[6] * qy + e[10] * qz + e[14];
        const mx = wx * NRM_X[c] + bx * NRM_Y[c];
        const my = wy * NRM_X[c] + by * NRM_Y[c];
        const mz = wz * NRM_X[c] + bz * NRM_Y[c];
        let lx = e[0] * mx + e[4] * my + e[8] * mz;
        let ly = e[1] * mx + e[5] * my + e[9] * mz;
        let lz = e[2] * mx + e[6] * my + e[10] * mz;
        const ll = Math.hypot(lx, ly, lz) || 1;
        na[v] = lx / ll;
        na[v + 1] = ly / ll;
        na[v + 2] = lz / ll;
      }
    }
  }
  const posAttr = geo.attributes.position;
  const norAttr = geo.attributes.normal;
  const rg = geo.userData.ranges;
  // (a range still pending from a frame that was not drawn already covers this one)
  if (rg && posAttr.updateRanges.length === 0) posAttr.updateRanges.push(rg[0]);
  if (rg && norAttr.updateRanges.length === 0) norAttr.updateRanges.push(rg[1]);
  posAttr.needsUpdate = true;
  norAttr.needsUpdate = true;
}

// ------------------------------------------------------------------ the held slot
// the material for vertex colours: the slot's own when it is the fallback's; a sibling sharing the scene uniforms when it is a painted one
const vcMats = new WeakMap();
function vertexMaterial(m) {
  if (!m || m.vertexColors) return m;
  if (!vcMats.has(m)) {
    let v = m;
    try {
      if (m.isShaderMaterial && m.uniforms) {
        v = m.clone();
        v.uniforms = { ...m.uniforms, uColor: { value: new THREE.Color(1, 1, 1) } };
        delete v.uniforms.uMap;
        v.defines = { ...m.defines };
        delete v.defines.PAINT_MAP;
        v.vertexColors = true;
        v.color = v.uniforms.uColor.value;
        v.emissive = m.emissive;
        v.needsUpdate = true;
      } else {
        v = m.clone();
        v.map = null;
        v.vertexColors = true;
      }
    } catch {
      v = m;
    }
    vcMats.set(m, v);
  }
  return vcMats.get(m);
}

// blades whose slot was taken off are reused by the next one (a weapon change), so their buffers are never leaked or rebuilt
const pool = [];
const _inv = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _tip = [0, 0, 0];
const _v = new THREE.Vector3();

/** The blade of a held slot (made, or taken over from a slot that was removed, on first use). */
export function attachBlade(h) {
  if (h.urumiBlade) return h.urumiBlade;
  let st = pool.find((p) => !p.h || !p.h.group.parent);
  if (!st) {
    const b = createBlade();
    st = { b, geo: createBladeGeometry(b), h: null, actor: null, P: new Float32Array(NF) };
    pool.push(st);
  }
  if (st.h && st.h !== h) st.h.urumiBlade = null;
  st.h = h;
  st.actor = null;
  st.b.ready = false;
  h.urumiBlade = st;
  return st;
}

/**
 * Every frame: find the hilt and the body in the world, step the steel toward the shape P (a Float32Array(NF)), rebuild the mesh in
 * place, and keep the slot's exposed tip on the longest ribbon's point. h = the held slot; dt (s), time (s).
 */
export function updateBlade(h, P, dt, time) {
  const st = attachBlade(h);
  const { b, geo } = st;
  if (h.mesh && h.mesh.geometry !== geo) {
    h.mesh.geometry = geo;
    h.mesh.material = vertexMaterial(h.mesh.material);
  }
  if (h.inkMesh && h.inkMesh.geometry !== geo) h.inkMesh.geometry = geo;
  // the actor's group (its facing; the body's own spin is the pose's, which the steel must see from outside)
  if (!st.actor || !isAncestor(st.actor, h.inner)) {
    let o = h.group;
    while (o && !(o.name && o.name.startsWith('ew-actor:'))) o = o.parent;
    st.actor = o || null;
  }
  h.inner.updateWorldMatrix(true, false);
  const m = h.inner.matrixWorld.elements;
  const fr = b.fr;
  const sx = Math.hypot(m[8], m[9], m[10]) || 1;
  fr[FR.SC] = sx;
  fr[FR.DX] = m[8] / sx;
  fr[FR.DY] = m[9] / sx;
  fr[FR.DZ] = m[10] / sx;
  const xl = Math.hypot(m[0], m[1], m[2]) || 1;
  fr[FR.XX] = m[0] / xl;
  fr[FR.XY] = m[1] / xl;
  fr[FR.XZ] = m[2] / xl;
  fr[FR.RX] = m[12] + m[8] * ROOT_Z;
  fr[FR.RY] = m[13] + m[9] * ROOT_Z;
  fr[FR.RZ] = m[14] + m[10] * ROOT_Z;
  if (st.actor) {
    const g = st.actor.matrixWorld.elements;
    fr[FR.OX] = g[12];
    fr[FR.OY] = g[13];
    fr[FR.OZ] = g[14];
    const lx = Math.hypot(g[0], g[2]) || 1;
    fr[FR.EXX] = g[0] / lx;
    fr[FR.EXZ] = g[2] / lx;
    const lz = Math.hypot(g[8], g[10]) || 1;
    fr[FR.EZX] = g[8] / lz;
    fr[FR.EZZ] = g[10] / lz;
  } else {
    fr[FR.OX] = m[12];
    fr[FR.OY] = 0;
    fr[FR.OZ] = m[14];
    fr[FR.EXX] = 1;
    fr[FR.EXZ] = 0;
    fr[FR.EZX] = 0;
    fr[FR.EZZ] = 1;
  }
  const qx = m[12] - fr[FR.OX];
  const qz = m[14] - fr[FR.OZ];
  fr[FR.HAZ] = Math.atan2(qx * fr[FR.EXX] + qz * fr[FR.EXZ], qx * fr[FR.EZX] + qz * fr[FR.EZZ]);
  fr[FR.TIME] = time;
  stepBlade(b, P, dt);
  // the mesh lives under the slot's inner group: write the steel in its space
  if (h.mesh) {
    h.mesh.updateWorldMatrix(false, false);
    _inv.copy(h.mesh.matrixWorld).invert();
  } else _inv.copy(h.inner.matrixWorld).invert();
  writeRibbons(b, geo, _inv.elements);
  // the exposed tip (slash arcs, reach): the longest ribbon's point, in the slot's inner space
  bladeTip(b, _tip);
  _m.copy(h.inner.matrixWorld).invert();
  _v.set(_tip[0], _tip[1], _tip[2]).applyMatrix4(_m);
  h.tip.copy(_v);
  return st;
}

function isAncestor(a, o) {
  for (let p = o; p; p = p.parent) if (p === a) return true;
  return false;
}
