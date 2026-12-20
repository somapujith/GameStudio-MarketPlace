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

// The prince's controls, matched to the reference isometric roguelite (its sword, dash and hero data: frames at 60 fps, its distances x
// 0.012 m per unit) and then pushed a little further where that makes the hands feel faster. The table is in ARCHITECTURE.md ("Combat
// feel: the numbers"). Every time is in sim seconds; a frame is 1/60 s.
const F = 1 / 60;
const swing = (o) => Object.freeze(o);
export const PLAYER = Object.freeze({
  r: 0.45,
  health: BAL.combat.player.health,
  speed: 6.5, // m/s running (the reference hero: 540 u/s = 6.5 m/s)
  // velocity reaches the stick / keys in one step: no visible acceleration, and a reversal is a reversal (1 - e^(-200/60) = 96% per step)
  accel: 200,
  // The Khadga: three swings. hitAt = the active frame (the blade crosses the front), commit = frames after it that even the dash cannot
  // cut (the hit must show), chainAt = the next swing / the special / the cast may start, and moving releases the swing (the reference
  // frees the move there too), dur = the swing ends on its own, window = after the hit, how long the NEXT swing of the combo stays ready.
  // moveMul: drift while swinging (the reference's first swing lets the hero walk at 35%), lunge: metres stepped along the facing between
  // lungeAt[0] and lungeAt[1]. Hit shape: 'arc' (range, arc = full angle) or 'rect' (a thrust or chop: len ahead x w wide).
  // lock: aim assist when the swing starts: the nearest foe within `range` (edge) and `cos` of the aim turns the swing onto it (mouse
  // aim uses mouseCos, a narrower cone: the cursor is the player's own aim). Reach and arc are the blade's: the hero poses (render/actors/
  // pose.js) put the Khadga's tip ~1.8 m out across the front at hitAt (+ the lunge still to come), checked by actors' reach test.
  strikes: Object.freeze([
    swing({ dmg: 11, hitAt: 4 * F, commit: 3 * F, chainAt: 14 * F, dur: 17 * F, window: 0.45, moveMul: 0.35,
      lunge: 0.25, lungeAt: Object.freeze([0, 5 * F]), shape: 'arc', range: 2.0, arc: 2.6, knock: 1.5, heavy: false,
      lock: Object.freeze({ range: 3.4, cos: 0.7, mouseCos: 0.87 }) }),
    swing({ dmg: 13, hitAt: 8 * F, commit: 3 * F, chainAt: 21 * F, dur: 24 * F, window: 0.45, moveMul: 0,
      lunge: 0.3, lungeAt: Object.freeze([3 * F, 9 * F]), shape: 'arc', range: 2.0, arc: 2.6, knock: 2, heavy: false,
      lock: Object.freeze({ range: 3.4, cos: 0.7, mouseCos: 0.87 }) }),
    swing({ dmg: 26, hitAt: 15 * F, commit: 8 * F, chainAt: 38 * F, dur: 42 * F, window: 0, moveMul: 0,
      lunge: 1.2, lungeAt: Object.freeze([10 * F, 17 * F]), shape: 'rect', range: 2.1, w: 1.4, arc: 1.2, knock: 7, heavy: true,
      lock: Object.freeze({ range: 5, cos: 0.4, mouseCos: 0.82 }) }),
  ]),
  // the dash-strike: a strike pressed from 7 frames into a dash or within `after` s of its end comes out at once: a lunging slash
  dashStrike: swing({ dmg: 18, hitAt: 2 * F, commit: 6 * F, chainAt: 12 * F, dur: 18 * F, window: 0.45, moveMul: 0,
    lunge: 0.7, lungeAt: Object.freeze([0, 6 * F]), shape: 'arc', range: 2.2, arc: 2.4, knock: 3, heavy: false,
    from: 7 * F, after: 0.25, lock: Object.freeze({ range: 5, cos: 0.26, mouseCos: 0.82 }) }),
  // a press waits this long for its chance (dash short: a stale dash is worse than a dropped one; the swing longer: a combo press made
  // while the last swing still shows must not be lost). The newest press wins; when one fires, every older one is dropped.
  buffer: Object.freeze({ dash: 0.15, strike: 0.25, special: 0.2, cast: 0.2 }),
  assist: Object.freeze({ range: 4.2, cos: 0.55 }), // the keyboard / pad facing assist outside a swing's own lock (casts)
  // dash: 4.2 m in 0.2 s, fast out and easing (speed falls linearly to `endSpeed` of its peak), invulnerable 0.24 s; `charges` (2: the
  // reference hero's first mirror upgrade, which nearly every run has) refill together `recharge` s after the last dash ends; a dash may
  // chain into the next (or the dash-strike) from `chainFrom` (7 frames, ~80% of its distance); for the first `steer` s a direction
  // pressed late re-aims it.
  dash: Object.freeze({ time: 0.2, dist: 4.2, endSpeed: 0.2, iframes: 0.24, charges: 2, recharge: 0.55, chainFrom: 7 * F, steer: 3 * F }),
  // the divine cast: thrown on the frame it is pressed; moving releases it after `lock` (the dash may cut it at once)
  cast: Object.freeze({ time: 0.25, at: 0, lock: 0.15, gemMax: 3, refill: 4, killRefill: 0.25, slow: 0.3 }),
  special: Object.freeze({
    windup: 0.1, charge: 0.35, cooldown: 0.5, moveMul: 0.35, // a tap slams at once; held past the windup it powers up for 0.35 s more
    minCharge: 0, lungeT: 0.15, dist0: 1.2, dist1: 1.8, // lunge 1.2 m + 1.8 m at full charge
    r0: 1.8, r1: 0.9, ahead: 0.7, // slam circle radius 1.8 m + 0.9 m at full charge, centred 0.7 m ahead of the landing
    dmg0: 18, dmg1: 24, recover: 0.3, commit: 0.1, chain: 0.2, knock: 8, stagger: 1.8, // 18 + 24 = 42 at full charge; breaks shields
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
    flinch: 0.3, minRange: 3, maxRange: 13, dieTime: 0.8,
    hopRange: 3.2, hopCd: 3.5, hopSpeed: 12, hopT: 0.25, // cornered within 3.2 m: hops 3 m back (not more than every 3.5 s)
  }),
  brute: Object.freeze({
    r: 0.75, speed: 2.1, mass: 3, turn: 1.7, blockCos: 0.5, // blocks hits from the front 120 degrees (cos 60 = 0.5)
    windup: 0.9, slamR: 2.5, ahead: 0.9, reach: 2.9, dmg: 12,
    attackT: 0.2, recover: 0.9, cooldown: Object.freeze([1.2, 1.8]), first: Object.freeze([0.6, 1.4]),
    backStagger: 0.6, backStaggerCd: 2.2, recoverTurn: 6, blockShow: 0.25,
    guard: 6, guardBreak: 1.2, guardDecay: 1.2, // 6 blows on the shield (a heavy one is 2) break it for 1.2 s; it mends one per 1.2 s
    dieTime: 1.1, // the big body topples slower
  }),
  dancer: Object.freeze({
    r: 0.4, speed: 5.0, mass: 1, engage: 2.0, orbit: 1.4,
    windup: 0.45, track: 0.4, coneR: 2.4, arc: 1.75, lunge: 7, dmg: 6,
    attackT: 0.14, recover: 0.8, vulnerableMul: 1.25, cooldown: Object.freeze([1.0, 1.6]), first: Object.freeze([0.5, 1.2]),
    reach: 3.0, flinch: 0.22, dodgeChance: 0.35, dodgeCd: 2, dodgeT: 0.22, dodgeSpeed: 11, dieTime: 0.7,
  }),
  dummy: Object.freeze({ r: 0.5, hp: 300, mass: 99, regen: 2.5, flinch: 0.25 }),
});

