import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CAM,
  basis,
  boundsOf,
  clampLook,
  createCameraRig,
  cursorLean,
  dampFactor,
  fromView,
  groundExtents,
  leanFor,
  lookRange,
  mixPose,
  posePosition,
  punchFactor,
  shakeOffset,
  toView,
  viewBoundsOf,
  viewHalf,
} from './camera.js';
import { VIEW_FWD, VIEW_PITCH, VIEW_RIGHT, VIEW_YAW } from '../game/config.js';

const DEG = Math.PI / 180;
const ortho = () => new THREE.OrthographicCamera(-1, 1, 1, -1, CAM.near, CAM.far);
/** A world point -> NDC through the camera the rig wrote last. */
const ndc = (cam, x, y, z) => {
  cam.updateMatrixWorld();
  return new THREE.Vector3(x, y, z).project(cam);
};
const rect = (w, d) => [{ x: -w / 2, z: -d / 2 }, { x: w / 2, z: -d / 2 }, { x: w / 2, z: d / 2 }, { x: -w / 2, z: d / 2 }];

describe('the fixed isometric pose', () => {
  it('uses the reference numbers: 30 degrees down, turned 45 degrees, 60 m out, zoom 0.85 of a 23.1 m view', () => {
    expect(CAM.pitch / DEG).toBeCloseTo(30, 9);
    expect(CAM.yaw / DEG).toBeCloseTo(45, 9);
    expect(CAM.pitch).toBe(VIEW_PITCH);
    expect(CAM.yaw).toBe(VIEW_YAW);
    expect(CAM.dist).toBe(60);
    expect(CAM.baseWidth).toBeCloseTo(23.1, 9);
    expect(CAM.zoom).toBeCloseTo(0.85, 9);
    expect(CAM.damping).toBeCloseTo(0.15, 9);
    expect(CAM.leanMax).toBeCloseTo(1.2, 9);
    expect(CAM.cineZoom).toBeCloseTo(1.35, 9);
    expect(CAM.far).toBeGreaterThan(CAM.dist * 2);
  });

  it('sits CAM.dist from the look point, toward +x +z, 30 degrees above the floor', () => {
    const p = posePosition({ x: 2, y: 0, z: -1, dist: CAM.dist, pitch: CAM.pitch, yaw: CAM.yaw });
    const dx = p.x - 2;
    const dz = p.z + 1;
    expect(Math.hypot(dx, p.y, dz)).toBeCloseTo(60, 9);
    expect(dx).toBeCloseTo(dz, 9); // the diagonal: +x and +z equally
    expect(dx).toBeGreaterThan(0);
    expect(Math.atan2(p.y, Math.hypot(dx, dz)) / DEG).toBeCloseTo(30, 9);
  });
});

describe('the view basis', () => {
  it('matches game/config (input) and is orthonormal', () => {
    const b = basis();
    expect(b.rx).toBeCloseTo(VIEW_RIGHT.x, 12);
    expect(b.rz).toBeCloseTo(VIEW_RIGHT.z, 12);
    expect(b.fx).toBeCloseTo(VIEW_FWD.x, 12);
    expect(b.fz).toBeCloseTo(VIEW_FWD.z, 12);
    expect(Math.hypot(b.rx, b.rz)).toBeCloseTo(1, 12);
    expect(Math.hypot(b.fx, b.fz)).toBeCloseTo(1, 12);
    expect(b.rx * b.fx + b.rz * b.fz).toBeCloseTo(0, 12);
  });

  it('round-trips world <-> view', () => {
    for (const [x, z] of [[0, 0], [3, -4], [-12, 9], [7.5, 0.25]]) {
      const v = toView(x, z);
      const w = fromView(v.u, v.v);
      expect(w.x).toBeCloseTo(x, 12);
      expect(w.z).toBeCloseTo(z, 12);
    }
    // the far corner of a room (-x -z) is straight up the screen, +x goes right and down
    expect(toView(-1, -1).u).toBeCloseTo(0, 12);
    expect(toView(-1, -1).v).toBeGreaterThan(0);
    expect(toView(1, 0).u).toBeGreaterThan(0);
    expect(toView(1, 0).v).toBeLessThan(0);
  });

  it('draws through a real orthographic camera: screen right / up are VIEW_RIGHT / VIEW_FWD, a floor circle is a 2:1 ellipse, the grid 2:1 diamonds', () => {
    const cam = ortho();
    const rig = createCameraRig(cam);
    rig.snap(0, 0);
    rig.update(0, { target: { x: 0, z: 0 }, aspect: 1 });
    const o = ndc(cam, 0, 0, 0);
    expect(o.x).toBeCloseTo(0, 9);
    expect(o.y).toBeCloseTo(0, 9);
    const r = ndc(cam, VIEW_RIGHT.x, 0, VIEW_RIGHT.z);
    expect(r.y).toBeCloseTo(0, 9);
    expect(r.x).toBeGreaterThan(0);
    const f = ndc(cam, VIEW_FWD.x, 0, VIEW_FWD.z);
    expect(f.x).toBeCloseTo(0, 9);
    expect(f.y).toBeGreaterThan(0);
    // aspect 1: NDC x and y are the same scale, so their ratio is the on-screen ratio
    expect(f.y / r.x).toBeCloseTo(Math.sin(30 * DEG), 9); // 0.5
    // a world grid square: its corners are left / right / top / bottom of a diamond twice as wide as tall
    const px = ndc(cam, 1, 0, 0);
    const pz = ndc(cam, 0, 0, 1);
    const pxz = ndc(cam, 1, 0, 1);
    expect(pxz.x).toBeCloseTo(0, 9); // (1, 1) straight below the origin
    expect(px.x).toBeCloseTo(-pz.x, 9);
    expect(Math.abs(px.x - pz.x) / Math.abs(pxz.y)).toBeCloseTo(2, 9);
    // a 1 m post keeps its height: cos(30) of a metre on the floor's screen scale
    const top = ndc(cam, 0, 1, 0);
    expect(top.x).toBeCloseTo(0, 9);
    expect(top.y / r.x).toBeCloseTo(Math.cos(30 * DEG), 9);
  });
});

