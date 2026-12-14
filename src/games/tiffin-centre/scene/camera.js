// First-person camera maths (pure, no three, no DOM, so every bit of it is unit-tested): the cook's eyes at (x, eyeHeight, cookZ) looking
// towards -z. Conventions: yaw 0 faces the customers, yaw > 0 turns to the cook's RIGHT (+x), pitch > 0 looks UP. Limits come from
// LAYOUT.view; the field of view widens on portrait phones so the stall front still reads; the lens can be shifted so the interesting
// part of the picture sits in the HUD-safe window.
import { LAYOUT } from '../../../../shared/tiffin-centre/catalog.js';
import { WALK_SPEED } from '../../../../shared/tiffin-centre/movement.js';

const D2R = Math.PI / 180;
const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export const VIEW = LAYOUT.view;
export const REST_PITCH = -0.1; // where the head rests when there is nothing to look at: a little down, counter and customers both in view
export const HFOV_MIN = 62; // degrees: portrait phones get a taller vertical fov until the horizontal one reaches this
export const FOV_MAX = 100; // degrees (vertical) cap, beyond this the edges stretch too much
export const AUTO_YAW_GAIN = 0.62; // how far (of the way to the target) the head leads while walking
export const AUTO_YAW_MAX = 0.75;
// Turning ROUND (the prep counter and the gas stand are behind the cook): free look stops at LAYOUT.view.yawMax, but an auto head-turn or a
// lookAt may swing the whole way over the shoulder, up to TURN_MAX (170 degrees), and comes back by itself.
export const TURN_MAX = (170 * Math.PI) / 180;
export const TURN_START = 1.5; // radians: beyond this the head stops "leading" a target and turns the whole way
export const TURN_FULL = 2.3; // radians: from here on it is a full turn
export const VIEW_TURN = { ...LAYOUT.view, yawMax: TURN_MAX };
export const TURN_SPEED = 5.6; // rad/s: the fastest the head swings round (170 degrees in about 0.7 s)
export const TURN_ACCEL = 34; // rad/s^2: how quickly that speed builds, so the swing eases in
export const AUTO_PITCH_GAIN = 0.55; // look down only part of the way at the work: the customers stay in the top of the picture
export const MANUAL_HOLD_S = 2.4; // free look is held this long after the last input, then the head recentres on its own
export const MANUAL_RELAX = 1.6; // 1/s, how fast it recentres
export const FOLLOW_RATE = 26; // 1/s, how tightly the eye follows the walker (the walker itself is instant: this IS the glide)
export const LOOK_RATE = 9; // 1/s, damping of the head (stepLook)
export const PIN_RATE = 6.5;
// The head itself (rig.js): the auto part (towards the work / a pinned point / rest, and the turn round to the back) is a critically damped
// spring with its speed and its change of speed capped, so it starts gently, never jumps in speed and stops without overshoot; the free-look
// part follows the player's drag almost at once (a short exponential that only filters pointer jitter).
export const LOOK_OMEGA = 14; // 1/s: the auto head-turn spring
export const PIN_OMEGA = 11; // 1/s: holding / reaching a pinned point
export const MANUAL_RATE = 30; // 1/s: free look follows the drag (95 % in 0.1 s)
export const PITCH_SPEED = 3.5; // rad/s: the fastest nod
export const PITCH_ACCEL = 30; // rad/s^2
export const BOB_CYCLE = 3.4; // metres of walking per full bob cycle (two steps)
export const BOB_Y = 0.034;
export const BOB_X = 0.012;
export const BOB_ROLL = 0.011; // radians
export const LEAN_ROLL = 0.018; // radians of lean into the walking direction at full speed
export const BREATH = 0.0035;

/** Vertical fov (degrees) for an aspect: LAYOUT.view.fov in landscape, wider on portrait phones, never above FOV_MAX. */
export function viewFov(aspect, base = VIEW.fov) {
  const a = clamp(aspect || 1.6, 0.3, 4);
  const need = (2 * Math.atan(Math.tan((HFOV_MIN * D2R) / 2) / a)) / D2R;
  return clamp(Math.max(base, need), base, FOV_MAX);
}

/** Horizontal fov (degrees) for a vertical fov and aspect. */
export const hFovOf = (vfov, aspect) => (2 * Math.atan(Math.tan((vfov * D2R) / 2) * aspect)) / D2R;

