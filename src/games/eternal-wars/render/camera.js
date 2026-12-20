// The Eternal Wars camera (lead): the fixed isometric view of ARCHITECTURE.md "Camera".
// ORTHOGRAPHIC, looking down VIEW_PITCH (30 degrees) from the horizontal and turned VIEW_YAW (45 degrees: the camera sits toward +x +z), so a
// floor circle reads as a 2:1 ellipse and the floor grid as 2:1 diamonds; walls and pillars keep their height on screen. Zoom: zoom 1 shows
// CAM.baseWidth (23.1 m) of floor across a 16:9 screen; rooms use CAM.zoom 0.85 by default (about 27 m: ~4.2 s of the prince running across).
// The look point follows the prince (~0.15 s damping), drifts toward the cursor part of the way (cursorLean; else a small lean toward
// the aim), is clamped to the room in screen space
// (u = screen right, v = screen up, both on the floor) and always keeps him on screen. Shake: sim.state.shake, linear, level 1 = 9 px at
// 1080p (off with reduced motion). Zoom punches (rig.punch) and cinematics pan and zoom; the angle never changes.
// The maths is pure (exported, unit-tested in camera.test.js); createCameraRig writes a THREE.OrthographicCamera.
import { VIEW_PITCH, VIEW_YAW } from '../game/config.js';

export const CAM = Object.freeze({
  pitch: VIEW_PITCH, // down from the horizontal
  yaw: VIEW_YAW, // 0 = looking toward -z; positive turns the camera toward +x
  dist: 60, // m from the look point (orthographic: only clipping and the distance haze depend on it)
  baseWidth: 23.1, // m of floor across a 16:9 screen at zoom 1
  zoom: 0.85, // the default room zoom (a chamber may set chamber.zoom)
  minHalfWidth: 6.5, // m: a narrow (portrait) screen still shows at least 13 m across
  damping: 0.15, // s: follow time constant
  leanMax: 1.2, // m toward the aim
  leanDamping: 0.3, // s: the lean is smoothed on its own (a flicking mouse must not shake the view)
  // the cursor lead (mouse / right stick): the view drifts toward where the cursor sits on the screen, but only part of the way: the
  // cursor's offset from the screen centre (a small dead zone, then an eased ramp) moves the look point up to lookShare of the half-view
  lookDead: 0.08,
  lookShare: 0.2,
  lookDamping: 0.38, // s: a slower, gliding follow than the aim lean
  // keep-in-view: the prince always stays inside this share of the visible floor around the look point, whatever the room clamp wants
  // (near = toward the bottom of the screen, above the HUD; far = toward the top; side = left / right)
  keepNear: 0.6,
  keepFar: 0.72,
  keepSide: 0.8,
  // m of void beyond the room's screen-space bounds that may show (far: the walls and gates rise above the far edge). Generous, as in the
  // reference: the camera keeps following the prince toward the room's edges (he stays near the centre) and stops only well past the floor
  marginNear: 4.5,
  marginFar: 10,
  marginSide: 6,
  shakePx: 9, // px of shake at level 1 on a 1080 px tall screen
  cineIn: 1.3, // s to push in
  cineOut: 0.8, // s to return
  cineZoom: 1.35, // a speaker's close-up: this times the room zoom
  cineLift: 0.9, // m: the look point rises toward a speaker's chest
  near: 1,
  far: 220,
});

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth01 = (t) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/** Frame-rate independent exponential follow: the share of the remaining distance to cover this frame for a time constant `tau` (s). */
export const dampFactor = (dt, tau) => (tau <= 0 ? 1 : 1 - Math.exp(-Math.max(0, dt) / tau));

/** Half extents (m) of the view at zoom 1 for a screen shape: 16:9 shows baseWidth; wider screens see more width, narrower ones a little more height. */
export function viewHalf(aspect, m = CAM) {
  const a = Math.max(0.1, aspect || 16 / 9);
  const A = 16 / 9;
  let h = m.baseWidth / 2 / A;
  if (a < A) h *= Math.sqrt(A / a);
  let w = h * a;
  if (w < m.minHalfWidth) {
    w = m.minHalfWidth;
    h = w / a;
  }
  return { w, h };
}

/** Screen right and screen up as directions on the floor for a yaw. */
export function basis(yaw = CAM.yaw) {
  return { rx: Math.cos(yaw), rz: -Math.sin(yaw), fx: -Math.sin(yaw), fz: -Math.cos(yaw) };
}
/** World floor (x, z) -> view (u = along screen right, v = along screen up), both in floor metres. */
export function toView(x, z, yaw = CAM.yaw, out = { u: 0, v: 0 }) {
  const b = basis(yaw);
  out.u = x * b.rx + z * b.rz;
  out.v = x * b.fx + z * b.fz;
  return out;
}
/** View (u, v) -> world floor (x, z). */
export function fromView(u, v, yaw = CAM.yaw, out = { x: 0, z: 0 }) {
  const b = basis(yaw);
  out.x = u * b.rx + v * b.fx;
  out.z = u * b.rz + v * b.fz;
  return out;
}