describe('screen shape and extents', () => {
  it('shows 23.1 m across a 16:9 screen at zoom 1 (27.2 m at the room zoom 0.85)', () => {
    const { w, h } = viewHalf(16 / 9);
    expect(2 * w).toBeCloseTo(23.1, 9);
    expect(w / h).toBeCloseTo(16 / 9, 9);
    const e = groundExtents({ aspect: 16 / 9 });
    expect(2 * e.half).toBeCloseTo(23.1 / 0.85, 6);
    // orthographic: the same floor depth above and below the look point, h / sin(pitch)
    expect(e.far).toBeCloseTo(e.near, 12);
    expect(e.far).toBeCloseTo(h / 0.85 / 0.5, 6);
  });

  it('sees more width on a wider screen, a little more height on a narrower one, and at least 13 m across a portrait phone', () => {
    const base = viewHalf(16 / 9);
    const wide = viewHalf(21 / 9);
    expect(wide.h).toBeCloseTo(base.h, 9);
    expect(wide.w).toBeGreaterThan(base.w);
    const four3 = viewHalf(4 / 3);
    expect(four3.h).toBeGreaterThan(base.h);
    expect(four3.w).toBeLessThan(base.w);
    const phone = viewHalf(430 / 900);
    expect(phone.w).toBeCloseTo(CAM.minHalfWidth, 9);
    expect(phone.w / phone.h).toBeCloseTo(430 / 900, 9);
    expect(groundExtents({ aspect: 2, zoom: 1.7 }).half).toBeCloseTo(viewHalf(2).w / 1.7, 9);
  });

  it('writes the frustum, the zoom and the clip planes on the orthographic camera', () => {
    const cam = ortho();
    const rig = createCameraRig(cam);
    rig.setZoom(0.8);
    rig.update(0, { aspect: 2 });
    const { w, h } = viewHalf(2);
    expect(cam.right).toBeCloseTo(w, 9);
    expect(cam.left).toBeCloseTo(-w, 9);
    expect(cam.top).toBeCloseTo(h, 9);
    expect(cam.bottom).toBeCloseTo(-h, 9);
    expect(cam.zoom).toBeCloseTo(0.8, 9);
    expect(cam.near).toBe(CAM.near);
    expect(cam.far).toBe(CAM.far);
    rig.setZoom(null); // back to the default
    rig.update(0, { aspect: 2 });
    expect(cam.zoom).toBeCloseTo(CAM.zoom, 9);
  });
});

