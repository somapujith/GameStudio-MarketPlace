// Damage, kills, projectiles, zones and the blessing-effect api (COMBAT agent). Internal to sim/: everything takes the sim's world `W`
// (see index.js). Pure and deterministic; no allocations per step except event payloads (a few per hit / kill, which are rare).
import { CASTS, ENEMY, PACING, PLAYER, STATUS, ZONE_TICK } from './tuning.js';
import { floorDistance, pushInsideFloor, pushOutOfCircles } from './geom.js';

// hitEnemy flags
export const UNBLOCKABLE = 1; // shields do not stop it (zones, effects, statuses, the water wave)
export const BREAKS = 2; // breaks a shield and staggers (the special)
export const NO_EFFECTS = 4; // does not trigger on:'hit' / on:'heavy' effects (effect, zone, status and hazard damage: no feedback loops)
export const NO_DMG_MUL = 8; // not the prince's damage (hazards): mods.damageMul does not apply

/** Enemies at least this heavy (ENEMY[kind].mass) count as big foes: their death is a 'veryHeavy' impact (the brute). */
export const BIG_MASS = 3;

// results
export const MISS = 0;
export const HIT = 1;
export const BLOCKED = 2;
export const KILLED = 3;

/** Run the blessing effects listening for `on` (mods.effects). Guarded: an effect that throws is logged and skipped; depth-limited. */
export function runEffects(W, on, ev) {
  const list = W.mods.effects;
  if (!list || list.length === 0 || W.effectDepth > 2) return;
  W.effectDepth++;
  for (let i = 0; i < list.length; i++) {
    const ef = list[i];
    if (!ef || ef.on !== on || typeof ef.fn !== 'function') continue;
    try {
      ef.fn(W.api, ev);
    } catch (err) {
      if (typeof console !== 'undefined') console.error('[eternal-wars] blessing effect failed', ef.id, err);
    }
  }
  W.effectDepth--;
}

export function takeToken(W, e) {
  if (e._token) return true;
  if (W.attackers >= W.maxAttackers) return false;
  e._token = true;
  W.attackers++;
  return true;
}

export function releaseToken(W, e) {
  if (!e._token) return;
  e._token = false;
  W.attackers = Math.max(0, W.attackers - 1);
}

/** Interrupt whatever an enemy was doing (telegraph gone, token back) and stagger it for `seconds`. */
export function stagger(W, e, seconds) {
  const left = e.action === 'stagger' ? e._staggerT - e.actionT : 0;
  e.telegraph = null;
  releaseToken(W, e);
  e.action = 'stagger';
  e.actionT = 0;
  e._staggerT = Math.max(seconds, left);
  e.vulnerable = false;
  e.combo = 0;
}

/**
 * The prince (or his blessings) damage an enemy. Returns MISS | HIT | BLOCKED | KILLED.
 * fromX/fromZ: where the blow comes from (the brute blocks blows from its front). source: 'strike'|'special'|'cast'|'dash'|'effect'|'zone'|'status'|'hazard'.
 */
