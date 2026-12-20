// Real-time combat numbers (COMBAT agent). balance.json is the run-level model (health, enemy points, pressure); the numbers it abstracts
// (hit damage, telegraph times, speeds) live here. Times in seconds, distances in metres, damage in health points.
//
// CALIBRATION (see calibration.test.js, which plays a scripted "average" player through 3-wave Paataala chambers):
//   target 1: an average player loses BAL.combat.pressure[0] = 0.52 health per second of fighting in Paataala;
//   target 2: a chamber lasts 25-55 s (BAL.combat.targets.combat_seconds).
// The reasoning is written out in CALIBRATION_NOTES at the bottom of this file, next to the measured result.
import BAL from '../data/balance.json';

export const REALM_INDEX = Object.freeze({ hall: 0, paataala: 0, mahatala: 1, svarga: 2 });

/** Enemy health from the balance model: points x hp_per_point x realm factor (spear 60, dancer 90, brute 120 in Paataala). */
export function enemyHealth(kind, realmIndex = 0) {
  const pts = BAL.combat.enemy_points[kind];
  if (pts == null) return ENEMY[kind]?.hp ?? 60;
  const f = BAL.combat.realm_hp_factor[Math.max(0, Math.min(BAL.combat.realm_hp_factor.length - 1, realmIndex))];
  return pts * BAL.combat.hp_per_point * f;
}

export const PLAYER = Object.freeze({
  r: 0.45,
  health: BAL.combat.player.health,
  speed: 6.5, // m/s running
  accel: 38, // 1/s: exponential approach to the target velocity (95% in ~0.08 s): snappy, not twitchy
  // The Khadga: 12 + 12 + 28 = 52 damage per 0.95 s combo (55 DPS while swinging; BAL.combat.player.dps = 30 at ~55% uptime).
  // hitAt: the active frame; chainAt: the earliest moment the next swing may start; dur: when the swing ends on its own.
  strikes: Object.freeze([
    Object.freeze({ dmg: 12, hitAt: 0.1, chainAt: 0.24, dur: 0.36, range: 2.1, arc: 1.92, lunge: 3.2, lungeT: 0.1, knock: 1.5, heavy: false }),
    Object.freeze({ dmg: 12, hitAt: 0.1, chainAt: 0.24, dur: 0.36, range: 2.1, arc: 2.0, lunge: 3.2, lungeT: 0.1, knock: 1.5, heavy: false }),
    Object.freeze({ dmg: 28, hitAt: 0.17, chainAt: 0.47, dur: 0.47, range: 2.5, arc: 2.9, lunge: 5.5, lungeT: 0.14, knock: 7, heavy: true }),
  ]),
  comboWindow: 0.3, // after a swing ends, a strike within this keeps the combo going
  buffer: 0.25, // a press that arrives mid-action waits this long for its chance
  assist: Object.freeze({ range: 4.2, cos: 0.55 }), // soft aim (keyboard / pad without the right stick): snap to an enemy within ~57 degrees
  dash: Object.freeze({ time: 0.18, dist: 5, iframes: 0.22, recharge: 0.4 }),
  cast: Object.freeze({ time: 0.3, at: 0.1, gemMax: 3, refill: 4, killRefill: 0.25, slow: 0.3 }),
  special: Object.freeze({
    charge: 0.6, minCharge: 0.2, moveMul: 0.35, // hold to charge; walk slowly meanwhile
    lungeT: 0.2, dist0: 1.6, dist1: 2.4, // lunge 1.6 m + 2.4 m at full charge
    r0: 1.7, r1: 0.9, ahead: 0.7, // slam circle radius 1.7 m + 0.9 m at full charge, centred 0.7 m ahead of the landing
    dmg0: 16, dmg1: 26, recover: 0.3, knock: 8, stagger: 1.8, // 16 + 26 = 42 at full charge; breaks shields (stagger)
  }),
  hurt: Object.freeze({ flinch: 0.22, iframes: 0.6, flash: 0.35, knock: 5, dashAfter: 0.08 }),
  hitstop: Object.freeze({ light: 0.045, heavy: 0.08, hurt: 0.06, block: 0.03, special: 0.08 }),
  shake: Object.freeze({ light: 0.18, heavy: 0.45, hurt: 0.5, block: 0.12, slam: 0.3, special: 0.55 }),
});

