// loadPeople({ tier, cfg, base }) -> Promise<PeopleLib>: the Rocketbox people of Tiffin Centre (docs/people/PLAN.md, runtime contract).
//
// ONE GLTFLoader for everything. The manifest and the core animation libraries (m / f) load first; then the avatars the loading screen should hold (every
// one a shift can bring when they fit the budget, else one per role); the rest, and the `extra` libraries, load lazily after the reveal (`lib.idle()`,
// one file at a time) and their textures are uploaded to the GPU one per frame (`lib.tick()`) BEFORE the avatar can be spawned, so no frame of play pays a
// texture upload or a parse in one piece.
//
// Every avatar draws with ONE material program: the materials of the files are replaced by MeshStandardMaterial of one fixed shape (a colour map, a normal
// map on `hi`, roughness, metalness 0, front faces; a 1 px stand-in texture where a file lacks one, so the program key never differs), plus the skinned
// depth program of the shadow pass. An alpha-tested primitive (hair cards) gets the second, alpha-tested variant (DoubleSide).
//
// Textures embedded in a GLB are decoded with createImageBitmap(Blob) directly instead of GLTFLoader's default fetch() of a blob: URL: the site's CSP
// (`connect-src 'self'`) refuses fetch() of blob: URLs in production, which would leave every person untextured. Meshopt-compressed files need WebAssembly
// (`script-src` without 'wasm-unsafe-eval' refuses it): they are refused with a clear error (the files are not compressed).
import { Color, DataTexture, DoubleSide, FrontSide, LinearSRGBColorSpace, MeshStandardMaterial, NoColorSpace, RGBAFormat, SRGBColorSpace, UnsignedByteType, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BlobImagePlugin } from './blob-images.js';
import { MANIFEST_PATH, SHIFT_ROLES, clipMetaFor, avatarUrl, libraryUrls, parseManifest, peopleKnobs, pickAvatar, shiftAvatars, joinUrl } from './manifest.js';
import { hipScale, libraryClips, pelvisHeight, scalePelvis } from './clips.js';
import { B, boneKey } from './bones.js';
import { createPerson } from './person.js';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** The default URL of the people files: Vite's base + models/tiffin/. */
export function defaultBase() {
  let b = '/';
  try {
    b = import.meta.env?.BASE_URL || '/';
  } catch {
    b = '/';
  }
  return joinUrl(b, 'models/tiffin/');
}

/** Peek at a GLB's JSON chunk: { extensionsUsed, extensionsRequired } (meshopt needs the decoder). Null for anything that is not a GLB. */
export function glbInfo(buffer) {
  try {
    const dv = new DataView(buffer);
    if (dv.getUint32(0, true) !== 0x46546c67) return null; // 'glTF'
    const len = dv.getUint32(12, true);
    if (dv.getUint32(16, true) !== 0x4e4f534a) return null; // 'JSON'
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, len)));
    return { extensionsUsed: json.extensionsUsed || [], extensionsRequired: json.extensionsRequired || [] };
  } catch {
    return null;
  }
}
const needsMeshopt = (info) => !!info && info.extensionsUsed.some((e) => /meshopt/i.test(e));

export { BlobImagePlugin }; // (people/blob-images.js: the hands use it too)

const tiny = (rgba, srgb) => {
  const t = new DataTexture(new Uint8Array(rgba), 1, 1, RGBAFormat, UnsignedByteType);
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.needsUpdate = true;
  return t;
};

/**
 * Replace the file's materials by the one canonical shape (see the head comment) and set every mesh up for the scene's own culling: frustumCulled off
 * (a skinned mesh's bounds are its bind pose: three would cull a walking person by the wrong box), shadows per the tier. Strips attributes no program
 * reads (vertex colours). Returns { meshes, materials, textures, tris }.
 */