export function hitEnemy(W, e, amount, element, heavy, fromX, fromZ, source, knock, flags) {
  if (!e.alive || e.spawn < 1) return MISS;
  const cfg = ENEMY[e.kind] || ENEMY.spear;
  const dx = fromX - e.x;
  const dz = fromZ - e.z;
  const dl = Math.sqrt(dx * dx + dz * dz);
  const front = dl < 1e-6 || (dx * e.fx + dz * e.fz) / dl >= (cfg.blockCos ?? 0.5);

  if (e.kind === 'brute' && e.action !== 'stagger' && !(flags & (UNBLOCKABLE | BREAKS)) && front) {
    e.blockFlash = 1;
    if (e.action === 'idle' || e.action === 'move' || e.action === 'block') {
      e.action = 'block';
      e.actionT = 0;
    }
    const ev = { target: 'enemy', id: e.id, kind: e.kind, x: e.x, z: e.z, amount: 0, element, heavy, crit: false, blocked: true, source };
    W.emit('hit', ev);
    // the guard gives: blows on the shield (a heavy one counts double) break it, for a beat, once they add up to cfg.guard
    if (cfg.guard) {
      e._guard = (e._guard || 0) + (heavy ? 2 : 1);
      e._guardT = 0;
      if (e._guard >= cfg.guard) {
        e._guard = 0;
        stagger(W, e, cfg.guardBreak);
        W.emit('guard-break', { id: e.id, kind: e.kind, x: e.x, z: e.z });
      }
    }
    return BLOCKED;
  }

  let amt = amount;
  if (!(flags & NO_DMG_MUL)) amt *= W.mods.damageMul;
  if (e.statuses.shock > 0) amt *= 1 + e.statusPow.shock;
  if (e.vulnerable) amt *= cfg.vulnerableMul || 1;
  if (amt <= 0) return MISS;
  e.hp -= amt;
  e.hurtFlash = 1;
  e._sinceHit = 0;
  if (e.kind === 'dummy' && e.hp < 1) e.hp = 1;

  const ev = { target: 'enemy', id: e.id, kind: e.kind, x: e.x, z: e.z, amount: amt, element, heavy, crit: false, blocked: false, source };
  W.emit('hit', ev);

  // reactions
  if (e.hp > 0) {
    if (flags & BREAKS) {
      if (e.kind === 'brute') stagger(W, e, PLAYER.special.stagger);
      else if (e.kind !== 'dummy') stagger(W, e, 0.5);
      else stagger(W, e, cfg.flinch);
    } else if (source === 'strike' || source === 'cast' || source === 'dash') {
      if (e.kind === 'brute') {
        if (!front && e.action !== 'stagger' && e._backCd <= 0) {
          stagger(W, e, cfg.backStagger);
          e._backCd = cfg.backStaggerCd;
        }
      } else if (e.kind === 'spear' || e.kind === 'dummy') {
        stagger(W, e, cfg.flinch);
      } else if (e.kind === 'dancer') {
        // hyper-armour while slashing; otherwise it flinches
        if (e.action !== 'windup' && e.action !== 'attack') stagger(W, e, cfg.flinch);
      }
    }
    if (knock > 0) knockEnemy(e, fromX, fromZ, knock);
  }

  if (!(flags & NO_EFFECTS)) {
    runEffects(W, 'hit', ev);
    if (heavy) runEffects(W, 'heavy', ev);
  }
  if (e.alive && e.hp <= 0) {
    killEnemy(W, e);
    return KILLED;
  }
  return e.alive ? HIT : KILLED;
}

export function knockEnemy(e, fromX, fromZ, force) {
  const cfg = ENEMY[e.kind] || ENEMY.spear;
  let dx = e.x - fromX;
  let dz = e.z - fromZ;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l < 1e-6) {
    dx = -e.fx;
    dz = -e.fz;
  } else {
    dx /= l;
    dz /= l;
  }
  const k = force / (cfg.mass || 1);
  e._kvx += dx * k;
  e._kvz += dz * k;
}

export function killEnemy(W, e) {
  if (!e.alive) return;
  e.alive = false;
  e.hp = 0;
  e.action = 'dead';
  e.actionT = 0;
  e.dying = 0;
  e.telegraph = null;
  e.vulnerable = false;
  releaseToken(W, e);
  const p = W.state.player;
  if (p.gems < p.gemMax) p.gemT += PLAYER.cast.killRefill;
  // presentation bookkeeping: a big foe's death is a 'veryHeavy' impact; the last kill of a chamber gets its slow motion (index.js)
  if (e.boss || (ENEMY[e.kind]?.mass || 1) >= BIG_MASS) W.bigKills++;
  W.lastKill = e;
  const ev = { id: e.id, kind: e.kind, x: e.x, z: e.z, boss: !!e.boss };
  W.emit('kill', ev);
  W.kills++;
  runEffects(W, 'kill', ev);
}

/** An enemy (or a hazard) hurts the prince. Respects invulnerability. Returns true if it landed. */
export function hurtPlayer(W, amount, element, fromX, fromZ, source, enemy) {
  const p = W.state.player;
  if (!p.alive || p.iframes > 0 || W.god) return false;
  let amt = amount * W.mods.damageTakenMul;
  if (enemy && enemy.statuses.weaken > 0) amt *= 1 - enemy.statusPow.weaken;
  if (amt <= 0) return false;
  p.hp -= amt;
  p.iframes = PLAYER.hurt.iframes;
  p.hurtFlash = 1;
  W.damageTaken += amt;
  let dx = p.x - fromX;
  let dz = p.z - fromZ;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l > 1e-6) {
    dx /= l;
    dz /= l;
  } else {
    dx = -p.fx;
    dz = -p.fz;
  }
  if (p.action !== 'dash') {
    p.action = 'hurt';
    p.actionT = 0;
    p.combo = 0;
    p.charge = 0;
    p.specialPhase = null;
    p.vx = dx * PLAYER.hurt.knock;
    p.vz = dz * PLAYER.hurt.knock;
  }
  const s = W.state;
  s.shake = Math.max(s.shake, PLAYER.shake.hurt);
  const ev = { target: 'player', id: 'player', kind: enemy ? enemy.kind : source, x: p.x, z: p.z, amount: amt, element, heavy: false, crit: false, blocked: false, source, by: enemy ? enemy.id : null };
  W.emit('hit', ev);
  W.emit('impact', { weight: 'hurt', source, x: p.x, z: p.z, fx: dx, fz: dz, hits: 1, kills: 0 });
  W.emit('player-hurt', { amount: amt, hp: Math.max(0, p.hp) });
  runEffects(W, 'hurt', ev);
  checkPlayerDeath(W);
  return true;
}

