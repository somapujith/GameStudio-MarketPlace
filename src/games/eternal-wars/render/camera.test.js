import { describe, expect, it } from 'vitest';
import { CAM, boundsOf, clampLook, createCameraRig, dampFactor, distFor, groundExtents, leanFor, lookRange, posePosition, shakeOffset } from './camera.js';

const DEG = Math.PI / 180;
const fakeCamera = () => ({
  aspect: 16 / 9,
  fov: CAM.fov,
  position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } },
  lookedAt: null,
  lookAt(x, y, z) { this.lookedAt = { x, y, z }; },
  updateProjectionMatrix() {},
});

describe('camera pose', () => {
  it('sits 24 m from the look point, pitched 52 degrees down, no yaw (looking toward -z)', () => {
    const p = posePosition({ x: 2, y: 0, z: -1, dist: 24, pitch: 52 * DEG, yaw: 0 });
    expect(Math.hypot(p.x - 2, p.y, p.z + 1)).toBeCloseTo(24, 6);
    expect(p.x).toBeCloseTo(2, 6);
    expect(Math.atan2(p.y, p.z + 1) / DEG).toBeCloseTo(52, 6);
    expect(p.z).toBeGreaterThan(-1); // the camera is on the +z side: the far wall (-z) is the top of the screen
  });

  it('uses the slice-1 numbers', () => {
    expect(CAM.fov).toBe(32);
    expect(CAM.pitch / DEG).toBeCloseTo(52, 6);
    expect(CAM.dist).toBe(24);
    expect(CAM.damping).toBeCloseTo(0.15, 6);
    expect(CAM.leanMax).toBeCloseTo(1.5, 6);
  });
});

describe('screen shape', () => {
  it('keeps 24 m on landscape and 4:3 screens, pulls back on a portrait phone so ~13 m of width shows', () => {
    expect(distFor(16 / 9)).toBe(24);
    expect(distFor(4 / 3)).toBe(24);
    const d = distFor(430 / 900);
    expect(d).toBeGreaterThan(24);
    expect(groundExtents({ dist: d, aspect: 430 / 900 }).half).toBeCloseTo(CAM.minHalfWidth, 6);
  });
});

describe('ground extents', () => {
  it('reaches farther up the screen than down, and is wider on a wider screen', () => {
    const e = groundExtents({ aspect: 16 / 9 });
    expect(e.far).toBeGreaterThan(e.near);
    expect(e.far).toBeCloseTo(11.25, 1);
    expect(e.near).toBeCloseTo(7.14, 1);
    expect(groundExtents({ aspect: 2 }).half).toBeGreaterThan(e.half);
  });
});

describe('clamping to the room', () => {
  const room = boundsOf([{ x: -12, z: -9 }, { x: 12, z: -9 }, { x: 12, z: 9 }, { x: -12, z: 9 }]);
  const ext = groundExtents({ aspect: 16 / 9 });

  it('keeps the look point inside the range a room allows', () => {
    const r = lookRange(room, ext);
    const out = clampLook(50, -50, r);
    expect(out.x).toBeCloseTo(r.maxX, 6);
    expect(out.z).toBeCloseTo(r.minZ, 6);
    const mid = clampLook(0, 0, r);
    expect(mid.x).toBe(0);
    expect(mid.z).toBe(0);
  });

  it('shows at most the margins beyond the floor at the near and far ends', () => {
    const r = lookRange(room, ext);
    expect(r.maxZ + ext.near).toBeCloseTo(room.maxZ + CAM.marginNear, 6);
    expect(r.minZ - ext.far).toBeCloseTo(room.minZ - CAM.marginFar, 6);
  });

  it('holds still on an axis where the whole room fits in view', () => {
    const narrow = boundsOf([{ x: -4, z: -3 }, { x: 4, z: 3 }]);
    const r = lookRange(narrow, ext);
    expect(r.minX).toBe(r.maxX);
    expect(r.minX).toBeCloseTo(0, 6);
    expect(r.minZ).toBe(r.maxZ);
  });

  it('follows freely without bounds', () => {
    expect(clampLook(99, -99, null)).toEqual({ x: 99, z: -99 });
  });
});

