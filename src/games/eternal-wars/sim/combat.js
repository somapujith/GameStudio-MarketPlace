// Damage, kills, projectiles, zones and the blessing-effect api (COMBAT agent). Internal to sim/: everything takes the sim's world `W`
// (see index.js). Pure and deterministic; no allocations per step except event payloads (a few per hit / kill, which are rare).
// Every blow is tested against the enemies' HURTBOXES (hurtbox.js), not their movement circles, and reports where it touched.
// The events and their payloads: docs/eternal-wars/combat-events.md.
import { CASTS, ENEMY, PACING, PLAYER, STATUS, ZONE_TICK } from './tuning.js';
import { floorDistance, pushInsideFloor, pushOutOfCircles } from './geom.js';
import { circleHits } from './hurtbox.js';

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

/** What the prince's own blows are (they crit, they make foes reel); the rest (zones, statuses, hazards, effects) just hurt. */
const BLOWS = { strike: 1, special: 1, cast: 1, dash: 1 };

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

/**
 * Interrupt whatever an enemy was doing (telegraph gone, token back) and stagger it for `seconds`.
 * reason: 'flinch' (a light blow) | 'stagger' (a heavy stage) | 'back' (a brute struck from behind) | 'guard-break' | 'break' (a
 * shield-breaking blow) | 'interrupt' (a dancer's hyper-armour broken). Emits `stagger`.
 */
export function stagger(W, e, seconds, reason = 'flinch') {
  const left = e.action === 'stagger' ? e._staggerT - e.actionT : 0;
  const interrupted = e.action === 'windup' || e.action === 'attack';
  e.telegraph = null;
  releaseToken(W, e);
  e.action = 'stagger';
  e.actionT = 0;
  e._staggerT = Math.max(seconds, left);
  e.vulnerable = false;
  e.combo = 0;
  e.react = reason;
  W.emit('stagger', { id: e.id, kind: e.kind, x: e.x, z: e.z, seconds: e._staggerT, reason, interrupted, fx: e.hitFx || 0, fz: e.hitFz || 0 });
}

/**
 * The prince (or his blessings) damage an enemy. Returns MISS | HIT | BLOCKED | KILLED (W.lastCrit tells whether it was critical).
 * fromX/fromZ: where the blow comes from (the brute blocks blows from its front). source: 'strike'|'special'|'cast'|'dash'|'effect'|
 * 'zone'|'status'|'hazard'. info (optional, the prince's blows): { hx, hz (contact point), part, weapon, stage, weight, stagger (s),
 * launch (m/s a kill throws the body), critMul (> 0: a critical hit of this multiplier), fx, fz (the blow's direction) }.
 */
