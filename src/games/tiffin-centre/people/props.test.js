// What people hold (props.js): every name builds, and the steel glass every chai customer holds is ONE build shared by clones (docs/people/floor-hitch.md:
// a glass built per customer was a 5-8 ms main-thread spike on a 4x slower CPU, plus five geometry uploads).
import { afterAll, describe, expect, it } from 'vitest';
import { PROP_NAMES, makeProp } from './props.js';
import { disposeModelCache } from '../models/util.js';

afterAll(() => disposeModelCache());

const meshes = (o) => {
  const out = [];
  o.traverse((x) => {
    if (x.isMesh) out.push(x);
  });
  return out;
};

describe('props', () => {
  it('builds every named prop, and an unknown name is null', () => {
    for (const name of PROP_NAMES) {
      const p = makeProp(name, { seed: 3 });
      expect(p, name).toBeTruthy();
      expect(p.group.name).toBe(`prop-${name}`);
      expect(meshes(p.group).length, name).toBeGreaterThan(0);
      p.dispose();
    }
    expect(makeProp('nope')).toBeNull();
  });

  it('every glass shares one build: same geometry and materials, nothing freed when one is put down', () => {
    const a = makeProp('glass');
    const b = makeProp('glass');
    const ma = meshes(a.group);
    const mb = meshes(b.group);
    expect(ma.length).toBeGreaterThan(1);
    expect(mb.map((m) => m.geometry)).toEqual(ma.map((m) => m.geometry));
    expect(mb.map((m) => m.material)).toEqual(ma.map((m) => m.material));
    expect(ma[0]).not.toBe(mb[0]); // their own meshes: each hand moves its own
    let freed = 0;
    for (const m of ma) m.geometry.addEventListener('dispose', () => freed++);
    a.dispose();
    expect(freed).toBe(0);
    expect(a.group.parent).toBeNull();
    // the same placement as a glass built on its own: the grip at the hand's palm frame
    expect(b.group.position.z).toBeCloseTo(0.032, 6);
    expect(b.group.children[0].position.y).toBeLessThan(0);
    b.dispose();
  });

  it('the shared glass is freed with the model cache and built again after it', () => {
    const a = makeProp('glass');
    const g0 = meshes(a.group)[0].geometry;
    let freed = 0;
    g0.addEventListener('dispose', () => freed++);
    disposeModelCache();
    expect(freed).toBe(1);
    const b = makeProp('glass');
    expect(meshes(b.group)[0].geometry).not.toBe(g0);
  });
});
