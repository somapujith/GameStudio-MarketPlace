// The loading screen never waits forever for the optional downloads (the real people, the real hands): past the deadline the session keeps the
// procedural fallback, the download is cut, and whatever still arrives is freed, never used. Fake timers, fake loads.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PEOPLE_DEADLINE_MS, startLoad, waitLoad } from './load-deadline.js';
import { runAsync, settleOrAbort } from './loader.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A load we resolve by hand; records the signal it was given and whether it was aborted. */
function manualLoad() {
  const box = { signal: null, progress: null, resolve: null, reject: null };
  box.fn = (signal, onProgress) => {
    box.signal = signal;
    box.progress = onProgress;
    return new Promise((resolve, reject) => {
      box.resolve = resolve;
      box.reject = reject;
    });
  };
  return box;
}
const lib = () => ({ dispose: vi.fn() });
/** Drive a build-step generator the way runAsync does (await yielded promises), on the fake clock. Returns { value, steps }. */
async function drive(gen) {
  const steps = [];
  for (;;) {
    const r = gen.next();
    if (r.done) return { value: r.value, steps };
    if (r.value && typeof r.value.then === 'function') {
      await vi.advanceTimersByTimeAsync(100);
      await r.value;
    } else if (r.value) steps.push(r.value);
  }
}
const clock = () => Date.now();

describe('optional downloads with a deadline', () => {
  it('arrives in time: the build gets it (adopted), nothing is freed, the loading bar moved with the real progress', async () => {
    const L = manualLoad();
    const h = startLoad(L.fn);
    await Promise.resolve();
    await Promise.resolve();
    const value = lib();
    // a scripted clock: every wait is 100 ms; the download reports 40 %, then 90 %, then arrives
    let t = 0;
    let k = 0;
    const script = [() => L.progress(0.4), null, () => L.progress(0.9), null, () => L.resolve(value)];
    const wait = async (ms) => {
      t += ms;
      script[k++]?.();
      await Promise.resolve();
      await Promise.resolve();
    };
    const steps = [];
    const gen = waitLoad(h, { deadline: PEOPLE_DEADLINE_MS, now: () => t, step: (p) => ({ label: 'people', p }), wait });
    let r;
    while (!(r = gen.next()).done) {
      if (r.value && typeof r.value.then === 'function') await r.value;
      else steps.push(r.value);
    }
    const got = r.value;
    expect(got).toBe(value);
    expect(t).toBeLessThanOrEqual(600);
    expect(h.adopted).toBe(true);
    expect(value.dispose).not.toHaveBeenCalled();
    const ps = steps.map((x) => x.p);
    expect(ps[0]).toBe(0);
    expect(ps).toContain(0.4);
    expect(ps).toContain(0.9);
    for (let i = 1; i < ps.length; i++) expect(ps[i]).toBeGreaterThanOrEqual(ps[i - 1]); // never backwards
    // giving up later (an aborted build) never frees what the build adopted: the scene owns it
    h.giveUp();
    expect(value.dispose).not.toHaveBeenCalled();
  });

  it('timeout: null after the deadline (the procedural fallback), the download is aborted, a late arrival is freed and never used', async () => {
    const L = manualLoad();
    const h = startLoad(L.fn);
    const t0 = clock();
    const { value } = await drive(waitLoad(h, { deadline: t0 + PEOPLE_DEADLINE_MS, now: clock }));
    expect(value).toBe(null);
    expect(clock() - t0).toBeGreaterThanOrEqual(PEOPLE_DEADLINE_MS);
    expect(clock() - t0).toBeLessThan(PEOPLE_DEADLINE_MS + 250);
    expect(h.gaveUp).toBe(true);
    expect(L.signal.aborted).toBe(true);
    const late = lib();
    L.resolve(late); // the library resolves anyway (its parse finished after the abort)
    await h.promise;
    expect(late.dispose).toHaveBeenCalledTimes(1);
    expect(h.value).toBe(null);
  });

  it('a stalled request (never settles) cannot hold the build past the deadline', async () => {
    const h = startLoad(() => new Promise(() => {}));
    const t0 = clock();
    const { value } = await drive(waitLoad(h, { deadline: t0 + 8000, now: clock }));
    expect(value).toBe(null);
    expect(clock() - t0).toBeLessThan(8000 + 250);
  });

  it('a failed load (offline, a 404) ends the wait at once with null and keeps the error', async () => {
    const L = manualLoad();
    const h = startLoad(L.fn);
    await Promise.resolve();
    L.reject(new Error('people: manifest 404'));
    await h.promise;
    const t0 = clock();
    const { value } = await drive(waitLoad(h, { deadline: t0 + PEOPLE_DEADLINE_MS, now: clock }));
    expect(value).toBe(null);
    expect(h.error.message).toMatch(/404/);
    expect(clock() - t0).toBe(0);
  });

  it('abort (a quit) before it arrives: the download is cut and what arrives later is freed: nothing leaks', async () => {
    const L = manualLoad();
    const h = startLoad(L.fn);
    await Promise.resolve();
    await Promise.resolve();
    h.giveUp(); // the build's undo list
    expect(L.signal.aborted).toBe(true);
    const late = lib();
    L.resolve(late);
    await h.promise;
    expect(late.dispose).toHaveBeenCalledTimes(1);
    // arrived but not adopted yet when the build is aborted: freed too
    const L2 = manualLoad();
    const h2 = startLoad(L2.fn);
    await Promise.resolve();
    await Promise.resolve();
    const v2 = lib();
    L2.resolve(v2);
    await h2.promise;
    h2.giveUp();
    expect(v2.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('runAsync honours a quit while it waits', () => {
  it('a yielded promise that never settles: the build returns null within the poll interval and its finally runs', async () => {
    let quit = false;
    let cleaned = false;
    function* build() {
      try {
        yield { label: 'people', p: 0.7 };
        yield new Promise(() => {}); // a stalled download
        yield { label: 'never', p: 1 };
        return 'built';
      } finally {
        cleaned = true;
      }
    }
    const res = runAsync(build(), { shouldAbort: () => quit });
    await vi.advanceTimersByTimeAsync(2000);
    expect(cleaned).toBe(false); // still waiting: nothing has asked it to stop
    quit = true;
    await vi.advanceTimersByTimeAsync(150);
    expect(await res).toBe(null);
    expect(cleaned).toBe(true);
  });

  it('settleOrAbort: the promise wins, or the abort does; a late rejection after the abort is swallowed', async () => {
    expect(await settleOrAbort(Promise.resolve(1), () => false)).toBe(false);
    await expect(settleOrAbort(Promise.reject(new Error('x')), () => false)).rejects.toThrow('x');
    let quit = false;
    let rej;
    const p = new Promise((_, r) => {
      rej = r;
    });
    const s = settleOrAbort(p, () => quit, 100);
    quit = true;
    await vi.advanceTimersByTimeAsync(100);
    expect(await s).toBe(true);
    rej(new Error('late')); // no unhandled rejection
    await vi.advanceTimersByTimeAsync(10);
  });
});