export function hitEnemy(W, e, amount, element, heavy, fromX, fromZ, source, knock, flags, info = null) {
  W.lastCrit = false;
  if (!e.alive || e.spawn < 1) return MISS;
  const cfg = ENEMY[e.kind] || ENEMY.spear;
  const dx = fromX - e.x;
  const dz = fromZ - e.z;
  const dl = Math.sqrt(dx * dx + dz * dz);
  const front = dl < 1e-6 || (dx * e.fx + dz * e.fz) / dl >= (cfg.blockCos ?? 0.5);
  const hx = info ? info.hx : e.x;
  const hz = info ? info.hz : e.z;
  // the direction the blow pushes it (for the hit reaction poses and the death throw)
  if (dl > 1e-6) {
    e.hitFx = -dx / dl;
    e.hitFz = -dz / dl;
  } else if (info) {
    e.hitFx = info.fx;
    e.hitFz = info.fz;
  }
  const blow = BLOWS[source] === 1;
  const weight = info?.weight || (heavy ? 'heavy' : 'light');
  if (blow) {
    e.hitT = 0;
    e.hitWeight = weight;
  }

  if (e.kind === 'brute' && e.action !== 'stagger' && !(flags & (UNBLOCKABLE | BREAKS)) && front) {
    e.blockFlash = 1;
    e.react = 'block';
    if (e.action === 'idle' || e.action === 'move' || e.action === 'block') {
      e.action = 'block';
      e.actionT = 0;
    }
    const ev = {
      target: 'enemy', id: e.id, kind: e.kind, x: e.x, z: e.z, hx, hz, part: 'shield', amount: 0, element, heavy, crit: false, blocked: true,
      source, weapon: info?.weapon || null, stage: info?.stage || null, weight: 'block', hp: e.hp, maxHp: e.maxHp,
    };
    W.emit('hit', ev);
    // the guard gives: blows on the shield (a heavy one counts double) break it, for a beat, once they add up to cfg.guard
    if (cfg.guard) {
      e._guard = (e._guard || 0) + (heavy ? 2 : 1);
      e._guardT = 0;
      if (e._guard >= cfg.guard) {
        e._guard = 0;
        stagger(W, e, cfg.guardBreak, 'guard-break');
        W.emit('guard-break', { id: e.id, kind: e.kind, x: e.x, z: e.z, hx, hz });
      }
    }
    return BLOCKED;
  }

  let amt = amount;
  if (!(flags & NO_DMG_MUL)) amt *= W.mods.damageMul;
  if (e.statuses.shock > 0) amt *= 1 + e.statusPow.shock;
  if (e.vulnerable) amt *= cfg.vulnerableMul || 1;
  // critical hits: a stage that is critical by its nature (the Urumi's tip, the Katar from behind) or the run's crit chance
  let critMul = info?.critMul || 0;
  if (!critMul && blow && W.mods.critChance > 0 && W.rng() < W.mods.critChance) critMul = W.mods.critMul || 1.5;
  if (critMul > 0) amt *= critMul;
  if (amt <= 0) return MISS;
  const before = e.hp;
  e.hp -= amt;
  e.hurtFlash = 1;
  e._sinceHit = 0;
  if (e.kind === 'dummy' && e.hp < 1) e.hp = 1;
  W.lastCrit = critMul > 0;
  const killing = e.alive && e.hp <= 0;

  const ev = {
    target: 'enemy', id: e.id, kind: e.kind, x: e.x, z: e.z, hx, hz, part: info?.part || 'body', amount: amt, element, heavy,
    crit: critMul > 0, blocked: false, source, weapon: info?.weapon || null, stage: info?.stage || null, weight: blow ? weight : 'tick',
    hp: Math.max(0, e.hp), maxHp: e.maxHp, overkill: killing ? Math.max(0, amt - before) : 0, boss: !!e.boss,
  };
  W.emit('hit', ev);

  // reactions
  if (e.hp > 0) {
    const st = info?.stagger || 0;
    if (flags & BREAKS) {
      if (e.kind === 'brute') stagger(W, e, st || PLAYER.special.stagger, 'break');
      else if (e.kind !== 'dummy') stagger(W, e, Math.max(0.5, Math.min(st || 0.5, 1)), 'break');
      else stagger(W, e, cfg.flinch, 'flinch');
    } else if (blow) {
      if (e.kind === 'brute') {
        if (!front && e.action !== 'stagger' && e._backCd <= 0) {
          stagger(W, e, Math.max(cfg.backStagger, st), 'back');
          e._backCd = cfg.backStaggerCd;
        }
      } else if (e.kind === 'spear' || e.kind === 'dummy') {
        stagger(W, e, Math.max(cfg.flinch, st), st > cfg.flinch ? 'stagger' : 'flinch');
      } else if (e.kind === 'dancer') {
        // hyper-armour while slashing (a very heavy blow still breaks it); otherwise it flinches
        if (e.action !== 'windup' && e.action !== 'attack') stagger(W, e, Math.max(cfg.flinch, st), st > cfg.flinch ? 'stagger' : 'flinch');
        else if (weight === 'veryHeavy') stagger(W, e, Math.max(cfg.flinch, st), 'interrupt');
      }
      if (e.action !== 'stagger' && e.react !== 'block') e.react = 'flinch';
    }
    if (knock > 0) knockEnemy(e, fromX, fromZ, knock);
  }

  if (!(flags & NO_EFFECTS)) {
    runEffects(W, 'hit', ev);
    if (heavy) runEffects(W, 'heavy', ev);
  }
  if (e.alive && e.hp <= 0) {
    killEnemy(W, e, {
      source, element, heavy, crit: critMul > 0, weapon: info?.weapon || null, stage: info?.stage || null, weight,
      overkill: Math.max(0, amt - before), launch: info?.launch ?? (heavy ? 5 : 0), fx: e.hitFx || 0, fz: e.hitFz || 0,
    });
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

/** How long a kind's death animation runs (s): its own dieTime, else PACING.dieTime; a body thrown by the blow lands a little later. */
export function dieTimeOf(e, launched = false) {
  const base = ENEMY[e.kind]?.dieTime ?? PACING.dieTime;
  return base + (launched ? PACING.launchExtra : 0);
}

/**
 * An enemy dies. by (optional): { source, element, heavy, crit, weapon, stage, weight, overkill, launch, fx, fz } (hitEnemy fills it).
 * Heavy blows throw the body (`launch` m/s along the blow, less for heavy foes; it slides, then lies still). Emits `kill` (and
 * `boss-defeated` for a boss); the last foe of a chamber is flagged `last` (the sim's `last-kill` follows when it clears).
 */
export function killEnemy(W, e, by = null) {
  if (!e.alive) return;
  e.alive = false;
  e.hp = 0;
  e.action = 'dead';
  e.actionT = 0;
  e.dying = 0;
  e.telegraph = null;
  e.vulnerable = false;
  e.react = 'dead';
  releaseToken(W, e);
  const cfg = ENEMY[e.kind] || ENEMY.spear;
  // the throw: the blow's own launch, more for a crushing overkill, less for a heavy body
  let speed = by ? by.launch || 0 : 0;
  if (by && by.overkill > e.maxHp * 0.5) speed += 3;
  speed /= Math.sqrt(cfg.mass || 1);
  const fx = by && (by.fx || by.fz) ? by.fx : -e.fx;
  const fz = by && (by.fx || by.fz) ? by.fz : -e.fz;
  e._lvx = fx * speed;
  e._lvz = fz * speed;
  e.launch = speed;
  e.dieTime = dieTimeOf(e, speed > 0.5);
  const p = W.state.player;
  if (p.gems < p.gemMax) p.gemT += PLAYER.cast.killRefill;
  // presentation bookkeeping: a big foe's death is a 'veryHeavy' impact; the last kill of a chamber gets its slow motion (index.js)
  const big = e.boss || (cfg.mass || 1) >= BIG_MASS;
  if (big) W.bigKills++;
  W.lastKill = e;
  let alive = 0;
  const list = W.state.enemies;
  for (let i = 0; i < list.length; i++) if (list[i].alive && list[i].kind !== 'dummy') alive++;
  const st = W.state;
  const last = alive === 0 && st.waves > 0 && W.waveIndex >= st.waves;
  const ev = {
    id: e.id, kind: e.kind, x: e.x, z: e.z, boss: !!e.boss, big, last, lastOfWave: alive === 0, source: by?.source || null,
    element: by?.element || 'physical', heavy: !!by?.heavy, crit: !!by?.crit, weapon: by?.weapon || null, stage: by?.stage || null,
    weight: by?.weight || null, overkill: by?.overkill || 0, fx, fz, launch: speed, dieTime: e.dieTime, maxHp: e.maxHp,
  };
  W.emit('kill', ev);
  if (e.boss) W.emit('boss-defeated', { id: e.id, kind: e.kind, x: e.x, z: e.z, name: e.name || e.kind });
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
    p.stage = null;
    p.specialPhase = null;
    p.vx = dx * PLAYER.hurt.knock;
    p.vz = dz * PLAYER.hurt.knock;
  }
  const s = W.state;
  s.shake = Math.max(s.shake, PLAYER.shake.hurt);
  const ev = {
    target: 'player', id: 'player', kind: enemy ? enemy.kind : source, x: p.x, z: p.z, hx: p.x - dx * p.r, hz: p.z - dz * p.r, amount: amt,
    element, heavy: false, crit: false, blocked: false, source, by: enemy ? enemy.id : null, hp: Math.max(0, p.hp), maxHp: p.maxHp,
    weakened: !!(enemy && enemy.statuses.weaken > 0),
  };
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
  if (got > 0) W.emit('heal', { amount: got, hp: p.hp, x: p.x, z: p.z });
  return got;
}

// ------------------------------------------------------------------ projectiles (pooled)

const NO_OPTS = Object.freeze({});
/**
 * opts (the prince's weapon projectiles: arrows, the chakra): { source ('strike'|'special'; default 'cast' for the prince, the kind for
 * enemies), knock, heavy, weight, weapon, stage, stagger, launch, shake, returns (flies back to the prince, cutting again), flags }.
 */
export function spawnProjectile(W, kind, owner, x, z, fx, fz, speed, r, life, dmg, element, pierce, from, opts = NO_OPTS) {
  const pr = W.projPool.pop() || { id: '', kind: '', owner: '', x: 0, z: 0, px: 0, pz: 0, vx: 0, vz: 0, r: 0, life: 0, dmg: 0, element: '', pierce: false, from: null, hits: [] };
  pr.id = `p${W.nextId++}`;
  pr.kind = kind;
  pr.owner = owner;
  pr.x = pr.px = x;
  pr.z = pr.pz = z;
  pr.vx = fx * speed;
  pr.vz = fz * speed;
  pr.speed = speed;
  pr.r = r;
  pr.life = life;
  pr.dmg = dmg;
  pr.element = element;
  pr.pierce = pierce;
  pr.from = from;
  pr.hits.length = 0;
  pr.source = opts.source || (owner === 'player' ? 'cast' : kind);
  pr.knock = opts.knock || 0;
  pr.heavy = !!opts.heavy;
  pr.weight = opts.weight || null;
  pr.weapon = opts.weapon || null;
  pr.stage = opts.stage || null;
  pr.stagger = opts.stagger || 0;
  pr.launch = opts.launch || 0;
  pr.shake = opts.shake || 0;
  pr.returns = !!opts.returns;
  pr.back = false;
  pr.flags = opts.flags || 0;
  W.state.projectiles.push(pr);
  W.emit('projectile', { id: pr.id, kind, x, z, owner, vx: pr.vx, vz: pr.vz, r, life, weapon: pr.weapon, stage: pr.stage, returns: pr.returns });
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
  W.emit('projectile-end', { id: pr.id, kind: pr.kind, x: pr.x, z: pr.z, reason, weapon: pr.weapon });
}

/** A returning projectile (the chakra) turns for home: it may cut every foe again on the way back. */
function turnBack(W, pr) {
  pr.back = true;
  pr.hits.length = 0;
  pr.life = 2.5;
  W.emit('projectile-return', { id: pr.id, kind: pr.kind, x: pr.x, z: pr.z });
}

const CONTACT = { x: 0, z: 0, part: 'body' };

export function stepProjectiles(W, dt) {
  const list = W.state.projectiles;
  const p = W.state.player;
  const enemies = W.state.enemies;
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const pr = list[i];
    pr.px = pr.x;
    pr.pz = pr.z;
    if (pr.back) {
      // homing back to the prince, a little faster than it went
      const dx = p.x - pr.x;
      const dz = p.z - pr.z;
      const d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
      const sp = (pr.speed || 18) * 1.25;
      pr.vx = (dx / d) * sp;
      pr.vz = (dz / d) * sp;
    }
    // never past the end of its range (the spear's range is its telegraphed line)
    const mv = !pr.back && pr.life < dt ? Math.max(0, pr.life) : dt;
    pr.x += pr.vx * mv;
    pr.z += pr.vz * mv;
    pr.life -= dt;
    let end = null;
    if (!pr.back) {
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
      if (end === 'wall' && pr.returns) {
        pushOutOfCircles(W.obstacles, pr, 0.02);
        pushInsideFloor(W.floor, pr, 0.02);
        W.emit('projectile-bounce', { id: pr.id, kind: pr.kind, x: pr.x, z: pr.z });
        turnBack(W, pr);
        end = null;
      }
    } else {
      const dx = p.x - pr.x;
      const dz = p.z - pr.z;
      if (dx * dx + dz * dz < (p.r + 0.2) * (p.r + 0.2) || !p.alive) end = 'caught';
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
          if (pr.pierce && pr.hits.indexOf(e.id) >= 0) continue;
          if (!circleHits(pr.x, pr.z, pr.r, e, CONTACT)) continue;
          end = projectileHit(W, pr, e);
          if (end) break;
        }
      }
    }
    if (!end && pr.life <= 0) {
      if (pr.returns && !pr.back) turnBack(W, pr);
      else end = 'expire';
    }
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

