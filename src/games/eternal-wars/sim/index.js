// STAND-IN (lead) until the COMBAT agent replaces this whole folder. Implements the ARCHITECTURE.md sim contract minimally:
// the player walks and dashes inside the floor polygon and around obstacles; enemies stand still and die to one strike.
export function createSim({ rng, emit = () => {} } = {}) {
  const state = {
    time: 0, hitstop: 0, shake: 0, cleared: true,
    player: { id: 'player', x: 0, z: 0, px: 0, pz: 0, fx: 0, fz: -1, r: 0.45, hp: 100, maxHp: 100, gems: 3, gemMax: 3, gemT: 0, alive: true,
      action: 'idle', combo: 0, actionT: 0, charge: 0, iframes: 0, hurtFlash: 0, speed: 0 },
    enemies: [], projectiles: [], zones: [],
  };
  let chamber = null;
  let mods = {};
  let nextId = 1;
  let dashT = 0;

  function inside(x, z) {
    const f = chamber?.floor;
    if (!f || f.length < 3) return true;
    let sign = 0; // convex polygon, either winding: inside = every edge's cross product has the same sign
    for (let i = 0; i < f.length; i++) {
      const a = f[i];
      const b = f[(i + 1) % f.length];
      const c = (b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x);
      if (Math.abs(c) < 1e-9) continue;
      if (sign === 0) sign = Math.sign(c);
      else if (Math.sign(c) !== sign) return false;
    }
    return true;
  }

  return {
    state,
    get chamber() {
      return chamber;
    },
    loadChamber(c) {
      chamber = c;
      state.enemies.length = 0;
      state.projectiles.length = 0;
      state.zones.length = 0;
      const p = state.player;
      p.x = p.px = c?.entry?.x ?? 0;
      p.z = p.pz = c?.entry?.z ?? 0;
      p.fx = 0;
      p.fz = -1;
      state.cleared = !(c?.waves?.length);
    },
    spawnWave(list) {
      for (const s of list) {
        const id = `e${nextId++}`;
        state.enemies.push({ id, kind: s.kind, x: s.x, z: s.z, px: s.x, pz: s.z, fx: 0, fz: 1, r: 0.5, hp: 20, maxHp: 20, alive: true, dying: 0, spawn: 1,
          action: 'idle', actionT: 0, telegraph: null, statuses: {}, hurtFlash: 0, boss: false, phase: 1 });
        emit('spawn', { id, kind: s.kind, x: s.x, z: s.z });
      }
      state.cleared = false;
    },
    setMods(m) {
      mods = m || {};
    },
    setPlayer({ hp, maxHp, gemMax } = {}) {
      const p = state.player;
      if (maxHp != null) p.maxHp = maxHp;
      if (hp != null) p.hp = Math.min(hp, p.maxHp);
      if (gemMax != null) p.gemMax = gemMax;
    },
    step(dt, a) {
      state.time += dt;
      const p = state.player;
      p.px = p.x;
      p.pz = p.z;
      for (const e of state.enemies) {
        e.px = e.x;
        e.pz = e.z;
        if (!e.alive && e.dying < 1) e.dying = Math.min(1, e.dying + dt * 2);
      }
      state.enemies = state.enemies.filter((e) => e.alive || e.dying < 1);
      if (state.hitstop > 0) {
        state.hitstop -= dt;
        return;
      }
      state.shake = Math.max(0, state.shake - dt * 3);
      if (a.dash && dashT <= 0) {
        dashT = 0.18;
        emit('dash', { x: p.x, z: p.z, fx: p.fx, fz: p.fz });
      }
      const sp = dashT > 0 ? 18 * (mods.dashDistMul || 1) : 6 * (mods.moveSpeedMul || 1);
      let mx = a.moveX;
      let mz = a.moveZ;
      if (dashT > 0) {
        mx = p.fx;
        mz = p.fz;
        dashT -= dt;
      }
      if (Math.hypot(mx, mz) > 0.01) {
        const l = Math.hypot(mx, mz);
        p.fx = mx / l;
        p.fz = mz / l;
      }
      const nx = p.x + mx * sp * dt;
      const nz = p.z + mz * sp * dt;
      const blocked = (chamber?.obstacles || []).some((o) => Math.hypot(nx - o.x, nz - o.z) < o.r + p.r);
      if (inside(nx, nz) && !blocked) {
        p.x = nx;
        p.z = nz;
      }
      p.speed = Math.hypot(mx, mz) * sp;
      p.action = dashT > 0 ? 'dash' : p.speed > 0.1 ? 'run' : 'idle';
      if (a.strike) {
        emit('swing', { combo: 1, x: p.x, z: p.z, fx: p.fx, fz: p.fz, heavy: false });
        for (const e of state.enemies) {
          if (e.alive && Math.hypot(e.x - p.x, e.z - p.z) < 2.2) {
            e.alive = false;
            e.hp = 0;
            state.hitstop = 0.06;
            state.shake = 0.4;
            emit('hit', { target: 'enemy', id: e.id, kind: e.kind, x: e.x, z: e.z, amount: 20, element: 'physical', heavy: false });
            emit('kill', { id: e.id, kind: e.kind, x: e.x, z: e.z, boss: false });
          }
        }
      }
      if (!state.cleared && state.enemies.every((e) => !e.alive)) {
        state.cleared = true;
        emit('cleared', {});
      }
    },
    debug: {
      killAll() {
        for (const e of state.enemies) e.alive = false;
      },
      god() {},
    },
  };
}