describe('clamping to the room in view space', () => {
  const floor = rect(24, 18);
  const vb = viewBoundsOf(floor);
  const ext = groundExtents({ aspect: 16 / 9 });

  it('measures a rectangle as the diamond it is on screen', () => {
    // a 24 x 18 m room turned 45 degrees: (24 + 18) / sqrt 2 = 29.7 m across both ways
    expect(vb.maxU - vb.minU).toBeCloseTo(42 / Math.SQRT2, 9);
    expect(vb.maxV - vb.minV).toBeCloseTo(42 / Math.SQRT2, 9);
    expect(boundsOf(floor)).toEqual({ minX: -12, maxX: 12, minZ: -9, maxZ: 9 });
    expect(viewBoundsOf([])).toBe(null);
  });

  it('shows at most the margins beyond the room near, far and to the sides', () => {
    const big = viewBoundsOf(rect(60, 50));
    const r = lookRange(big, ext);
    expect(r.maxV + ext.far).toBeCloseTo(big.maxV + CAM.marginFar, 9);
    expect(r.minV - ext.near).toBeCloseTo(big.minV - CAM.marginNear, 9);
    expect(r.maxU + ext.half).toBeCloseTo(big.maxU + CAM.marginSide, 9);
    expect(r.minU - ext.half).toBeCloseTo(big.minU - CAM.marginSide, 9);
    const out = clampLook(500, -500, r);
    expect(out.u).toBeCloseTo(r.maxU, 9);
    expect(out.v).toBeCloseTo(r.minV, 9);
    const mid = clampLook(0, 0, r);
    expect(mid).toEqual({ u: 0, v: 0 });
  });

  it('holds still on an axis where the whole room fits, and follows freely without a room', () => {
    const small = viewBoundsOf(rect(8, 6));
    const r = lookRange(small, ext);
    expect(r.minU).toBe(r.maxU);
    expect(r.minV).toBe(r.maxV);
    expect(r.minU).toBeCloseTo((small.minU + small.maxU) / 2, 9);
    expect(clampLook(99, -99, null)).toEqual({ u: 99, v: -99 });
  });
});

describe('look-ahead', () => {
  it('leans the full 1.2 m toward a live aim, never more', () => {
    const l = leanFor({ aimX: 0, aimZ: -1, aiming: true });
    expect(l.x).toBeCloseTo(0, 9);
    expect(l.z).toBeCloseTo(-1.2, 9);
    const big = leanFor({ aimX: 3, aimZ: 4, aiming: true });
    expect(Math.hypot(big.x, big.z)).toBeCloseTo(1.2, 9);
  });
  it('leans half as far along the move direction without an aim, nothing when idle', () => {
    const l = leanFor({ moveX: VIEW_FWD.x, moveZ: VIEW_FWD.z });
    expect(Math.hypot(l.x, l.z)).toBeCloseTo(0.6, 9);
    expect(leanFor({})).toEqual({ x: 0, z: 0 });
  });
});

describe('cursor lead', () => {
  const ext = groundExtents({ aspect: 16 / 9, zoom: CAM.zoom });
  it('is nothing in the dead zone and at most lookShare of the half-view at the edges', () => {
    expect(cursorLean(0.05, -0.05, ext)).toEqual({ u: 0, v: 0 });
    const e = cursorLean(1, 1, ext);
    expect(e.u).toBeCloseTo(ext.half * CAM.lookShare, 9);
    expect(e.v).toBeCloseTo(ext.far * CAM.lookShare, 9);
    const f = cursorLean(-3, -3, ext); // past the edge: capped
    expect(f.u).toBeCloseTo(-ext.half * CAM.lookShare, 9);
    expect(f.v).toBeCloseTo(-ext.near * CAM.lookShare, 9);
  });
  it('eases in: halfway out moves the view less than halfway, and grows with the cursor', () => {
    const a = cursorLean(0.3, 0, ext).u;
    const b = cursorLean(0.54, 0, ext).u;
    const c = cursorLean(0.8, 0, ext).u;
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
    expect(b).toBeCloseTo((ext.half * CAM.lookShare) / 2, 6); // the ramp's midpoint
  });
  it('the rig drifts toward the cursor and settles part of the way (the prince stays on screen)', () => {
    const cam = ortho();
    const rig = createCameraRig(cam);
    const aim = { looking: true, lookX: 1, lookY: 0 };
    for (let i = 0; i < 240; i++) rig.update(1 / 60, { target: { x: 0, z: 0 }, aim });
    const lv = toView(rig.look.x, rig.look.z);
    expect(lv.u).toBeCloseTo(ext.half * CAM.lookShare, 2);
    expect(lv.v).toBeCloseTo(0, 6);
    const p = ndc(cam, 0, 0, 0);
    expect(Math.abs(p.x)).toBeLessThan(0.5);
  });
});

