// The prince (COMBAT agent): movement, the weapon's combo, the dash and the dash-strike, the divine cast, the special, hurt and death.
// Internal to sim/ (see index.js for the public fields). One call per fixed step; no allocations except event payloads.
//
// Feel (numbers in tuning.js PLAYER and weapons.js, matched to the reference roguelite's frame data):
//   - moving: the velocity meets the keys in one step and the facing snaps to the move: no acceleration, no turn lag;
//   - every press is BUFFERED for its own window (dash 0.15 s, strike 0.25 s, special / cast 0.2 s) and fires on the first step it is
//     legal; the newest press wins, and when one fires every older press is dropped (so a click then a Shift dashes, a Shift then a
//     click dashes and then dash-strikes);
//   - the dash fires the step it is pressed, in the held direction (else the facing; a direction pressed in its first 3 frames re-aims
//     it), cancels a swing's wind-up and its recovery (not the few commit frames right after the blade lands), chains into a second
//     dash or into the dash-strike from 0.12 s;
//   - a swing faces the aim (mouse / right stick, else the move, else the facing) and turns onto the best foe inside its lock cone
//     (aim assist: wider for keys and the stick, narrow for the mouse, never through a pillar); its facing is then locked until it
//     ends; moving releases it at its chain point.
//   - each stage of each weapon lands its own way (weapons.js): its shape against the enemies' hurtboxes (hurtbox.js, exact tests),
//     its knockback, stagger, hit-stop weight, shake and the throw it gives a body it kills.
import { CASTS, DASH_KINDS, PLAYER } from './tuning.js';
import { collide, inRect, lineOfSight } from './geom.js';
import { coneScore, makeShape, reachOf, shapeHits } from './hurtbox.js';
import { nextStage, weaponOf } from './weapons.js';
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
  p.stage = null;
  W.specPhase = null;
  p.specialPhase = null;
}

/** Leave a swing for idle (or run): the next swing of the combo stays ready for what is left of its window. */
function endSwing(W) {
  const p = W.state.player;
  const s = W.swing;
  const sc = W.strikeScale;
  const next = p.dashStrike ? 2 : nextStage(W.weapon, p.combo);
  const left = s && s.window > 0 && W.strikeHit ? s.window * sc - (p.actionT - s.hitAt * sc) : 0;
  setIdle(W);
  W.nextCombo = next;
  W.comboT = next > 1 && left > 0 ? left : 0;
}

/**
 * The aim assist. Face the aim: the mouse / right stick, else the move (input.js gives the move as the aim then), else the facing.
 * `lock` (a swing's own cone) turns it onto the best foe in range inside the cone: the keys and the stick get the wide cone (lock.cos),
 * the mouse the narrow one (lock.mouseCos: the cursor is the player's own aim). A foe counts by its hurtbox (a big body near the cone's
 * edge is inside it), only with a clear line (never through a pillar), and the best is the nearest, straightest ahead. Without a lock,
 * the keyboard / pad facing assist (tuning.assist). Returns the locked foe (or null).
 */
export function aimFacing(W, a, lock = null) {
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
  const wide = !a.aiming || a.aimDevice === 'stick' || a.aimDevice === 'keys';
  const range = lock ? lock.range : T.assist.range;
  const cone = lock ? (wide ? lock.cos : lock.mouseCos) : wide ? T.assist.cos : 2;
  let best = null;
  if (cone <= 1) {
    let bestScore = Infinity;
    const list = W.state.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.alive || e.spawn < 1) continue;
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < 1e-6 || d - reachOf(e) > range) continue;
      const score = coneScore(p.x, p.z, ax, az, cone, range, e);
      if (!(score < bestScore)) continue;
      if (!lineOfSight(W.obstacles, p.x, p.z, e.x, e.z, -0.1)) continue;
      bestScore = score;
      best = e;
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
  return best;
}

