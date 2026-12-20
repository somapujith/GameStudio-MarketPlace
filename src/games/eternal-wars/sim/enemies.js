// Asura enemies of Paataala (COMBAT agent): the spear thrower, the shield brute, the twin-blade dancer, and the hall's training dummy.
// Every attack is telegraphed (enemy.telegraph, t 0..1); damage lands only inside the shape when t reaches 1.
// Internal to sim/ (public fields documented in index.js). No allocations per step except event payloads.
import { ENEMY, PACING } from './tuning.js';
import { collide, inRect, inShape, lineOfSight, turnToward, floorDistance } from './geom.js';
import { NO_DMG_MUL, NO_EFFECTS, UNBLOCKABLE, hitEnemy, hurtPlayer, releaseToken, spawnProjectile, takeToken, tickStatuses } from './combat.js';
import { clearWalk, navDir } from './nav.js';

export function makeEnemy(W, kind, x, z, hp) {
  const cfg = ENEMY[kind] || ENEMY.spear;
  const id = `e${W.nextId++}`;
  return {
    id, kind, x, z, px: x, pz: z, fx: 0, fz: 1, r: cfg.r, hp, maxHp: hp, alive: true, dying: 0, spawn: 0,
    action: 'idle', actionT: 0, telegraph: null,
    statuses: { burn: 0, slow: 0, weaken: 0, shock: 0 }, statusPow: { burn: 0, slow: 0, weaken: 0, shock: 0 },
    hurtFlash: 0, blockFlash: 0, boss: false, phase: 1, combo: 0, vulnerable: false, speed: 0, attack: null,
    // hit reactions (for the actors): the direction the last blow pushed it, seconds since it, its weight, what it did
    hitFx: 0, hitFz: 0, hitT: 99, hitWeight: null, react: null,
    // death: how long its death animation runs (s) and how fast the killing blow threw the body (m/s; it slides to a stop)
    dieTime: cfg.dieTime ?? PACING.dieTime, launch: 0, _lvx: 0, _lvz: 0,
    // internals
    _tg: { shape: 'circle', x: 0, z: 0, r: 0, len: 0, w: 0, arc: 0, fx: 0, fz: 1, t: 0, dur: 0, seq: 0 },
    _cd: 0, _token: false, _staggerT: 0, _backCd: 0, _fastTurn: 0, _strafe: 1, _strafeT: 0, _dodgeCd: 0,
    _dodgeX: 0, _dodgeZ: 0, _landed: false, _nav: false, _kvx: 0, _kvz: 0, _burnAcc: 0, _burnT: 0, _sinceHit: 0, _hazAcc: 0, _hazT: 0,
  };
}

/** First cooldown after spawning in (so a fresh wave does not attack on the same frame). */
export function primeEnemy(W, e) {
  const cfg = ENEMY[e.kind];
  e._cd = cfg && cfg.first ? W.rng.range(cfg.first[0], cfg.first[1]) : 1;
  e._strafe = W.rng() < 0.5 ? -1 : 1;
  e._strafeT = W.rng.range(1.5, 3);
}

function startTelegraph(W, e, shape, dur, attack) {
  const tg = e._tg;
  tg.shape = shape;
  tg.t = 0;
  tg.dur = dur;
  tg.seq = ++W.tgSeq;
  tg.x = e.x;
  tg.z = e.z;
  tg.fx = e.fx;
  tg.fz = e.fz;
  e.telegraph = tg;
  e.action = 'windup';
  e.actionT = 0;
  e.attack = attack;
}

function emitTelegraph(W, e) {
  const tg = e._tg;
  W.emit('telegraph', { id: e.id, kind: e.kind, shape: tg.shape, x: tg.x, z: tg.z, fx: tg.fx, fz: tg.fz, r: tg.r, len: tg.len, w: tg.w, arc: tg.arc, duration: tg.dur, attack: e.attack, seq: tg.seq });
}

function emitAttack(W, e) {
  const tg = e._tg;
  W.emit('enemy-attack', { id: e.id, kind: e.kind, attack: e.attack, shape: tg.shape, x: tg.x, z: tg.z, fx: tg.fx, fz: tg.fz, r: tg.r, len: tg.len, w: tg.w, arc: tg.arc, seq: tg.seq });
}

function toMove(e) {
  e.action = 'move';
  e.actionT = 0;
  e.attack = null;
}

