// Ambient souls: WHERE they stand and HOW they move (ambient lead). Pure: no three, no DOM, deterministic from the chamber (unit-tested in
// layout.test.js). render/ambient/souls.js turns the list into one instanced draw that moves them in the vertex shader.
//
// In the hall of Yama the departed (pretas) wait for judgement in its margins: a queue shuffling toward Chitragupta's desk, kneelers
// beside Yama's dais, mourners round the pool of rebirth, souls on the ghat steps by the river Vaitarani, a background crowd among the
// colonnades and lamp terraces, wisps rising from the river now and then. In Paataala lost asura shades and wisps drift in the dark
// BEYOND the arena (the far terrace behind the gates, the outer bank, the abyss below the near edge), never on the combat floor.
//
// Numbers (the reference roguelite's hub, measured; MOTION-SPEC.md 8.3): ~25 shades per screen, small (about half the hero's height),
// standing ones barely move (sway ~2 px on 2.5-3 s cycles), walkers 0.55-1.6 m/s that turn first (0.4 s) then move and wait ~5 s at a
// node, queues shuffle at 0.15-0.3 m/s, every copy out of phase.
import { insideConvex, offsetPolygon, pointsAlong, wallRuns } from '../arena/geometry.js';

/** How a soul moves (the vertex shader's `beh`). */
export const BEH = Object.freeze({ stand: 0, patrol: 1, queue: 2, drift: 3, rise: 4 });

/** The hall's stations when the chamber does not place them (render/arena/hall.js HALL_DEFAULTS, the run's hallChamber). */
const HALL_AT = Object.freeze({
  pool: { x: 0, z: 6.5, r: 1.8 },
  throne: { x: 0, z: -8.2, r: 2 },
  desk: { x: 5.6, z: -7, r: 1.2 },
  rack: { x: -12.6, z: -1, r: 1.3 },
  gate: { x: -7, z: -10.4, r: 1.5 },
  wheel: { x: 12.6, z: -1, r: 1.6 },
});

/** The cells of each realm's atlas by pose (atlas.gen.js order) and which way each painted figure faces (-1 left, 0 front, 1 right). */
export const CELLS = Object.freeze({
  hall: Object.freeze({
    pray: [0, 8], drift: [1, 9], kneel: [2, 10], old: [3, 11], child: [4, 12], sit: [5, 13], diya: [6, 14], float: [7, 15],
  }),
  paataala: Object.freeze({ hulk: [0], thin: [1], naga: [2], imp: [3], wisp: [4], twins: [5] }),
});
export const CELL_FACING = Object.freeze({
  hall: Object.freeze([0, -1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 1, 0]),
  paataala: Object.freeze([0, 1, 0, 0, 0, 0]),
});

/** A small deterministic random stream (mulberry32). Pure. */
export function rngOf(seed = 1) {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Screen-right on the floor (the view is turned 45 degrees: game/config.js VIEW_RIGHT). */
const RX = Math.SQRT1_2;
const RZ = -Math.SQRT1_2;
/** +1 when going from a to b moves right on the screen, -1 left. Pure. */
export const screenDir = (ax, az, bx, bz) => ((bx - ax) * RX + (bz - az) * RZ >= 0 ? 1 : -1);
/** Depth toward the camera (it sits toward +x +z): bigger is nearer. Pure. */
export const depthOf = (x, z) => (x + z) * Math.SQRT1_2;

/**
 * One soul. `at` = { x, z } (a stander) or a path { ax, az, bx, bz, cx?, cz? } (a quadratic curve a -> c -> b). Defaults fill the rest.
 * Fields the shader reads: a, b, c (path), y (ground), h (m: the height of a standing soul of this sheet), cell, beh, seed, p0..p3
 * (per behaviour, see souls.js), alpha, face (+-1 the way it looks), tint (0 | 1: the realm's two palettes), shadow (bool), rank
 * (lower = kept on the low tiers).
 */
function soul(o) {
  const ax = o.ax ?? o.x;
  const az = o.az ?? o.z;
  const bx = o.bx ?? ax;
  const bz = o.bz ?? az;
  return {
    ax, az, bx, bz,
    cx: o.cx ?? (ax + bx) / 2,
    cz: o.cz ?? (az + bz) / 2,
    y: o.y ?? 0,
    h: o.h ?? 1,
    cell: o.cell ?? 0,
    beh: o.beh ?? BEH.stand,
    seed: o.seed ?? 0,
    p0: o.p0 ?? 0,
    p1: o.p1 ?? 0,
    p2: o.p2 ?? 0,
    p3: o.p3 ?? 0,
    alpha: o.alpha ?? 1,
    face: o.face ?? 1,
    tint: o.tint ?? 0,
    shadow: o.shadow ?? true,
    rank: o.rank ?? 1,
    group: o.group || '',
  };
}

const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];
/** The way a figure painted facing `natural` should be flipped to look toward screen direction `dir` (+-1); front-facing ones flip at random. */
function faceFor(realm, cell, dir, r) {
  const nat = CELL_FACING[realm][cell] || 0;
  if (!nat) return r() < 0.5 ? 1 : -1;
  return dir * nat >= 0 ? 1 : -1;
}

