import { describe, expect, it } from 'vitest';
import { CAM, groundExtents, keepInView, lookRange, boundsOf, clampLook } from './camera.js';

describe('camera keep-in-view', () => {
  const ext = groundExtents({ dist: CAM.dist, pitch: CAM.pitch, fov: CAM.fov, aspect: 16 / 9 });
  const floor = [{ x: -12, z: -8.8 }, { x: 12, z: -8.8 }, { x: 12, z: 8.8 }, { x: -12, z: 8.8 }];
  it('keeps a prince standing at the near (bottom) edge of the room above the HUD band', () => {
    const range = lookRange(boundsOf(floor), ext, CAM);
    const target = { x: 0, z: 8.4 };
    const look = clampLook(target.x, target.z - 1.5, range); // leaning up-screen, then the room clamp
    keepInView(target, ext, CAM, look);
    expect(target.z - look.z).toBeLessThanOrEqual(ext.near * CAM.keepNear + 1e-9);
  });
  it('keeps him away from the side edges', () => {
    const look = { x: 20, z: 0 };
    keepInView({ x: 0, z: 0 }, ext, CAM, look);
    expect(Math.abs(look.x)).toBeLessThanOrEqual(ext.half * CAM.keepSide + 1e-9);
  });
  it('leaves an already well-framed look point alone', () => {
    const look = { x: 0.5, z: -0.5 };
    keepInView({ x: 0, z: 0 }, ext, CAM, look);
    expect(look).toEqual({ x: 0.5, z: -0.5 });
  });
});

describe('the rig keeps the prince on screen', () => {
  it('follows him to the near edge of the room, never leaving him under the HUD', async () => {
    const { createCameraRig } = await import('./camera.js');
    const cam = { aspect: 16 / 9, fov: 32, position: { set() {}, copy() {} }, lookAt() {}, updateProjectionMatrix() {}, up: { set() {} } };
    const rig = createCameraRig(cam);
    const room = { minX: -12, maxX: 12, minZ: -8.8, maxZ: 8.8 };
    rig.snap(0, 0, room);
    for (let i = 0; i < 240; i++) rig.update(1 / 60, { target: { x: 0, z: 8.4 }, aim: { aimX: 0, aimZ: -1, aiming: true }, bounds: room });
    const ext = groundExtents({ aspect: 16 / 9 });
    expect(8.4 - rig.look.z).toBeLessThanOrEqual(ext.near * CAM.keepNear + 1e-6);
  });
});