// scratch for the AI (no allocations): desired velocity, approach direction
const V = { x: 0, z: 0 };
const A = { x: 0, z: 0 };

/** Which way to walk to reach the prince: straight when the way is clear, else along the nav field (around pillars and gold). */
function approach(W, e, p, ux, uz) {
  e._nav = false;
  if (!clearWalk(W.obstacles, W.hazards, e.x, e.z, p.x, p.z, e.r) && navDir(W.nav, e.x, e.z, A)) {
    e._nav = true;
    return;
  }
  A.x = ux;
  A.z = uz;
}

function aiSpear(W, e, cfg, p, dt) {
  const dx = p.x - e.x;
  const dz = p.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
  const ux = dx / d;
  const uz = dz / d;
  switch (e.action) {
    case 'dodge':
      V.x = e._dodgeX * cfg.hopSpeed;
      V.z = e._dodgeZ * cfg.hopSpeed;
      if (e.actionT >= cfg.hopT) toMove(e);
      break;
    case 'idle':
    case 'move':
    case 'block': {
      e.action = 'move';
      turnToward(e, ux, uz, 10 * dt);
      if (e._dodgeCd > 0) e._dodgeCd -= dt;
      if (d < cfg.hopRange && e._dodgeCd <= 0) {
        // cornered: hop back, away from the prince and toward open floor
        e._dodgeCd = cfg.hopCd;
        let hx = -ux;
        let hz = -uz;
        if (W.floor && floorDistance(W.floor, e.x + hx * 2.5, e.z + hz * 2.5) < e.r) {
          // a wall behind: hop sideways toward the middle of the room
          const cx = W.floor.cx - e.x;
          const cz = W.floor.cz - e.z;
          const side = -uz * cx + ux * cz >= 0 ? 1 : -1;
          hx = -uz * side * 0.85 - ux * 0.15;
          hz = ux * side * 0.85 - uz * 0.15;
        }
        const hl = Math.sqrt(hx * hx + hz * hz) || 1;
        e._dodgeX = hx / hl;
        e._dodgeZ = hz / hl;
        e.action = 'dodge';
        e.actionT = 0;
        W.emit('dodge', { id: e.id, kind: e.kind, x: e.x, z: e.z, fx: e._dodgeX, fz: e._dodgeZ });
        break;
      }
      e._strafeT -= dt;
      if (e._strafeT <= 0) {
        e._strafeT = W.rng.range(1.5, 3);
        if (W.rng() < 0.6) e._strafe = -e._strafe;
      }
      let mx = 0;
      let mz = 0;
      const nearWall = floorDistance(W.floor, e.x, e.z) < 1.4;
      const los = lineOfSight(W.obstacles, e.x, e.z, p.x, p.z, 0.15);
      e._nav = false;
      if (!los || d > cfg.keepMax) {
        // a pillar in the way, or too far: walk until it has a throw
        approach(W, e, p, ux, uz);
        mx = A.x;
        mz = A.z;
      } else if (d < cfg.keepMin && !nearWall) {
        mx = -ux;
        mz = -uz;
      }
      if (los) {
        const sf = d < cfg.keepMin && nearWall ? 1 : cfg.strafe / cfg.speed;
        mx += -uz * e._strafe * sf;
        mz += ux * e._strafe * sf;
      }
      const ml = Math.sqrt(mx * mx + mz * mz);
      if (ml > 1e-6) {
        V.x = (mx / ml) * cfg.speed * Math.min(1, ml);
        V.z = (mz / ml) * cfg.speed * Math.min(1, ml);
      }
      if (e._cd <= 0 && d >= cfg.minRange && d <= cfg.maxRange) {
        if (los && takeToken(W, e)) {
          e.fx = ux;
          e.fz = uz;
          const tg = e._tg;
          tg.len = cfg.len;
          tg.w = cfg.w;
          tg.r = 0;
          tg.arc = 0;
          startTelegraph(W, e, 'line', cfg.windup, 'throw');
          emitTelegraph(W, e);
        } else {
          e._cd = W.rng.range(PACING.tokenRetry[0], PACING.tokenRetry[1]);
        }
      }
      break;
    }
    case 'windup': {
      const tg = e._tg;
      tg.t = Math.min(1, e.actionT / tg.dur);
      if (tg.t < cfg.track) {
        // aim where the prince will be if he keeps running (the line shows it: change direction to beat it)
        const lead = (d / cfg.projSpeed + (1 - cfg.track) * tg.dur) * cfg.lead;
        let ax = p.x + (p.vx || 0) * lead - e.x;
        let az = p.z + (p.vz || 0) * lead - e.z;
        const al = Math.sqrt(ax * ax + az * az);
        if (al > 1e-6) {
          ax /= al;
          az /= al;
        } else {
          ax = ux;
          az = uz;
        }
        e.fx = ax;
        e.fz = az;
        tg.x = e.x;
        tg.z = e.z;
        tg.fx = ax;
        tg.fz = az;
      }
      if (e.actionT >= tg.dur) {
        tg.t = 1;
        // the spear flies along the telegraphed line and stops at its end: it can only hurt inside the shape
        emitAttack(W, e);
        spawnProjectile(W, 'spear', 'enemy', tg.x, tg.z, tg.fx, tg.fz, cfg.projSpeed, cfg.projR, Math.max(0, tg.len - cfg.projR) / cfg.projSpeed, cfg.dmg, 'physical', false, e.id);
        e.telegraph = null;
        e.action = 'attack';
        e.actionT = 0;
      }
      break;
    }
    case 'attack':
      if (e.actionT >= cfg.attackT) {
        e.action = 'recover';
        e.actionT = 0;
        releaseToken(W, e);
      }
      break;
    case 'recover':
      if (e.actionT >= cfg.recover) {
        toMove(e);
        e._cd = W.rng.range(cfg.cooldown[0], cfg.cooldown[1]);
      }
      break;
    case 'stagger':
      if (e.actionT >= e._staggerT) {
        toMove(e);
        if (e._cd < 0.6) e._cd = 0.6;
      }
      break;
    default:
      toMove(e);
  }
}

