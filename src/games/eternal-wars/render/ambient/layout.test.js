import { describe, expect, it } from 'vitest';
import { BEH, CELLS, CELL_FACING, chooseSouls, depthOf, hallSouls, paataalaSouls, rngOf, screenDir, soulsFor } from './layout.js';
import { SOUL_ATLAS } from './atlas.gen.js';
import { soulInstances } from './souls.js';
import { QUALITY, TIERS } from '../quality.js';
import { arrivalChamber, combatChamber, hallChamber } from '../../run/chambers.js';
import { insideConvex } from '../arena/geometry.js';

const hall = hallChamber();
const combat = combatChamber(1, { realm: 'paataala', depth: 2, doors: 2, layoutSeed: 3 });
const arrival = arrivalChamber(1, { doors: 1 });

describe('ambient soul layout', () => {
  it('is deterministic for a chamber', () => {
    expect(hallSouls(hall)).toEqual(hallSouls(hall));
    expect(paataalaSouls(combat)).toEqual(paataalaSouls(combat));
    const r1 = rngOf(5);
    const r2 = rngOf(5);
    for (let i = 0; i < 10; i++) expect(r1()).toBe(r2());
  });

  it('fills the hall with a queue, mourners, ghat souls, a background crowd and river wisps', () => {
    const all = hallSouls(hall);
    const groups = new Set(all.map((s) => s.group));
    for (const g of ['queue', 'throne', 'pool', 'ghat', 'far', 'walk', 'river']) expect(groups.has(g), g).toBe(true);
    expect(all.length).toBeGreaterThanOrEqual(QUALITY.high.souls);
    const queue = all.filter((s) => s.group === 'queue');
    expect(queue.every((s) => s.beh === BEH.queue && s.p2 === queue.length)).toBe(true);
    expect(new Set(queue.map((s) => s.p1)).size).toBe(queue.length); // one soul per slot
  });

  it('keeps the hall souls that stand on the floor inside it, clear of the stations they would stand in', () => {
    const all = hallSouls(hall);
    const onFloor = all.filter((s) => ['queue', 'throne', 'pool', 'side', 'walk'].includes(s.group));
    for (const s of onFloor) {
      expect(insideConvex(hall.floor, s.ax, s.az), `${s.group} ${s.ax},${s.az}`).toBe(true);
      expect(insideConvex(hall.floor, s.bx, s.bz)).toBe(true);
    }
    const pool = hall.stations.find((s) => s.id === 'pool');
    for (const s of all) expect(Math.hypot(s.ax - pool.x, s.az - pool.z)).toBeGreaterThan(pool.r + 1.5);
    // the ghats, the far crowd, the terraces and the river are beyond the floor
    for (const s of all.filter((x) => ['ghat', 'far', 'terrace', 'river'].includes(x.group))) expect(insideConvex(hall.floor, s.ax, s.az)).toBe(false);
  });

  it('never puts a Paataala shade on the combat floor', () => {
    for (const [ch, arr] of [[combat, false], [arrival, true]]) {
      const all = paataalaSouls(ch, { arrival: arr });
      expect(all.length).toBeGreaterThanOrEqual(QUALITY.high.shades - 4);
      for (const s of all) {
        expect(insideConvex(ch.floor, s.ax, s.az), `${s.group} a`).toBe(false);
        expect(insideConvex(ch.floor, s.bx, s.bz), `${s.group} b`).toBe(false);
        expect(insideConvex(ch.floor, s.cx, s.cz), `${s.group} c`).toBe(false);
      }
    }
  });

  it('draws more souls on the higher tiers, the best ranked first, sorted far to near', () => {
    const all = hallSouls(hall);
    let prev = -1;
    for (const t of TIERS) {
      const list = soulsFor(hall, QUALITY[t].souls);
      expect(list.length).toBe(Math.min(all.length, QUALITY[t].souls));
      expect(list.length).toBeGreaterThan(prev);
      prev = list.length;
      for (let i = 1; i < list.length; i++) expect(depthOf(list[i].cx, list[i].cz)).toBeGreaterThanOrEqual(depthOf(list[i - 1].cx, list[i - 1].cz));
    }
    // the low tier keeps the queue whole
    expect(soulsFor(hall, QUALITY.low.souls).filter((s) => s.group === 'queue').length).toBe(all.filter((s) => s.group === 'queue').length);
    expect(chooseSouls(all, 0)).toEqual([]);
    expect(soulsFor(null, 10)).toEqual([]);
  });

  it('uses only cells the atlases have, and knows which way each painted figure looks', () => {
    for (const realm of ['hall', 'paataala']) {
      const n = SOUL_ATLAS[realm].cells.length;
      expect(CELL_FACING[realm].length).toBe(n);
      for (const ids of Object.values(CELLS[realm])) for (const id of ids) expect(id).toBeLessThan(n);
      for (const c of SOUL_ATLAS[realm].cells) {
        expect(c.uv[2]).toBeGreaterThan(c.uv[0]);
        expect(c.uv[3]).toBeGreaterThan(c.uv[1]);
        expect(c.h).toBeGreaterThan(c.fig * 0.99);
      }
    }
    for (const s of [...hallSouls(hall)]) expect(s.cell).toBeLessThan(SOUL_ATLAS.hall.cells.length);
    for (const s of [...paataalaSouls(combat)]) expect(s.cell).toBeLessThan(SOUL_ATLAS.paataala.cells.length);
  });

  it('reads screen directions and depth the way the camera sees them', () => {
    expect(screenDir(0, 0, 1, -1)).toBe(1); // +x -z runs right on the screen
    expect(screenDir(0, 0, -1, 1)).toBe(-1);
    expect(depthOf(1, 1)).toBeGreaterThan(depthOf(-1, -1)); // the camera sits toward +x +z
  });

  it('packs every shadow first, then the bodies', () => {
    const list = soulsFor(hall, 12);
    const { arr, count } = soulInstances(list);
    const shadows = list.filter((s) => s.shadow).length;
    expect(count).toBe(list.length + shadows);
    for (let i = 0; i < count; i++) expect(arr[i * 20 + 15]).toBe(i < shadows ? 1 : 0);
    expect(arr[shadows * 20 + 7]).toBeCloseTo(list[0].h, 5);
  });
});
