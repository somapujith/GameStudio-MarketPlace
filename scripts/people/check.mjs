#!/usr/bin/env node
// Contract checker for the Tiffin Centre people assets (docs/people/PLAN.md "Asset contract"). No dependencies: parses the GLB
// JSON + BIN chunks itself.   node scripts/people/check.mjs [--dir public/models/tiffin] [--json]
// Exit code 1 when any check fails. Prints one line per file + the budget table.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const DIR = path.resolve(args.includes('--dir') ? args[args.indexOf('--dir') + 1] : path.join(HERE, '..', '..', 'public', 'models', 'tiffin'));
const AS_JSON = args.includes('--json');

export const BUDGET = { hi: 700_000, lo: 300_000, libs: 4_000_000, hands: 400_000 };
export const TIERS = { hi: { color: 1024, normal: 512, maxTris: 10000 }, lo: { color: 512, normal: 0, maxTris: 3000 } };
export const BONES = ['Bip01 Pelvis', 'Bip01 Spine', 'Bip01 Spine1', 'Bip01 Spine2', 'Bip01 Neck', 'Bip01 Head', 'Bip01 REye', 'Bip01 LEye',
  'Bip01 MJaw', 'Bip01 MBottomLip', 'Bip01 MTongue', 'Bip01 LMouthBottom', 'Bip01 RMouthBottom', 'Bip01 RMasseter', 'Bip01 LMasseter',
  'Bip01 MUpperLip', 'Bip01 RCaninus', 'Bip01 LCaninus', 'Bip01 REyeBlinkBottom', 'Bip01 LEyeBlinkBottom', 'Bip01 RUpperlip',
  'Bip01 LUpperlip', 'Bip01 RMouthCorner', 'Bip01 LMouthCorner', 'Bip01 RCheek', 'Bip01 LCheek', 'Bip01 REyeBlinkTop', 'Bip01 LEyeBlinkTop',
  'Bip01 RInnerEyebrow', 'Bip01 LInnerEyebrow', 'Bip01 MMiddleEyebrow', 'Bip01 ROuterEyebrow', 'Bip01 LOuterEyebrow', 'Bip01 MNose',
  ...['L', 'R'].flatMap((s) => [`Bip01 ${s} Clavicle`, `Bip01 ${s} UpperArm`, `Bip01 ${s} Forearm`, `Bip01 ${s} Hand`,
    ...[0, 1, 2, 3, 4].flatMap((f) => [`Bip01 ${s} Finger${f}`, `Bip01 ${s} Finger${f}1`, `Bip01 ${s} Finger${f}2`])]),
  ...['L', 'R'].flatMap((s) => [`Bip01 ${s} Thigh`, `Bip01 ${s} Calf`, `Bip01 ${s} Foot`, `Bip01 ${s} Toe0`])];
const FACE = /Eye|Jaw|Lip|lip|Tongue|Mouth|Masseter|Caninus|Cheek|brow|Nose/;
export const BODY = BONES.filter((b) => !FACE.test(b));
const ALLOWED_ATTR = new Set(['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']);
const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function readGlb(file) {
  const b = fs.readFileSync(file);
  if (b.toString('latin1', 0, 4) !== 'glTF' || b.readUInt32LE(4) !== 2) throw new Error('not a glTF 2 binary');
  let off = 12, json = null, bin = null;
  while (off < b.length) {
    const len = b.readUInt32LE(off), type = b.toString('latin1', off + 4, off + 8);
    if (type === 'JSON') json = JSON.parse(b.toString('utf8', off + 8, off + 8 + len));
    else if (type === 'BIN\0') bin = b.subarray(off + 8, off + 8 + len);
    off += 8 + len;
  }
  return { json, bin, size: b.length };
}

function accessor(g, i) {
  const a = g.json.accessors[i], v = g.json.bufferViews[a.bufferView], T = COMP[a.componentType], n = NC[a.type];
  const start = g.bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0);
  const out = new T(g.bin.buffer.slice(start, start + a.count * n * T.BYTES_PER_ELEMENT));
  return { a, data: out, n };
}