function startStrike(W, a, combo, dashStrike) {
  const p = W.state.player;
  consume(W, 'strike');
  const wpn = W.weapon;
  const s = dashStrike ? wpn.dashStrike : wpn.strikes[Math.min(wpn.strikes.length, Math.max(1, combo)) - 1];
  W.swing = s;
  W.strikeScale = 1 / Math.max(0.3, W.mods.strikeSpeedMul || 1);
  const target = aimFacing(W, a, s.lock);
  p.action = 'strike';
  p.actionT = 0;
  p.combo = dashStrike ? 1 : combo;
  p.dashStrike = !!dashStrike;
  p.stage = s.id;
  p.charge = 0;
  W.specPhase = null;
  p.specialPhase = null;
  W.strikeHit = false;
  W.multiLeft = 0;
  W.comboT = 0;
  W.sinceDash = 99;
  p.target = target ? target.id : null;
  W.emit('swing-start', {
    weapon: wpn.id, stage: s.id, name: s.name, combo: p.combo, dash: !!dashStrike, x: p.x, z: p.z, fx: p.fx, fz: p.fz,
    hitAt: s.hitAt * W.strikeScale, dur: s.dur * W.strikeScale, shape: s.shape, range: s.range || 0, arc: s.arc || 0, w: s.w || 0,
    r: s.r || 0, ahead: s.ahead || 0, weight: s.weight, target: p.target,
  });
  // dancers may skip back from a swing they see coming
  const list = W.state.enemies;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.kind === 'dancer' && e.alive && e.spawn >= 1) W.dancerSeesSwing(e);
  }
}

/**
 * Does the swing s, from the prince facing (fx, fz), reach a body at (dx, dz) from him (distance d) with radius r? (One circle: the
 * old single-body test, kept for callers that have no enemy. The sim itself tests every swing against the hurtboxes: shapeHits.)
 */
export function swingReaches(s, fx, fz, dx, dz, d, r, bodyR = T.r) {
  const sh = SH1;
  fillShape(sh, s, 0, 0, fx, fz, bodyR);
  const body = BODY1;
  body.x = dx;
  body.z = dz;
  body.fx = fx;
  body.fz = fz;
  body.r = r;
  return !!shapeHits(sh, body);
}
const SH1 = makeShape();
const BODY1 = { kind: '', x: 0, z: 0, fx: 0, fz: 1, r: 0.45 };

/** The blow shape of stage s for a prince at (x, z) facing (fx, fz). */
function fillShape(sh, s, x, z, fx, fz, bodyR = T.r) {
  sh.fx = fx;
  sh.fz = fz;
  sh.pad = bodyR * 0.5; // a body pressed against him is always reached
  if (s.shape === 'rect') {
    sh.kind = 'rect';
    sh.x = x;
    sh.z = z;
    sh.range = s.range;
    sh.near = s.near ?? 0;
    sh.w = s.w;
  } else if (s.shape === 'circle') {
    sh.kind = 'circle';
    sh.x = x + fx * (s.ahead || 0);
    sh.z = z + fz * (s.ahead || 0);
    sh.r = s.r;
    sh.pad = s.ahead ? 0 : sh.pad;
  } else {
    sh.kind = 'sector';
    sh.x = x;
    sh.z = z;
    sh.range = s.range;
    sh.half = s.arc / 2;
  }
  return sh;
}

const SHAPE = makeShape();
const CONTACT = { x: 0, z: 0, part: 'body' };
const INFO = { hx: 0, hz: 0, part: 'body', weapon: '', stage: '', weight: 'light', stagger: 0, launch: 0, critMul: 0, fx: 0, fz: 0 };

/** Fill the shared hit info for a blow of stage-like spec s (weapon / stage / weight / stagger / launch). */
function infoFor(W, s, hx, hz, part, fx, fz) {
  INFO.hx = hx;
  INFO.hz = hz;
  INFO.part = part;
  INFO.weapon = W.weapon.id;
  INFO.stage = s.id || 'special';
  INFO.weight = s.weight || 'light';
  INFO.stagger = s.stagger || 0;
  INFO.launch = s.launch || 0;
  INFO.critMul = 0;
  INFO.fx = fx;
  INFO.fz = fz;
  return INFO;
}

