// A scripted player (COMBAT agent) for the calibration test and for debugging. It reads only what a human sees on screen (positions,
// facings, telegraphs, actions) and answers with the same action object the input system gives the sim. Deterministic (own rng).
//
// What "average" means here (the knobs are in BOT_SKILL):
//   - sees a telegraph and reacts after 0.25-0.45 s (human visual reaction + decision);
//   - reads 70% of the attacks aimed at it correctly (walks or dashes out of the shape); the rest it ignores, out of greed or confusion;
//   - mashes strike when in reach but pauses now and then (about 55% of the fight spent attacking, as BAL.combat.player assumes);
//   - sometimes circles behind a shield brute or charges the special at it, otherwise whacks the shield;
//   - throws a divine cast at a far spear thrower when it has gems.
import { PLAYER } from './tuning.js';
import { inShape } from './geom.js';
import { clearWalk, stepTowardFromTarget } from './nav.js';

export const BOT_SKILL = Object.freeze({
  novice: Object.freeze({ dashFlank: 0.3, reaction: [0.3, 0.5], read: 0.62, pause: 0.55, pauseT: [0.4, 0.9], flank: 0.3, special: 0.35, cast: 0.25, margin: 0.15 }),
  average: Object.freeze({ dashFlank: 0.5, reaction: [0.25, 0.45], read: 0.7, pause: 0.4, pauseT: [0.25, 0.6], flank: 0.5, special: 0.7, cast: 0.6, margin: 0.3 }),
  expert: Object.freeze({ dashFlank: 0.9, reaction: [0.18, 0.32], read: 0.82, pause: 0.15, pauseT: [0.1, 0.3], flank: 0.7, special: 0.8, cast: 0.9, margin: 0.4 }),
});

