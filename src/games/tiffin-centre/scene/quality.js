// Quality tiers, the frame-time sampler and the dynamic resolution scaler. Pure (no WebGL), unit-tested. The device probe and the tier
// choice live in capabilities.js; this file owns the tier tables and the runtime adaptation.
//
//   tier    post pipeline                                                shadows        real lights                 extras
//   min     none (direct render, no AA), render scale down to 0.5         none           none (baked-looking pools)  the 30 fps FLOOR (docs/people/perf-floor.md): lite's picture with
//                                                                                                                     fewer particles, the slowest env refresh, every per-stream knob
//                                                                                                                     at its cheapest; what Auto falls back to on a machine that cannot
//                                                                                                                     hold 30 fps anywhere else (software GL, a weak / throttled CPU)
//   lite    none (direct render, no AA unless free)                       none           none (baked-looking pools)  no clouds / shafts / reflections / birds, merged customers,
//                                                                                                                     128 px textures, no normal maps, pixel ratio 1, minimal traffic
//   low     none (direct render, native MSAA, ACES in the materials)      none           none (baked-looking pools)  cheap sky, no clouds / shafts / reflections
//   medium  HDR target + bloom (half res) + grade + vignette + grain +    1024 PCF       2 bulbs + tube + sodium     clouds, stars, shafts, fake wet reflections, heat haze
//           FXAA
//   high    MSAA 4 HDR target + GTAO-lite + bloom + depth of field +      2048 PCF       4 bulbs + tube + 2 sodium   everything above + planar wet road, PMREM refreshed often
//           grade + vignette + grain + chromatic fringe
//
// `programs`: the shader-program family (min shares lite's programs: a switch between them links nothing).
// Every tier PRELOADS (preload: true): one of everything the game builds lazily is built, linked and drawn behind the loading screen (index.js settleFirstFrame),
// so no shader program is linked in play on any tier (lite / low used to warm their dishes after the reveal: 100 ms frames on the floor machines).
//
// No tier caps the frame rate any more (lite used to be capped at 30 fps: a cap at exactly 30 turns every hiccup into a sub-30 frame). The player's own frame
// cap (Settings: unlimited / 60 / 30) lives in capabilities.js (getFpsCapPref).
//
// Runtime knobs (not 'more is better' values): fpsCap (a tier's own frame cap: 0 everywhere), scaleMin (documentation; the governor reads SCALE_MIN), shadowEvery
// (the most frames between two redraws of the shadow map, see shadowEveryFor), the model knobs (characters, bakedCustomers, flatScenery, customerMeshBudget,
// batchStatics: statics are merged on every tier now). deviceTweaks() trims 'high' on an integrated GPU. Measured cost of each effect and what each tier gives on
// the dev laptop's integrated GPU: docs/perf/tf-gpu.md.
//
// PER-STREAM COST KNOBS (docs/people/PLAN.md, "HARD REQUIREMENT"): every stream reads its own with a fallback default, so a branch works before the merge.
//   people  peopleFiles 'lo' | 'hi' (avatar files), peopleShadows (skinned people in the shadow pass), peopleFace (0 none, 1 blink + jaw, 2 + smile / frown / brows),
//           peopleLookAt (0 none, 1 head + neck, 2 + eyes), peopleFarAnimHz (animation updates a second beyond ~12 m; near people animate every frame),
//           peopleMax (skinned people drawn at once; the rest are not spawned / are culled)
//   crowd   crowd (street crowd people), crowdFrames (baked VAT frames a second of locomotion; idles get half), crowdFar (metres beyond which the crowd is not drawn)
//   traffic vehicles (live vehicles; also read by today's street.js), vehicleDetail (0 boxes + no lamps, 1 low mesh + lamps, 2 full)
//   hands   handsReal (the skinned forearms of hands.glb instead of the procedural arms)
//   brain   brainHz (decision ticks a second of each person's brain)
//   hud     hudHz (cpu-floor: the HUD's per-frame work, the edge chips, bubbles and projections of ui/hud useFrame, at most this many times a second; 0 = every
//           frame (ui/hud/hudRate.js); measured: hiding the HUD took the busy frame from 31 to 21 ms on the dev laptop and from 357 to 117 ms with the CPU
//           throttled 4x). min 15, lite / low 30 (cpu-floor's recommendation), medium / high every frame.
// envInterval on min is 24 (game hours: the env map is rendered once and not refreshed in a shift): a PMREM refresh costs 20-70 ms in ONE frame with the CPU
// throttled 6x (cpu-floor), and envSize below 256 changes nothing in three r187 (PMREM never renders smaller).
import { migrateTierMemory } from '../../../platform/gfx/tierMemory.js';