export function canonicalize(root, { variant = 'hi', shadows = true, flat } = {}) {
  const meshes = [];
  const materials = [];
  const textures = new Set();
  let tris = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    meshes.push(o);
    const src = o.material;
    const alpha = !!(src && (src.alphaTest > 0 || src.transparent));
    const map = src?.map || flat.white;
    let normalMap = null;
    if (variant === 'hi') normalMap = src?.normalMap || flat.normal;
    if (map !== flat.white) map.colorSpace = SRGBColorSpace;
    if (normalMap && normalMap !== flat.normal) normalMap.colorSpace = NoColorSpace;
    const m = new MeshStandardMaterial({
      name: alpha ? 'people-alpha' : 'people',
      map,
      normalMap,
      roughness: Math.min(0.95, Math.max(0.45, src?.roughness ?? 0.7)),
      metalness: 0,
      side: alpha ? DoubleSide : FrontSide,
      alphaTest: alpha ? 0.5 : 0,
      transparent: false,
      vertexColors: false,
    });
    m.color = new Color(1, 1, 1);
    if (src && src !== m) {
      // the file's other maps (specular, occlusion ...) are not used: free them with the material
      for (const k of ['specularIntensityMap', 'specularColorMap', 'aoMap', 'emissiveMap', 'roughnessMap', 'metalnessMap']) if (src[k] && src[k] !== map && src[k] !== normalMap) src[k].dispose?.();
      src.dispose?.();
    }
    o.material = m;
    materials.push(m);
    if (map !== flat.white) textures.add(map);
    if (normalMap && normalMap !== flat.normal) textures.add(normalMap);
    const g = o.geometry;
    for (const a of ['color', 'color_1', '_color_1', 'tangent']) if (g.getAttribute(a)) g.deleteAttribute(a);
    tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    o.frustumCulled = false;
    o.castShadow = !!shadows;
    o.receiveShadow = true;
  });
  return { meshes, materials, textures: [...textures], tris: Math.round(tris) };
}

/** World-space height of the pelvis in the rest pose (the hip height the clips' pelvis track is measured against). */
function restHip(root) {
  root.updateMatrixWorld(true);
  const p = root.getObjectByName(B.pelvis);
  if (!p) return 0;
  return p.getWorldPosition(new Vector3()).y;
}

/** Head-top height of an avatar (bind pose, metres above the feet): the bounding box of the skinned geometry in its rest placement. */
function restHeight(root) {
  root.updateMatrixWorld(true);
  const head = root.getObjectByName(B.head);
  if (!head) return 0;
  return head.getWorldPosition(new Vector3()).y + 0.12;
}

/**
 * loadPeople({ tier, cfg, base, preload, fetch }) -> Promise<PeopleLib>. Rejects when the manifest or a core library cannot be had (offline, 404): the scene
 * then keeps the procedural people for the whole session.
 *   preload: 'shift' (default: one avatar per role a shift can bring, + more within `budgetBytes`), 'none', or an array of ids.
 *   maxResident: how many avatars may be loaded in all (default: the ones preloaded, so nothing loads mid-shift); above that loadRest() and spawning bring more.
 *   signal: an AbortSignal (the loading screen's deadline, a quit): every fetch is cut and the promise rejects (AbortError); lib.dispose() cuts the lazy ones.
 *   onProgress(p): 0..1 by the bytes received of what the loading screen waits for (the core clips and the preloaded avatars).
 * The `extra` clip library never holds the promise: its bytes download alongside; it is parsed now when it is already in, else after the reveal in an idle
 * moment once loadRest() asks for it.
 */
