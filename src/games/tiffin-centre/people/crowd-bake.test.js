import { describe, expect, it } from 'vitest';
import { readGlb, writeGlb } from './crowd-glb.js';
import { bindClip, centroid, createRig, footSides, jointMatrices, maskOf, measureStride, samplePose, skinFrame, soleVertices } from './crowd-bake.js';
import { octUnpack } from './crowd-vat.js';

// A tiny skinned GLB: an armature node 'rig' with the joints 'Bip01 Pelvis' (1 m up) and 'Bip01 Spine' (0.5 m above it), a 3-vertex mesh
// (one vertex on the pelvis, one 0.5 m above the spine joint, one beside the pelvis) and two clips:
//   walk: the pelvis travels 1 m along +z in 1 s (root motion), the spine turns 90 degrees about Z
//   lean: the spine turns 90 degrees about X (to test layer masks)
function makeGlb({ pelvisY = 1, alphaPrim = false } = {}) {
  const parts = [];
  let off = 0;
  const views = [];
  const accessors = [];
  const add = (arr, type, componentType, extra = {}) => {
    const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (off % 4)) % 4;
    if (pad) {
      parts.push(new Uint8Array(pad));
      off += pad;
    }
    views.push({ buffer: 0, byteOffset: off, byteLength: bytes.length });
    parts.push(bytes);
    off += bytes.length;
    const count = arr.length / { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    accessors.push({ bufferView: views.length - 1, componentType, count, type, ...extra });
    return accessors.length - 1;
  };
  const F = 5126;
  const pos = add(new Float32Array([0, pelvisY, 0, 0, pelvisY + 1, 0, 0.1, pelvisY, 0]), 'VEC3', F);
  const nrm = add(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 'VEC3', F);
  const uv = add(new Float32Array([0, 0, 1, 0, 0, 1]), 'VEC2', F);
  const jnt = add(new Uint8Array([0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]), 'VEC4', 5121);
  const wgt = add(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 'VEC4', F);
  const idx = add(new Uint16Array([0, 1, 2]), 'SCALAR', 5123);
  const ibm = add(
    new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -pelvisY, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -(pelvisY + 0.5), 0, 1]),
    'MAT4',
    F,
  );
  const s45 = Math.SQRT1_2;
  const tIn = add(new Float32Array([0, 1]), 'SCALAR', F, { min: [0], max: [1] });
  const tOut = add(new Float32Array([0, pelvisY, 0, 0, pelvisY, 1]), 'VEC3', F);
  const rOut = add(new Float32Array([0, 0, 0, 1, 0, 0, s45, s45]), 'VEC4', F);
  const lOut = add(new Float32Array([s45, 0, 0, s45, s45, 0, 0, s45]), 'VEC4', F);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'rig', children: [1, 3] },
      { name: 'Bip01 Pelvis', translation: [0, pelvisY, 0], children: [2] },
      { name: 'Bip01 Spine', translation: [0, 0.5, 0] },
      { name: 'body', mesh: 0, skin: 0 },
    ],
    skins: [{ joints: [1, 2], inverseBindMatrices: ibm }],
    meshes: [{ primitives: [{ attributes: { POSITION: pos, NORMAL: nrm, TEXCOORD_0: uv, JOINTS_0: jnt, WEIGHTS_0: wgt }, indices: idx, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
    textures: [{ source: 0 }],
    images: [{ bufferView: 0, mimeType: 'image/jpeg' }],
    animations: [
      {
        name: 'walk',
        samplers: [{ input: tIn, output: tOut }, { input: tIn, output: rOut }],
        channels: [{ sampler: 0, target: { node: 1, path: 'translation' } }, { sampler: 1, target: { node: 2, path: 'rotation' } }],
      },
      { name: 'lean', samplers: [{ input: tIn, output: lOut }], channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }] },
    ],
    buffers: [{ byteLength: 0 }],
    bufferViews: views,
    accessors,
  };
  const bin = new Uint8Array(off);
  let o = 0;
  for (const p of parts) {
    bin.set(p, o);
    o += p.length;
  }
  json.buffers[0].byteLength = bin.length;
  if (alphaPrim) {
    // a second, alpha-tested primitive (lashes / hair cards) on the same vertices
    json.meshes[0].primitives.push({ ...json.meshes[0].primitives[0], material: 1 });
    json.materials.push({ alphaMode: 'MASK', alphaCutoff: 0.5 });
  }
  return writeGlb(json, bin);
}