function aiBrute(W, e, cfg, p, dt) {
  const dx = p.x - e.x;
  const dz = p.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
  const ux = dx / d;
  const uz = dz / d;
  if (e._backCd > 0) e._backCd -= dt;
  if (e._fastTurn > 0) e._fastTurn -= dt;
  // the guard recovers a blow's worth every guardDecay s without one
  if (e._guard > 0 && (e._guardT = (e._guardT || 0) + dt) >= cfg.guardDecay) {
    e._guard--;
    e._guardT = 0;
  }
  switch (e.action) {
    case 'idle':
    case 'move':
    case 'block': {
      if (e.action === 'block' && e.actionT < cfg.blockShow) {
        turnToward(e, ux, uz, cfg.turn * dt);
        break;
      }
      if (e.action !== 'move') toMove(e);
      const far = d - p.r > cfg.reach - 0.5;
      if (far) approach(W, e, p, ux, uz);
      else {
        e._nav = false;
        A.x = ux;
        A.z = uz;
      }
      turnToward(e, A.x, A.z, (e._fastTurn > 0 ? cfg.recoverTurn : cfg.turn) * (e._nav ? 2 : 1) * dt);
      const facing = e.fx * A.x + e.fz * A.z;
      if (far) {
        // it walks where it faces: a slow turner the prince can circle
        const go = cfg.speed * Math.max(0.25, facing);
        V.x = e.fx * go;
        V.z = e.fz * go;
      }
      if (e._cd <= 0 && !far && d - p.r <= cfg.reach && facing > 0.8) {
        if (takeToken(W, e)) {
          const tg = e._tg;
          tg.r = cfg.slamR;
          tg.len = 0;
          tg.w = 0;
          tg.arc = 0;
          startTelegraph(W, e, 'circle', cfg.windup, 'slam');
          tg.x = e.x + e.fx * cfg.ahead;
          tg.z = e.z + e.fz * cfg.ahead;
          emitTelegraph(W, e);
        } else {
          e._cd = W.rng.range(PACING.tokenRetry[0], PACING.tokenRetry[1]);
        }
      }
      break;
    }
    case 'windup': {
      const tg = e._tg;
      tg.t = Math.min(1, e.actionT / tg.dur);
      if (e.actionT >= tg.dur) {
        tg.t = 1;
        emitAttack(W, e);
        if (p.alive && inShape(tg, p.x, p.z, p.r)) hurtPlayer(W, cfg.dmg, 'physical', e.x, e.z, 'slam', e);
        // the ground shakes most under the prince's feet: full at the slam, down to a third 12 m away
        const sd = Math.hypot(tg.x - p.x, tg.z - p.z);
        W.state.shake = Math.max(W.state.shake, W.shakeSlam * Math.max(0.35, 1 - sd / 12));
        e.telegraph = null;
        e.action = 'attack';
        e.actionT = 0;
      }
      break;
    }
    case 'attack':
      if (e.actionT >= cfg.attackT) {
        e.action = 'recover';
        e.actionT = 0;
        releaseToken(W, e);
      }
      break;
    case 'recover':
      if (e.actionT >= cfg.recover) {
        toMove(e);
        e._cd = W.rng.range(cfg.cooldown[0], cfg.cooldown[1]);
      }
      break;
    case 'stagger':
      if (e.actionT >= e._staggerT) {
        toMove(e);
        e._fastTurn = 0.6;
        if (e._cd < 0.5) e._cd = 0.5;
      }
      break;
    default:
      toMove(e);
  }
}

