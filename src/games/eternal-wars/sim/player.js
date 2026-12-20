// The prince (COMBAT agent): movement, the Khadga combo, the dash and the dash-strike, the divine cast, the special, hurt and death.
// Internal to sim/ (see index.js for the public fields). One call per fixed step; no allocations except event payloads.
//
// Feel (numbers in tuning.js PLAYER, matched to the reference roguelite's frame data):
//   - moving: the velocity meets the keys in one step and the facing snaps to the move: no acceleration, no turn lag;
//   - every press is BUFFERED for its own window (dash 0.15 s, strike 0.25 s, special / cast 0.2 s) and fires on the first step it is
//     legal; the newest press wins, and when one fires every older press is dropped (so a click then a Shift dashes, a Shift then a
//     click dashes and then dash-strikes);
//   - the dash fires the step it is pressed, in the held direction (else the facing; a direction pressed in its first 3 frames re-aims
//     it), cancels a swing's wind-up and its recovery (not the few commit frames right after the blade lands), chains into a second
//     dash or into the dash-strike from 0.12 s;
//   - a swing faces the aim (mouse / right stick, else the move, else the facing) and turns onto a foe inside its lock cone; its
//     facing is then locked until it ends; moving releases it at its chain point.
import { CASTS, DASH_KINDS, PLAYER } from './tuning.js';
import { collide, inRect } from './geom.js';
import { BREAKS, UNBLOCKABLE, BLOCKED, KILLED, MISS, damageCircle, drainPlayer, hitEnemy, checkPlayerDeath, runEffects, spawnProjectile, spawnZone } from './combat.js';

const T = PLAYER;
// the order presses of ONE step are numbered in: a strike pressed together with a dash is the newer one (dash, then the dash-strike)
const KINDS = ['dash', 'cast', 'special', 'strike'];
// times are sums of fixed steps: compare with a hair of slack so frame 14 is frame 14
const EPS = 1e-9;

/** Dash charges for the run's modifiers: the base kit's charges plus the extra ones mods.dashCharges grants (1 = none extra). Max 3. */
export function dashMaxOf(mods) {
  const extra = Math.max(0, (mods?.dashCharges | 0 || 1) - 1);
  return Math.max(1, Math.min(3, T.dash.charges + extra));
}

/** A fresh press buffer (W.buf): seconds left per kind (0 = none) and the order the presses came in. */
export function createPressBuffer() {
  return { left: { dash: 0, cast: 0, special: 0, strike: 0 }, n: { dash: 0, cast: 0, special: 0, strike: 0 }, count: 0, specHeld: false };
}

export function clearPresses(W) {
  const b = W.buf;
  for (const k of KINDS) b.left[k] = 0;
}

/**
 * Presses arriving this step go into the buffer. The special is a press too: `specialPress` (input.js), or the moment `special`
 * turns held (older callers and the bot hold it); `special` held then powers the slam up.
 */
export function notePresses(W, a) {
  const b = W.buf;
  if (a.dash) press(b, 'dash');
  if (a.cast) press(b, 'cast');
  const held = !!a.special;
  if (a.specialPress || (held && !b.specHeld)) press(b, 'special');
  b.specHeld = held;
  if (a.strike) press(b, 'strike');
}

function press(b, k) {
  b.left[k] = T.buffer[k];
  b.n[k] = ++b.count;
}

const has = (W, k) => W.buf.left[k] > 0;

/** Use the press of kind k: it and every press older than it are gone (the newest intent wins). */
function consume(W, k) {
  const b = W.buf;
  const n = b.n[k];
  b.left[k] = 0;
  for (const j of KINDS) if (b.n[j] < n) b.left[j] = 0;
}

function setIdle(W) {
  const p = W.state.player;
  p.action = 'idle';
  p.actionT = 0;
  p.combo = 0;
  p.charge = 0;
  p.dashStrike = false;
  W.specPhase = null;
  p.specialPhase = null;
}

