// The prince (COMBAT agent): movement, the Khadga combo, dash, divine cast, charged special, hurt and death.
// Internal to sim/ (see index.js for the public fields). One call per fixed step; no allocations except event payloads.
import { CASTS, DASH_KINDS, PLAYER } from './tuning.js';
import { collide, inRect } from './geom.js';
import { BREAKS, UNBLOCKABLE, BLOCKED, KILLED, MISS, damageCircle, drainPlayer, hitEnemy, checkPlayerDeath, runEffects, spawnProjectile, spawnZone } from './combat.js';

const T = PLAYER;

/** Presses arriving this step go into the buffer (latest wins; on the same step dash > strike > cast). */
export function notePresses(W, a) {
  if (a.cast) setBuf(W, 'cast');
  if (a.strike) setBuf(W, 'strike');
  if (a.dash) setBuf(W, 'dash');
}

function setBuf(W, kind) {
  W.buf = kind;
  W.bufT = T.buffer;
}

function consume(W) {
  W.buf = null;
  W.bufT = 0;
}

function setIdle(W) {
  const p = W.state.player;
  p.action = 'idle';
  p.actionT = 0;
  p.combo = 0;
  p.charge = 0;
  W.specPhase = null;
  p.specialPhase = null;
}

/** Face the aim (or keep the facing); without a real aim, snap to the best enemy in front (soft aim assist). */
function aimFacing(W, a) {
  const p = W.state.player;
  let ax = a.aimX || 0;
  let az = a.aimZ || 0;
  if (ax * ax + az * az < 1e-6) {
    ax = p.fx;
    az = p.fz;
  }
  if (!a.aiming) {
    let best = null;
    let bestScore = Infinity;
    const list = W.state.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.alive || e.spawn < 1) continue;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > T.assist.range + e.r || d < 1e-6) continue;
      const cos = (dx * ax + dz * az) / d;
      if (cos < T.assist.cos) continue;
      const score = d * (2 - cos);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (best) {
      ax = best.x - p.x;
      az = best.z - p.z;
    }
  }
  const l = Math.sqrt(ax * ax + az * az);
  if (l > 1e-6) {
    p.fx = ax / l;
    p.fz = az / l;
  }
}

function startStrike(W, a, combo) {
  const p = W.state.player;
  consume(W);
  aimFacing(W, a);
  p.action = 'strike';
  p.actionT = 0;
  p.combo = combo;
  p.charge = 0;
  W.strikeHit = false;
  W.comboT = 0;
  W.strikeScale = 1 / Math.max(0.3, W.mods.strikeSpeedMul || 1);
  // dancers may skip back from a swing they see coming
  const list = W.state.enemies;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.kind === 'dancer' && e.alive && e.spawn >= 1) W.dancerSeesSwing(e);
  }
}

function strikeHit(W, s) {
  const p = W.state.player;
  const cosHalf = Math.cos(s.arc / 2);
  W.emit('swing', { combo: p.combo, x: p.x, z: p.z, fx: p.fx, fz: p.fz, heavy: s.heavy, range: s.range, arc: s.arc });
  let hits = 0;
  let blocked = 0;
  let kills = 0;
  let cx = 0;
  let cz = 0;
  const big0 = W.bigKills;
  const list = W.state.enemies;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.alive || e.spawn < 1) continue;
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > s.range + e.r) continue;
    if (d > e.r + p.r * 0.5 && (dx * p.fx + dz * p.fz) / d < cosHalf) continue;
    const ex = e.x;
    const ez = e.z;
    const res = hitEnemy(W, e, s.dmg, 'physical', s.heavy, p.x, p.z, 'strike', s.knock, 0);
    if (res === MISS) continue;
    hits++;
    cx += ex;
    cz += ez;
    if (res === BLOCKED) blocked++;
    if (res === KILLED) kills++;
  }
  if (hits) {
    const st = W.state;
    const solid = hits > blocked;
    st.shake = Math.max(st.shake, !solid ? T.shake.block : s.heavy ? T.shake.heavy : T.shake.light);
    const weight = !solid ? 'block' : W.bigKills > big0 ? 'veryHeavy' : s.heavy ? 'heavy' : 'light';
    W.emit('impact', { weight, source: 'strike', x: cx / hits, z: cz / hits, fx: p.fx, fz: p.fz, combo: p.combo, hits, kills });
  }
}

