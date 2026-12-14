// The frame governor: ONE controller that replaces the per-game samplers (Tiffin's createScaler + createQualitySampler + createDrawCallGuard,
// Autowala's step-down-only sampler). Feed it every rendered frame; it decides { scale, tier } and tells you through callbacks / return codes.
//
//   const gov = createGovernor({ tiers: ['lite','low','medium','high'], tier: 'medium', maxTier: gpu.tierCap, scale: saved?.scale ?? 1,
//                                callBudgets: { lite: 250, low: 350, medium: 700, high: 1000 }, onScale, onTier, onStable });
//   // per frame (all arguments in milliseconds; cpuMs / calls / gpuMs are optional extras, pass -1 when unknown):
//   const code = gov.frame(dtMs, cpuMs, calls, gpuMs);   // CHANGE_NONE | CHANGE_SCALE | CHANGE_TIER, read gov.scale / gov.tier
//
// What it does, and why it does not thrash
//   * Budget: 1000 / min(refreshHz, targetFps, fpsCap). The refresh rate (50..240 Hz) is detected from the frame intervals themselves.
//   * Decisions are made once per ~400 ms WINDOW on a TRIMMED mean (frames over max(3.5 x median, 80 ms) are hitches: counted, never acted on),
//     so a one-off shader compile or GC pause never lowers the resolution. The first `warmupMs`, tab switches (dt > 250 ms) and every
//     change settle for a moment and are ignored.
//   * Down: the windowed ratio mean / budget must stay above `downRatio` (1.15) for two windows (one window when it is severe: >= 1.6 AND most
//     frames are slow). The new scale comes from an area model (cost ~ scale^2) rounded to the ladder (1, .9, .8 ... .5), so it usually lands in one step.
//   * No gain => CPU bound: when a scale step does not speed the frame up (or cpuMs says the main thread is the limit) the scale is RESTORED and the
//     TIER steps down instead. Draw calls over the tier's budget while missing the frame budget also step the tier down.
//   * Up: separate, lower threshold. A rung up is taken when the area model PREDICTS it fits (predicted <= 0.9 x budget) after 2.5 s of calm, or, when the frame
//     time is pinned at vsync and headroom is invisible, as a PROBE (after 5 s, doubling after each failure, 2 failures per rung, then frozen until the
//     load changes). A probe that misses the budget is reverted at once. Tier up needs 20 s of calm and an observable prediction (gpuMs / cpuMs help here).
//   * Hysteresis band: [up threshold .. down threshold] does nothing, so a steady load settles on one rung and stays.
//
// The floor (`floorFps`, 0 = off; Tiffin passes 30: docs/people/perf-floor.md). The budget is what the governor AIMS for (60 fps); the floor is what it PROTECTS
// first. Every window adds its frames over the floor interval (1000 / floorFps, or the cap's interval when a cap below the floor rate is in force) to a ~2 s record.
// "Over" allows for the display: with vsync a frame lasts a whole number of refresh intervals and its rAF timestamp jitters, so a frame that took exactly two 60 Hz
// intervals (33.33 ms, read 33.4; a 59.94 Hz panel always 33.37) is AT the floor, not under it. A frame is over only beyond the interval plus `floorTolMs()`: at least
// `floorJitterMs` (1 ms), at most a quarter of a refresh interval and never past the middle of the gap to the first whole-interval frame that really is over (a
// 144 Hz frame of five intervals, 34.7 ms = 28.8 fps, still counts). The refresh interval comes from the loop (`vsync(ms)`: it sees every rAF tick, also the ones a
// frame cap skips), else from the governor's own detection. Under a cap at the floor rate the loop paces whole refresh intervals (loop.js); when it cannot (no
// refresh known) the frames may alternate around the cap's interval, so only the mean of the last ~2 s is judged then.
// A BREACH is the window's mean under the floor rate, or more than `floorSlowFrac` (5 %) of the recent frames over the interval while the mean is at
// least `floorHeavyRatio` of it (a light frame with a few spikes is not a load the scale or the tier can fix). A breach acts in the window it is seen in: the scale
// first while there is any left, the tier when the main thread is the limit, when the scale floor is reached or when the frame is under half the floor rate; such a
// tier step ignores `tierDownRatio` and the pause after a futile scale step, jumps as many tiers as the measured frame needs (cost ratios), and marks the tier it
// left as failed (no climbing back into it this session: no oscillation; `onTierFailed(tier, { floor: true })` lets the game remember it, except while a frame cap
// at or under the floor rate is in force, a capped frame says little about what the tier costs, and within `floorSettleMs` of the first frame, the load's own
// last work: nothing is written for the next sessions then). No tier up for
// `floorQuietMs` after a breach, and a tier up must be predicted under `floorUpRatio` of the floor interval too. `slideshowFrames` frames over `maxDtMs` in a row
// outside any hold are not a tab switch: the floor tier at its lowest scale at once. A game can refuse a tier up (`canTierUp(tier)`, e.g. its programs are not
// built and the switch would freeze the picture): it is told through `onHeadroom(tier, info)` instead, once per rung after `headroomHoldMs` of calm.
//
// Pure and deterministic: time is the sum of the dt it is fed, there is no clock. `frame()` allocates nothing (typed-array scratch); callbacks and
// `stats()` allocate, but only on a change / on demand.

export const CHANGE_NONE = 0;
export const CHANGE_SCALE = 1;
export const CHANGE_TIER = 2;

export const DEFAULT_LADDER = [1, 0.9, 0.8, 0.7, 0.6, 0.5];
// (48: film-rate panels and some laptop power modes; below the default `min` of 50, so the governor's own detection never picks it: loop.js asks for it)
export const STANDARD_REFRESH = [48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240];
const WIN_MAX = 192; // frames per window at most (a 480 fps loop would otherwise overflow it)
const RING = 128;

/** Snaps an interval to a standard refresh rate within 6%, or 0. Rates below `min` are treated as "a slow machine", not "a slow display". */
export function snapRefresh(intervalMs, min = 50) {
  if (!(intervalMs > 0)) return 0;
  const hz = 1000 / intervalMs;
  let best = 0;
  let bestErr = 0.06;
  for (const r of STANDARD_REFRESH) {
    if (r < min) continue;
    const err = Math.abs(hz - r) / r;
    if (err < bestErr) {
      bestErr = err;
      best = r;
    }
  }
  return best;
}

/**
 * The display refresh rate from a run of frame intervals (ms): the 10th-percentile interval snapped to a standard rate, provided a real cluster of
 * frames sits at that interval (vsync-locked). An uncapped loop (no cluster) or a machine slower than the display answers 0 (unknown).
 */