/** Damage over time on the prince (hazards, enemy zones): no flinch, no invulnerability, reported in ticks by the caller. */
export function drainPlayer(W, amount) {
  const p = W.state.player;
  if (!p.alive || W.god || amount <= 0) return 0;
  const amt = amount * W.mods.damageTakenMul;
  p.hp -= amt;
  W.damageTaken += amt;
  if (p.hurtFlash < 0.5) p.hurtFlash = 0.5;
  return amt;
}

export function checkPlayerDeath(W) {
  const p = W.state.player;
  if (!p.alive || p.hp > 0) return;
  p.hp = 0;
  p.alive = false;
  p.action = 'dead';
  p.actionT = 0;
  p.combo = 0;
  p.charge = 0;
  p.vx = 0;
  p.vz = 0;
  W.emit('player-dead', { x: p.x, z: p.z });
}

export function healPlayer(W, amount) {
  const p = W.state.player;
  if (!p.alive || !(amount > 0)) return 0;
  const before = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + amount);
  const got = p.hp - before;
  if (got > 0) W.emit('heal', { amount: got, hp: p.hp });
  return got;
}

// ------------------------------------------------------------------ projectiles (pooled)

export function spawnProjectile(W, kind, owner, x, z, fx, fz, speed, r, life, dmg, element, pierce, from) {
  const pr = W.projPool.pop() || { id: '', kind: '', owner: '', x: 0, z: 0, px: 0, pz: 0, vx: 0, vz: 0, r: 0, life: 0, dmg: 0, element: '', pierce: false, from: null, hits: [] };
  pr.id = `p${W.nextId++}`;
  pr.kind = kind;
  pr.owner = owner;
  pr.x = pr.px = x;
  pr.z = pr.pz = z;
  pr.vx = fx * speed;
  pr.vz = fz * speed;
  pr.r = r;
  pr.life = life;
  pr.dmg = dmg;
  pr.element = element;
  pr.pierce = pierce;
  pr.from = from;
  pr.hits.length = 0;
  W.state.projectiles.push(pr);
  W.emit('projectile', { id: pr.id, kind, x, z, owner, vx: pr.vx, vz: pr.vz, r, life });
  return pr;
}

function endProjectile(W, pr, reason) {
  if (pr.kind === 'fire') {
    const c = CASTS.fire;
    const big0 = W.bigKills;
    const n = damageCircle(W, pr.x, pr.z, c.blast, pr.dmg, 'fire', 'cast', 0);
    if (n) W.emit('impact', { weight: W.bigKills > big0 ? 'veryHeavy' : 'light', source: 'cast', x: pr.x, z: pr.z, fx: 0, fz: 0, hits: n, kills: 0 });
    spawnZone(W, 'fire', 'player', pr.x, pr.z, c.zoneR, c.zoneT, c.zoneDps, 'fire');
  }
  W.emit('projectile-end', { id: pr.id, kind: pr.kind, x: pr.x, z: pr.z, reason });
}