describe('look-ahead', () => {
  it('leans the full 1.5 m toward a live aim', () => {
    const l = leanFor({ aimX: 0, aimZ: -1, aiming: true });
    expect(l.x).toBeCloseTo(0, 6);
    expect(l.z).toBeCloseTo(-1.5, 6);
  });
  it('leans half as far along the move direction without an aim, nothing when idle', () => {
    const l = leanFor({ moveX: 1, moveZ: 0 });
    expect(Math.hypot(l.x, l.z)).toBeCloseTo(0.75, 6);
    expect(leanFor({})).toEqual({ x: 0, z: 0 });
  });
  it('never leans more than 1.5 m', () => {
    const l = leanFor({ aimX: 3, aimZ: 4, aiming: true });
    expect(Math.hypot(l.x, l.z)).toBeCloseTo(1.5, 6);
  });
});

describe('damping and shake', () => {
  it('covers ~63% of the way in one time constant, whatever the frame rate', () => {
    let a = 0;
    for (let i = 0; i < 15; i++) a += (1 - a) * dampFactor(0.01, 0.15);
    let b = 0;
    for (let i = 0; i < 3; i++) b += (1 - b) * dampFactor(0.05, 0.15);
    expect(a).toBeCloseTo(1 - Math.exp(-1), 3);
    expect(b).toBeCloseTo(a, 6);
  });
  it('shakes with the sim, not with reduced motion', () => {
    const on = shakeOffset(1, 0.37, false);
    expect(Math.hypot(on.x, on.y)).toBeGreaterThan(0);
    const off = shakeOffset(1, 0.37, true);
    expect(off.x).toBe(0);
    expect(off.y).toBe(0);
    expect(Math.abs(shakeOffset(0, 1).x)).toBe(0);
  });
});

describe('the rig', () => {
  it('follows the prince with damping, inside the room', () => {
    const cam = fakeCamera();
    const rig = createCameraRig(cam);
    const room = { minX: -12, maxX: 12, minZ: -9, maxZ: 9 };
    rig.snap(0, 0, room);
    rig.update(0.15, { target: { x: 0, z: -6 }, bounds: room });
    const r = lookRange(room, groundExtents({ aspect: cam.aspect }));
    expect(rig.look.z).toBeLessThan(0);
    expect(rig.look.z).toBeGreaterThan(Math.max(-6, r.minZ) - 1e-6);
    for (let i = 0; i < 200; i++) rig.update(1 / 60, { target: { x: 0, z: -60 }, bounds: room });
    expect(rig.look.z).toBeCloseTo(r.minZ, 3);
    expect(cam.lookedAt.z).toBeCloseTo(r.minZ, 3);
  });

  it('pushes in on a cinematic target and comes back', () => {
    const cam = fakeCamera();
    const rig = createCameraRig(cam);
    rig.snap(0, 0, null);
    rig.cinematic({ point: { x: 3, z: -4 }, zoom: 2 });
    for (let i = 0; i < 120; i++) rig.update(1 / 60, { target: { x: 0, z: 0 } });
    expect(rig.pose.x).toBeCloseTo(3, 3);
    expect(rig.pose.dist).toBeCloseTo(12, 3);
    rig.cinematic(null);
    for (let i = 0; i < 120; i++) rig.update(1 / 60, { target: { x: 0, z: 0 } });
    expect(rig.pose.x).toBeCloseTo(0, 3);
    expect(rig.pose.dist).toBeCloseTo(24, 3);
  });

  it('blends a transition override by its weight', () => {
    const cam = fakeCamera();
    const rig = createCameraRig(cam);
    rig.snap(0, 0, null);
    const pose = { x: 10, y: 2, z: -10, dist: 4, pitch: 0.2, yaw: 0, fov: 40 };
    rig.update(1 / 60, { target: { x: 0, z: 0 }, override: { pose, weight: 1 } });
    expect(rig.pose.x).toBeCloseTo(10, 6);
    expect(rig.pose.dist).toBeCloseTo(4, 6);
    rig.update(1 / 60, { target: { x: 0, z: 0 }, override: { pose, weight: 0.5 } });
    expect(rig.pose.dist).toBeCloseTo(14, 6);
  });
});
