// The six weapons of Mayasura's rack as movesets (COMBAT agent). Each weapon: its strikes (the combo, stage by stage), the dash-strike
// and its special. The Khadga's numbers ARE tuning.js PLAYER (the reference-matched frame data the actors' swing poses are built on);
// the other five are defined here. docs/eternal-wars/movesets.md is the table with the reasoning; the sim reads mods.weapon (the rack's
// equipped weapon, run.mods()) and falls back to the Khadga. Slice 1 only lets the Khadga be equipped (run/forge.js PLAYABLE): the other
// movesets play in the sim (debug.combat.weapon(id)) while the actors learn their clips.
//
// A stage (a strike of the combo, the dash-strike):
//   timing   hitAt (the active frame), commit (frames after it nothing cancels, the dash included), chainAt (the next stage / special /
//            cast may start; moving releases the swing), dur (ends by itself), window (after the hit: how long the NEXT stage stays ready)
//   motion   moveMul (drift while swinging, 0 = rooted), lunge metres along the facing between lungeAt[0] and lungeAt[1]
//   reach    shape 'arc' (range, arc = full angle) | 'rect' (range = far end, near = near end, w = full width) | 'circle' (r around a
//            point `ahead` metres along the facing; 0 = around the prince) | 'proj' (fires `proj`: see below)
//   blow     dmg, knock (m/s of shove, / the foe's mass), heavy (the old flag: heavy blows count double on a shield), weight (the hit-stop
//            and impact sound: 'light'|'medium'|'heavy'|'veryHeavy'), shake (0..1 camera trauma when it lands), stagger (s: a hit that
//            makes a foe reel longer than its own flinch; 0 = its flinch), launch (m/s a kill throws the body), breaks (shield-breaking)
//   extra    multi { n, every } (the same shape strikes n times, `every` s apart), tip { from, mul } (the outer part of an arc deals
//            mul x and is a critical hit: the Urumi), backstab mul (a blow from behind is a critical hit: the Katar), lock (aim assist)
// A special: kind 'slam' (wind-up, optional hold to power up, a lunge, a circle ahead) | 'burst' (a circle around the prince, multi-hit)
// | 'volley' (a fan of projectiles) | 'wheel' (a grinding zone thrown ahead). Its timing fields follow tuning.js PLAYER.special.
import { PLAYER } from './tuning.js';

const F = 1 / 60;
const fz = (o) => Object.freeze(o);
const lock = (range, cos, mouseCos) => fz({ range, cos, mouseCos });
const stage = (o) => fz(o);

// ---------------------------------------------------------------- the Khadga (tuning.js PLAYER) + its stage identities
// Its timing and reach are the reference-matched ones (render/actors/hero-reach.test.js checks the blade against them); what makes each
// stage its own is how the blow lands: a quick light cut, a heavier return cut, a chop that throws foes and bodies.
const KHADGA_ID = [
  { id: 'strike1', name: 'Rising cut', weight: 'light', shake: 0.22, stagger: 0, launch: 0 },
  { id: 'strike2', name: 'Return cut', weight: 'medium', shake: 0.3, stagger: 0, launch: 0 },
  { id: 'strike3', name: 'Overhead chop', weight: 'heavy', shake: 0.45, stagger: 0.45, launch: 7 },
];
export const KHADGA = fz({
  id: 'khadga',
  name: 'Khadga',
  strikes: fz(PLAYER.strikes.map((s, i) => stage({ ...s, ...KHADGA_ID[i] }))),
  dashStrike: stage({ ...PLAYER.dashStrike, id: 'dash', name: 'Lunging cut', weight: 'light', shake: 0.25, stagger: 0, launch: 3 }),
  special: fz({ ...PLAYER.special, kind: 'slam', name: 'Earth-splitter', weight: 'heavy', launch: 9 }),
});

