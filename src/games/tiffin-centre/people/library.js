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
import { Color, DataTexture, DoubleSide, FrontSide, LinearSRGBColorSpace, MeshStandardMaterial, NoColorSpace, RGBAFormat, SRGBColorSpace, Texture, UnsignedByteType, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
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

/** GLTFLoader plugin: decode embedded images with createImageBitmap(Blob) (CSP-safe, off the main thread), keep GLTFLoader's own path otherwise. */
class BlobImagePlugin {
  constructor(parser) {
    this.parser = parser;
    this.name = 'TC_blob_images';
    const orig = parser.loadImageSource.bind(parser);
    const cache = parser.sourceCache;
    parser.loadImageSource = (sourceIndex, loader) => {
      const def = parser.json.images?.[sourceIndex];
      if (!def || def.bufferView === undefined || typeof createImageBitmap !== 'function' || loader?.isKTX2Loader) return orig(sourceIndex, loader);
      if (cache[sourceIndex] !== undefined) return cache[sourceIndex].then((t) => t.clone());
      const p = parser.getDependency('bufferView', def.bufferView).then((view) => {
        const blob = new Blob([view], { type: def.mimeType || 'image/png' });
        return createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then((bmp) => {
          const t = new Texture(bmp);
          t.needsUpdate = true;
          t.userData.mimeType = def.mimeType;
          return t;
        });
      });
      cache[sourceIndex] = p;
      return p;
    };
  }
}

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
 */
export async function loadPeople({ tier = 'medium', cfg = null, base = defaultBase(), preload = 'shift', budgetBytes = 0, maxResident = 0, fetchImpl = null, onProgress } = {}) {
  const t0 = now();
  const knobs = peopleKnobs(tier, cfg);
  const variant = knobs.peopleFiles;
  const fetchFn = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!fetchFn) throw new Error('people: no fetch');
  const stats = { bytes: 0, files: 0, fetchMs: 0, parseMs: [], uploads: 0, loadMs: 0, avatars: 0, errors: [] };
  const getBuf = async (url) => {
    const f0 = now();
    const r = await fetchFn(url);
    if (!r.ok) throw new Error(`people: ${r.status} for ${url}`);
    const buf = await r.arrayBuffer();
    stats.bytes += buf.byteLength;
    stats.files++;
    stats.fetchMs += now() - f0;
    return buf;
  };
  const mr = await fetchFn(joinUrl(base, MANIFEST_PATH));
  if (!mr.ok) throw new Error(`people: manifest ${mr.status}`);
  const manifest = parseManifest(await mr.json());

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
  const loadLib = async (lib) => {
    if (libsLoaded.has(lib)) return;
    libsLoaded.add(lib);
    const urls = libraryUrls(manifest, lib, base);
    await Promise.all(Object.entries(urls).map(async ([sex, url]) => {
      const gltf = await parse(await getBuf(url), url);
      const lc = libraryClips(gltf.animations, manifest.clips, sex, lib);
      for (const [k, c] of lc) clips[sex].set(k, c);
      if (!libHip[sex]) libHip[sex] = manifest.rig.hip[sex] || restHip(gltf.scene) || pelvisHeight(lc.get('idle') || [...lc.values()][0] || { tracks: [] }) || 0;
    }));
    // a library of one sex only: the other borrows it (same skeleton)
    for (const [a, b] of [['m', 'f'], ['f', 'm']]) {
      if (!clips[a].size && clips[b].size) {
        for (const [k, c] of clips[b]) clips[a].set(k, c);
        libHip[a] = libHip[b];
      }
    }
  };
  await loadLib('core');
  // the extra clips load with the avatars behind the loading screen too: parsed after the reveal they were a long task on a slow CPU (the 30 fps floor)
  let extraDone = false;
  const extraP = manifest.libs.extra
    ? loadLib('extra').then(
      () => {
        extraDone = true;
      },
      (err) => stats.errors.push(`extra: ${err?.message || err}`),
    )
    : null;
  if (!clips.m.size && !clips.f.size) throw new Error('people: the core library has no clips');
  onProgress?.(0.3);

  // --- avatars
  const avatars = new Map(); // id -> { def, template, meshes, tris, hip, height, uploaded, scale, clipCache }
  const pending = new Map(); // id -> Promise
  const uploads = []; // textures waiting for their GPU upload (one per tick)
  let renderer = null;
  const loadAvatar = (id) => {
    if (avatars.has(id)) return Promise.resolve(avatars.get(id));
    if (pending.has(id)) return pending.get(id);
    const def = manifest.avatars.find((a) => a.id === id);
    if (!def) return Promise.reject(new Error(`people: no avatar ${id}`));
    const url = avatarUrl(def, variant, base);
    const p = getBuf(url)
      .then((buf) => parse(buf, url))
      .then((gltf) => {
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
        stats.errors.push(`${id}: ${err?.message || err}`);
        failed.add(id);
        throw err;
      });
    pending.set(id, p);
    return p;
  };
  const failed = new Set();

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
  let done = 0;
  await Promise.all([...first.map((id) => loadAvatar(id).catch(() => null).then(() => onProgress?.(0.3 + (0.7 * ++done) / Math.max(1, first.length)))), extraP]);
  if (!avatars.size) throw new Error(`people: no avatar could be loaded (${stats.errors.join('; ')})`);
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
  let extraAsked = !!extraP;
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
      if (extra && !extraAsked && manifest.libs.extra) {
        extraAsked = true;
        loadLib('extra')
          .then(() => {
            extraDone = true;
          })
          .catch((err) => stats.errors.push(`extra: ${err?.message || err}`));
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
      for (const e of avatars.values()) {
        for (const m of e.materials) m.dispose();
        for (const t of e.textures) t.dispose();
        e.template.traverse((o) => o.geometry?.dispose?.());
      }
      avatars.clear();
      flat.white.dispose();
      flat.normal.dispose();
      uploads.length = 0;
      lazyQueue.length = 0;
    },
  };
  onProgress?.(1);
  return lib;
}

void LinearSRGBColorSpace;
void boneKey;
