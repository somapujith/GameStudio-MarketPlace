// How fast is this machine's MAIN THREAD? A ~100 ms JavaScript benchmark for the loading screen. The GPU calibration (calibrate.js) cannot answer it: its
// draw-call unit read the same on the dev laptop with and without the CPU throttled 4x (docs/people/perf-floor.md). A game whose busy frame is bound by its
// main thread (the HUD, the simulation, the scene graph, the draw submission) scales that frame with this factor to choose a start tier that holds 30 fps.
//
//   const cpu = measureCpu();            // { opsPerMs (median block), high (second-best block), ms, runs }
//   const f = cpuFactor(cpu.high);       // 1 = the reference machine (the dev laptop), 4 = four times slower
//
// The work is integer hashing over a typed array plus a little float math and an object allocation (what a game's frame is made of), in BLOCKS of `blockMs`
// wall time. The result is the MEDIAN block rate: a block that lands on a GC pause or a preempted slice is an outlier either way, and a CPU-throttled page
// (DevTools' setCPUThrottlingRate suspends the thread in slices) is seen at its average speed only over blocks longer than the throttler's slice.

/** ops / ms of the dev laptop (AMD Ryzen, Chrome 14x, production build) at the reference: measured with measureCpu() on the real page. */
export const REF_OPS_PER_MS = 9000;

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
 * measureCpu({ blocks = 5, blockMs = 20, now }) -> { opsPerMs, ms, runs: [ops / ms per block] }. Synchronous, about blocks x blockMs of wall time.
 * Never throws; without a clock it answers the reference rate.
 */
export function measureCpu({ blocks = 5, blockMs = 20, now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) } = {}) {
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
  // `high`: the second-best block. Another program competing for the CPU only ever slows a block down, so the high end is the machine's own speed;
  // a throttled thread is slow in every block
  const high = sorted.length > 1 ? sorted[sorted.length - 2] : sorted[0];
  return { opsPerMs: sorted[sorted.length >> 1] || REF_OPS_PER_MS, high: high || REF_OPS_PER_MS, ms: Math.round(now() - t0), runs: runs.map((r) => Math.round(r)), sink };
}

/** How many times slower than the reference this main thread is (bounded to [0.5, 12]; a missing reading is 1). */
export function cpuFactor(opsPerMs, ref = REF_OPS_PER_MS) {
  if (!(opsPerMs > 0)) return 1;
  return Math.min(12, Math.max(0.5, ref / opsPerMs));
}