/** A player projectile touches enemy e (contact in CONTACT): returns the end reason, or null to keep flying (pierce, the chakra). */
function projectileHit(W, pr, e) {
  const c = CASTS[pr.kind] || null;
  // the blow comes from behind the projectile (its travel direction), so a shield facing it blocks
  const sp = Math.sqrt(pr.vx * pr.vx + pr.vz * pr.vz) || 1;
  const fromX = e.x - (pr.vx / sp) * 2;
  const fromZ = e.z - (pr.vz / sp) * 2;
  if (pr.kind === 'fire') return 'hit'; // explodes on contact (endProjectile deals the blast)
  const flags = (c && c.unblockable ? UNBLOCKABLE : 0) | pr.flags;
  const big0 = W.bigKills;
  const ex = CONTACT.x;
  const ez = CONTACT.z;
  const info = PINFO;
  info.hx = CONTACT.x;
  info.hz = CONTACT.z;
  info.part = CONTACT.part;
  info.weapon = pr.weapon;
  info.stage = pr.stage;
  info.weight = pr.weight || (pr.heavy ? 'heavy' : 'light');
  info.stagger = pr.stagger;
  info.launch = pr.launch || (c ? 3 : 0);
  info.critMul = 0;
  info.fx = pr.vx / sp;
  info.fz = pr.vz / sp;
  const knock = pr.knock || (c && c.knock) || 1.5;
  const res = hitEnemy(W, e, pr.dmg, pr.element, pr.heavy, fromX, fromZ, pr.source, knock, flags, info);
  if (res === MISS) return null;
  const weight = res === BLOCKED ? 'block' : W.bigKills > big0 ? 'veryHeavy' : pr.weight || 'light';
  if (pr.shake > 0 && res !== BLOCKED) W.state.shake = Math.max(W.state.shake, pr.shake);
  W.emit('impact', {
    weight, source: pr.source, x: ex, z: ez, fx: pr.vx / sp, fz: pr.vz / sp, hits: 1, kills: res === KILLED ? 1 : 0, crits: W.lastCrit ? 1 : 0,
    weapon: pr.weapon, stage: pr.stage, projectile: pr.kind,
  });
  if (res === BLOCKED) {
    if (pr.returns && !pr.back) {
      turnBack(W, pr);
      return null;
    }
    return 'blocked';
  }
  if (c && c.weaken) setStatus(W, e, 'weaken', c.weaken);
  if (c && c.chain) chain(W, e.id, c.chain, c.chainRange, pr.dmg * c.chainMul, pr.element);
  if (pr.pierce || pr.returns) {
    pr.hits.push(e.id);
    return null;
  }
  return 'hit';
}
const PINFO = { hx: 0, hz: 0, part: 'body', weapon: null, stage: null, weight: 'light', stagger: 0, launch: 0, critMul: 0, fx: 0, fz: 0 };

