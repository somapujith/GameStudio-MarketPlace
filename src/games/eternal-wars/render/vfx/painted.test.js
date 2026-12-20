import { describe, expect, it } from 'vitest';
import { ENVELOPES, ENV_NAMES, easeOutBack, envelope, flipFrame } from './envelope.js';
import { ELEMENTS, FAMILIES, PRIMS, RAMPS, el, fitSize, packTables } from './catalog.js';
import { FX_ATLAS, FX_RECTS } from './atlas-index.js';
import { alloc, createSoA, free, oldest, oldestLasting } from './soa.js';
import { TELE, coneHalf, shapeCode, teleBounds } from './telegraphs.js';

const out = () => ({ scale: 0, erode: 0, flash: 0, alpha: 0 });

describe('envelopes', () => {
  it('back ease-out overshoots and lands on exactly 1', () => {
    expect(easeOutBack(0)).toBe(0);
    expect(easeOutBack(1)).toBe(1);
    let peak = 0;
    for (let i = 0; i <= 100; i++) peak = Math.max(peak, easeOutBack(i / 100, 2));
    expect(peak).toBeGreaterThan(1.05);
    expect(easeOutBack(0.5, 0)).toBeLessThan(1);
  });
  it('every preset starts whole (no erosion), flashes on birth and is fully eaten at the end of its life', () => {
    for (const name of ENV_NAMES) {
      const s = ENVELOPES[name];
      const a = envelope(s, 0, 0.5, out());
      expect(a.erode).toBe(0);
      if (s.flash > 0) expect(a.flash).toBeCloseTo(1);
      const z = envelope(s, 0.5, 0.5, out());
      expect(z.erode).toBe(1);
      expect(z.flash).toBe(0);
      let prev = 0; // erosion never runs backwards
      for (let t = 0; t <= 0.5; t += 0.01) {
        const e = envelope(s, t, 0.5, out()).erode;
        expect(e).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = e;
      }
    }
  });
  it('a pop grows past full size (overshoot) and the hold keeps it whole', () => {
    const s = ENVELOPES.pop;
    let peak = 0;
    for (let t = 0; t < s.grow; t += s.grow / 20) peak = Math.max(peak, envelope(s, t, 0.2, out()).scale);
    expect(peak).toBeGreaterThan(1.05);
    expect(envelope(s, s.grow + 0.005, 0.2, out()).erode).toBe(0);
  });
  it('reduced motion: no flash, no overshoot', () => {
    const s = ENVELOPES.pop;
    expect(envelope(s, 0, 0.2, out(), true).flash).toBe(0);
    for (let t = 0; t < s.grow; t += s.grow / 20) expect(envelope(s, t, 0.2, out(), true).scale).toBeLessThanOrEqual(1 + s.drift + 1e-9);
  });
  it('the slash is mostly gone just before the end of its quarter second', () => {
    expect(envelope(ENVELOPES.slash, 0.2, 0.22, out()).erode).toBeGreaterThan(0.6);
  });
  it('a flipbook frame steps through n frames and holds the last', () => {
    expect(flipFrame(0, 1, 8)).toBe(0);
    expect(flipFrame(0.5, 1, 8)).toBe(4);
    expect(flipFrame(0.999, 1, 8)).toBe(7);
    expect(flipFrame(3, 1, 8)).toBe(7);
    expect(flipFrame(0.3, 1, 1)).toBe(0);
  });
});