/** Default HUD-safe insets (fractions of the viewport height) by orientation. */
export const defaultInsets = (aspect) => (aspect < 0.9 ? { top: 0.1, bottom: 0.22 } : { top: 0.08, bottom: 0.1 });

/** Lens shift (fraction of the viewport height, positive = the picture moves UP) that centres the view in the window the HUD leaves free. */
export function lensShift(insets, aspect) {
  const ins = insets || defaultInsets(aspect || 1.6);
  const centre = (ins.top + (1 - ins.bottom)) / 2;
  return clamp((0.5 - centre) * 0.85, -0.2, 0.2);
}

/** Clamp a look {yaw, pitch} to the view limits (in place). */
export function clampLook(look, view = VIEW) {
  look.yaw = clamp(look.yaw, -view.yawMax, view.yawMax);
  look.pitch = clamp(look.pitch, view.pitchMin, view.pitchMax);
  return look;
}

/** Yaw / pitch that point the eye at (fx, fy, fz) towards (tx, ty, tz). */
export function aimAt(fx, fy, fz, tx, ty, tz, out = { yaw: 0, pitch: 0 }) {
  const dx = tx - fx;
  const dz = tz - fz;
  out.yaw = Math.atan2(dx, -dz);
  out.pitch = Math.atan2(ty - fy, Math.hypot(dx, dz));
  return out;
}

const smooth01 = (x) => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * A yaw from aimAt (-PI..PI) made safe for turning round: straight behind is +-PI, and which way the head goes round must not flip with
 * rounding, so within STRAIGHT_BEHIND of it the sign of `ref` (the head now, or a hint) wins. Clamped to +-TURN_MAX.
 */
export const STRAIGHT_BEHIND = 2.6;
export function turnYaw(raw, ref = 0) {
  let a = Math.abs(raw);
  let sign = raw < 0 ? -1 : 1;
  if (a > STRAIGHT_BEHIND) sign = ref < 0 ? -1 : 1;
  if (a > TURN_MAX) a = TURN_MAX;
  return sign * a;
}

/**
 * The head's goal while the hands work on / walk to a point: leads the walk, settles ahead of the work, partly down. A target BEHIND the cook
 * (|yaw| > TURN_START) takes the whole turn (up to TURN_MAX) instead of the gentle lead, and looks down at it.
 */
export function autoGoal(eyeX, point, out = { yaw: 0, pitch: 0 }, ref = 0) {
  aimAt(eyeX, LAYOUT.eyeHeight, LAYOUT.cookZ, point.x, point.y, point.z, out);
  const a = Math.abs(out.yaw);
  const s = smooth01((a - TURN_START) / (TURN_FULL - TURN_START));
  const gain = AUTO_YAW_GAIN + (1 - AUTO_YAW_GAIN) * s;
  const max = AUTO_YAW_MAX + (TURN_MAX - AUTO_YAW_MAX) * s;
  const sign = a > STRAIGHT_BEHIND ? (ref < 0 ? -1 : 1) : out.yaw < 0 ? -1 : 1;
  out.yaw = sign * Math.min(a * gain, max);
  const pg = AUTO_PITCH_GAIN + (0.85 - AUTO_PITCH_GAIN) * s;
  out.pitch = clamp(out.pitch * pg, VIEW.pitchMin, VIEW.pitchMax);
  return out;
}

/** How far round the body is turned, 0..1 (0 within the normal field, 1 looking straight back): drives the shoulder-turn pose of the eye. */
export const turnAmount = (yaw) => smooth01((Math.abs(yaw) - 1.3) / 1.5);

export const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * Math.max(0, dt)));

/** One damped step of a look towards its goal; both clamped to the view limits. Returns `look`. */
export function stepLook(look, goal, rate, dt, view = VIEW) {
  look.yaw = damp(look.yaw, clamp(goal.yaw, -view.yawMax, view.yawMax), rate, dt);
  look.pitch = damp(look.pitch, clamp(goal.pitch, view.pitchMin, view.pitchMax), rate, dt);
  return look;
}

/** Free look: add a delta to the manual offset and keep the RESULT (auto goal + offset) inside the limits. */
export function addManual(manual, dYaw, dPitch, base, view = VIEW) {
  // while the auto turn has the head round at the back, a free-look nudge is measured from there (it never snaps the head forwards)
  const lim = Math.max(view.yawMax, Math.abs(base.yaw));
  const y = clamp(base.yaw + manual.yaw + (Number.isFinite(dYaw) ? dYaw : 0), -lim, lim);
  const p = clamp(base.pitch + manual.pitch + (Number.isFinite(dPitch) ? dPitch : 0), view.pitchMin, view.pitchMax);
  manual.yaw = y - base.yaw;
  manual.pitch = p - base.pitch;
  return manual;
}