export async function loadPeople({ tier = 'medium', cfg = null, base = defaultBase(), preload = 'shift', budgetBytes = 0, maxResident = 0, fetchImpl = null, onProgress, signal = null } = {}) {
  const t0 = now();
  const knobs = peopleKnobs(tier, cfg);
  const variant = knobs.peopleFiles;
  const fetchFn = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!fetchFn) throw new Error('people: no fetch');
  const stats = { bytes: 0, files: 0, fetchMs: 0, parseMs: [], uploads: 0, loadMs: 0, avatars: 0, errors: [] };
  // one controller for every fetch of this library: the caller's signal (a deadline, a quit) and dispose() cut them all
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const cut = () => ctl?.abort();
  if (signal?.aborted) cut();
  else signal?.addEventListener?.('abort', cut, { once: true });
  const aborted = () => !!(ctl?.signal.aborted || signal?.aborted);
  const abortError = () => Object.assign(new Error('people: aborted'), { name: 'AbortError' });
  const fetchOpts = ctl ? { signal: ctl.signal } : undefined;
  // progress by bytes: what the loading screen waits for (`expected`, known once the manifest is in), counted as the bodies stream in
  let received = 0;
  let expected = 0;
  const progress = () => {
    if (expected > 0) onProgress?.(Math.min(0.99, received / expected));
  };
  const readBody = async (r, counts) => {
    if (!counts || !onProgress || !r.body?.getReader) {
      const b = await r.arrayBuffer();
      if (counts) {
        received += b.byteLength;
        progress();
      }
      return b;
    }
    const reader = r.body.getReader();
    const parts = [];
    let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      n += value.byteLength;
      received += value.byteLength;
      progress();
    }
    const out = new Uint8Array(n);
    let o = 0;
    for (const part of parts) {
      out.set(part, o);
      o += part.byteLength;
    }
    return out.buffer;
  };
  const getBuf = async (url, counts = false) => {
    const f0 = now();
    const r = await fetchFn(url, fetchOpts);
    if (!r.ok) throw new Error(`people: ${r.status} for ${url}`);
    const buf = await readBody(r, counts);
    if (aborted()) throw abortError();
    stats.bytes += buf.byteLength;
    stats.files++;
    stats.fetchMs += now() - f0;
    return buf;
  };
  const mr = await fetchFn(joinUrl(base, MANIFEST_PATH), fetchOpts);
  if (!mr.ok) throw new Error(`people: manifest ${mr.status}`);
  const manifest = parseManifest(await mr.json());
  if (aborted()) throw abortError();

  const loader = new GLTFLoader();
  loader.register((parser) => new BlobImagePlugin(parser));
  const parse = async (buf, url) => {
    // meshopt needs a WebAssembly decoder, which the site's CSP refuses (no 'wasm-unsafe-eval' in script-src) and which the bundler would evaluate at
    // start-up even behind a dynamic import (an error in every page's console): the people files are not compressed, a file that is fails cleanly here
    if (needsMeshopt(glbInfo(buf))) throw new Error(`people: ${url} is meshopt-compressed (no decoder: see docs/people/runtime.md, CSP)`);
    const p0 = now();
    const gltf = await loader.parseAsync(buf, url.replace(/[^/]*$/, ''));
    stats.parseMs.push(Math.round((now() - p0) * 10) / 10);
    return gltf;
  };
  const flat = { white: tiny([255, 255, 255, 255], true), normal: tiny([128, 128, 255, 255], false) };

  // --- animation libraries
  const clips = { m: new Map(), f: new Map() }; // sex -> logical name -> clip
  const libHip = { m: 0, f: 0 };
  const libsLoaded = new Set();
  /** The bytes of a library: [[sex, url, ArrayBuffer]]. */
  const fetchLib = (lib, counts = false) => Promise.all(Object.entries(libraryUrls(manifest, lib, base)).map(async ([sex, url]) => [sex, url, await getBuf(url, counts)]));
  /** Parse a library's bytes, one file after the other (`gap()` between them: the extra library after the reveal parses one file per idle moment). */
  const parseLib = async (lib, bufs, gap = null) => {
    if (libsLoaded.has(lib)) return;
    libsLoaded.add(lib);
    for (const [sex, url, buf] of bufs) {
      if (gap) await gap();
      if (disposedLib) return;
      const gltf = await parse(buf, url);
      const lc = libraryClips(gltf.animations, manifest.clips, sex, lib);
      for (const [k, c] of lc) clips[sex].set(k, c);
      if (!libHip[sex]) libHip[sex] = manifest.rig.hip[sex] || restHip(gltf.scene) || pelvisHeight(lc.get('idle') || [...lc.values()][0] || { tracks: [] }) || 0;
    }
    // a library of one sex only: the other borrows it (same skeleton)
    for (const [a, b] of [['m', 'f'], ['f', 'm']]) {
      if (!clips[a].size && clips[b].size) {
        for (const [k, c] of clips[b]) clips[a].set(k, c);
        libHip[a] = libHip[b];
      }
    }
  };
  let disposedLib = false;
  // what the loading screen waits for, in bytes: the core libraries (their size is not in the manifest: ~0.9 MB a sex) and the preloaded avatars (below)
  expected = Object.keys(libraryUrls(manifest, 'core', base)).length * 0.9e6;
  // the extra clips (~0.8 MB a sex) download alongside but never hold the loading screen (a slow connection waited 25-60 s for them); parsed behind the
  // loading screen when they are in by then, else after the reveal, one file per idle moment, once loadRest() asks (parsing is a long task on a slow CPU)
  let extraDone = false;
  let extraBufs = null;
  let extraFetch = null;
  const fetchExtra = () => {
    extraFetch ??= fetchLib('extra').then(
      (b) => {
        extraBufs = b;
        return b;
      },
      (err) => {
        if (!aborted()) stats.errors.push(`extra: ${err?.message || err}`);
        return null;
      },
    );
    return extraFetch;
  };
  const parseExtra = (gap) => parseLib('extra', extraBufs, gap).then(
    () => {
      extraBufs = null;
      if (!disposedLib) extraDone = true;
    },
    (err) => stats.errors.push(`extra: ${err?.message || err}`),
  );
  const coreP = fetchLib('core', true); // (awaited below, once the avatars' bytes are counted in `expected`)
  if (manifest.libs.extra) fetchExtra();

  // --- avatars
  const avatars = new Map(); // id -> { def, template, meshes, tris, hip, height, uploaded, scale, clipCache }
  const pending = new Map(); // id -> Promise
  const uploads = []; // textures waiting for their GPU upload (one per tick)
  let renderer = null;
  const loadAvatar = (id) => {
    if (avatars.has(id)) return Promise.resolve(avatars.get(id));
    if (pending.has(id)) return pending.get(id);
    if (failed.has(id)) return Promise.reject(new Error(`people: ${id} failed to load before`)); // (a 404 is not fetched again for every customer)
    const def = manifest.avatars.find((a) => a.id === id);
    if (!def) return Promise.reject(new Error(`people: no avatar ${id}`));
    const url = avatarUrl(def, variant, base);
    const p = getBuf(url, first.includes(id))
      .then((buf) => parse(buf, url))
      .then((gltf) => {
        if (aborted()) {
          // parsed after the abort / dispose: nothing may keep it
          gltf.scene.traverse((o) => {
            o.geometry?.dispose?.();
            for (const m of [].concat(o.material || [])) {
              m.map?.dispose?.();
              m.normalMap?.dispose?.();
              m.dispose?.();
            }
          });
          throw abortError();
        }
        const template = gltf.scene;
        template.name = `avatar-${id}`;
        const c = canonicalize(template, { variant, shadows: knobs.peopleShadows, flat });
        const hip = def.hip || restHip(template);
        const height = restHeight(template) || def.height;
        const sex = def.sex;
        const entry = {
          def, template, meshes: c.meshes, materials: c.materials, textures: c.textures, tris: c.tris, hip, height, sex,
          scale: hipScale(hip, libHip[sex] || hip), clipCache: new Map(), pendingTex: c.textures.length, ready: false,
        };
        for (const tex of c.textures) uploads.push({ entry, tex });
        if (!c.textures.length) entry.ready = true;
        avatars.set(id, entry);
        stats.avatars++;
        pending.delete(id);
        return entry;
      })
      .catch((err) => {
        pending.delete(id);
        if (aborted()) throw err; // cut, not broken: not a failure of the file
        stats.errors.push(`${id}: ${err?.message || err}`);
        failed.add(id);
        throw err;
      });
    pending.set(id, p);
    return p;
  };
  const failed = new Set();
  const freeAvatars = () => {
    for (const e of avatars.values()) {
      for (const m of e.materials) m.dispose();
      for (const t of e.textures) t.dispose();
      e.template.traverse((o) => o.geometry?.dispose?.());
    }
    avatars.clear();
    uploads.length = 0;
    flat.white.dispose();
    flat.normal.dispose();
  };

  // what the loading screen holds
  let first = [];
  if (Array.isArray(preload)) first = preload.slice();
  else if (preload === 'shift') {
    const all = shiftAvatars(manifest);
    const size = (id) => {
      const a = manifest.avatars.find((x) => x.id === id);
      return Number(a?.bytes?.[variant]) || (variant === 'lo' ? 0.3e6 : 0.7e6);
    };
    let total = 0;
    // one per role first (every kind can be served at once), then the rest while the budget lasts
    // one avatar per role (every kind can be served at once), then more while the byte budget lasts (0: none: the rest load after the reveal)
    for (const r of SHIFT_ROLES) {
      const a = pickAvatar(manifest, { role: r, seed: 0 });
      if (a && !first.includes(a.id)) {
        first.push(a.id);
        total += size(a.id);
      }
    }
    for (const id of all) {
      if (first.includes(id)) continue;
      if (total + size(id) > budgetBytes) continue;
      first.push(id);
      total += size(id);
    }
  }
  for (const id of first) {
    const a = manifest.avatars.find((x) => x.id === id);
    expected += Number(a?.bytes?.[variant]) || (variant === 'lo' ? 0.3e6 : 0.7e6);
  }
  progress();
  try {
    await parseLib('core', await coreP);
    if (aborted()) throw abortError();
    if (!clips.m.size && !clips.f.size) throw new Error('people: the core library has no clips');
  } catch (err) {
    cut(); // the extra download too: this library will not be
    throw err;
  }
  await Promise.all(first.map((id) => loadAvatar(id).catch(() => null)));
  if (aborted()) {
    freeAvatars();
    throw abortError();
  }
  if (!avatars.size) {
    cut();
    throw new Error(`people: no avatar could be loaded (${stats.errors.join('; ')})`);
  }
  // the extra clips already in: parsed now, behind the loading screen (else after the reveal: loadRest)
  if (extraBufs) await parseExtra();
  stats.loadMs = Math.round(now() - t0);

  const clipTable = (sex) => clips[sex] || clips.m;
  /** The clip `name` as avatar `entry` plays it (pelvis scaled to its hips), or null. */
  const clipFor = (entry, name) => {
    let c = entry.clipCache.get(name);
    if (c !== undefined) return c;
    const raw = clipTable(entry.sex).get(name) || null;
    c = raw ? scalePelvis(raw, entry.scale) : null;
    if (c) entry.clipCache.set(name, c);
    return c;
  };
  const clipMeta = clipMetaFor(manifest, 'm');
  const clipMetaF = clipMetaFor(manifest, 'f');

  const lazyQueue = [];
  // (lite / low 10: the session stays under its 5 MB download budget: 10 lo avatars 1.5 MB + core and extra clips 3.3 MB; medium / high 14: 11 MB)
  // by default no avatar is loaded after the reveal (a GLB parse and four texture uploads mid-shift are frames over 100 ms on a slow CPU): the ones the
  // loading screen held are the cast; `maxResident` above that lets loadRest() / spawning bring more
  const residentCap = maxResident > 0 ? maxResident : first.length;
  const shiftIds = new Set(shiftAvatars(manifest));
  let extraAsked = false;
  const lib = {
    manifest,
    variant,
    knobs,
    stats,
    clipMeta,
    /** The clip table of a sex (per-sex walk speeds, turn angles). */
    clipMetaFor: (sex) => (sex === 'f' ? clipMetaF : clipMeta),
    /** Is avatar `id` loaded AND its textures on the GPU (spawning it costs no upload)? */
    isReady: (id) => !!avatars.get(id)?.ready,
    isLoaded: (id) => avatars.has(id),
    hasFailed: (id) => failed.has(id),
    /** May another avatar be loaded (below the resident cap)? */
    canLoad: () => avatars.size + pending.size < residentCap,
    /** Start loading avatar `id` (no-op when it is there or on its way). Resolves to its entry. */
    request: (id) => loadAvatar(id),
    /** The avatar for a role: deterministic in the seed, preferring the ones that are ready. */
    pick(opts) {
      return pickAvatar(manifest, { ...opts, ready: (id) => !!avatars.get(id)?.ready });
    },
    hasClip: (sex, name) => clipTable(sex).has(name),
    clipFor,
    /** Spawn a person: `which` = an avatar id or { role, seed, sex, avoid }. Throws when the avatar is not loaded yet (check isReady / request first). */
    spawn(which, opts = {}) {
      let id = typeof which === 'string' ? which : lib.pick(which).id;
      if (!avatars.get(id)?.ready && typeof which !== 'string') {
        // nobody of that role is loaded yet: someone of the same age who is (a person now beats the right person later)
        const child = which.role === 'child';
        const fits = (e) => e.ready && (e.def.age === 'child') === child;
        const alt = [...avatars.values()].find((e) => fits(e) && !which.avoid?.has(e.def.id)) || [...avatars.values()].find(fits) || [...avatars.values()].find((e) => e.ready);
        if (alt) id = alt.def.id;
      }
      const entry = avatars.get(id);
      if (!entry) throw new Error(`people: avatar ${id} is not loaded`);
      return createPerson(lib, entry, opts);
    },
    /** The renderer (for the texture uploads spread over frames). */
    setRenderer(r) {
      renderer = r;
    },
    /** Upload every pending texture now (the loading screen does this: nothing is left for play). */
    uploadAll() {
      while (uploads.length) lib.tick(1e9);
    },
    /** One frame's share of the background work: GPU uploads of freshly loaded avatars (at most one texture or `budgetMs`). */
    tick(budgetMs = 4) {
      const t1 = now();
      while (uploads.length) {
        const u = uploads.shift();
        try {
          if (renderer?.initTexture) renderer.initTexture(u.tex);
          stats.uploads++;
        } catch (err) {
          stats.errors.push(`upload: ${err?.message || err}`);
        }
        if (--u.entry.pendingTex <= 0) u.entry.ready = true;
        if (now() - t1 >= budgetMs || !renderer) break;
      }
      // the lazy loads after the reveal: one file in flight at a time
      if (lazyQueue.length && !pending.size) {
        const id = lazyQueue.shift();
        if (!avatars.has(id) && !failed.has(id)) loadAvatar(id).catch(() => null);
      }
    },
    /** After the reveal: queue the avatars not loaded yet and the extra libraries (loaded one at a time by tick()). */
    loadRest({ extra = true } = {}) {
      // more avatars for variety, up to the resident cap (GPU memory: a hi avatar is ~13 MB of textures with mipmaps, a lo one ~3 MB)
      let room = residentCap - avatars.size - pending.size - lazyQueue.length;
      for (const a of manifest.avatars) {
        if (room <= 0) break;
        if (!avatars.has(a.id) && !failed.has(a.id) && !lazyQueue.includes(a.id) && shiftIds.has(a.id)) {
          lazyQueue.push(a.id);
          room--;
        }
      }
      if (extra && !extraAsked && !extraDone && manifest.libs.extra) {
        extraAsked = true;
        // (the bytes are usually in by now: they downloaded during the load) one file per idle moment, never inside a busy frame
        fetchExtra().then((b) => {
          if (b && !disposedLib && !extraDone) parseExtra(idleGap);
        });
      }
    },
    /** The `extra` clip library is in (the brain may use its clips: ctx.extra). */
    extraLoaded: () => extraDone,
    /** Ids of the loaded avatars. */
    loaded: () => [...avatars.keys()],
    entry: (id) => avatars.get(id) || null,
    /** Materials of every loaded avatar (the warm-up compiles one of each kind). */
    materials: () => [...avatars.values()].flatMap((e) => e.materials),
    dispose() {
      disposedLib = true;
      cut(); // the lazy downloads still in flight
      signal?.removeEventListener?.('abort', cut);
      freeAvatars();
      lazyQueue.length = 0;
      extraBufs = null;
    },
  };
  if (aborted()) {
    lib.dispose();
    throw abortError();
  }
  onProgress?.(1);
  return lib;
}

/** Resolves in an idle moment of the main thread (requestIdleCallback; a short timeout where there is none). */
const idleGap = () => new Promise((resolve) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => resolve(), { timeout: 4000 }) : setTimeout(resolve, 50)));

void LinearSRGBColorSpace;
void boneKey;
