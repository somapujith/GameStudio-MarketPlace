// Summarise a GLB without three: meshes (vertices, triangles, attributes), skins, animations (clips, channels, duration), images and
// where the bytes go. node scripts/ew/models/inspect-glb.mjs <file.glb> [...]
import fs from 'node:fs';

const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
for (const file of process.argv.slice(2)) {
  const buf = fs.readFileSync(file);
  const jsonLen = buf.readUInt32LE(12);
  const j = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const acc = (i) => j.accessors[i];
  const bytesOf = (i) => {
    const a = acc(i);
    return a.count * SIZE[a.type] * BYTES[a.componentType];
  };
  const buckets = { geometry: 0, animation: 0, images: 0, skin: 0 };
  console.log(`${file}  ${(buf.length / 1024).toFixed(0)} KiB`);
  for (const m of j.meshes || []) {
    for (const p of m.primitives) {
      const verts = acc(p.attributes.POSITION).count;
      const tris = p.indices != null ? acc(p.indices).count / 3 : verts / 3;
      let b = p.indices != null ? bytesOf(p.indices) : 0;
      for (const k of Object.keys(p.attributes)) b += bytesOf(p.attributes[k]);
      buckets.geometry += b;
      const ext = Object.keys(p.extensions || {});
      console.log(`  mesh ${m.name}: ${verts} verts, ${tris} tris, attrs ${Object.keys(p.attributes).join(' ')} ${ext.join(' ')} material ${j.materials?.[p.material]?.name}`);
    }
  }
  for (const s of j.skins || []) {
    buckets.skin += bytesOf(s.inverseBindMatrices);
    console.log(`  skin: ${s.joints.length} joints: ${s.joints.map((n) => j.nodes[n].name).join(' ')}`);
  }
  for (const a of j.animations || []) {
    let dur = 0;
    let t0 = Infinity;
    const seen = new Set();
    for (const s of a.samplers) {
      const inp = acc(s.input);
      dur = Math.max(dur, inp.max?.[0] ?? 0);
      t0 = Math.min(t0, inp.min?.[0] ?? 0);
      if (!seen.has(s.input)) buckets.animation += bytesOf(s.input);
      seen.add(s.input);
      buckets.animation += bytesOf(s.output);
    }
    const paths = {};
    for (const c of a.channels) paths[c.target.path] = (paths[c.target.path] || 0) + 1;
    console.log(`  clip ${a.name}: ${t0.toFixed(3)}..${dur.toFixed(3)} s, ${a.channels.length} channels ${JSON.stringify(paths)}`);
  }
  for (const im of j.images || []) {
    const bv = j.bufferViews[im.bufferView];
    buckets.images += bv.byteLength;
    console.log(`  image ${im.name} ${im.mimeType} ${(bv.byteLength / 1024).toFixed(0)} KiB`);
  }
  console.log(`  bytes: ${Object.entries(buckets).map(([k, v]) => `${k} ${(v / 1024).toFixed(0)} KiB`).join(', ')}  extensions: ${(j.extensionsUsed || []).join(' ')}`);
}
