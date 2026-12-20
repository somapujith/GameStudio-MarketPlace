import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CAM, clampLook, createCameraRig, groundExtents, keepInView, lookRange, toView, viewBoundsOf } from './camera.js';

// The prince must never leave the safe part of the screen: feet at most keepNear of the half-height below the centre (above the HUD band),
// head under the top edge, and keepSide of the half-width from the centre. Checked through a real orthographic camera, in the two room
// shapes of slice 1: the combat octagon (a diamond on screen) and the hall's bigger octagon, at their corners and edges.
const octagon = (w, d, cut) => {
  const x = w / 2;
  const z = d / 2;
  return [
    { x: -x + cut, z: -z }, { x: x - cut, z: -z }, { x, z: -z + cut }, { x, z: z - cut },
    { x: x - cut, z }, { x: -x + cut, z }, { x: -x, z: z - cut }, { x: -x, z: -z + cut },
  ];
};
const ROOMS = { combat: octagon(24, 18, 4), hall: octagon(30, 22, 5), square: [{ x: -12, z: -9 }, { x: 12, z: -9 }, { x: 12, z: 9 }, { x: -12, z: 9 }] };
const EPS = 1e-6;

/** Every vertex and edge midpoint of a floor, pulled `inset` m toward the centre (where the prince can stand). */
function standingSpots(floor, inset = 0.6) {
  const out = [];
  const cx = floor.reduce((s, p) => s + p.x, 0) / floor.length;
  const cz = floor.reduce((s, p) => s + p.z, 0) / floor.length;
  const pull = (p) => {
    const l = Math.hypot(cx - p.x, cz - p.z) || 1;
    return { x: p.x + ((cx - p.x) / l) * inset, z: p.z + ((cz - p.z) / l) * inset };
  };
  floor.forEach((p, i) => {
    const q = floor[(i + 1) % floor.length];
    out.push(pull(p), pull({ x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 }));
  });
  return out;
}

/** Follow the prince standing at (x, z) for 3 s (aiming up the screen, the worst case for the near edge); his feet and head in NDC. */
function settle(floor, at, { aspect = 16 / 9, zoom = CAM.zoom, aim = { aimX: -Math.SQRT1_2, aimZ: -Math.SQRT1_2, aiming: true } } = {}) {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, CAM.near, CAM.far);
  const rig = createCameraRig(cam);
  const bounds = viewBoundsOf(floor);
  rig.setZoom(zoom);
  rig.snap(0, 0, bounds, aspect);
  for (let i = 0; i < 180; i++) rig.update(1 / 60, { target: at, aim, bounds, aspect });
  cam.updateMatrixWorld();
  const feet = new THREE.Vector3(at.x, 0, at.z).project(cam);
  const head = new THREE.Vector3(at.x, 2.0, at.z).project(cam);
  return { feet, head, rig };
}

describe('keepInView (pure, view space)', () => {
  const ext = groundExtents({ aspect: 16 / 9 });
  it('pulls the look point so the target sits no lower than keepNear and no higher than keepFar', () => {
    const t = { u: 0, v: -10 };
    const look = { u: 0, v: 5 };
    keepInView(t, ext, CAM, look);
    expect(look.v - t.v).toBeCloseTo(ext.near * CAM.keepNear, 9);
    const t2 = { u: 0, v: 20 };
    const look2 = { u: 0, v: 0 };
    keepInView(t2, ext, CAM, look2);
    expect(t2.v - look2.v).toBeCloseTo(ext.far * CAM.keepFar, 9);
  });
  it('keeps him away from the side edges and leaves a well-framed look point alone', () => {
    const look = { u: 30, v: 0 };
    keepInView({ u: 0, v: 0 }, ext, CAM, look);
    expect(look.u).toBeCloseTo(ext.half * CAM.keepSide, 9);
    const ok = { u: 0.5, v: -0.5 };
    keepInView({ u: 0, v: 0 }, ext, CAM, ok);
    expect(ok).toEqual({ u: 0.5, v: -0.5 });
  });
  it('wins over the room clamp', () => {
    const range = lookRange(viewBoundsOf(ROOMS.combat), ext, CAM);
    const t = toView(5.5, 8.4); // near the near corner
    const look = clampLook(t.u, t.v + 30, range); // a lean far up the screen, then the room clamp
    keepInView(t, ext, CAM, look);
    expect(look.v - t.v).toBeLessThanOrEqual(ext.near * CAM.keepNear + EPS);
  });
});

describe('the rig keeps the prince on screen, through the camera', () => {
  for (const [name, floor] of Object.entries(ROOMS)) {
    const zoom = name === 'hall' ? 0.8 : CAM.zoom;
    for (const aspect of [16 / 9, 21 / 9, 4 / 3]) {
      it(`${name} room, aspect ${aspect.toFixed(2)}: at every corner and edge, above the HUD, below the top, off the sides`, () => {
        for (const at of standingSpots(floor)) {
          const { feet, head } = settle(floor, at, { aspect, zoom });
          expect(feet.y).toBeGreaterThanOrEqual(-CAM.keepNear - EPS); // the bottom (1 - keepNear) / 2 of the screen is the HUD's
          expect(head.y).toBeLessThanOrEqual(1);
          expect(Math.abs(feet.x)).toBeLessThanOrEqual(CAM.keepSide + EPS);
        }
      });
    }
  }

  it('at the far and near corners of the combat room: the far corner sits high, the near one low, both in view', () => {
    const far = settle(ROOMS.combat, { x: -11.4, z: -4.6 });
    const near = settle(ROOMS.combat, { x: 11.4, z: 4.6 });
    expect(far.feet.y).toBeGreaterThan(near.feet.y);
    expect(near.feet.y).toBeCloseTo(-CAM.keepNear, 3); // held at the safe line, the room clamp would have let him sink lower
  });

  it('a prince 2 m tall is about a tenth of the screen height at the room zoom', () => {
    const { feet, head } = settle(ROOMS.combat, { x: 0, z: 0 });
    const share = (head.y - feet.y) / 2;
    expect(share).toBeGreaterThan(0.09);
    expect(share).toBeLessThan(0.13);
  });

  it('keeps him in view while a mid-dash jump outruns the damping', () => {
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, CAM.near, CAM.far);
    const rig = createCameraRig(cam);
    const bounds = viewBoundsOf(ROOMS.hall);
    rig.setZoom(0.8);
    rig.snap(-12, -4, bounds);
    rig.update(1 / 60, { target: { x: -12, z: -4 }, bounds });
    // one frame later he is on the other side of the hall (a teleport is the extreme of a dash)
    rig.update(1 / 60, { target: { x: 12, z: 4 }, bounds });
    cam.updateMatrixWorld();
    const p = new THREE.Vector3(12, 0, 4).project(cam);
    expect(Math.abs(p.x)).toBeLessThanOrEqual(CAM.keepSide + EPS);
    expect(p.y).toBeGreaterThanOrEqual(-CAM.keepNear - EPS);
  });
});