export const PACING = Object.freeze({
  spawnTime: 0.9, // spawn-in: cannot act or be hurt
  dieTime: 0.8, // death animation, then removed (a kind's own ENEMY[kind].dieTime wins)
  launchExtra: 0.25, // a body thrown by a heavy blow lands this much later
  launchDrag: 7, // a thrown body slides to a stop (velocity x e^(-drag t))
  maxAttackers: Object.freeze([2, 2, 3]), // per realm: at most this many enemies telegraphing / attacking at once (fair pressure)
  tokenRetry: Object.freeze([0.25, 0.6]), // an enemy refused a token waits this long before asking again
  hazardTick: 0.5, // hazard damage is applied (and reported) in ticks
});

// ---------------------------------------------------------------------------------------------------------------------------------
// CALIBRATION: why the enemy numbers are what they are (measured by calibration.test.js; re-run it after any change here or in the AI)
//
// 1. What the model asks for. balance.json abstracts a fight into: enemy health = points x 30 (spear 60, dancer 90, brute 120), the
//    prince's effective DPS = 30 (the Khadga's ~41 DPS while mashing (11 + 13 + 26 per 1.22 s) plus dash-strikes, ~60-70% of the time),
//    ~6 s of overhead per wave, and an average
//    player losing pressure[0] = 0.52 health per second of fighting in Paataala. A slice-1 chamber (depth 1-3) has 17-20 points =
//    500-600 health in 3 waves, so the model predicts ~30-35 s per chamber and ~17 health lost per chamber.
//
// 2. Time. Chamber length is the enemies' health over the damage that actually lands, plus the waves' overhead. What stretches it:
//    the brute blocks blows from the front (flank it, dash past it, break the shield with the special, or pile 6 blows on the shield:
//    its guard gives for 1.2 s; without the guard break a bot that whacks the shield made 50-70 s chambers), the dancer skips
//    away from 35% of swings (but is open for 0.8 s after her double slash), the spear thrower keeps 6-9 m away and hops back when
//    cornered (hopCd 3.5 s), enemies rise for 0.9 s before they can be hurt, and the next wave comes ~1.2 s after the last (the RUN
//    agent's beat). With those the average bot clears a chamber in ~33 s, close to the model and inside 25-55 s. The shortest
//    chambers (~18-24 s) are depth-1 rolls of light enemies; deeper chambers have bigger budgets and run longer.
//
// 3. Pressure = how often a blow lands x how hard it hits. Attack rate: every enemy attacks about once per 4 s it is alive and free
//    (cooldowns 1.2-2.4 s plus windup / recover), and at most 2 may telegraph at once in Paataala (maxAttackers), so a fight is a
//    steady rhythm, never a pile-on. Every blow is telegraphed (spear line 0.7 s, brute circle 0.9 s, dancer cone 0.45 s per slash)
//    and lands only inside its shape at t = 1, so a player who reads it walks or dashes out; the average one reads ~70% in time.
//    That leaves ~2 blows landing per chamber, so the damage per blow sets the pressure: spear 9, brute slam 12 (the big, slow,
//    obvious one), dancer slash 6 (one double slash lands once at most: the second slash only punishes a dodge the wrong way).
//    Measured at those numbers (2026-12-22, HURTBOXES: every blow is now tested against the bodies as drawn (hurtbox.js) instead of
//    the enemy's centre inside the arc, so blows that visibly graze a body land; that raised the hit rate (chambers 29.9 -> 29.3 s,
//    only 34 of 48 in 25-55 s, the short ones under 25 s). The Khadga's damage went 12 / 14 / 28 -> 11 / 13 / 26 (-7%) to give the
//    model's effective DPS back; the brute's slam stays 12):
//
//      bot (BOT_SKILL in bot.js)  chambers  health lost / s  mean chamber  chambers in 25-55 s  health lost / chamber
//      average                    48        0.530            31.2 s        40 / 48              16.5
//      novice                     48        0.775 (1.46x)    33.0 s        42 / 48              25.6
//      expert                     48        0.329 (0.62x)    31.6 s        39 / 48              10.4
//    (before hurtboxes, at 12 / 14 / 28: average 0.518 / 29.9 s / 37 of 48, novice 1.45x, expert 0.64x;
//     before the controls change: average 0.564 / 29.8 s / 38 of 48, novice 1.52x, expert 0.70x)
//    balance.json's skill multipliers are novice 1.42x and expert 0.65x: the bots bracket the model the same way.
//    (Measured in SIM seconds since hit-stop became a presentation time-scale (timescale.js). Before, the sim froze 45-80 ms per
//    landed blow and those frozen steps counted as fighting time: 0.536 / 31.8 s. The health lost per chamber did not change; the
//    ~2 s of freezes per chamber are now hit-stop dips on screen, so the pressure per SCREEN second is about what it was.)
//
// 4. What the average bot is (bot.js): reacts to a telegraph after 0.25-0.45 s, reads 70% of the blows aimed at it, attacks in reach
//    with pauses (~55% uptime), flanks or dashes past a brute or charges the special at it, throws casts at far spear throwers, avoids
//    the molten gold, and walks round pillars and gold along the sim's nav field (nav.js) like the enemies do. A soak over 150 random
//    convex rooms (6-10 sides, 0-5 pillars, gold channels) finishes every chamber. Damage per blow is the knob to turn if the target
//    pressure changes; attack cadence and telegraph times are the knobs for how busy a fight feels (more attacks at lower damage keep
//    the same pressure).