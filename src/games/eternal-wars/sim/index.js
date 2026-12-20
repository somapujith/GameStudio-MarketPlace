// Eternal Wars combat simulation (COMBAT agent). Pure and deterministic: no three, no DOM, no Math.random, no Date.now.
// Contract: ARCHITECTURE.md "The simulation". Numbers: tuning.js (calibrated by calibration.test.js). Files:
//   index.js (this: state, step order, waves, separation, the effects api, debug)   player.js (the prince)   enemies.js (Asura AI)
//   combat.js (damage, kills, projectiles, zones, statuses)   geom.js (floor polygon, circles, telegraph shapes)   bot.js (a scripted player)
//   nav.js (walking-distance field to the prince: enemies go round pillars and gold)   testkit.js (test chambers, harness, runChamber)
//
// ---------------------------------------------------------------------------------------------------------------------------------
// FIELDS THE RENDERERS READ (ACTORS animates from these; every one is kept current each step)
//
// player.action      'idle' | 'run' | 'strike' | 'dash' | 'cast' | 'special' | 'hurt' | 'dead'
// player.actionT     seconds since the current action began (restarts for every swing of the combo, and when idle <-> run flips)
// player.combo       1..3 during 'strike' (which swing: 1 and 2 light, 3 the heavy overhead chop), 0 otherwise; the dash-strike is 1
// player.dashStrike  true while the swing is the dash-strike
// player.actionDur   s: the current swing / dash / cast / flinch lasts (swings: 17 / 24 / 42 frames, the dash-strike 18; / strikeSpeedMul)
// player.hitAt       s: the current swing's active frame (4 / 8 / 15 frames, the dash-strike 2), 0 outside a swing
// player.specialPhase  during 'special': 'charge' (0.1 s wind-up; held, player.charge 0..1 over 0.35 s more) -> 'lunge' (0.15 s) -> 'recover' (0.3 s)
// player.charge      0..1 special charge (kept through the lunge so the slam can be sized), 0 otherwise
// player.fx, fz      unit facing. Snaps to the move direction while running, to the aim when a swing / cast / special starts
// player.speed       m/s this step;  player.vx, vz  velocity
// player.iframes     s of invulnerability left (dash 0.24, after a hit 0.6);  player.hurtFlash 1 -> 0 over 0.35 s after a hit
// player.dashCharges, dashMax   dash charges now / max (2 + the extra ones of mods.dashCharges; the clip refills together)
// player.gems, gemMax, gemT     divine-cast charges; gemT 0..1 progress of the next one (one every 4 s / mods.gemRegenMul, +0.25 per kill)
//
// enemy.kind         'spear' | 'brute' | 'dancer' | 'dummy'
// enemy.action       'idle' | 'move' | 'windup' | 'attack' | 'recover' | 'stagger' | 'block' | 'dodge' | 'dead'
//                    windup = telegraphing (enemy.telegraph is set); attack = the blow itself (0.14-0.2 s right after t hits 1);
//                    recover = after the blow (the dancer's 0.8 s vulnerable window: enemy.vulnerable = true);
//                    stagger = flinched / shield broken (no attacks); block = the brute's shield just stopped a blow (0.25 s);
//                    dodge = the dancer skipping away from a swing (0.22 s)
// enemy.attack       during windup / attack: 'throw' (spear) | 'slam' (brute) | 'slash1' | 'slash2' (dancer), else null
// enemy.combo        the dancer's slash number (1 | 2) while slashing, else 0
// enemy.actionT      seconds in the current action
// enemy.telegraph    null | { shape: 'line'|'circle'|'cone', x, z, fx, fz, r, len, w, arc, t (0..1), dur (s), seq (unique per telegraph) }
//                    line: from x,z along fx,fz, length len, full width w (spear).  circle: centre x,z radius r (brute slam, centred
//                    0.9 m ahead of it).  cone: apex x,z facing fx,fz, radius r, full angle arc in radians (dancer).
//                    Damage lands only inside the shape at t = 1 (the spear flies along its line and stops at its end).
// enemy.fx, fz       unit facing (the brute's shield faces this way: it blocks blows from the front 120 degrees)
// enemy.spawn        0 -> 1 over 0.7 s spawn-in (cannot act or be hurt meanwhile);  enemy.dying 0 -> 1 over 0.8 s, then removed
// enemy.hurtFlash    1 -> 0 over 0.3 s after damage;  enemy.blockFlash 1 -> 0 over 0.3 s after a blocked blow
// enemy.speed        m/s this step;  enemy.statuses {burn, slow, weaken, shock} seconds left (statusPow: their strength)
//
// projectiles: { id, kind: 'spear'|'bolt'|'lightning'|'fire'|'wave'|'shadow', owner, x, z, px, pz, vx, vz, r, life }  (pooled objects)
// zones:       { id, kind, owner, x, z, r, t, life, dps, element }
//
// EVENTS (contract + additions marked *):
// swing {combo, x, z, fx, fz, heavy, *range, *arc, *shape: 'arc'|'rect', *w, *dash}  at the swing's active frame (when the blade sweeps)
// *dash-steer {x, z, fx, fz}  a direction pressed in the dash's first 3 frames re-aimed it   *guard-break {id, kind, x, z}  a brute's shield gave
// hit {target, id, kind, x, z, amount, element, heavy, crit, blocked, *source: 'strike'|'special'|'cast'|'dash'|'effect'|'zone'|'status'|'hazard'|'spear'|'slam'|'slash'}
// kill {id, kind, x, z, boss}   dash {x, z, fx, fz}   cast {kind, x, z, fx, fz}   special {x, z, fx, fz, charge} (on release)
// player-hurt {amount, hp}   player-dead {x, z}   spawn {id, kind, x, z}   heal {amount, hp}   chain {from, to: [{x, z, *id}], element}
// telegraph {id, kind, shape, x, z, *fx, *fz, *r, *len, *w, *arc, *duration, *attack}
// wave {index (0-based), count (enemies in it), *total (waves in the chamber)}   cleared {}
// zone {id, kind, x, z, r, *life, *owner}   projectile {id, kind, x, z, *owner, *vx, *vz, *r, *life}
// *projectile-end {id, kind, x, z, reason: 'hit'|'wall'|'blocked'|'expire'}   *enemy-attack {id, kind, attack, shape, x, z, fx, fz, r, len} (the blow lands)
// *slam {x, z, r, charge} (the special lands)   *dodge {id, kind, x, z, fx, fz} (a dancer skips away)   *cast-empty {x, z} (no gems)
// *wave-clear {index, remaining} (every enemy of the waves so far is dead; `remaining` waves of chamber.waves are not spawned yet)
// *impact {weight: 'light'|'heavy'|'veryHeavy'|'block'|'hurt', source, x, z, fx, fz, hits, kills, combo?, charge?}  ONE per landed
//          action (a swing that struck three foes is one impact): drives the hit-stop dip (timescale.js), rumble and the layered sound.
//          light = strike 1-2, a cast, a dash burst; heavy = strike 3, the slam; veryHeavy = a full-charge slam or a big foe's death;
//          block = only shields were struck; hurt = a blow landed on the prince
// *last-kill {id, kind, x, z, boss, iframes} the final foe of the final wave died (just before `cleared`); the prince is invulnerable
//          for `iframes` sim seconds (the slow motion + 1 s)
//
// TIME: state.hitstop is always 0 now (kept for old readers). The sim never freezes and always steps a fixed STEP; slow motion and
// hit-stop are how often Game.js steps it (sim/timescale.js). sim.hold(actions) notes presses on a real step that runs no sim step.
//
// WAVES: sim.spawnWave(list) -> the enemies made; *sim.spawnNextWave() spawns chamber.waves[next] (false when none is left).
// state.cleared turns true once every list of chamber.waves has been spawned and every enemy is dead (a chamber without waves starts
// cleared). Training dummies (kind 'dummy': stations with id 'dummy', chamber.dummies [{x, z}], or a spawned {kind:'dummy'}) never
// die (health floors at 1, refills after 2.5 s untouched) and never hold a chamber open. Loading a hall chamber heals the prince.
//
// DEBUG (window.__eternalwars.ctx.sim.debug): god(on), killAll(), spawn(kind, x, z) -> id (an extra, not part of a wave), hurt(n),
// heal(), autoplay('novice'|'average'|'expert'|false) -> Promise: the scripted player fights whenever there are enemies (screenshots!)
// ---------------------------------------------------------------------------------------------------------------------------------
import { ENEMY, PACING, PLAYER, REALM_INDEX, SHAKE_TAU, enemyHealth } from './tuning.js';
import { TIMESCALE, durationOf } from './timescale.js';
import { buildFloor, collide } from './geom.js';
import { buildNav, createNav, updateNav } from './nav.js';
import { chain, damageCircle, healPlayer, hurtPlayer, killEnemy, knockEnemy, nudgeInside, setStatus, spawnZone, stepProjectiles, stepZones, runEffects, NO_EFFECTS, UNBLOCKABLE } from './combat.js';
import { clearPresses, createPressBuffer, dashMaxOf, notePresses, stepPlayer } from './player.js';
import { dancerSeesSwing, makeEnemy, primeEnemy, stepEnemies } from './enemies.js';
import { WEAPONS, weaponOf } from './weapons.js';
import { HURTBOX, partsOf } from './hurtbox.js';

