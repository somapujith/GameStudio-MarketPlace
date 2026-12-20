import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { instantiateModel, loadModel } from './glb.js';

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