export function createBot({ rng, skill = 'average' } = {}) {
  const P = typeof skill === 'object' ? skill : BOT_SKILL[skill] || BOT_SKILL.average;
  const a = { moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, aiming: true, strike: false, dash: false, cast: false, interact: false, pause: false, special: false, specialReleased: false };
  const seen = new Map(); // telegraph seq -> { reactAt, will }
  const plans = new Map(); // brute id -> { kind: 'flank'|'special'|'whack', until }
  let strikeCd = 0;
  let pauseLeft = 0;
  let castCd = 0;
  let holding = false;
  let holdT = 0;
  let lastCombo = 0;

  function move(dx, dz, scale = 1) {
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) {
      a.moveX = 0;
      a.moveZ = 0;
      return;
    }
    a.moveX = (dx / l) * scale;
    a.moveZ = (dz / l) * scale;
  }
  /** Keep out of damaging hazards: drop the part of the move that heads into one (people see the molten gold). */
  function steerClear(sim) {
    const hz = sim.chamber?.hazards;
    if (!hz || !(a.moveX || a.moveZ)) return;
    const p = sim.state.player;
    for (const h of hz) {
      if (!(h.dps > 0)) continue;
      const minX = Math.min(h.x0, h.x1) - p.r - 0.3;
      const maxX = Math.max(h.x0, h.x1) + p.r + 0.3;
      const minZ = Math.min(h.z0, h.z1) - p.r - 0.3;
      const maxZ = Math.max(h.z0, h.z1) + p.r + 0.3;
      const nx = p.x + a.moveX * 0.9;
      const nz = p.z + a.moveZ * 0.9;
      if (nx < minX || nx > maxX || nz < minZ || nz > maxZ) continue;
      const cx = (minX + maxX) / 2;
      const cz = (minZ + maxZ) / 2;
      // the rect's nearest side decides which component to drop
      if ((maxX - minX) / 2 - Math.abs(p.x - cx) < (maxZ - minZ) / 2 - Math.abs(p.z - cz)) {
        if (Math.sign(a.moveX) !== Math.sign(p.x - cx)) a.moveX = 0;
      } else if (Math.sign(a.moveZ) !== Math.sign(p.z - cz)) a.moveZ = 0;
      const l = Math.hypot(a.moveX, a.moveZ);
      if (l > 1e-6) {
        a.moveX /= l;
        a.moveZ /= l;
      }
    }
  }

  /** Walk toward (tx, tz): straight when the way is clear, else along the sim's nav field (people walk around pillars and gold). */
  const wp = { x: 0, z: 0 };
  function walkTo(sim, p, tx, tz) {
    if (sim.nav && !clearWalk(sim.chamber?.obstacles, sim.hazards, p.x, p.z, tx, tz, p.r) && stepTowardFromTarget(sim.nav, tx, tz, wp)) {
      move(wp.x - p.x, wp.z - p.z);
      return;
    }
    move(tx - p.x, tz - p.z);
  }

  function aim(dx, dz) {
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) return;
    a.aimX = dx / l;
    a.aimZ = dz / l;
  }

  /** Escape direction and distance out of a telegraph for the body at p (into scratch esc). */
  const esc = { x: 0, z: 0, need: 0 };
  function escape(tg, p) {
    const dx = p.x - tg.x;
    const dz = p.z - tg.z;
    const m = p.r + 0.35;
    if (tg.shape === 'line') {
      const perp = dx * -tg.fz + dz * tg.fx;
      const side = perp >= 0 ? 1 : -1;
      esc.x = -tg.fz * side;
      esc.z = tg.fx * side;
      esc.need = tg.w / 2 + m - Math.abs(perp);
      return;
    }
    const d = Math.hypot(dx, dz) || 1e-6;
    esc.x = dx / d;
    esc.z = dz / d;
    esc.need = tg.r + m - d;
    if (tg.shape === 'cone') {
      // sideways out of a cone is shorter when it is close
      const perp = dx * -tg.fz + dz * tg.fx;
      const side = perp >= 0 ? 1 : -1;
      const sx = -tg.fz * side;
      const sz = tg.fx * side;
      const sideNeed = Math.abs(d * Math.sin(tg.arc / 2)) + m - Math.abs(perp);
      if (sideNeed < esc.need) {
        esc.x = sx * 0.8 + esc.x * 0.2;
        esc.z = sz * 0.8 + esc.z * 0.2;
        esc.need = sideNeed;
      }
    }
  }

  function update(sim, dt) {
    decide(sim, dt);
    steerClear(sim);
    if (a.dash) safeDash(sim);
    return a;
  }

  function inHazard(sim, x, z, pad) {
    for (const h of sim.chamber?.hazards || []) {
      if (!(h.dps > 0)) continue;
      if (x >= Math.min(h.x0, h.x1) - pad && x <= Math.max(h.x0, h.x1) + pad && z >= Math.min(h.z0, h.z1) - pad && z <= Math.max(h.z0, h.z1) + pad) return true;
    }
    return false;
  }

  /** People aim a dash: turn it up to ~70 degrees off to avoid landing in molten gold, or walk instead. */
  function safeDash(sim) {
    const p = sim.state.player;
    let dx = a.moveX;
    let dz = a.moveZ;
    if (Math.hypot(dx, dz) < 0.2) {
      dx = p.fx;
      dz = p.fz;
    }
    const reach = PLAYER.dash.dist * (sim.mods?.dashDistMul || 1);
    for (const turn of [0, 0.6, -0.6, 1.2, -1.2]) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const rx = dx * c - dz * s;
      const rz = dx * s + dz * c;
      if (inHazard(sim, p.x + rx * reach, p.z + rz * reach, p.r) || inHazard(sim, p.x + rx * reach * 0.5, p.z + rz * reach * 0.5, p.r)) continue;
      a.moveX = rx;
      a.moveZ = rz;
      return;
    }
    a.dash = false;
  }

  function decide(sim, dt) {
    a.strike = a.dash = a.cast = a.specialReleased = false;
    a.moveX = a.moveZ = 0;
    const s = sim.state;
    const p = s.player;
    const t = s.time;
    strikeCd -= dt;
    castCd -= dt;
    if (pauseLeft > 0) pauseLeft -= dt;
    if (!p.alive) {
      a.special = false;
      return a;
    }

    // 1. threats
    let threat = null;
    for (const e of s.enemies) {
      const tg = e.alive ? e.telegraph : null;
      if (!tg) continue;
      let dec = seen.get(tg.seq);
      if (!dec) {
        dec = { reactAt: t + P.reaction[0] + rng() * (P.reaction[1] - P.reaction[0]), will: rng() < P.read };
        seen.set(tg.seq, dec);
        if (seen.size > 64) seen.delete(seen.keys().next().value);
      }
      if (!dec.will || t < dec.reactAt) continue;
      if (inShape(tg, p.x, p.z, p.r + P.margin) && (!threat || tg.t > threat.t)) threat = tg;
    }
    if (threat) {
      if (holding) {
        holding = false;
        a.special = false;
        a.specialReleased = true;
      }
      escape(threat, p);
      const left = (1 - threat.t) * threat.dur;
      // mid-swing he cannot walk until the swing lets go (its end at the latest): people dash out of it instead
      const locked = p.action === 'strike' || p.action === 'special' ? Math.max(0, (p.actionDur || 0.4) - p.actionT) : 0;
      const runTime = Math.max(0, esc.need) / PLAYER.speed + locked;
      move(esc.x, esc.z);
      if (runTime > left - 0.04 && p.dashCharges > 0 && p.action !== 'dash') a.dash = true;
      return a;
    }

    // 2. pick a target
    let target = null;
    let best = Infinity;
    for (const e of s.enemies) {
      if (!e.alive || e.spawn < 1 || e.kind === 'dummy') continue;
      let score = Math.hypot(e.x - p.x, e.z - p.z);
      if (e.vulnerable) score -= 3;
      if (e.kind === 'brute' && e.action === 'stagger') score -= 2;
      if (score < best) {
        best = score;
        target = e;
      }
    }
    if (!target) {
      if (holding) {
        holding = false;
        a.special = false;
        a.specialReleased = true;
      }
      return a;
    }
    const dx = target.x - p.x;
    const dz = target.z - p.z;
    const d = Math.hypot(dx, dz);
    const reach = PLAYER.strikes[0].range + target.r - 0.25;

    // a cast at a far spear thrower
    if (castCd <= 0 && p.gems > 0 && target.kind === 'spear' && d > 5 && p.action !== 'strike') {
      castCd = 1.5;
      if (rng() < P.cast) {
        aim(dx, dz);
        a.cast = true;
        return a;
      }
    }

    // 3. the shield brute: flank, charge the special, or whack the shield
    let gx = target.x;
    let gz = target.z;
    if (target.kind === 'brute' && target.action !== 'stagger') {
      let plan = plans.get(target.id);
      if (!plan || t > plan.until) {
        const r = rng();
        plan = { kind: r < P.flank ? 'flank' : r < P.flank + (1 - P.flank) * P.special ? 'special' : 'whack', until: t + 3 };
        plans.set(target.id, plan);
      }
      if (plan.kind === 'flank') {
        const bx = target.x - target.fx * (target.r + 1.3);
        const bz = target.z - target.fz * (target.r + 1.3);
        const front = (-dx * target.fx + -dz * target.fz) / (d || 1) > -0.2;
        const behind = Math.hypot(bx - p.x, bz - p.z);
        const dashReach = PLAYER.dash.dist * (sim.mods?.dashDistMul || 1);
        if (front && d < 3.6 && behind < dashReach * 0.95 && p.dashCharges > 0 && (p.action === 'idle' || p.action === 'run' || p.action === 'strike') && rng() < P.dashFlank * dt * 6) {
          // dash past it (the dash goes through bodies) and turn on its back
          move(bx - p.x, bz - p.z);
          a.dash = true;
          return a;
        }
        if (front) {
          // walk around, not through: aim for a point to the side first
          const sx = target.x + -target.fz * (target.r + 1.6);
          const sz = target.z + target.fx * (target.r + 1.6);
          const sx2 = target.x + target.fz * (target.r + 1.6);
          const sz2 = target.z - target.fx * (target.r + 1.6);
          const pick = Math.hypot(sx - p.x, sz - p.z) < Math.hypot(sx2 - p.x, sz2 - p.z);
          gx = Math.hypot(bx - p.x, bz - p.z) < 1.5 ? bx : pick ? sx : sx2;
          gz = Math.hypot(bx - p.x, bz - p.z) < 1.5 ? bz : pick ? sz : sz2;
          move(gx - p.x, gz - p.z);
          aim(dx, dz);
          return a;
        }
      } else if (plan.kind === 'special') {
        // the slam went off (the sim lets go at full charge) or never started: stop holding
        if (holding && holdT > 0.15 && !(p.action === 'special' && p.specialPhase === 'charge')) {
          holding = false;
          a.special = false;
        }
        if (holding) {
          holdT += dt;
          aim(dx, dz);
          a.special = true;
          if (p.charge >= 0.95 || d > 4.5) {
            holding = false;
            a.special = false;
            a.specialReleased = true;
          }
          return a;
        }
        if (d < 4 && (p.action === 'idle' || p.action === 'run')) {
          holding = true;
          holdT = 0;
          aim(dx, dz);
          a.special = true;
          return a;
        }
      }
    } else if (holding) {
      holding = false;
      a.special = false;
      a.specialReleased = true;
      return a;
    }

    // 4. close in and swing, with the odd pause
    aim(dx, dz);
    if (d > reach) {
      walkTo(sim, p, target.x, target.z);
      return a;
    }
    if (pauseLeft > 0) {
      // hesitate: drift sideways a little
      move(-dz, dx, 0.4);
      return a;
    }
    if (p.action === 'strike' && p.combo === 3 && lastCombo !== 3 && rng() < P.pause) {
      pauseLeft = P.pauseT[0] + rng() * (P.pauseT[1] - P.pauseT[0]);
    }
    lastCombo = p.action === 'strike' ? p.combo : 0;
    if (strikeCd <= 0) {
      a.strike = true;
      strikeCd = 0.14 + rng() * 0.08;
    }
    return a;
  }

  return { actions: a, update };
}