function aiDancer(W, e, cfg, p, dt) {
  const dx = p.x - e.x;
  const dz = p.z - e.z;
  const d = Math.sqrt(dx * dx + dz * dz) || 1e-6;
  const ux = dx / d;
  const uz = dz / d;
  if (e._dodgeCd > 0) e._dodgeCd -= dt;
  switch (e.action) {
    case 'idle':
    case 'move':
    case 'block': {
      if (e.action !== 'move') toMove(e);
      turnToward(e, ux, uz, 12 * dt);
      e._strafeT -= dt;
      if (e._strafeT <= 0) {
        e._strafeT = W.rng.range(1.2, 2.4);
        if (W.rng() < 0.5) e._strafe = -e._strafe;
      }
      let mx = 0;
      let mz = 0;
      e._nav = false;
      if (d > cfg.engage) {
        approach(W, e, p, ux, uz);
        mx = A.x;
        mz = A.z;
      } else if (d < cfg.engage - 0.6) {
        mx = -ux * 0.5;
        mz = -uz * 0.5;
      }
      if (d < cfg.engage + 2 && !e._nav) {
        const o = cfg.orbit / cfg.speed;
        mx += -uz * e._strafe * o;
        mz += ux * e._strafe * o;
      }
      const ml = Math.sqrt(mx * mx + mz * mz);
      if (ml > 1e-6) {
        const sp = cfg.speed * Math.min(1, ml);
        V.x = (mx / ml) * sp;
        V.z = (mz / ml) * sp;
      }
      if (e._cd <= 0 && d - p.r <= cfg.reach) {
        if (takeToken(W, e)) {
          e.fx = ux;
          e.fz = uz;
          e.combo = 1;
          e._landed = false;
          startSlash(W, e, cfg);
        } else {
          e._cd = W.rng.range(PACING.tokenRetry[0], PACING.tokenRetry[1]);
        }
      }
      break;
    }
    case 'dodge':
      V.x = e._dodgeX * cfg.dodgeSpeed;
      V.z = e._dodgeZ * cfg.dodgeSpeed;
      if (e.actionT >= cfg.dodgeT) toMove(e);
      break;
    case 'windup': {
      const tg = e._tg;
      tg.t = Math.min(1, e.actionT / tg.dur);
      if (tg.t < cfg.track) {
        e.fx = ux;
        e.fz = uz;
        tg.x = e.x;
        tg.z = e.z;
        tg.fx = ux;
        tg.fz = uz;
      }
      if (e.actionT >= tg.dur) {
        tg.t = 1;
        emitAttack(W, e);
        // one double slash lands once at most (the second punishes a dodge the wrong way, not a prince already reeling)
        if (p.alive && !(e.combo === 2 && e._landed) && inShape(tg, p.x, p.z, p.r) && hurtPlayer(W, cfg.dmg, 'physical', e.x, e.z, 'slash', e)) e._landed = true;
        e.telegraph = null;
        e.action = 'attack';
        e.actionT = 0;
      }
      break;
    }
    case 'attack':
      // the slash carries her forward
      if (e.actionT < cfg.attackT) {
        V.x = e.fx * cfg.lunge;
        V.z = e.fz * cfg.lunge;
      } else if (e.combo === 1) {
        e.combo = 2;
        turnToward(e, ux, uz, Infinity);
        startSlash(W, e, cfg);
      } else {
        e.action = 'recover';
        e.actionT = 0;
        e.vulnerable = true;
        releaseToken(W, e);
      }
      break;
    case 'recover':
      if (e.actionT >= cfg.recover) {
        e.vulnerable = false;
        e.combo = 0;
        toMove(e);
        e._cd = W.rng.range(cfg.cooldown[0], cfg.cooldown[1]);
      }
      break;
    case 'stagger':
      if (e.actionT >= e._staggerT) {
        toMove(e);
        if (e._cd < 0.4) e._cd = 0.4;
      }
      break;
    default:
      toMove(e);
  }
}