// ---------------------------------------------------------------- the Gada: a war mace. Slow, wide, every blow staggers; the third shakes the floor
const GADA = fz({
  id: 'gada',
  name: 'Gada',
  strikes: fz([
    stage({ id: 'strike1', name: 'Side swing', dmg: 22, hitAt: 9 * F, commit: 4 * F, chainAt: 24 * F, dur: 30 * F, window: 0.5, moveMul: 0.2,
      lunge: 0.3, lungeAt: fz([4 * F, 10 * F]), shape: 'arc', range: 2.3, arc: 2.8, knock: 5, heavy: false, weight: 'medium', shake: 0.3,
      stagger: 0.4, launch: 5, lock: lock(3.6, 0.6, 0.85) }),
    stage({ id: 'strike2', name: 'Backswing', dmg: 26, hitAt: 11 * F, commit: 4 * F, chainAt: 28 * F, dur: 34 * F, window: 0.5, moveMul: 0,
      lunge: 0.4, lungeAt: fz([5 * F, 12 * F]), shape: 'arc', range: 2.3, arc: 2.8, knock: 6, heavy: true, weight: 'heavy', shake: 0.38,
      stagger: 0.45, launch: 6, lock: lock(3.6, 0.6, 0.85) }),
    stage({ id: 'strike3', name: 'Crushing blow', dmg: 48, hitAt: 22 * F, commit: 10 * F, chainAt: 46 * F, dur: 54 * F, window: 0, moveMul: 0,
      lunge: 0.8, lungeAt: fz([12 * F, 22 * F]), shape: 'circle', r: 2.1, ahead: 1.3, knock: 10, heavy: true, weight: 'veryHeavy', shake: 0.6,
      stagger: 0.8, launch: 11, breaks: true, lock: lock(4.5, 0.45, 0.82) }),
  ]),
  dashStrike: stage({ id: 'dash', name: 'Shoulder charge', dmg: 20, hitAt: 3 * F, commit: 8 * F, chainAt: 16 * F, dur: 22 * F, window: 0.5,
    moveMul: 0, lunge: 0.9, lungeAt: fz([0, 6 * F]), shape: 'rect', range: 2.0, near: -0.3, w: 1.6, knock: 8, heavy: true, weight: 'heavy',
    shake: 0.4, stagger: 0.5, launch: 7, from: 7 * F, after: 0.25, lock: lock(5, 0.3, 0.82) }),
  special: fz({ ...PLAYER.special, kind: 'slam', name: 'Earthquake', windup: 0.18, charge: 0.45, cooldown: 0.8, r0: 2.4, r1: 1.2, dmg0: 26,
    dmg1: 30, knock: 11, stagger: 2.2, dist0: 0.6, dist1: 1.0, weight: 'veryHeavy', launch: 12, zone: 'quake' }),
});

// ---------------------------------------------------------------- the Katar: twin punch-daggers. Five fast jabs; a blow from behind is critical
const jab = (id, name, dmg, hitAt, w = 0.9) =>
  stage({ id, name, dmg, hitAt, commit: 1 * F, chainAt: 8 * F, dur: 12 * F, window: 0.35, moveMul: 0.6, lunge: 0.12, lungeAt: fz([0, 3 * F]),
    shape: 'rect', range: 1.6, near: 0, w, knock: 0.6, heavy: false, weight: 'light', shake: 0.12, stagger: 0, launch: 0, backstab: 1.6,
    lock: lock(2.8, 0.6, 0.85) });
const KATAR = fz({
  id: 'katar',
  name: 'Katar',
  strikes: fz([
    jab('strike1', 'Left jab', 6, 2 * F),
    jab('strike2', 'Right jab', 6, 3 * F),
    jab('strike3', 'Left jab', 7, 2 * F),
    jab('strike4', 'Right jab', 7, 3 * F),
    stage({ id: 'strike5', name: 'Twin thrust', dmg: 18, hitAt: 6 * F, commit: 4 * F, chainAt: 22 * F, dur: 26 * F, window: 0, moveMul: 0,
      lunge: 0.7, lungeAt: fz([0, 6 * F]), shape: 'rect', range: 2.0, near: 0, w: 1.1, knock: 5, heavy: true, weight: 'heavy', shake: 0.32,
      stagger: 0.35, launch: 6, backstab: 1.6, lock: lock(3.4, 0.55, 0.85) }),
  ]),
  dashStrike: stage({ id: 'dash', name: 'Pounce', dmg: 14, hitAt: 2 * F, commit: 4 * F, chainAt: 10 * F, dur: 14 * F, window: 0.35, moveMul: 0,
    lunge: 1.2, lungeAt: fz([0, 5 * F]), shape: 'rect', range: 1.9, near: -0.2, w: 1.0, knock: 2, heavy: false, weight: 'medium', shake: 0.2,
    stagger: 0, launch: 3, backstab: 1.8, from: 6 * F, after: 0.25, lock: lock(5, 0.3, 0.82) }),
  special: fz({ ...PLAYER.special, kind: 'burst', name: 'Whirling blades', windup: 0.06, charge: 0, cooldown: 0.6, r0: 2.0, r1: 0,
    dmg0: 8, dmg1: 0, knock: 2, multi: fz({ n: 3, every: 0.1 }), lungeT: 0.05, dist0: 0, dist1: 0, weight: 'medium', launch: 4 }),
});

