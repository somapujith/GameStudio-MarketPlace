// Phase 2: the real (skinned) hands of public/models/tiffin/hands.glb follow the pose the viewmodel computes, exactly, with no CPU skinning;
// the procedural hands stay as the fallback and the motion stays free of teleports.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Quaternion, Vector3, Matrix4 } from 'three';
import { createRealHands, handsRealFor, HANDS_REAL_DEFAULT, preloadRealHands, setRealHandsAsset } from './hands-real.js';
import { buildViewmodel } from './viewmodel.js';
import { disposeModelCache } from './util.js';
import { fullScript, motionMetrics, runScenario } from './viewmodel.motion.harness.js';

let parse;
beforeAll(async () => {
  globalThis.self ??= globalThis; // GLTFLoader reads self.URL for the embedded images (node has no window); the WebP textures fail quietly in node
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const buf = fs.readFileSync('public/models/tiffin/hands.glb');
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  parse = async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      return (await new GLTFLoader().parseAsync(ab, '')).scene;
    } finally {
      err.mockRestore();
    }
  };
});
afterAll(() => {
  setRealHandsAsset(null);
  disposeModelCache();
});

const springs = (c) => [c, c, c, c, c * 0.8, 0.1].map((x) => ({ x, v: 0 }));
const world = (o) => o.getWorldPosition(new Vector3());
const axis = (o, a) => a.clone().applyQuaternion(o.getWorldQuaternion(new Quaternion()));

