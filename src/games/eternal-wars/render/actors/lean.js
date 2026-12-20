// Eternal Wars (ACTORS): the locomotion lean, a procedural layer on top of every clip (stand-in poses and baked GLB clips alike). PURE.
// - forward lean with ground speed (a walk barely, a full run ~8 degrees more than the run clip's own), from the spine and chest,
//   never the whole body stiffly;
// - banking into turns: the yaw rate x the speed rolls the body toward the inside of the turn (half from the feet, half in the spine);
// - acceleration along the facing: a dash or a sprint start throws the chest forward, a sudden stop rocks it back and it settles;
// - critically damped springs on both angles (no jitter at any frame rate); scaled per family by how heavy the body is (the brute
//   leans least, the dancer most) and per clip (full in locomotion, half in a swing, none while dying, talking or rising).
// updateLean(state, inputs) -> state.out = { pitch, bank } (radians: pitch > 0 leans forward; bank about the facing axis, < 0 leans
// toward the body's left, its +x). index.js puts pitch on the spine / chest and bank half on the body, half on the spine / chest.
import { spring } from './pose.js';

export const LEAN_MASS = Object.freeze({ hero: 1, spear: 1, brute: 0.55, dancer: 1.3, vishasura: 0.6, yama: 0.3, chitra: 0.5, dummy: 0 });
const CLIP_SCALE = Object.freeze({
  idle: 1, run: 1, dash: 1,
  strike1: 0.5, strike2: 0.5, strike3: 0.5, cast: 0.5, special: 0.4, release: 0.4, windup: 0.5, attack: 0.5, recover: 0.6,
  hurt: 0.7, stagger: 0.7, block: 0.3,
  dead: 0, rise: 0, spawn: 0, talk: 0,
});
export const LEAN = Object.freeze({
  speedRef: 6.5, // m/s at which the speed lean is full (the prince's run)
  speedMax: 0.14, // rad of extra forward lean at a full run
  accK: 0.0095, // rad per m/s^2 of acceleration along the facing
  accMin: -0.12, // the stop's rock back
  accMax: 0.26, // the dash's throw forward
  bankK: 0.032, // rad per (rad/s x m/s)
  bankMax: 0.22,
  pitchStiff: 13,
  bankStiff: 9,
});

export function createLean() {
  return { pitch: { x: 0, v: 0 }, bank: { x: 0, v: 0 }, fwd: 0, acc: 0, primed: false, out: { pitch: 0, bank: 0 } };
}

/**
 * One step. inputs: { vx, vz (smoothed world velocity, m/s), yaw (the body's facing), turn (yaw rate, rad/s), dt (s), family, clip }.
 * Returns state.out.
 */
export function updateLean(L, { vx = 0, vz = 0, yaw = 0, turn = 0, dt = 1 / 60, family = 'hero', clip = 'idle' }) {
  const mass = LEAN_MASS[family] ?? 0.8;
  const k = (CLIP_SCALE[clip] ?? 0.5) * mass;
  const fwd = vx * Math.sin(yaw) + vz * Math.cos(yaw);
  if (!L.primed || !(dt > 0)) {
    L.fwd = Number.isFinite(fwd) ? fwd : 0;
    L.primed = true;
  }
  if (dt > 0 && Number.isFinite(fwd)) {
    const a = (fwd - L.fwd) / dt;
    L.acc += (Math.max(-200, Math.min(200, a)) - L.acc) * (1 - Math.exp(-dt * 10));
    L.fwd = fwd;
  }
  const s = Math.max(-0.4, Math.min(1, L.fwd / LEAN.speedRef));
  const accLean = Math.max(LEAN.accMin, Math.min(LEAN.accMax, L.acc * LEAN.accK));
  const pitchT = (s * LEAN.speedMax + accLean) * k;
  const bankT = Math.max(-LEAN.bankMax, Math.min(LEAN.bankMax, -turn * Math.max(0, L.fwd) * LEAN.bankK)) * k;
  const h = Math.min(Math.max(dt, 0), 0.05);
  L.out.pitch = spring(L.pitch, Number.isFinite(pitchT) ? pitchT : 0, LEAN.pitchStiff, h);
  L.out.bank = spring(L.bank, Number.isFinite(bankT) ? bankT : 0, LEAN.bankStiff, h);
  return L.out;
}
