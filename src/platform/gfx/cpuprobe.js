// How fast is this machine's MAIN THREAD? A ~100 ms JavaScript benchmark for the loading screen. The GPU calibration (calibrate.js) cannot answer it: its
// draw-call unit read the same on the dev laptop with and without the CPU throttled 4x (docs/people/perf-floor.md). A game whose busy frame is bound by its
// main thread (the HUD, the simulation, the scene graph, the draw submission) scales that frame with this factor to choose a start tier that holds 30 fps.
//
//   const cpu = measureCpu();            // { opsPerMs (median block), high (the best block), ms, runs }
//   const f = cpuFactor(cpu.high);       // 1 = the reference machine (the dev laptop), 4 = four times slower
//   if (f >= CLEARLY_SLOW) ...           // only a clear verdict is acted on: on a shared machine one probe read anything from 1x to 4x (see below)
//
// The work is integer hashing over a typed array plus a little float math and an object allocation (what a game's frame is made of), in BLOCKS of `blockMs`
// wall time. The verdict is the BEST block: another program competing for the CPU only ever slows a block down (on the dev laptop, shared with other builds,
// single blocks read 20 to 1980 ops / ms within a second), while a CPU-throttled thread (DevTools' setCPUThrottlingRate, an old CPU) is slow in every block.

/** ops / ms of the dev laptop's best block in the production page (AMD Ryzen 9 5900HX, headless Chrome): 3842 measured with the machine at 100 % load (Node 24
 * read ~1980 at the same time: the page's JIT does better on this loop). 3600: a little under it, so the reference machine reads ~1x. */
export const REF_OPS_PER_MS = 3600;
/** A factor at or above this is a clearly slow main thread (acted on); below it the reading is noise on a busy machine (ignored). */
export const CLEARLY_SLOW = 2;

const buf = new Uint32Array(4096);

/** One unit of work (deterministic, not optimised away: the caller keeps the result). */
function unit(seed) {
  let h = seed | 0;
  for (let i = 0; i < 64; i++) {
    h ^= buf[(h + i) & 4095];
    h = Math.imul(h, 16777619) >>> 0;
    buf[(i * 7 + h) & 4095] = h;
  }
  const o = { x: h & 255, y: (h >>> 8) & 255 };
  return h + Math.sqrt(o.x * o.x + o.y * o.y) | 0;
}

/**
 * measureCpu({ blocks = 8, blockMs = 15, now }) -> { opsPerMs (median), high (best), ms, runs: [ops / ms per block] }. Synchronous, about blocks x blockMs of wall time.
 * Never throws; without a clock it answers the reference rate.
 */
export function measureCpu({ blocks = 8, blockMs = 15, now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) } = {}) {
  const runs = [];
  let sink = 0;
  let t0 = 0;
  try {
    t0 = now();
    for (let b = 0; b < blocks; b++) {
      const s = now();
      let n = 0;
      let e = s;
      do {
        for (let k = 0; k < 32; k++) sink = unit(sink + k);
        n += 32;
        e = now();
      } while (e - s < blockMs);
      runs.push(n / Math.max(0.001, e - s));
    }
  } catch {
    return { opsPerMs: REF_OPS_PER_MS, ms: 0, runs: [], sink };
  }
  const sorted = runs.slice().sort((a, b) => a - b);
  // `high`: the best block (see the header)
  const high = sorted[sorted.length - 1];
  return { opsPerMs: sorted[sorted.length >> 1] || REF_OPS_PER_MS, high: high || REF_OPS_PER_MS, ms: Math.round(now() - t0), runs: runs.map((r) => Math.round(r)), sink };
}

/** How many times slower than the reference this main thread is (bounded to [0.5, 12]; a missing reading is 1). */
export function cpuFactor(opsPerMs, ref = REF_OPS_PER_MS) {
  if (!(opsPerMs > 0)) return 1;
  return Math.min(12, Math.max(0.5, ref / opsPerMs));
}
