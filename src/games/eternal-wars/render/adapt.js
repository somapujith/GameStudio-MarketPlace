// The shared frame governor for Eternal Wars (WORLD agent), wired the way Autowala and Tiffin do it (platform/gfx): which GPU is this, which
// tier and render scale to start on (the player's choice, then what this machine held last time, then the GPU class), and the governor that keeps
// the frame rate from then on (60 fps aimed for, a 30 fps FLOOR protected first: the hard requirement on any PC). The game loop feeds it
// (Game.js passes view.governor and view.gpuTimer to createLoop).
import { classifyGpu, createAdaptiveQuality, createGpuTimer, watchDeviceHints } from '@/platform/gfx';
import { CALL_BUDGET, SCALE_MIN, TIERS, TIER_COST, mapTierCap } from './quality.js';

export const GFX_GAME_KEY = 'eternal-wars';

export function setupGovernor({ gl, view, pref = 'auto', storage, onScale, onTier }) {
  const raw = classifyGpu({ gl });
  const gpu = { ...raw, tierCap: mapTierCap(raw.tierCap, TIERS) };
  const aq = createAdaptiveQuality({
    game: GFX_GAME_KEY,
    tiers: TIERS,
    pref,
    viewport: view,
    gpu,
    storage,
    targetFps: 60,
    governor: { minRefreshHz: 55, floorFps: 30 },
    scaleMin: (t) => SCALE_MIN[t] ?? 0.6,
    tierCost: TIER_COST,
    callBudgets: CALL_BUDGET,
    onScale: (s, info) => onScale?.(s, info),
    onTier: (t, info) => onTier?.(t, info),
  });
  let timer = null;
  try {
    timer = createGpuTimer(gl, { disjointMs: 500 });
  } catch {
    timer = null;
  }
  let unwatch = null;
  try {
    unwatch = watchDeviceHints(aq.governor);
  } catch {
    unwatch = null;
  }
  return {
    aq,
    gpu,
    governor: aq.governor,
    timer,
    dispose() {
      try {
        unwatch?.();
        timer?.dispose?.();
      } catch {
        /* the context is gone */
      }
    },
  };
}