/** A stander's params: a turn now and then for some of them (p0 = its cycle s, 0 = never) and a phase (p1, s). */
function standParams(r, turns = 0.5) {
  return { p0: r() < turns ? 9 + r() * 12 : 0, p1: r() * 40 };
}

/** The hall of Yama's souls (all of them, ranked). ch: the hall chamber (floor, stations, seed). Pure. */
export function hallSouls(ch) {
  const r = rngOf((ch.seed || 1) * 31 + 17);
  const poly = ch.floor;
  const st = (id) => (ch.stations || []).find((s) => s.id === id) || HALL_AT[id];
  const C = CELLS.hall;
  const out = [];
  const H = () => (r() < 0.15 ? 1.55 + r() * 0.2 : 1.22 + r() * 0.24); // m: ~0.7 of the prince, a few taller (slim shrouds read small)
  const tint = () => (r() < 0.7 ? 0 : 1);
  const add = (o) => {
    const s = soul({ seed: r(), tint: tint(), h: H(), ...o });
    out.push(s);
    return s;
  };
  const near = (x, z, id, d) => {
    const s = st(id);
    return s && Math.hypot(s.x - x, s.z - z) < (s.r || 1.5) + d;
  };

  // 1. the queue to Chitragupta: a line shuffling along the far-right corner toward the side of his desk (a judged soul fades into the
  // desk at the head, a new one fades in at the tail)
  const desk = st('desk');
  if (desk) {
    // (from the right corner, clear of the Wheel of Karma, to the desk's right side)
    const hx = desk.x + 2.0;
    const hz = desk.z + 0.6;
    const tx = desk.x + 6.3;
    const tz = desk.z + 0.1;
    const N = 6;
    const slot = 7.6; // s per slot: ~0.9 m in ~3.6 s (0.25 m/s), then a wait
    const dir = screenDir(tx, tz, hx, hz);
    for (let i = 0; i < N; i++) {
      const cell = pick(r, [C.pray[0], C.pray[1], C.old[0], C.old[1], C.child[0], C.diya[0], C.diya[1], C.drift[0], C.drift[1]]);
      add({ group: 'queue', ax: tx, az: tz, bx: hx, bz: hz, cx: desk.x + 4.3, cz: desk.z - 0.7, beh: BEH.queue, cell, p0: slot, p1: i, p2: N, face: faceFor('hall', cell, dir, r), rank: i % 2 ? 0.4 : 0.1 });
    }
  }

  // 2. supplicants before Yama: kneeling at the carved buffalo's head, left of the dais (Chitragupta's desk is on the right), and two
  // who stand praying a step behind them
  const throne = st('throne');
  if (throne) {
    const spots = [
      [-4.2, 3.7, 'kneel'], [-3.0, 4.4, 'kneel'], [-5.2, 4.5, 'sit'], [-5.7, 3.1, 'pray'], [-4.4, 5.4, 'pray'],
    ];
    spots.forEach(([dx, dz, pose], k) => {
      const x = throne.x + dx;
      const z = throne.z + dz;
      if (near(x, z, 'gate', 1.2) || !insideConvex(poly, x, z)) return;
      const cell = C[pose][k % 2];
      add({ group: 'throne', x, z, cell, face: faceFor('hall', cell, screenDir(x, z, throne.x, throne.z), r), ...standParams(r, 0.2), rank: k < 2 ? 0.2 : 1.3 });
    });
  }

  // 3. mourners round the pool of rebirth (its near half and sides, a respectful distance out), facing the water
  const pool = st('pool');
  if (pool) {
    const ring = [[12, 'kneel'], [58, 'sit'], [104, 'pray'], [150, 'old'], [196, 'child'], [-28, 'diya']];
    ring.forEach(([deg, pose], k) => {
      const a = (deg * Math.PI) / 180;
      const rad = (pool.r || 1.8) + 2.35 + r() * 0.5;
      const x = pool.x + Math.cos(a) * rad;
      const z = pool.z + Math.sin(a) * rad;
      if (!insideConvex(poly, x, z)) return;
      const cell = C[pose][r() < 0.5 ? 0 : 1];
      add({ group: 'pool', x, z, cell, face: faceFor('hall', cell, screenDir(x, z, pool.x, pool.z), r), ...standParams(r, 0.3), rank: k < 3 ? 0.15 : 1.1 });
    });
  }

  // 4. the ghat steps down to the river (near sides): souls on the second and third steps, some pacing along them
  const ghat = wallRuns(poly).filter((w) => w.side === 'near');
  for (const run of ghat) {
    const tx = (run.x1 - run.x0) / run.len;
    const tz = (run.z1 - run.z0) / run.len;
    for (const p of pointsAlong(run, 3.3, 1.4)) {
      const k = r() < 0.55 ? 1 : 2;
      const o = 1.0 + 0.55 * k + (r() - 0.5) * 0.2;
      const y = -0.1 - 0.22 * k;
      const x = p.x + run.nx * o + tx * (r() - 0.5) * 1.2;
      const z = p.z + run.nz * o + tz * (r() - 0.5) * 1.2;
      if (r() < 0.4) {
        const len = 1.6 + r() * 1.6;
        const dir = screenDir(x, z, x + tx, z + tz);
        const cell = pick(r, [C.drift[0], C.drift[1], C.pray[1], C.old[1]]);
        add({ group: 'ghat', ax: x, az: z, bx: x + tx * len, bz: z + tz * len, y, beh: BEH.patrol, cell, p0: 0.55 + r() * 0.35, p1: r() * 30, p2: 4 + r() * 2.5, face: faceFor('hall', cell, dir, r), rank: 0.6 + r() * 0.8 });
      } else {
        const cell = pick(r, [C.pray[0], C.pray[1], C.kneel[0], C.sit[1], C.diya[1], C.child[1], C.old[0]]);
        add({ group: 'ghat', x, z, y, cell, face: faceFor('hall', cell, r() < 0.5 ? 1 : -1, r), ...standParams(r), rank: 0.6 + r() * 1.5 });
      }
    }
  }

  // 5. the background crowd: among the lamps and colonnades beyond the far edges, and on the lamp terraces (fainter: the haze)
  const gate = st('gate');
  const rack = st('rack');
  const minZ = Math.min(...poly.map((p) => p.z));
  const xs = poly.map((p) => p.x);
  for (const [d, step, alpha] of [[1.55, 2.4, 0.92], [4.9, 3.0, 0.8]]) {
    for (const run of wallRuns(offsetPolygon(poly, d))) {
      if (run.side !== 'far') continue;
      const tx = (run.x1 - run.x0) / run.len;
      const tz = (run.z1 - run.z0) / run.len;
      for (const p of pointsAlong(run, step, 1.0)) {
        const x = p.x + tx * (r() - 0.5) * 0.9 + run.nx * (r() - 0.5) * 0.5;
        const z = p.z + tz * (r() - 0.5) * 0.9 + run.nz * (r() - 0.5) * 0.5;
        if (gate && Math.abs(x - gate.x) < 4.2 && z < gate.z + 1) continue; // the great gate
        if (rack && Math.abs(z - rack.z) < 2.6 && x < rack.x) continue; // behind the forge
        if (r() < 0.25) continue;
        if (r() < 0.22) {
          const len = 2 + r() * 2;
          const dir = r() < 0.5 ? 1 : -1;
          const cell = pick(r, [C.drift[0], C.drift[1], C.old[0], C.pray[0]]);
          add({ group: 'far', ax: x, az: z, bx: x + tx * len * dir, bz: z + tz * len * dir, y: -0.1, beh: BEH.patrol, cell, p0: 0.5 + r() * 0.4, p1: r() * 30, p2: 4.5 + r() * 2, alpha, face: faceFor('hall', cell, screenDir(x, z, x + tx * dir, z + tz * dir), r), rank: 0.9 + r() * 2.2 });
        } else {
          const cell = pick(r, [C.pray[0], C.pray[1], C.kneel[0], C.kneel[1], C.old[1], C.sit[0], C.child[0], C.diya[0], C.drift[1]]);
          add({ group: 'far', x, z, y: -0.1, cell, alpha, face: faceFor('hall', cell, r() < 0.5 ? 1 : -1, r), ...standParams(r), rank: 0.6 + r() * 2.0 });
        }
      }
    }
  }
  // the lamp terraces behind the far edge (three steps up: hall.js "far terraces"): a few souls on the first two
  for (let k = 0; k < 2; k++) {
    const z = minZ - 3.8 - k * 1.3 - 0.75;
    const y = 0.2 + k * 0.45;
    for (let x = Math.min(...xs) - 3 + r() * 3; x <= Math.max(...xs) + 3; x += 4.2 + r() * 3) {
      if (gate && Math.abs(x - gate.x) < 4.6) continue;
      const cell = pick(r, [C.pray[0], C.pray[1], C.sit[0], C.kneel[1], C.diya[1]]);
      add({ group: 'terrace', x, z, y, cell, alpha: 0.75, face: faceFor('hall', cell, r() < 0.5 ? 1 : -1, r), ...standParams(r), rank: 2.4 + r() * 1.2 });
    }
  }

  // 6. a few by the side walls (left: past the forge; right: by the Wheel of Karma)
  const wheel = st('wheel');
  const sides = [];
  if (rack) sides.push([rack.x - 1.1, rack.z + 4.6, 'pray'], [rack.x + 0.4, rack.z + 6.4, 'old'], [rack.x - 0.9, rack.z - 4.4, 'kneel']);
  if (wheel) sides.push([wheel.x + 0.7, wheel.z + 4.4, 'sit'], [wheel.x - 0.4, wheel.z + 6.0, 'pray'], [wheel.x + 0.9, wheel.z - 3.4, 'child']);
  sides.forEach(([x, z, pose], k) => {
    if (!insideConvex(poly, x, z) || near(x, z, 'pool', 1.5)) return;
    const cell = C[pose][k % 2];
    add({ group: 'side', x, z, cell, face: faceFor('hall', cell, r() < 0.5 ? 1 : -1, r), ...standParams(r), rank: 0.9 + r() * 1.2 });
  });

  // 7. walkers crossing the open hall now and then (turn, glide over at a walk, wait ~5 s, turn back): the room's own traffic
  const walks = [
    [-9.0, 2.5, -4.6, -2.6], [4.6, 2.2, 9.4, 4.6], [-6.6, 7.6, -3.9, 9.3], [2.8, 9.4, 6.4, 7.6], [-10.2, -6.4, -6.0, -5.0],
  ];
  walks.forEach(([ax, az, bx, bz], k) => {
    if (!insideConvex(poly, ax, az) || !insideConvex(poly, bx, bz)) return;
    if (['pool', 'throne', 'desk', 'rack', 'gate', 'wheel'].some((id) => near(ax, az, id, 0.8) || near(bx, bz, id, 0.8))) return;
    const cell = pick(r, [C.drift[0], C.drift[1], C.pray[0], C.old[1], C.diya[0]]);
    const back = r() < 0.5;
    const [x0, z0, x1, z1] = back ? [bx, bz, ax, az] : [ax, az, bx, bz];
    add({ group: 'walk', ax: x0, az: z0, bx: x1, bz: z1, beh: BEH.patrol, cell, p0: 0.6 + r() * 0.35, p1: r() * 30, p2: 4 + r() * 2.5, face: faceFor('hall', cell, screenDir(x0, z0, x1, z1), r), rank: k < 2 ? 0.35 : 0.9 + r() * 0.8 });
  });

  // 8. now and then a soul-wisp rises out of the river and fades (beyond the near sides, between the mooring posts)
  for (const run of ghat) {
    for (const p of pointsAlong(run, 7, 2)) {
      const o = 3.4 + r() * 2.4;
      const x = p.x + run.nx * o;
      const z = p.z + run.nz * o;
      add({ group: 'river', ax: x, az: z, bx: x + (r() - 0.5) * 1.2, bz: z + (r() - 0.5) * 1.2, y: -1.2, h: 0.8 + r() * 0.25, beh: BEH.rise, cell: C.float[r() < 0.5 ? 0 : 1], p0: 13 + r() * 12, p1: r(), p2: 1.7 + r() * 0.6, p3: 0.42, alpha: 0.85, shadow: false, face: r() < 0.5 ? 1 : -1, rank: 0.8 + r() * 1.5 });
    }
  }
  return out;
}

