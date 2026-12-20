// Chamber generators (RUN agent): the hall of Yama, the Paataala arrival and the combat chambers. PURE: no three, no DOM,
// every random number from a seeded rng (game/rng.js), so a seed always makes the same chamber.
// Chamber data contract: ARCHITECTURE.md "Chamber data". Additions (all optional for readers):
//   chamber.reward    { type, kind, giver?, side?, elite } the reward behind the door that led here (placed when cleared)
//   chamber.rewardAt  { x, z } where that reward appears
//   chamber.depth     chamber number in the realm (arrival 0, combat 1..3)
//   exits[].sealed    true on the slice's last gate (it never opens)
//   stations[]        + fx, fz (which way the NPC / prop faces), solid (a collider of radius r), name;
//                     hall ids pool / throne / desk / rack / gate / wheel; arrival: vishasura
import BAL from '../data/balance.json';
import { createRng } from '../game/rng.js';

export const ENEMY_KINDS = Object.freeze(['spear', 'dancer', 'brute']);
export const POINTS = BAL.combat.enemy_points;

/** An octagon centred on (0, 0): w wide (x), d deep (z), corners cut by `cut`. Points in order around the edge. */
export function octagon(w = 24, d = 18, cut = 4) {
  const x = w / 2;
  const z = d / 2;
  return [
    { x: -x + cut, z: -z }, { x: x - cut, z: -z }, { x, z: -z + cut }, { x, z: z - cut },
    { x: x - cut, z }, { x: -x + cut, z }, { x: -x, z: z - cut }, { x: -x, z: -z + cut },
  ];
}

/** True when (x, z) is inside the convex polygon and at least `margin` metres from every edge (either winding). */
export function insideConvex(poly, x, z, margin = 0) {
  if (!poly || poly.length < 3) return true;
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area += a.x * b.z - b.x * a.z;
  }
  const s = Math.sign(area) || 1;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const cross = ((b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x)) * s;
    if (cross / len < margin) return false;
  }
  return true;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const inRect = (h, x, z, pad = 0) => x >= h.x0 - pad && x <= h.x1 + pad && z >= h.z0 - pad && z <= h.z1 + pad;

/** Enemy points budget for a chamber (balance.json combat.budget, x1.5 for elite). */
export function budgetFor(depth, elite = false) {
  const b = BAL.combat.budget;
  return (b.base + b.per_chamber * depth) * (elite ? BAL.run.elite.budget_multiplier : 1);
}

/** How many waves a budget is split into: ceil(budget / points_per_wave), 1..3 in slice 1. */
export function waveCountFor(budget) {
  return Math.max(1, Math.min(3, Math.ceil(budget / BAL.combat.waves.points_per_wave)));
}

// how often each kind is picked while filling a wave; the first chamber leans on spear throwers to teach reading attacks
function kindWeights(depth) {
  if (depth <= 1) return { spear: 3, dancer: 2, brute: 1 };
  if (depth === 2) return { spear: 2, dancer: 2, brute: 1.5 };
  return { spear: 2, dancer: 2, brute: 2 };
}

function weightedPick(rng, weights) {
  const keys = Object.keys(weights);
  let total = 0;
  for (const k of keys) total += weights[k];
  let x = rng() * total;
  for (const k of keys) {
    x -= weights[k];
    if (x <= 0) return k;
  }
  return keys[keys.length - 1];
}

/** Split a points budget into waves of enemy kinds: [[kind, ...], ...]. Each wave gets about budget / waves points. */
export function planWaves(rng, budget, depth = 1) {
  const n = waveCountFor(budget);
  const weights = kindWeights(depth);
  const waves = [];
  let cum = 0;
  for (let i = 0; i < n; i++) {
    const end = (budget * (i + 1)) / n;
    const wave = [];
    while (cum < end - 1) {
      const room = end - cum + 1;
      const fits = {};
      for (const k of ENEMY_KINDS) if (POINTS[k] <= room) fits[k] = weights[k];
      if (!Object.keys(fits).length) break;
      const k = weightedPick(rng, fits);
      wave.push(k);
      cum += POINTS[k];
    }
    if (!wave.length) {
      wave.push('spear');
      cum += POINTS.spear;
    }
    waves.push(wave);
  }
  return waves;
}

/** Door positions on the far wall (z = -d/2), evenly spread, ids a, b, c. */
export function farWallExits(d, count, spread = 5.5) {
  const xs = count === 1 ? [0] : count === 2 ? [-spread * 0.75, spread * 0.75] : [-spread, 0, spread];
  const ids = ['a', 'b', 'c'];
  return xs.map((x, i) => ({ id: ids[i], x: Math.round(x * 100) / 100, z: -d / 2, fx: 0, fz: -1 }));
}