export function stepProjectiles(W, dt) {
  const list = W.state.projectiles;
  const p = W.state.player;
  const enemies = W.state.enemies;
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const pr = list[i];
    pr.px = pr.x;
    pr.pz = pr.z;
    // never past the end of its range (the spear's range is its telegraphed line)
    const mv = pr.life < dt ? Math.max(0, pr.life) : dt;
    pr.x += pr.vx * mv;
    pr.z += pr.vz * mv;
    pr.life -= dt;
    let end = null;
    if (floorDistance(W.floor, pr.x, pr.z) < 0) end = 'wall';
    else {
      const obs = W.obstacles;
      for (let k = 0; k < obs.length; k++) {
        const o = obs[k];
        const dx = pr.x - o.x;
        const dz = pr.z - o.z;
        if (dx * dx + dz * dz < o.r * o.r) {
          end = 'wall';
          break;
        }
      }
    }
    if (!end) {
      if (pr.owner === 'enemy') {
        if (p.alive) {
          const dx = pr.x - p.x;
          const dz = pr.z - p.z;
          const R = pr.r + p.r;
          if (dx * dx + dz * dz < R * R) {
            const from = pr.from ? W.findEnemy(pr.from) : null;
            if (hurtPlayer(W, pr.dmg, pr.element, pr.x - pr.vx * 0.05, pr.z - pr.vz * 0.05, pr.kind, from)) end = 'hit';
          }
        }
      } else {
        for (let k = 0; k < enemies.length; k++) {
          const e = enemies[k];
          if (!e.alive || e.spawn < 1) continue;
          const dx = pr.x - e.x;
          const dz = pr.z - e.z;
          const R = pr.r + e.r;
          if (dx * dx + dz * dz >= R * R) continue;
          if (pr.pierce && pr.hits.indexOf(e.id) >= 0) continue;
          end = projectileHit(W, pr, e);
          if (end) break;
        }
      }
    }
    if (!end && pr.life <= 0) end = 'expire';
    if (end) {
      if (end === 'wall') {
        // report the impact on the wall / pillar surface, not past it
        pushOutOfCircles(W.obstacles, pr, 0.02);
        pushInsideFloor(W.floor, pr, 0.02);
      }
      endProjectile(W, pr, end);
      W.projPool.push(pr);
    } else {
      list[w++] = pr;
    }
  }
  list.length = w;
}

/** A player projectile touches enemy e: returns the end reason, or null to keep flying (pierce). */
function projectileHit(W, pr, e) {
  const c = CASTS[pr.kind] || CASTS.bolt;
  // the blow comes from behind the projectile (its travel direction), so a shield facing it blocks
  const sp = Math.sqrt(pr.vx * pr.vx + pr.vz * pr.vz) || 1;
  const fromX = e.x - (pr.vx / sp) * 2;
  const fromZ = e.z - (pr.vz / sp) * 2;
  if (pr.kind === 'fire') return 'hit'; // explodes on contact (endProjectile deals the blast)
  const flags = c.unblockable ? UNBLOCKABLE : 0;
  const big0 = W.bigKills;
  const ex = e.x;
  const ez = e.z;
  const res = hitEnemy(W, e, pr.dmg, pr.element, false, fromX, fromZ, 'cast', c.knock || 1.5, flags);
  if (res === MISS) return null;
  const weight = res === BLOCKED ? 'block' : W.bigKills > big0 ? 'veryHeavy' : 'light';
  W.emit('impact', { weight, source: 'cast', x: ex, z: ez, fx: pr.vx / sp, fz: pr.vz / sp, hits: 1, kills: res === KILLED ? 1 : 0 });
  if (res === BLOCKED) return 'blocked';
  if (c.weaken) setStatus(W, e, 'weaken', c.weaken);
  if (c.chain) chain(W, e.id, c.chain, c.chainRange, pr.dmg * c.chainMul, pr.element);
  if (pr.pierce) {
    pr.hits.push(e.id);
    return null;
  }
  return 'hit';
}

// ------------------------------------------------------------------ zones (pooled)

export function spawnZone(W, kind, owner, x, z, r, life, dps, element) {
  const zn = W.zonePool.pop() || { id: '', kind: '', owner: '', x: 0, z: 0, r: 0, t: 0, life: 0, dps: 0, element: '', _tick: 0 };
  zn.id = `z${W.nextId++}`;
  zn.kind = kind;
  zn.owner = owner;
  zn.x = x;
  zn.z = z;
  zn.r = r;
  zn.t = 0;
  zn.life = life;
  zn.dps = dps || 0;
  zn.element = element || kind;
  zn._tick = 0;
  W.state.zones.push(zn);
  W.emit('zone', { id: zn.id, kind, x, z, r, life, owner });
  return zn;
}

