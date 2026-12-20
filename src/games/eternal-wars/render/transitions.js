// Camera moves for the scene transitions (WORLD agent), ARCHITECTURE.md "Transitions": the lead's ctx.transition emits
// `transition {kind, phase: 'out'|'in', duration}`; the UI draws the painted fade on top, the view animates the camera and the scene exposure:
//   descent    out: the camera dives forward into the hall's gate as the scene darkens; in: it rises out of a gem-lit cavern in Paataala
//   rebirth    out: a slow push in on the fallen prince, darkening; in: a slow lift from the pool of rebirth
//   chamber    out: a quick push through the door; in: a short pull back from the entry
//   slice-end  out: a pull up and away into the dark; in: as rebirth
// Pure (no three): transitionPose() -> { pose, weight, exposure } and the rig blends `pose` over the gameplay pose by `weight`.
import { CAM, clamp, smooth01 } from './camera.js';

const DEG = Math.PI / 180;
export const easeIn = (t) => clamp(t, 0, 1) ** 3;
export const easeOut = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;
export const easeInOut = (t) => smooth01(t);
/** 0 before a, 1 after b, smooth between. */
export const ramp = (t, a, b) => smooth01((t - a) / Math.max(1e-6, b - a));

const P = (x, y, z, dist, pitchDeg, fov = CAM.fov) => ({ x, y, z, dist, pitch: pitchDeg * DEG, yaw: 0, fov });

/**
 * kind, phase ('out' | 'in'), t (0..1 progress of the phase), game (the gameplay pose now), anchors { gate, door, pool, entry, player } ({x, z} each,
 * any may be missing). Returns { pose, weight (0..1 toward `pose`), exposure (0..1) }.
 */
export function transitionPose(kind, phase, t, game, anchors = {}) {
  const at = (a, fb = game) => (a ? a : { x: fb.x, z: fb.z });
  const player = at(anchors.player);
  if (phase === 'out') {
    switch (kind) {
      case 'descent': {
        const g = at(anchors.gate || anchors.door, player);
        return { pose: P(g.x, 2.0, g.z + 0.6, 3.2, 8, 44), weight: easeIn(t), exposure: 1 - ramp(t, 0.45, 0.95) };
      }
      case 'rebirth':
        return { pose: P(player.x, 0.8, player.z, 15, 62), weight: easeInOut(t), exposure: 1 - ramp(t, 0.25, 0.95) };
      case 'chamber': {
        const d = at(anchors.door, player);
        return { pose: P(d.x, 1.2, d.z + 0.5, 11, 42), weight: easeIn(t), exposure: 1 - ramp(t, 0.3, 1) * 0.7 };
      }
      case 'slice-end':
        return { pose: P(game.x, 0, game.z - 2, 34, 64), weight: easeInOut(t), exposure: 1 - ramp(t, 0.2, 0.95) };
      default:
        return { pose: game, weight: 0, exposure: 1 - ramp(t, 0.3, 1) };
    }
  }
  // phase 'in': start at the pose, blend back to the game
  switch (kind) {
    case 'descent': {
      const e = at(anchors.entry, player);
      return { pose: P(e.x, 15, e.z - 7, 11, -38, 40), weight: 1 - easeInOut(t), exposure: ramp(t, 0, 0.45) };
    }
    case 'rebirth':
    case 'slice-end': {
      const p = at(anchors.pool || anchors.entry, player);
      return { pose: P(p.x, 0.3, p.z, 6.5, 76), weight: 1 - easeInOut(t), exposure: ramp(t, 0, 0.4) };
    }
    case 'chamber': {
      const e = at(anchors.entry, player);
      return { pose: P(e.x, 0.6, e.z - 3, 15, 46), weight: 1 - easeOut(t), exposure: 0.3 + 0.7 * ramp(t, 0, 0.6) };
    }
    default:
      return { pose: game, weight: 0, exposure: ramp(t, 0, 0.6) };
  }
}
