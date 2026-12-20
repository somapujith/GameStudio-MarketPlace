// Real-time combat numbers (COMBAT agent). balance.json is the run-level model (health, enemy points, pressure); the numbers it abstracts
// (hit damage, telegraph times, speeds) live here. Times in seconds, distances in metres, damage in health points.
//
// CALIBRATION (see calibration.test.js, which plays a scripted "average" player through 3-wave Paataala chambers):
//   target 1: an average player loses BAL.combat.pressure[0] = 0.52 health per second of fighting in Paataala;
//   target 2: a chamber lasts 25-55 s (BAL.combat.targets.combat_seconds).
// The reasoning and the measured result are in the CALIBRATION block at the bottom of this file.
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
    fullCharge: 0.95, // a release at this charge or more is a 'veryHeavy' impact (the deepest hit-stop)
  }),
  hurt: Object.freeze({ flinch: 0.22, iframes: 0.6, flash: 0.35, knock: 5, dashAfter: 0.08 }),
  // Screen shake levels (state.shake 0..1; the camera maps 1 to ~9 px at 1080p, so 0.25 is ~2 px). Each decays in ~0.3 s (SHAKE_TAU).
  // slam = an Asura brute's slam (weaker the farther it lands from the prince); special = the prince's slam at full charge.
  // Hit-stop is no longer a sim freeze: the sim emits `impact {weight}` and the presentation time-scale (timescale.js) dips.
  shake: Object.freeze({ light: 0.25, heavy: 0.45, hurt: 0.6, block: 0.2, slam: 0.7, special: 0.8 }),
});

/** Screen shake decays exponentially with this time constant (s): ~5 % is left after 0.3 s. */
export const SHAKE_TAU = 0.1;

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

// ---------------------------------------------------------------------------------------------------------------------------------
// CALIBRATION: why the enemy numbers are what they are (measured by calibration.test.js; re-run it after any change here or in the AI)
//
// 1. What the model asks for. balance.json abstracts a fight into: enemy health = points x 30 (spear 60, dancer 90, brute 120), the
//    prince's effective DPS = 30 (the Khadga's 55 DPS while swinging, ~55% of the time), ~6 s of overhead per wave, and an average
//    player losing pressure[0] = 0.52 health per second of fighting in Paataala. A slice-1 chamber (depth 1-3) has 17-20 points =
//    500-600 health in 3 waves, so the model predicts ~30-35 s per chamber and ~17 health lost per chamber.
//
// 2. Time. Chamber length is the enemies' health over the damage that actually lands, plus the waves' overhead. What stretches it:
//    the brute blocks blows from the front (you must flank it, dash past it or break the shield with the special), the dancer skips
//    away from 35% of swings (but is open for 0.8 s after her double slash), the spear thrower keeps 6-9 m away and hops back when
//    cornered (hopCd 3.5 s), enemies rise for 0.9 s before they can be hurt, and the next wave comes ~1.2 s after the last (the RUN
//    agent's beat). With those the average bot clears a chamber in ~33 s, close to the model and inside 25-55 s. The shortest
//    chambers (~18-24 s) are depth-1 rolls of light enemies; deeper chambers have bigger budgets and run longer.
//
// 3. Pressure = how often a blow lands x how hard it hits. Attack rate: every enemy attacks about once per 4 s it is alive and free
//    (cooldowns 1.2-2.4 s plus windup / recover), and at most 2 may telegraph at once in Paataala (maxAttackers), so a fight is a
//    steady rhythm, never a pile-on. Every blow is telegraphed (spear line 0.7 s, brute circle 0.9 s, dancer cone 0.45 s per slash)
//    and lands only inside its shape at t = 1, so a player who reads it walks or dashes out; the average one reads ~70% in time.
//    That leaves ~2 blows landing per chamber, so the damage per blow sets the pressure: spear 9, brute slam 14 (the big, slow,
//    obvious one), dancer slash 6 (one double slash lands once at most: the second slash only punishes a dodge the wrong way).
//    Measured at those numbers:
//
//      bot (BOT_SKILL in bot.js)  chambers  health lost / s  mean chamber  chambers in 25-55 s  health lost / chamber
//      average                    48        0.564            29.8 s        38 / 48              16.8 (1.9 blows)
//      novice                     48        0.858 (1.52x)    34.5 s        42 / 48              29.6 (3.2 blows)
//      expert                     48        0.395 (0.70x)    30.4 s        46 / 48              12.0 (1.6 blows)
//    balance.json's skill multipliers are novice 1.42x and expert 0.65x: the bots bracket the model the same way.
//    (Measured in SIM seconds since hit-stop became a presentation time-scale (timescale.js). Before, the sim froze 45-80 ms per
//    landed blow and those frozen steps counted as fighting time: 0.536 / 31.8 s. The health lost per chamber did not change; the
//    ~2 s of freezes per chamber are now hit-stop dips on screen, so the pressure per SCREEN second is about what it was.)
//
// 4. What the average bot is (bot.js): reacts to a telegraph after 0.25-0.45 s, reads 70% of the blows aimed at it, attacks in reach
//    with pauses (~55% uptime), flanks or dashes past a brute or charges the special at it, throws casts at far spear throwers, avoids
//    the molten gold, and walks round pillars and gold along the sim's nav field (nav.js) like the enemies do. A soak over 150 random
//    convex rooms (6-10 sides, 0-5 pillars, gold channels) finishes every chamber. Damage per blow is the knob to turn if the target pressure changes; attack cadence and telegraph times are the
//    knobs for how busy a fight feels (more attacks at lower damage keep the same pressure).