function imageSize(buf) {
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const kind = buf.toString('latin1', 12, 16);
    if (kind === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
    if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1]; }
    if (kind === 'VP8X') return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
  }
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let o = 2;
    while (o < buf.length) {
      const m = buf[o + 1], len = buf.readUInt16BE(o + 2);
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [buf.readUInt16BE(o + 7), buf.readUInt16BE(o + 5)];
      o += 2 + len;
    }
  }
  return [0, 0];
}

// ---- tiny mat4 (column-major, as glTF) -------------------------------------------------------------------------------
function compose(n) {
  if (n.matrix) return n.matrix.slice();
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function worldPositions(j) {
  const parent = new Map();
  j.nodes.forEach((n, i) => (n.children || []).forEach((c) => parent.set(c, i)));
  const memo = new Map();
  const world = (i) => {
    if (memo.has(i)) return memo.get(i);
    const m = parent.has(i) ? mul(world(parent.get(i)), compose(j.nodes[i])) : compose(j.nodes[i]);
    memo.set(i, m);
    return m;
  };
  const out = {};
  j.nodes.forEach((n, i) => { const m = world(i); out[n.name] = [m[12], m[13], m[14]]; });
  return out;
}
const isIdentity = (n) => !n.matrix && (!n.translation || n.translation.every((v) => Math.abs(v) < 1e-6)) &&
  (!n.rotation || (Math.abs(n.rotation[3]) > 1 - 1e-6)) && (!n.scale || n.scale.every((v) => Math.abs(v - 1) < 1e-6));

// ---- checks ----------------------------------------------------------------------------------------------------------
export function checkAvatar(file, tier, entry, fail) {
  const g = readGlb(file), j = g.json, name = path.basename(file);
  const f = (m) => fail(`${name}: ${m}`);
  const roots = j.scenes[j.scene || 0].nodes;
  if (roots.length !== 1) f(`expected one root node, got ${roots.length}`);
  if (!isIdentity(j.nodes[roots[0]])) f('root node transform is not identity');
  if (j.animations?.length) f('avatar file contains animations');
  if ((j.skins || []).length !== 1) f('expected exactly one skin');
  const joints = (j.skins?.[0]?.joints || []).map((i) => j.nodes[i].name);
  const missing = BONES.filter((b) => !joints.includes(b));
  if (joints.length !== 80 || missing.length) f(`skin joints ${joints.length}, missing ${missing.slice(0, 5).join(', ')}`);
  if ((j.meshes || []).length !== 1) f('expected one mesh');
  let tris = 0, ymin = Infinity, ymax = -Infinity;
  for (const p of j.meshes[0].primitives) {
    for (const k of Object.keys(p.attributes)) if (!ALLOWED_ATTR.has(k)) f(`attribute ${k} not allowed`);
    tris += j.accessors[p.indices].count / 3;
    const pos = j.accessors[p.attributes.POSITION];
    ymin = Math.min(ymin, pos.min[1]); ymax = Math.max(ymax, pos.max[1]);
  }
  const T = TIERS[tier];
  if (tris > T.maxTris) f(`${tris} tris > ${T.maxTris} for ${tier}`);
  const height = ymax - ymin;
  const [hlo, hhi] = entry?.age === 'child' ? [0.9, 1.65] : [1.0, 2.0];
  if (!(height >= hlo && height <= hhi)) f(`height ${height.toFixed(3)} m outside ${hlo}-${hhi} (not metres?)`);
  if (Math.abs(ymin) > 0.03) f(`feet not on y=0 (min y ${ymin.toFixed(3)})`);
  const W = worldPositions(j);
  if (!(W['Bip01 MNose'][2] > W['Bip01 Head'][2] + 0.05)) f(`does not face +Z (nose z ${W['Bip01 MNose'][2].toFixed(3)}, head z ${W['Bip01 Head'][2].toFixed(3)})`);
  if (Math.abs(W['Bip01 Pelvis'][1] - (entry?.hip ?? W['Bip01 Pelvis'][1])) > 0.01) f(`hip ${W['Bip01 Pelvis'][1].toFixed(3)} != manifest ${entry.hip}`);
  // materials / textures
  for (const m of j.materials || []) {
    const pbr = m.pbrMetallicRoughness || {};
    if ((pbr.metallicFactor ?? 1) !== 0) f(`material ${m.name}: metallicFactor must be 0`);
    if (!(pbr.roughnessFactor >= 0.4 && pbr.roughnessFactor <= 1)) f(`material ${m.name}: roughness ${pbr.roughnessFactor}`);
    if (m.extensions && Object.keys(m.extensions).length) f(`material ${m.name}: extra channels ${Object.keys(m.extensions)}`);
    if (m.emissiveTexture || m.occlusionTexture || pbr.metallicRoughnessTexture) f(`material ${m.name}: extra texture channel`);
    if (!pbr.baseColorTexture) f(`material ${m.name}: no colour map`);
    if (tier === 'lo' && m.normalTexture) f(`material ${m.name}: lo must not have a normal map`);
    if (tier === 'hi' && !m.normalTexture && m.alphaMode !== 'MASK') f(`material ${m.name}: hi needs a normal map`);
    const tex = (ti) => j.textures[ti].extensions?.EXT_texture_webp?.source ?? j.textures[ti].source;
    const sz = (ti) => { const im = j.images[tex(ti)]; const v = j.bufferViews[im.bufferView]; return imageSize(g.bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)); };
    if (pbr.baseColorTexture) {
      const [w, h] = sz(pbr.baseColorTexture.index);
      const lim = m.alphaMode === 'MASK' ? T.color / 2 : T.color;
      if (!w || Math.max(w, h) > lim) f(`material ${m.name}: colour map ${w}x${h} > ${lim}`);
    }
    if (m.normalTexture) { const [w, h] = sz(m.normalTexture.index); if (Math.max(w, h) > T.normal) f(`material ${m.name}: normal map ${w}x${h} > ${T.normal}`); }
  }
  for (const im of j.images || []) if (!/image\/(webp|jpeg)/.test(im.mimeType)) f(`image ${im.name} is ${im.mimeType} (WebP or JPEG only)`);
  if (g.size > BUDGET[tier]) f(`${g.size} bytes > budget ${BUDGET[tier]}`);
  if (entry && entry.bytes?.[tier] !== g.size) f(`manifest bytes.${tier} ${entry.bytes?.[tier]} != file ${g.size}`);
  if (entry && entry.tris?.[tier] !== tris) f(`manifest tris.${tier} ${entry.tris?.[tier]} != file ${tris}`);
  return { file: name, tier, bytes: g.size, tris, height: +height.toFixed(3), images: (j.images || []).length };
}