describe('the fx atlas', () => {
  it('has 8 painted elements per sheet, the 3 ground decals and the particle sprites', () => {
    for (const f of FAMILIES) expect(FX_RECTS[f].length).toBe(f === 'decal' ? 3 : 8);
    for (const p of PRIMS) expect(FX_RECTS.prim[p]).toBeTruthy();
    expect(ELEMENTS.length).toBe(8 * 8 + 3 + PRIMS.length);
  });
  it('every rect lies inside the power-of-two atlas and none overlap', () => {
    const S = FX_ATLAS.size;
    expect(S & (S - 1)).toBe(0);
    const rects = ELEMENTS.map((e) => [e.u0 * S, e.v0 * S, e.u1 * S, e.v1 * S]);
    for (const [x0, y0, x1, y1] of rects) {
      expect(x0).toBeGreaterThanOrEqual(0);
      expect(y0).toBeGreaterThanOrEqual(0);
      expect(x1).toBeLessThanOrEqual(S);
      expect(y1).toBeLessThanOrEqual(S);
      expect(x1).toBeGreaterThan(x0);
      expect(y1).toBeGreaterThan(y0);
    }
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const overlap = a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
        expect(overlap, `${i} overlaps ${j}`).toBe(false);
      }
    }
  });
  it('looks elements up by family and index, and refuses a typo', () => {
    expect(ELEMENTS[el('slash', 3)].family).toBe('slash');
    expect(ELEMENTS[el('slash', 3)].key).toBe(3);
    expect(ELEMENTS[el('prim', 'shard')].key).toBe('shard');
    expect(() => el('slash', 8)).toThrow();
    expect(() => el('nope', 0)).toThrow();
    expect(() => el('prim', 'nope')).toThrow();
  });
  it('the packed tables match the elements (uv, pivot, direction in radians)', () => {
    const T = packTables();
    const id = el('impact', 0);
    const e = ELEMENTS[id];
    expect(T.UV[id * 4]).toBeCloseTo(e.u0);
    expect(T.UV[id * 4 + 3]).toBeCloseTo(e.v1);
    expect(T.DIR[id]).toBeCloseTo((40 * Math.PI) / 180);
    const sp = el('water', 1);
    expect(T.PIV[sp * 2 + 1]).toBeCloseTo(0.9); // a splash stands on its base
    expect(T.OBL[el('impact', 4)]).toBeLessThan(1); // the ring is painted in perspective
  });
  it('the fire and blast flipbook frames share one size and are centred', () => {
    for (const fr of [FX_RECTS.fire, FX_RECTS.blast]) for (const r of fr) {
      expect(r[2]).toBe(fr[0][2]);
      expect(r[3]).toBe(fr[0][3]);
      expect(r[4]).toBeCloseTo(0.5, 1);
    }
    const fr = FX_RECTS.fire;
    for (const r of fr) {
      expect(r[2]).toBe(fr[0][2]);
      expect(r[3]).toBe(fr[0][3]);
      expect(r[4]).toBeCloseTo(0.5, 1);
      expect(r[5]).toBeCloseTo(0.5, 1);
    }
  });
  it('fitSize keeps the painted aspect with the longer side at the size asked', () => {
    const o = {};
    const id = el('slash', 4); // the thrust streak: much wider than tall
    fitSize(id, 3, o);
    expect(o.w).toBeCloseTo(3);
    expect(o.w / o.h).toBeCloseTo(ELEMENTS[id].aspect);
    fitSize(el('shadow', 3), 2, o);
    expect(Math.max(o.w, o.h)).toBeCloseTo(2);
  });
  it('has a ramp for each giver (Agni keeps the painted fire)', () => {
    expect(RAMPS.indra.mid).toMatch(/^#/);
    expect(RAMPS.varuna.mid).toMatch(/^#/);
    expect(RAMPS.vishasura.mid).toMatch(/^#/);
    expect(RAMPS.agni).toBe(null);
  });
});

describe('structure-of-arrays pool', () => {
  it('allocates, swap-frees and recycles the oldest when full without growing', () => {
    const p = createSoA(3, ['x', 'life']);
    const a = alloc(p);
    p.x[a] = 1;
    const b = alloc(p);
    p.x[b] = 2;
    const c = alloc(p);
    p.x[c] = 3;
    expect(p.n).toBe(3);
    expect(oldest(p)).toBe(a);
    const d = alloc(p); // full: the oldest (x = 1) is recycled, zeroed
    expect(d).toBe(a);
    expect(p.x[d]).toBe(0);
    expect(p.n).toBe(3);
    free(p, 1); // x = 2 goes, the last (x = 3) moves into slot 1
    expect(p.n).toBe(2);
    expect(p.x[1]).toBe(3);
    expect(p.x.length).toBe(3);
  });
});

describe('ink that stays for the chamber', () => {
  it('the next decal to fade is the oldest one still lying there (one already fading is skipped)', () => {
    const p = createSoA(4, ['age', 'life']);
    const a = alloc(p);
    p.age[a] = 9;
    p.life[a] = 9.5; // already fading
    const b = alloc(p);
    p.age[b] = 5;
    p.life[b] = 1e5;
    const c = alloc(p);
    p.age[c] = 1;
    p.life[c] = 1e5;
    expect(oldestLasting(p, 0.8)).toBe(b);
    p.life[b] = 5.5;
    expect(oldestLasting(p, 0.8)).toBe(c);
    expect(oldestLasting(createSoA(2, ['age', 'life']), 0.8)).toBe(-1);
  });
});

describe('telegraph marks', () => {
  const b = new Float32Array(4);
  it('the quad covers each shape with a margin for the outline', () => {
    teleBounds(0, 2, 0, 0, 0, b);
    expect(b[0]).toBeLessThan(-2);
    expect(b[3]).toBeGreaterThan(2);
    teleBounds(1, 0, 13, 0.5, 0, b); // the spear's line runs forward from the thrower
    expect(b[2]).toBeCloseTo(-TELE.margin);
    expect(b[3]).toBeCloseTo(13 + TELE.margin);
    expect(b[1] - b[0]).toBeCloseTo(0.5 + 2 * TELE.margin);
    teleBounds(2, 2.4, 0, 0, 0.875, b); // the dancer's cone: in front only
    expect(b[2]).toBeCloseTo(-TELE.margin);
    expect(b[1]).toBeCloseTo(Math.sin(0.875) * 2.4 + TELE.margin);
  });
  it('reads the cone angle from the sim (arc = full angle) and the shape codes', () => {
    expect(coneHalf({ shape: 'cone', r: 2.4, arc: 1.75, w: 0 })).toBeCloseTo(0.875);
    expect(coneHalf({ shape: 'cone', r: 3, w: 1.2 })).toBeCloseTo(0.6);
    expect(shapeCode('circle')).toBe(0);
    expect(shapeCode('line')).toBe(1);
    expect(shapeCode('cone')).toBe(2);
  });
});