/** The camera position for a pose { x, y, z (the look point), dist, pitch (rad down), yaw }. */
export function posePosition(pose, out = { x: 0, y: 0, z: 0 }) {
  const cp = Math.cos(pose.pitch);
  const yaw = pose.yaw || 0;
  out.x = pose.x + Math.sin(yaw) * cp * pose.dist;
  out.y = pose.y + Math.sin(pose.pitch) * pose.dist;
  out.z = pose.z + Math.cos(yaw) * cp * pose.dist;
  return out;
}

/**
 * How far the view reaches on the floor around the look point, in view metres: { far (up the screen), near (down), half (each side) }.
 * Orthographic: a screen height h covers h / sin(pitch) of floor depth, the same above and below the look point.
 */
export function groundExtents({ aspect = 16 / 9, zoom = CAM.zoom, pitch = CAM.pitch, m = CAM } = {}) {
  const { w, h } = viewHalf(aspect, m);
  const z = Math.max(1e-3, zoom);
  const depth = h / z / Math.sin(pitch);
  return { far: depth, near: depth, half: w / z };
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

/** The bounds of a floor polygon in view space { minU, maxU, minV, maxV } (null for none). */
export function viewBoundsOf(points, yaw = CAM.yaw) {
  if (!points || !points.length) return null;
  const t = { u: 0, v: 0 };
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of points) {
    toView(p.x, p.z, yaw, t);
    if (t.u < minU) minU = t.u;
    if (t.u > maxU) maxU = t.u;
    if (t.v < minV) minV = t.v;
    if (t.v > maxV) maxV = t.v;
  }
  return { minU, maxU, minV, maxV };
}

/**
 * The range the look point (u, v) may take so the view never shows more than the margins beyond the room's view bounds. When the room
 * (plus margins) is narrower than the view on an axis, the range collapses to its centre (the camera holds still on that axis).
 */
export function lookRange(vb, ext, m = CAM) {
  if (!vb) return null;
  const u0 = vb.minU - m.marginSide + ext.half;
  const u1 = vb.maxU + m.marginSide - ext.half;
  const v0 = vb.minV - m.marginNear + ext.near;
  const v1 = vb.maxV + m.marginFar - ext.far;
  const cu = (u0 + u1) / 2;
  const cv = (v0 + v1) / 2;
  return { minU: u0 <= u1 ? u0 : cu, maxU: u0 <= u1 ? u1 : cu, minV: v0 <= v1 ? v0 : cv, maxV: v0 <= v1 ? v1 : cv };
}

/** A look point (u, v) clamped to a lookRange (or unchanged without one). */
export function clampLook(u, v, range, out = { u: 0, v: 0 }) {
  out.u = range ? clamp(u, range.minU, range.maxU) : u;
  out.v = range ? clamp(v, range.minV, range.maxV) : v;
  return out;
}

/**
 * Moves a look point (u, v, in place) so the target (u, v) stays inside the safe share of the visible floor: at most keepNear x ext.near
 * below the look point (above the HUD), keepFar x ext.far above it and keepSide x ext.half to either side. Being visible wins over the room clamp.
 */
export function keepInView(t, ext, m, look) {
  look.v = clamp(look.v, t.v - ext.far * m.keepFar, t.v + ext.near * m.keepNear);
  look.u = clamp(look.u, t.u - ext.half * m.keepSide, t.u + ext.half * m.keepSide);
  return look;
}

/**
 * The lean toward the aim, in world metres (x, z): `leanMax` along the aim when the aim is live (mouse / right stick), half of it along the
 * move direction otherwise, nothing when idle. A zero vector stays zero.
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

/**
 * The cursor lead in view metres (u = screen right, v = screen up): look = the cursor's offset from the screen centre (x right, y up, -1..1
 * at the edges), ext = groundExtents of the view. Nothing inside lookDead, then a smoothstep ramp to lookShare of the half-view at the edge,
 * so the view follows the cursor only so far and settles there. Pure.
 */
export function cursorLean(lookX, lookY, ext, m = CAM, out = { u: 0, v: 0 }) {
  const ramp = (n) => {
    const a = Math.abs(n);
    if (!(a > m.lookDead)) return 0;
    const t = Math.min(1, (a - m.lookDead) / (1 - m.lookDead));
    return Math.sign(n) * t * t * (3 - 2 * t);
  };
  out.u = ramp(lookX) * ext.half * m.lookShare;
  out.v = ramp(lookY) * (lookY > 0 ? ext.far : ext.near) * m.lookShare;
  return out;
}