export function checkLibrary(file, wantClips, fail, loops = new Set()) {
  const g = readGlb(file), j = g.json, name = path.basename(file);
  const f = (m) => fail(`${name}: ${m}`);
  if (j.meshes?.length || j.skins?.length) f('library must hold bones only (no meshes / skins)');
  const names = j.nodes.map((n) => n.name);
  const missing = BONES.filter((b) => !names.includes(b));
  if (missing.length) f(`skeleton misses ${missing.slice(0, 5).join(', ')}`);
  const roots = j.scenes[j.scene || 0].nodes;
  if (roots.length !== 1 || !isIdentity(j.nodes[roots[0]])) f('root node must be a single identity node');
  const have = new Map((j.animations || []).map((a) => [a.name, a]));
  for (const c of wantClips) if (!have.has(c)) f(`missing clip ${c}`);
  const out = [];
  for (const a of j.animations || []) {
    const rot = new Set();
    let pelvisT = false, dur = 0;
    for (const c of a.channels) {
      const node = j.nodes[c.target.node].name, p = c.target.path;
      if (p === 'scale') f(`${a.name}: scale track on ${node}`);
      else if (p === 'translation' && node !== 'Bip01 Pelvis') f(`${a.name}: translation on ${node}`);
      else if (p === 'rotation' && !BODY.includes(node)) f(`${a.name}: rotation on non-body bone ${node}`);
      else if (p === 'weights') f(`${a.name}: morph weights`);
      if (p === 'rotation') rot.add(node);
      const s = a.samplers[c.sampler];
      dur = Math.max(dur, j.accessors[s.input].max?.[0] ?? 0);
      if (p === 'translation' && node === 'Bip01 Pelvis') {
        pelvisT = true;
        const { data } = accessor(g, s.output);
        let ymin = Infinity, ymax = -Infinity;
        for (let i = 1; i < data.length; i += 3) { ymin = Math.min(ymin, data[i]); ymax = Math.max(ymax, data[i]); }
        if (!(ymin > 0.2 && ymax < 1.4)) f(`${a.name}: pelvis height ${ymin.toFixed(3)}..${ymax.toFixed(3)} (metres expected)`);
      }
    }
    // every channel spans the whole clip; looping clips end exactly on their first key (int16 quaternions: 2 steps of slack)
    for (const c of a.channels) {
      const s = a.samplers[c.sampler];
      const tmax = j.accessors[s.input].max?.[0] ?? 0;
      if (Math.abs(tmax - dur) > 1e-3) { f(`${a.name}: channel on ${j.nodes[c.target.node].name} ends at ${tmax.toFixed(3)} s, clip at ${dur.toFixed(3)} s`); break; }
      if (loops.has(a.name)) {
        const { data, n } = accessor(g, s.output);
        const acc = j.accessors[s.output];
        const tol = acc.normalized ? 2.5 : 1e-4 * (acc.componentType === 5126 ? 1 : 0) + 1e-4;
        const first = data.slice(0, n), last = data.slice(data.length - n);
        // q and -q are the same rotation
        const same = (sign) => first.every((v, i) => Math.abs(v - sign * last[i]) <= tol);
        if (!same(1) && !(c.target.path === 'rotation' && same(-1))) { f(`${a.name}: loop not closed on ${j.nodes[c.target.node].name} ${c.target.path}`); break; }
      }
    }
    const notDriven = BODY.filter((b) => !rot.has(b));
    if (notDriven.length) f(`${a.name}: body bones without rotation track: ${notDriven.slice(0, 4).join(', ')}`);
    if (!pelvisT) f(`${a.name}: no pelvis translation`);
    if (dur > 10.05) f(`${a.name}: ${dur.toFixed(2)} s > 10 s`);
    out.push({ clip: a.name, dur: +dur.toFixed(3), channels: a.channels.length });
  }
  return { file: name, bytes: g.size, clips: out };
}

