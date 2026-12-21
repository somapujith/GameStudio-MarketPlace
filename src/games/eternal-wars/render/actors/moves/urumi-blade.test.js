import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { F, NF, NODES, STRANDS, bladeTrack, createBlade, createBladeGeometry, sampleBlade, setFrame, stepBlade, writeRibbons } from './urumi-blade.js';
import { bladeShape, legs } from './urumi.js';
import { R_YAW, heroSet, swingOf } from '../pose.js';
import { WEAPONS } from '../../../sim/weapons.js';

const shape = (o) => sampleBlade(new Float32Array(NF), bladeTrack([[0, o]]), 0);
const node = (b, s, j) => {
  const i = (s * b.N + j) * 3;
  return [b.pos[i], b.pos[i + 1], b.pos[i + 2]];
};
const dist = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
const finite = (arr) => Array.prototype.every.call(arr, Number.isFinite);

function run(b, P, seconds, frame) {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) {
    if (frame) frame(i / 60);
    stepBlade(b, P, 1 / 60);
  }
}

describe('the urumi: its steel', () => {
  it('a shape track carries unnamed channels over from the key before and eases between keys', () => {
    const tr = bladeTrack([
      [0, { yaw: -1, k: 10 }],
      [0.5, { yaw: 1 }, 'linear'],
    ]);
    const out = new Float32Array(NF);
    sampleBlade(out, tr, 0.25);
    expect(out[F.yaw]).toBeCloseTo(0, 5);
    expect(out[F.k]).toBe(10); // carried
    expect(out[F.stretch]).toBe(1); // the default
    sampleBlade(out, tr, 0.9);
    expect(out[F.yaw]).toBe(1);
  });

  it('every link keeps its length (inextensible steel), nothing sinks through the floor, nothing goes NaN', () => {
    const b = createBlade();
    const P = shape({ fb: 1, k: 4 });
    run(b, P, 3, (t) => setFrame(b, { root: [-0.35 + Math.sin(t * 3) * 0.1, 0.8 + Math.sin(t * 5) * 0.05, 0.1], dir: [0, -0.95, 0.3], time: t }));
    expect(finite(b.pos)).toBe(true);
    for (let s = 0; s < b.S; s++) {
      const seg = STRANDS[s].len / (NODES - 1);
      for (let j = 1; j < b.N; j++) {
        expect(Math.abs(dist(node(b, s, j), node(b, s, j - 1)) - seg)).toBeLessThan(seg * 0.03);
        expect(node(b, s, j)[1]).toBeGreaterThanOrEqual(0.0079);
      }
    }
  });

  it('in the stance the steel hangs from the hilt and most of it lies coiled on the floor', () => {
    const b = createBlade();
    setFrame(b, { root: [-0.35, 0.8, 0.1], dir: [0, -1, 0] });
    run(b, shape({ fb: 1, k: 4 }), 4);
    let onFloor = 0;
    let zSum = 0;
    for (let j = 0; j < b.N; j++) {
      const p = node(b, 0, j);
      if (p[1] < 0.03) {
        onFloor++;
        zSum += p[2];
      }
    }
    expect(onFloor).toBeGreaterThanOrEqual(b.N / 2);
    // the coil lies behind the hilt (the body faces +z), not out in front of his feet
    expect(zSum / onFloor).toBeLessThan(0.1);
  });

  it('a lash pulls the steel out straight to the shape: the tip at full (stretched) reach along the sweep', () => {
    const b = createBlade();
    setFrame(b, { root: [-0.3, 1.2, 0.5], dir: [0, 0, 1] });
    run(b, shape({ yaw: 0, lag: 0, pitch: 0, droop: 0, stretch: 1.12, k: 70, fb: 0 }), 0.6);
    const tip = node(b, 0, b.N - 1);
    const reach = STRANDS[0].len * 1.12;
    expect(dist(tip, [-0.3, 1.2, 0.5 + reach])).toBeLessThan(0.12);
  });

  it('turned by the yaw: a sweep toward his left puts the tip on +x of a body facing +z', () => {
    const b = createBlade();
    setFrame(b, { root: [0, 1.2, 0.3], dir: [0, 0, 1] });
    run(b, shape({ yaw: Math.PI / 2, pitch: 0, droop: 0, k: 70, fb: 0 }), 0.6);
    expect(node(b, 0, b.N - 1)[0]).toBeGreaterThan(1.5);
    // a body facing -x: his left is +z
    const c = createBlade();
    setFrame(c, { root: [0, 1.2, 0], dir: [-1, 0, 0], yaw: -Math.PI / 2 });
    run(c, shape({ yaw: Math.PI / 2, pitch: 0, droop: 0, k: 70, fb: 0 }), 0.6);
    expect(node(c, 0, c.N - 1)[2]).toBeGreaterThan(1.5);
  });

  it('the hit-stop freezes it (dt 0), a teleport resets it onto the shape instead of stretching across the room', () => {
    const b = createBlade();
    const P = shape({ yaw: 0, pitch: 0, droop: 0, k: 30, fb: 0 });
    setFrame(b, { root: [0, 1.2, 0], dir: [0, 0, 1] });
    run(b, P, 0.3);
    const before = Float64Array.from(b.pos);
    stepBlade(b, P, 0);
    expect(Array.from(b.pos)).toEqual(Array.from(before));
    setFrame(b, { root: [20, 1.2, 0], origin: [20, 0, 0], dir: [0, 0, 1] });
    stepBlade(b, P, 1 / 60);
    expect(node(b, 0, b.N - 1)[0]).toBeGreaterThan(19);
    expect(Array.from(b.pos)).toEqual(Array.from(b.tgt));
  });

  it('wound round him, the steel stays outside the body', () => {
    const b = createBlade();
    setFrame(b, { root: [-0.15, 2.1, 0.05], dir: [0, 1, 0] });
    run(b, shape({ wrap: 1, k: 14, fb: 0 }), 1.5);
    for (let s = 0; s < b.S; s++) {
      for (let j = 2; j < b.N; j++) {
        const p = node(b, s, j);
        if (p[1] > 0.15 && p[1] < 1.7) expect(Math.hypot(p[0], p[2])).toBeGreaterThan(0.235);
      }
    }
  });

  it('the ribbons are written into the mesh in its own space, finite, honouring the inverse matrix', () => {
    const b = createBlade();
    setFrame(b, { root: [1, 1, 1], dir: [0, 0, 1] });
    run(b, shape({ yaw: 0, pitch: 0, droop: 0, k: 50, fb: 0 }), 0.3);
    const geo = createBladeGeometry(b);
    const m = new THREE.Matrix4().makeTranslation(1, 1, 1);
    writeRibbons(b, geo, m.clone().invert().elements);
    const pa = geo.attributes.position.array;
    expect(finite(pa)).toBe(true);
    expect(finite(geo.attributes.normal.array)).toBe(true);
    // the first ring of the first ribbon sits at its root, which in mesh space is the origin
    const v = geo.userData.hiltCount * 3;
    expect(Math.hypot(pa[v], pa[v + 1], pa[v + 2])).toBeLessThan(0.07);
    expect(geo.index.count % 3).toBe(0);
  });
});