const DEFAULT_MODS = Object.freeze({
  damageMul: 1, strikeSpeedMul: 1, moveSpeedMul: 1, dashDistMul: 1, dashCharges: 1, damageTakenMul: 1, gemRegenMul: 1,
  castDamageMul: 1, specialDamageMul: 1, castKind: 'bolt', dashKind: null, effects: [],
  weapon: 'khadga', critChance: 0, critMul: 1.5,
});

/**
 * The prince cannot be hurt during the last kill's slow motion and for 1 s after it. Sim seconds: the slow motion's whole SCREEN length
 * (an upper bound of the sim time it takes, whatever its depth) + 1 s.
 */
export const LAST_KILL_IFRAMES = durationOf(TIMESCALE.lastKill) + 1;

const NEUTRAL = Object.freeze({ moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, aiming: false, strike: false, dash: false, cast: false, interact: false, pause: false, special: false, specialPress: false, specialReleased: false });

function makePlayer() {
  return {
    id: 'player', x: 0, z: 0, px: 0, pz: 0, fx: 0, fz: -1, r: PLAYER.r, hp: PLAYER.health, maxHp: PLAYER.health,
    gems: PLAYER.cast.gemMax, gemMax: PLAYER.cast.gemMax, gemT: 0, alive: true,
    action: 'idle', combo: 0, actionT: 0, charge: 0, iframes: 0, hurtFlash: 0, speed: 0,
    vx: 0, vz: 0, dashCharges: dashMaxOf(null), dashMax: dashMaxOf(null), specialPhase: null, dashStrike: false, actionDur: 0, hitAt: 0,
    weapon: 'khadga', stage: null, target: null,
  };
}

