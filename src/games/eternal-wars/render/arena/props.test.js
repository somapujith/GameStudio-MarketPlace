import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PROPS, placeProp, propPending, propPlacer, propsEnabled, setPropsEnabled } from './props.js';
import { SURF, surfConfig } from './surfaces.js';

const fakeMaterials = { quality: 'medium', paintRaw: () => new THREE.MeshBasicMaterial(), hull: () => new THREE.MeshBasicMaterial() };

describe('pod props', () => {
  it('every prop of the brief has a realm', () => {
    for (const id of ['h-throne', 'h-desk', 'h-pool', 'h-forge', 'h-gate', 'h-wheel', 'h-lamp', 'h-pillar', 'r-shrine', 'r-door', 'r-ruin', 'r-crystal', 'r-brazier', 'r-statue']) {
      expect(PROPS[id]?.realm).toMatch(/^(hall|paataala)$/);
    }
  });
  it('are off by default (the plates are traced from the procedural pieces): the stand-ins are drawn, nothing waits', () => {
    expect(propsEnabled()).toBe(false);
    expect(placeProp('h-desk', fakeMaterials, { x: 1, z: 2 })).toBeNull();
    expect(propPending('h-desk', 'medium')).toBe(false);
  });
  it('a prop that cannot load is not pending and gives null: the room draws its stand-in and does not wait for it', () => {
    setPropsEnabled(true);
    expect(placeProp('h-throne', fakeMaterials, { x: 1, z: 2 })).toBeNull();
    expect(propPending('h-throne', 'medium')).toBe(false);
    const group = new THREE.Group();
    const p = propPlacer(fakeMaterials, group, { hull: false });
    let stood = 0;
    expect(p.put('h-throne', { x: 0, z: 0 }, () => stood++)).toBeNull();
    p.many('h-pillar', [{ x: 0, z: 0 }, { x: 2, z: 0 }], () => stood++);
    expect(stood).toBe(3);
    expect(p.waitsFor.size).toBe(0);
    expect(group.children).toHaveLength(0);
    setPropsEnabled(false);
  });
});

describe('surface tiers', () => {
  it('the low tier loads the small files and scatters fewer decals and panels', () => {
    expect(surfConfig('low').lo).toBe(true);
    expect(surfConfig('high').lo).toBe(false);
    expect(SURF.low.decals).toBeLessThan(SURF.medium.decals);
    expect(SURF.low.panels).toBeLessThanOrEqual(SURF.medium.panels);
    expect(surfConfig('nonsense')).toBe(SURF.medium);
  });
});
