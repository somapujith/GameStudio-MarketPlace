import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Group } from 'three';
import { chooseAvatars, clipSpeed, createCrowd, CROWD_DEFAULTS, crowdKnobs, loopPeriod, planClips, uploadRows } from './crowd.js';
import { QUALITY } from '../scene/quality.js';

describe('crowd knobs per tier', () => {
  it('reads the knobs from the quality table (QUALITY[tier]), the rest from the defaults of the tier its characters name', () => {
    for (const t of Object.keys(QUALITY)) {
      const q = QUALITY[t];
      const k = crowdKnobs(q);
      expect(k.tier).toBe(q.characters);
      expect(k.count).toBe(q.crowd ?? CROWD_DEFAULTS[q.characters].crowd);
      expect(k.far).toBe(q.crowdFar ?? CROWD_DEFAULTS[q.characters].crowdFar);
      expect(k.lodFar).toBeCloseTo(k.far / 4);
      expect(k.avatars).toBe(CROWD_DEFAULTS[q.characters].crowdAvatars);
    }
    expect(crowdKnobs({ characters: 'min' }).count).toBe(0); // the module's own min row: the old walkers
    expect(crowdKnobs({ characters: 'medium', crowdFar: 60, crowdLodFar: 9 })).toMatchObject({ far: 60, lodFar: 9 });
    expect(crowdKnobs(QUALITY.high).count).toBeGreaterThan(crowdKnobs(QUALITY.medium).count);
    expect(crowdKnobs(QUALITY.medium).count).toBeGreaterThan(crowdKnobs(QUALITY.low).count);
  });

  it('explicit QUALITY keys win over the defaults (the perf-floor stream may set them)', () => {
    const k = crowdKnobs({ ...QUALITY.medium, crowd: 4, crowdFrames: 9, crowdFar: 30 });
    expect(k).toMatchObject({ count: 4, frames: 9, far: 30, lodFar: 7.5, avatars: CROWD_DEFAULTS.medium.crowdAvatars });
  });

  it('every tier default is cheaper or equal going down', () => {
    const order = ['min', 'lite', 'low', 'medium', 'high'];
    for (const key of ['crowd', 'crowdFrames', 'crowdAvatars', 'crowdTex', 'crowdFrameBudget']) {
      for (let i = 1; i < order.length; i++) expect(CROWD_DEFAULTS[order[i]][key]).toBeGreaterThanOrEqual(CROWD_DEFAULTS[order[i - 1]][key]);
    }
  });

  it('builds nothing outside a browser or on a tier without a crowd', () => {
    const root = new Group();
    const c = createCrowd({ root, quality: QUALITY.medium });
    expect(c.state).toBe('off');
    expect(root.children).toHaveLength(0);
    c.update(0.016, 1, {});
    c.dispose();
    expect(createCrowd({ root, quality: { characters: 'min' } }).state).toBe('off');
  });
});