export function checkHands(file, fail) {
  const g = readGlb(file), j = g.json, name = path.basename(file);
  const f = (m) => fail(`${name}: ${m}`);
  const roots = j.scenes[j.scene || 0].nodes;
  if (roots.length !== 1 || !isIdentity(j.nodes[roots[0]])) f('root node must be a single identity node');
  if (j.animations?.length) f('hands must not contain animations');
  const joints = (j.skins?.[0]?.joints || []).map((i) => j.nodes[i].name);
  for (const s of ['L', 'R']) for (const b of ['UpperArm', 'Forearm', 'Hand', 'Finger0', 'Finger1', 'Finger2', 'Finger3', 'Finger4'])
    if (!joints.includes(`Bip01 ${s} ${b}`)) f(`missing joint Bip01 ${s} ${b}`);
  for (const jn of joints) if (!BONES.includes(jn)) f(`unknown joint ${jn}`);
  for (const p of j.meshes?.[0]?.primitives || []) for (const k of Object.keys(p.attributes)) if (!ALLOWED_ATTR.has(k)) f(`attribute ${k}`);
  if (g.size > BUDGET.hands) f(`${g.size} bytes > ${BUDGET.hands}`);
  return { file: name, bytes: g.size, joints: joints.length };
}

export function checkAll(dir = DIR) {
  const errors = [];
  const fail = (m) => errors.push(m);
  const mpath = path.join(dir, 'people', 'manifest.json');
  const res = { avatars: [], libs: [], hands: null };
  if (!fs.existsSync(mpath)) { fail('people/manifest.json missing'); return { errors, res }; }
  const man = JSON.parse(fs.readFileSync(mpath, 'utf8'));
  if (man.version !== 1) fail('manifest.version must be 1');
  if (!fs.existsSync(path.join(dir, 'LICENSE-rocketbox.txt'))) fail('LICENSE-rocketbox.txt missing');
  const ids = new Set();
  for (const av of man.avatars || []) {
    for (const k of ['id', 'src', 'sex', 'age', 'height', 'hip', 'roles', 'looks', 'skin', 'files', 'tris', 'bytes'])
      if (av[k] === undefined) fail(`avatar ${av.id}: field ${k} missing`);
    if (ids.has(av.id)) fail(`avatar id ${av.id} twice`);
    ids.add(av.id);
    if (!['m', 'f'].includes(av.sex)) fail(`avatar ${av.id}: sex ${av.sex}`);
    if (!['adult', 'elder', 'child'].includes(av.age)) fail(`avatar ${av.id}: age ${av.age}`);
    for (const tier of ['hi', 'lo']) {
      const file = path.join(dir, av.files?.[tier] || '');
      if (!av.files?.[tier] || !fs.existsSync(file)) { fail(`avatar ${av.id}: ${tier} file missing`); continue; }
      const r = checkAvatar(file, tier, av, fail);
      if (Math.abs(r.height - av.height) > (tier === 'hi' ? 0.005 : 0.03)) fail(`avatar ${av.id}: manifest height ${av.height} != ${tier} file ${r.height}`);
      res.avatars.push(r);
    }
  }
  const libBytes = [];
  for (const [lib, bySex] of Object.entries(man.libs || {})) {
    const want = Object.entries(man.clips || {}).filter(([, c]) => c.lib === lib).map(([n]) => n);
    for (const sex of ['m', 'f']) {
      const file = path.join(dir, bySex[sex] || '');
      if (!bySex[sex] || !fs.existsSync(file)) { fail(`library ${lib}/${sex} missing`); continue; }
      const wantSex = want.filter((n) => man.clips[n].src?.[sex]);
      const loops = new Set(Object.entries(man.clips || {}).filter(([, c]) => c.loop).map(([n]) => n));
      const r = checkLibrary(file, wantSex, fail, loops);
      res.libs.push({ lib, sex, ...r });
      libBytes.push(r.bytes);
    }
  }
  for (const [n, c] of Object.entries(man.clips || {})) {
    if (!man.libs?.[c.lib]) fail(`clip ${n}: library ${c.lib} not declared`);
    for (const k of ['lib', 'loop', 'dur', 'src']) if (c[k] === undefined) fail(`clip ${n}: field ${k} missing`);
    if (c.speed !== undefined && !(c.speed > 0.3 && c.speed < 8)) fail(`clip ${n}: speed ${c.speed} m/s implausible`);
  }
  const total = libBytes.reduce((a, b) => a + b, 0);
  if (total > BUDGET.libs) fail(`animation libraries ${total} bytes > ${BUDGET.libs}`);
  res.libTotal = total;
  if (man.hands) {
    const file = path.join(dir, man.hands);
    if (!fs.existsSync(file)) fail('hands.glb missing'); else res.hands = checkHands(file, fail);
  }
  return { errors, res, manifest: man };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { errors, res } = checkAll();
  if (AS_JSON) console.log(JSON.stringify({ errors, ...res }, null, 1));
  else {
    for (const a of res.avatars) console.log(`avatar  ${a.file.padEnd(28)} ${a.tier}  ${String(a.bytes).padStart(8)} B  ${String(a.tris).padStart(5)} tris  ${a.height} m`);
    for (const l of res.libs) console.log(`library ${l.file.padEnd(28)} ${String(l.bytes).padStart(8)} B  ${l.clips.length} clips`);
    if (res.hands) console.log(`hands   ${res.hands.file.padEnd(28)} ${String(res.hands.bytes).padStart(8)} B  ${res.hands.joints} joints`);
    console.log(`libraries total ${res.libTotal} B (budget ${BUDGET.libs})`);
    for (const e of errors) console.log('FAIL', e);
    console.log(errors.length ? `${errors.length} check(s) failed` : 'all contract checks passed');
  }
  process.exit(errors.length ? 1 : 0);
}
