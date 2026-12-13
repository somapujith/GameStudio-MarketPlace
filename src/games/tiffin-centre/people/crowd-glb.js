// A small glTF 2.0 binary (GLB) reader for the street crowd's vertex-animation bake (crowd-bake.js). No three.js, no DOM, no promises: it runs
// in vitest and in the browser, and costs a JSON.parse plus typed-array views (GLTFLoader builds a whole scene graph, materials, textures and
// keyframe tracks in one synchronous chunk: a 40-200 ms task on a slow laptop, which the 30 fps floor cannot afford after the reveal).
//
//   const g = readGlb(arrayBuffer)
//   g.json                       the glTF JSON
//   g.accessor(i)                -> { array, itemSize, count }  (floats for float / normalized accessors, ints for JOINTS and indices)
//   g.nodeByName(name)           -> node index (names as written in the file, e.g. 'Bip01 Pelvis')
//   g.skinnedMesh()              -> { node, skin, primitives: [{ position, normal, uv, joints, weights, index, material }] } (the first skinned mesh)
//   g.image(i)                   -> { bytes: Uint8Array, mimeType }
//   g.textureImage(textureIndex) -> image index (EXT_texture_webp / KHR_texture_basisu sources included)
//   g.clips()                    -> [{ name, duration, channels: [{ node, path, times, values, interp }] }]
//   g.clipNames() / g.clip(k)    -> the names only / one clip, read on first use and cached
//
// Not supported (throws a plain error, the crowd then keeps the old walkers): sparse accessors, Draco, meshopt-compressed buffer views.
const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NORM_DIV = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
export const ITEM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

