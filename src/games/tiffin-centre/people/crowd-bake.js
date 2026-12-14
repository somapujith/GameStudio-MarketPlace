// The crowd's vertex-animation bake: poses a Rocketbox skeleton from an animation library, skins the avatar's (lo) mesh on the CPU and writes
// every vertex of every baked frame into a float texture (crowd-vat.js has the layout and the shader side). Pure maths on typed arrays: no
// three.js, no DOM, unit-tested in node; the browser runs it in small slices (crowd.js) so no frame pays more than a few milliseconds.
//
//   const rig = createRig(avatarGlb)                    skeleton, rest pose, inverse bind matrices, the merged skinned mesh
//   const src = bindClip(rig, libGlb, clipIndex, opts)  the clip's channels matched to the rig's nodes BY NAME (one library serves every avatar)
//   samplePose(rig, layers, time, local)                local TRS of every node (base clip + masked layers, e.g. walk + talking arms)
//   jointMatrices(rig, local, joints)                   world x inverse-bind per joint
//   skinFrame(rig, joints, out, texel)                  V texels: x, y, z (metres, rig space: Y up, facing +Z) and the packed normal
import { octPack } from './crowd-vat.js';

// ---- small matrix / quaternion helpers (column-major 4x4 like glTF and three.js) ----------------------------------------------------------------
export function composeTRS(out, o, t, r, s) {
  const [x, y, z, w] = [r[0], r[1], r[2], r[3]];
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  out[o] = (1 - (yy + zz)) * s[0];
  out[o + 1] = (xy + wz) * s[0];
  out[o + 2] = (xz - wy) * s[0];
  out[o + 3] = 0;
  out[o + 4] = (xy - wz) * s[1];
  out[o + 5] = (1 - (xx + zz)) * s[1];
  out[o + 6] = (yz + wx) * s[1];
  out[o + 7] = 0;
  out[o + 8] = (xz + wy) * s[2];
  out[o + 9] = (yz - wx) * s[2];
  out[o + 10] = (1 - (xx + yy)) * s[2];
  out[o + 11] = 0;
  out[o + 12] = t[0];
  out[o + 13] = t[1];
  out[o + 14] = t[2];
  out[o + 15] = 1;
  return out;
}

/** out[o..] = a[ao..] x b[bo..] (out may not alias a or b) */
export function mul4(out, o, a, ao, b, bo) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[bo + c * 4], b1 = b[bo + c * 4 + 1], b2 = b[bo + c * 4 + 2], b3 = b[bo + c * 4 + 3];
    out[o + c * 4] = a[ao] * b0 + a[ao + 4] * b1 + a[ao + 8] * b2 + a[ao + 12] * b3;
    out[o + c * 4 + 1] = a[ao + 1] * b0 + a[ao + 5] * b1 + a[ao + 9] * b2 + a[ao + 13] * b3;
    out[o + c * 4 + 2] = a[ao + 2] * b0 + a[ao + 6] * b1 + a[ao + 10] * b2 + a[ao + 14] * b3;
    out[o + c * 4 + 3] = a[ao + 3] * b0 + a[ao + 7] * b1 + a[ao + 11] * b2 + a[ao + 15] * b3;
  }
  return out;
}