function startDash(W, a) {
  const p = W.state.player;
  consume(W);
  let dx = a.moveX || 0;
  let dz = a.moveZ || 0;
  const l = Math.sqrt(dx * dx + dz * dz);
  if (l > 0.2) {
    dx /= l;
    dz /= l;
  } else {
    dx = p.fx;
    dz = p.fz;
  }
  p.fx = dx;
  p.fz = dz;
  p.action = 'dash';
  p.actionT = 0;
  p.combo = 0;
  p.charge = 0;
  W.specPhase = null;
  p.specialPhase = null;
  p.dashCharges--;
  W.dashRecharge = 0;
  W.dashSpeed = (T.dash.dist * (W.mods.dashDistMul || 1)) / T.dash.time;
  p.iframes = Math.max(p.iframes, T.dash.iframes);
  const ev = { x: p.x, z: p.z, fx: dx, fz: dz };
  W.emit('dash', ev);
  const dk = W.mods.dashKind && DASH_KINDS[W.mods.dashKind];
  if (W.mods.dashKind === 'fire' && dk) spawnZone(W, 'fire', 'player', p.x, p.z, dk.zoneR, dk.zoneT, dk.dps, dk.element);
  runEffects(W, 'dash', ev);
}

function endDash(W) {
  const p = W.state.player;
  const kind = W.mods.dashKind;
  const dk = kind && DASH_KINDS[kind];
  if (dk && (kind === 'shadow' || kind === 'water')) {
    // a burst where the dash ends (a short, harmless zone so the vfx can draw it from state.zones too)
    const n = damageCircle(W, p.x, p.z, dk.r, dk.dmg, dk.element, 'dash', dk.knock || 2, UNBLOCKABLE);
    spawnZone(W, kind, 'player', p.x, p.z, dk.r, 0.3, 0, dk.element);
    if (n) W.emit('impact', { weight: 'light', source: 'dash', x: p.x, z: p.z, fx: p.fx, fz: p.fz, hits: n, kills: 0 });
  }
  setIdle(W);
}

function startCast(W, a) {
  const p = W.state.player;
  consume(W);
  if (p.gems < 1) {
    W.emit('cast-empty', { x: p.x, z: p.z });
    return false;
  }
  p.gems--;
  aimFacing(W, a);
  p.action = 'cast';
  p.actionT = 0;
  p.combo = 0;
  W.castFired = false;
  return true;
}

function fireCast(W) {
  const p = W.state.player;
  const kind = CASTS[W.mods.castKind] ? W.mods.castKind : 'bolt';
  const c = CASTS[kind];
  const x = p.x + p.fx * (p.r + 0.2);
  const z = p.z + p.fz * (p.r + 0.2);
  spawnProjectile(W, kind, 'player', x, z, p.fx, p.fz, c.speed, c.r, c.life, c.dmg * (W.mods.castDamageMul || 1), c.element, c.pierce, null);
  const ev = { kind, x: p.x, z: p.z, fx: p.fx, fz: p.fz };
  W.emit('cast', ev);
  runEffects(W, 'cast', ev);
}

function startSpecial(W, a) {
  const p = W.state.player;
  aimFacing(W, a);
  p.action = 'special';
  p.actionT = 0;
  p.combo = 0;
  p.charge = 0;
  W.specPhase = 'charge';
  p.specialPhase = 'charge';
  W.specT = 0;
}

function releaseSpecial(W, a) {
  const p = W.state.player;
  p.charge = Math.max(T.special.minCharge, p.charge);
  aimFacing(W, a);
  W.specPhase = 'lunge';
  p.specialPhase = 'lunge';
  W.specT = 0;
  W.lungeSpeed = (T.special.dist0 + T.special.dist1 * p.charge) / T.special.lungeT;
  W.emit('special', { x: p.x, z: p.z, fx: p.fx, fz: p.fz, charge: p.charge });
}

function slam(W) {
  const p = W.state.player;
  const S = T.special;
  const cx = p.x + p.fx * S.ahead;
  const cz = p.z + p.fz * S.ahead;
  const r = S.r0 + S.r1 * p.charge;
  const dmg = (S.dmg0 + S.dmg1 * p.charge) * (W.mods.specialDamageMul || 1);
  W.emit('slam', { x: cx, z: cz, r, charge: p.charge });
  let hits = 0;
  let kills = 0;
  const big0 = W.bigKills;
  const list = W.state.enemies;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.alive || e.spawn < 1) continue;
    const dx = e.x - cx;
    const dz = e.z - cz;
    const R = r + e.r;
    if (dx * dx + dz * dz > R * R) continue;
    const res = hitEnemy(W, e, dmg, 'physical', true, p.x, p.z, 'special', S.knock, BREAKS);
    if (res !== MISS) hits++;
    if (res === KILLED) kills++;
  }
  const st = W.state;
  // the slam shakes the floor whether or not it lands: 0.6 at the least charge .. 0.8 at full
  st.shake = Math.max(st.shake, T.shake.special * (0.75 + 0.25 * p.charge));
  if (hits) {
    const weight = p.charge >= T.special.fullCharge || W.bigKills > big0 ? 'veryHeavy' : 'heavy';
    W.emit('impact', { weight, source: 'special', x: cx, z: cz, fx: p.fx, fz: p.fz, charge: p.charge, hits, kills });
  }
}