// ---------------------------------------------------------------- the Urumi: a coiled sword-whip. Wide sweeping arcs; the tip is critical
const URUMI = fz({
  id: 'urumi',
  name: 'Urumi',
  strikes: fz([
    stage({ id: 'strike1', name: 'Lash', dmg: 11, hitAt: 9 * F, commit: 3 * F, chainAt: 22 * F, dur: 26 * F, window: 0.45, moveMul: 0.3,
      lunge: 0, lungeAt: fz([0, 0]), shape: 'arc', range: 3.4, arc: 3.4, knock: 2, heavy: false, weight: 'light', shake: 0.18, stagger: 0,
      launch: 3, tip: fz({ from: 2.5, mul: 1.5 }), lock: lock(4.2, 0.5, 0.85) }),
    stage({ id: 'strike2', name: 'Return lash', dmg: 11, hitAt: 9 * F, commit: 3 * F, chainAt: 22 * F, dur: 26 * F, window: 0.45, moveMul: 0.3,
      lunge: 0, lungeAt: fz([0, 0]), shape: 'arc', range: 3.4, arc: 3.4, knock: 2, heavy: false, weight: 'light', shake: 0.18, stagger: 0,
      launch: 3, tip: fz({ from: 2.5, mul: 1.5 }), lock: lock(4.2, 0.5, 0.85) }),
    stage({ id: 'strike3', name: 'Serpent coil', dmg: 20, hitAt: 16 * F, commit: 6 * F, chainAt: 40 * F, dur: 44 * F, window: 0, moveMul: 0,
      lunge: 0, lungeAt: fz([0, 0]), shape: 'circle', r: 3.6, ahead: 0, knock: 5, heavy: true, weight: 'heavy', shake: 0.4, stagger: 0.3,
      launch: 7, tip: fz({ from: 2.7, mul: 1.5 }), lock: lock(4.2, 0.4, 0.82) }),
  ]),
  dashStrike: stage({ id: 'dash', name: 'Whip-crack', dmg: 14, hitAt: 4 * F, commit: 4 * F, chainAt: 14 * F, dur: 20 * F, window: 0.45,
    moveMul: 0, lunge: 0.4, lungeAt: fz([0, 4 * F]), shape: 'rect', range: 4.4, near: 0.3, w: 0.8, knock: 3, heavy: false, weight: 'medium',
    shake: 0.22, stagger: 0, launch: 4, tip: fz({ from: 3.4, mul: 1.5 }), from: 7 * F, after: 0.25, lock: lock(5.5, 0.3, 0.85) }),
  special: fz({ ...PLAYER.special, kind: 'burst', name: 'Cobra whirl', windup: 0.12, charge: 0.3, cooldown: 0.7, r0: 3.0, r1: 0.8, dmg0: 12,
    dmg1: 10, knock: 6, multi: fz({ n: 2, every: 0.14 }), lungeT: 0.08, dist0: 0, dist1: 0, weight: 'heavy', launch: 7 }),
});

// ---------------------------------------------------------------- the Dhanush: a recurve bow. Arrows; the third draw pierces
const arrow = (o) => fz({ kind: 'arrow', speed: 34, r: 0.28, life: 0.5, pierce: false, count: 1, spread: 0, ...o });
const DHANUSH = fz({
  id: 'dhanush',
  name: 'Dhanush',
  strikes: fz([
    stage({ id: 'strike1', name: 'Quick shot', dmg: 13, hitAt: 6 * F, commit: 2 * F, chainAt: 16 * F, dur: 20 * F, window: 0.45, moveMul: 0.5,
      lunge: 0, lungeAt: fz([0, 0]), shape: 'proj', proj: arrow({}), knock: 1.5, heavy: false, weight: 'light', shake: 0.1, stagger: 0,
      launch: 4, lock: lock(12, 0.85, 0.97) }),
    stage({ id: 'strike2', name: 'Quick shot', dmg: 13, hitAt: 6 * F, commit: 2 * F, chainAt: 16 * F, dur: 20 * F, window: 0.45, moveMul: 0.5,
      lunge: 0, lungeAt: fz([0, 0]), shape: 'proj', proj: arrow({}), knock: 1.5, heavy: false, weight: 'light', shake: 0.1, stagger: 0,
      launch: 4, lock: lock(12, 0.85, 0.97) }),
    stage({ id: 'strike3', name: 'Full draw', dmg: 26, hitAt: 16 * F, commit: 4 * F, chainAt: 30 * F, dur: 36 * F, window: 0, moveMul: 0,
      lunge: -0.3, lungeAt: fz([16 * F, 22 * F]), shape: 'proj', proj: arrow({ speed: 44, r: 0.34, life: 0.45, pierce: true }), knock: 5,
      heavy: true, weight: 'heavy', shake: 0.28, stagger: 0.3, launch: 9, lock: lock(14, 0.85, 0.97) }),
  ]),
  dashStrike: stage({ id: 'dash', name: 'Rolling volley', dmg: 9, hitAt: 3 * F, commit: 3 * F, chainAt: 14 * F, dur: 18 * F, window: 0.45,
    moveMul: 0, lunge: 0, lungeAt: fz([0, 0]), shape: 'proj', proj: arrow({ count: 3, spread: 0.22 }), knock: 1, heavy: false,
    weight: 'light', shake: 0.12, stagger: 0, launch: 3, from: 7 * F, after: 0.25, lock: lock(10, 0.7, 0.97) }),
  special: fz({ ...PLAYER.special, kind: 'volley', name: 'Rain of shafts', windup: 0.15, charge: 0.4, cooldown: 0.7, dmg0: 9, dmg1: 5,
    lungeT: 0.05, dist0: 0, dist1: 0, knock: 2.5, proj: arrow({ count: 5, spread: 0.18, life: 0.42 }), weight: 'medium', launch: 5 }),
});

