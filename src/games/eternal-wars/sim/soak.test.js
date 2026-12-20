// Soak (COMBAT agent): the AI, pathing and collision in rooms nobody designed. The RUN agent generates chambers; whatever convex room,
// pillars and gold it makes, every fight must finish, nobody may leave the floor and no number may go NaN.
import { describe, expect, it } from 'vitest';
import { createRng } from '../game/rng.js';
import { buildFloor, floorDistance } from './geom.js';
import { randomRoom, runChamber } from './testkit.js';

describe('soak: random rooms', () => {
  it('every chamber finishes, bodies stay on the floor, numbers stay finite', () => {
    let worst = Infinity;
    let finite = true;
    let longest = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const room = randomRoom(createRng(seed * 7919).fork('room'), 1 + (seed % 3));
      const floor = buildFloor(room.floor);
      const r = runChamber({
        seed,
        skill: seed % 2 ? 'average' : 'novice',
        chamber: room,
        maxTime: 180,
        onStep(sim) {
          const p = sim.state.player;
          if (!Number.isFinite(p.x + p.z + p.hp)) finite = false;
          worst = Math.min(worst, floorDistance(floor, p.x, p.z) - p.r);
          for (const e of sim.state.enemies) {
            if (!Number.isFinite(e.x + e.z + e.hp)) finite = false;
            if (e.alive) worst = Math.min(worst, floorDistance(floor, e.x, e.z) - e.r);
          }
        },
      });
      expect(r.cleared || r.dead, `seed ${seed} did not finish in 180 s`).toBe(true);
      longest = Math.max(longest, r.time);
    }
    expect(finite).toBe(true);
    expect(worst).toBeGreaterThan(-1e-6);
    expect(longest).toBeLessThan(120);
  });
});
