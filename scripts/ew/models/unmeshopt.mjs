// Undo EXT_meshopt_compression in GLB files, in place and losslessly: every compressed buffer view is decoded (three's MeshoptDecoder, the
// same decoder the browser would run) into a plain buffer, the fallback buffer is dropped and the extension is removed. The quantised
// attributes (KHR_mesh_quantization) stay quantised: three reads them natively, without WebAssembly.
// Why: the hub's CSP (public/_headers: script-src without 'wasm-unsafe-eval') refuses the meshopt decoder's WebAssembly in production, so a
// meshopt GLB silently falls back to the stand-in (docs/people/runtime.md "CSP" made the same call for Tiffin Centre).
//   node scripts/ew/models/unmeshopt.mjs <file.glb> [more.glb ...]      (prints old -> new sizes; files without the extension are left alone)
import fs from 'node:fs';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const EXT = 'EXT_meshopt_compression';
const pad4 = (n) => (n + 3) & ~3;

/** Decode one GLB's bytes; returns the new bytes, or null when the file does not use meshopt. Pure of the file system. */
export async function unmeshoptGlb(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB');
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen)));
  if (!(json.extensionsUsed || []).includes(EXT)) return null;
  const binStart = 20 + jsonLen + 8;
  const bin = bytes.subarray(binStart, binStart + dv.getUint32(20 + jsonLen, true));
  await MeshoptDecoder.ready;
  const parts = [];
  let offset = 0;
  const views = json.bufferViews.map((bv) => {
    const e = bv.extensions?.[EXT];
    let data;
    if (e) {
      if (e.buffer !== 0) throw new Error(`compressed view in buffer ${e.buffer}: only the GLB's own buffer is supported`);
      const src = bin.subarray(e.byteOffset || 0, (e.byteOffset || 0) + e.byteLength);
      data = new Uint8Array(e.count * e.byteStride);
      MeshoptDecoder.decodeGltfBuffer(data, e.count, e.byteStride, src, e.mode, e.filter || 'NONE');
    } else {
      if (bv.buffer !== 0) throw new Error(`view in buffer ${bv.buffer} without ${EXT}`);
      data = bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
    }
    const out = { buffer: 0, byteOffset: offset, byteLength: data.byteLength };
    if (bv.byteStride) out.byteStride = bv.byteStride;
    if (bv.target) out.target = bv.target;
    if (bv.name) out.name = bv.name;
    parts.push([offset, data]);
    offset = pad4(offset + data.byteLength);
    return out;
  });
  const newBin = new Uint8Array(offset);
  for (const [o, d] of parts) newBin.set(d, o);
  json.bufferViews = views;
  json.buffers = [{ byteLength: newBin.byteLength }];
  json.extensionsUsed = json.extensionsUsed.filter((x) => x !== EXT);
  if (json.extensionsRequired) json.extensionsRequired = json.extensionsRequired.filter((x) => x !== EXT);
  if (!json.extensionsRequired?.length) delete json.extensionsRequired;
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonPadded = pad4(jsonBytes.byteLength);
  const total = 12 + 8 + jsonPadded + 8 + newBin.byteLength;
  const out = new Uint8Array(total);
  const o = new DataView(out.buffer);
  o.setUint32(0, 0x46546c67, true);
  o.setUint32(4, 2, true);
  o.setUint32(8, total, true);
  o.setUint32(12, jsonPadded, true);
  o.setUint32(16, 0x4e4f534a, true); // JSON
  out.set(jsonBytes, 20);
  out.fill(0x20, 20 + jsonBytes.byteLength, 20 + jsonPadded);
  o.setUint32(20 + jsonPadded, newBin.byteLength, true);
  o.setUint32(24 + jsonPadded, 0x004e4942, true); // BIN
  out.set(newBin, 28 + jsonPadded);
  return out;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  for (const file of process.argv.slice(2)) {
    const before = fs.readFileSync(file);
    const after = await unmeshoptGlb(new Uint8Array(before.buffer, before.byteOffset, before.byteLength));
    if (!after) {
      console.log(`${file}: no ${EXT}, unchanged`);
      continue;
    }
    fs.writeFileSync(file, after);
    console.log(`${file}: ${(before.byteLength / 1024).toFixed(0)} KB -> ${(after.byteLength / 1024).toFixed(0)} KB`);
  }
}