export function stepZones(W, dt) {
  const list = W.state.zones;
  const enemies = W.state.enemies;
  const p = W.state.player;
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const zn = list[i];
    zn.t += dt;
    zn._tick += dt;
    if (zn.dps > 0 && zn._tick >= ZONE_TICK) {
      zn._tick -= ZONE_TICK;
      const amount = zn.dps * ZONE_TICK;
      if (zn.owner === 'player') {
        for (let k = 0; k < enemies.length; k++) {
          const e = enemies[k];
          if (!e.alive || e.spawn < 1) continue;
          const dx = e.x - zn.x;
          const dz = e.z - zn.z;
          const R = zn.r + e.r;
          if (dx * dx + dz * dz <= R * R) hitEnemy(W, e, amount, zn.element, false, zn.x, zn.z, 'zone', 0, UNBLOCKABLE | NO_EFFECTS);
        }
      } else if (p.alive) {
        const dx = p.x - zn.x;
        const dz = p.z - zn.z;
        const R = zn.r + p.r;
        if (dx * dx + dz * dz <= R * R) {
          const got = drainPlayer(W, amount);
          if (got > 0) {
            W.emit('hit', { target: 'player', id: 'player', kind: zn.kind, x: p.x, z: p.z, amount: got, element: zn.element, heavy: false, crit: false, blocked: false, source: 'zone' });
            W.emit('player-hurt', { amount: got, hp: Math.max(0, p.hp) });
            checkPlayerDeath(W);
          }
        }
      }
    }
    if (zn.t >= zn.life) W.zonePool.push(zn);
    else list[w++] = zn;
  }
  list.length = w;
}

// ------------------------------------------------------------------ area damage, chains, statuses (used by casts, the special and the api)

/** Damage every enemy within r of (x, z). Returns how many it touched. */
export function damageCircle(W, x, z, r, amount, element, source, knock, flags = UNBLOCKABLE | NO_EFFECTS) {
  const enemies = W.state.enemies;
  let n = 0;
  for (let k = 0; k < enemies.length; k++) {
    const e = enemies[k];
    if (!e.alive || e.spawn < 1) continue;
    const dx = e.x - x;
    const dz = e.z - z;
    const R = r + e.r;
    if (dx * dx + dz * dz > R * R) continue;
    if (hitEnemy(W, e, amount, element, false, x, z, source, knock, flags) !== MISS) n++;
  }
  return n;
}

/** Lightning-style jumps from one enemy to the nearest unvisited ones. */
export function chain(W, fromId, jumps, range, amount, element = 'lightning') {
  const start = W.findEnemy(fromId);
  if (!start) return 0;
  const visited = [start.id];
  const to = [];
  let cur = start;
  for (let j = 0; j < jumps; j++) {
    let best = null;
    let bestD = range * range;
    for (const e of W.state.enemies) {
      if (!e.alive || e.spawn < 1 || visited.indexOf(e.id) >= 0) continue;
      const dx = e.x - cur.x;
      const dz = e.z - cur.z;
      const dd = dx * dx + dz * dz;
      if (dd <= bestD) {
        bestD = dd;
        best = e;
      }
    }
    if (!best) break;
    visited.push(best.id);
    to.push({ x: best.x, z: best.z, id: best.id });
    hitEnemy(W, best, amount, element, false, cur.x, cur.z, 'effect', 0, UNBLOCKABLE | NO_EFFECTS);
    cur = best;
  }
  if (to.length) W.emit('chain', { from: { x: start.x, z: start.z }, to, element });
  return to.length;
}

export function setStatus(W, e, kind, seconds, power) {
  if (!e || !e.alive || !(kind in e.statuses)) return false;
  e.statuses[kind] = Math.max(e.statuses[kind], seconds || 0);
  e.statusPow[kind] = power ?? STATUS[kind]?.power ?? 0;
  return true;
}

/** Statuses on one enemy for one step (burn deals its damage in ticks). */
export function tickStatuses(W, e, dt) {
  const st = e.statuses;
  if (st.burn > 0) {
    st.burn -= dt;
    e._burnAcc += e.statusPow.burn * dt;
    e._burnT += dt;
    if (e._burnT >= STATUS.burn.tick || st.burn <= 0) {
      const amt = e._burnAcc;
      e._burnAcc = 0;
      e._burnT = 0;
      if (amt > 0) hitEnemy(W, e, amt, 'fire', false, e.x, e.z, 'status', 0, UNBLOCKABLE | NO_EFFECTS);
    }
    if (st.burn < 0) st.burn = 0;
  }
  if (st.slow > 0) st.slow = Math.max(0, st.slow - dt);
  if (st.weaken > 0) st.weaken = Math.max(0, st.weaken - dt);
  if (st.shock > 0) st.shock = Math.max(0, st.shock - dt);
}

/** Put an entity at a legal spot: inside the floor (with margin) and out of the obstacles. */
export function nudgeInside(W, body, r) {
  for (let i = 0; i < 4; i++) {
    const a = pushOutOfCircles(W.obstacles, body, r + 0.15);
    const b = pushInsideFloor(W.floor, body, r + 0.15);
    if (!a && !b) break;
  }
}

/** Seconds of hazard ticking (exported for index.js). */
export const HAZARD_TICK = PACING.hazardTick;