/** The divine cast (mods.castKind). dmg before castDamageMul and damageMul. */
export const CASTS = Object.freeze({
  bolt: Object.freeze({ element: 'physical', speed: 22, r: 0.32, dmg: 26, life: 0.7, pierce: false }),
  lightning: Object.freeze({ element: 'lightning', speed: 34, r: 0.3, dmg: 20, life: 0.4, pierce: false, chain: 2, chainRange: 5, chainMul: 0.6 }),
  fire: Object.freeze({ element: 'fire', speed: 16, r: 0.35, dmg: 20, life: 0.8, pierce: false, blast: 2, zoneR: 1.8, zoneT: 2.5, zoneDps: 8 }),
  wave: Object.freeze({ element: 'water', speed: 14, r: 0.9, dmg: 18, life: 0.75, pierce: true, knock: 7, unblockable: true }),
  shadow: Object.freeze({ element: 'shadow', speed: 18, r: 0.35, dmg: 20, life: 0.7, pierce: true, weaken: 4 }),
});

/** What mods.dashKind leaves behind. */
export const DASH_KINDS = Object.freeze({
  fire: Object.freeze({ zoneR: 1.3, zoneT: 2, dps: 9, element: 'fire' }), // a burning patch where the dash began
  shadow: Object.freeze({ r: 1.6, dmg: 12, element: 'shadow' }), // a burst where it ends
  water: Object.freeze({ r: 2.2, dmg: 6, knock: 7, element: 'water' }), // a wave that shoves enemies at the end
});

export const STATUS = Object.freeze({
  burn: Object.freeze({ power: 6, tick: 0.5 }), // power = damage per second
  slow: Object.freeze({ power: 0.4 }), // fraction of speed lost
  weaken: Object.freeze({ power: 0.3 }), // fraction of damage the enemy deals lost
  shock: Object.freeze({ power: 0.25 }), // extra damage taken
});

export const ZONE_TICK = 0.25;

/** Enemies (Paataala). dmg = one hit on the prince. Every attack is telegraphed; damage lands only inside the shape at t = 1. */
export const ENEMY = Object.freeze({
  spear: Object.freeze({
    r: 0.42, speed: 3.4, mass: 1, keepMin: 6, keepMax: 9, strafe: 1.6,
    windup: 0.7, track: 0.6, lead: 0.7, // the line follows the prince (leading a runner) for 60% of the windup, then locks: a side-step beats it
    len: 13, w: 0.5, projSpeed: 24, projR: 0.25, dmg: 9,
    attackT: 0.15, recover: 0.45, cooldown: Object.freeze([1.6, 2.4]), first: Object.freeze([0.8, 1.8]),
    flinch: 0.3, minRange: 3, maxRange: 13,
    hopRange: 3.2, hopCd: 3.5, hopSpeed: 12, hopT: 0.25, // cornered within 3.2 m: hops 3 m back (not more than every 3.5 s)
  }),
  brute: Object.freeze({
    r: 0.75, speed: 2.1, mass: 3, turn: 1.7, blockCos: 0.5, // blocks hits from the front 120 degrees (cos 60 = 0.5)
    windup: 0.9, slamR: 2.5, ahead: 0.9, reach: 2.9, dmg: 14,
    attackT: 0.2, recover: 0.9, cooldown: Object.freeze([1.2, 1.8]), first: Object.freeze([0.6, 1.4]),
    backStagger: 0.6, backStaggerCd: 2.2, recoverTurn: 6, blockShow: 0.25,
  }),
  dancer: Object.freeze({
    r: 0.4, speed: 5.0, mass: 1, engage: 2.0, orbit: 1.4,
    windup: 0.45, track: 0.4, coneR: 2.4, arc: 1.75, lunge: 7, dmg: 6,
    attackT: 0.14, recover: 0.8, vulnerableMul: 1.25, cooldown: Object.freeze([1.0, 1.6]), first: Object.freeze([0.5, 1.2]),
    reach: 3.0, flinch: 0.22, dodgeChance: 0.35, dodgeCd: 2, dodgeT: 0.22, dodgeSpeed: 11,
  }),
  dummy: Object.freeze({ r: 0.5, hp: 300, mass: 99, regen: 2.5, flinch: 0.25 }),
});

export const PACING = Object.freeze({
  spawnTime: 0.9, // spawn-in: cannot act or be hurt
  dieTime: 0.8, // death animation, then removed
  maxAttackers: Object.freeze([2, 2, 3]), // per realm: at most this many enemies telegraphing / attacking at once (fair pressure)
  tokenRetry: Object.freeze([0.25, 0.6]), // an enemy refused a token waits this long before asking again
  hazardTick: 0.5, // hazard damage is applied (and reported) in ticks
});

export const CALIBRATION_NOTES = 'see the comment block at the bottom of this file';
