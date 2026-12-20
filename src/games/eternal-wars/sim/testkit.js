// Test kit (COMBAT agent): a Paataala combat chamber built from balance.json and a headless run of it with the scripted bot.
// Used by calibration.test.js (and handy from a console: import { runChamber } ...). Pure and deterministic.
import BAL from '../data/balance.json';
import { createRng } from '../game/rng.js';
import { STEP } from '../game/config.js';
import { createSim } from './index.js';
import { createBot } from './bot.js';

export function octagon(w = 24, d = 18, cut = 4) {
  const x = w / 2;
  const z = d / 2;
  return [
    { x: -x + cut, z: -z }, { x: x - cut, z: -z }, { x, z: -z + cut }, { x, z: z - cut },
    { x: x - cut, z }, { x: -x + cut, z }, { x: -x, z: z - cut }, { x: -x, z: -z + cut },
  ];
}

/** An empty 24 x 18 m Paataala room with the prince in the middle (unit tests add what they need). */
export function emptyRoom(extra = {}) {
  return { id: 'room', seed: 1, realm: 'paataala', kind: 'combat', floor: octagon(), obstacles: [], hazards: [], entry: { x: 0, z: 0 }, exits: [], stations: [], waves: [], boss: null, decor: {}, ...extra };
}

/** Neutral actions (aim up the screen); pass overrides for one step. */
export function actions(over = {}) {
  return { moveX: 0, moveZ: 0, aimX: 0, aimZ: -1, aiming: true, strike: false, dash: false, cast: false, interact: false, pause: false, special: false, specialReleased: false, ...over };
}

/**
 * A sim with an event log: h.sim, h.events [{type, d, t}], h.run(seconds, (a, stepIndex, sim) => void) feeding actions each step,
 * h.of(type) -> payloads of that type.
 */
export function harness({ seed = 1, chamber = emptyRoom(), mods = null } = {}) {
  const events = [];
  const h = { sim: null, events };
  h.sim = createSim({ rng: createRng(seed), emit: (type, d) => events.push({ type, d, t: h.sim ? h.sim.state.time : 0 }) });
  if (mods) h.sim.setMods(mods);
  h.sim.loadChamber(chamber);
  h.run = (seconds, fn) => {
    const n = Math.round(seconds / STEP);
    for (let i = 0; i < n; i++) {
      const a = actions();
      if (fn) fn(a, i, h.sim);
      h.sim.step(STEP, a);
    }
  };
  h.of = (type) => events.filter((e) => e.type === type).map((e) => e.d);
  return h;
}

/** Enemy budget of a Paataala chamber at `depth` (1-based), split into `waves` waves of Asura (balance.json points). */
export function composeWaves(rng, depth = 2, waves = 3) {
  const pts = BAL.combat.enemy_points;
  const kinds = ['spear', 'brute', 'dancer'];
  let budget = Math.round(BAL.combat.budget.base + BAL.combat.budget.per_chamber * depth);
  const out = [];
  for (let w = 0; w < waves; w++) {
    let left = w === waves - 1 ? budget : Math.round(budget / (waves - w));
    budget -= left;
    const list = [];
    while (left >= 2) {
      const fit = kinds.filter((k) => pts[k] <= left);
      const kind = fit[Math.floor(rng() * fit.length)];
      list.push(kind);
      left -= pts[kind];
    }
    budget += left; // a point that did not fit rolls into the next wave
    out.push(list);
  }
  return out;
}

/** A 24 x 18 m octagon like the concept art: two pillars, a molten-gold channel on each side, the entry at the bottom. */
export function testChamber(rng, depth = 2) {
  const entry = { x: 0, z: 7 };
  const kinds = composeWaves(rng, depth, 3);
  const waves = kinds.map((list) =>
    list.map((kind) => {
      let x = 0;
      let z = 0;
      for (let i = 0; i < 20; i++) {
        x = -9 + rng() * 18;
        z = -7 + rng() * 10;
        if (Math.hypot(x - entry.x, z - entry.z) > 6) break;
      }
      return { kind, x, z };
    }),
  );
  return {
    id: `test-paataala-${depth}`, seed: 1, realm: 'paataala', kind: 'combat', floor: octagon(),
    obstacles: [{ id: 'p1', kind: 'pillar', x: -5, z: -1, r: 0.8, h: 3 }, { id: 'p2', kind: 'pillar', x: 5, z: 1.5, r: 0.8, h: 3 }],
    hazards: [
      { id: 'g1', kind: 'gold', x0: -12, z0: -3, x1: -10.6, z1: 3, dps: 10, slow: 0.2 },
      { id: 'g2', kind: 'gold', x0: 10.6, z0: -3, x1: 12, z1: 3, dps: 10, slow: 0.2 },
    ],
    entry, exits: [{ id: 'a', x: 0, z: -9, fx: 0, fz: -1 }], stations: [], waves, boss: null, decor: { variant: 0 },
  };
}

