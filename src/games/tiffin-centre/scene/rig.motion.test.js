// The first-person head (scene/rig.js + camera.js) must move the same at any frame rate, never change speed in a jump (the hand-over from the
// turn round to the back counter used to jump from 5.6 to 12 rad/s) and answer a drag at once.
import { describe, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import { createCameraRig } from './rig.js';
import { BOB_Y, TURN_ACCEL, TURN_SPEED, stepHead, walkBob } from './camera.js';

const mk = () => {
  const cam = new PerspectiveCamera(60, 1.6, 0.05, 160);
  const rig = createCameraRig(cam);
  rig.setAspect(1.6, 800, 500);
  rig.setBody(0, 0);
  return rig;
};
const rnd = (seed) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

/** Turn round to a point behind the cook (the prep counter), hold, let go: [[t, yaw], ...] and the worst speed / change of speed. */
function turnRound(dtOf) {
  const rig = mk();
  for (let i = 0; i < 60; i++) rig.update(1 / 60, i / 60); // settle at rest
  let t = 0;
  const tr = [];
  let prev = rig.getLook().yaw;
  let prevV = 0;
  let prevDt = 0;
  let vMax = 0;
  let aMax = 0;
  let released = false;
  rig.setPinned({ x: 0.3, y: 1.0, z: 1.2 });
  while (t < 3) {
    if (!released && t >= 1.5) {
      released = true;
      rig.setPinned(null);
      rig.recentre();
    }
    const dt = dtOf();
    t += dt;
    rig.update(dt, t);
    const y = rig.getLook().yaw;
    const v = (y - prev) / dt;
    vMax = Math.max(vMax, Math.abs(v));
    if (tr.length) aMax = Math.max(aMax, Math.abs(v - prevV) / ((dt + prevDt) / 2)); // the mean speeds of two frames are (dt + prevDt) / 2 apart
    prevV = v;
    prevDt = dt;
    prev = y;
    tr.push([t, y]);
  }
  return { tr, vMax, aMax };
}
const at = (tr, t) => {
  for (let i = 1; i < tr.length; i++) if (tr[i][0] >= t) return tr[i - 1][1] + ((tr[i][1] - tr[i - 1][1]) * (t - tr[i - 1][0])) / (tr[i][0] - tr[i - 1][0]);
  return tr[tr.length - 1][1];
};

describe('first-person head motion', () => {
  it('turns round to the back counter and back with its speed capped and ramped, the same at 30, 144 fps and random frames', () => {
    const r = rnd(5);
    const runs = { 30: turnRound(() => 1 / 30), 144: turnRound(() => 1 / 144), random: turnRound(() => 0.006 + 0.044 * r()) };
    for (const [k, run] of Object.entries(runs)) {
      expect(run.vMax, k).toBeLessThan(TURN_SPEED * 1.03);
      // the speed changes at most TURN_ACCEL (a finite-difference estimate across a capped step can read a little over)
      expect(run.aMax, k).toBeLessThan(TURN_ACCEL * 1.6);
      expect(Math.max(...run.tr.map((x) => x[1]))).toBeGreaterThan(2.5); // it did go round
      expect(Math.abs(run.tr[run.tr.length - 1][1])).toBeLessThan(0.02); // and came back
    }
    for (const k of ['30', 'random']) {
      let worst = 0;
      for (const [t, y] of runs[k].tr) worst = Math.max(worst, Math.abs(y - at(runs[144].tr, t)));
      expect(worst, k).toBeLessThan(0.06); // radians, during a swing at up to 5.6 rad/s
    }
  });

  it('follows a drag almost at once, the same at 30 and 144 fps', () => {
    for (const fps of [30, 144]) {
      const rig = mk();
      let t = 0;
      for (let i = 0; i < fps; i++) rig.update(1 / fps, (t += 1 / fps));
      const y0 = rig.getLook().yaw;
      rig.lookBy(0.3, 0);
      const got = [];
      for (let i = 0; i < fps * 0.1; i++) {
        rig.update(1 / fps, (t += 1 / fps));
        got.push(rig.getLook().yaw - y0);
      }
      expect(got[got.length - 1], `${fps} fps`).toBeGreaterThan(0.3 * 0.93); // 0.1 s after the drag
      expect(got[0], `${fps} fps`).toBeGreaterThan(0.3 * (1 - Math.exp(-30 / fps)) * 0.9); // and visibly on the next frame
    }
  });

  it('stepHead: exact critically damped spring when nothing is capped (no overshoot, frame-rate independent)', () => {
    const run = (dt) => {
      const s = { x: 0, v: 0 };
      const out = [];
      for (let t = 0; t < 1; t += dt) out.push([t + dt, stepHead(s, 0.3, 14, dt, 99, 1e9).x]);
      return out;
    };
    const a = run(1 / 30);
    const b = run(1 / 144);
    for (const [t, x] of a) {
      expect(x).toBeLessThanOrEqual(0.3 + 1e-9);
      expect(Math.abs(x - 0.3 * (1 - (1 + 14 * t) * Math.exp(-14 * t)))).toBeLessThan(1e-9);
    }
    expect(Math.abs(at(a, 0.5) - at(b, 0.5))).toBeLessThan(1e-3);
  });

  it('the walking bob is a smooth wave (no cusp at the top of a step)', () => {
    let worst = 0;
    const h = 0.01;
    for (let p = 0; p < Math.PI * 2; p += h) {
      const y0 = walkBob(p - h, 1, 0, false).y;
      const y1 = walkBob(p, 1, 0, false).y;
      const y2 = walkBob(p + h, 1, 0, false).y;
      worst = Math.max(worst, Math.abs(y2 - 2 * y1 + y0) / (h * h)); // curvature
    }
    // cos(2p) * BOB_Y / 2 has |y''| <= 2 BOB_Y; the old |sin| cusp read as ~BOB_Y / h
    expect(worst).toBeLessThan(2 * BOB_Y * 1.01);
  });
});