function startSlash(W, e, cfg) {
  const tg = e._tg;
  tg.r = cfg.coneR;
  tg.arc = cfg.arc;
  tg.len = 0;
  tg.w = 0;
  startTelegraph(W, e, 'cone', cfg.windup, e.combo === 2 ? 'slash2' : 'slash1');
  emitTelegraph(W, e);
}

/** A dancer sees the prince start a swing: she may skip away (not while slashing or recovering). */
export function dancerSeesSwing(W, e) {
  const cfg = ENEMY.dancer;
  if (e.action !== 'move' && e.action !== 'idle') return;
  if (e._dodgeCd > 0) return;
  const p = W.state.player;
  const dx = e.x - p.x;
  const dz = e.z - p.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d > 3 || d < 1e-6) return;
  if ((dx * p.fx + dz * p.fz) / d < 0.4) return;
  e._dodgeCd = cfg.dodgeCd;
  if (W.rng() >= cfg.dodgeChance) return;
  const side = W.rng() < 0.5 ? -1 : 1;
  // away from the prince, 50 degrees to one side
  const ax = dx / d;
  const az = dz / d;
  const c = Math.cos(0.87);
  const s = Math.sin(0.87) * side;
  e._dodgeX = ax * c - az * s;
  e._dodgeZ = ax * s + az * c;
  e.action = 'dodge';
  e.actionT = 0;
  W.emit('dodge', { id: e.id, kind: e.kind, x: e.x, z: e.z, fx: e._dodgeX, fz: e._dodgeZ });
}

function aiDummy(W, e, cfg, dt) {
  e._sinceHit += dt;
  if (e._sinceHit >= cfg.regen && e.hp < e.maxHp) e.hp = e.maxHp;
  if (e.action === 'stagger' && e.actionT >= e._staggerT) toMove(e);
  if (e.action === 'move') e.action = 'idle';
}

/** Steer the desired velocity V around obstacles and away from damaging hazards (a nav path already does both). */
function avoid(W, e) {
  if (e._nav) return;
  const sp = Math.sqrt(V.x * V.x + V.z * V.z);
  if (sp < 1e-3) return;
  const ux = V.x / sp;
  const uz = V.z / sp;
  const obs = W.obstacles;
  for (let i = 0; i < obs.length; i++) {
    const o = obs[i];
    const ox = o.x - e.x;
    const oz = o.z - e.z;
    const along = ox * ux + oz * uz;
    if (along < 0 || along > 2 + o.r) continue;
    const perp = ox * -uz + oz * ux;
    const clear = o.r + e.r + 0.15;
    if (Math.abs(perp) >= clear) continue;
    // sidestep: push the heading away from the obstacle's side
    const side = perp >= 0 ? -1 : 1;
    const w = (clear - Math.abs(perp)) / clear;
    V.x += -uz * side * sp * w * 1.2;
    V.z += ux * side * sp * w * 1.2;
  }
  const hz = W.hazards;
  for (let i = 0; i < hz.length; i++) {
    const h = hz[i];
    if (!(h.dps > 0)) continue;
    const nx = e.x + ux * 1.2;
    const nz = e.z + uz * 1.2;
    if (!inRect(h, nx, nz)) continue;
    // push out toward the nearest edge of the rect
    const cx = (h.minX + h.maxX) / 2;
    const cz = (h.minZ + h.maxZ) / 2;
    const ex = (h.maxX - h.minX) / 2;
    const ez = (h.maxZ - h.minZ) / 2;
    if (ex - Math.abs(e.x - cx) < ez - Math.abs(e.z - cz)) V.x += Math.sign(e.x - cx || 1) * sp;
    else V.z += Math.sign(e.z - cz || 1) * sp;
  }
  const l = Math.sqrt(V.x * V.x + V.z * V.z);
  if (l > sp) {
    V.x = (V.x / l) * sp;
    V.z = (V.z / l) * sp;
  }
}