// ---------------------------------------------------------------- the Chakra: a sharp discus. Thrown out and back, cutting both ways
const discus = (o) => fz({ kind: 'chakra', speed: 20, r: 0.45, life: 0.36, pierce: true, returns: true, count: 1, spread: 0, ...o });
const CHAKRA = fz({
  id: 'chakra',
  name: 'Chakra',
  strikes: fz([
    stage({ id: 'strike1', name: 'Throw', dmg: 12, hitAt: 5 * F, commit: 2 * F, chainAt: 18 * F, dur: 24 * F, window: 0.5, moveMul: 0.5,
      lunge: 0, lungeAt: fz([0, 0]), shape: 'proj', proj: discus({}), knock: 2, heavy: false, weight: 'light', shake: 0.12, stagger: 0,
      launch: 4, lock: lock(9, 0.8, 0.95) }),
    stage({ id: 'strike2', name: 'Throw', dmg: 12, hitAt: 5 * F, commit: 2 * F, chainAt: 18 * F, dur: 24 * F, window: 0.5, moveMul: 0.5,
      lunge: 0, lungeAt: fz([0, 0]), shape: 'proj', proj: discus({}), knock: 2, heavy: false, weight: 'light', shake: 0.12, stagger: 0,
      launch: 4, lock: lock(9, 0.8, 0.95) }),
    stage({ id: 'strike3', name: 'Great wheel', dmg: 22, hitAt: 12 * F, commit: 4 * F, chainAt: 32 * F, dur: 38 * F, window: 0, moveMul: 0,
      lunge: 0, lungeAt: fz([0, 0]), shape: 'proj', proj: discus({ r: 0.7, speed: 18, life: 0.42 }), knock: 4, heavy: true, weight: 'heavy',
      shake: 0.3, stagger: 0.3, launch: 8, lock: lock(9, 0.75, 0.95) }),
  ]),
  dashStrike: stage({ id: 'dash', name: 'Spinning edge', dmg: 12, hitAt: 2 * F, commit: 4 * F, chainAt: 12 * F, dur: 18 * F, window: 0.5,
    moveMul: 0, lunge: 0.3, lungeAt: fz([0, 4 * F]), shape: 'circle', r: 1.7, ahead: 0, knock: 3, heavy: false, weight: 'medium', shake: 0.2,
    stagger: 0, launch: 4, from: 7 * F, after: 0.25, lock: lock(4, 0.3, 0.82) }),
  special: fz({ ...PLAYER.special, kind: 'wheel', name: 'Sudarshana', windup: 0.12, charge: 0.35, cooldown: 0.9, r0: 1.8, r1: 0.6, dmg0: 6,
    dmg1: 4, ahead: 3.5, lungeT: 0.05, dist0: 0, dist1: 0, knock: 1.5, life: 0.9, every: 0.15, weight: 'medium', launch: 5 }),
});

export const WEAPONS = fz({ khadga: KHADGA, gada: GADA, katar: KATAR, urumi: URUMI, dhanush: DHANUSH, chakra: CHAKRA });
export const WEAPON_IDS = fz(Object.keys(WEAPONS));

/** The moveset for mods.weapon (the Khadga when unknown). */
export function weaponOf(id) {
  return WEAPONS[id] || KHADGA;
}

/** The order the combo runs in: 1..n, back to 1. */
export function nextStage(weapon, combo) {
  return combo < weapon.strikes.length ? combo + 1 : 1;
}

/** Damage per second while mashing the whole combo (no misses): for the docs and the balance check. */
export function comboDps(weapon) {
  let dmg = 0;
  let t = 0;
  for (const s of weapon.strikes) {
    const n = s.multi?.n || 1;
    const c = s.proj?.count || 1;
    dmg += s.dmg * n * c;
    t += s.chainAt;
  }
  return dmg / t;
}