/** Hazards under the prince: the slowest one slows him, every one drains health (reported in ticks). Returns the speed factor. */
function hazards(W, dt) {
  const p = W.state.player;
  const list = W.hazards;
  let slow = 0;
  let dps = 0;
  let kind = null;
  for (let i = 0; i < list.length; i++) {
    const h = list[i];
    if (!inRect(h, p.x, p.z)) continue;
    if (h.slow > slow) slow = h.slow;
    if (h.dps > 0) {
      dps += h.dps;
      kind = h.kind;
    }
  }
  if (dps > 0 && p.alive) {
    W.hazAcc += drainPlayer(W, dps * dt);
    W.hazKind = kind;
    W.hazT += dt;
    if (W.hazT >= W.hazardTick) reportHazard(W);
    checkPlayerDeath(W);
  } else {
    if (W.hazAcc > 0) reportHazard(W); // stepped out: report what was drained since the last tick
    W.hazT = W.hazardTick; // the next entry reports at once
  }
  return 1 - Math.min(0.9, slow);
}

function reportHazard(W) {
  const p = W.state.player;
  const amt = W.hazAcc;
  W.hazT = 0;
  W.hazAcc = 0;
  if (amt <= 0) return;
  const kind = W.hazKind;
  W.emit('hit', { target: 'player', id: 'player', kind, x: p.x, z: p.z, amount: amt, element: kind === 'gold' ? 'fire' : 'physical', heavy: false, crit: false, blocked: false, source: 'hazard' });
  W.emit('player-hurt', { amount: amt, hp: Math.max(0, p.hp) });
}