// obstacle layouts for a ~24 x 18 room, before jitter and validation (Paataala: broken pillars, serpent statues, rubble, braziers)
const LAYOUTS = {
  pillars: () => [[-5.5, -4, 'pillar', 0.8, 3.6], [5.5, -4, 'pillar', 0.8, 3.6], [-5.5, 2.2, 'pillar', 0.8, 3.6], [5.5, 2.2, 'pillar', 0.8, 3.6]],
  statues: (rng) => [[-6.5, -2, 'statue', 1.0, 3.2], [6.5, -2, 'statue', 1.0, 3.2], [rng.range(-3, 3), 2.5, 'rubble', 0.7, 0.9]],
  braziers: () => [[-4.2, -5, 'brazier', 0.5, 1.4], [4.2, -5, 'brazier', 0.5, 1.4], [-7.5, 1.5, 'pillar', 0.8, 3.4], [7.5, 1.5, 'pillar', 0.8, 3.4]],
  ruins: (rng) => Array.from({ length: rng.int(3, 5) }, () => [rng.range(-8, 8), rng.range(-5, 3), 'rubble', rng.range(0.6, 1.1), rng.range(0.7, 1.5)]),
  open: () => [[-8, -1, 'pillar', 0.8, 3.6], [8, -1, 'pillar', 0.8, 3.6]],
};
export const LAYOUT_NAMES = Object.freeze(Object.keys(LAYOUTS));

function placeObstacles(rng, floor, layout, keepClear) {
  const out = [];
  for (const [x0, z0, kind, r, h] of LAYOUTS[layout](rng)) {
    const x = x0 + rng.range(-0.5, 0.5);
    const z = z0 + rng.range(-0.5, 0.5);
    const o = { id: `o${out.length + 1}`, kind, x: round2(x), z: round2(z), r: round2(r), h: round2(h) };
    if (!insideConvex(floor, o.x, o.z, o.r + 1.2)) continue;
    if (keepClear.some((p) => dist(p, o) < o.r + p.r)) continue;
    if (out.some((q) => dist(q, o) < q.r + o.r + 1.4)) continue;
    out.push(o);
  }
  return out;
}

const round2 = (v) => Math.round(v * 100) / 100;

/** A free spot for an enemy: inside the floor, clear of obstacles, hazards, the entry and the other spawns. */
function spawnPoint(rng, ch, taken, w, d) {
  const ok = (x, z) =>
    insideConvex(ch.floor, x, z, 1.0) &&
    Math.hypot(x - ch.entry.x, z - ch.entry.z) >= 6 &&
    ch.obstacles.every((o) => Math.hypot(x - o.x, z - o.z) >= o.r + 1.0) &&
    ch.hazards.every((h) => !inRect(h, x, z, 0.6)) &&
    taken.every((t) => Math.hypot(x - t.x, z - t.z) >= 1.6);
  for (let i = 0; i < 60; i++) {
    const x = round2(rng.range(-w / 2 + 1.5, w / 2 - 1.5));
    const z = round2(rng.range(-d / 2 + 1.5, d / 2 - 4.5));
    if (ok(x, z)) return { x, z };
  }
  // a crowded room: walk a fixed grid (still deterministic) and take the first free point
  for (let z = -d / 2 + 2; z <= d / 2 - 5; z += 1.1) {
    for (let x = -w / 2 + 2; x <= w / 2 - 2; x += 1.1) if (ok(x, z)) return { x: round2(x), z: round2(z) };
  }
  return { x: 0, z: round2(-d / 2 + 3) };
}

/**
 * A combat chamber of Paataala. opts: { realm, depth (1-based), elite, doors (exit count 1..3), last (the slice's sealed end), reward }.
 * Everything else comes from `seed`: the room size, the obstacle layout, a gold channel, the waves and where each enemy appears.
 */
