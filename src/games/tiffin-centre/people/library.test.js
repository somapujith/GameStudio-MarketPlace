import { describe, expect, it } from 'vitest';
import { BoxGeometry, DataTexture, DoubleSide, Float32BufferAttribute, FrontSide, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Texture } from 'three';
import { canonicalize, glbInfo } from './library.js';

const flat = { white: new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1), normal: new DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1) };

function glb(json) {
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (enc.length % 4)) % 4;
  const len = 12 + 8 + enc.length + pad;
  const buf = new ArrayBuffer(len);
  const dv = new DataView(buf);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, len, true);
  dv.setUint32(12, enc.length + pad, true);
  dv.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(buf, 20).set(enc);
  for (let i = 0; i < pad; i++) dv.setUint8(20 + enc.length + i, 0x20);
  return buf;
}

describe('people library', () => {
  it('peeks at a GLB to see whether it needs the meshopt decoder', () => {
    expect(glbInfo(glb({ asset: { version: '2.0' }, extensionsUsed: ['EXT_meshopt_compression'] })).extensionsUsed).toEqual(['EXT_meshopt_compression']);
    expect(glbInfo(glb({ asset: { version: '2.0' } })).extensionsUsed).toEqual([]);
    expect(glbInfo(new ArrayBuffer(16))).toBeNull();
  });
  it('gives every avatar the same material shape (one program): map + normal map on hi, map only on lo, no vertex colours, scene culling', () => {
    const root = new Group();
    const g1 = new BoxGeometry(1, 1, 1);
    g1.setAttribute('color', new Float32BufferAttribute(new Array(g1.getAttribute('position').count * 3).fill(1), 3));
    const body = new Mesh(g1, new MeshPhysicalMaterial({ map: new Texture(), roughness: 0.3, specularIntensityMap: new Texture() }));
    const head = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ map: new Texture(), normalMap: new Texture(), side: DoubleSide }));
    const lashes = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ map: new Texture(), alphaTest: 0.5, transparent: true }));
    root.add(body, head, lashes);
    const r = canonicalize(root, { variant: 'hi', shadows: true, flat });
    const [mb, mh, ml] = [body.material, head.material, lashes.material];
    for (const m of [mb, mh, ml]) {
      expect(m.type).toBe('MeshStandardMaterial');
      expect(m.metalness).toBe(0);
      expect(m.vertexColors).toBe(false);
      expect(!!m.normalMap).toBe(true); // a flat stand-in where the file has none: the program key never differs
      expect(m.transparent).toBe(false);
    }
    expect(mb.normalMap).toBe(flat.normal);
    expect(mb.side).toBe(FrontSide);
    expect(mh.side).toBe(FrontSide);
    expect(ml.side).toBe(DoubleSide);
    expect(ml.alphaTest).toBe(0.5);
    expect(mb.roughness).toBeGreaterThanOrEqual(0.45); // a shiny import is evened out
    expect(g1.getAttribute('color')).toBeUndefined();
    for (const m of r.meshes) {
      expect(m.frustumCulled).toBe(false);
      expect(m.castShadow).toBe(true);
    }
    expect(r.tris).toBe(36);
    const lo = new Group();
    const m2 = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ map: new Texture(), normalMap: new Texture() }));
    lo.add(m2);
    canonicalize(lo, { variant: 'lo', shadows: false, flat });
    expect(m2.material.normalMap).toBeNull();
    expect(m2.castShadow).toBe(false);
  });
});