export const QUALITY_ORDER = ['min', 'lite', 'low', 'medium', 'high'];

export const QUALITY = {
  min: {
    pixelRatio: 1, shadow: 0, bloom: false, particles: 24, vehicles: 6, walkers: 2, lights: false, shelfDetail: 0.15, wires: false,
    post: false, msaa: 0, nativeAA: false, fxaa: false, ao: false, dof: false, grain: false, bloomScale: 0,
    bulbLights: 0, tubeLight: false, lampLights: 0, lightPool: 0, shafts: false, clouds: 0, stars: false, reflect: 'none', heat: false,
    envSize: 32, envInterval: 24, texSize: 128, birds: 0, decor: 0.1, normalMaps: false, shadowRadius: 1,
    fpsCap: 0, scaleMin: 0.5, characters: 'lite', bakedCustomers: true, flatScenery: true, customerMeshBudget: 6, batchStatics: true, shadowEvery: 1, hdr: 'half',
    peopleFiles: 'lo', peopleShadows: false, peopleFace: 0, peopleLookAt: 1, peopleFarAnimHz: 10, peopleMax: 6,
    // handsReal on the floor tier too (floor-cpu): the real hands are one skinned draw and less main-thread time than the procedural arms (docs/people/hands.md)
    crowd: 0, crowdFrames: 8, crowdFar: 30, vehicleDetail: 0, handsReal: true, brainHz: 10, hudHz: 15,
    preload: true, programs: 'lite',
  },
  lite: {
    pixelRatio: 1, shadow: 0, bloom: false, particles: 60, vehicles: 8, walkers: 2, lights: false, shelfDetail: 0.25, wires: false,
    post: false, msaa: 0, nativeAA: false, fxaa: false, ao: false, dof: false, grain: false, bloomScale: 0,
    bulbLights: 0, tubeLight: false, lampLights: 0, lightPool: 0, shafts: false, clouds: 0, stars: false, reflect: 'none', heat: false,
    envSize: 32, envInterval: 6, texSize: 128, birds: 0, decor: 0.25, normalMaps: false, shadowRadius: 1,
    // runtime / model knobs (read by renderer.js, loader.js and the models, not by the stall or the street)
    fpsCap: 0, scaleMin: 0.7, characters: 'lite', bakedCustomers: true, flatScenery: true, customerMeshBudget: 8, batchStatics: true, shadowEvery: 1, hdr: 'half',
    peopleFiles: 'lo', peopleShadows: false, peopleFace: 1, peopleLookAt: 1, peopleFarAnimHz: 15, peopleMax: 8,
    crowd: 10, crowdFrames: 10, crowdFar: 40, vehicleDetail: 0, handsReal: true, brainHz: 10, hudHz: 30,
    preload: true, programs: 'lite',
  },
  low: {
    pixelRatio: 1, shadow: 0, bloom: false, particles: 140, vehicles: 12, walkers: 3, lights: false, shelfDetail: 0.5, wires: false,
    post: false, msaa: 0, nativeAA: true, fxaa: false, ao: false, dof: false, grain: false, bloomScale: 0,
    bulbLights: 0, tubeLight: false, lampLights: 0, lightPool: 0, shafts: false, clouds: 0, stars: false, reflect: 'none', heat: false,
    envSize: 64, envInterval: 2.5, texSize: 128, birds: 0, decor: 0.5, normalMaps: false, shadowRadius: 1,
    fpsCap: 0, scaleMin: 0.8, characters: 'low', bakedCustomers: true, flatScenery: false, customerMeshBudget: 8, batchStatics: true, shadowEvery: 1, hdr: 'half',
    peopleFiles: 'lo', peopleShadows: false, peopleFace: 2, peopleLookAt: 2, peopleFarAnimHz: 20, peopleMax: 10,
    crowd: 16, crowdFrames: 12, crowdFar: 55, vehicleDetail: 1, handsReal: true, brainHz: 15, hudHz: 30,
    preload: true, programs: 'low',
  },
  medium: {
    pixelRatio: 1.25, shadow: 1024, bloom: true, particles: 320, vehicles: 16, walkers: 6, lights: true, shelfDetail: 1, wires: true,
    post: true, msaa: 0, nativeAA: false, fxaa: true, ao: false, dof: false, grain: true, bloomScale: 0.5,
    bulbLights: 2, tubeLight: true, lampLights: 1, lightPool: 3, shafts: true, clouds: 1, stars: true, reflect: 'fake', heat: true,
    envSize: 128, envInterval: 0.6, texSize: 256, birds: 4, decor: 1, normalMaps: true, shadowRadius: 2,
    // hdr 'r11': the scene's HDR colour in R11G11B10F (4 bytes a pixel, no alpha) instead of RGBA16F: half the traffic of the scene write and of every full-size read
    // (interleaved A/B, 6 pairs by day and night: the scene pass -1.0 ms by day and -1.4 ms at night, the bloom's first pass 0.55 -> 0.26 ms)
    fpsCap: 0, scaleMin: 0.6, characters: 'medium', bakedCustomers: false, flatScenery: false, customerMeshBudget: 64, batchStatics: true, shadowEvery: 3, hdr: 'r11',
    peopleFiles: 'hi', peopleShadows: true, peopleFace: 2, peopleLookAt: 2, peopleFarAnimHz: 30, peopleMax: 14,
    crowd: 28, crowdFrames: 15, crowdFar: 80, vehicleDetail: 1, handsReal: true, brainHz: 20, hudHz: 0,
    preload: true, programs: 'medium',
  },
  high: {
    pixelRatio: 1.75, shadow: 2048, bloom: true, particles: 640, vehicles: 20, walkers: 10, lights: true, shelfDetail: 1, wires: true,
    post: true, msaa: 4, nativeAA: false, fxaa: false, ao: true, dof: true, grain: true, bloomScale: 0.5,
    bulbLights: 4, tubeLight: true, lampLights: 2, lightPool: 4, shafts: true, clouds: 2, stars: true, reflect: 'planar', heat: true,
    envSize: 256, envInterval: 0.2, texSize: 512, birds: 8, decor: 1.4, normalMaps: true, shadowRadius: 3,
    fpsCap: 0, scaleMin: 0.6, characters: 'high', bakedCustomers: false, flatScenery: false, customerMeshBudget: 64, batchStatics: true, shadowEvery: 2, hdr: 'half',
    peopleFiles: 'hi', peopleShadows: true, peopleFace: 2, peopleLookAt: 2, peopleFarAnimHz: 60, peopleMax: 18,
    crowd: 40, crowdFrames: 20, crowdFar: 110, vehicleDetail: 2, handsReal: true, brainHz: 30, hudHz: 0,
    preload: true, programs: 'high',
  },
};