describe('real hands (hands.glb)', () => {
  it('poses the skinned arm exactly on the viewmodel pose: shoulder, IK elbow, wrist, hand frame', async () => {
    const root = await parse();
    const real = createRealHands(root, { scale: 1.12 });
    expect(real.mesh.isSkinnedMesh).toBe(true);
    expect(real.mesh.skeleton.bones).toHaveLength(36);
    const shoulder = new Vector3(0.224, -0.246, 0.112);
    const wrist = new Vector3(0.12, -0.3, -0.48);
    const hq = new Quaternion().setFromEuler({ x: -0.6, y: 0.3, z: 0.2, order: 'XYZ', isEuler: true });
    for (const side of ['R', 'L']) {
      const sh = side === 'R' ? shoulder : shoulder.clone().setX(-shoulder.x);
      const wr = side === 'R' ? wrist : wrist.clone().setX(-wrist.x);
      real.pose(side, sh, wr, hq, springs(0.3), new Vector3(side === 'R' ? 0.5 : -0.5, -1, 0.35));
      root.updateMatrixWorld(true);
      const S = real.sides[side];
      expect(world(S.upper).distanceTo(sh)).toBeLessThan(1e-5);
      expect(world(S.fore).distanceTo(S.elbow)).toBeLessThan(1e-5);
      expect(world(S.hand).distanceTo(wr)).toBeLessThan(1e-5);
      expect(S.elbow.distanceTo(sh)).toBeCloseTo(S.l1, 5);
      expect(S.elbow.distanceTo(wr)).toBeCloseTo(S.l2, 5);
      // the bones point along their segments, the hand bone's fingers / palm are the viewmodel frame's +y / +z
      expect(axis(S.upper, new Vector3(1, 0, 0)).dot(S.elbow.clone().sub(sh).normalize())).toBeGreaterThan(0.9999);
      expect(axis(S.fore, new Vector3(1, 0, 0)).dot(wr.clone().sub(S.elbow).normalize())).toBeGreaterThan(0.9999);
      expect(axis(S.hand, new Vector3(1, 0, 0)).dot(new Vector3(0, 1, 0).applyQuaternion(hq))).toBeGreaterThan(0.9999);
      expect(axis(S.hand, new Vector3(0, 1, 0)).dot(new Vector3(0, 0, 1).applyQuaternion(hq))).toBeGreaterThan(0.9999);
      // the forearm rolls with the hand: no twist at the wrist (the hand's z and the forearm's z agree in the plane across the forearm)
      const fz = axis(S.fore, new Vector3(0, 0, 1));
      const hz = axis(S.hand, new Vector3(0, 0, 1));
      const fx = axis(S.fore, new Vector3(1, 0, 0));
      expect(fz.dot(hz.clone().addScaledVector(fx, -hz.dot(fx)).normalize())).toBeGreaterThan(0.9999);
    }
  });

  it('curls the fingers towards the palm, the thumb across it; GPU skinning (no vertex is written on the CPU)', async () => {
    const root = await parse();
    const real = createRealHands(root, { scale: 1.12 });
    const pos = real.mesh.geometry.attributes.position;
    const v0 = pos.version;
    const sh = new Vector3(0.224, -0.246, 0.112);
    const wr = new Vector3(0.15, -0.3, -0.45);
    const hq = new Quaternion();
    const tipFor = (c) => {
      real.pose('R', sh, wr, hq, springs(c), new Vector3(0.5, -1, 0.35));
      root.updateMatrixWorld(true);
      const tip = real.sides.R.fingers[0][2].bone; // the index's last joint
      return world(tip).sub(world(real.sides.R.hand));
    };
    const palm = new Vector3(0, 0, 1); // the viewmodel frame's palm normal (hq = identity)
    const open = tipFor(0);
    const fist = tipFor(1);
    expect(fist.dot(palm)).toBeGreaterThan(open.dot(palm) + 0.02); // the finger closes towards the palm
    expect(fist.length()).toBeLessThan(open.length()); // and the fist is shorter than the open hand
    expect(pos.version).toBe(v0);
    for (const o of [real.root, real.mesh]) expect(Number.isFinite(o.matrixWorld.elements[0])).toBe(true);
  });

  it('a rebuild on the SAME cached asset poses exactly like the first build (the rest pose is never taken from the last posed fingers)', async () => {
    const root = await parse(); // one asset, as preloadRealHands caches it for the session
    const sh = new Vector3(0.224, -0.246, 0.112);
    const wr = new Vector3(0.15, -0.3, -0.45);
    const hq = new Quaternion().setFromEuler({ x: -0.4, y: 0.2, z: 0.1, order: 'XYZ', isEuler: true });
    const pole = new Vector3(0.5, -1, 0.35);
    const snapshot = (real) => {
      real.pose('R', sh, wr, hq, springs(0.7), pole);
      root.updateMatrixWorld(true);
      return {
        l: [real.sides.R.l1, real.sides.R.l2],
        fingers: real.sides.R.fingers.flat().map((j) => j.bone.quaternion.toArray()),
        tip: world(real.sides.R.fingers[1][2].bone).toArray(),
      };
    };
    const first = createRealHands(root, { scale: 1.12 });
    const a = snapshot(first);
    // the first viewmodel keeps playing: a fist, a spread, a wrist out of reach (the hand bone's offset is then longer than the forearm's segment)
    first.pose('R', sh, new Vector3(0.6, -0.9, -1.4), hq, springs(1), pole);
    first.pose('L', sh.clone().setX(-sh.x), new Vector3(-0.6, -0.9, -1.4), hq, [1, 1, 1, 1, 1, 0.9].map((x) => ({ x, v: 0 })), pole);
    first.dispose();
    for (let k = 0; k < 2; k++) {
      const again = createRealHands(root, { scale: 1.12 });
      const b = snapshot(again);
      expect(b.l[0]).toBeCloseTo(a.l[0], 9);
      expect(b.l[1]).toBeCloseTo(a.l[1], 9);
      b.fingers.forEach((q, i) => q.forEach((x, c) => expect(x).toBeCloseTo(a.fingers[i][c], 9)));
      b.tip.forEach((x, c) => expect(x).toBeCloseTo(a.tip[c], 9));
      again.pose('R', sh, wr, hq, springs(1), pole); // and leave it posed for the next round
      again.dispose();
    }
  });

  it('the viewmodel shows them when they are loaded, falls back to the procedural hands, and keeps every motion guarantee', async () => {
    const root = await parse();
    setRealHandsAsset(root);
    const vm = buildViewmodel();
    expect(vm.realHands).toEqual({ loaded: true, on: true });
    let procHand = null;
    vm.group.traverse((o) => {
      if (o.name === 'hand-mesh' && o.parent.name === 'hand-R') procHand = o;
    });
    expect(procHand.visible).toBe(false);
    const fr = runScenario(vm, fullScript(), { seed: 4 });
    const m = motionMetrics(fr, { hand: 3.5, tip: 6 });
    expect(m.hand.over).toBe(0);
    expect(m.pops).toBe(0);
    // the skinned hand sits on the viewmodel's hand frame, where the tools are held
    vm.group.updateMatrixWorld(true);
    const handR = vm.group.getObjectByName('hand-R');
    let bone = null;
    vm.group.traverse((o) => {
      if (o.isBone && /R.Hand$/.test(o.name)) bone = o;
    });
    expect(world(bone).distanceTo(world(handR))).toBeLessThan(1e-4);
    // back to the procedural hands (a tier without them) and again
    expect(vm.setRealHands(false)).toBe(false);
    vm.update(1 / 60, 99);
    expect(procHand.visible).toBe(true);
    expect(vm.setRealHands(true)).toBe(true);
    vm.update(1 / 60, 99.02);
    expect(procHand.visible).toBe(false);
    vm.dispose();
    expect(root.parent).toBe(null); // the asset outlives the viewmodel (cached for the session)
    // no asset, or turned off: the procedural hands
    setRealHandsAsset(null);
    const vm2 = buildViewmodel();
    expect(vm2.realHands).toEqual({ loaded: false, on: false });
    expect(vm2.setRealHands(true)).toBe(false);
    vm2.dispose();
    const vm3 = buildViewmodel({ realHands: root, realOn: false });
    expect(vm3.realHands).toEqual({ loaded: true, on: false });
    vm3.dispose();
  });

  it('the quality knob: QUALITY[tier].handsReal wins, the defaults otherwise', () => {
    expect(handsRealFor({ handsReal: false }, 'high')).toBe(false);
    expect(handsRealFor({ handsReal: true }, 'min')).toBe(true);
    expect(handsRealFor({}, 'min')).toBe(HANDS_REAL_DEFAULT.min);
    expect(handsRealFor(null, 'medium')).toBe(true);
    expect(handsRealFor({}, 'unknown')).toBe(true);
    void Matrix4;
  });
});