export function slerp(out, o, a, ao, b, bo, t) {
  let ax = a[ao], ay = a[ao + 1], az = a[ao + 2], aw = a[ao + 3];
  let bx = b[bo], by = b[bo + 1], bz = b[bo + 2], bw = b[bo + 3];
  let cos = ax * bx + ay * by + az * bz + aw * bw;
  if (cos < 0) {
    cos = -cos;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  let k0 = 1 - t;
  let k1 = t;
  if (cos < 0.9995) {
    const th = Math.acos(cos);
    const sn = Math.sin(th);
    k0 = Math.sin((1 - t) * th) / sn;
    k1 = Math.sin(t * th) / sn;
  }
  ax = ax * k0 + bx * k1; ay = ay * k0 + by * k1; az = az * k0 + bz * k1; aw = aw * k0 + bw * k1;
  const l = Math.hypot(ax, ay, az, aw) || 1;
  out[o] = ax / l; out[o + 1] = ay / l; out[o + 2] = az / l; out[o + 3] = aw / l;
  return out;
}

// ---- the rig ---------------------------------------------------------------------------------------------------------------------------------------
/**
 * The avatar's skeleton and its skinned mesh merged into one vertex list (primitive by primitive: `prims[k] = { first, count, material }`).
 * `order` lists the nodes parent-before-child (the joints and every ancestor of a joint), so world matrices are one pass.
 */
export function createRig(glb, { dropAlpha = true } = {}) {
  const json = glb.json;
  const sm = glb.skinnedMesh();
  if (!sm) throw new Error('crowd-bake: no skinned mesh in the avatar file');
  // the crowd draws opaque (no alpha test: early depth rejection): an alpha-tested primitive (lashes, hair cards) is left out
  if (dropAlpha) {
    const opaque = sm.primitives.filter((p) => (json.materials?.[p.material]?.alphaMode || 'OPAQUE') === 'OPAQUE');
    if (opaque.length) sm.primitives = opaque;
  }
  const skin = json.skins[sm.skin];
  const nodes = json.nodes.map((n) => ({
    name: n.name || '',
    parent: -1,
    t: n.translation ? [...n.translation] : [0, 0, 0],
    r: n.rotation ? [...n.rotation] : [0, 0, 0, 1],
    s: n.scale ? [...n.scale] : [1, 1, 1],
    matrix: n.matrix || null,
  }));
  json.nodes.forEach((n, i) => (n.children || []).forEach((c) => (nodes[c].parent = i)));
  const joints = skin.joints.slice();
  const need = new Set();
  for (const j of joints) for (let p = j; p >= 0 && !need.has(p); p = nodes[p].parent) need.add(p);
  const order = [];
  const seen = new Set();
  const visit = (i) => {
    if (seen.has(i)) return;
    if (nodes[i].parent >= 0 && need.has(nodes[i].parent)) visit(nodes[i].parent);
    seen.add(i);
    order.push(i);
  };
  for (const i of need) visit(i);
  const J = joints.length;
  const ibm = new Float32Array(J * 16);
  if (skin.inverseBindMatrices !== undefined) ibm.set(glb.accessor(skin.inverseBindMatrices).array.subarray(0, J * 16));
  else for (let j = 0; j < J; j++) ibm[j * 16] = ibm[j * 16 + 5] = ibm[j * 16 + 10] = ibm[j * 16 + 15] = 1;
  // merge the primitives
  let V = 0;
  let I = 0;
  for (const p of sm.primitives) {
    V += p.position.count;
    I += p.index ? p.index.count : p.position.count;
  }
  const position = new Float32Array(V * 3);
  const normal = new Float32Array(V * 3);
  const uv = new Float32Array(V * 2);
  const jIdx = new Uint16Array(V * 4);
  const jW = new Float32Array(V * 4);
  const index = new Uint32Array(I);
  const prims = [];
  let v0 = 0;
  let i0 = 0;
  for (const p of sm.primitives) {
    const n = p.position.count;
    position.set(p.position.array.subarray(0, n * 3), v0 * 3);
    if (p.normal) normal.set(p.normal.array.subarray(0, n * 3), v0 * 3);
    else for (let k = 0; k < n; k++) normal[(v0 + k) * 3 + 1] = 1;
    if (p.uv) uv.set(p.uv.array.subarray(0, n * 2), v0 * 2);
    for (let k = 0; k < n * 4; k++) {
      jIdx[v0 * 4 + k] = p.joints.array[k];
      jW[v0 * 4 + k] = p.weights.array[k];
    }
    const cnt = p.index ? p.index.count : n;
    for (let k = 0; k < cnt; k++) index[i0 + k] = v0 + (p.index ? p.index.array[k] : k);
    prims.push({ firstVertex: v0, vertexCount: n, firstIndex: i0, indexCount: cnt, material: p.material });
    v0 += n;
    i0 += cnt;
  }
  // weights normalised (some exporters leave a sum of 0.998)
  for (let v = 0; v < V; v++) {
    const s = jW[v * 4] + jW[v * 4 + 1] + jW[v * 4 + 2] + jW[v * 4 + 3];
    if (s > 0) for (let c = 0; c < 4; c++) jW[v * 4 + c] /= s;
  }
  const byName = new Map();
  nodes.forEach((n, i) => byName.set(n.name, i));
  return { nodes, order, joints, ibm, V, position, normal, uv, index, jIdx, jW, prims, byName, world: new Float32Array(nodes.length * 16) };
}

/** Rest-pose local TRS of every node, as a flat array (10 floats a node: t3, r4, s3). */
export function restLocal(rig, out = new Float32Array(rig.nodes.length * 10)) {
  rig.nodes.forEach((n, i) => {
    out.set(n.t, i * 10);
    out.set(n.r, i * 10 + 3);
    out.set(n.s, i * 10 + 7);
  });
  return out;
}

/**
 * A clip of an animation library bound to a rig: every channel whose node NAME exists in the rig. Translations are kept only for `moveNodes`
 * (default: nodes the clip translates that are not plain bone offsets: the pelvis / Bip01 root) and scaled by the ratio of the rig's rest offset to
 * the library's (a child's pelvis is lower than an adult's). `inPlace` removes the linear horizontal drift of a locomotion clip that still carries
 * root motion and reports its ground `speed` (m/s, in the library's world space).
 */
export function bindClip(rig, lib, clipIndex, { inPlace = false, keepScale = false, rootScale = null } = {}) {
  const clip = lib.clip ? lib.clip(clipIndex) : lib.clips()[clipIndex];
  if (!clip) throw new Error(`crowd-bake: no clip ${clipIndex}`);
  const libNodes = lib.json.nodes;
  const channels = [];
  for (const ch of clip.channels) {
    const name = libNodes[ch.node]?.name;
    const target = rig.byName.get(name);
    if (target === undefined) continue;
    if (ch.path === 'scale' && !keepScale) continue;
    let k = 1;
    if (ch.path === 'translation') {
      // only the root of the motion moves (bone offsets stay the avatar's own: a short avatar keeps short bones)
      const lr = libNodes[ch.node].translation || [0, 0, 0];
      const ar = rig.nodes[target].t;
      // the root of the motion: the pelvis / Bip01 (the contract's files), or an armature node above the joints (a raw Blender export keeps the
      // centre-of-mass travel and bob there)
      const isRoot = /pelvis|^bip01$/i.test(name.replace(/_/g, ' ').trim()) || !rig.joints.includes(target);
      if (!isRoot) continue;
      const ll = Math.hypot(lr[0], lr[1], lr[2]);
      const al = Math.hypot(ar[0], ar[1], ar[2]);
      k = rootScale > 0 ? rootScale : ll > 1e-6 && al > 1e-6 ? al / ll : 1;
      if (!(k > 0.4 && k < 1.6)) k = 1;
    }
    channels.push({ target, path: ch.path, times: ch.times, values: ch.values, interp: ch.interp, k, drift: null, cursor: 0 });
  }
  let speed = 0;
  let dir = [0, 0, 1];
  if (inPlace) {
    for (const ch of channels) {
      if (ch.path !== 'translation' || ch.times.length < 2) continue;
      const n = ch.times.length;
      const local = worldToLocalHoriz(rig, ch.target, ch.values, n);
      const w = worldDirOfParent(rig, ch.target, local);
      const horiz = Math.hypot(w[0], w[2]) * ch.k;
      if (horiz <= 0.05) continue;
      ch.drift = { d: local, t0: ch.times[0], t1: ch.times[n - 1] };
      speed = horiz / Math.max(1e-3, ch.times[n - 1] - ch.times[0]);
      dir = [w[0] / Math.hypot(w[0], w[2]), 0, w[2] / Math.hypot(w[0], w[2])];
    }
  }
  // the take may start after 0 (a Blender export starts at frame 1 = 1/30 s): times are relative to the first key from here on
  let t0 = Infinity;
  for (const ch of channels) t0 = Math.min(t0, ch.times[0]);
  if (!Number.isFinite(t0)) t0 = 0;
  return { name: clip.name, t0, duration: Math.max(0, clip.duration - t0), channels, speed, dir };
}

function parentWorld(rig, node) {
  // rest world matrix of the node's parent
  const out = new Float32Array(16);
  out[0] = out[5] = out[10] = out[15] = 1;
  const chain = [];
  for (let p = rig.nodes[node].parent; p >= 0; p = rig.nodes[p].parent) chain.push(p);
  const m = new Float32Array(16);
  const tmp = new Float32Array(16);
  for (let i = chain.length - 1; i >= 0; i--) {
    const n = rig.nodes[chain[i]];
    if (n.matrix) m.set(n.matrix);
    else composeTRS(m, 0, n.t, n.r, n.s);
    mul4(tmp, 0, out, 0, m, 0);
    out.set(tmp);
  }
  return out;
}

function worldDirOfParent(rig, node, d) {
  const P = parentWorld(rig, node);
  return [P[0] * d[0] + P[4] * d[1] + P[8] * d[2], P[1] * d[0] + P[5] * d[1] + P[9] * d[2], P[2] * d[0] + P[6] * d[1] + P[10] * d[2]];
}

/** The local-space vector whose world image is the clip's horizontal travel (first key -> last key). */
function worldToLocalHoriz(rig, node, values, n) {
  const d = [0, 1, 2].map((c) => values[(n - 1) * 3 + c] - values[c]);
  const P = parentWorld(rig, node);
  const w = worldDirOfParent(rig, node, d);
  w[1] = 0;
  // invert the 3x3 linear part of P (rotation x uniform scale in practice): P^-1 = P^T / s^2
  const s2 = P[0] * P[0] + P[1] * P[1] + P[2] * P[2] || 1;
  return [(P[0] * w[0] + P[1] * w[1] + P[2] * w[2]) / s2, (P[4] * w[0] + P[5] * w[1] + P[6] * w[2]) / s2, (P[8] * w[0] + P[9] * w[1] + P[10] * w[2]) / s2];
}

function keyAt(ch, time) {
  const ts = ch.times;
  const n = ts.length;
  if (time <= ts[0]) return [0, 0, 0];
  if (time >= ts[n - 1]) return [n - 1, n - 1, 0];
  let i = ch.cursor;
  if (i >= n - 1 || ts[i] > time) i = 0;
  while (i < n - 2 && ts[i + 1] <= time) i++;
  ch.cursor = i;
  const f = ch.interp === 'STEP' ? 0 : (time - ts[i]) / Math.max(1e-9, ts[i + 1] - ts[i]);
  return [i, i + 1, f];
}

/** Writes the channel's value at `time` into local[node * 10 + (t: 0, r: 3, s: 7)]. */
function applyChannel(ch, time, local, weight = 1) {
  const [a, b, f] = keyAt(ch, time);
  const o = ch.target * 10;
  const v = ch.values;
  if (ch.path === 'rotation') {
    if (weight >= 1) slerp(local, o + 3, v, a * 4, v, b * 4, f);
    else {
      const q = slerp(new Float32Array(4), 0, v, a * 4, v, b * 4, f);
      slerp(local, o + 3, local, o + 3, q, 0, weight);
    }
    return;
  }
  const base = ch.path === 'translation' ? o : o + 7;
  for (let c = 0; c < 3; c++) {
    let x = v[a * 3 + c] + (v[b * 3 + c] - v[a * 3 + c]) * f;
    if (ch.path === 'translation') {
      if (ch.drift) x -= ch.drift.d[c] * ((time - ch.drift.t0) / Math.max(1e-6, ch.drift.t1 - ch.drift.t0));
      x *= ch.k;
    }
    local[base + c] = weight >= 1 ? x : local[base + c] + (x - local[base + c]) * weight;
  }
}

/**
 * Pose = rest pose, then each layer: { clip (bound), time, mask: Set of node indices | null (all), weight }. Layer 0 is the base (e.g. the walk);
 * later layers override the masked nodes' rotations (e.g. the talking arms and head on a walking body).
 */
export function samplePose(rig, layers, local) {
  restLocal(rig, local);
  for (const L of layers) {
    if (!(L.weight > 0) && L.weight !== undefined) continue;
    for (const ch of L.clip.channels) {
      if (L.mask && !L.mask.has(ch.target)) continue;
      if (L.mask && ch.path !== 'rotation') continue;
      applyChannel(ch, L.time + (L.clip.t0 || 0), local, L.weight ?? 1);
    }
  }
  return local;
}

/** World matrices of the rig's nodes from local TRS, then joint matrices (world x inverse bind), 16 floats a joint. */
export function jointMatrices(rig, local, out = new Float32Array(rig.joints.length * 16)) {
  const W = rig.world;
  const m = jointMatrices.m || (jointMatrices.m = new Float32Array(16));
  for (const i of rig.order) {
    const n = rig.nodes[i];
    if (n.matrix) m.set(n.matrix);
    else composeTRS(m, 0, local.subarray(i * 10, i * 10 + 3), local.subarray(i * 10 + 3, i * 10 + 7), local.subarray(i * 10 + 7, i * 10 + 10));
    if (n.parent >= 0) mul4(W, i * 16, W, n.parent * 16, m, 0);
    else W.set(m, i * 16);
  }
  rig.joints.forEach((j, k) => mul4(out, k * 16, W, j * 16, rig.ibm, k * 16));
  return out;
}

/**
 * Skins every vertex with the joint matrices and writes texels into `out` (Float32Array, 4 floats a texel) from texel `at`:
 * (x, y, z, octPack(normal)). `xf` = optional { yaw (radians about Y), dy } applied after skinning (rig space fix-ups). Returns the frame's
 * lowest y (the feet) so the caller can check the ground contact.
 */
export function skinFrame(rig, joints, out, at, xf = null) {
  const { V, position: P, normal: N, jIdx, jW } = rig;
  const cy = xf ? Math.cos(xf.yaw || 0) : 1;
  const sy = xf ? Math.sin(xf.yaw || 0) : 0;
  const dy = xf ? xf.dy || 0 : 0;
  let minY = Infinity;
  for (let v = 0; v < V; v++) {
    const px = P[v * 3], py = P[v * 3 + 1], pz = P[v * 3 + 2];
    const nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
    let x = 0, y = 0, z = 0, a = 0, b = 0, c = 0;
    for (let k = 0; k < 4; k++) {
      const w = jW[v * 4 + k];
      if (w === 0) continue;
      const o = jIdx[v * 4 + k] * 16;
      x += w * (joints[o] * px + joints[o + 4] * py + joints[o + 8] * pz + joints[o + 12]);
      y += w * (joints[o + 1] * px + joints[o + 5] * py + joints[o + 9] * pz + joints[o + 13]);
      z += w * (joints[o + 2] * px + joints[o + 6] * py + joints[o + 10] * pz + joints[o + 14]);
      a += w * (joints[o] * nx + joints[o + 4] * ny + joints[o + 8] * nz);
      b += w * (joints[o + 1] * nx + joints[o + 5] * ny + joints[o + 9] * nz);
      c += w * (joints[o + 2] * nx + joints[o + 6] * ny + joints[o + 10] * nz);
    }
    const X = cy * x + sy * z;
    const Z = -sy * x + cy * z;
    const A = cy * a + sy * c;
    const C = -sy * a + cy * c;
    const o = (at + v) * 4;
    out[o] = X;
    out[o + 1] = y + dy;
    out[o + 2] = Z;
    out[o + 3] = octPack(A, b, C);
    if (y + dy < minY) minY = y + dy;
  }
  return minY;
}

/** Node index sets for the layer masks, by Rocketbox (3ds Max Biped) bone names. */
export function maskOf(rig, kind) {
  const re = {
    upper: /^Bip01[ _](L|R)[ _](Clavicle|UpperArm|Forearm|Hand|Finger)|^Bip01[ _](Neck|Head)/i,
    arms: /^Bip01[ _](L|R)[ _](Clavicle|UpperArm|Forearm|Hand|Finger)/i,
    right: /^Bip01[ _]R[ _](Clavicle|UpperArm|Forearm|Hand|Finger)/i,
    left: /^Bip01[ _]L[ _](Clavicle|UpperArm|Forearm|Hand|Finger)/i,
    head: /^Bip01[ _](Neck|Head)/i,
  }[kind];
  const set = new Set();
  if (!re) return set;
  rig.nodes.forEach((n, i) => {
    if (re.test(n.name)) set.add(i);
  });
  return set;
}

/** Which foot a vertex belongs to ('left' / 'right' / null), by its heaviest joint (Bip01 L/R Foot or Toe). */
export function footSides(rig) {
  const side = rig.joints.map((j) => {
    const n = rig.nodes[j].name.replace(/_/g, ' ');
    return /\bL (Foot|Toe)/i.test(n) ? 'left' : /\bR (Foot|Toe)/i.test(n) ? 'right' : null;
  });
  const out = new Array(rig.V).fill(null);
  for (let v = 0; v < rig.V; v++) {
    let best = -1;
    let bw = 0;
    for (let k = 0; k < 4; k++) {
      if (rig.jW[v * 4 + k] > bw) {
        bw = rig.jW[v * 4 + k];
        best = rig.jIdx[v * 4 + k];
      }
    }
    out[v] = best >= 0 ? side[best] : null;
  }
  return out;
}

/**
 * The sole of each foot in a baked walk: the foot's vertices whose lowest point over the cycle is within `tol` of that foot's lowest point.
 * `frame(k)` -> the frame's texels (Float32Array, 4 floats a vertex); `sides[v]` from footSides. -> { left: [vertex], right: [vertex] }
 */
export function soleVertices(frame, V, frames, sides, tol = 0.012) {
  const minY = new Float32Array(V).fill(Infinity);
  for (let k = 0; k < frames; k++) {
    const f = frame(k);
    for (let v = 0; v < V; v++) if (sides[v] && f[v * 4 + 1] < minY[v]) minY[v] = f[v * 4 + 1];
  }
  const floor = { left: Infinity, right: Infinity };
  for (let v = 0; v < V; v++) if (sides[v]) floor[sides[v]] = Math.min(floor[sides[v]], minY[v]);
  const left = [];
  const right = [];
  for (let v = 0; v < V; v++) {
    const s = sides[v];
    if (s && minY[v] < floor[s] + tol) (s === 'left' ? left : right).push(v);
  }
  return { left, right, floor: Math.min(floor.left, floor.right) };
}

/** Mean position of a vertex set in a frame. */
export function centroid(f, verts, out = [0, 0, 0]) {
  out[0] = out[1] = out[2] = 0;
  for (const v of verts) {
    out[0] += f[v * 4];
    out[1] += f[v * 4 + 1];
    out[2] += f[v * 4 + 2];
  }
  const n = Math.max(1, verts.length);
  out[0] /= n;
  out[1] /= n;
  out[2] /= n;
  return out;
}

/**
 * The ground speed of an in-place walk, measured on its baked frames: a sole vertex touching the ground (within `contact` m of its foot's lowest
 * point) in two consecutive frames is planted, so in an in-place clip it slides backwards (-z) at exactly the speed the body must move for it to
 * stay still on the ground. -> { speed (m/s, median over every planted vertex step), steps, spread (m/s between the quartiles) } or null.
 */
export function measureStride(frame, frames, dur, soles, contact = 0.01) {
  const dt = dur / frames;
  const v = [];
  for (const side of [soles.left, soles.right]) {
    if (side.length < 3) continue;
    let lo = Infinity;
    for (let k = 0; k < frames; k++) {
      const f = frame(k);
      for (const i of side) lo = Math.min(lo, f[i * 4 + 1]);
    }
    for (let k = 0; k < frames; k++) {
      const a = frame(k);
      const b = frame((k + 1) % frames);
      for (const i of side) {
        if (a[i * 4 + 1] > lo + contact || b[i * 4 + 1] > lo + contact) continue;
        v.push(-(b[i * 4 + 2] - a[i * 4 + 2]) / dt);
      }
    }
  }
  if (v.length < 4) return null;
  v.sort((x, y) => x - y);
  const q = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  return { speed: q(0.5), steps: v.length, spread: q(0.75) - q(0.25) };
}