// ------------------------------------------------------------------ zones (pooled)

/** What touching a zone of the prince's does besides its damage: water slows, shadow weakens, lightning shocks (s, refreshed per tick). */
export const ZONE_STATUS = Object.freeze({ water: 'slow', shadow: 'weaken', lightning: 'shock' });
const ZONE_STATUS_S = 0.75;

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
  W.emit('zone', { id: zn.id, kind, x, z, r, life, owner, element: zn.element, dps: zn.dps });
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
    if (zn._tick >= ZONE_TICK) {
      zn._tick -= ZONE_TICK;
      const amount = zn.dps * ZONE_TICK;
      if (zn.owner === 'player') {
        const status = ZONE_STATUS[zn.element] || ZONE_STATUS[zn.kind] || null;
        if (amount > 0 || status) {
          for (let k = 0; k < enemies.length; k++) {
            const e = enemies[k];
            if (!e.alive || e.spawn < 1) continue;
            if (!circleHits(zn.x, zn.z, zn.r, e, CONTACT)) continue;
            if (status) setStatus(W, e, status, ZONE_STATUS_S);
            if (amount > 0) hitEnemy(W, e, amount, zn.element, false, zn.x, zn.z, 'zone', 0, UNBLOCKABLE | NO_EFFECTS);
          }
        }
      } else if (zn.dps > 0 && p.alive) {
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
    if (zn.t >= zn.life) {
      W.emit('zone-end', { id: zn.id, kind: zn.kind, x: zn.x, z: zn.z });
      W.zonePool.push(zn);
    } else list[w++] = zn;
  }
  list.length = w;
}