// production CSP (public/_headers: connect-src without blob:): the embedded WebP textures must not go through fetch(blob:...), or the hands draw plain
// white without their normal map (GLTFLoader swallows the refusal)
describe('real hands: textures under the site CSP', () => {
  it('decodes the embedded textures with createImageBitmap(Blob): colour and normal map present, no fetch of a blob: URL', async () => {
    const buf = fs.readFileSync('public/models/tiffin/hands.glb');
    const urls = [];
    const fetchStub = vi.fn(async (input) => {
      const url = typeof input === 'string' ? input : input.url;
      urls.push(url);
      if (url.startsWith('blob:')) throw new TypeError('Refused to connect: Content Security Policy (connect-src)'); // what the browser does
      return new Response(buf, { status: 200, headers: { 'Content-Type': 'model/gltf-binary' } });
    });
    const blobs = [];
    vi.stubGlobal('fetch', fetchStub);
    vi.stubGlobal('createImageBitmap', async (blob) => {
      blobs.push(blob);
      return { width: 8, height: 8, close() {}, fromBlob: blob instanceof Blob };
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      setRealHandsAsset(null);
      const root = await preloadRealHands('http://test.local/models/tiffin/hands.glb');
      expect(root).toBeTruthy();
      let mesh = null;
      root.traverse((o) => {
        if (o.isSkinnedMesh) mesh = o;
      });
      const m = mesh.material;
      expect(m.map?.image?.fromBlob).toBe(true);
      expect(m.normalMap?.image?.fromBlob).toBe(true);
      expect(blobs.length).toBeGreaterThanOrEqual(2);
      expect(urls.filter((u) => u.startsWith('blob:'))).toEqual([]);
      expect(urls).toEqual(['http://test.local/models/tiffin/hands.glb']);
    } finally {
      setRealHandsAsset(null);
      warn.mockRestore();
      err.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