describe('avatars and clips for the crowd', () => {
  const manifest = {
    avatars: [
      { id: 'a', sex: 'm', age: 'adult', roles: ['pedestrian'], files: { lo: 'a.lo.glb' } },
      { id: 'b', sex: 'f', age: 'adult', roles: ['pedestrian'], files: { lo: 'b.lo.glb' } },
      { id: 'c', sex: 'm', age: 'child', roles: ['pedestrian'], files: { lo: 'c.lo.glb' } },
      { id: 'd', sex: 'm', age: 'elder', roles: ['uncle', 'pedestrian'], files: { lo: 'd.lo.glb' } },
      { id: 'e', sex: 'f', age: 'adult', roles: ['family'], files: { hi: 'e.glb' } },
      { id: 'x', sex: 'm', age: 'adult', roles: ['pedestrian'], files: {} },
    ],
  };
  it('prefers pedestrians, both sexes, a child and an elder when there is room', () => {
    const five = chooseAvatars(manifest, 5).map((a) => a.id);
    expect(five.slice(0, 2)).toEqual(['c', 'd']); // the child and the elder first, then by sex
    expect(five).toHaveLength(5);
    expect(five[4]).toBe('e'); // a non-pedestrian only fills the count once the pedestrians are used up
    expect(five).not.toContain('x'); // no file, never chosen
    expect(chooseAvatars(manifest, 2).map((a) => a.sex).sort()).toEqual(['f', 'm']);
    expect(chooseAvatars(manifest, 2).map((a) => a.id)).not.toContain('x');
  });

  it('plans clips in priority order within the frame budget, only what the library has', () => {
    const has = (n) => ['walk', 'idle', 'talk', 'look_around'].includes(n);
    const durOf = (n) => ({ walk: 1.2, idle: 5, talk: 7.4, look_around: 4.6 })[n];
    const plan = planClips({ has, durOf, speedOf: () => 1.01, loopOf: (n) => n !== 'look_around', fps: 20, budget: 180 });
    expect(plan.map((c) => c.name)).toEqual(['walk', 'idle', 'walk_talk', 'talk', 'look_around']);
    expect(planClips({ has, durOf, speedOf: () => 1.01, fps: 20, budget: 150 }).map((c) => c.name)).toEqual(['walk', 'idle', 'walk_talk', 'talk']);
    expect(plan[0]).toMatchObject({ frames: 24, dur: 1.2, speed: 1.01, loop: true });
    expect(plan.find((c) => c.name === 'talk').dur).toBe(4); // a 7.4 s take baked as a 4 s loop
    expect(plan.find((c) => c.name === 'look_around')).toMatchObject({ loop: false, dur: 4.6 });
    expect(plan.find((c) => c.name === 'walk_talk')).toMatchObject({ dur: 2.4, speed: 1.01, loop: true, layer: 'talk', mask: 'upper' });
    expect(plan.reduce((s, c) => s + c.frames, 0)).toBeLessThanOrEqual(180);
    const tight = planClips({ has: (n) => n !== 'talk', durOf: (n) => durOf(n) || 1.2, speedOf: () => 1, fps: 12, budget: 36 });
    expect(tight.map((c) => c.name)).toEqual(['walk', 'idle']); // idle is never dropped (a stander would freeze mid-stride): it shrinks
    expect(tight.reduce((s, c) => s + c.frames, 0)).toBeLessThanOrEqual(36);
    expect(tight[1].frames).toBeGreaterThanOrEqual(8);
  });

  it('the no-slide speed: per sex from the manifest, scaled for a child, else the root travel', () => {
    const manifest = { clips: { walk: { speed: 1.0117, bySex: { m: { speed: 1.0117 }, f: { speed: 1.2138 } } } } };
    expect(clipSpeed(manifest, 'walk', 'f', 1, 0)).toEqual({ speed: 1.2138, from: 'manifest' });
    // kid-boy: hip 0.707 against the library's 0.895: the same take covers 79 % of the ground
    expect(clipSpeed(manifest, 'walk', 'm', 0.707 / 0.895, 0).speed).toBeCloseTo(1.0117 * 0.79, 3);
    expect(clipSpeed({}, 'walk', 'm', 1, 0.98)).toEqual({ speed: 0.98, from: 'root' });
    expect(clipSpeed({}, 'walk', 'm', 1, 0)).toEqual({ speed: 1.2, from: 'none' });
  });

  it('the umbrella walk takes the umbrella take\'s LEFT arm, or phone_text\'s right arm without the extra library', () => {
    const base = { durOf: () => 1.2, speedOf: () => 1, fps: 20, budget: 400 };
    const withExtra = planClips({ ...base, has: (n) => ['walk', 'idle', 'umbrella', 'phone_text'].includes(n) }).find((c) => c.name === 'walk_umbrella');
    expect(withExtra).toMatchObject({ layer: 'umbrella', mask: 'left', hand: 'L', base: 'walk' });
    const core = planClips({ ...base, has: (n) => ['walk', 'idle', 'phone_text', 'drink'].includes(n) }).find((c) => c.name === 'walk_umbrella');
    expect(core).toMatchObject({ layer: 'phone_text', mask: 'right', hand: 'R' });
    expect(planClips({ ...base, has: (n) => ['walk', 'idle'].includes(n) }).find((c) => c.name === 'walk_umbrella')).toBeUndefined();
  });

  it('a closed loop repeats every duration, an open one a key step later', () => {
    const q = [0, 0, 0, 1];
    const closed = { duration: 1.2, channels: [{ path: 'rotation', times: [0, 0.6, 1.2], values: new Float32Array([...q, 0, 0.1, 0, 0.995, ...q]) }] };
    const open = { duration: 1.2, channels: [{ path: 'rotation', times: [0, 0.6, 1.2], values: new Float32Array([...q, 0, 0.1, 0, 0.995, 0, 0.2, 0, 0.98]) }] };
    expect(loopPeriod(closed)).toBeCloseTo(1.2);
    expect(loopPeriod(open)).toBeCloseTo(1.8);
  });
});

