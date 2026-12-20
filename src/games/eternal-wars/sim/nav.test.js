import { describe, expect, it } from 'vitest';
import { buildFloor } from './geom.js';
import { buildNav, cellOf, clearWalk, createNav, navDir, segmentHitsRect, stepTowardFromTarget, updateNav } from './nav.js';
import { emptyRoom, harness, octagon } from './testkit.js';

const bounds = (h) => ({ ...h, minX: Math.min(h.x0, h.x1), maxX: Math.max(h.x0, h.x1), minZ: Math.min(h.z0, h.z1), maxZ: Math.max(h.z0, h.z1) });

function field(obstacles = [], hazards = []) {
  const pts = octagon();
  const nav = createNav(0.5);
  buildNav(nav, buildFloor(pts), pts, obstacles, hazards.map(bounds), 0.45);
  return nav;
}

/** Follow the field from (x, z) for up to n half-metre steps; returns the visited points. */
function follow(nav, x, z, n = 200) {
  const out = [{ x, z }];
  const d = { x: 0, z: 0 };
  for (let i = 0; i < n && cellOf(nav, x, z) !== nav.target; i++) {
    if (!navDir(nav, x, z, d)) break;
    x += d.x * 0.25;
    z += d.z * 0.25;
    out.push({ x, z });
  }
  return out;
}

describe('nav field', () => {
  it('routes around a wall of pillars through the gap', () => {
    const wall = [];
    for (let x = -10; x <= 6; x += 1.2) wall.push({ id: `w${x}`, kind: 'pillar', x, z: 0, r: 0.7 });
    const nav = field(wall);
    updateNav(nav, 0, 4);
    const path = follow(nav, 0, -4);
    const end = path[path.length - 1];
    expect(cellOf(nav, end.x, end.z)).toBe(nav.target);
    expect(Math.max(...path.map((p) => p.x))).toBeGreaterThan(6.5); // went round the end of the wall
    for (const p of path) for (const o of wall) expect(Math.hypot(p.x - o.x, p.z - o.z)).toBeGreaterThan(o.r);
  });

  it('goes around molten gold when there is a way round', () => {
    const gold = { kind: 'gold', x0: -3, z0: -0.5, x1: 3, z1: 0.5, dps: 10 };
    const nav = field([], [gold]);
    updateNav(nav, 0, 3);
    const path = follow(nav, 0, -3);
    expect(cellOf(nav, path[path.length - 1].x, path[path.length - 1].z)).toBe(nav.target);
    expect(path.some((p) => p.x > -3 && p.x < 3 && p.z > -0.5 && p.z < 0.5)).toBe(false);
  });

  it('gives the prince the first step toward an enemy behind a pillar', () => {
    const nav = field([{ id: 'p', kind: 'pillar', x: 0, z: 0, r: 1.5 }]);
    updateNav(nav, 0, 3);
    const wp = { x: 0, z: 0 };
    expect(stepTowardFromTarget(nav, 0, -3, wp)).toBe(true);
    expect(Math.hypot(wp.x - 0, wp.z - 3)).toBeLessThan(1); // adjacent to his cell
    expect(clearWalk([{ x: 0, z: 0, r: 1.5 }], [], 0, 3, 0, -3, 0.45)).toBe(false);
    expect(clearWalk([{ x: 0, z: 0, r: 1.5 }], [], 3, 3, 3, -3, 0.45)).toBe(true);
    expect(segmentHitsRect(-5, 0, 5, 0, -1, -1, 1, 1)).toBe(true);
    expect(segmentHitsRect(-5, 2, 5, 2, -1, -1, 1, 1)).toBe(false);
  });
});

describe('enemies use it', () => {
  it('a dancer wedged behind a pocket of pillars comes round and attacks', () => {
    // the layout of a soak-test stall: the straight way is a 0.4 m gap she cannot fit through
    const pillars = [
      { id: 'a', kind: 'pillar', x: -2.4, z: -3.5, r: 0.9 },
      { id: 'b', kind: 'pillar', x: -4.5, z: -2.4, r: 1.08 },
      { id: 'c', kind: 'pillar', x: -5.7, z: -3.2, r: 1.2 },
    ];
    const h = harness({ chamber: emptyRoom({ obstacles: pillars, entry: { x: -4.2, z: 0.2 } }) });
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('dancer', -3.65, -4.2);
    h.run(8);
    expect(h.of('enemy-attack').filter((x) => x.id === id).length).toBeGreaterThan(0);
  });

  it('a brute walks round a gold channel to reach the prince', () => {
    const gold = { id: 'g', kind: 'gold', x0: -2, z0: -1, x1: 2, z1: 0.5, dps: 10, slow: 0.2 };
    const h = harness({ chamber: emptyRoom({ hazards: [gold], entry: { x: 3.2, z: -0.2 } }) });
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('brute', -3.2, -0.2);
    h.run(14);
    expect(h.of('enemy-attack').filter((x) => x.id === id).length).toBeGreaterThan(0);
  });

  it('a spear thrower without a line of sight moves until it has one', () => {
    const h = harness({ chamber: emptyRoom({ obstacles: [{ id: 'p', kind: 'pillar', x: 0, z: -2, r: 1.4 }], entry: { x: 0, z: 1 } }) });
    h.sim.debug.god(true);
    const id = h.sim.debug.spawn('spear', 0, -6);
    h.run(8);
    expect(h.of('telegraph').filter((x) => x.id === id).length).toBeGreaterThan(0);
  });
});
