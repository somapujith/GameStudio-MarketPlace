import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARMS, attachHeld, bakeGeometry, heldShown, heldTip, setHeldModel } from './held.js';

describe('held weapons', () => {
  it('every combat kind holds its weapon in a hand socket; the first is the main one', () => {
    expect(ARMS.prince[0]).toMatchObject({ hand: 'R', id: 'khadga' });
    expect(ARMS.spear[0].id).toBe('spear');
    expect(ARMS.brute.map((a) => a.id)).toEqual(['mace', 'shield']);
    expect(ARMS.dancer.filter((a) => a.id === 'crescent').length).toBe(2);
    expect(ARMS.dancer[1].mirror).toBe(true);
  });
  it("the spearman's javelin leaves his hand as he throws and is back before he is ready again", () => {
    expect(heldShown('spear', 'windup', 0.9)).toBe(true);
    expect(heldShown('spear', 'attack', 0.2)).toBe(true);
    expect(heldShown('spear', 'attack', 0.6)).toBe(false);
    expect(heldShown('spear', 'recover', 0.3)).toBe(false);
    expect(heldShown('spear', 'recover', 0.9)).toBe(true);
    expect(heldShown('brute', 'attack', 0.6)).toBe(true);
  });
  it("a loaded weapon's geometry is baked to socket metres and its tip is the far end along +z", () => {
    const g = new THREE.BoxGeometry(0.1, 0.02, 1);
    g.translate(0, 0, 0.4);
    const mesh = new THREE.Mesh(g);
    mesh.scale.set(1, 1, 1.2); // a node transform (meshopt dequantisation) baked in
    mesh.updateMatrixWorld(true);
    const { geometry, tip } = bakeGeometry(mesh);
    expect(geometry.boundingBox.max.z).toBeCloseTo(1.08, 4);
    expect(tip.z).toBeCloseTo(1.08, 4);
  });
  it('the tip follows the hand: socket transform, offset, mirror and scale', () => {
    const bone = new THREE.Bone();
    bone.position.set(1, 1, 0);
    const socket = { position: new THREE.Vector3(0, -0.07, 0), quaternion: new THREE.Quaternion() };
    const h = attachHeld(bone, socket, { hand: 'R', id: 'khadga', scale: 1 }, () => new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial());
    const g = new THREE.BoxGeometry(0.1, 0.02, 1);
    g.translate(0, 0, 0.5);
    g.computeBoundingBox();
    setHeldModel(h, { geometry: g, tip: new THREE.Vector3(0, 0, 1) }, () => new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial());
    bone.updateMatrixWorld(true);
    const t = heldTip(h, new THREE.Vector3());
    expect(t.x).toBeCloseTo(1, 5);
    expect(t.y).toBeCloseTo(0.93, 5);
    expect(t.z).toBeCloseTo(1, 5);
    expect(h.painted).toBe(true);
  });
});