/** The per-stream cost knobs (see the header): every tier sets every one of them. */
export const STREAM_KNOBS = ['peopleFiles', 'peopleShadows', 'peopleFace', 'peopleLookAt', 'peopleFarAnimHz', 'peopleMax', 'crowd', 'crowdFrames', 'crowdFar', 'vehicleDetail', 'handsReal', 'brainHz', 'hudHz'];

/** Keys that are runtime knobs rather than a monotone "more is better" quality value (the tier test skips them). */
export const KNOB_KEYS = ['fpsCap', 'scaleMin', 'characters', 'bakedCustomers', 'flatScenery', 'customerMeshBudget', 'batchStatics', 'shadowEvery', 'hdr', 'preload', 'programs', ...STREAM_KNOBS];

/**
 * The shader-program family of a tier: tiers of one family compile the same programs (min is lite's picture: the same materials, lights, tone mapping and
 * output), so a switch between them never links anything and is never held (scene/index.js treats a built family as built).
 */
export const programFamily = (tier) => QUALITY[tier]?.programs ?? tier;

/** A knob of a tier with a fallback (for code that may meet a tier table from before the knob existed). */
export const knob = (tier, key, fallback) => {
  const v = QUALITY[tier]?.[key];
  return v === undefined || v === null ? fallback : v;
};

/**
 * How many frames may pass between two redraws of the shadow map (the stall is static: only a few people move through it). `cfg.shadowEvery` is the most the
 * tier allows (1 = always every frame); the actual interval follows the smoothed frame time `dtAvg` (seconds): every frame while the tier holds ~36 fps or more,
 * every 2nd when frames are late (> 28 ms), every 3rd when they are very late (> 45 ms). `current` is the interval in use (a little hysteresis so it does not flip-flop).
 */