/** Leave a swing for idle (or run): the next swing of the combo stays ready for what is left of its window. */
function endSwing(W) {
  const p = W.state.player;
  const s = W.swing;
  const sc = W.strikeScale;
  const next = p.dashStrike ? 2 : p.combo < 3 ? p.combo + 1 : 1;
  const left = s && s.window > 0 && W.strikeHit ? s.window * sc - (p.actionT - s.hitAt * sc) : 0;
  setIdle(W);
  W.nextCombo = next;
  W.comboT = next > 1 && left > 0 ? left : 0;
}

/**
 * Face the aim: the mouse / right stick, else the move (input.js gives the move as the aim then), else the facing. `lock` (a swing's
 * own cone) turns it onto the best foe in range inside the cone; without a lock, the keyboard / pad facing assist (tuning.assist).
 */
function aimFacing(W, a, lock = null) {
  const p = W.state.player;
  let ax = a.aimX || 0;
  let az = a.aimZ || 0;
  if (ax * ax + az * az < 1e-6) {
    ax = p.fx;
    az = p.fz;
  }
  let l = Math.sqrt(ax * ax + az * az);
  ax /= l;
  az /= l;
  const range = lock ? lock.range : T.assist.range;
  const cone = lock ? (a.aiming ? lock.mouseCos : lock.cos) : a.aiming ? 2 : T.assist.cos;
  if (cone <= 1) {
    let best = null;
    let bestScore = Infinity;
    const list = W.state.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.alive || e.spawn < 1) continue;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > range + e.r || d < 1e-6) continue;
      const cos = (dx * ax + dz * az) / d;
      if (cos < cone) continue;
      const score = d * (2 - cos);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (best) {
      ax = best.x - p.x;
      az = best.z - p.z;
      l = Math.sqrt(ax * ax + az * az);
      ax /= l;
      az /= l;
    }
  }
  p.fx = ax;
  p.fz = az;
}

function startStrike(W, a, combo, dashStrike) {
  const p = W.state.player;
  consume(W, 'strike');
  const s = dashStrike ? T.dashStrike : T.strikes[combo - 1];
  W.swing = s;
  W.strikeScale = 1 / Math.max(0.3, W.mods.strikeSpeedMul || 1);
  aimFacing(W, a, s.lock);
  p.action = 'strike';
  p.actionT = 0;
  p.combo = dashStrike ? 1 : combo;
  p.dashStrike = !!dashStrike;
  p.charge = 0;
  W.specPhase = null;
  p.specialPhase = null;
  W.strikeHit = false;
  W.comboT = 0;
  W.sinceDash = 99;
  // dancers may skip back from a swing they see coming
  const list = W.state.enemies;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.kind === 'dancer' && e.alive && e.spawn >= 1) W.dancerSeesSwing(e);
  }
}

/** Does the swing s, from the prince facing (fx, fz), reach a body at (dx, dz) from him (distance d) with radius r? */
export function swingReaches(s, fx, fz, dx, dz, d, r, bodyR = T.r) {
  if (d <= r + bodyR * 0.5) return true; // pressed against him: always
  if (s.shape === 'rect') {
    const along = dx * fx + dz * fz;
    const across = Math.abs(dx * -fz + dz * fx);
    return along >= -r * 0.5 && along <= s.range + r && across <= s.w / 2 + r;
  }
  if (d > s.range + r) return false;
  return (dx * fx + dz * fz) / d >= Math.cos(s.arc / 2);
}

function strikeHit(W, s) {
  const p = W.state.player;
  W.emit('swing', {
    combo: p.combo, x: p.x, z: p.z, fx: p.fx, fz: p.fz, heavy: s.heavy, range: s.range, arc: s.arc,
    shape: s.shape, w: s.w || 0, dash: !!p.dashStrike,
  });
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
    if (!swingReaches(s, p.fx, p.fz, dx, dz, d, e.r)) continue;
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
    W.emit('impact', { weight, source: 'strike', x: cx / hits, z: cz / hits, fx: p.fx, fz: p.fz, combo: p.combo, dash: !!p.dashStrike, hits, kills });
  }
}