const pose = (rig, clip, time, extra = []) => {
  const local = new Float32Array(rig.nodes.length * 10);
  samplePose(rig, [{ clip, time, mask: null, weight: 1 }, ...extra], local);
  const J = jointMatrices(rig, local);
  const out = new Float32Array(rig.V * 4);
  skinFrame(rig, J, out, 0);
  return out;
};

describe('crowd-glb: the small GLB reader', () => {
  it('reads accessors, the skinned mesh, images and clips', () => {
    const g = readGlb(makeGlb());
    expect(g.json.nodes).toHaveLength(4);
    expect(g.nodeByName('Bip01 Spine')).toBe(2);
    const sm = g.skinnedMesh();
    expect(sm.primitives).toHaveLength(1);
    expect(sm.primitives[0].position.count).toBe(3);
    expect(Array.from(sm.primitives[0].joints.array.slice(4, 8))).toEqual([1, 0, 0, 0]);
    expect(g.textureImage(0)).toBe(0);
    expect(g.image(0).mimeType).toBe('image/jpeg');
    const clips = g.clips();
    expect(clips.map((c) => c.name)).toEqual(['walk', 'lean']);
    expect(clips[0].duration).toBe(1);
    expect(clips[0].channels.map((c) => c.path)).toEqual(['translation', 'rotation']);
  });

  it('reads clip names without their channels, and each clip once (a library holds 25+, the crowd needs a few)', () => {
    const g = readGlb(makeGlb());
    expect(g.clipNames()).toEqual(['walk', 'lean']);
    const a = g.clip(1);
    expect(a.name).toBe('lean');
    expect(g.clip(1)).toBe(a);
    expect(g.clips()[1]).toBe(a);
  });

  it('refuses what it cannot read with a plain error', () => {
    expect(() => readGlb(new ArrayBuffer(8))).toThrow(/not a GLB/);
    const json = { asset: { version: '2.0' }, extensionsRequired: ['KHR_draco_mesh_compression'] };
    expect(() => readGlb(writeGlb(json, new Uint8Array(0)))).toThrow(/draco/i);
  });
});

describe('crowd-bake: pose, skin, root motion', () => {
  const g = readGlb(makeGlb());
  const rig = createRig(g);

  it('builds the rig: joints, parents first, merged mesh', () => {
    expect(rig.V).toBe(3);
    expect(rig.joints).toEqual([1, 2]);
    expect(rig.order.indexOf(0)).toBeLessThan(rig.order.indexOf(1));
    expect(rig.order.indexOf(1)).toBeLessThan(rig.order.indexOf(2));
    expect(rig.prims).toEqual([{ firstVertex: 0, vertexCount: 3, firstIndex: 0, indexCount: 3, material: 0 }]);
  });

  it('leaves an alpha-tested primitive out (the crowd draws opaque, with early depth rejection)', () => {
    const g2 = readGlb(makeGlb({ alphaPrim: true }));
    expect(createRig(g2).prims).toHaveLength(1);
    expect(createRig(g2).V).toBe(3);
    expect(createRig(g2, { dropAlpha: false }).prims).toHaveLength(2);
  });

  it('skins the bind pose back onto the mesh, and a 90 degree spine turn moves the vertex above it', () => {
    const walk = bindClip(rig, g, 0, { inPlace: false });
    const f0 = pose(rig, walk, 0);
    expect(Array.from(f0.slice(4, 7))).toEqual([expect.closeTo(0, 5), expect.closeTo(2, 5), expect.closeTo(0, 5)]);
    const f1 = pose(rig, walk, 1);
    // spine joint at (0, 1.5, 1) after the root moved 1 m; the vertex 0.5 m above it turned 90 degrees about Z -> 0.5 m along -x
    expect(f1[4]).toBeCloseTo(-0.5, 5);
    expect(f1[5]).toBeCloseTo(1.5, 5);
    expect(f1[6]).toBeCloseTo(1, 5);
    const n = octUnpack(f1[7]);
    expect(n[0]).toBeCloseTo(-1, 2);
    const fh = pose(rig, walk, 0.5);
    expect(fh[4]).toBeCloseTo(-0.5 * Math.SQRT1_2, 4);
    expect(fh[5]).toBeCloseTo(1.5 + 0.5 * Math.SQRT1_2, 4);
  });

  it('in place: the root travel is removed and reported as the ground speed and direction', () => {
    const walk = bindClip(rig, g, 0, { inPlace: true });
    expect(walk.speed).toBeCloseTo(1, 5);
    expect(walk.dir[2]).toBeCloseTo(1, 5);
    const a = pose(rig, walk, 0);
    const b = pose(rig, walk, 1);
    expect(b[0]).toBeCloseTo(a[0], 5);
    expect(b[2]).toBeCloseTo(a[2], 5); // the pelvis vertex stayed where it was
  });

  it('scales the root translation for an avatar with a shorter (or longer) rest offset than the library', () => {
    const child = createRig(readGlb(makeGlb({ pelvisY: 0.6 })));
    const walk = bindClip(child, g, 0, { inPlace: false });
    const f = pose(child, walk, 1);
    expect(f[1]).toBeCloseTo(0.6, 5); // the pelvis stays at the child's height
    expect(f[2]).toBeCloseTo(0.6, 5); // and travels 0.6 m, not 1 m
  });

  it('layers: masked bones take the layer clip, the rest keep the base; weight 0 changes nothing', () => {
    const walk = bindClip(rig, g, 0, { inPlace: true });
    const lean = bindClip(rig, g, 1);
    const spineOnly = new Set([2]);
    const f = pose(rig, walk, 1, [{ clip: lean, time: 0, mask: spineOnly, weight: 1 }]);
    // the spine now leans 90 degrees about X: the vertex above it points along +z
    expect(f[4]).toBeCloseTo(0, 4);
    expect(f[6] - f[2]).toBeCloseTo(0.5, 4);
    const g0 = pose(rig, walk, 1, [{ clip: lean, time: 0, mask: spineOnly, weight: 0 }]);
    expect(g0[4]).toBeCloseTo(-0.5, 5);
  });

  it('masks by Rocketbox bone names', () => {
    const names = ['Bip01 Pelvis', 'Bip01 Spine', 'Bip01 Neck', 'Bip01 Head', 'Bip01 L Clavicle', 'Bip01 L UpperArm', 'Bip01 R Forearm', 'Bip01 R Hand', 'Bip01 R Finger1', 'Bip01 L Thigh'];
    const fake = { nodes: names.map((name) => ({ name })) };
    const pick = (kind) => [...maskOf(fake, kind)].map((i) => names[i]);
    expect(pick('right')).toEqual(['Bip01 R Forearm', 'Bip01 R Hand', 'Bip01 R Finger1']);
    expect(pick('upper')).toEqual(['Bip01 Neck', 'Bip01 Head', 'Bip01 L Clavicle', 'Bip01 L UpperArm', 'Bip01 R Forearm', 'Bip01 R Hand', 'Bip01 R Finger1']);
    expect(pick('arms')).not.toContain('Bip01 Head');
  });
});