describe('damping', () => {
  it('covers ~63% of the way in one time constant, whatever the frame rate', () => {
    let a = 0;
    for (let i = 0; i < 15; i++) a += (1 - a) * dampFactor(0.01, 0.15);
    let b = 0;
    for (let i = 0; i < 3; i++) b += (1 - b) * dampFactor(0.05, 0.15);
    expect(a).toBeCloseTo(1 - Math.exp(-1), 3);
    expect(b).toBeCloseTo(a, 9);
  });

  it('trails a running prince by about the same distance at 30 and 144 fps', () => {
    const trail = (dt) => {
      const rig = createCameraRig(ortho());
      rig.snap(0, 0);
      let x = 0;
      for (let i = 0; i < Math.round(2 / dt); i++) {
        x += 5.4 * dt;
        rig.update(dt, { target: { x, z: 0 } });
      }
      return x - rig.look.x;
    };
    const a = trail(1 / 30);
    const b = trail(1 / 144);
    expect(a).toBeGreaterThan(0.4);
    expect(Math.abs(a - b)).toBeLessThan(0.1);
  });
});

describe('shake', () => {
  it('is linear in the level, nothing at 0 or with reduced motion', () => {
    for (const t of [0.13, 0.37, 1.9]) {
      const one = shakeOffset(1, t, false, 1);
      const half = shakeOffset(0.5, t, false, 1);
      expect(half.x).toBeCloseTo(one.x / 2, 12);
      expect(half.y).toBeCloseTo(one.y / 2, 12);
    }
    expect(shakeOffset(1, 0.37, true)).toEqual({ x: 0, y: 0 });
    expect(shakeOffset(0, 0.37)).toEqual({ x: 0, y: 0 });
    expect(shakeOffset(3, 0.37, false, 1)).toEqual(shakeOffset(1, 0.37, false, 1)); // clamped to 1
  });

  it('moves the picture at most 9 px (of 1080) per axis at level 1, and the view direction never turns', () => {
    const still = ortho();
    const rigA = createCameraRig(still);
    rigA.snap(0, 0);
    rigA.update(0, { target: { x: 0, z: 0 } });
    const base = ndc(still, 0, 0, 0);
    const dirA = new THREE.Vector3();
    still.getWorldDirection(dirA);
    let maxX = 0;
    let maxY = 0;
    const dir = new THREE.Vector3();
    for (let i = 0; i < 400; i++) {
      const cam = ortho();
      const rig = createCameraRig(cam);
      rig.snap(0, 0);
      rig.update(0, { target: { x: 0, z: 0 }, shake: 1, time: i * 0.0137 });
      const p = ndc(cam, 0, 0, 0);
      maxX = Math.max(maxX, Math.abs(((p.x - base.x) / 2) * 1920));
      maxY = Math.max(maxY, Math.abs(((p.y - base.y) / 2) * 1080));
      cam.getWorldDirection(dir);
      expect(dir.angleTo(dirA)).toBeLessThan(1e-6);
    }
    expect(Math.max(maxX, maxY)).toBeGreaterThan(5);
    expect(maxX).toBeLessThanOrEqual(9 + 1e-6);
    expect(maxY).toBeLessThanOrEqual(9 + 1e-6);
  });
});

describe('zoom punch', () => {
  it('eases to the zoom, holds it and eases back', () => {
    const p = { zoom: 1.1, tin: 0.08, hold: 0.45, tout: 0.4, t: 0 };
    expect(punchFactor({ ...p, t: 0 })).toBeCloseTo(1, 9);
    expect(punchFactor({ ...p, t: 0.04 })).toBeGreaterThan(1);
    expect(punchFactor({ ...p, t: 0.3 })).toBeCloseTo(1.1, 9);
    expect(punchFactor({ ...p, t: 0.75 })).toBeLessThan(1.1);
    expect(punchFactor({ ...p, t: 0.93 })).toBe(1);
    expect(punchFactor({ ...p, t: Infinity })).toBe(1);
  });

  it('multiplies the room zoom through the rig (camera:punch) and leaves it after', () => {
    const cam = ortho();
    const rig = createCameraRig(cam);
    rig.snap(0, 0);
    rig.punch(1.1, 0.08, 0.45, 0.4);
    for (let i = 0; i < 18; i++) rig.update(1 / 60, { target: { x: 0, z: 0 } });
    expect(cam.zoom).toBeCloseTo(CAM.zoom * 1.1, 9);
    expect(rig.pose.pitch).toBe(CAM.pitch);
    for (let i = 0; i < 60; i++) rig.update(1 / 60, { target: { x: 0, z: 0 } });
    expect(cam.zoom).toBeCloseTo(CAM.zoom, 9);
  });
});

