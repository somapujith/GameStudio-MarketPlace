import { describe, expect, it } from 'vitest';
import { Box3, MeshStandardMaterial, ShaderChunk } from 'three';
import { createVehicleKit, tintMask, trianglesOf } from './street-vehicles.js';
import { createKit } from './kit.js';
import { createTracker } from './tracker.js';

const TYPES = ['auto', 'scooter', 'moto', 'car', 'bus', 'bicycle'];
const size = (g) => {
  g.computeBoundingBox();
  const b = g.boundingBox;
  return { x: b.max.x - b.min.x, y: b.max.y - b.min.y, z: b.max.z - b.min.z, min: b.min, max: b.max };
};
const lum = (g, lo, hi, minC = 0.5) => {
  const p = g.attributes.position;
  const c = g.attributes.color;
  let s = 0;
  let n = 0;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y >= lo && y < hi && c.getX(i) > minC) {
      s += c.getX(i);
      n++;
    }
  }
  return n ? s / n : 0;
};
const tintShare = (g) => {
  const uv = g.attributes.uv;
  let t = 0;
  for (let i = 0; i < uv.count; i++) t += uv.getX(i);
  return t / uv.count;
};
const first = (s) => Object.values(s.bodies)[0];

describe('the traffic shapes (street-vehicles.js)', () => {
  const k = createKit(createTracker());
  const V = createVehicleKit(k);

  it('every type at every detail is one body per livery (+ wheel, + four lamp parts) with exactly the attributes the batched material needs', { timeout: 90000 }, () => {
    for (const d of [0, 1, 2]) {
      const S = V.traffic(d);
      expect(S.detail).toBe(d);
      for (const t of TYPES) {
        const s = S.types[t];
        expect(Object.keys(s.bodies).length, t).toBeGreaterThan(0);
        for (const g of [...Object.values(s.bodies), s.wheel, ...Object.values(s.lights)].filter(Boolean)) {
          expect(Object.keys(g.attributes).sort(), t).toEqual(['color', 'normal', 'position', 'uv']);
          expect(g.index, t).toBeNull();
          const uv = g.attributes.uv;
          for (let i = 0; i < uv.count; i += 7) expect([0, 1]).toContain(uv.getX(i));
        }
        expect(s.lights.run, `${t} has running lamps`).toBeTruthy();
        if (t !== 'bicycle') for (const l of ['brake', 'indL', 'indR']) expect(s.lights[l], `${t}.${l}`).toBeTruthy();
        // detail 0 bakes the wheels into the body; 1 and 2 have a spinning wheel and where it goes
        if (d === 0) expect(s.wheel).toBeNull();
        else {
          expect(s.wheel).toBeTruthy();
          expect(s.wheels.length).toBe({ auto: 3, scooter: 2, moto: 2, car: 4, bus: 4, bicycle: 2 }[t]);
        }
      }
      for (const r of ['ride', 'cycle', 'pillion', 'passenger']) expect(trianglesOf(S.riders[r]), r).toBeGreaterThan(100);
    }
    expect(V.traffic(1)).toBe(V.traffic(1)); // built once per detail
  });

  it('is real-sized: an auto 2.65 m, a scooter 1.8, a hatchback 3.6, the bus 11 m long and 3 m tall, and the wheels touch the road', () => {
    const S = V.traffic(1);
    const want = { auto: [2.5, 2.95, 1.6, 1.85], scooter: [1.65, 2.0, 1.0, 1.4], moto: [1.8, 2.15, 1.0, 1.4], car: [3.5, 3.85, 1.45, 1.6], bus: [10.9, 11.6, 2.9, 3.15], bicycle: [1.4, 2.0, 0.95, 1.2] };
    for (const t of TYPES) {
      const s = S.types[t];
      const b = size(first(s));
      expect(b.x, `${t} length`).toBeGreaterThan(want[t][0]);
      expect(b.x, `${t} length`).toBeLessThan(want[t][1]);
      expect(b.max.y, `${t} height`).toBeGreaterThan(want[t][2]);
      expect(b.max.y, `${t} height`).toBeLessThan(want[t][3]);
      // the wheel: centred, axle along z, radius = its height above the road
      const w = size(s.wheel);
      expect(Math.abs(w.x - w.y)).toBeLessThan(0.03);
      expect(w.z).toBeLessThan(w.x);
      for (const p of s.wheels) expect(Math.abs(p[1] - w.y / 2), `${t} wheel on the road`).toBeLessThan(0.02);
      expect(Math.abs(S.wheelR[t] - w.y / 2)).toBeLessThan(0.02);
    }
  });

  it('keeps a sensible triangle budget per vehicle (body + its wheels) at each detail, and the levels are ordered', () => {
    const per = (S, t) => trianglesOf(first(S.types[t])) + trianglesOf(S.types[t].wheel) * S.types[t].wheels.length;
    const budget = [1500, 4500, 6500];
    for (const d of [0, 1, 2]) {
      const S = V.traffic(d);
      for (const t of TYPES) expect(per(S, t), `${t} @ ${d}`).toBeLessThan(budget[d]);
      for (const r of Object.values(S.riders)) expect(trianglesOf(r)).toBeLessThan([700, 1300, 1800][d]);
    }
    for (const t of TYPES) {
      expect(per(V.traffic(0), t), t).toBeLessThan(per(V.traffic(1), t));
      expect(per(V.traffic(1), t), t).toBeLessThan(per(V.traffic(2), t));
    }
  });

  it('paints: two auto liveries (yellow / black and green / yellow) of the same shape, tinted panels on cars, two-wheelers and the bus, shirts on riders', () => {
    const S = V.traffic(2);
    const { yb, gy } = S.types.auto.bodies;
    expect(yb.attributes.position.count).toBe(gy.attributes.position.count);
    const greenish = (g) => {
      const c = g.attributes.color;
      let n = 0;
      for (let i = 0; i < c.count; i++) if (c.getY(i) > c.getX(i) * 1.6 && c.getY(i) > c.getZ(i) * 1.6) n++;
      return n / c.count;
    };
    expect(greenish(gy)).toBeGreaterThan(0.1);
    expect(greenish(yb)).toBeLessThan(0.01);
    expect(tintShare(yb)).toBe(0); // liveries are baked
    for (const t of ['scooter', 'moto', 'car', 'bus']) expect(tintShare(S.types[t].bodies.std), t).toBeGreaterThan(0.1);
    for (const r of ['ride', 'pillion', 'passenger']) expect(tintShare(S.riders[r]), r).toBeGreaterThan(0.2);
    // contact shading: the low panels of the bus are darker than the same paint on its roof band
    expect(lum(S.types.bus.bodies.std, 0.9, 1.2)).toBeLessThan(lum(S.types.bus.bodies.std, 2.65, 2.95));
  });

  it('tintMask: the batched (and instanced) colour multiplies only the parts with uv.x = 1, one program key', () => {
    const m = tintMask(new MeshStandardMaterial({ vertexColors: true }));
    const sh = { vertexShader: 'void main() {\n#include <color_vertex>\n}', fragmentShader: '' };
    m.onBeforeCompile(sh);
    expect(ShaderChunk.color_vertex).toContain('vColor *= getBatchingColor( getIndirectIndex( gl_DrawID ) );');
    expect(sh.vertexShader).not.toContain('#include <color_vertex>');
    expect(sh.vertexShader).toContain('mix( vec3( 1.0 ), getBatchingColor( getIndirectIndex( gl_DrawID ) ).rgb, uv.x )');
    expect(sh.vertexShader).toContain('mix( vec3( 1.0 ), instanceColor.rgb, uv.x )');
    expect(sh.vertexShader).not.toContain('vColor *= getBatchingColor');
    expect(m.customProgramCacheKey()).toBe('tc-tintmask2');
  });

  it('the older API still gives one merged body (+ lamps) per vehicle; the parked scooter leans on its stand and shows only a reflector', () => {
    for (const f of ['auto', 'car', 'bus', 'bicycle']) {
      const g = V[f]();
      expect(Object.keys(g.body.attributes).sort()).toEqual(['color', 'normal', 'position', 'uv']);
      expect(g.lights).toBeTruthy();
    }
    const ride = V.bike(true);
    const parked = V.bike(false);
    expect(trianglesOf(ride.body)).toBeGreaterThan(trianglesOf(parked.body)); // the rider
    expect(size(parked.lights).x).toBeLessThan(0.05);
    // leaning to its left (-z): its top reaches further to -z than to +z
    const b = new Box3().setFromBufferAttribute(parked.body.attributes.position);
    expect(-b.min.z).toBeGreaterThan(b.max.z + 0.05);
    for (const w of [V.walkerTorso(), V.walkerLeg()]) expect(w.body.attributes.position.count).toBeGreaterThan(0);
    // pedestrians' shirts stay white (tinted per walker), not shaded darker at the bottom
    expect(lum(V.walkerTorso().body, 1.1, 1.3)).toBeGreaterThan(0.9);
  });
});