/** The active frame of a swing: the swing event, then every foe whose hurtbox the shape touches takes the blow (or projectiles fly). */
function strikeHit(W, s, index = 0) {
  const p = W.state.player;
  W.emit('swing', {
    combo: p.combo, x: p.x, z: p.z, fx: p.fx, fz: p.fz, heavy: s.heavy, range: s.range || 0, arc: s.arc || 0,
    shape: s.shape === 'circle' ? 'circle' : s.shape, w: s.w || 0, r: s.r || 0, ahead: s.ahead || 0, near: s.near || 0, dash: !!p.dashStrike,
    weapon: W.weapon.id, stage: s.id, name: s.name, weight: s.weight, hitIndex: index, target: p.target || null,
  });
  if (s.shape === 'proj') {
    fireProjectiles(W, s, s.proj, s.dmg, 'strike');
    return;
  }
  const sh = fillShape(SHAPE, s, p.x, p.z, p.fx, p.fz);
  let hits = 0;
  let blocked = 0;
  let kills = 0;
  let crits = 0;
  let cx = 0;
  let cz = 0;
  const big0 = W.bigKills;
  const list = W.state.enemies;
  const flags = s.breaks ? BREAKS : 0;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.alive || e.spawn < 1) continue;
    if (!shapeHits(sh, e, CONTACT)) continue;
    const info = infoFor(W, s, CONTACT.x, CONTACT.z, CONTACT.part, p.fx, p.fz);
    // the Urumi's tip: the outer part of the lash is a critical hit
    if (s.tip && Math.hypot(CONTACT.x - p.x, CONTACT.z - p.z) >= s.tip.from) info.critMul = s.tip.mul;
    // the Katar from behind: a critical hit
    if (s.backstab) {
      const bx = e.x - p.x;
      const bz = e.z - p.z;
      const bl = Math.sqrt(bx * bx + bz * bz) || 1;
      if ((bx * e.fx + bz * e.fz) / bl > 0.34) info.critMul = Math.max(info.critMul, s.backstab);
    }
    const res = hitEnemy(W, e, s.dmg, 'physical', s.heavy, p.x, p.z, 'strike', s.knock, flags, info);
    if (res === MISS) continue;
    hits++;
    cx += CONTACT.x;
    cz += CONTACT.z;
    if (res === BLOCKED) blocked++;
    if (res === KILLED) kills++;
    if (W.lastCrit) crits++;
  }
  if (hits) {
    const st = W.state;
    const solid = hits > blocked;
    st.shake = Math.max(st.shake, !solid ? T.shake.block : s.shake ?? (s.heavy ? T.shake.heavy : T.shake.light));
    const weight = !solid ? 'block' : W.bigKills > big0 ? 'veryHeavy' : s.weight || (s.heavy ? 'heavy' : 'light');
    W.emit('impact', {
      weight, source: 'strike', x: cx / hits, z: cz / hits, fx: p.fx, fz: p.fz, combo: p.combo, dash: !!p.dashStrike, hits, kills, crits,
      weapon: W.weapon.id, stage: s.id, shake: st.shake,
    });
  }
}