/** Paataala's lost shades (all, ranked): beyond the far wall, on the outer bank, in the abyss under the near edge. Never on the floor. Pure. */
export function paataalaSouls(ch, { arrival = false } = {}) {
  const r = rngOf((ch.seed || 1) * 53 + 29);
  const poly = ch.floor;
  const C = CELLS.paataala;
  const out = [];
  const xs = poly.map((p) => p.x);
  const zs = poly.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const add = (o) => {
    const s = soul({ seed: r(), tint: r() < 0.5 ? 0 : 1, ...o });
    out.push(s);
    return s;
  };
  const shade = () => pick(r, [C.hulk[0], C.thin[0], C.thin[0], C.naga[0], C.imp[0]]);
  const wisp = () => pick(r, [C.wisp[0], C.twins[0]]);
  // a drifting shade: crosses from a to b over `period` s (fading in and out at the ends), hovering `hover` m, bobbing slowly
  const drift = (group, ax, az, bx, bz, y, rank, o = {}) => {
    const cell = o.cell ?? shade();
    const wispy = cell >= 4;
    add({
      group, ax, az, bx, bz, cx: (ax + bx) / 2 + (r() - 0.5) * 1.5, cz: (az + bz) / 2 + (r() - 0.5) * 1.5, y,
      h: wispy ? 1.3 + r() * 0.4 : 1.45 + r() * 0.4, beh: BEH.drift, cell, p0: 16 + r() * 14, p1: r(), p3: wispy ? 0.5 + r() * 0.5 : 0.25 + r() * 0.3,
      alpha: o.alpha ?? 0.85, shadow: o.shadow ?? false, face: faceFor('paataala', cell, screenDir(ax, az, bx, bz), r), rank,
    });
  };

  // 1. behind the far wall: the raised terrace and its ruined colonnade (paataala.js "the far side beyond the wall", top at y 0.4)
  for (let i = 0; i < 8; i++) {
    const z = minZ - 2.4 - r() * 2.2;
    const x0 = minX - 3 + r() * (maxX - minX + 6);
    const len = 4 + r() * 5;
    const dir = r() < 0.5 ? 1 : -1;
    drift('far', x0, z, x0 + len * dir, z + (r() - 0.5) * 1.2, 0.4, i < 2 ? 0.2 : 1 + r() * 1.5, { cell: i % 4 === 3 ? wisp() : undefined });
  }
  // 2. the outer side beyond the -x wall: the outer bank (combat rooms: past the gold river) or the depths (the arrival ledge)
  for (let i = 0; i < 6; i++) {
    const z0 = minZ - 2 + r() * (maxZ - minZ + 4);
    const len = 4 + r() * 4;
    const dir = r() < 0.5 ? 1 : -1;
    if (arrival) drift('side', minX - 3.2 - r() * 2.5, z0, minX - 3.4 - r() * 2.5, z0 + len * dir, -1.6 - r() * 1.6, 0.5 + r() * 1.6, { cell: r() < 0.5 ? wisp() : undefined });
    else drift('side', minX - 4.4 - r() * 1.0, z0, minX - 4.6 - r() * 1.0, z0 + len * dir, 0, i < 1 ? 0.3 : 0.9 + r() * 1.6);
  }
  // 3. the abyss under the near edge (+z, and +x on the arrival ledge): wisps rising out of the dark and shades drifting below the rim
  // (kept high enough to show: the view reaches only ~2 m of screen below the room)
  const nearRuns = wallRuns(poly).filter((w) => w.side === 'near' && (arrival || w.nz > 0.5 || (w.nx > 0.3 && w.nz > 0.3)));
  for (const run of nearRuns) {
    const tx = (run.x1 - run.x0) / run.len;
    const tz = (run.z1 - run.z0) / run.len;
    for (const p of pointsAlong(run, 2.3, 1.0)) {
      const o = 1.9 + r() * 1.6;
      const x = p.x + run.nx * o;
      const z = p.z + run.nz * o;
      if (r() < 0.55) {
        add({ group: 'abyss', ax: x, az: z, bx: x + tx * (r() - 0.5) * 2, bz: z + tz * (r() - 0.5) * 2, y: -4.2, h: 1.3 + r() * 0.35, beh: BEH.rise, cell: wisp(), p0: 9 + r() * 8, p1: r(), p2: 2.8 + r() * 1.0, p3: 0.6, alpha: 0.8, shadow: false, face: r() < 0.5 ? 1 : -1, rank: 0.3 + r() * 1.6 });
      } else {
        const len = 3 + r() * 3;
        const dir = r() < 0.5 ? 1 : -1;
        drift('abyss', x, z, x + tx * len * dir, z + tz * len * dir, -1.5 - r() * 0.9, 0.5 + r() * 1.8);
      }
    }
  }
  // 4. combat rooms: the near outer bank past the +x gold river (low broken pillars), shades walking its length
  if (!arrival) {
    for (let i = 0; i < 3; i++) {
      const z0 = minZ + r() * (maxZ - minZ);
      const len = 4 + r() * 4;
      const dir = r() < 0.5 ? 1 : -1;
      drift('bank', maxX + 4.4 + r() * 0.9, z0, maxX + 4.5 + r() * 0.9, z0 + len * dir, 0, 1 + r() * 1.6);
    }
  }
  return out;
}

/**
 * The souls a tier draws: the `count` best ranked (ties broken by the stable order they were laid out in), then sorted far-to-near so the
 * one draw blends them back to front (the camera never turns: the order holds while they move a little). Pure.
 */
export function chooseSouls(list, count) {
  const n = Math.max(0, Math.min(list.length, Math.floor(count || 0)));
  const ranked = list.map((s, i) => [s.rank, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, n).map(([, i]) => list[i]);
  return ranked.sort((a, b) => depthOf(a.cx, a.cz) - depthOf(b.cx, b.cz));
}

/** The souls of a chamber for a tier's count (hall or Paataala). Pure. */
export function soulsFor(ch, count, { arrival = false } = {}) {
  if (!ch?.floor?.length || !(count > 0)) return [];
  const hall = ch.realm === 'hall' || ch.kind === 'hall';
  return chooseSouls(hall ? hallSouls(ch) : paataalaSouls(ch, { arrival }), count);
}