function startDash(W, a) {
  const p = W.state.player;
  consume(W, 'dash');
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
  p.dashStrike = false;
  W.specPhase = null;
  p.specialPhase = null;
  W.comboT = 0;
  W.sinceDash = 99;
  p.dashCharges--;
  W.dashRecharge = 0;
  // peak speed: the speed falls linearly to endSpeed x peak, so the mean is (1 + endSpeed) / 2 of it
  W.dashSpeed = (T.dash.dist * (W.mods.dashDistMul || 1)) / (T.dash.time * (1 + T.dash.endSpeed) * 0.5);
  p.iframes = Math.max(p.iframes, T.dash.iframes);
  const ev = { x: p.x, z: p.z, fx: dx, fz: dz };
  W.emit('dash', ev);
  const dk = W.mods.dashKind && DASH_KINDS[W.mods.dashKind];
  if (W.mods.dashKind === 'fire' && dk) spawnZone(W, 'fire', 'player', p.x, p.z, dk.zoneR, dk.zoneT, dk.dps, dk.element);
  runEffects(W, 'dash', ev);
}

/** A direction pressed in the dash's first frames re-aims it (Shift a frame before the key still goes where the key says). */
function steerDash(W, a) {
  const p = W.state.player;
  const mx = a.moveX || 0;
  const mz = a.moveZ || 0;
  const l = Math.sqrt(mx * mx + mz * mz);
  if (l < 0.2) return;
  const nx = mx / l;
  const nz = mz / l;
  if (nx * p.fx + nz * p.fz > 0.999) return;
  p.fx = nx;
  p.fz = nz;
  W.emit('dash-steer', { x: p.x, z: p.z, fx: nx, fz: nz });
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
  W.sinceDash = 0;
}

function startCast(W, a) {
  const p = W.state.player;
  consume(W, 'cast');
  if (p.gems < 1) {
    W.emit('cast-empty', { x: p.x, z: p.z });
    return false;
  }
  p.gems--;
  aimFacing(W, a, a.aiming ? null : CAST_LOCK);
  p.action = 'cast';
  p.actionT = 0;
  p.combo = 0;
  p.dashStrike = false;
  W.specPhase = null;
  p.specialPhase = null;
  W.comboT = 0;
  W.sinceDash = 99;
  W.castFired = false;
  if (T.cast.at <= 0) {
    W.castFired = true;
    fireCast(W);
  }
  return true;
}
// the cast's keyboard / pad lock: the reference's 1000 units (12 m) within +-37 degrees; the mouse aims it exactly
const CAST_LOCK = Object.freeze({ range: 12, cos: 0.8, mouseCos: 2 });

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
  consume(W, 'special');
  aimFacing(W, a, SPECIAL_LOCK);
  p.action = 'special';
  p.actionT = 0;
  p.combo = 0;
  p.charge = 0;
  p.dashStrike = false;
  W.specPhase = 'charge';
  p.specialPhase = 'charge';
  W.specT = 0;
  W.comboT = 0;
  W.sinceDash = 99;
}
const SPECIAL_LOCK = Object.freeze({ range: 4.5, cos: 0.7, mouseCos: 0.87 });