/** Shake offset (screen right / up, metres) at time t for a shake level 0..1: linear, `amp` metres at 1, off with reduced motion. */
export function shakeOffset(level, t, reducedMotion = false, amp = 0.13, out = { x: 0, y: 0 }) {
  const a = reducedMotion ? 0 : clamp(level, 0, 1) * amp;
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

/** Blend of two poses (zoom blends geometrically, so a push-in feels even). */
export function mixPose(a, b, t, out = {}) {
  out.x = lerp(a.x, b.x, t);
  out.y = lerp(a.y, b.y, t);
  out.z = lerp(a.z, b.z, t);
  out.dist = lerp(a.dist ?? CAM.dist, b.dist ?? CAM.dist, t);
  out.pitch = lerp(a.pitch ?? CAM.pitch, b.pitch ?? CAM.pitch, t);
  out.yaw = lerp(a.yaw ?? CAM.yaw, b.yaw ?? CAM.yaw, t);
  const za = Math.max(1e-3, a.zoom ?? CAM.zoom);
  const zb = Math.max(1e-3, b.zoom ?? CAM.zoom);
  out.zoom = za * (zb / za) ** t;
  return out;
}

/**
 * The camera rig: owns the follow state and writes an orthographic camera each frame.
 *   rig.update(dt, { target: {x, z}, aim: actions, bounds: viewBoundsOf(floor), shake, time, reducedMotion, aspect, override })
 *     override = { pose, weight } (transitions)
 *   rig.snap(x, z, bounds, aspect)  jump to a look point (a new chamber)
 *   rig.setZoom(zoom)               the room zoom (null = the default)
 *   rig.cinematic(spec)             { point: {x, z}, zoom (x the room zoom) } | null
 *   rig.punch(zoom, in, hold, out)  a short zoom accent
 *   rig.pose                        the pose written last frame { x, y, z, dist, pitch, yaw, zoom }
 */
export function createCameraRig(camera, opts = {}) {
  const m = { ...CAM, ...opts };
  const lookV = { u: 0, v: 0 };
  const look = { x: 0, z: 0 };
  const lean = { x: 0, z: 0 };
  const leanT = { x: 0, z: 0 };
  const leanV = { u: 0, v: 0 };
  const tv = { u: 0, v: 0 };
  const tp = { u: 0, v: 0 };
  const tgtV = { u: 0, v: 0 };
  const sh = { x: 0, y: 0 };
  const pos = { x: 0, y: 0, z: 0 };
  const game = { x: 0, y: 0, z: 0, dist: m.dist, pitch: m.pitch, yaw: m.yaw, zoom: m.zoom };
  const cine = { x: 0, y: 0, z: 0, dist: m.dist, pitch: m.pitch, yaw: m.yaw, zoom: m.zoom * m.cineZoom };
  const pose = { ...game };
  const tmp = {};
  const punchS = { zoom: 1, tin: 0, hold: 0, tout: 0, t: Infinity };
  let roomZoom = m.zoom;
  let cineSpec = null;
  let cineLast = null;
  let cineW = 0; // 0..1 blend toward the cinematic pose
  let range = null;
  let rangeKey = '';
  let snapped = false;
  let frame = '';

  function rangeFor(vb, aspect) {
    if (!vb) return null;
    const key = `${vb.minU},${vb.maxU},${vb.minV},${vb.maxV},${aspect.toFixed(3)},${roomZoom}`;
    if (key !== rangeKey) {
      rangeKey = key;
      range = lookRange(vb, groundExtents({ aspect, zoom: roomZoom, pitch: m.pitch, m }), m);
    }
    return range;
  }

  function writeFrustum(aspect, zoom) {
    if (!camera.isOrthographicCamera && camera.left === undefined) return;
    const { w, h } = viewHalf(aspect, m);
    const key = `${w.toFixed(4)},${h.toFixed(4)},${zoom.toFixed(5)}`;
    if (key === frame) return;
    frame = key;
    camera.left = -w;
    camera.right = w;
    camera.top = h;
    camera.bottom = -h;
    camera.zoom = zoom;
    camera.near = m.near;
    camera.far = m.far;
    camera.updateProjectionMatrix?.();
  }

  const rig = {
    get pose() {
      return pose;
    },
    get look() {
      return fromView(lookV.u, lookV.v, m.yaw, look);
    },
    get cinematicWeight() {
      return cineW;
    },
    get cinematicSpec() {
      return cineSpec;
    },
    get zoom() {
      return roomZoom;
    },
    setZoom(z) {
      roomZoom = Number.isFinite(z) && z > 0 ? z : m.zoom;
    },
    snap(x, z, bounds = null, aspect = 16 / 9) {
      const r = rangeFor(bounds, aspect);
      toView(x, z, m.yaw, tp);
      clampLook(tp.u, tp.v, r, lookV);
      if (bounds) keepInView(tp, groundExtents({ aspect, zoom: roomZoom, pitch: m.pitch, m }), m, lookV);
      lean.x = lean.z = leanT.x = leanT.z = 0;
      snapped = true;
      // a new room: drop any cinematic still easing out, or the camera would keep blending toward a point in the old room
      cineW = 0;
      cineSpec = null;
      cineLast = null;
    },
    cinematic(spec) {
      cineSpec = spec && spec.point ? { ...spec } : null;
    },
    punch(zoom = 1.03, tin = 0.045, hold = 0, tout = 0.25) {
      Object.assign(punchS, { zoom, tin: Math.max(0, tin), hold: Math.max(0, hold), tout: Math.max(1e-3, tout), t: 0 });
    },
    get punchZoom() {
      return punchFactor(punchS);
    },
    update(dt, { target = null, aim = null, bounds = null, shake = 0, time = 0, reducedMotion = false, aspect = 16 / 9, override = null } = {}) {
      const r = rangeFor(bounds, aspect);
      const ext = groundExtents({ aspect, zoom: roomZoom, pitch: m.pitch, m });
      if (target) {
        const cursor = !!aim?.looking && !reducedMotion;
        if (cursor) {
          cursorLean(aim.lookX, aim.lookY, ext, m, leanV);
          fromView(leanV.u, leanV.v, m.yaw, leanT);
        } else leanFor(aim || {}, m.leanMax, leanT);
        const kl = dampFactor(dt, cursor ? m.lookDamping : m.leanDamping);
        lean.x += (leanT.x - lean.x) * kl;
        lean.z += (leanT.z - lean.z) * kl;
        toView(target.x + lean.x, target.z + lean.z, m.yaw, tv);
        clampLook(tv.u, tv.v, r, tgtV);
        toView(target.x, target.z, m.yaw, tp);
        // the player is always inside the floor; a target outside the room (a scripted look) keeps the plain room clamp
        const inRoom = !bounds || (tp.u >= bounds.minU - 1 && tp.u <= bounds.maxU + 1 && tp.v >= bounds.minV - 1 && tp.v <= bounds.maxV + 1);
        if (inRoom) keepInView(tp, ext, m, tgtV);
        if (!snapped) {
          lookV.u = tgtV.u;
          lookV.v = tgtV.v;
          snapped = true;
        }
        const k = dampFactor(dt, m.damping);
        lookV.u += (tgtV.u - lookV.u) * k;
        lookV.v += (tgtV.v - lookV.v) * k;
        if (inRoom) keepInView(tp, ext, m, lookV); // a hard guarantee, even mid-dash while the damping lags behind
      }
      fromView(lookV.u, lookV.v, m.yaw, look);
      game.x = look.x;
      game.y = 0;
      game.z = look.z;
      game.zoom = roomZoom;
      // the cinematic push-in: eased in and out on its own clock (pan + zoom; the angle never changes)
      const want = cineSpec ? 1 : 0;
      const rate = dt / (want ? m.cineIn : m.cineOut);
      if (want > cineW) cineW = Math.min(1, cineW + rate);
      else if (want < cineW) cineW = Math.max(0, cineW - rate);
      let p = game;
      if (cineW > 0) {
        const s = cineSpec || cineLast || { point: { x: look.x, z: look.z }, zoom: m.cineZoom };
        cineLast = s;
        cine.x = s.point.x;
        cine.z = s.point.z;
        cine.y = m.cineLift;
        cine.zoom = roomZoom * Math.max(1, s.zoom || m.cineZoom);
        p = mixPose(game, cine, smooth01(cineW), tmp);
      }
      if (override && override.pose && override.weight > 0) p = mixPose(p, override.pose, clamp(override.weight, 0, 1), tmp);
      Object.assign(pose, p);
      punchS.t += Math.max(0, dt);
      pose.zoom *= punchFactor(punchS);
      // write the camera: position on the view ray, shake along the screen's right and up axes
      posePosition(pose, pos);
      const { h } = viewHalf(aspect, m);
      const amp = ((m.shakePx / 1080) * (2 * h)) / Math.max(1e-3, pose.zoom);
      shakeOffset(shake, time, reducedMotion, amp, sh);
      const b = basis(pose.yaw);
      const sp = Math.sin(pose.pitch);
      const cp = Math.cos(pose.pitch);
      const ox = b.rx * sh.x + b.fx * sp * sh.y;
      const oy = cp * sh.y;
      const oz = b.rz * sh.x + b.fz * sp * sh.y;
      camera.position.set(pos.x + ox, pos.y + oy, pos.z + oz);
      camera.lookAt(pose.x + ox, pose.y + oy, pose.z + oz);
      writeFrustum(aspect, pose.zoom);
      return pose;
    },
  };
  return rig;
}