describe('the urumi: its moves', () => {
  it("each lash's blow is on the sim's active frame (moves swing = sim/weapons.js hitAt / dur)", () => {
    const sw = swingOf('urumi');
    WEAPONS.urumi.strikes.forEach((s, i) => {
      expect(sw[`strike${i + 1}`].hit).toBeCloseTo(s.hitAt / s.dur, 5);
    });
  });

  it('builds its own clips over the Khadga (stand, carry, three strikes, dash, charge, release, the steel)', () => {
    const set = heroSet('urumi');
    for (const k of ['stand', 'strike1', 'strike2', 'strike3', 'dash', 'charge', 'release']) expect(set[k]).toBeTruthy();
    expect(typeof set.carry).toBe('function');
    expect(typeof set.heldUpdate).toBe('function');
    expect(set.strike1).not.toBe(heroSet('khadga').strike1);
  });

  it('the third strike turns the body one full turn and ends facing where it started', () => {
    const tr = heroSet('urumi').strike3;
    expect(tr[tr.length - 1][1][R_YAW]).toBeCloseTo(Math.PI * 2, 5);
    // and it turns the way the forehand sweeps (toward his left: the yaw rises through the blow)
    const hit = tr.find(([u]) => Math.abs(u - 16 / 44) < 1e-6);
    expect(hit[1][R_YAW]).toBeGreaterThan(1);
  });

  it('both feet stay on the floor: the right leg drops exactly as far as the left', () => {
    for (const [thL, shL, thR] of [
      [[-0.5, 0.22, 0.1], 0.82, [0.36, -0.2, -0.12]],
      [[-0.85, 0.1, 0.18], 1.15, [0.1, -0.1, -0.2]],
      [[0.45, 0.1, 0.12], 0.25, [-0.8, -0.1, -0.12]],
    ]) {
      const l = legs(thL, shL, thR);
      const hR = 0.45 * Math.cos(thR[2]) * (Math.cos(thR[0]) + Math.cos(thR[0] + l.shinR[0]));
      expect(hR - 0.9).toBeCloseTo(l._y, 4);
    }
  });

  it('the shape follows the clip: coiled at rest, streaming in the sprint, at full reach on the blow, whirling in the special', () => {
    const out = new Float32Array(NF);
    bladeShape(out, { clip: 'idle', t: 0, u: 0, speed: 0 });
    expect(out[F.fb]).toBe(1);
    bladeShape(out, { clip: 'run', t: 0, u: 0, speed: 6.5 });
    expect(out[F.fb]).toBe(0);
    expect(Math.cos(out[F.yaw])).toBeLessThan(-0.9); // behind him
    const s1 = WEAPONS.urumi.strikes[0];
    bladeShape(out, { clip: 'strike1', t: s1.hitAt, u: s1.hitAt / s1.dur, speed: 0 });
    expect(out[F.k]).toBeGreaterThanOrEqual(50);
    expect(out[F.stretch]).toBeGreaterThan(1.05);
    bladeShape(out, { clip: 'special', t: 0.3, u: 0, speed: 0, charge: 1 });
    expect(out[F.whirl]).toBe(1);
    expect(out[F.spin]).toBeGreaterThan(10);
  });
});