/**
 * One step of a head angle `s` ({ x, v }: angle, angular velocity) towards `goal`: a critically damped spring, exact in dt, then its speed is
 * capped at `vmax` and its change of speed at `acc` * dt (a capped step moves at the mean of the old and new speed). Returns `s`.
 */
export function stepHead(s, goal, omega, dt, vmax, acc) {
  if (!(dt > 0)) return s;
  const x0 = s.x;
  const v0 = s.v;
  const y = x0 - goal;
  const e = Math.exp(-omega * dt);
  const j = v0 + omega * y;
  let x = goal + e * (y + j * dt);
  let v = e * (v0 - j * omega * dt);
  const dv = acc * dt;
  const vc = clamp(clamp(v, v0 - dv, v0 + dv), -vmax, vmax);
  if (vc !== v) {
    v = vc;
    x = x0 + 0.5 * (v0 + v) * dt;
  }
  s.x = x;
  s.v = v;
  return s;
}

/** Walk-cycle phase after moving `dx` metres (phase in radians, one full cycle per BOB_CYCLE metres). */
export const advancePhase = (phase, dx) => (phase + (Math.abs(dx) / BOB_CYCLE) * TAU) % TAU;

/**
 * Head bob for a walk cycle phase and a smoothed speed (0..1): vertical y (two bobs per cycle), side x, roll. Everything is zero when
 * standing still or with reduced motion. `dir` (-1..1) leans the head into the walk.
 */
export function walkBob(phase, speed01, dir, reduced, out = { x: 0, y: 0, roll: 0 }) {
  if (reduced || speed01 <= 0.0005) {
    out.x = out.y = out.roll = 0;
    return out;
  }
  const s = clamp(speed01, 0, 1);
  // two bobs a stride as a smooth wave: the head is highest over the standing foot and lowest as the feet change (the old |sin| put a cusp at
  // the top of every step, a jolt 3 times a second); the side sway and the roll peak over the standing foot too, one side per step
  out.y = Math.cos(2 * phase) * BOB_Y * 0.5 * s;
  out.x = Math.cos(phase) * BOB_X * s;
  out.roll = Math.cos(phase) * BOB_ROLL * s - dir * LEAN_ROLL * s;
  return out;
}

/** Smoothed 0..1 walking speed from a measured speed (m/s). */
export const speed01Of = (mps) => clamp(Math.abs(mps) / WALK_SPEED, 0, 1);

/**
 * An edge-of-screen hint for a target that is not on screen. (px, py): the projected CSS px (valid when depth > 0); (vx, vy): the point in
 * camera space (used when it is behind). The hint sits on the border of the window inset by `margin`, along the line from the centre.
 * side: 'left' | 'right' | 'behind'.
 */
export function edgeHint(px, py, depth, vx, vy, w, h, margin = 28, out = { side: 'right', x: 0, y: 0 }) {
  const cx = w / 2;
  const cy = h / 2;
  const behind = depth <= 0.001;
  let dx = behind ? vx : px - cx;
  let dy = behind ? -vy : py - cy;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
    dx = 0;
    dy = 1;
  }
  const hw = Math.max(1, cx - margin);
  const hh = Math.max(1, cy - margin);
  const sx = Math.abs(dx) > 1e-9 ? hw / Math.abs(dx) : Infinity;
  const sy = Math.abs(dy) > 1e-9 ? hh / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  out.x = cx + dx * s;
  out.y = cy + dy * s;
  out.side = behind ? 'behind' : dx < 0 ? 'left' : 'right';
  return out;
}

/** Sway of the camera when something shakes it (decaying `shake`), deterministic in t, radians. */
export function shakeAngles(t, shake, reduced, out = { pitch: 0, yaw: 0, roll: 0 }) {
  if (reduced || shake <= 0) {
    out.pitch = out.yaw = out.roll = 0;
    return out;
  }
  out.pitch = Math.sin(t * 47) * shake * 0.014;
  out.yaw = Math.sin(t * 53 + 1) * shake * 0.01;
  out.roll = Math.sin(t * 61 + 2) * shake * 0.012;
  return out;
}
