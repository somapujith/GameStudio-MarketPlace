import { describe, expect, it } from 'vitest';
import { centroid, floorRect, floorUv, insideConvex, offsetPolygon, pointsAlong, sideOf, wallRuns } from './geometry.js';

const octagon = (w = 24, d = 18, cut = 4) => {
  const x = w / 2;
  const z = d / 2;
  return [
    { x: -x + cut, z: -z }, { x: x - cut, z: -z }, { x, z: -z + cut }, { x, z: z - cut },
    { x: x - cut, z }, { x: -x + cut, z }, { x: -x, z: z - cut }, { x: -x, z: -z + cut },
  ];
};
const len = (r) => Math.hypot(r.x1 - r.x0, r.z1 - r.z0);

describe('wall runs from a floor polygon', () => {
  it('gives one run per edge with outward normals and sides (the view is turned 45 degrees: -x and -z walls are far)', () => {
    const runs = wallRuns(octagon());
    expect(runs).toHaveLength(8);
    const far = runs.filter((r) => r.side === 'far');
    const near = runs.filter((r) => r.side === 'near');
    const side = runs.filter((r) => r.side === 'side');
    expect(far.length).toBe(3); // the -z edge, the -x edge and the diagonal between them (the far corner)
    expect(near.length).toBe(3); // the +z edge, the +x edge and the near diagonal
    expect(side.length).toBe(2); // the two diagonals that run up and down the screen
    const top = runs.find((r) => Math.abs(r.z0 + 9) < 1e-9 && Math.abs(r.z1 + 9) < 1e-9);
    expect(top.nz).toBeCloseTo(-1, 9); // outward = away from the centre, toward -z
    expect(top.side).toBe('far');
    const left = runs.find((r) => Math.abs(r.x0 + 12) < 1e-9 && Math.abs(r.x1 + 12) < 1e-9);
    expect(left.side).toBe('far');
    const right = runs.find((r) => Math.abs(r.x0 - 12) < 1e-9 && Math.abs(r.x1 - 12) < 1e-9);
    expect(right.side).toBe('near');
    for (const r of side) expect(Math.abs(r.nx + r.nz)).toBeLessThan(1e-9); // normals (1, -1) or (-1, 1): along the screen's sides
    for (const r of runs) expect(Math.hypot(r.nx, r.nz)).toBeCloseTo(1, 9);
  });

  it('does not care about the winding', () => {
    const a = wallRuns(octagon());
    const b = wallRuns(octagon().reverse());
    const sides = (rs) => rs.map((r) => r.side).sort().join();
    expect(sides(b)).toBe(sides(a));
    const total = (rs) => rs.reduce((s, r) => s + len(r), 0);
    expect(total(b)).toBeCloseTo(total(a), 9);
  });

  it('cuts a gap where an exit sits on an edge', () => {
    const runs = wallRuns(octagon(), { gaps: [{ x: -4, z: -9, w: 4 }, { x: 4, z: -9, w: 4 }] });
    const top = runs.filter((r) => r.edge === 0);
    // the far edge runs from x -8 to 8: minus two 4 m gaps -> pieces [-8,-6], [-2,2], [6,8]
    expect(top).toHaveLength(3);
    expect(top.reduce((s, r) => s + len(r), 0)).toBeCloseTo(16 - 8, 9);
    for (const r of top) expect(Math.abs((r.x0 + r.x1) / 2 - 4)).not.toBeLessThan(1.9);
  });

  it('ignores a gap far from every edge and drops slivers', () => {
    const plain = wallRuns(octagon());
    expect(wallRuns(octagon(), { gaps: [{ x: 0, z: 0, w: 3 }] })).toHaveLength(plain.length);
    const sliver = wallRuns(octagon(), { gaps: [{ x: -7.9, z: -9, w: 0.2 }], minLen: 0.25 });
    expect(sliver.every((r) => len(r) >= 0.25)).toBe(true);
  });

  it('returns nothing for a degenerate polygon', () => {
    expect(wallRuns([])).toEqual([]);
    expect(wallRuns([{ x: 0, z: 0 }, { x: 1, z: 0 }])).toEqual([]);
  });
});

describe('polygon helpers', () => {
  it('classifies sides by the outward normal against the direction toward the camera (sin yaw, cos yaw)', () => {
    const r = Math.SQRT1_2;
    // the 45-degree view: the camera sits toward +x +z
    expect(sideOf(0, -1)).toBe('far');
    expect(sideOf(-1, 0)).toBe('far');
    expect(sideOf(-r, -r)).toBe('far');
    expect(sideOf(0, 1)).toBe('near');
    expect(sideOf(1, 0)).toBe('near');
    expect(sideOf(r, r)).toBe('near');
    expect(sideOf(r, -r)).toBe('side');
    expect(sideOf(-r, r)).toBe('side');
    // the threshold is 0.6 on the dot product
    const a = Math.PI / 4 + Math.acos(0.59); // a normal whose dot with the camera direction is 0.59
    expect(sideOf(Math.sin(a), Math.cos(a))).toBe('side');
    // an unturned view (yaw 0) is the old rule: -z far, +z near, x side
    expect(sideOf(0, -1, 0)).toBe('far');
    expect(sideOf(0, 1, 0)).toBe('near');
    expect(sideOf(1, 0, 0)).toBe('side');
  });

  it('offsets a convex polygon outward and inward', () => {
    const sq = [{ x: -1, z: -1 }, { x: 1, z: -1 }, { x: 1, z: 1 }, { x: -1, z: 1 }];
    const out = offsetPolygon(sq, 0.5);
    expect(out[0].x).toBeCloseTo(-1.5, 9);
    expect(out[0].z).toBeCloseTo(-1.5, 9);
    const inn = offsetPolygon(sq, -0.5);
    expect(inn[2].x).toBeCloseTo(0.5, 9);
    expect(insideConvex(sq, 0, 0)).toBe(true);
    expect(insideConvex(sq, 2, 0)).toBe(false);
    expect(centroid(sq)).toEqual({ x: 0, z: 0 });
  });

  it('maps the floor to its texture with the far side at the top', () => {
    const rect = floorRect(octagon(), 1);
    expect(rect).toEqual({ x0: -13, z0: -10, x1: 13, z1: 10 });
    const [u, v] = floorUv(rect, -13, -10);
    expect(u).toBe(0);
    expect(v).toBe(1);
    expect(floorUv(rect, 13, 10)).toEqual([1, 0]);
  });

  it('spaces posts evenly along a run', () => {
    const pts = pointsAlong({ x0: 0, z0: 0, x1: 10, z1: 0 }, 2.5, 0);
    expect(pts.map((p) => p.x)).toEqual([0, 2.5, 5, 7.5, 10]);
    expect(pointsAlong({ x0: 0, z0: 0, x1: 0.2, z1: 0 }, 1, 0.5)).toEqual([]);
  });
});