/** A random convex room (6-10 sides), 0-5 pillars, sometimes gold channels: for soak tests of the AI and collision. */
export function randomRoom(rng, depth = 2) {
  const n = 6 + Math.floor(rng() * 5);
  const w = 9 + rng() * 6;
  const d = 7 + rng() * 4;
  const floor = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.1;
    floor.push({ x: Math.cos(a) * w, z: Math.sin(a) * d });
  }
  const obstacles = [];
  const np = Math.floor(rng() * 6);
  for (let i = 0; i < np; i++) obstacles.push({ id: `p${i}`, kind: 'pillar', x: -w * 0.6 + rng() * w * 1.2, z: -d * 0.6 + rng() * d, r: 0.5 + rng() * 0.8 });
  const hazards = [];
  if (rng() < 0.7) hazards.push({ id: 'g1', kind: 'gold', x0: -w * 0.9, z0: -2, x1: -w * 0.75, z1: 2, dps: 10, slow: 0.2 });
  if (rng() < 0.5) hazards.push({ id: 'g2', kind: 'gold', x0: -2, z0: -1, x1: 2, z1: 0.5, dps: 10, slow: 0.2 });
  const waves = composeWaves(rng, depth, 3).map((l) => l.map((kind) => ({ kind, x: -w * 0.7 + rng() * w * 1.4, z: -d * 0.8 + rng() * d * 0.9 })));
  return { id: 'random', seed: 1, realm: 'paataala', kind: 'combat', floor, obstacles, hazards, entry: { x: 0, z: d * 0.7 }, exits: [], stations: [], waves, boss: null, decor: {} };
}

/**
 * Play one chamber with the bot. The next wave arrives `waveDelay` s after the previous one is dead (the RUN agent's flow does the same).
 * Returns { time, damage, pressure, cleared, dead, kills, hitsTaken, bySource }.
 */
export function runChamber({ seed = 1, skill = 'average', depth = 2, maxTime = 150, waveDelay = 1.2, mods = null, chamber = null, onStep = null } = {}) {
  const rng = createRng(seed);
  let pending = -1;
  let hitsTaken = 0;
  let blocked = 0;
  let telegraphs = 0;
  const bySource = {};
  const tgByKind = {};
  const aliveByKind = {};
  const sim = createSim({
    rng: rng.fork('sim'),
    emit: (type, d) => {
      if (type === 'wave-clear') pending = waveDelay;
      if (type === 'telegraph') {
        telegraphs++;
        tgByKind[d.kind] = (tgByKind[d.kind] || 0) + 1;
      }
      if (type === 'hit' && d.target === 'enemy' && d.blocked) blocked++;
      if (type === 'hit' && d.target === 'player') {
        hitsTaken++;
        bySource[d.source] = (bySource[d.source] || 0) + d.amount;
      }
    },
  });
  if (mods) sim.setMods(mods);
  sim.loadChamber(chamber || testChamber(rng.fork('chamber'), depth));
  sim.setPlayer({ hp: BAL.combat.player.health, maxHp: BAL.combat.player.health });
  const bot = createBot({ rng: rng.fork('bot'), skill });
  sim.spawnNextWave();
  let t = 0;
  while (t < maxTime && !sim.state.cleared && sim.state.player.alive) {
    if (pending > 0) {
      pending -= STEP;
      if (pending <= 0) sim.spawnNextWave();
    }
    sim.step(STEP, bot.update(sim, STEP));
    if (onStep) onStep(sim);
    for (const e of sim.state.enemies) if (e.alive && e.spawn >= 1) aliveByKind[e.kind] = (aliveByKind[e.kind] || 0) + STEP;
    t += STEP;
  }
  const damage = sim.stats().damageTaken;
  return { time: t, damage, pressure: damage / t, cleared: sim.state.cleared, dead: !sim.state.player.alive, kills: sim.stats().kills, hitsTaken, bySource, blocked, telegraphs, tgByKind, aliveByKind };
}