/** Fire a stage's or a special's projectiles (`spec` = { kind, speed, r, life, pierce, returns, count, spread }) along the facing. */
function fireProjectiles(W, s, spec, dmg, source, count = spec.count || 1) {
  const p = W.state.player;
  const n = Math.max(1, count | 0);
  for (let i = 0; i < n; i++) {
    const a = n === 1 ? 0 : (i - (n - 1) / 2) * (spec.spread || 0);
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const fx = p.fx * c - p.fz * sn;
    const fz = p.fx * sn + p.fz * c;
    const x = p.x + fx * (p.r + 0.15);
    const z = p.z + fz * (p.r + 0.15);
    spawnProjectile(W, spec.kind, 'player', x, z, fx, fz, spec.speed, spec.r, spec.life, dmg, 'physical', !!spec.pierce, null, {
      source, knock: s.knock || 0, heavy: !!s.heavy, weight: s.weight || 'light', weapon: W.weapon.id, stage: s.id || 'special',
      stagger: s.stagger || 0, launch: s.launch || 0, shake: s.shake || 0, returns: !!spec.returns, flags: s.breaks ? BREAKS : 0,
    });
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
  p.stage = null;
  W.specPhase = null;
  p.specialPhase = null;
  W.comboT = 0;
  W.sinceDash = 99;
  p.dashCharges--;
  W.dashRecharge = 0;
  // peak speed: the speed falls linearly to endSpeed x peak, so the mean is (1 + endSpeed) / 2 of it
  W.dashSpeed = (T.dash.dist * (W.mods.dashDistMul || 1)) / (T.dash.time * (1 + T.dash.endSpeed) * 0.5);
  p.iframes = Math.max(p.iframes, T.dash.iframes);
  const ev = { x: p.x, z: p.z, fx: dx, fz: dz, kind: W.mods.dashKind || null, charges: p.dashCharges };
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
  const t = aimFacing(W, a, a.aiming && a.aimDevice !== 'stick' ? null : CAST_LOCK);
  p.target = t ? t.id : null;
  p.action = 'cast';
  p.actionT = 0;
  p.combo = 0;
  p.dashStrike = false;
  p.stage = null;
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
  const ev = { kind, x: p.x, z: p.z, fx: p.fx, fz: p.fz, element: c.element, target: p.target || null };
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
  p.stage = 'special';
  W.specPhase = 'charge';
  p.specialPhase = 'charge';
  W.specT = 0;
  W.comboT = 0;
  W.sinceDash = 99;
  W.specMulti = 0;
  const S = W.weapon.special;
  W.emit('special-start', { weapon: W.weapon.id, kind: S.kind, name: S.name, x: p.x, z: p.z, fx: p.fx, fz: p.fz, windup: S.windup, charge: S.charge });
}
const SPECIAL_LOCK = Object.freeze({ range: 4.5, cos: 0.7, mouseCos: 0.87 });

function releaseSpecial(W, a) {
  const p = W.state.player;
  const S = W.weapon.special;
  p.charge = Math.max(S.minCharge || 0, p.charge);
  if (a.aiming) aimFacing(W, a, SPECIAL_LOCK);
  W.specPhase = 'lunge';
  p.specialPhase = 'lunge';
  W.specT = 0;
  W.lungeSpeed = ((S.dist0 || 0) + (S.dist1 || 0) * p.charge) / Math.max(1e-3, S.lungeT);
  W.emit('special', { x: p.x, z: p.z, fx: p.fx, fz: p.fz, charge: p.charge, weapon: W.weapon.id, kind: S.kind, name: S.name });
}

/** The special lands: the slam (a circle ahead), a burst around the prince, a volley of arrows, or a grinding wheel thrown ahead. */
function specialFire(W, index = 0) {
  const p = W.state.player;
  const S = W.weapon.special;
  const dmg = ((S.dmg0 || 0) + (S.dmg1 || 0) * p.charge) * (W.mods.specialDamageMul || 1);
  const r = (S.r0 || 0) + (S.r1 || 0) * p.charge;
  const st = W.state;
  if (S.kind === 'volley') {
    fireProjectiles(W, S, S.proj, dmg, 'special', (S.proj.count || 1) + Math.round(2 * p.charge));
    st.shake = Math.max(st.shake, 0.2);
    return;
  }
  if (S.kind === 'wheel') {
    const cx = p.x + p.fx * (S.ahead || 0);
    const cz = p.z + p.fz * (S.ahead || 0);
    // a grinding zone: dmg per tick (zones tick every 0.25 s)
    spawnZone(W, 'chakra', 'player', cx, cz, r, S.life || 0.8, dmg * 4, 'physical');
    W.emit('slam', { x: cx, z: cz, r, charge: p.charge, weapon: W.weapon.id, kind: S.kind });
    st.shake = Math.max(st.shake, 0.25);
    return;
  }
  const ahead = S.kind === 'burst' ? 0 : S.ahead;
  const cx = p.x + p.fx * ahead;
  const cz = p.z + p.fz * ahead;
  W.emit('slam', { x: cx, z: cz, r, charge: p.charge, weapon: W.weapon.id, kind: S.kind, hitIndex: index });
  if (S.zone && index === 0) spawnZone(W, S.zone, 'player', cx, cz, r, 0.4, 0, 'physical');
  let hits = 0;
  let kills = 0;
  let cxSum = 0;
  let czSum = 0;
  const big0 = W.bigKills;
  const sh = SHAPE;
  sh.kind = 'circle';
  sh.x = cx;
  sh.z = cz;
  sh.r = r;
  sh.fx = p.fx;
  sh.fz = p.fz;
  sh.pad = 0;
  const flags = S.kind === 'slam' ? BREAKS : 0;
  const list = W.state.enemies;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.alive || e.spawn < 1) continue;
    if (!shapeHits(sh, e, CONTACT)) continue;
    const info = infoFor(W, S, CONTACT.x, CONTACT.z, CONTACT.part, p.fx, p.fz);
    info.stage = 'special';
    info.stagger = S.kind === 'slam' ? S.stagger : 0;
    const res = hitEnemy(W, e, dmg, 'physical', S.kind === 'slam' || S.weight === 'heavy', p.x, p.z, 'special', S.knock, flags, info);
    if (res !== MISS) {
      hits++;
      cxSum += CONTACT.x;
      czSum += CONTACT.z;
    }
    if (res === KILLED) kills++;
  }
  // the slam shakes the floor whether or not it lands: 0.6 at the least charge .. 0.8 at full
  if (S.kind === 'slam') st.shake = Math.max(st.shake, T.shake.special * (0.75 + 0.25 * p.charge));
  else st.shake = Math.max(st.shake, 0.25);
  if (hits) {
    const weight = (S.kind === 'slam' && p.charge >= (S.fullCharge ?? 1)) || W.bigKills > big0 ? 'veryHeavy' : S.kind === 'slam' ? 'heavy' : S.weight || 'medium';
    W.emit('impact', { weight, source: 'special', x: S.kind === 'slam' ? cx : cxSum / hits, z: S.kind === 'slam' ? cz : czSum / hits, fx: p.fx, fz: p.fz, charge: p.charge, hits, kills, weapon: W.weapon.id, stage: 'special', shake: st.shake });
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
      return W.specPhase === 'charge' || (W.specPhase === 'recover' && W.specT >= W.weapon.special.commit - EPS);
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
      return p.actionT >= W.weapon.dashStrike.from - EPS;
    case 'strike':
      return W.strikeHit && W.multiLeft <= 0 && p.actionT >= W.swing.chainAt * W.strikeScale - EPS;
    case 'cast':
      return p.actionT >= T.cast.lock - EPS;
    case 'special':
      return W.specPhase === 'recover' && W.specMulti <= 0 && W.specT >= W.weapon.special.chain - EPS;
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
    const fromDash = p.action === 'dash' || ((p.action === 'idle' || p.action === 'run') && W.sinceDash <= W.weapon.dashStrike.after);
    if (p.action === 'dash') endDash(W);
    if (fromDash) startStrike(W, a, 1, true);
    else if (p.action === 'strike') startStrike(W, a, p.dashStrike ? 2 : nextStage(W.weapon, p.combo), false);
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
        W.multiLeft = (s.multi?.n || 1) - 1;
        W.multiAt = s.hitAt + (s.multi?.every || 0);
        strikeHit(W, s, 0);
      } else if (W.multiLeft > 0 && p.actionT >= W.multiAt * sc - EPS) {
        // a multi-hit stage strikes again
        W.multiLeft--;
        W.multiAt += s.multi.every;
        strikeHit(W, s, (s.multi.n || 1) - 1 - W.multiLeft);
      }
      if (W.strikeHit && W.multiLeft <= 0 && ((moving(a) && p.actionT >= s.chainAt * sc - EPS) || p.actionT >= s.dur * sc - EPS)) endSwing(W);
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
      const S = W.weapon.special;
      if (W.specPhase === 'charge') {
        if (p.actionT >= S.windup - EPS) {
          if (a.special && S.charge > 0) p.charge = Math.min(1, (p.actionT - S.windup) / S.charge);
          if (!a.special || p.charge >= 1 || !(S.charge > 0)) releaseSpecial(W, a);
          else if (a.aiming) aimFacing(W, a, null);
        } else if (a.aiming) aimFacing(W, a, null);
      } else if (W.specPhase === 'lunge') {
        W.specT += dt;
        if (W.specT >= S.lungeT - EPS) {
          specialFire(W, 0);
          W.specPhase = 'recover';
          p.specialPhase = 'recover';
          W.specT = 0;
          W.specCd = S.cooldown;
          W.specMulti = (S.multi?.n || 1) - 1;
          W.specMultiAt = S.multi?.every || 0;
        }
      } else {
        W.specT += dt;
        if (W.specMulti > 0 && W.specT >= W.specMultiAt - EPS) {
          W.specMulti--;
          W.specMultiAt += S.multi.every;
          specialFire(W, (S.multi.n || 1) - 1 - W.specMulti);
        }
        if (W.specMulti <= 0 && ((moving(a) && W.specT >= S.chain - EPS) || W.specT >= S.recover - EPS)) setIdle(W);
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
      if (s.lunge !== 0 && t1 > t0 && p.actionT >= t0 - EPS && p.actionT < t1 - EPS) {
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
        const mm = W.weapon.special.moveMul ?? T.special.moveMul;
        p.vx += (mx * speed * mm - p.vx) * k;
        p.vz += (mz * speed * mm - p.vz) * k;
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
  p.weapon = W.weapon.id;
  if (p.action === 'strike' && W.swing) {
    p.actionDur = W.swing.dur * W.strikeScale;
    p.hitAt = W.swing.hitAt * W.strikeScale;
  } else {
    p.actionDur = p.action === 'dash' ? T.dash.time : p.action === 'cast' ? T.cast.time : p.action === 'hurt' ? T.hurt.flinch : 0;
    p.hitAt = 0;
  }
}

export { weaponOf };