describe('the rig', () => {
  it('follows the prince with damping inside the room', () => {
    const cam = ortho();
    const rig = createCameraRig(cam);
    const vb = viewBoundsOf(rect(60, 50));
    rig.snap(0, 0, vb);
    rig.update(0.15, { target: { x: -8, z: -8 }, bounds: vb });
    const look = toView(rig.look.x, rig.look.z);
    const goal = toView(-8, -8);
    expect(look.v).toBeGreaterThan(0);
    expect(look.v).toBeLessThan(goal.v);
    // a target far beyond the room (a scripted look): the camera stops at the room clamp
    for (let i = 0; i < 400; i++) rig.update(1 / 60, { target: { x: -40, z: -40 }, bounds: vb });
    const r = lookRange(vb, groundExtents({ aspect: 16 / 9 }));
    expect(toView(rig.look.x, rig.look.z).v).toBeCloseTo(r.maxV, 3);
  });

  it('pans and zooms onto a cinematic point and comes back, the angle unchanged', () => {
    const cam = ortho();
    const rig = createCameraRig(cam);
    rig.snap(0, 0);
    rig.cinematic({ point: { x: 3, z: -4 }, zoom: 1.35 });
    for (let i = 0; i < 120; i++) rig.update(1 / 60, { target: { x: 0, z: 0 } });
    expect(rig.pose.x).toBeCloseTo(3, 6);
    expect(rig.pose.z).toBeCloseTo(-4, 6);
    expect(rig.pose.zoom).toBeCloseTo(CAM.zoom * 1.35, 6);
    expect(rig.pose.y).toBeCloseTo(CAM.cineLift, 6);
    expect(rig.pose.pitch).toBe(CAM.pitch);
    expect(rig.pose.yaw).toBe(CAM.yaw);
    expect(rig.pose.dist).toBe(CAM.dist);
    const mid = ndc(cam, 3, CAM.cineLift, -4);
    expect(mid.x).toBeCloseTo(0, 6);
    expect(mid.y).toBeCloseTo(0, 6);
    rig.cinematic(null);
    for (let i = 0; i < 60; i++) rig.update(1 / 60, { target: { x: 0, z: 0 } });
    expect(rig.cinematicWeight).toBe(0);
    expect(rig.pose.x).toBeCloseTo(0, 6);
    expect(rig.pose.zoom).toBeCloseTo(CAM.zoom, 6);
  });

  it('blends a transition override by its weight (zoom geometrically)', () => {
    const cam = ortho();
    const rig = createCameraRig(cam);
    rig.snap(0, 0);
    const pose = { x: 10, y: 0, z: -10, dist: CAM.dist, pitch: CAM.pitch, yaw: CAM.yaw, zoom: CAM.zoom * 4 };
    rig.update(1 / 60, { target: { x: 0, z: 0 }, override: { pose, weight: 1 } });
    expect(rig.pose.x).toBeCloseTo(10, 9);
    expect(rig.pose.zoom).toBeCloseTo(CAM.zoom * 4, 9);
    rig.update(1 / 60, { target: { x: 0, z: 0 }, override: { pose, weight: 0.5 } });
    expect(rig.pose.x).toBeCloseTo(5, 6);
    expect(rig.pose.zoom).toBeCloseTo(CAM.zoom * 2, 9);
    expect(rig.pose.pitch).toBe(CAM.pitch);
    rig.update(1 / 60, { target: { x: 0, z: 0 }, override: { pose, weight: 0 } });
    expect(rig.pose.x).toBeCloseTo(0, 6);
    const m = mixPose({ x: 0, y: 0, z: 0, zoom: 1 }, { x: 2, y: 0, z: 2, zoom: 9 }, 0.5);
    expect(m.zoom).toBeCloseTo(3, 12);
    expect(m.pitch).toBe(CAM.pitch);
  });

  it('snaps to a new room at once and drops a cinematic still easing out', () => {
    const rig = createCameraRig(ortho());
    rig.snap(0, 0);
    rig.cinematic({ point: { x: 3, z: 3 } });
    for (let i = 0; i < 30; i++) rig.update(1 / 60, { target: { x: 0, z: 0 } });
    expect(rig.cinematicWeight).toBeGreaterThan(0);
    rig.snap(5, 5);
    expect(rig.cinematicWeight).toBe(0);
    rig.update(1 / 60, { target: { x: 5, z: 5 } });
    expect(rig.look.x).toBeCloseTo(5, 9);
    expect(rig.look.z).toBeCloseTo(5, 9);
  });
});
