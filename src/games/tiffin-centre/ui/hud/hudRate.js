// How often the HUD's per-frame work (the frame bus: bubbles, edge arrows, rings, cooking bars) may run, from the quality tier's `hudHz` knob
// (docs/people/PLAN.md: perf-floor owns the table in scene/quality.js and gives each stream its knobs; cpu-floor consumes this one). A tier without the
// knob, or with 0, runs the bus every frame (the behaviour before the knob).
import { QUALITY } from '../../scene/quality.js';

/** Milliseconds the frame bus waits between two runs for the scene's current tier (0 = every frame). Never throws. */
export function hudIntervalMs(scene, table = QUALITY) {
  let tier = null;
  try {
    tier = scene?.getQuality?.() ?? null;
  } catch {
    tier = null;
  }
  const hz = tier && table[tier] ? Number(table[tier].hudHz) : 0;
  return Number.isFinite(hz) && hz > 0 ? 1000 / hz : 0;
}
