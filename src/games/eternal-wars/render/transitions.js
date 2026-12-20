// Camera moves for the scene transitions (WORLD agent), ARCHITECTURE.md "Transitions": the lead's ctx.transition emits
// `transition {kind, phase: 'out'|'in', duration}`; the UI draws the painted fade on top, the view animates the camera and the scene exposure.
// The view is the fixed isometric one (camera.js): a transition only PANS and ZOOMS, the angle never changes (every pose carries
// CAM.pitch / CAM.yaw / CAM.dist). Zooms are multiples of the room zoom (game.zoom):
//   descent    out: a push toward the hall's gate (x1.9) as the scene darkens
//              in:  starts ~10 m up-screen of the entry, pulled out (x0.6), and settles onto it (a crane-down read under the realm card)
//   rebirth    out: a slow push in on the fallen prince (x1.25), darkening;  in: settles out of a close look at the pool of rebirth (x1.35)
//   chamber    out: a quick push toward the door (x1.15);                     in: a short settle from x1.15 on the entry
//   slice-end  out: a pull back and away (x0.7) into the dark;               in: as rebirth
// Pure (no three): transitionPose() -> { pose, weight, exposure } and the rig blends `pose` over the gameplay pose by `weight`
// (zoom blends geometrically, so a push reads even).
import { CAM, clamp, smooth01 } from './camera.js';
import { VIEW_FWD } from '../game/config.js';

export const easeIn = (t) => clamp(t, 0, 1) ** 3;
export const easeOut = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;
export const easeInOut = (t) => smooth01(t);
/** 0 before a, 1 after b, smooth between. */
export const ramp = (t, a, b) => smooth01((t - a) / Math.max(1e-6, b - a));

/** The zoom multiples and offsets of each move (x the room zoom). */
export const TRANSITION = Object.freeze({
  descentOut: 1.9,
  descentIn: 0.6,
  descentRise: 10, // m up-screen of the entry where the descent's arrival starts
  rebirthOut: 1.25,
  rebirthIn: 1.35,
  chamberOut: 1.15,
  chamberIn: 1.15,
  sliceOut: 0.7,
});

/** A pose of the fixed view: a look point on the floor and a zoom. */
export const viewPose = (x, z, zoom) => ({ x, y: 0, z, dist: CAM.dist, pitch: CAM.pitch, yaw: CAM.yaw, zoom });

/**
 * kind, phase ('out' | 'in'), t (0..1 progress of the phase), game (the gameplay pose now: { x, z, zoom (the room zoom) }),
 * anchors { gate, door, pool, entry, player } ({x, z} each, any may be missing). Returns { pose, weight (0..1 toward `pose`), exposure (0..1) }.
 */
export function transitionPose(kind, phase, t, game, anchors = {}) {
  const at = (a, fb = game) => (a ? a : { x: fb.x, z: fb.z });
  const z0 = game.zoom ?? CAM.zoom;
  const player = at(anchors.player);
  if (phase === 'out') {
    switch (kind) {
      case 'descent': {
        const g = at(anchors.gate || anchors.door, player);
        return { pose: viewPose(g.x, g.z, z0 * TRANSITION.descentOut), weight: easeIn(t), exposure: 1 - ramp(t, 0.45, 0.95) };
      }
      case 'rebirth':
        return { pose: viewPose(player.x, player.z, z0 * TRANSITION.rebirthOut), weight: easeInOut(t), exposure: 1 - ramp(t, 0.25, 0.95) };
      case 'chamber': {
        const d = at(anchors.door, player);
        return { pose: viewPose(d.x, d.z, z0 * TRANSITION.chamberOut), weight: easeIn(t), exposure: 1 - ramp(t, 0.3, 1) * 0.7 };
      }
      case 'slice-end':
        return { pose: viewPose(game.x, game.z, z0 * TRANSITION.sliceOut), weight: easeInOut(t), exposure: 1 - ramp(t, 0.2, 0.95) };
      default:
        return { pose: viewPose(game.x, game.z, z0), weight: 0, exposure: 1 - ramp(t, 0.3, 1) };
    }
  }
  // phase 'in': start at the pose, blend back to the game
  switch (kind) {
    case 'descent': {
      const e = at(anchors.entry, player);
      const up = TRANSITION.descentRise;
      return {
        pose: viewPose(e.x + VIEW_FWD.x * up, e.z + VIEW_FWD.z * up, z0 * TRANSITION.descentIn),
        weight: 1 - easeInOut(t),
        exposure: ramp(t, 0, 0.35),
      };
    }
    case 'rebirth':
    case 'slice-end': {
      const p = at(anchors.pool || anchors.entry, player);
      return { pose: viewPose(p.x, p.z, z0 * TRANSITION.rebirthIn), weight: 1 - easeInOut(t), exposure: ramp(t, 0, 0.4) };
    }
    case 'chamber': {
      const e = at(anchors.entry, player);
      return { pose: viewPose(e.x, e.z, z0 * TRANSITION.chamberIn), weight: 1 - easeOut(t), exposure: 0.3 + 0.7 * ramp(t, 0, 0.6) };
    }
    default:
      return { pose: viewPose(game.x, game.z, z0), weight: 0, exposure: ramp(t, 0, 0.6) };
  }
}