export function createSim({ rng, emit = () => {} } = {}) {
  if (typeof rng !== 'function') throw new Error('createSim needs an rng (ctx.rng.fork("sim"))');
  const state = {
    time: 0, hitstop: 0, shake: 0, cleared: true, debugHitboxes: false,
    player: makePlayer(), enemies: [], projectiles: [], zones: [],
    wave: 0, waves: 0, // additions: waves spawned so far / waves in the chamber
  };

  // the world every internal module works on
  const W = {
    state, rng, emit, mods: { ...DEFAULT_MODS, effects: [] }, weapon: weaponOf('khadga'), chamber: null, floor: null, obstacles: [], hazards: [],
    multiLeft: 0, multiAt: 0, specMulti: 0, specMultiAt: 0, lastCrit: false,
    nextId: 1, tgSeq: 0, attackers: 0, maxAttackers: PACING.maxAttackers[0], realmIndex: 0,
    buf: createPressBuffer(), comboT: 0, nextCombo: 1, swing: null, strikeHit: false, strikeScale: 1, castFired: false, dashRecharge: 0, dashSpeed: 0,
    sinceDash: 99, specCd: 0, specPhase: null, specT: 0, lungeSpeed: 0, hazAcc: 0, hazT: PACING.hazardTick, hazardTick: PACING.hazardTick,
    shakeSlam: PLAYER.shake.slam, effectDepth: 0, god: false, kills: 0, damageTaken: 0, waveIndex: 0,
    bigKills: 0, lastKill: null, // presentation bookkeeping (combat.js killEnemy): big foes killed, the most recent kill
    projPool: [], zonePool: [],
    nav: createNav(0.5), navT: 0,
    api: null,
    findEnemy(id) {
      const list = state.enemies;
      for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
      return null;
    },
    dancerSeesSwing: (e) => dancerSeesSwing(W, e),
  };

  // ------------------------------------------------------------ the blessing api (ARCHITECTURE.md "Modifiers and blessing effects")
  W.api = {
    damageCircle: (x, z, r, amount, element = 'physical') => damageCircle(W, x, z, r, amount, element, 'effect', 0, UNBLOCKABLE | NO_EFFECTS),
    chain: (fromEnemyId, jumps, range, amount, element = 'lightning') => chain(W, fromEnemyId, jumps, range, amount, element),
    status: (enemyId, kind, seconds, power) => setStatus(W, W.findEnemy(enemyId), kind, seconds, power),
    zone: (kind, x, z, r, seconds, dps, element) => spawnZone(W, kind, 'player', x, z, r, seconds, dps, element || kind),
    heal: (amount) => healPlayer(W, amount),
    knockback(enemyId, fromX, fromZ, force) {
      const e = W.findEnemy(enemyId);
      if (e && e.alive) knockEnemy(e, fromX, fromZ, force);
    },
    nearest(x, z, n = 1, range = Infinity) {
      const out = [];
      for (const e of state.enemies) {
        if (!e.alive || e.spawn < 1 || e.kind === 'dummy') continue;
        const d = Math.hypot(e.x - x, e.z - z);
        if (d <= range) out.push({ e, d });
      }
      out.sort((a, b) => a.d - b.d);
      return out.slice(0, n).map((o) => o.e);
    },
    player: () => state.player,
    enemy: (id) => W.findEnemy(id),
    rng: () => rng(),
    emit: (type, data) => emit(type, data),
  };

  function setMods(m) {
    const next = { ...DEFAULT_MODS, ...(m || {}) };
    next.effects = Array.isArray(next.effects) ? next.effects.slice() : [];
    for (const k of ['damageMul', 'strikeSpeedMul', 'moveSpeedMul', 'dashDistMul', 'damageTakenMul', 'gemRegenMul', 'castDamageMul', 'specialDamageMul']) {
      if (!Number.isFinite(next[k])) next[k] = 1;
    }
    if (!Number.isFinite(next.critChance) || next.critChance < 0) next.critChance = 0;
    if (!Number.isFinite(next.critMul) || next.critMul < 1) next.critMul = 1.5;
    W.runWeapon = next.weapon;
    if (W.weaponOverride) next.weapon = W.weaponOverride;
    W.mods = next;
    const wpn = weaponOf(next.weapon);
    if (wpn !== W.weapon && state.player.action === 'strike') {
      // a weapon change mid-swing (the rack, debug): the swing ends, the combo starts over
      state.player.action = 'idle';
      state.player.actionT = 0;
      state.player.combo = 0;
    }
    W.weapon = wpn;
    state.player.weapon = wpn.id;
  }

  function resetTransient() {
    state.hitstop = 0;
    state.shake = 0;
    W.projPool.push(...state.projectiles);
    state.projectiles.length = 0;
    W.zonePool.push(...state.zones);
    state.zones.length = 0;
    state.enemies.length = 0;
    W.attackers = 0;
    clearPresses(W);
    W.comboT = 0;
    W.specCd = 0;
    W.sinceDash = 99;
    W.hazAcc = 0;
    W.hazT = W.hazardTick;
    W.waveIndex = 0;
    W.waveClearSent = false;
    W.lastKill = null;
    state.wave = 0;
  }

  function loadChamber(c) {
    W.chamber = c || null;
    resetTransient();
    W.floor = buildFloor(c?.floor);
    W.obstacles = Array.isArray(c?.obstacles) ? c.obstacles.filter((o) => o && Number.isFinite(o.x) && Number.isFinite(o.z) && o.r > 0) : [];
    const okRect = (h) => h && Number.isFinite(h.x0) && Number.isFinite(h.x1) && Number.isFinite(h.z0) && Number.isFinite(h.z1);
    W.hazards = (Array.isArray(c?.hazards) ? c.hazards : []).filter(okRect).map((h) => ({
      ...h,
      dps: h.dps || 0,
      slow: h.slow || 0,
      minX: Math.min(h.x0, h.x1), maxX: Math.max(h.x0, h.x1), minZ: Math.min(h.z0, h.z1), maxZ: Math.max(h.z0, h.z1),
    }));
    buildNav(W.nav, W.floor, c?.floor, W.obstacles, W.hazards, 0.45);
    W.navT = 0;
    W.realmIndex = REALM_INDEX[c?.realm] ?? 0;
    W.maxAttackers = PACING.maxAttackers[W.realmIndex] ?? 2;
    state.waves = Array.isArray(c?.waves) ? c.waves.length : 0;
    state.cleared = state.waves === 0;

    const p = state.player;
    p.x = p.px = c?.entry?.x ?? 0;
    p.z = p.pz = c?.entry?.z ?? 0;
    nudgeInside(W, p, p.r);
    p.px = p.x;
    p.pz = p.z;
    p.fx = 0;
    p.fz = -1;
    p.vx = p.vz = 0;
    p.speed = 0;
    p.iframes = 0;
    p.hurtFlash = 0;
    p.combo = 0;
    p.charge = 0;
    p.specialPhase = null;
    p.dashCharges = p.dashMax = dashMaxOf(W.mods);
    p.dashStrike = false;
    p.actionDur = 0;
    p.hitAt = 0;
    // the hall is the pool of rebirth: whoever enters it is whole again
    if (c?.kind === 'hall' || c?.realm === 'hall') {
      p.hp = p.maxHp;
      p.alive = true;
      p.gems = p.gemMax;
      p.gemT = 0;
    }
    p.action = p.alive ? 'idle' : 'dead';
    p.actionT = 0;
    // training dummies: stations with id 'dummy', or chamber.dummies [{x, z}]
    const dummies = [];
    for (const s of c?.stations || []) if (s && s.id === 'dummy') dummies.push(s);
    for (const d of c?.dummies || []) if (d) dummies.push(d);
    for (const d of dummies) addEnemy('dummy', d.x, d.z, true);
  }

  function addEnemy(kind, x, z, instant = false) {
    const k = ENEMY[kind] ? kind : 'spear';
    const hp = k === 'dummy' ? ENEMY.dummy.hp : enemyHealth(k, W.realmIndex);
    const e = makeEnemy(W, k, Number(x) || 0, Number(z) || 0, hp);
    e.kind = kind in ENEMY ? kind : k;
    nudgeInside(W, e, e.r);
    e.px = e.x;
    e.pz = e.z;
    // face the prince
    const p = state.player;
    const dx = p.x - e.x;
    const dz = p.z - e.z;
    const l = Math.hypot(dx, dz);
    if (l > 1e-6) {
      e.fx = dx / l;
      e.fz = dz / l;
    }
    primeEnemy(W, e);
    if (instant) e.spawn = 1;
    state.enemies.push(e);
    emit('spawn', { id: e.id, kind: e.kind, x: e.x, z: e.z });
    return e;
  }

  /** Spawn a list of enemies [{kind, x, z}] (each rises for 0.9 s); returns them. Training dummies never hold a chamber open. */
  function spawnWave(list) {
    const items = Array.isArray(list) ? list : [];
    const made = [];
    let fighters = 0;
    for (const s of items) {
      if (!s) continue;
      const e = addEnemy(s.kind, s.x, s.z);
      made.push(e);
      if (e.kind !== 'dummy') fighters++;
    }
    const index = W.waveIndex++;
    W.waveClearSent = false;
    state.wave = W.waveIndex;
    if (fighters > 0) state.cleared = false;
    emit('wave', { index, count: made.length, total: state.waves });
    return made;
  }

  // ------------------------------------------------------------ separation: bodies do not overlap (the dash passes through enemies)
  function separate() {
    const list = state.enemies;
    const p = state.player;
    const pSolid = p.alive && p.action !== 'dash';
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive || a.spawn < 1) continue;
      const ma = ENEMY[a.kind]?.mass || 1;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive || b.spawn < 1) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const min = a.r + b.r;
        const dd = dx * dx + dz * dz;
        if (dd >= min * min) continue;
        const d = Math.sqrt(dd) || 1e-4;
        const push = min - d;
        const mb = ENEMY[b.kind]?.mass || 1;
        const wa = mb / (ma + mb);
        const nx = dd > 0 ? dx / d : 1;
        const nz = dd > 0 ? dz / d : 0;
        a.x -= nx * push * wa;
        a.z -= nz * push * wa;
        b.x += nx * push * (1 - wa);
        b.z += nz * push * (1 - wa);
      }
      if (pSolid) {
        const dx = a.x - p.x;
        const dz = a.z - p.z;
        const min = a.r + p.r;
        const dd = dx * dx + dz * dz;
        if (dd < min * min) {
          const d = Math.sqrt(dd) || 1e-4;
          const push = min - d;
          const wa = 1.5 / (ma + 1.5); // the prince weighs 1.5 light enemies; the brute (3) shoves him
          const nx = dd > 0 ? dx / d : 1;
          const nz = dd > 0 ? dz / d : 0;
          a.x += nx * push * wa;
          a.z += nz * push * wa;
          p.x -= nx * push * (1 - wa);
          p.z -= nz * push * (1 - wa);
        }
      }
    }
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.alive && a.spawn >= 1) collide(W.floor, W.obstacles, a, a.r);
    }
    if (pSolid) collide(W.floor, W.obstacles, p, p.r);
  }

  function checkCleared() {
    const list = state.enemies;
    // drop finished corpses (in place)
    let w = 0;
    let alive = 0;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.alive && e.dying >= 1) continue;
      list[w++] = e;
      if (e.alive && e.kind !== 'dummy') alive++;
    }
    list.length = w;
    if (state.cleared || W.waveIndex === 0) return;
    if (alive > 0) {
      W.waveClearSent = false;
      return;
    }
    const remaining = Math.max(0, state.waves - W.waveIndex);
    if (remaining > 0) {
      if (!W.waveClearSent) {
        W.waveClearSent = true;
        emit('wave-clear', { index: W.waveIndex - 1, remaining });
      }
      return;
    }
    state.cleared = true;
    // the last kill of the encounter: the prince is untouchable through its slow motion (+1 s); the presentation slows time
    const k = W.lastKill;
    if (k) {
      const p = state.player;
      if (p.alive) p.iframes = Math.max(p.iframes, LAST_KILL_IFRAMES);
      emit('last-kill', { id: k.id, kind: k.kind, x: k.x, z: k.z, boss: !!k.boss, iframes: LAST_KILL_IFRAMES });
      W.lastKill = null;
    }
    emit('cleared', {});
    runEffects(W, 'clear', {});
  }

  const tickEv = { dt: 0 };
  let hasTick = false;
  let autoBot = null; // debug.autoplay: the scripted player fights while there is something to fight

  function foesLeft() {
    const list = state.enemies;
    for (let i = 0; i < list.length; i++) if (list[i].alive && list[i].kind !== 'dummy') return true;
    return false;
  }

  function step(dt, actions) {
    const a = autoBot && state.player.alive && foesLeft() ? autoBot.update(sim, dt) : actions || NEUTRAL;
    state.time += dt;
    const p = state.player;
    p.px = p.x;
    p.pz = p.z;
    const list = state.enemies;
    for (let i = 0; i < list.length; i++) {
      list[i].px = list[i].x;
      list[i].pz = list[i].z;
    }
    const pr = state.projectiles;
    for (let i = 0; i < pr.length; i++) {
      pr[i].px = pr[i].x;
      pr[i].pz = pr[i].z;
    }
    notePresses(W, a);
    // (no freeze: hit-stop is the presentation time-scale, timescale.js; state.hitstop stays 0 for old readers)
    if (state.shake > 0) {
      state.shake *= Math.exp(-dt / SHAKE_TAU);
      if (state.shake < 0.01) state.shake = 0;
    }

    stepPlayer(W, dt, a);
    // the walking-distance field to the prince: rebuilt when he changes cell, at most 5 times a second
    if (W.navT > 0) W.navT -= dt;
    if (W.navT <= 0 && state.player.alive && updateNav(W.nav, state.player.x, state.player.z)) W.navT = 0.2;
    stepEnemies(W, dt);
    separate();
    stepProjectiles(W, dt);
    stepZones(W, dt);
    if (hasTick) {
      tickEv.dt = dt;
      runEffects(W, 'tick', tickEv);
    }
    checkCleared();
  }

  const sim = {
    state,
    get chamber() {
      return W.chamber;
    },
    get mods() {
      return W.mods;
    },
    /** Addition: the navigation field (nav.js) - distances to the prince; the bot uses it to walk around pillars and gold. */
    get nav() {
      return W.nav;
    },
    /** Addition: the chamber's hazards with their bounds (minX, maxX, minZ, maxZ) as the sim uses them. */
    get hazards() {
      return W.hazards;
    },
    loadChamber,
    spawnWave,
    /** Addition: spawn the next list of chamber.waves (returns false when none is left). */
    spawnNextWave() {
      const waves = W.chamber?.waves;
      if (!Array.isArray(waves) || W.waveIndex >= waves.length) return false;
      spawnWave(waves[W.waveIndex]);
      return true;
    },
    step,
    /**
     * Addition: a real step passed without a sim step (slow motion between two steps, timescale.js): the presses are noted into the
     * sim's own buffer so none is lost; nothing moves, the clock does not advance.
     */
    hold(actions) {
      const a = autoBot && state.player.alive && foesLeft() ? null : actions;
      if (a) notePresses(W, a);
    },
    step,
    setMods(m) {
      setMods(m);
      hasTick = W.mods.effects.some((ef) => ef && ef.on === 'tick');
      const p = state.player;
      p.dashMax = dashMaxOf(W.mods);
      if (p.dashCharges > p.dashMax) p.dashCharges = p.dashMax;
    },
    setPlayer({ hp, maxHp, gemMax } = {}) {
      const p = state.player;
      if (Number.isFinite(maxHp) && maxHp > 0) p.maxHp = maxHp;
      if (Number.isFinite(gemMax) && gemMax >= 0) {
        p.gemMax = gemMax;
        if (p.gems > gemMax) p.gems = gemMax;
      }
      if (Number.isFinite(hp)) {
        p.hp = Math.max(0, Math.min(hp, p.maxHp));
        if (p.hp > 0 && !p.alive) {
          p.alive = true;
          p.action = 'idle';
          p.actionT = 0;
        }
      } else if (p.hp > p.maxHp) p.hp = p.maxHp;
    },
    /** Additions for tests / the calibration bot: running totals. */
    stats() {
      return { kills: W.kills, damageTaken: W.damageTaken, attackers: W.attackers };
    },
    api: W.api,
    debug: {
      god(on = true) {
        W.god = !!on;
      },
      killAll() {
        for (const e of state.enemies) if (e.alive && e.kind !== 'dummy') killEnemy(W, e);
      },
      /** An extra enemy (not part of a wave: it does not change state.cleared). */
      spawn(kind = 'spear', x = 0, z = -4) {
        return addEnemy(kind, x, z).id;
      },
      hurt(n = 10) {
        const p = state.player;
        const was = p.iframes;
        p.iframes = 0;
        const god = W.god;
        W.god = false;
        hurtPlayer(W, n, 'physical', p.x + p.fx, p.z + p.fz, 'debug', null);
        W.god = god;
        if (!p.alive) return;
        p.iframes = Math.max(p.iframes, was);
      },
      /**
       * The scripted player (bot.js) takes over whenever there are enemies to fight (real input otherwise): screenshots and soak tests
       * without hands. skill 'novice'|'average'|'expert', or false to stop. Loads the bot on demand; resolves true when it is on.
       */
      autoplay(skill = 'average') {
        if (!skill) {
          autoBot = null;
          return Promise.resolve(false);
        }
        return import('./bot.js').then(({ createBot }) => {
          autoBot = createBot({ rng: typeof rng.fork === 'function' ? rng.fork('autoplay') : rng, skill });
          return true;
        });
      },
      /**
       * Play another weapon's moveset (weapons.js: 'khadga'|'gada'|'katar'|'urumi'|'dhanush'|'chakra'); null hands it back to the run's
       * equipped one. The actors still draw the Khadga's poses for the others (slice 1).
       */
      weapon(id = null) {
        W.weaponOverride = id && WEAPONS[id] ? id : null;
        setMods({ ...W.mods, weapon: W.runWeapon });
        return W.weapon.id;
      },
      /**
       * The hurtbox overlay (render/debug-hitboxes.js reads these): on / off / toggled when no argument is given; `hold` = seconds each
       * blow's shape stays drawn (default 0.3; longer for screenshots).
       */
      hitboxes(on, hold = null) {
        state.debugHitboxes = on === undefined ? !state.debugHitboxes : !!on;
        state.debugHitboxHold = Number.isFinite(hold) && hold > 0 ? hold : null;
        return state.debugHitboxes;
      },
      /** Every enemy's hurtbox parts in world space (for tests and the overlay): [{ id, kind, parts: [{ x, z, r, name }] }]. */
      hurtboxes() {
        return state.enemies.filter((e) => e.alive).map((e) => ({
          id: e.id, kind: e.kind, x: e.x, z: e.z, fx: e.fx, fz: e.fz, r: e.r,
          parts: partsOf(e).map((p) => ({ x: e.x + e.fx * p.a + e.fz * p.c, z: e.z + e.fz * p.a - e.fx * p.c, r: p.r, name: p.name })),
        }));
      },
      heal() {
        const p = state.player;
        if (!p.alive) {
          p.alive = true;
          p.action = 'idle';
          p.actionT = 0;
        }
        healPlayer(W, p.maxHp);
      },
    },
  };
  setMods(null);
  return sim;
}

export { NEUTRAL as NEUTRAL_ACTIONS, HURTBOX, WEAPONS };