describe('crowd-bake: soles and the planted-foot speed', () => {
  // two feet, 3 sole vertices each: the left foot planted for the first half of the cycle (sliding back at 1.3 m/s in the in-place frame), lifted
  // for the second half; the right foot the other way round
  const frames = 20;
  const dur = 1;
  const V = 6;
  const data = [];
  for (let k = 0; k < frames; k++) {
    const t = k / frames;
    const f = new Float32Array(V * 4);
    for (let v = 0; v < V; v++) {
      const left = v < 3;
      const ph = left ? t : (t + 0.5) % 1;
      const planted = ph < 0.5;
      const z = planted ? 0.33 - 1.3 * ph * dur : -0.32 + 1.3 * (ph - 0.5) * dur;
      f[v * 4] = left ? 0.1 : -0.1;
      f[v * 4 + 1] = planted ? 0 : 0.08 * Math.sin((ph - 0.5) * 2 * Math.PI);
      f[v * 4 + 2] = z + (v % 3) * 0.05;
    }
    data.push(f);
  }
  const sides = ['left', 'left', 'left', 'right', 'right', 'right'];
  it('finds both soles and measures the speed the body must move for them to stay still', () => {
    const soles = soleVertices((k) => data[k], V, frames, sides);
    expect(soles.left).toEqual([0, 1, 2]);
    expect(soles.right).toEqual([3, 4, 5]);
    const m = measureStride((k) => data[k], frames, dur, soles);
    expect(m.speed).toBeCloseTo(1.3, 6);
    expect(m.spread).toBeLessThan(1e-6);
    expect(centroid(data[0], soles.left)[2]).toBeCloseTo(0.38, 6);
  });
  it('assigns foot sides by the heaviest joint', () => {
    const rig = {
      V: 3,
      joints: [0, 1, 2],
      nodes: [{ name: 'Bip01 L Foot' }, { name: 'Bip01 R Toe0' }, { name: 'Bip01 Spine' }],
      jIdx: new Uint16Array([0, 2, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0]),
      jW: new Float32Array([0.7, 0.3, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    };
    expect(footSides(rig)).toEqual(['left', 'right', null]);
  });
});
