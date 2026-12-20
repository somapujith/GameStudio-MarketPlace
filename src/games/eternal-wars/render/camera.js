// The Eternal Wars camera (WORLD agent): ARCHITECTURE.md "SLICE 1 / Camera".
// Gameplay: perspective, vertical FOV 32 degrees, pitched 52 degrees down, 24 m from the look point, no yaw (doors at the top of the screen);
// follows the prince with ~0.15 s damping, leans up to 1.5 m toward the aim, clamped to the room, shakes from sim.state.shake (off with reduced motion).
// Cinematic: cinematic({ target, zoom, letterbox }) pushes in slowly on a speaker; cinematic(null) returns.
// The maths is pure (exported, unit-tested in camera.test.js); createCameraRig applies it to a THREE.PerspectiveCamera.

export const CAM = Object.freeze({
  fov: 32, // vertical, degrees
  pitch: (52 * Math.PI) / 180, // down from the horizontal
  dist: 24, // metres from the look point
  damping: 0.15, // s: follow time constant
  leanMax: 1.5, // m toward the aim
  leanDamping: 0.3, // s: the lean is smoothed on its own (a flicking mouse must not shake the view)
  // m of ground beyond the far (-z) edge of the floor that may show. Large on purpose: at 52 degrees the far wall's height is only on screen
  // when the camera has come up to it (with 9 m a 6.5 m gate and the reward emblem above it are in view while the prince stands at the doors)
  // keep-in-view: the prince always stays inside this share of the visible ground around the look point (bottom: above the HUD),
  // whatever the room clamp wants. near = toward the bottom of the screen, far = toward the top, side = left / right.
  keepNear: 0.36,
  keepFar: 0.72,
  keepSide: 0.78,
  marginFar: 9,
  marginNear: 1.5, // m beyond the near (+z) edge: the low broken wall
  marginSide: 2, // m beyond the side edges
  shakeAmp: 0.32, // m at shake 1
  cineIn: 1.3, // s to push in
  cineOut: 0.8, // s to return
  cinePitch: (38 * Math.PI) / 180, // a lower, more dramatic angle while a speaker talks
  cineLift: 1.5, // m: the look point rises to a speaker's chest
  minHalfWidth: 6.5, // m: a narrow (portrait) screen pulls the camera back until at least 13 m of width shows
});

const DEG = Math.PI / 180;
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth01 = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/** The gameplay distance for a screen shape: 24 m, farther on a screen so narrow that less than 2 x minHalfWidth of the room would show. */
export function distFor(aspect, m = CAM) {
  const half = Math.tan(((m.fov * Math.PI) / 180) / 2) * Math.max(0.1, aspect);
  return Math.max(m.dist, m.minHalfWidth / half);
}

/** Frame-rate independent exponential follow: the share of the remaining distance to cover this frame for a time constant `tau` (s). */
export const dampFactor = (dt, tau) => (tau <= 0 ? 1 : 1 - Math.exp(-Math.max(0, dt) / tau));

/** The camera position for a pose { x, y, z (the look point), dist, pitch (rad down), yaw (rad, 0 = looking toward -z) }. */
export function posePosition(pose, out = { x: 0, y: 0, z: 0 }) {
  const cp = Math.cos(pose.pitch);
  const yaw = pose.yaw || 0;
  out.x = pose.x + Math.sin(yaw) * cp * pose.dist;
  out.y = pose.y + Math.sin(pose.pitch) * pose.dist;
  out.z = pose.z + Math.cos(yaw) * cp * pose.dist;
  return out;
}

/**
 * How far the view reaches on the ground (y = 0) around a look point on the ground, for the gameplay pose: { far (m toward -z, the top of
 * the screen), near (m toward +z, the bottom), half (half the width at the look point) }. A far edge at or above the horizon reads as Infinity.
 */
