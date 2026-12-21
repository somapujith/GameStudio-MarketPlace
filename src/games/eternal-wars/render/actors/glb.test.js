import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { instantiateModel, loadModel, prepareModel } from './glb.js';

function fakeModel() {
  const bone = new THREE.Bone();
  bone.name = 'hips';
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const n = geo.attributes.position.count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  const scene = new THREE.Group();
  scene.add(bone, mesh);
  mesh.bind(new THREE.Skeleton([bone]));
  const track = (name, y) => new THREE.AnimationClip(name, 1, [new THREE.NumberKeyframeTrack('hips.position[y]', [0, 1], [0, y])]);
  return { gltf: { scene, animations: [track('idle', 0.1), track('run', 0.5), track('strike1', 1)] }, SkeletonUtils };
}

describe('clip times', () => {
  it('shifts a times array shared by several tracks only once (glTF channels share one input accessor)', () => {
    const model = fakeModel();
    const times = new Float32Array([0.25, 0.5, 0.75]); // keys start at the first baked frame, not 0
    const clip = new THREE.AnimationClip('run', -1, [
      new THREE.NumberKeyframeTrack('hips.position[x]', times, [0, 1, 0]),
      new THREE.NumberKeyframeTrack('hips.position[z]', times, [0, -1, 0]),
      new THREE.NumberKeyframeTrack('hips.position[y]', times, [0, 2, 0]),
    ]);
    for (const tr of clip.tracks) tr.times = times; // as GLTFLoader leaves them: one array
    model.gltf.animations = [clip];
    prepareModel(model);
    expect([...clip.tracks[0].times]).toEqual([0, 0.25, 0.5]);
    expect(clip.duration).toBeCloseTo(0.5, 6);
  });
});

describe('shipped models', () => {
  it('none uses meshopt compression (the site CSP refuses its WebAssembly; scripts/ew/models/unmeshopt.mjs undoes it)', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const root = path.resolve(__dirname, '../../../../../public/models/eternal-wars');
    const files = [];
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.glb') && files.push(path.join(d, e.name))));
    walk(root);
    expect(files.length).toBeGreaterThan(10);
    const bad = files.filter((f) => {
      const b = fs.readFileSync(f);
      return b.subarray(20, 20 + b.readUInt32LE(12)).toString().includes('EXT_meshopt_compression');
    });
    expect(bad.map((f) => path.basename(f))).toEqual([]);
  });
});

describe('the 3D model swap', () => {
  it('clones the skinned model per actor and cross-fades clips chosen from the sim state', () => {
    const model = fakeModel();
    const a = instantiateModel(model);
    const b = instantiateModel(model);
    expect(a.root).not.toBe(b.root);
    let skinned = 0;
    a.root.traverse((o) => o.isSkinnedMesh && skinned++);
    expect(skinned).toBe(1);
    a.play('idle');
    a.update(0.5);
    a.play('run');
    a.update(0.05);
    a.update(0.5);
    const hips = a.root.getObjectByName('hips');
    expect(hips.position.y).toBeGreaterThan(0.1); // the run clip has taken over
    // a strike falls back to strike1; an unknown clip to idle; neither throws
    a.play('strike3', 'strike3:1');
    a.update(0.2);
    a.play('windup');
    a.update(0.2);
    a.dispose();
  });
  it('prepares a model: clips start at 0, constant bone tracks go, quantised positions return to metres, hand sockets', () => {
    // a two-bone arm: fArmR at the shoulder line, handR 0.26 m below it; positions stored quantised (x 0.5 m, as int16 normalised)
    const root = new THREE.Bone();
    root.name = 'root';
    const hips = new THREE.Bone();
    hips.name = 'hips';
    hips.position.set(0, 0.98, 0);
    const fore = new THREE.Bone();
    fore.name = 'fArmR';
    fore.position.set(-0.3, 0.3, 0);
    const hand = new THREE.Bone();
    hand.name = 'handR';
    hand.position.set(0, -0.26, 0);
    root.add(hips);
    hips.add(fore);
    fore.add(hand);
    const geo = new THREE.BufferGeometry();
    const q = new Int16Array([0, 0, 0, 32767, 32767, 0, 0, 32767, 32767]);
    geo.setAttribute('position', new THREE.BufferAttribute(q, 3, true));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
    const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
    const scene = new THREE.Group();
    scene.add(root, mesh);
    scene.updateMatrixWorld(true);
    const bones = [root, hips, fore, hand];
    // the quantiser folds its dequantisation D (scale 0.5) into every inverse bind matrix
    const D = new THREE.Matrix4().makeScale(0.5, 0.5, 0.5);
    const inverses = bones.map((b) => b.matrixWorld.clone().invert().multiply(D));
    mesh.bind(new THREE.Skeleton(bones, inverses), new THREE.Matrix4());
    const track = (name, times, values) => new THREE.NumberKeyframeTrack(name, times, values);
    const clip = new THREE.AnimationClip('idle', -1, [
      new THREE.VectorKeyframeTrack('root.position', [1 / 60, 0.5], [0, 0, 0, 0, 0.1, 0]),
      new THREE.VectorKeyframeTrack('hips.position', [1 / 60, 0.5], [0, 0.98, 0, 0, 0.98, 0]),
      track('hips.quaternion[x]', [1 / 60, 0.5], [0, 0.1]),
    ]);
    const model = prepareModel({ gltf: { scene, animations: [clip] }, SkeletonUtils, kind: 'test' });
    expect(clip.tracks.map((t) => t.name)).toEqual(['root.position', 'hips.quaternion[x]']);
    expect(clip.tracks[0].times[0]).toBe(0);
    expect(clip.duration).toBeCloseTo(0.5 - 1 / 60, 5);
    const pos = geo.attributes.position;
    expect(pos.array).toBeInstanceOf(Float32Array);
    expect(pos.getX(1)).toBeCloseTo(0.5, 3); // metres now
    // the skin still puts the vertex where it was: boneMatrix . position = D . quantised
    const skinned = new THREE.Vector3(pos.getX(1), pos.getY(1), pos.getZ(1)).applyMatrix4(new THREE.Matrix4().multiplyMatrices(root.matrixWorld, mesh.skeleton.boneInverses[0]));
    expect(skinned.x).toBeCloseTo(0.5, 3);
    expect(model.k).toBeCloseTo(1, 5);
    // the stand-in's hand frame: the arm hangs straight down here, so the socket is the identity turned and 7 cm down the hand
    const s = model.sockets.handR;
    expect(s.quaternion.angleTo(new THREE.Quaternion())).toBeCloseTo(0, 4);
    expect(s.position.y).toBeCloseTo(-0.07, 4);
  });
  it('a missing model resolves to null (the stand-in stays)', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: false, headers: { get: () => '' } });
    try {
      expect(await loadModel('no-such-kind')).toBe(null);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
  it('an SPA fallback page (HTML) is not mistaken for a model', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: true, headers: { get: () => 'text/html; charset=utf-8' }, arrayBuffer: async () => new ArrayBuffer(64) });
    try {
      expect(await loadModel('html-fallback-kind')).toBe(null);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