export function combatChamber(seed, { realm = 'paataala', depth = 1, elite = false, doors = 2, last = false, reward = null, layoutSeed = null, gold = null, plate = null } = {}) {
  // a catalogue room (run/rooms.js) fixes the layout with its own layoutSeed so it can be painted once; the waves still come from `seed`.
  // Without one, a single rng draws everything in the original order (the balance tests and old seeds are unchanged).
  const lr = createRng(layoutSeed != null ? layoutSeed : seed);
  const rng = layoutSeed != null ? createRng((seed ^ 0x5bd1e995) >>> 0) : lr;
  const w = round2(lr.range(22.5, 25.5));
  const d = round2(lr.range(17, 19));
  const cut = round2(lr.range(3.5, 4.5));
  const floor = octagon(w, d, cut);
  const entry = { x: 0, z: round2(d / 2 - 1.5) };
  const exits = last ? [{ id: 'gate', x: 0, z: -d / 2, fx: 0, fz: -1, sealed: true }] : farWallExits(d, Math.max(1, Math.min(3, doors)));
  const rewardAt = { x: 0, z: -1.5 };
  const keepClear = [
    { ...entry, r: 3.5 },
    { ...rewardAt, r: 2.4 },
    ...exits.map((e) => ({ x: e.x, z: e.z, r: 3.2 })),
    { x: 0, z: d / 2 - 4, r: 2 }, // the walk up from the entry
  ];
  const layout = LAYOUT_NAMES[lr.int(0, LAYOUT_NAMES.length - 1)];
  const obstacles = placeObstacles(lr, floor, layout, keepClear);

  // Paataala's molten gold channels: a strip along one side, from the second chamber on
  const hazards = [];
  if (realm === 'paataala' && (gold != null ? gold : depth >= 2 && lr.chance(0.55))) {
    const side = lr.chance(0.5) ? -1 : 1;
    const xIn = side * (w / 2 - 3.6);
    const h = { id: 'h1', kind: 'gold', x0: round2(Math.min(xIn, xIn + side * 1.3)), x1: round2(Math.max(xIn, xIn + side * 1.3)), z0: -3, z1: 3, dps: 10, slow: 0 };
    const corners = [[h.x0, h.z0], [h.x1, h.z0], [h.x0, h.z1], [h.x1, h.z1]];
    if (corners.every(([x, z]) => insideConvex(floor, x, z, 0.3))) {
      hazards.push(h);
      for (let i = obstacles.length - 1; i >= 0; i--) if (inRect(h, obstacles[i].x, obstacles[i].z, obstacles[i].r + 0.8)) obstacles.splice(i, 1);
    }
  }

  const ch = {
    id: `${realm}-${depth}-${seed >>> 0}`,
    seed: (layoutSeed != null ? layoutSeed : seed) >>> 0, // the arena's decoration follows the layout (a painted room never moves)
    realm,
    kind: elite ? 'elite' : 'combat',
    depth,
    floor,
    obstacles,
    hazards,
    entry,
    exits,
    stations: [],
    waves: [],
    boss: null,
    reward,
    rewardAt,
    decor: { variant: lr.int(0, 3), layout, last, elite },
    plate,
  };
  const kinds = planWaves(rng, budgetFor(depth, elite), depth);
  ch.waves = kinds.map((wave) => {
    const taken = [];
    return wave.map((kind) => {
      const p = spawnPoint(rng, ch, taken, w, d);
      taken.push(p);
      return { kind, x: p.x, z: p.z };
    });
  });
  return ch;
}

/** The Paataala arrival: no enemies, Vishasura waiting beside the first blessing shrine, `doors` exits on the far wall. */
export function arrivalChamber(seed, { doors = 2, reward = null, plate = null } = {}) {
  // a painted arrival (plate) keeps one fixed decoration seed so the room matches its painting on every visit
  if (plate) seed = 7;
  const rng = createRng(seed);
  const w = 22;
  const d = 16;
  const floor = octagon(w, d, 4);
  return {
    id: `paataala-arrival-${seed >>> 0}`,
    seed: seed >>> 0,
    realm: 'paataala',
    kind: 'reward',
    depth: 0,
    floor,
    obstacles: [
      { id: 'o1', kind: 'brazier', x: -6.5, z: -4.6, r: 0.5, h: 1.4 },
      { id: 'o2', kind: 'brazier', x: 6.5, z: -4.6, r: 0.5, h: 1.4 },
      { id: 'o3', kind: 'statue', x: -8, z: 1.6, r: 0.9, h: 3.4 },
      { id: 'o4', kind: 'statue', x: 8, z: 1.6, r: 0.9, h: 3.4 },
    ],
    hazards: [],
    entry: { x: 0, z: 6.2 },
    exits: farWallExits(d, Math.max(1, Math.min(3, doors))),
    stations: [{ id: 'vishasura', name: 'Vishasura', x: -3.4, z: -2.2, r: 0.9, fx: 0.5, fz: 0.87, solid: true }],
    waves: [],
    boss: null,
    reward,
    rewardAt: { x: 2.8, z: -2.6 },
    decor: { variant: rng.int(0, 3), arrival: true },
    plate,
  };
}

/** The hall of Yama (concept 09): the pool of rebirth at the front, Yama's throne at the back, Chitragupta's desk beside it,
 *  Mayasura's weapon rack on the left wall, the Wheel of Karma on the right, the gate to Paataala on the far wall. */
export function hallChamber() {
  return {
    id: 'hall',
    seed: 1,
    realm: 'hall',
    kind: 'hall',
    depth: 0,
    floor: octagon(30, 22, 5),
    obstacles: [],
    hazards: [],
    entry: { x: 0, z: 6.5 },
    exits: [{ id: 'gate', x: -7, z: -11, fx: 0, fz: -1 }],
    stations: [
      { id: 'pool', name: 'Pool of rebirth', x: 0, z: 6.5, r: 1.8, fx: 0, fz: -1, solid: false },
      { id: 'throne', name: 'Throne of Yama', x: 0, z: -8.2, r: 2.0, fx: 0, fz: 1, solid: true },
      { id: 'desk', name: "Chitragupta's desk", x: 5.6, z: -7, r: 1.2, fx: -0.3, fz: 0.95, solid: true },
      { id: 'rack', name: "Mayasura's forge", x: -12.6, z: -1, r: 1.3, fx: 1, fz: 0, solid: true },
      { id: 'gate', name: 'Gate to Paataala', x: -7, z: -10.4, r: 1.5, fx: 0, fz: 1, solid: false },
      { id: 'wheel', name: 'Wheel of Karma', x: 12.6, z: -1, r: 1.6, fx: -1, fz: 0, solid: true },
    ],
    waves: [],
    boss: null,
    reward: null,
    rewardAt: null,
    decor: { variant: 0 },
    plate: 'hall',
  };
}