export function stepEnemies(W, dt) {
  const list = W.state.enemies;
  const p = W.state.player;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.alive) {
      if (e.dying < 1) e.dying = Math.min(1, e.dying + dt / (e.dieTime || PACING.dieTime));
      e.actionT += dt;
      // a body thrown by the killing blow slides to a stop (walls and pillars stop it too)
      if (e._lvx !== 0 || e._lvz !== 0) {
        e.x += e._lvx * dt;
        e.z += e._lvz * dt;
        collide(W.floor, W.obstacles, e, e.r * 0.6);
        const kk = Math.exp(-PACING.launchDrag * dt);
        e._lvx *= kk;
        e._lvz *= kk;
        e.speed = Math.sqrt(e._lvx * e._lvx + e._lvz * e._lvz);
        if (e.speed < 0.05) {
          e._lvx = 0;
          e._lvz = 0;
          e.speed = 0;
        }
      } else e.speed = 0;
      continue;
    }
    if (e.spawn < 1) {
      e.spawn = Math.min(1, e.spawn + dt / PACING.spawnTime);
      continue;
    }
    tickStatuses(W, e, dt);
    if (!e.alive) continue;
    if (e.hurtFlash > 0) e.hurtFlash = Math.max(0, e.hurtFlash - dt / 0.3);
    if (e.blockFlash > 0) e.blockFlash = Math.max(0, e.blockFlash - dt / 0.3);
    if (e.hitT < 99) e.hitT += dt;
    if (e.react && e.action !== 'stagger' && e.action !== 'block' && e.hitT > 0.4) e.react = null;
    // slowed foes act slower too (their wind-ups last longer: half the slow's strength)
    e.actionT += e.statuses.slow > 0 ? dt * (1 - Math.min(0.9, e.statusPow.slow) * 0.5) : dt;
    if (e._cd > 0) e._cd -= dt;
    V.x = 0;
    V.z = 0;
    const cfg = ENEMY[e.kind] || ENEMY.spear;
    if (e.kind === 'dummy') aiDummy(W, e, cfg, dt);
    else if (!p.alive) {
      if (e.action !== 'idle' && e.action !== 'stagger') {
        e.telegraph = null;
        releaseToken(W, e);
        e.action = 'idle';
        e.actionT = 0;
      }
    } else if (e.kind === 'brute') aiBrute(W, e, cfg, p, dt);
    else if (e.kind === 'dancer') aiDancer(W, e, cfg, p, dt);
    else aiSpear(W, e, cfg, p, dt);

    if (e.action === 'move') avoid(W, e);
    const slow = e.statuses.slow > 0 ? 1 - Math.min(0.9, e.statusPow.slow) : 1;
    const vx = V.x * slow + e._kvx;
    const vz = V.z * slow + e._kvz;
    const kk = Math.exp(-9 * dt);
    e._kvx *= kk;
    e._kvz *= kk;
    if (Math.abs(e._kvx) < 0.01) e._kvx = 0;
    if (Math.abs(e._kvz) < 0.01) e._kvz = 0;
    e.x += vx * dt;
    e.z += vz * dt;
    collide(W.floor, W.obstacles, e, e.r);
    e.speed = Math.sqrt(vx * vx + vz * vz);
    enemyHazards(W, e, dt);
  }
}

function enemyHazards(W, e, dt) {
  const hz = W.hazards;
  let dps = 0;
  for (let i = 0; i < hz.length; i++) {
    const h = hz[i];
    if (h.dps > 0 && inRect(h, e.x, e.z)) dps += h.dps;
  }
  if (dps <= 0) {
    if (e._hazAcc > 0) {
      // stepped out between ticks: the burn it already took still counts
      const amt = e._hazAcc;
      e._hazAcc = 0;
      hitEnemy(W, e, amt, 'fire', false, e.x, e.z, 'hazard', 0, UNBLOCKABLE | NO_EFFECTS | NO_DMG_MUL);
    }
    e._hazT = 0;
    return;
  }
  e._hazAcc += dps * dt;
  e._hazT += dt;
  if (e._hazT >= W.hazardTick) {
    const amt = e._hazAcc;
    e._hazAcc = 0;
    e._hazT = 0;
    hitEnemy(W, e, amt, 'fire', false, e.x, e.z, 'hazard', 0, UNBLOCKABLE | NO_EFFECTS | NO_DMG_MUL);
  }
}