function releaseSpecial(W, a) {
  const p = W.state.player;
  p.charge = Math.max(T.special.minCharge, p.charge);
  if (a.aiming) aimFacing(W, a, SPECIAL_LOCK);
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


// ------------------------------------------------------------------------------------------------ the step

/** Is a buffered dash legal now? (a charge is left, and the current action lets the dash cut it) */
function dashLegal(W, p) {
  if (!has(W, 'dash') || p.dashCharges <= 0) return false;
  switch (p.action) {
    case 'idle':
    case 'run':
    case 'cast':
      return true;
    case 'dash':
      return p.actionT >= T.dash.chainFrom - EPS;
    case 'strike': {
      const s = W.swing;
      const sc = W.strikeScale;
      return !W.strikeHit || p.actionT >= (s.hitAt + s.commit) * sc - EPS;
    }
    case 'special':
      return W.specPhase === 'charge' || (W.specPhase === 'recover' && W.specT >= T.special.commit - EPS);
    case 'hurt':
      return p.actionT >= T.hurt.dashAfter - EPS;
    default:
      return false;
  }
}

/** May a strike / special / cast start now? */
function actLegal(W, p) {
  switch (p.action) {
    case 'idle':
    case 'run':
      return true;
    case 'dash':
      return p.actionT >= T.dashStrike.from - EPS;
    case 'strike':
      return W.strikeHit && p.actionT >= W.swing.chainAt * W.strikeScale - EPS;
    case 'cast':
      return p.actionT >= T.cast.lock - EPS;
    case 'special':
      return W.specPhase === 'recover' && W.specT >= T.special.chain - EPS;
    default:
      return false;
  }
}

/** Start what the buffer asks for, by priority dash > strike > special > cast (the newest press survives the older ones). */
function startPressed(W, a) {
  const p = W.state.player;
  if (dashLegal(W, p)) {
    if (p.action === 'dash') endDash(W);
    startDash(W, a);
    return;
  }
  if (!actLegal(W, p)) return;
  if (has(W, 'strike')) {
    const fromDash = p.action === 'dash' || ((p.action === 'idle' || p.action === 'run') && W.sinceDash <= T.dashStrike.after);
    if (p.action === 'dash') endDash(W);
    if (fromDash) startStrike(W, a, 1, true);
    else if (p.action === 'strike') startStrike(W, a, p.dashStrike ? 2 : p.combo < 3 ? p.combo + 1 : 1, false);
    else startStrike(W, a, W.comboT > 0 ? W.nextCombo : 1, false);
    return;
  }
  if (has(W, 'special') && W.specCd <= 0) {
    if (p.action === 'dash') endDash(W);
    startSpecial(W, a);
    return;
  }
  if (has(W, 'cast')) {
    if (p.action === 'dash') endDash(W);
    startCast(W, a);
  }
}

const moving = (a) => (a.moveX || 0) * (a.moveX || 0) + (a.moveZ || 0) * (a.moveZ || 0) > 0.01;

/** The current action runs: it may land its blow, end, or be released by moving. */
function runAction(W, dt, a) {
  const p = W.state.player;
  switch (p.action) {
    case 'dash':
      if (p.actionT <= T.dash.steer + EPS) steerDash(W, a);
      if (p.actionT >= T.dash.time - EPS) endDash(W);
      break;
    case 'strike': {
      const s = W.swing;
      const sc = W.strikeScale;
      if (!W.strikeHit && p.actionT >= s.hitAt * sc - EPS) {
        W.strikeHit = true;
        strikeHit(W, s);
      }
      if (W.strikeHit && ((moving(a) && p.actionT >= s.chainAt * sc - EPS) || p.actionT >= s.dur * sc - EPS)) endSwing(W);
      break;
    }
    case 'cast':
      if (!W.castFired && p.actionT >= T.cast.at) {
        W.castFired = true;
        fireCast(W);
      }
      if ((moving(a) && p.actionT >= T.cast.lock - EPS) || p.actionT >= T.cast.time - EPS) setIdle(W);
      break;
    case 'special': {
      const S = T.special;
      if (W.specPhase === 'charge') {
        if (p.actionT >= S.windup - EPS) {
          if (a.special) p.charge = Math.min(1, (p.actionT - S.windup) / S.charge);
          if (!a.special || p.charge >= 1) releaseSpecial(W, a);
          else if (a.aiming) aimFacing(W, a, null);
        } else if (a.aiming) aimFacing(W, a, null);
      } else if (W.specPhase === 'lunge') {
        W.specT += dt;
        if (W.specT >= S.lungeT - EPS) {
          slam(W);
          W.specPhase = 'recover';
          p.specialPhase = 'recover';
          W.specT = 0;
          W.specCd = S.cooldown;
        }
      } else {
        W.specT += dt;
        if ((moving(a) && W.specT >= S.chain - EPS) || W.specT >= S.recover - EPS) setIdle(W);
      }
      break;
    }
    case 'hurt':
      if (p.actionT >= T.hurt.flinch - EPS) setIdle(W);
      break;
    default:
      break;
  }
}

export function stepPlayer(W, dt, a) {
  const p = W.state.player;
  const m = W.mods;

  // timers
  if (p.iframes > 0) p.iframes = Math.max(0, p.iframes - dt);
  if (p.hurtFlash > 0) p.hurtFlash = Math.max(0, p.hurtFlash - dt / T.hurt.flash);
  if (W.comboT > 0) W.comboT -= dt;
  if (W.specCd > 0) W.specCd -= dt;
  if (W.sinceDash < 99) W.sinceDash += dt;
  const dmax = dashMaxOf(m);
  p.dashMax = dmax;
  if (p.dashCharges > dmax) p.dashCharges = dmax;
  if (p.dashCharges < dmax && p.action !== 'dash') {
    // the whole clip refills at once, `recharge` s after the last dash ended (the reference's full-clip regen)
    W.dashRecharge += dt;
    if (W.dashRecharge >= T.dash.recharge - EPS) {
      p.dashCharges = dmax;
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
    clearPresses(W);
    sync(p, W);
    return;
  }

  p.actionT += dt;
  // 1. the current action runs, and may end; 2. a buffered press starts (or cancels into) the next one
  runAction(W, dt, a);
  startPressed(W, a);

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
      const s = W.swing;
      const sc = W.strikeScale;
      const t0 = s.lungeAt[0] * sc;
      const t1 = s.lungeAt[1] * sc;
      if (s.lunge > 0 && p.actionT >= t0 - EPS && p.actionT < t1 - EPS) {
        const v = s.lunge / Math.max(dt, t1 - t0);
        p.vx = p.fx * v;
        p.vz = p.fz * v;
      } else {
        // the facing stays locked; the first swing lets him drift (moveMul), the others hold him
        const mm = s.moveMul || 0;
        p.vx += (mx * speed * mm - p.vx) * k;
        p.vz += (mz * speed * mm - p.vz) * k;
      }
      break;
    }
    case 'dash': {
      // the speed at the middle of this step's slice: fast out, easing to endSpeed x peak (the run takes over from there)
      const u = Math.min(1, (p.actionT + dt * 0.5) / T.dash.time);
      const v = W.dashSpeed * (1 - (1 - T.dash.endSpeed) * u);
      p.vx = p.fx * v;
      p.vz = p.fz * v;
      break;
    }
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

  // the buffer's clock runs after the step, so a press is usable on the step it arrives for its whole window
  const b = W.buf;
  for (let i = 0; i < KINDS.length; i++) {
    const kk = KINDS[i];
    if (b.left[kk] > 0) b.left[kk] = Math.max(0, b.left[kk] - dt);
  }
  sync(p, W);
}

/** The timing fields the renderers read: the current action's length and its swing's active frame (s, after strikeSpeedMul). */
function sync(p, W) {
  if (p.action === 'strike' && W.swing) {
    p.actionDur = W.swing.dur * W.strikeScale;
    p.hitAt = W.swing.hitAt * W.strikeScale;
  } else {
    p.actionDur = p.action === 'dash' ? T.dash.time : p.action === 'cast' ? T.cast.time : p.action === 'hurt' ? T.hurt.flinch : 0;
    p.hitAt = 0;
  }
}