describe('VAT upload in row ranges', () => {
  it('queues one range a row (three uploads a range as a single-row texSubImage2D), covering exactly the texels asked', () => {
    const ranges = [];
    const tex = { image: { width: 2048 }, addUpdateRange: (start, count) => ranges.push({ start, count }), needsUpdate: false };
    uploadRows(tex, 2000, 5000); // texels 2000 .. 6999: rows 0, 1, 2, 3
    expect(tex.needsUpdate).toBe(true);
    expect(ranges.map((r) => [r.start / 4, r.count / 4])).toEqual([[2000, 48], [2048, 2048], [4096, 2048], [6144, 856]]);
    for (const r of ranges) expect(Math.floor(r.start / 4 / 2048)).toBe(Math.floor((r.start / 4 + r.count / 4 - 1) / 2048));
  });
});

// the shipped files from disk, the browser bits (a 2D canvas for the atlas, createImageBitmap) stubbed: the crowd reaches `ready` in node
describe('dispose after the crowd is ready (the quit crash)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const DIR = new URL('../../../../public/models/tiffin/', import.meta.url);
  const fetchImpl = async (url) => {
    const rel = url.replace(/^mem\//, '');
    try {
      const buf = await readFile(new URL(rel, DIR));
      return { ok: true, status: 200, json: async () => JSON.parse(buf.toString('utf8')), arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
    } catch {
      return { ok: false, status: 404 };
    }
  };
  const stubBrowser = () => {
    const ctx = { fillStyle: '', fillRect: () => {}, drawImage: () => {} };
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
    vi.stubGlobal('createImageBitmap', async () => ({ close: () => {} }));
  };

  it('a ready crowd disposes without throwing (the placeholder is freed once), twice is harmless', async () => {
    stubBrowser();
    const root = new Group();
    const c = createCrowd({ root, quality: { characters: 'lite', crowd: 2, crowdAvatars: 1, crowdFrameBudget: 16, crowdBakeMs: 200 }, base: 'mem/', fetchImpl });
    expect(root.getObjectByName('street-crowd-warm')).toBeTruthy();
    for (let i = 0; i < 400 && !c.ready && !c.failed; i++) {
      c.update(0.016, i * 0.016, {});
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(c.failed).toBe(false);
    expect(c.ready).toBe(true);
    expect(root.getObjectByName('street-crowd-warm')).toBeUndefined(); // the ready step freed the placeholder
    expect(() => c.dispose()).not.toThrow();
    expect(() => c.dispose()).not.toThrow();
    expect(root.children).toHaveLength(0);
  }, 30000);

  it('dispose cuts the downloads still in flight (a stalled request does not outlive the street), quietly', async () => {
    stubBrowser();
    const signals = [];
    const held = (url, opts) => {
      signals.push(opts?.signal);
      return new Promise((_, reject) => opts?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const c = createCrowd({ root: new Group(), quality: { characters: 'lite', crowd: 2, crowdAvatars: 1 }, base: 'mem/', fetchImpl: held });
    await new Promise((r) => setTimeout(r, 0));
    expect(signals.length).toBe(1);
    expect(signals[0].aborted).toBe(false);
    c.dispose();
    expect(signals[0].aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(c.failed).toBe(false);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a crowd disposed while it loads frees the placeholder once and never finishes', async () => {
    stubBrowser();
    const root = new Group();
    const c = createCrowd({ root, quality: { characters: 'lite', crowd: 2, crowdAvatars: 1, crowdFrameBudget: 16 }, base: 'mem/', fetchImpl });
    expect(() => c.dispose()).not.toThrow();
    expect(root.children).toHaveLength(0);
    for (let i = 0; i < 20; i++) {
      c.update(0.016, i * 0.016, {});
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(c.ready).toBe(false);
    expect(() => c.dispose()).not.toThrow();
  });
});

describe('the crowd files come from this site (?tccrowdbase)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const firstUrl = async (search) => {
    vi.stubEnv('DEV', false); // a production build
    vi.stubGlobal('location', { search });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    const urls = [];
    const c = createCrowd({ root: new Group(), quality: { characters: 'lite', crowd: 2, crowdAvatars: 1 }, fetchImpl: async (u) => {
      urls.push(u);
      return { ok: false, status: 404 };
    } });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (let i = 0; i < 5 && !urls.length; i++) await new Promise((r) => setTimeout(r, 0));
    c.dispose();
    warn.mockRestore();
    return urls[0];
  };
  it('a production build ignores another host (protocol-relative or absolute) and keeps a same-origin folder', async () => {
    expect(await firstUrl('?tccrowdbase=//evil.example/x/')).toMatch(/^\/models\/tiffin\/people\/manifest\.json$/);
    expect(await firstUrl('?tccrowdbase=https%3A%2F%2Fevil.example%2F')).toMatch(/^\/models\/tiffin\//);
    expect(await firstUrl('?tccrowdbase=/alt/files')).toBe('/alt/files/people/manifest.json');
  });
});
