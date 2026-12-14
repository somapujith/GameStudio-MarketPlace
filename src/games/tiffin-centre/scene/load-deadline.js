// Optional downloads the loading screen may wait for, but not forever (the real people, the real hands). A slow or stalled connection must never keep
// the game from starting: past the deadline the build gives up, aborts the download, and the session keeps the procedural fallback for good (the
// people are never mixed: a library that arrives late is freed, not used).
//
//   const h = startLoad((signal, onProgress) => loadPeople({ ..., signal, onProgress }));      // as early as possible
//   undo.push(() => h.giveUp());                                                                // an aborted build: cut it, free a late arrival
//   const lib = yield* waitLoad(h, { deadline: now() + PEOPLE_DEADLINE_MS, now, step: (p) => step('people', 0.72 + 0.06 * p) });
//   // lib === null: timed out (given up) or failed -> the fallback

/**
 * How long the loading screen waits for the real people once the stall and the street are built (ms). The download starts with the build, so on a
 * typical connection it is in before the stall is (lab: 4.8 MB lo / 6.9 MB hi of it behind the screen, 1-3 s on broadband); a phone on 4G (~10 Mbit/s)
 * needs ~3-6 s for the lo set (the street's crowd downloads alongside). 10 s after the build means 15-25 s of loading screen in all on a slow phone:
 * the most a player should look at "Calling the regulars..." for. A connection that cannot bring 3.3 MB in that time (slow 3G, a stalled request)
 * would also stutter through the rest of the session's downloads: the procedural people are the better session there.
 */
export const PEOPLE_DEADLINE_MS = 10000;
/**
 * ... unless the download is nearly in and still moving at the deadline (at least PEOPLE_GRACE_FROM of the bytes, some arriving in the last 1.5 s): it may
 * then run on for up to PEOPLE_GRACE_MS more (16 s at most in all). Measured on a 4 Mbit/s link (150 ms latency, the street's crowd downloading alongside):
 * 73 % of the people's bytes were in at 10 s. A stalled request makes no progress and still gives up at 10 s.
 */
export const PEOPLE_GRACE_MS = 6000;
export const PEOPLE_GRACE_FROM = 0.6;
/** The real hands (110 KB, started before the stall build) get at least this long when their wait begins after the people's deadline. */
export const HANDS_GRACE_MS = 1500;

/**
 * Start an optional download. `load(signal, onProgress)` -> Promise<value>. `free(value)` releases a value nobody will use (default: value.dispose()).
 * -> { progress, settled, value, error, gaveUp, adopted, giveUp(), promise }
 */
export function startLoad(load, { free = (v) => v?.dispose?.() } = {}) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const h = { progress: 0, settled: false, value: null, error: null, gaveUp: false, adopted: false, signal: ctl?.signal || null };
  const release = (v) => {
    try {
      free(v);
    } catch (err) {
      console.error('[tiffin] freeing a late download failed', err);
    }
  };
  h.promise = Promise.resolve()
    .then(() => load(h.signal, (p) => {
      if (Number.isFinite(p)) h.progress = Math.max(h.progress, Math.min(1, p));
    }))
    .then(
      (v) => {
        h.settled = true;
        if (h.gaveUp) {
          if (v) release(v); // too late (the deadline, a quit): never used, freed at once
          return null;
        }
        h.value = v ?? null;
        return h.value;
      },
      (err) => {
        h.settled = true;
        h.error = err;
        return null;
      },
    );
  /** Give up: abort the download and free what it brought unless the build adopted it (an adopted value has its owner: the scene disposes it). */
  h.giveUp = () => {
    if (h.gaveUp) return;
    h.gaveUp = true;
    ctl?.abort();
    if (h.value && !h.adopted) {
      release(h.value);
      h.value = null;
    }
  };
  return h;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A build step (generator) that waits for `h` until `deadline` (on the `now` clock): yields `step(progress)` (the loading bar) and short sleeps, so the
 * staged loader's driver can abort between them. `grace` ms more while the download is past `graceFrom` and still moving (bytes in the last 1.5 s, or
 * all in and parsing).
 * Returns the value (now the caller's: `h.adopted`) or null (failed, or timed out: `h` gave up).
 */
export function* waitLoad(h, { deadline, now, step = null, pollMs = 100, wait = sleep, grace = 0, graceFrom = PEOPLE_GRACE_FROM }) {
  let lastP = h.progress;
  let lastAt = now();
  // moving: bytes arrived in the last 1.5 s, or all of them are in (0.99: the parse that follows reports nothing, and it is local work that will end)
  const until = () => (grace > 0 && h.progress >= graceFrom && (h.progress >= 0.99 || now() - lastAt < 1500) ? deadline + grace : deadline);
  while (!h.settled && !h.gaveUp && now() < until()) {
    if (h.progress !== lastP) {
      lastP = h.progress;
      lastAt = now();
    }
    if (step) yield step(h.progress);
    yield wait(Math.max(1, Math.min(pollMs, until() - now())));
    if (h.progress !== lastP) {
      lastP = h.progress;
      lastAt = now();
    }
  }
  if (!h.settled || h.gaveUp) {
    h.giveUp();
    return null;
  }
  if (h.value) h.adopted = true;
  return h.value;
}