export function detectRefreshHz(intervals, count = intervals.length, min = 50) {
  const n = Math.min(count, intervals.length);
  if (n < 30) return 0;
  const a = Array.prototype.slice.call(intervals, 0, n).filter((v) => v > 0 && v < 100).sort((x, y) => x - y);
  if (a.length < 30) return 0;
  const q = a[Math.floor(a.length * 0.1)];
  const hz = snapRefresh(q, min);
  if (!hz) return 0;
  const target = 1000 / hz;
  let near = 0;
  for (const v of a) if (Math.abs(v - target) / target <= 0.1) near++;
  return near / a.length >= 0.25 ? hz : 0;
}

/** The fps cap the device hints ask for (0 = none): low battery, OS low-power mode, reduced data and serious thermal pressure all cap at 30. */
export function fpsCapFromHints(h = {}) {
  if (h.capFps > 0) return h.capFps;
  if (h.batteryLow || h.lowPower || h.saveData || h.thermal === 'serious' || h.thermal === 'critical') return 30;
  return 0;
}

const nearestIndex = (ladder, x) => {
  let best = 0;
  for (let i = 1; i < ladder.length; i++) if (Math.abs(ladder[i] - x) < Math.abs(ladder[best] - x)) best = i;
  return best;
};

export function createGovernor(rawOpts = {}) {
  // an option passed as undefined means "not given" (callers forward optional settings): it must not override a default
  const opts = Object.fromEntries(Object.entries(rawOpts).filter(([, v]) => v !== undefined));
  const tiers = opts.tiers || ['lite', 'low', 'medium', 'high'];
  const ladder = (opts.ladder || DEFAULT_LADDER).slice().sort((a, b) => b - a);
  const cfg = {
    targetFps: 60,
    minRefreshHz: 50,
    warmupMs: 800,
    windowMs: 400,
    minWindowFrames: 4,
    settleMs: 200,
    downRatio: 1.15,
    severeRatio: 1.6,
    downWindows: 2,
    upRatio: 0.9,
    upHoldMs: 2500,
    probeHoldMs: 5000,
    probeRevertRatio: 1.08,
    maxProbeFailures: 2,
    okRatio: 1.05,
    noGainMin: 0.03,
    tierUpHoldMs: 20000,
    tierUpRatio: 0.85,
    maxTierFailures: 1,
    tierWarmupMs: 1500,
    hitchFactor: 3.5,
    hitchMinMs: 80,
    maxDtMs: 250,
    stableSaveMs: 8000,
    callOverMs: 2000,
    gpuTimerBias: 1.25, // EXT_disjoint_timer_query reads ~20 % low against the frame (measured on the dev laptop): the headroom estimate inflates it
    forgiveRatio: 0.75, // failed up-steps are forgiven when the frame time at the SAME rung falls below this fraction of what it was
    scaleMin: 0.5,
    tierDownRatio: 0, // a tier step is only taken when the ratio reaches this in the window AND the one before it (0 = whenever a down step is due): a game may prefer a
    // slow-ish frame to a lower tier, and one 400 ms window of a vsync display mixing one- and two-interval frames (a 45 fps machine on 60 Hz) reads anything from 1.0 to 1.8
    futileMs: 60000, // after a scale step bought nothing and no tier step was possible, scale steps are not tried again for this long (doubling each time, up to 8x)
    // ---- the FLOOR (0 = off, the old behaviour): the frame rate protected before anything else (see "The floor" in the header)
    floorFps: 0,
    floorSlowFrac: 0.05, // more than this share of the frames over the floor interval ...
    floorHeavyRatio: 0.6, // ... while the mean is at least this share of it (a light frame with spikes is not a load the scale or the tier can fix) = a breach
    floorWindowMs: 2000, // the slow-frame share is taken over this much of the recent past
    floorJitterMs: 1, // a frame is over the floor interval only beyond this much (rAF timestamp jitter); more on a vsync display, see floorTolMs()
    floorMeanSlack: 1.005, // the mean breaches the floor beyond this ratio of the interval (a 59.94 Hz panel at two intervals a frame is 1.001 x 33.33 ms: AT 30 fps)
    floorCapMeanSlack: 1.06, // ... a 400 ms window under a cap the loop could not pace on whole intervals (see evaluate)
    floorQuietMs: 60000, // no tier up within this long after a breach
    floorUpRatio: 0.75, // a tier up must be predicted under this share of the floor interval too
    slideshowFrames: 3, // this many frames over maxDtMs in a row is not a tab switch: it is a machine far too slow for the tier (floor on only)
    // a floor tier drop within this much governor time from the first frame (the load's last work: post-load batching, the first customers, the first
    // rain) still protects the floor, but is not written to tier memory: measured with vsync on the real GPU, every busy-shift start on the dev laptop
    // breached for a few seconds after the reveal (17-33 fps windows) and banned the start tier for 7 days, although it held 60 fps on it later
    floorSettleMs: 12000,
    // ---- a frame bound by the MAIN THREAD (floor on only): when no tier step is taken for it, the resolution it lost is given back rung by rung (a slow CPU
    // started at a low scale, or walked there, never climbed: the frame never got faster, so no up-step ever looked possible), and a rung that holds for
    // stableSaveMs is reported through onStable even over the budget (`settled`): a CPU-bound session is remembered, the next one starts there
    sharpenCpuShare: 0.85, // the main thread is at least this share of the frame
    sharpenCostRatio: 1.05, // a sharper rung that makes the frame this much slower (plus half a ms) is undone and not tried again for futileMs
    ...opts,
  };
  const costOf = (i) => (opts.tierCost && opts.tierCost[tiers[i]]) ?? Math.pow(1.7, i);
  const floorFor = (i) => {
    const v = typeof cfg.scaleMin === 'function' ? cfg.scaleMin(tiers[i], i) : typeof cfg.scaleMin === 'object' ? cfg.scaleMin[tiers[i]] ?? 0.5 : cfg.scaleMin;
    return Math.max(ladder[ladder.length - 1], Math.min(1, v));
  };

  let tierI = Math.max(0, tiers.indexOf(opts.tier ?? 'medium'));
  const minI = Math.max(0, tiers.indexOf(opts.minTier ?? tiers[0]));
  let maxI = tiers.indexOf(opts.maxTier ?? tiers[tiers.length - 1]);
  if (maxI < 0) maxI = tiers.length - 1;
  maxI = Math.max(maxI, tierI);
  let locked = !!opts.lockTier || tiers.length < 2;
  let scaleI = nearestIndex(ladder, opts.scale ?? 1);
  if (ladder[scaleI] < floorFor(tierI)) scaleI = nearestIndex(ladder, floorFor(tierI));

  // ---- clock & window state
  let t = 0; // ms of frames seen
  let ignoreMs = cfg.warmupMs;
  const win = new Float32Array(WIN_MAX);
  const sorted = new Float32Array(WIN_MAX);
  let wn = 0;
  let wSpan = 0;
  let wCpu = 0;
  let wCpuN = 0;
  let wGpu = 0;
  let wGpuN = 0;
  let wCalls = 0;
  let wCallsN = 0;
  const ring = new Float32Array(RING);
  let ringN = 0;
  let ringPos = 0;
  let sinceDetect = 0;

  // ---- refresh / budget
  let refreshHz = opts.refreshHz > 0 ? opts.refreshHz : 0;
  let refreshFixed = refreshHz > 0;
  let lastDetected = 0;
  let hints = {};
  let cap = 0;
  let budget = 1000 / 60;
  const recomputeBudget = () => {
    const fps = Math.min(refreshHz || 60, cfg.targetFps || Infinity, cap || Infinity);
    budget = 1000 / Math.max(10, fps);
  };
  recomputeBudget();

  // ---- decisions
  let badWindows = 0;
  let okMs = 0;
  let cool = 0;
  let pending = null; // the change whose effect the next window verifies: { kind, from, preMean, expected }
  let noGain = 0;
  let baseScaleI = scaleI; // the scale before a run of no-gain steps
  let stableMs = 0;
  let stableSaved = false;
  let settledMs = 0; // windows judged at this rung since the last change, whatever their ratio (the `settled` report)
  let sharpenUntil = -1e9; // a sharper rung cost frame time: not tried again until then
  let callOver = 0;
  let lastUpAt = -1e9;
  let lastUpRef = 0; // the mean frame time at the stable rung just before the last up-step
  let failRef = 0; // ...and, after that up-step failed, the reference the load must drop below (x forgiveRatio) before the rung is tried again
  let failScaleI = -1;
  let calmMs = 0;
  let futileUntil = -1e9; // scale steps are pointless until then (see futileMs)
  let futileCount = 0;
  let futileM = 0; // the frame time when the pause began: only a clearly WORSE load (x1.3) ends it early
  const probeFail = new Uint8Array(ladder.length);
  const tierFail = new Uint8Array(tiers.length);
  if (opts.failedTiers) for (const f of opts.failedTiers) if (tiers.indexOf(f) >= 0) tierFail[tiers.indexOf(f)] = cfg.maxTierFailures;
  const counts = { scaleDown: 0, scaleUp: 0, tierDown: 0, tierUp: 0, reverts: 0, hitches: 0, discontinuities: 0, windows: 0, floorBreaches: 0, slideshows: 0, headroom: 0, sharpen: 0 };
  // ---- the floor: the slow-frame share over the last ~floorWindowMs (a ring of per-window counts), the last breach, the run of slideshow frames
  const FL = 16;
  const flSpan = new Float32Array(FL);
  const flKept = new Uint16Array(FL);
  const flOver = new Uint16Array(FL);
  const flSum = new Float32Array(FL); // the kept frames' ms (the ~2 s mean, judged alone under a cap the loop could not pace on whole refresh intervals)
  let vsyncMs = 0; // the display's refresh interval as the loop measured it from every rAF tick (0 = unknown): see vsync()
  let flPos = 0;
  let lastBreachAt = -1e9;
  let slideRun = 0;
  let holdLeft = cfg.warmupMs; // explicit holds (warm-up, hold(), a tier change): a slideshow inside one is the load, not the machine
  // the rung above, reported through onHeadroom on this tier (-1 none): a PENDING PROMOTION. The game remembered it for the next session; onStable says so
  // (`info.promotion`) so a later stable report of this tier does not overwrite it (a 60 fps scale dip and its way back re-arm onStable). Cleared by any tier
  // change and by a floor breach on this tier (the tier above would not hold the floor either: the next stable report writes this tier back)
  let headroomFired = -1;
  const clearFloor = () => {
    flKept.fill(0);
    flPos = 0;
  };
  const history = [];
  let last = { ratio: 0, mean: 0, cpu: -1, gpu: -1, calls: -1, slowFrac: 0 };
  let prevRatio = 0; // the previous window's ratio at this rung (0 after any change): tierDownRatio needs two windows in a row
  let steadyRatio = 0; // min(this window's ratio, the previous one's): what tierDownRatio judges
  let lastReason = 'start';

  const log = (kind, from, to, reason, ratio) => {
    lastReason = `${kind} ${from} -> ${to}: ${reason}`;
    history.push({ t: Math.round(t), kind, from, to, reason, ratio: Math.round(ratio * 100) / 100 });
    if (history.length > 24) history.shift();
  };

  const resetWindow = () => {
    wn = 0;
    wSpan = 0;
    wCpu = wCpuN = wGpu = wGpuN = wCalls = wCallsN = 0;
  };
  const skip = (ms = 300) => {
    ignoreMs = Math.max(ignoreMs, ms);
    resetWindow();
    clearFloor();
    badWindows = 0;
    okMs = 0;
    pending = null;
    prevRatio = 0;
  };
  /**
   * The game / the loop says the next frames are not evidence (a tab shown again, a resize, a rebuild): skip them like a hold, and the slideshow rule starts
   * counting again (the first frames after a tab resume or a canvas re-allocation are often long: three of them are not a machine drawing a few frames a second).
   * (frame() skips a single long frame through `skip` instead: that one must not open a hold, or a real slideshow would never be seen.)
   */
  const discontinuity = (ms = 300) => {
    skip(ms);
    holdLeft = Math.max(holdLeft, ms);
    slideRun = 0;
  };
  /** The floor interval in ms (0 = no floor): 1000 / floorFps, or the cap's own interval when a cap BELOW the floor rate is in force (the player asked for it). */
  const floorMsNow = () => {
    if (!(cfg.floorFps > 0)) return 0;
    const base = 1000 / cfg.floorFps;
    return cap > 0 ? Math.max(base, 1000 / cap) : base;
  };
  /** A frame cap at (or under) the floor rate is in force (the player's 30, or a battery / data-saver hint). */
  const cappedAtFloor = () => cfg.floorFps > 0 && cap > 0 && cap <= cfg.floorFps * 1.1;
  /** A floor failure is evidence for the next sessions (tier memory) only outside a cap at the floor rate and after the start has settled (floorSettleMs). */
  const floorFailPersists = () => !cappedAtFloor() && t >= cfg.floorSettleMs;
  /** The refresh interval the floor test quantises with: the loop's measurement, else the governor's own detection (not under a cap: it sees capped frames only). */
  const refreshMsNow = () => (vsyncMs > 0 ? vsyncMs : refreshHz > 0 && !(cap > 0) ? 1000 / refreshHz : 0);
  /**
   * How far over the floor interval `fl` a frame may last and still count as AT the floor: the rAF timestamp jitter (`floorJitterMs`), and on a known refresh
   * interval R up to a quarter of R, but never past the middle of the gap to the first whole-interval frame that is really over (60 Hz: 33.33 ms is at the floor,
   * 50 ms is over: allows 4.2 ms; 144 Hz: 34.7 ms (5 intervals, 28.8 fps) is over: allows 1 ms; a 59.94 Hz panel's 33.37 ms is at the floor).
   */
  const floorTolMs = (fl, R) => {
    let tol = cfg.floorJitterMs;
    if (R > 0) {
      const fit = Math.floor(fl / R + 0.02); // whole refresh intervals that fit in the floor interval (+2 %: a 59.94 Hz panel)
      tol = Math.max(tol, Math.min(0.25 * R, ((fit + 1) * R - fl) / 2));
    }
    return tol;
  };

  const fire = {
    scale: (info) => opts.onScale?.(ladder[scaleI], info),
    tier: (info) => opts.onTier?.(tiers[tierI], info),
  };

  function setScaleIndex(i, kind, reason, ratio, settle = cfg.settleMs) {
    const from = ladder[scaleI];
    scaleI = i;
    cool = kind === 'up' ? 1500 : 600;
    ignoreMs = Math.max(ignoreMs, settle);
    resetWindow();
    clearFloor();
    badWindows = 0;
    okMs = 0;
    stableMs = 0;
    stableSaved = false;
    settledMs = 0;
    callOver = 0;
    prevRatio = 0;
    log(kind === 'up' ? 'scale-up' : 'scale-down', from, ladder[i], reason, ratio);
    fire.scale({ reason, from, ratio, kind });
    return CHANGE_SCALE;
  }

  function setTierIndex(i, scaleTo, kind, reason, ratio) {
    const from = tiers[tierI];
    tierI = i;
    scaleI = scaleTo;
    cool = cfg.tierWarmupMs;
    ignoreMs = Math.max(ignoreMs, cfg.tierWarmupMs);
    holdLeft = Math.max(holdLeft, cfg.tierWarmupMs);
    headroomFired = -1;
    resetWindow();
    clearFloor();
    badWindows = 0;
    okMs = 0;
    noGain = 0;
    stableMs = 0;
    stableSaved = false;
    settledMs = 0;
    callOver = 0;
    probeFail.fill(0);
    failRef = 0;
    failScaleI = -1;
    baseScaleI = scaleI;
    prevRatio = 0;
    log(kind === 'up' ? 'tier-up' : 'tier-down', from, tiers[i], reason, ratio);
    fire.tier({ reason, from, ratio, kind, scale: ladder[scaleI] });
    return CHANGE_TIER;
  }

  /**
   * One tier down (`force`: a breach of the floor, which overrides `tierDownRatio`, and jumps as many tiers as the measured frame needs: a machine at 5 fps
   * does not pay for three tier switches in a row). A tier left because of the floor is marked failed (no tier up back to it in this session; onTierFailed
   * lets the game remember it).
   */
  function tierDown(reason, ratio, restoreScaleI = -1, force = false, m = 0) {
    if (locked || tierI <= minI) return CHANGE_NONE;
    if (!force && Math.min(ratio, steadyRatio) < cfg.tierDownRatio) return CHANGE_NONE;
    let next = tierI - 1;
    const floorMs = floorMsNow();
    if (force && floorMs > 0 && m > 0) {
      const need = m / (floorMs * 0.8); // how many times cheaper the frame must get to sit 20 % under the floor interval
      while (next > minI && costOf(next) / costOf(tierI) > 1 / need) next--;
    }
    let to = restoreScaleI >= 0 ? restoreScaleI : nearestIndex(ladder, Math.min(1, ladder[scaleI] / Math.sqrt(Math.max(0.2, costOf(next) / costOf(tierI)))));
    to = Math.min(to, nearestIndex(ladder, floorFor(next))); // never below the new tier's floor (ladder is descending: smaller index = larger scale)
    if (ladder[to] < floorFor(next)) to = nearestIndex(ladder, floorFor(next));
    if (force) {
      const left = tierI;
      tierFail[left] = Math.max(tierFail[left], cfg.maxTierFailures); // this session: no climbing back (no ping-pong)
      // the next sessions (tier memory, 7 days): not from frames paced by a cap at the floor rate (they say little about what the tier costs uncapped), nor from
      // the first seconds after the load (floorSettleMs)
      if (floorFailPersists()) opts.onTierFailed?.(tiers[left], { ratio, floor: true });
    }
    pending = { kind: 'tier', from: tierI };
    counts.tierDown++;
    return setTierIndex(next, to, 'down', reason, ratio);
  }

  /**
   * One rung of resolution back for a frame the MAIN THREAD fills (floor on only): `sharpenCpuShare` of the frame or more on the main thread, and (with a GPU
   * timer) the GPU at the sharper rung still under it. Verified by the next window (sharpenCostRatio): a rung that costs frame time is undone.
   */
  function sharpen(m, ratio, cpuMean, gpuMean) {
    if (!(cfg.floorFps > 0) || scaleI === 0 || t < sharpenUntil) return CHANGE_NONE;
    // the main thread fills the frame: its share, or (vsync: a 40 ms main thread is a 50 ms frame on 60 Hz) all but at most one refresh interval of it
    // (unknown: the longest common one, 48 Hz). A frame that only looks so (a GPU-bound tail inside that interval) is caught by the verification
    const R = refreshMsNow() || 1000 / 48;
    if (!(cpuMean >= m * cfg.sharpenCpuShare || (cpuMean >= m * 0.5 && m - cpuMean <= R + 0.5))) return CHANGE_NONE;
    const up = scaleI - 1;
    if (gpuMean > 0 && gpuMean * cfg.gpuTimerBias * (ladder[up] / ladder[scaleI]) ** 2 > cpuMean * 0.9) return CHANGE_NONE;
    pending = { kind: 'sharpen', from: scaleI, preMean: m };
    baseScaleI = up;
    noGain = 0;
    counts.sharpen++;
    counts.scaleUp++;
    return setScaleIndex(up, 'up', `cpu bound (cpu ${cpuMean.toFixed(1)} ms of ${m.toFixed(1)} ms): fewer pixels buy nothing, sharpness back`, ratio);
  }

  function stepDown(m, ratio, cpuMean, gpuMean, windowDur, force = false) {
    // a down step soon after a probe up means that rung does not hold: remember it (and the load it failed under)
    if (t - lastUpAt < 30000 && scaleI > 0) {
      probeFail[scaleI] = Math.min(255, probeFail[scaleI] + 1);
      failRef = lastUpRef;
      failScaleI = scaleI + 1;
    }
    const floor = floorFor(tierI);
    // the main thread alone fills the frame (or the whole budget): fewer pixels cannot fit this tier into it
    const cpuBound = cpuMean >= 0 && cpuMean > Math.min(m * 0.8, budget) && !(gpuMean >= 0 && gpuMean > cpuMean);
    if (cpuBound) {
      // the main thread, not the pixels, is the limit: resolution cannot help; the tier is the lever (restore any sharpness a no-gain run cost).
      // With no lower tier to give (locked / lowest) fall through and try the scale anyway: the cpu reading is only a hint, the no-gain check decides.
      const r = tierDown(`${force ? 'floor: ' : ''}cpu bound (cpu ${cpuMean.toFixed(1)} ms of ${m.toFixed(1)} ms)`, ratio, noGain > 0 ? baseScaleI : scaleI, force, m);
      if (r) return r;
      // no tier step for it (the lowest tier, a locked one, or tierDownRatio kept it): a lower resolution only blurs a main-thread-bound frame. Give it back
      const s = sharpen(m, ratio, cpuMean, gpuMean);
      if (s) return s;
    }
    // far under the floor (under half of it: a machine at 12 fps): the tier, not a few rungs of resolution, is the lever
    const floorMs = floorMsNow();
    if (force && floorMs > 0 && m > floorMs * 2) {
      const r = tierDown(`floor: ${m.toFixed(1)} ms is under half the floor rate`, ratio, -1, true, m);
      if (r) return r;
    }
    // the resolution was just shown not to help and nothing else can be given: stay put (only a severe overload that is clearly WORSE than the one the pause
    // began with tries again before it is over: a steady severe load retried every window and pumped). The
    // floor does NOT skip this pause: at the lowest tier a scale step that bought nothing, retried every window, pumped the resolution 0.85 -> 0.5 -> 0.85
    // every two seconds on the real GPU (and on a direct tier every step is a canvas re-size); the tier steps above it are taken before this check.
    // Only with a floor (floorFps > 0): without one (Autowala) a steady severe load still ends the pause, exactly as before the floor work.
    if (t < futileUntil && (ratio < cfg.severeRatio || (cfg.floorFps > 0 && m < futileM * 1.3))) return CHANGE_NONE;
    if (ladder[scaleI] > floor + 1e-6) {
      const wanted = ladder[scaleI] * Math.sqrt(Math.min(1, (budget * 0.9) / m));
      let to = nearestIndex(ladder, wanted);
      if (to <= scaleI) to = scaleI + 1; // always at least one rung
      while (ladder[to] < floor - 1e-6 && to > scaleI + 1) to--;
      if (ladder[to] < floor - 1e-6) to = scaleI;
      if (to !== scaleI) {
        if (noGain === 0) baseScaleI = scaleI;
        pending = { kind: 'down', preMean: m, expected: 1 - (ladder[to] / ladder[scaleI]) ** 2 };
        counts.scaleDown++;
        return setScaleIndex(to, 'down', `mean ${m.toFixed(1)} ms vs budget ${budget.toFixed(1)} ms`, ratio);
      }
    }
    return tierDown(`${force ? 'floor: ' : ''}scale floor ${floor} reached, still ${m.toFixed(1)} ms vs ${budget.toFixed(1)} ms`, ratio, -1, force, m);
  }

  function tryUp(m, load, span) {
    if (cool > 0) return CHANGE_NONE;
    if (scaleI > 0) {
      const up = scaleI - 1;
      if (probeFail[up] >= cfg.maxProbeFailures) return CHANGE_NONE; // this rung failed twice: the model is wrong here, stay put until the load changes
      const predicted = load * (ladder[up] / ladder[scaleI]) ** 2;
      // on a display faster than the budget (144 Hz, 60 fps target) a frame can only take whole multiples of the refresh interval: 14.3 ms of work lands on 20.8 ms
      const interval = 1000 / (refreshHz || 60);
      const vsyncSlots = Math.max(1, Math.floor((budget * 1.08) / interval));
      const confident = predicted <= Math.min(budget * cfg.upRatio, vsyncSlots * interval * 0.95);
      if (confident && okMs >= cfg.upHoldMs) {
        pending = { kind: 'up', mode: 'confirmed', from: scaleI, refMean: m };
        lastUpAt = t;
        lastUpRef = m;
        counts.scaleUp++;
        return setScaleIndex(up, 'up', `predicted ${predicted.toFixed(1)} ms fits ${budget.toFixed(1)} ms`, m / budget);
      }
      const hold = cfg.probeHoldMs * 2 ** Math.min(4, probeFail[up]);
      if (!confident && probeFail[up] < cfg.maxProbeFailures && okMs >= hold && m <= budget * cfg.okRatio) {
        pending = { kind: 'up', mode: 'probe', from: scaleI, refMean: m };
        lastUpAt = t;
        lastUpRef = m;
        counts.scaleUp++;
        return setScaleIndex(up, 'up', `probe (frame time pinned at ${m.toFixed(1)} ms, no visible headroom)`, m / budget);
      }
      return CHANGE_NONE;
    }
    // top rung: consider a better tier
    if (locked || tierI >= maxI || tierFail[tierI + 1] >= cfg.maxTierFailures) return CHANGE_NONE;
    if (okMs < cfg.tierUpHoldMs) return CHANGE_NONE;
    if (cfg.floorFps > 0 && t - lastBreachAt < cfg.floorQuietMs) return CHANGE_NONE; // the floor was breached a moment ago: not the time to ask for more
    const predicted = load * (costOf(tierI + 1) / costOf(tierI));
    const tInterval = 1000 / (refreshHz || 60);
    const tSlots = Math.max(1, Math.floor((budget * 1.08) / tInterval));
    const floorMs = floorMsNow();
    if (predicted <= Math.min(budget * cfg.tierUpRatio, tSlots * tInterval * 0.95) && (!floorMs || predicted <= floorMs * cfg.floorUpRatio)) {
      // the game may refuse a switch now (Tiffin: a tier whose shader programs are not built yet holds the picture still for seconds): it is told about the
      // headroom instead, once per rung after `headroomHoldMs` of calm, and can remember it for the next session
      if (opts.canTierUp && !opts.canTierUp(tiers[tierI + 1])) {
        if (headroomFired !== tierI + 1 && okMs >= (cfg.headroomHoldMs ?? cfg.tierUpHoldMs)) {
          headroomFired = tierI + 1;
          counts.headroom++;
          opts.onHeadroom?.(tiers[tierI + 1], { from: tiers[tierI], predicted, budgetMs: budget, scale: ladder[scaleI] });
        }
        return CHANGE_NONE;
      }
      pending = { kind: 'tierUp', from: tierI };
      lastUpAt = t;
      counts.tierUp++;
      return setTierIndex(tierI + 1, scaleI, 'up', `predicted ${predicted.toFixed(1)} ms fits ${budget.toFixed(1)} ms`, m / budget);
    }
    return CHANGE_NONE;
  }

  /** Closes the current window and decides. */
  function evaluate() {
    const n = wn;
    // median (insertion sort into scratch: no allocation)
    for (let i = 0; i < n; i++) {
      const v = win[i];
      let j = i - 1;
      while (j >= 0 && sorted[j] > v) {
        sorted[j + 1] = sorted[j];
        j--;
      }
      sorted[j + 1] = v;
    }
    const median = sorted[n >> 1];
    const hitchAt = Math.max(cfg.hitchFactor * median, cfg.hitchMinMs);
    const floorMs = floorMsNow();
    // a frame counts as over the floor beyond this (see floorTolMs); under a cap at the floor rate with no refresh interval known the loop may alternate whole
    // intervals around the cap's (75 Hz, cap 30: 40 / 26.7 ms, mean 33.3): only the ~2 s mean is judged then
    const capFloor = floorMs > 0 && cappedAtFloor();
    const meanOnly = capFloor && !(vsyncMs > 0);
    const overAt = floorMs > 0 && !meanOnly ? floorMs + floorTolMs(floorMs, refreshMsNow()) : Infinity;
    let sum = 0;
    let k = 0;
    let slow = 0;
    let overFloor = 0;
    for (let i = 0; i < n; i++) {
      const v = win[i];
      if (v > hitchAt) continue;
      sum += v;
      k++;
      if (v > budget * 1.3) slow++;
      if (v > overAt) overFloor++;
    }
    counts.hitches += n - k;
    const span = wSpan;
    const cpuMean = wCpuN ? wCpu / wCpuN : -1;
    const gpuMean = wGpuN ? wGpu / wGpuN : -1;
    const callsMean = wCallsN ? wCalls / wCallsN : -1;
    const hadGpu = wGpuN > 0;
    resetWindow();
    if (!k) return CHANGE_NONE;
    counts.windows++;
    settledMs += span;
    const m = sum / k;
    const ratio = m / budget;
    steadyRatio = Math.min(ratio, prevRatio);
    prevRatio = ratio;
    const slowFrac = slow / k;
    // ---- 0. the floor: the mean under the floor rate, or too many frames over its interval while the frame is generally heavy
    let floorBreach = false;
    if (floorMs > 0) {
      flSpan[flPos] = span;
      flKept[flPos] = k;
      flOver[flPos] = overFloor;
      flSum[flPos] = sum;
      flPos = (flPos + 1) % FL;
      let sp = 0;
      let kk = 0;
      let oo = 0;
      let ss = 0;
      for (let i = 0, p = flPos; i < FL; i++) {
        p = (p - 1 + FL) % FL;
        if (!flKept[p]) break;
        sp += flSpan[p];
        kk += flKept[p];
        oo += flOver[p];
        ss += flSum[p];
        if (sp >= cfg.floorWindowMs) break;
      }
      // the mean under the floor rate (beyond floorMeanSlack: a frame of exactly the interval IS 30 fps). When only the mean is judged (a capped pace the loop
      // could not put on whole intervals), a 400 ms window may hold one refresh interval more than its share (<= 21 ms over >= 12 frames: under 6 % of the
      // interval): the window is judged with `floorCapMeanSlack`, the ~2 s mean with the plain slack
      const meanBreach = meanOnly
        ? m > floorMs * cfg.floorCapMeanSlack || (sp >= cfg.floorWindowMs * 0.75 && kk > 0 && ss / kk > floorMs * cfg.floorMeanSlack)
        : m > floorMs * cfg.floorMeanSlack;
      // the slow-frame share needs a sample worth the name: at least half the floor window of frames (the record restarts at every change) and three frames over
      // (measured with vsync on: two 50 ms hitches among the 15 frames right after a scale step were "13 %", and dropped a 47 fps tier cold)
      const slowShare = kk >= 15 && sp >= cfg.floorWindowMs * 0.5 && oo >= 3 && oo / kk > cfg.floorSlowFrac;
      floorBreach = meanBreach || (slowShare && m > floorMs * cfg.floorHeavyRatio);
      if (floorBreach) {
        counts.floorBreaches++;
        lastBreachAt = t;
        if (headroomFired > tierI) {
          headroomFired = -1;
          stableSaved = false;
        }
      }
    }
    // headroom estimate: with BOTH sides measured (cpu submit + gpu timer) the real load can be far below a vsync-pinned frame time.
    // cpuMs alone says nothing about the GPU, so without gpuMs the frame time itself is the load.
    const busy = (hadGpu && cpuMean >= 0 ? Math.max(cpuMean, gpuMean * cfg.gpuTimerBias) : gpuMean * cfg.gpuTimerBias);
    const load = busy > 0 ? Math.min(m, busy * 1.05) : m;
    last = { ratio, mean: m, cpu: cpuMean, gpu: gpuMean, calls: callsMean, slowFrac };

    // ---- 1. verify the last change
    if (pending) {
      const p = pending;
      pending = null;
      if (p.kind === 'up') {
        if (ratio > cfg.probeRevertRatio) {
          probeFail[p.from - 1 >= 0 ? p.from - 1 : 0] = Math.min(255, probeFail[p.from - 1 >= 0 ? p.from - 1 : 0] + 1);
          counts.reverts++;
          lastUpAt = -1e9;
          failRef = p.refMean || m;
          failScaleI = p.from;
          return setScaleIndex(p.from, 'down', `${p.mode} up did not hold (${ratio.toFixed(2)} x budget): reverted`, ratio);
        }
        probeFail[Math.max(0, scaleI)] = 0;
      } else if (p.kind === 'tierUp') {
        if (ratio > cfg.probeRevertRatio) {
          tierFail[tierI] = Math.min(255, tierFail[tierI] + 1);
          counts.reverts++;
          opts.onTierFailed?.(tiers[tierI], { ratio });
          const r = setTierIndex(p.from, 0, 'down', `tier up did not hold (${ratio.toFixed(2)} x budget): reverted`, ratio);
          return r;
        }
      } else if (p.kind === 'sharpen') {
        if (m > p.preMean * cfg.sharpenCostRatio + 0.5) {
          // the pixels did cost: back to the rung it came from, and no more sharpening for a while
          sharpenUntil = t + cfg.futileMs;
          baseScaleI = p.from;
          counts.reverts++;
          return setScaleIndex(p.from, 'down', `sharper rung cost frame time (${p.preMean.toFixed(1)} -> ${m.toFixed(1)} ms): reverted`, ratio);
        }
      } else if (p.kind === 'down') {
        const gain = (p.preMean - m) / p.preMean;
        if (ratio > cfg.downRatio && gain < Math.max(cfg.noGainMin, p.expected * 0.3)) {
          noGain++;
          badWindows = cfg.downWindows - 1; // the step did nothing: do not wait another window to try the next lever
          if (noGain >= 2 || ratio >= cfg.severeRatio || floorBreach) {
            // two scale steps bought (almost) nothing: the pixels are not the bottleneck. Put the sharpness back and use the tier.
            const restore = baseScaleI;
            noGain = 0;
            const r = tierDown(`${floorBreach ? 'floor: ' : ''}resolution did not help (${p.preMean.toFixed(1)} -> ${m.toFixed(1)} ms): cpu / draw-call bound`, ratio, restore, floorBreach, m);
            if (r) return r;
            futileUntil = t + cfg.futileMs * 2 ** Math.min(3, futileCount++);
            futileM = m;
            if (restore !== scaleI) return setScaleIndex(restore, 'up', 'scale restored: lowering it bought nothing and no lower tier exists', ratio);
            return CHANGE_NONE;
          }
        } else noGain = 0;
      }
    }

    // ---- 1b. the load fell well below what it was when an up-step failed: the scene changed, the failure no longer says anything
    if (failRef > 0 && scaleI === failScaleI && m < failRef * cfg.forgiveRatio) {
      probeFail.fill(0);
      failRef = 0;
      failScaleI = -1;
    }

    // ---- 2. the draw-call guard (calls do not shrink with resolution: only the tier helps)
    const callBudget = cfg.callBudgets?.[tiers[tierI]];
    if (callBudget && callsMean > callBudget && ratio > 1.0) {
      callOver += span;
      if (callOver >= cfg.callOverMs && !locked && tierI > minI) {
        callOver = 0;
        return tierDown(`${Math.round(callsMean)} draw calls over the ${tiers[tierI]} budget ${callBudget}`, ratio, noGain > 0 ? baseScaleI : -1);
      }
    } else callOver = 0;

    // ---- 3. down (a breach of the floor acts at once, whatever the ratio and the pause after a futile scale step say)
    if (ratio > cfg.downRatio || floorBreach) {
      badWindows++;
      okMs = 0;
      calmMs = 0;
      stableMs = 0;
      if (cool > 0) return CHANGE_NONE;
      const severe = ratio >= cfg.severeRatio && slowFrac >= 0.7;
      const r = severe || floorBreach || badWindows >= cfg.downWindows ? stepDown(m, ratio, cpuMean, gpuMean, span, floorBreach) : CHANGE_NONE;
      // nothing left to change for it (the lowest tier at a scale that buys nothing, a futile pause): the rung is SETTLED, over budget or not. Reported once
      // (floor on only), so a slow machine's session is remembered and the next one starts here instead of probing and starting blurry again
      if (r === CHANGE_NONE && cfg.floorFps > 0 && !stableSaved && settledMs >= cfg.stableSaveMs && !pending) {
        stableSaved = true;
        opts.onStable?.({ tier: tiers[tierI], scale: ladder[scaleI], ratio, refreshHz: refreshHz || 60, promotion: headroomFired > tierI ? tiers[headroomFired] : null, settled: true });
      }
      return r;
    }
    badWindows = 0;

    // ---- 4. calm: stable bookkeeping and up
    if (ratio <= cfg.okRatio) {
      okMs += span;
      calmMs += span;
    } else okMs = 0;
    if (ratio <= 1.1) {
      stableMs += span;
      if (!stableSaved && stableMs >= cfg.stableSaveMs && !pending) {
        stableSaved = true;
        opts.onStable?.({ tier: tiers[tierI], scale: ladder[scaleI], ratio, refreshHz: refreshHz || 60, promotion: headroomFired > tierI ? tiers[headroomFired] : null });
      }
    }
    if (calmMs >= 120000) {
      // a long calm spell forgives old failures: the scene may have changed
      for (let i = 0; i < probeFail.length; i++) if (probeFail[i] > 0) probeFail[i]--;
      calmMs = 0;
    }
    return tryUp(m, load, span);
  }

  function maybeDetectRefresh() {
    if (refreshFixed || ringN < 60) return;
    sinceDetect++;
    if (sinceDetect < (lastDetected ? 90 : 60)) return;
    sinceDetect = 0;
    const hz = detectRefreshHz(ring, Math.min(ringN, RING), cfg.minRefreshHz);
    if (!hz) return;
    if (hz === lastDetected && hz !== refreshHz) {
      // two agreeing detections: adopt
      refreshHz = hz;
      recomputeBudget();
      resetWindow();
      opts.onRefresh?.(hz);
    }
    lastDetected = hz;
  }

  const api = {
    /** One rendered frame. dtMs: time since the previous rendered frame; cpuMs: main-thread time of the frame's JS; calls: draw calls; gpuMs: GPU time (timer query). */
    frame(dtMs, cpuMs = -1, calls = -1, gpuMs = -1) {
      if (!(dtMs > 0)) return CHANGE_NONE;
      t += dtMs;
      if (cool > 0) cool -= dtMs;
      const held = holdLeft > 0; // the frame BEGAN inside a hold (the load, a tier switch, a tab resume): it says nothing about the machine
      if (holdLeft > 0) holdLeft -= dtMs;
      if (dtMs > cfg.maxDtMs) {
        counts.discontinuities++;
        if (held) slideRun = 0;
        // a run of them outside any hold is not a tab switch or a debugger: the machine draws a few frames a second. With a floor, go to the floor tier at
        // once (and its lowest scale): a slideshow must not wait for windows that never fill
        else if (cfg.floorFps > 0 && ++slideRun >= cfg.slideshowFrames) {
          slideRun = 0;
          counts.slideshows++;
          lastBreachAt = t;
          if (!locked && tierI > minI) {
            const left = tierI;
            tierFail[left] = Math.max(tierFail[left], cfg.maxTierFailures);
            if (floorFailPersists()) opts.onTierFailed?.(tiers[left], { ratio: dtMs / budget, floor: true });
            pending = null;
            counts.tierDown++;
            const r = setTierIndex(minI, nearestIndex(ladder, floorFor(minI)), 'down', `floor: slideshow (${cfg.slideshowFrames} frames over ${cfg.maxDtMs} ms in a row)`, dtMs / budget);
            skip(400);
            return r;
          }
          const fi = nearestIndex(ladder, floorFor(tierI));
          if (fi !== scaleI) {
            const r = setScaleIndex(fi, 'down', `floor: slideshow (${cfg.slideshowFrames} frames over ${cfg.maxDtMs} ms in a row)`, dtMs / budget);
            skip(400);
            return r;
          }
        }
        skip(400); // a tab switch, a long compile or a debugger pause: not evidence about the load
        return CHANGE_NONE;
      }
      slideRun = 0;
      ring[ringPos] = dtMs;
      ringPos = (ringPos + 1) % RING;
      if (ringN < RING) ringN++;
      maybeDetectRefresh();
      if (ignoreMs > 0) {
        ignoreMs -= dtMs;
        return CHANGE_NONE;
      }
      if (wn < WIN_MAX) win[wn++] = dtMs;
      wSpan += dtMs;
      if (cpuMs >= 0) {
        wCpu += cpuMs;
        wCpuN++;
      }
      if (gpuMs > 0) {
        wGpu += gpuMs;
        wGpuN++;
      }
      if (calls >= 0) {
        wCalls += calls;
        wCallsN++;
      }
      if ((wSpan < cfg.windowMs && wn < WIN_MAX) || wn < cfg.minWindowFrames) return CHANGE_NONE;
      return evaluate();
    },
    get tier() { return tiers[tierI]; },
    get tierIndex() { return tierI; },
    get scale() { return ladder[scaleI]; },
    get budgetMs() { return budget; },
    get refreshHz() { return refreshHz || 60; },
    get refreshKnown() { return refreshHz > 0; },
    get fpsCap() { return cap; },
    get locked() { return locked; },
    get stableMs() { return stableMs; },
    /** The floor interval in force (ms; 0 = no floor) and the governor time (ms of frames seen) of the last breach. */
    get floorMs() { return floorMsNow(); },
    /** The display's refresh interval as the loop measured it (ms, 0 = unknown). Only the floor test uses it: the budget and the refresh detection do not. */
    vsync(ms) {
      const v = ms > 0 && ms < 100 ? ms : 0;
      if (v === vsyncMs) return;
      vsyncMs = v;
      // the frames recorded so far were paced (a capped loop) or judged on another interval: the floor record starts again, and the frame in flight (the
      // last one of the old pace) is not judged
      if (cfg.floorFps > 0) {
        ignoreMs = Math.max(ignoreMs, 100);
        resetWindow();
        clearFloor();
      }
    },
    get vsyncMs() { return vsyncMs; },
    get lastFloorBreachAt() { return lastBreachAt; },
    get elapsedMs() { return t; },
    get lastReason() { return lastReason; },
    get history() { return history; },
    ladder,
    tiers,
    /** Ignore the next `ms` of frames (a long load, a tab switch, a level change). */
    hold(ms = 1500) {
      ignoreMs = Math.max(ignoreMs, ms);
      holdLeft = Math.max(holdLeft, ms);
      resetWindow();
      clearFloor();
      pending = null;
    },
    discontinuity,
    /** The scene changed (new area, day / night, crowd): failed probes may succeed now. */
    notifyLoadChange() {
      failRef = 0;
      failScaleI = -1;
      futileUntil = -1e9;
      futileCount = 0;
      probeFail.fill(0);
      tierFail.fill(0);
      okMs = 0;
      calmMs = 0;
    },
    /** Device hints: { batteryLow, lowPower, saveData, thermal, capFps }. Returns the resulting fps cap (0 = none). */
    setHints(h = {}) {
      hints = { ...hints, ...h };
      const next = fpsCapFromHints(hints);
      if (next !== cap) {
        cap = next;
        recomputeBudget();
        discontinuity(300);
      }
      return cap;
    },
    /** A known refresh rate (e.g. from calibration) disables detection. 0 re-enables it. */
    setRefreshHz(hz) {
      refreshFixed = hz > 0;
      refreshHz = hz > 0 ? hz : 0;
      lastDetected = 0;
      recomputeBudget();
      discontinuity(300);
    },
    /** The player picked a tier (or the app forces one): takes effect now, the governor adapts from there. `lock` keeps the tier and adapts only the scale. */
    setTier(tier, { scale = 1, lock } = {}) {
      const i = tiers.indexOf(tier);
      if (i < 0) return;
      if (lock !== undefined) locked = !!lock || tiers.length < 2;
      tierI = i;
      maxI = Math.max(maxI, i);
      scaleI = Math.max(0, nearestIndex(ladder, Math.max(scale, floorFor(i))));
      baseScaleI = scaleI;
      probeFail.fill(0);
      futileUntil = -1e9;
      futileCount = 0;
      sharpenUntil = -1e9;
      headroomFired = -1;
      settledMs = 0;
      holdLeft = Math.max(holdLeft, cfg.tierWarmupMs);
      discontinuity(cfg.tierWarmupMs);
    },
    setLock(v) { locked = !!v || tiers.length < 2; },
    /** Raise or lower the highest tier the governor may climb to. */
    setMaxTier(tier) {
      const i = tiers.indexOf(tier);
      if (i >= 0) maxI = Math.max(i, tierI);
    },
    /** Marks a tier as unable to hold the budget here (from tier memory). */
    markTierFailed(tier) {
      const i = tiers.indexOf(tier);
      if (i >= 0) tierFail[i] = cfg.maxTierFailures;
    },
    /** A snapshot for a dev panel / logs. Allocates. */
    stats() {
      const n = Math.min(ringN, RING);
      const a = Array.prototype.slice.call(ring, 0, n).sort((x, y) => x - y);
      const pct = (p) => (n ? a[Math.min(n - 1, Math.floor(n * p))] : 0);
      return {
        tier: tiers[tierI], scale: ladder[scaleI], budgetMs: budget, refreshHz: refreshHz || 60, refreshKnown: refreshHz > 0, fpsCap: cap, locked, floorMs: floorMsNow(),
        vsyncMs, floorOverMs: floorMsNow() > 0 ? (cappedAtFloor() && !(vsyncMs > 0) ? null : floorMsNow() + floorTolMs(floorMsNow(), refreshMsNow())) : 0,
        mean: n ? a.reduce((s, v) => s + v, 0) / n : 0, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99),
        lastWindow: { ...last }, counts: { ...counts }, stableMs, lastReason, probeFailures: Array.from(probeFail), tierFailures: Array.from(tierFail),
        elapsedMs: t, history: history.slice(),
      };
    },
  };
  return api;
}