export function groundExtents({ dist = CAM.dist, pitch = CAM.pitch, fov = CAM.fov, aspect = 16 / 9 } = {}) {
  const half = (fov * DEG) / 2;
  const h = Math.sin(pitch) * dist;
  const back = Math.cos(pitch) * dist;
  const top = pitch - half;
  const far = top > 1e-4 ? h / Math.tan(top) - back : Infinity;
  const near = back - h / Math.tan(pitch + half);
  return { far, near, half: dist * Math.tan(half) * aspect };
}

/** The axis-aligned bounds of a floor polygon [{x, z}] (null for none). */
export function boundsOf(points) {
  if (!points || !points.length) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * The range the look point may take so the view never shows more than the margins beyond the room's bounds. When the room (plus margins) is
 * narrower than the view on an axis, the range collapses to its centre (the camera holds still on that axis: the whole room is in view).
 */
export function lookRange(bounds, ext, m = CAM) {
  if (!bounds) return null;
  const rx0 = bounds.minX - m.marginSide + ext.half;
  const rx1 = bounds.maxX + m.marginSide - ext.half;
  const rz0 = bounds.minZ - m.marginFar + ext.far;
  const rz1 = bounds.maxZ + m.marginNear - ext.near;
  const cx = (rx0 + rx1) / 2;
  const cz = (rz0 + rz1) / 2;
  return {
    minX: rx0 <= rx1 ? rx0 : cx,
    maxX: rx0 <= rx1 ? rx1 : cx,
    minZ: rz0 <= rz1 ? rz0 : cz,
    maxZ: rz0 <= rz1 ? rz1 : cz,
  };
}

/**
 * Moves a look point (in place) so the target stays inside the safe share of the visible ground: at most keepNear x ext.near below it
 * (toward +z, the bottom of the screen, above the HUD), keepFar x ext.far above it and keepSide x ext.half to either side.
 * The player being visible wins over the room clamp.
 */
export function keepInView(target, ext, m, look) {
  const near = ext.near * m.keepNear;
  const far = (Number.isFinite(ext.far) ? ext.far : 1e3) * m.keepFar;
  const side = ext.half * m.keepSide;
  look.z = clamp(look.z, target.z - near, target.z + far);
  look.x = clamp(look.x, target.x - side, target.x + side);
  return look;
}

/** A look point clamped to a lookRange (or unchanged without one). */
export function clampLook(x, z, range, out = { x: 0, z: 0 }) {
  out.x = range ? clamp(x, range.minX, range.maxX) : x;
  out.z = range ? clamp(z, range.minZ, range.maxZ) : z;
  return out;
}

/**
 * The lean toward the aim, in metres (x, z): `leanMax` along the aim when the aim is live (mouse / right stick), half of it along the move direction
 * otherwise, nothing when idle. A zero vector stays zero.
 */
export function leanFor({ aimX = 0, aimZ = 0, aiming = false, moveX = 0, moveZ = 0 } = {}, leanMax = CAM.leanMax, out = { x: 0, z: 0 }) {
  let x = 0;
  let z = 0;
  let k = 0;
  if (aiming && (aimX || aimZ)) {
    x = aimX;
    z = aimZ;
    k = leanMax;
  } else if (moveX || moveZ) {
    x = moveX;
    z = moveZ;
    k = leanMax * 0.5;
  }
  const l = Math.hypot(x, z);
  out.x = l > 1e-6 ? (x / l) * k * Math.min(1, l) : 0;
  out.z = l > 1e-6 ? (z / l) * k * Math.min(1, l) : 0;
  return out;
}

/** Shake offset (camera right / up, metres) at time t for a shake level 0..1: squared (small hits barely move it), off with reduced motion. */
export function shakeOffset(level, t, reducedMotion = false, amp = CAM.shakeAmp, out = { x: 0, y: 0 }) {
  const a = reducedMotion ? 0 : clamp(level, 0, 1) ** 2 * amp;
  if (a === 0) {
    out.x = 0;
    out.y = 0;
    return out;
  }
  out.x = a * (Math.sin(t * 61.3) * 0.6 + Math.sin(t * 37.9 + 1.7) * 0.4);
  out.y = a * (Math.sin(t * 53.1 + 0.4) * 0.6 + Math.sin(t * 29.3 + 2.9) * 0.4);
  return out;
}

/** The zoom multiplier of a punch { zoom, tin, hold, tout, t } at its time t: 1 before and after, `zoom` at the hold. */
export function punchFactor(p) {
  const { zoom, tin, hold, tout, t } = p;
  if (!(t >= 0) || t >= tin + hold + tout || zoom === 1) return 1;
  const e = t < tin ? smooth01(tin > 0 ? t / tin : 1) : t < tin + hold ? 1 : 1 - smooth01((t - tin - hold) / tout);
  return 1 + (zoom - 1) * e;
}

/** Linear blend of two poses (the result goes into `out`). */
export function mixPose(a, b, t, out = {}) {
  out.x = lerp(a.x, b.x, t);
  out.y = lerp(a.y, b.y, t);
  out.z = lerp(a.z, b.z, t);
  out.dist = lerp(a.dist, b.dist, t);
  out.pitch = lerp(a.pitch, b.pitch, t);
  out.yaw = lerp(a.yaw || 0, b.yaw || 0, t);
  out.fov = lerp(a.fov ?? CAM.fov, b.fov ?? CAM.fov, t);
  return out;
}

/**
 * The camera rig: owns the follow state and writes a THREE.PerspectiveCamera each frame.
 *   rig.update(dt, { target: {x, z}, aim: actions, bounds, shake, time, reducedMotion, aspect, override })   override = { pose, weight } (transitions)
 *   rig.snap(x, z)           jump to a look point (a new chamber)
 *   rig.cinematic(spec)      { point: {x, z}, zoom, letterbox } | null
 *   rig.pose                 the pose written last frame
 */
export function createCameraRig(camera, opts = {}) {
  const m = { ...CAM, ...opts };
  const look = { x: 0, z: 0 };
  const lean = { x: 0, z: 0 };
  const leanT = { x: 0, z: 0 };
  const tgt = { x: 0, z: 0 };
  const sh = { x: 0, y: 0 };
  const pos = { x: 0, y: 0, z: 0 };
  const game = { x: 0, y: 0, z: 0, dist: m.dist, pitch: m.pitch, yaw: 0, fov: m.fov };
  const cine = { x: 0, y: 0, z: 0, dist: m.dist, pitch: m.cinePitch, yaw: 0, fov: m.fov };
  const pose = { ...game };
  const tmp = {};
  let cineSpec = null;
  let cineW = 0; // 0..1 blend toward the cinematic pose
  let range = null;
  let rangeKey = '';
  let snapped = false;
  const punchS = { zoom: 1, tin: 0, hold: 0, tout: 0, t: Infinity }; // a short zoom accent (rig.punch)

  function rangeFor(bounds, aspect) {
    if (!bounds) return null;
    const key = `${bounds.minX},${bounds.maxX},${bounds.minZ},${bounds.maxZ},${aspect.toFixed(3)}`;
    if (key !== rangeKey) {
      rangeKey = key;
      range = lookRange(bounds, groundExtents({ dist: distFor(aspect, m), pitch: m.pitch, fov: m.fov, aspect }), m);
    }
    return range;
  }

  const rig = {
    get pose() {
      return pose;
    },
    get look() {
      return look;
    },
    get cinematicWeight() {
      return cineW;
    },
    get cinematicSpec() {
      return cineSpec;
    },
    snap(x, z, bounds = null, aspect = camera.aspect || 16 / 9) {
      const r = rangeFor(bounds, aspect);
      clampLook(x, z, r, look);
      lean.x = lean.z = leanT.x = leanT.z = 0;
      snapped = true;
      // a new room: drop any cinematic still easing out, or the camera would keep blending toward a point in the old room
      cineW = 0;
      cineSpec = null;
      cine.last = null;
    },
    cinematic(spec) {
      cineSpec = spec && spec.point ? { ...spec } : null;
    },
    /** A zoom accent: ease to `zoom` (1.03 = 3 % closer, below 1 pulls out) over `tin` s, hold, ease back over `tout` s. */
    punch(zoom = 1.03, tin = 0.045, hold = 0, tout = 0.25) {
      Object.assign(punchS, { zoom, tin: Math.max(0, tin), hold: Math.max(0, hold), tout: Math.max(1e-3, tout), t: 0 });
    },
    /** The zoom multiplier of the running punch (1 when none). */
    get punchZoom() {
      return punchFactor(punchS);
    },
    update(dt, { target = null, aim = null, bounds = null, shake = 0, time = 0, reducedMotion = false, aspect = camera.aspect || 16 / 9, override = null } = {}) {
      const r = rangeFor(bounds, aspect);
      if (target) {
        leanFor(aim || {}, m.leanMax, leanT);
        const kl = dampFactor(dt, m.leanDamping);
        lean.x += (leanT.x - lean.x) * kl;
        lean.z += (leanT.z - lean.z) * kl;
        clampLook(target.x + lean.x, target.z + lean.z, r, tgt);
        const ext = groundExtents({ dist: distFor(aspect, m), pitch: m.pitch, fov: m.fov, aspect });
        // the player is always inside the floor; a target outside the room (a scripted look) keeps the plain room clamp
        const inRoom = !bounds || (target.x >= bounds.minX - 1 && target.x <= bounds.maxX + 1 && target.z >= bounds.minZ - 1 && target.z <= bounds.maxZ + 1);
        if (inRoom) keepInView(target, ext, m, tgt);
        if (!snapped) {
          look.x = tgt.x;
          look.z = tgt.z;
          snapped = true;
        }
        const k = dampFactor(dt, m.damping);
        look.x += (tgt.x - look.x) * k;
        look.z += (tgt.z - look.z) * k;
        if (inRoom) keepInView(target, ext, m, look); // a hard guarantee, even mid-dash while the damping lags behind
      }
      game.x = look.x;
      game.y = 0;
      game.z = look.z;
      game.dist = distFor(aspect, m);
      // the cinematic push-in: eased in and out on its own clock
      const want = cineSpec ? 1 : 0;
      const rate = dt / (want ? m.cineIn : m.cineOut);
      if (want > cineW) cineW = Math.min(1, cineW + rate);
      else if (want < cineW) cineW = Math.max(0, cineW - rate);
      let p = game;
      if (cineW > 0) {
        const s = cineSpec || cine.last || { point: { x: look.x, z: look.z }, zoom: 1.6 };
        cine.last = s;
        cine.x = s.point.x;
        cine.z = s.point.z;
        cine.y = m.cineLift;
        cine.dist = game.dist / Math.max(1, s.zoom || 1.6);
        cine.pitch = m.cinePitch;
        p = mixPose(game, cine, smooth01(cineW), tmp);
      }
      if (override && override.pose && override.weight > 0) p = mixPose(p, override.pose, clamp(override.weight, 0, 1), tmp);
      Object.assign(pose, p);
      punchS.t += Math.max(0, dt);
      pose.dist /= punchFactor(punchS);
      // write the camera
      posePosition(pose, pos);
      shakeOffset(shake, time, reducedMotion, m.shakeAmp, sh);
      camera.position.set(pos.x + sh.x, pos.y + sh.y, pos.z);
      if (camera.fov !== pose.fov) {
        camera.fov = pose.fov;
        camera.updateProjectionMatrix();
      }
      camera.lookAt(pose.x + sh.x, pose.y + sh.y, pose.z);
      return pose;
    },
  };
  return rig;
}