// ------------------------------------------------------------------ area damage, chains, statuses (used by casts, the special and the api)

/** Damage every enemy whose hurtbox is within r of (x, z). Emits `burst` (the ring the effects draw). Returns how many it touched. */
export function damageCircle(W, x, z, r, amount, element, source, knock, flags = UNBLOCKABLE | NO_EFFECTS) {
  const enemies = W.state.enemies;
  let n = 0;
  for (let k = 0; k < enemies.length; k++) {
    const e = enemies[k];
    if (!e.alive || e.spawn < 1) continue;
    if (!circleHits(x, z, r, e, CONTACT)) continue;
    if (hitEnemy(W, e, amount, element, false, x, z, source, knock, flags, null) !== MISS) n++;
  }
  W.emit('burst', { x, z, r, element, source, hits: n, amount });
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
  if (to.length) W.emit('chain', { from: { x: start.x, z: start.z, id: start.id }, to, element, amount });
  return to.length;
}

/**
 * Put a status on an enemy (the longer of what it has and `seconds`; the stronger power while it lasts). Emits `status` {fresh: true
 * the first time, false when it is renewed}; tickStatuses emits `status-end` when one runs out.
 */
export function setStatus(W, e, kind, seconds, power) {
  if (!e || !e.alive || !(kind in e.statuses)) return false;
  const was = e.statuses[kind];
  const pw = power ?? STATUS[kind]?.power ?? 0;
  e.statuses[kind] = Math.max(was, seconds || 0);
  e.statusPow[kind] = was > 0 ? Math.max(e.statusPow[kind], pw) : pw;
  W.emit('status', { id: e.id, kind: e.kind, status: kind, seconds: e.statuses[kind], power: e.statusPow[kind], x: e.x, z: e.z, fresh: !(was > 0) });
  return true;
}

function endStatus(W, e, kind) {
  W.emit('status-end', { id: e.id, kind: e.kind, status: kind, x: e.x, z: e.z });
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
    if (st.burn <= 0) {
      st.burn = 0;
      if (e.alive) endStatus(W, e, 'burn');
    }
  }
  if (!e.alive) return;
  if (st.slow > 0 && (st.slow = Math.max(0, st.slow - dt)) === 0) endStatus(W, e, 'slow');
  if (st.weaken > 0 && (st.weaken = Math.max(0, st.weaken - dt)) === 0) endStatus(W, e, 'weaken');
  if (st.shock > 0 && (st.shock = Math.max(0, st.shock - dt)) === 0) endStatus(W, e, 'shock');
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