export function shadowEveryFor(cfg, dtAvg, current = 1) {
  const max = Math.max(1, cfg?.shadowEvery | 0 || 1);
  if (max <= 1 || !(dtAvg > 0)) return 1;
  // conservative: skipping redraws makes frames alternate between a dear one and a cheap one, which is only worth it when the game is already below ~36 fps
  const up2 = current >= 2 ? 0.024 : 0.028;
  const up3 = current >= 3 ? 0.038 : 0.045;
  const want = dtAvg > up3 ? 3 : dtAvg > up2 ? 2 : 1;
  return Math.min(max, want);
}

/**
 * Tier overrides for the device in front of us (`caps` from capabilities.probeBrowser). A tier is designed for the machines Auto gives it to: 'high' is
 * Auto's pick only for a discrete GPU, where 4x MSAA on a half-float target is fine. A player who FORCES 'high' on an integrated GPU (an identified GPU that is
 * not discrete) would get 8 fps from that, so there it keeps every effect but trades the 4x MSAA for FXAA, caps the pixel ratio at 1.1 and the shadow map at
 * 1536 (the picture is about as sharp, the frame is about a third of the cost). An unidentified GPU is left alone.
 */
export function deviceTweaks(caps) {
  if (!caps || !caps.renderer || caps.discreteGpu) return {};
  return { high: { msaa: 0, fxaa: true, pixelRatio: 1.1, shadow: 1536 } };
}

/** Applies deviceTweaks to the (shared) tier table and returns a function that puts the original values back. */
export function applyDeviceTweaks(caps, table = QUALITY) {
  const tweaks = deviceTweaks(caps);
  const saved = [];
  for (const [tier, over] of Object.entries(tweaks)) {
    if (!table[tier]) continue;
    for (const [k, v] of Object.entries(over)) {
      saved.push([tier, k, table[tier][k]]);
      table[tier][k] = v;
    }
  }
  return () => {
    for (const [tier, k, v] of saved.reverse()) table[tier][k] = v;
  };
}

export const tierIndex = (q) => QUALITY_ORDER.indexOf(q);
export const lowerQuality = (q) => QUALITY_ORDER[Math.max(0, tierIndex(q) - 1)];
export const minTier = (a, b) => (tierIndex(a) <= tierIndex(b) ? a : b);

/**
 * 'auto' / unknown -> a first guess from the device; an explicit tier is kept. `env` may carry the capability probe's verdict
 * (`env.tier`, from capabilities.chooseTier) or the two legacy hints (`cores`, `mobile`) used by tests and the first prototype.
 */