export function stepPlayer(W, dt, a) {
  const p = W.state.player;
  const m = W.mods;

  // timers
  if (W.bufT > 0) {
    W.bufT -= dt;
    if (W.bufT <= 0) consume(W);
  }
  if (p.iframes > 0) p.iframes = Math.max(0, p.iframes - dt);
  if (p.hurtFlash > 0) p.hurtFlash = Math.max(0, p.hurtFlash - dt / T.hurt.flash);
  if (W.comboT > 0) W.comboT -= dt;
  const dmax = Math.max(1, Math.min(3, m.dashCharges | 0 || 1));
  p.dashMax = dmax;
  if (p.dashCharges > dmax) p.dashCharges = dmax;
  if (p.dashCharges < dmax && p.action !== 'dash') {
    W.dashRecharge += dt;
    if (W.dashRecharge >= T.dash.recharge) {
      p.dashCharges++;
      W.dashRecharge = 0;
    }
  }
  if (p.gems < p.gemMax) {
    p.gemT += (dt * (m.gemRegenMul || 1)) / T.cast.refill;
    while (p.gemT >= 1 && p.gems < p.gemMax) {
      p.gems++;
      p.gemT -= 1;
    }
    if (p.gems >= p.gemMax) p.gemT = 0;
  } else {
    p.gems = p.gemMax;
    p.gemT = 0;
  }

  const slowMul = hazards(W, dt);

  if (!p.alive) {
    p.action = 'dead';
    p.actionT += dt;
    p.vx = 0;
    p.vz = 0;
    p.speed = 0;
    return;
  }

  p.actionT += dt;
  const canDash = W.buf === 'dash' && p.dashCharges > 0;

  // 1. the current action runs, and may end or be cancelled
  switch (p.action) {
    case 'dash':
      if (p.actionT >= T.dash.time) endDash(W);
      break;
    case 'strike': {
      const s = T.strikes[p.combo - 1] || T.strikes[0];
      const sc = W.strikeScale;
      if (!W.strikeHit && p.actionT >= s.hitAt * sc) {
        W.strikeHit = true;
        strikeHit(W, s);
      }
      if (canDash) {
        startDash(W, a);
        break;
      }
      if (W.strikeHit && p.actionT >= s.chainAt * sc) {
        if (W.buf === 'strike') {
          startStrike(W, a, p.combo < 3 ? p.combo + 1 : 1);
          break;
        }
        if (W.buf === 'cast' && p.gems > 0) {
          startCast(W, a);
          break;
        }
        if (a.special) {
          startSpecial(W, a);
          break;
        }
      }
      if (p.actionT >= s.dur * sc) {
        W.nextCombo = p.combo < 3 ? p.combo + 1 : 1;
        setIdle(W);
        W.comboT = W.nextCombo > 1 ? T.comboWindow : 0;
      }
      break;
    }
    case 'cast':
      if (!W.castFired && p.actionT >= T.cast.at) {
        W.castFired = true;
        fireCast(W);
      }
      if (canDash && W.castFired) {
        startDash(W, a);
        break;
      }
      if (p.actionT >= T.cast.time) setIdle(W);
      break;
    case 'special':
      if (W.specPhase === 'charge') {
        if (canDash) {
          startDash(W, a);
          break;
        }
        if (a.special && !a.specialReleased) {
          p.charge = Math.min(1, p.charge + dt / T.special.charge);
          if (a.aiming) aimFacing(W, a);
        } else {
          releaseSpecial(W, a);
        }
      } else if (W.specPhase === 'lunge') {
        W.specT += dt;
        if (W.specT >= T.special.lungeT) {
          slam(W);
          W.specPhase = 'recover';
          p.specialPhase = 'recover';
          W.specT = 0;
        }
      } else {
        W.specT += dt;
        if (canDash) {
          startDash(W, a);
          break;
        }
        if (W.specT >= T.special.recover) setIdle(W);
      }
      break;
    case 'hurt':
      if (canDash && p.actionT >= T.hurt.dashAfter) {
        startDash(W, a);
        break;
      }
      if (p.actionT >= T.hurt.flinch) setIdle(W);
      break;
    default:
      break;
  }

  // 2. free: start what was pressed (buffered presses included)
  if (p.action === 'idle' || p.action === 'run') {
    if (W.buf === 'dash' && p.dashCharges > 0) startDash(W, a);
    else if (W.buf === 'strike') startStrike(W, a, W.comboT > 0 ? W.nextCombo : 1);
    else if (W.buf === 'cast') startCast(W, a);
    else if (a.special && !a.specialReleased) startSpecial(W, a);
  }

  // 3. movement for the action now current
  const speed = T.speed * (m.moveSpeedMul || 1) * slowMul;
  const k = 1 - Math.exp(-T.accel * dt);
  const mx = a.moveX || 0;
  const mz = a.moveZ || 0;
  switch (p.action) {
    case 'idle':
    case 'run': {
      p.vx += (mx * speed - p.vx) * k;
      p.vz += (mz * speed - p.vz) * k;
      const ml = Math.sqrt(mx * mx + mz * mz);
      if (ml > 0.1) {
        p.fx = mx / ml;
        p.fz = mz / ml;
        if (p.action !== 'run') {
          p.action = 'run';
          p.actionT = 0;
        }
      } else if (p.action !== 'idle') {
        p.action = 'idle';
        p.actionT = 0;
      }
      break;
    }
    case 'strike': {
      const s = T.strikes[p.combo - 1] || T.strikes[0];
      if (p.actionT < s.lungeT * W.strikeScale) {
        p.vx = p.fx * s.lunge;
        p.vz = p.fz * s.lunge;
      } else {
        const kk = 1 - Math.exp(-30 * dt);
        p.vx -= p.vx * kk;
        p.vz -= p.vz * kk;
      }
      break;
    }
    case 'dash':
      p.vx = p.fx * W.dashSpeed;
      p.vz = p.fz * W.dashSpeed;
      break;
    case 'cast':
      p.vx += (mx * speed * T.cast.slow - p.vx) * k;
      p.vz += (mz * speed * T.cast.slow - p.vz) * k;
      break;
    case 'special':
      if (W.specPhase === 'charge') {
        p.vx += (mx * speed * T.special.moveMul - p.vx) * k;
        p.vz += (mz * speed * T.special.moveMul - p.vz) * k;
      } else if (W.specPhase === 'lunge') {
        p.vx = p.fx * W.lungeSpeed;
        p.vz = p.fz * W.lungeSpeed;
      } else {
        const kk = 1 - Math.exp(-25 * dt);
        p.vx -= p.vx * kk;
        p.vz -= p.vz * kk;
      }
      break;
    case 'hurt': {
      const kk = 1 - Math.exp(-12 * dt);
      p.vx -= p.vx * kk;
      p.vz -= p.vz * kk;
      break;
    }
    default:
      p.vx = 0;
      p.vz = 0;
  }
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  collide(W.floor, W.obstacles, p, p.r);
  p.speed = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
}

