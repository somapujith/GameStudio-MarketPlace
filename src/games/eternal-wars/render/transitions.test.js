import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { TRANSITION, transitionPose } from './transitions.js';
import { CAM, createCameraRig, toView } from './camera.js';
import { VIEW_FWD } from '../game/config.js';

const KINDS = ['descent', 'rebirth', 'chamber', 'slice-end'];
const game = { x: 1, z: -2, zoom: 0.85 };
const anchors = { gate: { x: -7, z: -10.4 }, door: { x: 4, z: -9 }, entry: { x: 0, z: 7 }, pool: { x: 0, z: 6.5 }, player: { x: 2, z: 3 } };

describe('transitions: pan and zoom only', () => {
  it('starts every out-phase on the game pose at full light and ends every in-phase there', () => {
    for (const kind of KINDS) {
      const o = transitionPose(kind, 'out', 0, game, anchors);
      expect(o.weight).toBeCloseTo(0, 9);
      expect(o.exposure).toBeCloseTo(1, 9);
      const i = transitionPose(kind, 'in', 1, game, anchors);
      expect(i.weight).toBeCloseTo(0, 9);
      expect(i.exposure).toBeCloseTo(1, 9);
    }
  });

  it('never changes the angle or the distance: every pose carries CAM.pitch / CAM.yaw / CAM.dist', () => {
    for (const kind of [...KINDS, 'other']) {
      for (const phase of ['out', 'in']) {
        for (const t of [0, 0.3, 0.7, 1]) {
          const { pose, weight, exposure } = transitionPose(kind, phase, t, game, anchors);
          expect(pose.pitch).toBe(CAM.pitch);
          expect(pose.yaw).toBe(CAM.yaw);
          expect(pose.dist).toBe(CAM.dist);
          expect(pose.y).toBe(0);
          expect(weight).toBeGreaterThanOrEqual(0);
          expect(weight).toBeLessThanOrEqual(1);
          expect(exposure).toBeGreaterThanOrEqual(0);
          expect(exposure).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('descent: pushes toward the gate (x1.9) into the dark, then settles from 10 m up-screen of the entry at x0.6', () => {
    const o = transitionPose('descent', 'out', 1, game, anchors);
    expect(o.weight).toBeCloseTo(1, 9);
    expect(o.exposure).toBeCloseTo(0, 9);
    expect(o.pose).toMatchObject({ x: -7, z: -10.4 });
    expect(o.pose.zoom).toBeCloseTo(game.zoom * 1.9, 9);
    const i = transitionPose('descent', 'in', 0, game, anchors);
    expect(i.weight).toBeCloseTo(1, 9);
    expect(i.exposure).toBeCloseTo(0, 9);
    expect(i.pose.zoom).toBeCloseTo(game.zoom * 0.6, 9);
    const up = toView(i.pose.x, i.pose.z);
    const entry = toView(0, 7);
    expect(up.v - entry.v).toBeCloseTo(TRANSITION.descentRise, 9); // straight up the screen
    expect(up.u - entry.u).toBeCloseTo(0, 9);
    expect(i.pose.x).toBeCloseTo(VIEW_FWD.x * 10, 9);
    // half-way the camera is still visibly above the entry and pulled out, and the light is up
    const mid = transitionPose('descent', 'in', 0.5, game, anchors);
    expect(mid.weight).toBeGreaterThan(0.3);
    expect(mid.exposure).toBe(1);
  });

  it('rebirth: pushes in on the fallen prince (x1.25), then settles out of the pool (x1.35); slice-end pulls back (x0.7)', () => {
    const o = transitionPose('rebirth', 'out', 1, game, anchors);
    expect(o.pose).toMatchObject({ x: 2, z: 3 });
    expect(o.pose.zoom).toBeCloseTo(game.zoom * 1.25, 9);
    expect(o.exposure).toBeCloseTo(0, 9);
    for (const kind of ['rebirth', 'slice-end']) {
      const i = transitionPose(kind, 'in', 0, game, anchors);
      expect(i.pose).toMatchObject({ x: 0, z: 6.5 });
      expect(i.pose.zoom).toBeCloseTo(game.zoom * 1.35, 9);
      expect(i.weight).toBeCloseTo(1, 9);
    }
    const s = transitionPose('slice-end', 'out', 1, game, anchors);
    expect(s.pose).toMatchObject({ x: 1, z: -2 });
    expect(s.pose.zoom).toBeCloseTo(game.zoom * 0.7, 9);
  });

  it('chamber: a quick push toward the door (x1.15) and a short settle from x1.15 on the entry', () => {
    const o = transitionPose('chamber', 'out', 1, game, anchors);
    expect(o.pose).toMatchObject({ x: 4, z: -9 });
    expect(o.pose.zoom).toBeCloseTo(game.zoom * 1.15, 9);
    expect(o.exposure).toBeCloseTo(0.3, 9);
    const i = transitionPose('chamber', 'in', 0, game, anchors);
    expect(i.pose).toMatchObject({ x: 0, z: 7 });
    expect(i.pose.zoom).toBeCloseTo(game.zoom * 1.15, 9);
  });

  it('falls back to the game pose for missing anchors', () => {
    const o = transitionPose('descent', 'out', 1, game, {});
    expect(o.pose).toMatchObject({ x: 1, z: -2 });
    const i = transitionPose('chamber', 'in', 0, game, {});
    expect(i.pose).toMatchObject({ x: 1, z: -2 });
  });

  it('drives the rig: a full-weight descent pose zooms the orthographic camera, its view direction unchanged', () => {
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, CAM.near, CAM.far);
    const rig = createCameraRig(cam);
    rig.snap(0, 0);
    rig.update(1 / 60, { target: { x: 0, z: 0 } });
    const d0 = new THREE.Vector3();
    cam.getWorldDirection(d0);
    const r = transitionPose('descent', 'out', 1, { x: 0, z: 0, zoom: rig.zoom }, anchors);
    rig.update(1 / 60, { target: { x: 0, z: 0 }, override: { pose: r.pose, weight: r.weight } });
    expect(cam.zoom).toBeCloseTo(CAM.zoom * 1.9, 9);
    const d1 = new THREE.Vector3();
    cam.getWorldDirection(d1);
    expect(d1.angleTo(d0)).toBeLessThan(1e-9);
    cam.updateMatrixWorld();
    const g = new THREE.Vector3(-7, 0, -10.4).project(cam);
    expect(g.x).toBeCloseTo(0, 6);
    expect(g.y).toBeCloseTo(0, 6);
  });
});