export function pickQuality(requested, env = {}) {
  if (QUALITY_ORDER.includes(requested)) return requested;
  if (QUALITY_ORDER.includes(env.tier)) return env.tier;
  const cores = env.cores ?? (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) ?? 4;
  const mobile = env.mobile ?? (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
  if (mobile) return 'low';
  return (cores || 4) >= 8 ? 'high' : 'medium';
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Shader compiles are not slowness
/**
 * createCompileHold({ holdSec }) -> { push(programCount, dt) -> boolean }
 * Feed it the number of compiled programs every frame. Returns true while the frame time must not be judged: a new program appeared in the last holdSec seconds (0.6 s by default)
 * (the first use of a program that is still linking blocks the main thread for 100 ms or more, and the loader's warm-up keeps compiling for about 16 s after the scene is
 * ready). Long frames in that window say nothing about what the device can render (the renderer skips them, the normal frames still count); without this the scaler walked the picture down to 0.5, or the tier down to low, during the warm-up.
 */
export function createCompileHold({ holdSec = 0.6 } = {}) {
  let last = -1;
  let left = 0;
  return {
    push(programCount, dt = 0) {
      if (last >= 0 && programCount !== last) left = holdSec;
      last = programCount;
      if (left > 0) {
        left -= Math.min(Math.max(dt, 0), 1); // the frame that uses up the last of the hold is held too
        return true;
      }
      return false;
    },
    get holding() { return left > 0; },
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// The draw-call budget and the shared frame governor's tables
/**
 * Draw calls per frame each tier is designed for (`renderer.info.render.calls`, shadow pass and post passes included). Measured six-customer
 * counts at the time of writing: lite 189, low 293, medium 1147 (before the build-time merge), high 1379. A tier that stays over its budget
 * on a device that is also missing its frame budget is too heavy for that device, whatever the capability probe guessed. (The governor enforces it.)
 */
export const DRAW_CALL_BUDGET = { min: 220, lite: 250, low: 350, medium: 700, high: 1000 };

/**
 * The key of this game's tier memory (src/platform/gfx/tierMemory.js): bump it when a release changes what a tier costs. v2: the tier ladder gained `min` below
 * `lite`, lite lost its 30 fps cap and the governor protects 30 fps first (a remembered 'lite' of v1 meant something else).
 */
export const GFX_GAME_KEY = 'tiffin-centre-v2';
/** The v1 key, and the tiers whose meaning did not change in v2 (only lite's did: a v1 lite was a 30 fps tier). */
export const GFX_GAME_KEY_V1 = 'tiffin-centre';
export const GFX_MIGRATE_TIERS = ['low', 'medium', 'high'];
/**
 * Carries a returning player's v1 tier memory into v2 once (low / medium / high results and their failure marks; a remembered lite is decided afresh). Without
 * it every player lost what their machine had settled on, and a browser without timer queries (no usable calibration) fell to UNPROVED_START_CAP needlessly.
 * Call before the first read of GFX_GAME_KEY. Never throws.
 */
export const migrateGfxMemory = (storage) => migrateTierMemory({ from: GFX_GAME_KEY_V1, to: GFX_GAME_KEY, tiers: GFX_MIGRATE_TIERS, storage });

/**
 * The render-scale rungs the governor steps on. Dynamic resolution is free on the post tiers (no re-allocation), so the ladder is fine: 0.05 steps down to 0.7
 * (where a step is still visible but small), 0.1 below.
 */
export const SCALE_LADDER = [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.6, 0.5];

/**
 * The lowest scale each tier may be pushed to before the tier itself is asked to drop. A tier change is a new set of shader programs: on a cold shader cache the
 * picture holds still for seconds while they link (measured: medium -> low, 107 programs, more than 7 s on the dev laptop's iGPU), so resolution is the first
 * lever everywhere. The post tiers render into a sub-rect of targets allocated once (free). The DIRECT tiers (min / lite / low: no post pipeline) re-size the
 * canvas's drawing buffer instead (2 to 3 ms, done right before the next draw so no blank frame is ever composited: renderer.js), so they get a scale range
 * too: min, the floor, goes down to half resolution (a quarter of the pixels: what keeps software GL and a 1440p iGPU above 30 fps).
 */
export const SCALE_MIN = { min: 0.5, lite: 0.7, low: 0.8, medium: 0.6, high: 0.6 };

/** Relative cost of a tier for the governor's tier-up prediction and for the scale a tier change resumes at (measured: see docs/perf/tf-int.md). */
export const TIER_COST = { min: 0.85, lite: 1, low: 1.6, medium: 3.3, high: 3.9 };

/**
 * What one frame of each tier asks of the machine, in the units the start-up calibration measures (src/platform/gfx/calibrate.js): `layers` = shaded overdraw at the
 * tier's pixel ratio, `calls` = draw calls in simple-call equivalents, `mtris` = million triangles, `post` = full-screen passes, `scaleMin`. Validated against measured
 * frame times on the dev laptop's integrated GPU (docs/perf/tf-int.md section "tier cost model").
 */
export const TIFFIN_TIER_MODELS = {
  min: { pixelRatio: 1, layers: 1.3, calls: 175, mtris: 0.08, post: 0, scaleMin: SCALE_MIN.min },
  lite: { pixelRatio: 1, layers: 1.5, calls: 190, mtris: 0.1, post: 0, scaleMin: SCALE_MIN.lite },
  low: { pixelRatio: 1, layers: 2.5, calls: 240, mtris: 0.15, post: 0, scaleMin: SCALE_MIN.low },
  medium: { pixelRatio: 1.25, layers: 3.5, calls: 420, mtris: 0.25, post: 3, scaleMin: SCALE_MIN.medium },
  high: { pixelRatio: 1.75, layers: 5, calls: 900, mtris: 0.4, post: 7, scaleMin: SCALE_MIN.high },
};

/**
 * Measured cost of each tier on the reference machine (the dev laptop's integrated AMD Radeon, 1920x1080 drawing buffer, GPU timer medians of whole frames, day and
 * night averaged): `fixedMs` the part that does not move with the render scale (draw submission, shadow pass, FXAA at canvas size), `mpxMs` ms per million RENDERED
 * pixels. `REF_UNITS` are the calibration units (fill ns / pixel, ms / draw-call equivalent) that machine measured at: another machine's frame is these two numbers
 * scaled by how much faster or slower ITS calibration was. The shared `estimateFrameMs` takes max(cpu, gpu) and so cannot express "a fixed cost plus a pixel cost", which
 * is what these frames are (the CPU's draw submission and the GPU's work serialise through the driver); this table is what Tiffin's start tier is chosen from.
 */
export const REF_UNITS = { fillNsPerPx: 0.55, callUs: 3.0 };
export const TIER_REF = {
  min: { fixedMs: 4, mpxMs: 1.4, cpuMs: 20 },
  lite: { fixedMs: 4.5, mpxMs: 1.5, cpuMs: 21 },
  low: { fixedMs: 6.5, mpxMs: 2.2, cpuMs: 23 },
  medium: { fixedMs: 10, mpxMs: 4, cpuMs: 30 }, // day, 13:00: the scene pass 6.7 ms + 5.1 ms / Mpx, the post passes 1.7 ms + 0.8 / Mpx, FXAA 2.2 ms flat (measured: docs/perf/tf-int.md)
  high: { fixedMs: 17, mpxMs: 2.6, cpuMs: 32 },
};
// `cpuMs`: the MAIN-THREAD ms of a busy-shift frame on the reference CPU (the HUD, the simulation, the people, the scene graph, the draw submission). Measured on the
// dev laptop with docs/people/perf-floor.md's harness: min 20-31 ms a frame (the HUD a third of it), lite 27 (baseline); the rest scaled from the tiers' draw counts.
// A machine whose main thread is `cpuFactor` times slower (src/platform/gfx/cpuprobe.js) pays cpuMs x cpuFactor: the floor check takes the larger of that and the
// GPU estimate, because a busy frame on a slow CPU is bound by its main thread whatever the GPU.

/**
 * How far a calibration may say a machine is slower than the reference. For the 60 fps choice the factors are tight (a reading on a busy machine swings by 30 to 40 %,
 * and a tier chosen from a transient used to poison tier memory for weeks): 1.6x slower at submitting calls, 3x at filling pixels. For the 30 fps FLOOR check the
 * PIXEL factor is wide: software GL (SwiftShader fills ~20x slower) really is that slow, and believing it is what keeps the first seconds of such a machine from
 * being a slideshow. The CALL factor is not: on the dev laptop the calibration's draw-call unit read 81 us (the reference is 3) on the real GPU and 96 us with the CPU
 * throttled 4x (docs/people/perf-floor.md), so it cannot tell a slow CPU from a fast one; a slow CPU is found from real frames (the governor's floor breach / slideshow
 * rules), not from the benchmark. A wrong "slow" reading costs one session of picture (the governor promotes the tier in memory when it sees headroom).
 */
export const UNIT_BOUNDS = { pixel: [0.3, 3], call: [0.4, 1.6] };
export const FLOOR_UNIT_BOUNDS = { pixel: [0.3, 40], call: [0.4, 2] };
/**
 * The highest tier an Auto first visit starts on when NOTHING measured it (no tier memory, no usable calibration) and the GPU is not a discrete one. Measured:
 * the iGPU at 2560x1440 had no usable calibration, started on medium (the GPU class's cap), breached the floor at once and switched to low COLD: the picture
 * held for 8.6 s while 107 programs linked. Starting low costs one session of picture at worst (the governor writes the headroom to tier memory).
 */
export const UNPROVED_START_CAP = 'low';

/** The busy shift (six customers, rain, traffic, the HUD) costs this much more than the calibrated quiet frame; the floor check holds 30 fps with that margin. */
export const BUSY_FACTOR = 1.35;
/** The frame-rate floor the governor protects first (docs/people/PLAN.md "HARD REQUIREMENT"). */
export const FLOOR_FPS = 30;

/** Estimated frame ms of `tier` at `scale` for a viewport { w, h, dpr } (css px) on a machine whose calibration measured `units` ({ fillNsPerPx, callUs }). */
export function estimateTierMs(units, tier, viewport, scale = 1, table = TIER_REF, bounds = UNIT_BOUNDS) {
  const ref = table[tier];
  if (!ref) return Infinity;
  const pr = Math.max(0.25, Math.min(QUALITY[tier]?.pixelRatio ?? 1, viewport.dpr || 1));
  const mpx = (viewport.w * viewport.h * pr * pr * scale * scale) / 1e6;
  const pixel = Math.min(bounds.pixel[1], Math.max(bounds.pixel[0], (units?.fillNsPerPx || REF_UNITS.fillNsPerPx) / REF_UNITS.fillNsPerPx));
  const call = Math.min(bounds.call[1], Math.max(bounds.call[0], (units?.callUs || REF_UNITS.callUs) / REF_UNITS.callUs));
  return ref.fixedMs * call + ref.mpxMs * mpx * pixel;
}

/**
 * The 30 fps floor check of a tier: its busy-shift frame at its lowest scale, estimated with the wide unit bounds. Returns { ok, ms } (ok = it holds `floorFps`
 * with 10 % to spare).
 */
export function floorCheck(units, tier, viewport, { floorFps = FLOOR_FPS, scale = SCALE_MIN[tier] ?? 1, cpuFactor = null } = {}) {
  const gpu = estimateTierMs(units, tier, viewport, scale, TIER_REF, FLOOR_UNIT_BOUNDS) * BUSY_FACTOR;
  // no CPU reading (null): the GPU side alone
  const cpu = cpuFactor > 0 ? (TIER_REF[tier]?.cpuMs ?? 0) * cpuFactor : 0;
  const ms = Math.max(gpu, cpu);
  return { ok: ms <= (1000 / floorFps) * 0.9, ms, gpu, cpu };
}

/**
 * The highest tier whose busy main thread holds the floor on a CPU `cpuFactor` times slower than the reference (no GPU reading needed: used when there is no
 * calibration), or the lowest tier when none does.
 */
export function cpuCeiling(cpuFactor = 1, { floorFps = FLOOR_FPS } = {}) {
  for (let i = QUALITY_ORDER.length - 1; i > 0; i--) {
    const t = QUALITY_ORDER[i];
    if ((TIER_REF[t]?.cpuMs ?? 0) * cpuFactor <= (1000 / floorFps) * 0.9) return t;
  }
  return QUALITY_ORDER[0];
}

/**
 * The tier and scale to START on from a calibration: the highest tier (not above `capTier`) whose frame fits `budgetMs * headroom` at a scale of at least `goodScale`
 * (0.6, the post tiers' floor: a post tier at 0.6 beats the plain tier at 1.0, the picture and not the pixels is what a tier is; the governor lowers the TIER from real
 * frames, never from one calibration run), at the highest ladder scale that fits, AND that still holds the 30 fps floor in a busy shift at its scale floor (floorCheck,
 * believing a slow machine; the start scale is never above the highest one at which the floor holds); else the highest floor-safe tier that fits at any scale;
 * else the highest floor-safe tier at the highest scale its floor allows; else `min` at its floor.
 * Returns { tier, scale, ms, estimates, floor: { [tier]: ms }, reasons, confident }.
 */
export function recommendStart({ units, viewport, capTier = 'high', budgetMs = 1000 / 60, goodScale = 0.6, headroom = 0.9, ladder = SCALE_LADDER, confident = true, floorFps = FLOOR_FPS, cpuFactor = null }) {
  const est = {};
  const floor = {};
  const reasons = [];
  const top = Math.max(0, QUALITY_ORDER.indexOf(capTier));
  let anyFit = null;
  let anySafe = null;
  for (let i = top; i >= 0; i--) {
    const tier = QUALITY_ORDER[i];
    const sMin = SCALE_MIN[tier];
    est[tier] = Math.round(estimateTierMs(units, tier, viewport, 1) * 10) / 10;
    const fc = floorCheck(units, tier, viewport, { floorFps, cpuFactor });
    floor[tier] = Math.round(fc.ms * 10) / 10;
    if (!fc.ok) {
      reasons.push(`${tier} would not hold ${floorFps} fps in a busy shift even at scale ${sMin} (est. ${fc.ms.toFixed(1)} ms)`);
      continue;
    }
    // the highest scale at which the floor holds (the 60 fps estimate's bounded units may think a software renderer fits at full resolution)
    let floorScale = sMin;
    for (const s of ladder) {
      if (s < sMin - 1e-6) continue;
      if (floorCheck(units, tier, viewport, { floorFps, scale: s, cpuFactor }).ok) {
        floorScale = s;
        break;
      }
    }
    if (!anySafe) anySafe = { tier, scale: floorScale };
    let fit = null;
    for (const s of ladder) {
      if (s < sMin - 1e-6 || s > floorScale + 1e-6) continue;
      const ms = estimateTierMs(units, tier, viewport, s);
      if (ms <= budgetMs * headroom) {
        fit = { tier, scale: s, ms };
        break;
      }
    }
    if (fit && fit.scale >= Math.max(sMin, goodScale) - 1e-6) {
      reasons.push(`${tier} fits ${budgetMs.toFixed(1)} ms at scale ${fit.scale} (est. ${fit.ms.toFixed(1)} ms)`);
      return { tier, scale: fit.scale, ms: fit.ms, estimates: est, floor, reasons, confident };
    }
    if (fit && !anyFit) anyFit = fit;
    reasons.push(fit ? `${tier} only fits at scale ${fit.scale}` : `${tier} does not fit ${budgetMs.toFixed(1)} ms even at its floor`);
  }
  if (anyFit) return { tier: anyFit.tier, scale: anyFit.scale, ms: anyFit.ms, estimates: est, floor, reasons, confident };
  const t = anySafe ? anySafe.tier : QUALITY_ORDER[0];
  let sc = anySafe ? anySafe.scale : SCALE_MIN[t];
  if (!anySafe) {
    // nothing holds the floor: the floor tier. At its lowest scale only when the PIXELS are what is slow; when the main thread is (a slow CPU: the busy frame
    // is its cpuMs x the factor), a lower resolution buys nothing and costs the picture every session (resolution never climbs on a CPU-bound frame): the
    // highest scale whose GPU side stays under the CPU side (or under the floor)
    const cpuSide = floorCheck(units, t, viewport, { floorFps, cpuFactor }).cpu;
    const limit = Math.max(cpuSide, (1000 / floorFps) * 0.9);
    for (const s of ladder) {
      if (s < SCALE_MIN[t] - 1e-6) continue;
      if (floorCheck(units, t, viewport, { floorFps, scale: s }).gpu <= limit) {
        sc = s;
        break;
      }
    }
    if (cpuSide > 0 && sc > SCALE_MIN[t]) reasons.push(`${t}: the main thread is the limit (busy frame ~${cpuSide.toFixed(0)} ms), not the pixels: scale ${sc}`);
  }
  return { tier: t, scale: sc, ms: estimateTierMs(units, t, viewport, sc), estimates: est, floor, reasons, confident };
}

/**
 * The governor's policy for this game (see docs/GFX_ENGINE.md section 6.2): `downRatio` how far over the frame budget the windowed mean may sit before the scale
 * steps down (a vsync-locked 60 Hz display reads 1.00, so 1.04 never trips on a held frame rate and keeps an unlocked benchmark within ~58 fps); `tierDownRatio` how
 * slow the frame must be before the TIER drops for the 60 fps target (1.6 x 16.7 = 27 ms, about 37 fps: a lower tier is a much bigger loss of picture than a slow-ish
 * frame, and a CPU-bound medium at 40 fps keeps its bloom, shadows and lights); `floorFps` the frame rate protected FIRST: a breach of it (the mean below 30 fps, or
 * more than 5 % of the frames over 33.3 ms while the frame is generally heavy) overrides `tierDownRatio` and the futile-scale pause and acts within a window;
 * `tierUpInPlay` false: the governor never switches UP mid-shift to a tier whose shader programs were not built in this session (a cold switch holds the picture
 * still for seconds); headroom is written to tier memory instead and the NEXT session starts there (index.js); `stableSaveMs` how long a rung must hold before tier
 * memory writes it down (30 s: the next session starts there without a benchmark, so a rung reached during a transient must not be remembered);
 * `upRatio` how far under the budget a predicted frame must be before the scale steps up; `loadHoldMs` / `tierHoldMs` how long the governor ignores frames after the
 * load / after a tier change.
 */
export const GOVERNOR_OPTIONS = {
  downRatio: 1.04, tierDownRatio: 1.6, floorFps: FLOOR_FPS, stableSaveMs: 30000, loadHoldMs: 3000, tierHoldMs: 2500, warmHoldMs: 1500, warmGateMs: 10000, memoryHoldMs: 5000,
  promoteMs: 45000, promoteRatio: 0.55,
};
