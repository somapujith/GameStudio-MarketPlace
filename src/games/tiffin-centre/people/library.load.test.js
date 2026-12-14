// loadPeople over the shipped files (public/models/tiffin) with a fake fetch: the loading screen waits for the core clips and the preloaded avatars only
// (never for the `extra` clip library), the fetches can be aborted (the deadline, a quit), and the progress is real (bytes) and never goes backwards.
import { readFile } from 'node:fs/promises';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadPeople } from './library.js';

const DIR = new URL('../../../../public/models/tiffin/', import.meta.url);
const PRELOAD = ['uncle-kurta', 'abaya-hijab'];

beforeAll(() => {
  globalThis.self ??= globalThis; // GLTFLoader reads self.URL
});
afterEach(() => vi.unstubAllGlobals());

const abortError = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
/**
 * A fetch over the files on disk. `hold(url)` -> a Promise that must settle before the response is given (or null: at once); a held request honours
 * its AbortSignal like the browser's. Records every request: { url, signal }.
 */
function diskFetch(hold = () => null) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, signal: opts.signal || null });
    const gate = hold(url);
    if (gate) {
      await new Promise((resolve, reject) => {
        if (opts.signal?.aborted) return reject(abortError());
        opts.signal?.addEventListener('abort', () => reject(abortError()), { once: true });
        gate.then(resolve, reject);
      });
    }
    if (opts.signal?.aborted) throw abortError();
    try {
      const buf = await readFile(new URL(url.replace(/^mem\//, ''), DIR));
      return new Response(buf, { status: 200 });
    } catch {
      return new Response('', { status: 404 });
    }
  };
  fn.calls = calls;
  return fn;
}
const stubImages = () => vi.stubGlobal('createImageBitmap', async () => ({ width: 4, height: 4, close() {} }));
const quiet = () => {
  const w = vi.spyOn(console, 'warn').mockImplementation(() => {});
  return () => w.mockRestore();
};
const never = () => new Promise(() => {});

describe('loadPeople: what the loading screen waits for', () => {
  it('the extra clip library never holds it: a stalled extra download, the library resolves anyway; dispose cuts that download', async () => {
    stubImages();
    const fetchImpl = diskFetch((url) => (/-extra\.glb$/.test(url) ? never() : null));
    const lib = await loadPeople({ tier: 'lite', base: 'mem/', preload: PRELOAD, fetchImpl });
    expect(lib.loaded().sort()).toEqual([...PRELOAD].sort());
    expect(lib.extraLoaded()).toBe(false);
    expect(lib.hasClip('m', 'walk')).toBe(true);
    const extra = fetchImpl.calls.filter((c) => /-extra\.glb$/.test(c.url));
    expect(extra.length).toBe(2);
    lib.dispose();
    for (const c of extra) expect(c.signal.aborted).toBe(true);
  }, 30000);

  it('extra bytes already in when the avatars are: parsed behind the loading screen, as before', async () => {
    stubImages();
    const lib = await loadPeople({ tier: 'lite', base: 'mem/', preload: PRELOAD, fetchImpl: diskFetch() });
    expect(lib.extraLoaded()).toBe(true);
    lib.dispose();
  }, 30000);

  it('extra bytes arriving after the reveal: parsed only once loadRest() asks, in idle moments, then the brain may use them', async () => {
    stubImages();
    let release;
    const late = new Promise((r) => {
      release = r;
    });
    const lib = await loadPeople({ tier: 'lite', base: 'mem/', preload: PRELOAD, fetchImpl: diskFetch((url) => (/-extra\.glb$/.test(url) ? late : null)) });
    expect(lib.extraLoaded()).toBe(false);
    release();
    await new Promise((r) => setTimeout(r, 30));
    expect(lib.extraLoaded()).toBe(false); // in, but not parsed until asked (no parse in the middle of play on its own)
    lib.loadRest();
    for (let i = 0; i < 100 && !lib.extraLoaded(); i++) await new Promise((r) => setTimeout(r, 20));
    expect(lib.extraLoaded()).toBe(true);
    lib.dispose();
  }, 30000);

  it('progress is by bytes, monotone, and reaches 1', async () => {
    stubImages();
    const seen = [];
    const lib = await loadPeople({ tier: 'lite', base: 'mem/', preload: PRELOAD, fetchImpl: diskFetch(), onProgress: (p) => seen.push(p) });
    expect(seen.length).toBeGreaterThan(3);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
    expect(seen.at(-1)).toBe(1);
    expect(seen.some((p) => p > 0.2 && p < 0.9)).toBe(true);
    lib.dispose();
  }, 30000);
});

describe('loadPeople: abort (the loading screen deadline, a quit)', () => {
  it('aborted while the avatars download: rejects with AbortError at once, every fetch is cut, nothing is counted as a broken file', async () => {
    stubImages();
    const restore = quiet();
    const ctl = new AbortController();
    const fetchImpl = diskFetch((url) => (/\/people\/[^/]+\.glb$/.test(url) ? never() : null));
    const p = loadPeople({ tier: 'lite', base: 'mem/', preload: PRELOAD, fetchImpl, signal: ctl.signal });
    for (let i = 0; i < 200 && !fetchImpl.calls.some((c) => /\/people\/[^/]+\.glb$/.test(c.url)); i++) await new Promise((r) => setTimeout(r, 5));
    ctl.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    for (const c of fetchImpl.calls) if (c.signal) expect(c.signal.aborted).toBe(true);
    restore();
  }, 30000);

  it('a signal aborted before the start: nothing beyond the manifest request', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const fetchImpl = diskFetch();
    await expect(loadPeople({ tier: 'lite', base: 'mem/', preload: PRELOAD, fetchImpl, signal: ctl.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchImpl.calls.length).toBeLessThanOrEqual(1);
  });
});

describe('loadPeople: a failed avatar', () => {
  it('is not fetched again for every later customer of its role (request() rejects at once)', async () => {
    stubImages();
    const restore = quiet();
    const fetchImpl = diskFetch((url) => (/abaya-hijab/.test(url) ? Promise.reject(new Error('net::ERR_FAILED')) : null));
    const lib = await loadPeople({ tier: 'lite', base: 'mem/', preload: PRELOAD, maxResident: 6, fetchImpl });
    expect(lib.hasFailed('abaya-hijab')).toBe(true);
    const n = () => fetchImpl.calls.filter((c) => /abaya-hijab/.test(c.url)).length;
    expect(n()).toBe(1);
    await expect(lib.request('abaya-hijab')).rejects.toThrow(/failed to load before/);
    await expect(lib.request('abaya-hijab')).rejects.toThrow();
    expect(n()).toBe(1);
    lib.dispose();
    restore();
  }, 30000);
});