export function readGlb(buffer) {
  const ab = buffer instanceof ArrayBuffer ? buffer : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const dv = new DataView(ab);
  if (ab.byteLength < 20 || dv.getUint32(0, true) !== GLB_MAGIC) throw new Error('crowd-glb: not a GLB');
  let off = 12;
  let json = null;
  let bin = null;
  while (off + 8 <= ab.byteLength) {
    const len = dv.getUint32(off, true);
    const type = dv.getUint32(off + 4, true);
    if (type === CHUNK_JSON) json = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, off + 8, len)));
    else if (type === CHUNK_BIN) bin = new Uint8Array(ab, off + 8, len);
    off += 8 + len;
  }
  if (!json) throw new Error('crowd-glb: no JSON chunk');
  const used = json.extensionsRequired || [];
  for (const e of used) if (/draco|meshopt/i.test(e)) throw new Error(`crowd-glb: ${e} is not supported`);
  const cache = new Map();

  function view(bvIndex) {
    const bv = json.bufferViews[bvIndex];
    if ((bv.buffer || 0) !== 0 || !bin) throw new Error('crowd-glb: external buffers are not supported');
    return { bytes: bin, offset: bv.byteOffset || 0, length: bv.byteLength, stride: bv.byteStride || 0 };
  }

  function accessor(i) {
    if (cache.has(i)) return cache.get(i);
    const a = json.accessors[i];
    if (a.sparse) throw new Error('crowd-glb: sparse accessors are not supported');
    const C = COMP[a.componentType];
    const itemSize = ITEM[a.type];
    const n = a.count * itemSize;
    let array;
    if (a.bufferView === undefined) array = new C(n);
    else {
      const v = view(a.bufferView);
      const elem = C.BYTES_PER_ELEMENT;
      const start = v.bytes.byteOffset + v.offset + (a.byteOffset || 0);
      const packed = !v.stride || v.stride === itemSize * elem;
      if (packed && start % elem === 0) array = new C(v.bytes.buffer, start, n);
      else {
        // interleaved or unaligned: copy item by item
        array = new C(n);
        const src = new DataView(v.bytes.buffer);
        const stride = v.stride || itemSize * elem;
        const get = { 1: (o) => src.getInt8(o), 2: null, 4: null }[elem];
        for (let k = 0; k < a.count; k++) {
          for (let c = 0; c < itemSize; c++) {
            const o = start + k * stride + c * elem;
            array[k * itemSize + c] =
              C === Float32Array ? src.getFloat32(o, true) : C === Uint32Array ? src.getUint32(o, true) : C === Uint16Array ? src.getUint16(o, true) : C === Int16Array ? src.getInt16(o, true) : C === Uint8Array ? src.getUint8(o) : get(o);
          }
        }
      }
    }
    if (a.normalized && C !== Float32Array) {
      const f = new Float32Array(n);
      const d = NORM_DIV[a.componentType];
      for (let k = 0; k < n; k++) f[k] = Math.max(array[k] / d, -1);
      array = f;
    }
    const out = { array, itemSize, count: a.count, componentType: a.componentType };
    cache.set(i, out);
    return out;
  }

  const floats = (i) => {
    const a = accessor(i);
    if (a.array instanceof Float32Array) return a;
    // a non-normalized integer attribute (quantized positions without the normalized flag): plain values, scaled by the node transform
    const f = Float32Array.from(a.array);
    return { ...a, array: f };
  };

  function nodeByName(name) {
    const nodes = json.nodes || [];
    for (let i = 0; i < nodes.length; i++) if (nodes[i].name === name) return i;
    return -1;
  }

  function skinnedMesh() {
    const nodes = json.nodes || [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.mesh === undefined || n.skin === undefined) continue;
      const mesh = json.meshes[n.mesh];
      const primitives = mesh.primitives.map((p) => {
        const at = p.attributes;
        if (at.POSITION === undefined || at.JOINTS_0 === undefined || at.WEIGHTS_0 === undefined) throw new Error('crowd-glb: a skinned primitive without POSITION / JOINTS_0 / WEIGHTS_0');
        if (p.mode !== undefined && p.mode !== 4) throw new Error('crowd-glb: only triangle lists are supported');
        return {
          position: floats(at.POSITION),
          normal: at.NORMAL !== undefined ? floats(at.NORMAL) : null,
          uv: at.TEXCOORD_0 !== undefined ? floats(at.TEXCOORD_0) : null,
          joints: accessor(at.JOINTS_0),
          weights: floats(at.WEIGHTS_0),
          index: p.indices !== undefined ? accessor(p.indices) : null,
          material: p.material ?? -1,
        };
      });
      return { node: i, skin: n.skin, primitives };
    }
    return null;
  }

  function textureImage(t) {
    const tex = json.textures?.[t];
    if (!tex) return -1;
    const ext = tex.extensions || {};
    if (ext.EXT_texture_webp) return ext.EXT_texture_webp.source;
    if (ext.EXT_texture_avif) return ext.EXT_texture_avif.source;
    return tex.source ?? -1;
  }

  function image(i) {
    const im = json.images?.[i];
    if (!im || im.bufferView === undefined) return null;
    const v = view(im.bufferView);
    return { bytes: new Uint8Array(v.bytes.buffer, v.bytes.byteOffset + v.offset, v.length), mimeType: im.mimeType || 'image/jpeg' };
  }

  const clipCache = new Map();
  /** Names of the animations (cheap: no channel is read). */
  function clipNames() {
    return (json.animations || []).map((a, k) => a.name || `clip${k}`);
  }
  /** One animation, read on first use and cached (a library holds 25+ clips; the crowd needs a few). */
  function clip(k) {
    if (clipCache.has(k)) return clipCache.get(k);
    const c = readClip(json.animations[k], k);
    clipCache.set(k, c);
    return c;
  }
  function clips() {
    return (json.animations || []).map((_, k) => clip(k));
  }
  function readClip(a, k) {
    {
      let duration = 0;
      const channels = [];
      for (const ch of a.channels) {
        const s = a.samplers[ch.sampler];
        const path = ch.target.path;
        if (ch.target.node === undefined || (path !== 'translation' && path !== 'rotation' && path !== 'scale')) continue;
        const times = floats(s.input).array;
        const values = floats(s.output).array;
        const interp = s.interpolation || 'LINEAR';
        if (interp === 'CUBICSPLINE') throw new Error('crowd-glb: CUBICSPLINE animation is not supported');
        duration = Math.max(duration, times[times.length - 1] || 0);
        channels.push({ node: ch.target.node, path, times, values, interp });
      }
      return { name: a.name || `clip${k}`, duration, channels };
    }
  }

  return { json, bin, accessor, nodeByName, skinnedMesh, image, textureImage, clips, clip, clipNames };
}

/** Build a GLB file from a glTF JSON object and one binary buffer (tests and tools). */
export function writeGlb(json, binBytes) {
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = (enc.length + 3) & ~3;
  const binLen = (binBytes.length + 3) & ~3;
  const total = 12 + 8 + jsonLen + (binBytes.length ? 8 + binLen : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, GLB_MAGIC, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, CHUNK_JSON, true);
  out.set(enc, 20);
  for (let i = enc.length; i < jsonLen; i++) out[20 + i] = 0x20;
  if (binBytes.length) {
    const o = 20 + jsonLen;
    dv.setUint32(o, binLen, true);
    dv.setUint32(o + 4, CHUNK_BIN, true);
    out.set(binBytes, o + 8);
  }
  return out.buffer;
}
