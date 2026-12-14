// The street crowd: real, motion-captured Rocketbox pedestrians drawn as vertex-animation textures (VAT) in ONE BatchedMesh.
//
//   const crowd = createCrowd({ root, quality, traffic })   in the scene build (the material is drawn on a placeholder before the reveal)
//   crowd.update(dt, t, { hour, rain, camera })            every frame: bakes a slice while loading, then moves and animates everyone
//   crowd.ready                                              true once the people are on the street (street.js hides the old box walkers then)
//
// Loading never blocks the reveal: the manifest, the avatars' lo meshes and the animation libraries download in the background, the GLBs are read
// with crowd-glb.js (a JSON.parse and typed-array views), the frames are skinned a few milliseconds a frame (crowd-bake.js), the colour atlas is
// decoded off the main thread (createImageBitmap). Until then the street shows its old walkers. Any failure (offline, a 404, a file this reader does
// not support) leaves the old walkers for good: never a half crowd.
//
// Cost knobs per tier (read from QUALITY[tier] when the perf-floor stream adds them, else these defaults): see crowdKnobs.
import { readGlb } from './crowd-glb.js';
import { bindClip, centroid, createRig, footSides, jointMatrices, maskOf, measureStride, samplePose, skinFrame, soleVertices } from './crowd-bake.js';
import { framePair, framesFor, frameTime, layoutBytes, planLayout } from './crowd-vat.js';
import { avatarGeometry, buildAtlas, createCrowdMaterial, createCrowdMesh, placeholderGeometry, setPersonMatrix, vatTexture } from './crowd-render.js';
import { createCrowdSim } from './crowd-sim.js';
import { assetBaseParam } from './manifest.js';

/**
 * Per-tier defaults. crowd: VAT pedestrians (0 = the old box walkers, nothing downloaded or baked); crowdFrames: baked frames a second of
 * locomotion (idles get ~40 %); crowdFar: metres from the camera beyond which a person is not drawn (the quality table's meaning);
 * crowdLodFar (default crowdFar / 4): metres beyond which a person snaps to the nearest baked frame and skips cross-fades (one texture
 * fetch a vertex instead of two to four; a planted foot then wobbles by up to half a frame of stride, ~2.5 cm: about a pixel there); crowdAvatars: how many different avatars are baked; crowdTex: atlas tile (px) per texture;
 * crowdFrameBudget: most baked frames per avatar (VAT memory = avatars x frames x vertices x 16 bytes); crowdBakeMs: main-thread ms a frame for the bake;
 * crowdExtra: also download the extra animation library (the real umbrella arm, the uncle's newspaper; `drink` stands in otherwise).
 */
export const CROWD_DEFAULTS = {
  min: { crowd: 0, crowdFrames: 10, crowdFar: 30, crowdAvatars: 0, crowdTex: 128, crowdFrameBudget: 0, crowdBakeMs: 1.5, crowdExtra: false },
  lite: { crowd: 6, crowdFrames: 12, crowdFar: 40, crowdAvatars: 2, crowdTex: 128, crowdFrameBudget: 36, crowdBakeMs: 1.5, crowdExtra: false },
  low: { crowd: 12, crowdFrames: 15, crowdFar: 55, crowdAvatars: 4, crowdTex: 256, crowdFrameBudget: 90, crowdBakeMs: 2.5, crowdExtra: false },
  medium: { crowd: 24, crowdFrames: 20, crowdFar: 80, crowdAvatars: 6, crowdTex: 256, crowdFrameBudget: 150, crowdBakeMs: 3, crowdExtra: false },
  high: { crowd: 34, crowdFrames: 24, crowdFar: 110, crowdAvatars: 8, crowdTex: 512, crowdFrameBudget: 180, crowdBakeMs: 4, crowdExtra: true },
};

/** The knobs for a tier's config: explicit QUALITY keys win, then the defaults of the tier named by `characters` (or by the walker count). */
export function crowdKnobs(quality = {}) {
  const name = quality.crowdTier || quality.characters || (quality.walkers >= 10 ? 'high' : quality.walkers >= 6 ? 'medium' : quality.walkers >= 3 ? 'low' : 'lite');
  const d = CROWD_DEFAULTS[name] || CROWD_DEFAULTS.low;
  const pick = (k) => (quality[k] !== undefined ? quality[k] : d[k]);
  return {
    tier: name,
    count: Math.max(0, pick('crowd') | 0),
    frames: Math.max(6, +pick('crowdFrames') || 12),
    far: Math.max(5, +pick('crowdFar') || 80),
    lodFar: quality.crowdLodFar !== undefined ? +quality.crowdLodFar : Math.max(5, +pick('crowdFar') || 80) / 4,
    avatars: Math.max(1, pick('crowdAvatars') | 0 || 1),
    tex: pick('crowdTex') || 256,
    frameBudget: pick('crowdFrameBudget') || 60,
    bakeMs: pick('crowdBakeMs') || 2,
    extra: !!pick('crowdExtra'),
  };
}

// clips in priority order (each avatar bakes these until its frame budget is spent); `layer` builds a clip from two: the base's whole body, the
// layer's masked bones (e.g. walking while talking: legs and hips from the walk, arms and head from the talk)
// `seg`: a long idle or gesture take (Rocketbox talks run 10-40 s) is baked as a loop of at most `seg` seconds, its end cross-faded into its start
// `layer` may list stand-ins (the first the library has); `still: 'auto'` holds the layer at the moment its right hand is in front of the chest
// (an umbrella's handle: the `umbrella` take of the extra library, or a moment of `drink` until that ships)
const CLIP_PLAN = [
  { name: 'walk', loco: true },
  { name: 'idle', seg: 4, required: true }, // somebody standing must never freeze mid-stride: idle shrinks to fit instead of being dropped
  { name: 'walk_talk', base: 'walk', layer: 'talk', mask: 'upper', cycles: 2, fpsK: 0.8 },
  // Rocketbox's umbrella take holds it in the LEFT hand; without the extra library, phone_text's right hand (in front of the chest) holds it
  { name: 'walk_umbrella', base: 'walk', layer: [{ clip: 'umbrella', mask: 'left', hand: 'L' }, { clip: 'phone_text', mask: 'right', hand: 'R' }, { clip: 'drink', mask: 'right', hand: 'R' }], still: 'auto' },
  { name: 'walk_fast', loco: true }, // a brisk walker (and every child: a kid's walk is slow at its scaled stride) does not hurry the cadence
  { name: 'talk', seg: 4 },
  { name: 'look_around', seg: 5 },
  { name: 'listen', seg: 4 },
  { name: 'phone_text', seg: 4 },
  { name: 'wait', seg: 5 },
  { name: 'newspaper', elder: true, seg: 4 },
];

const ASSET_BASE = () => {
  try {
    // tooling: another folder of the same origin (any URL only in a dev build: never another host in production)
    const q = typeof location !== 'undefined' ? assetBaseParam(location.search, 'tccrowdbase', { dev: !!import.meta.env?.DEV }) : null;
    if (q) return q;
  } catch {
    /* no location */
  }
  const b = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.BASE_URL) || '/';
  return `${b.endsWith('/') ? b : b + '/'}models/tiffin/`;
};

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * The ground speed (m/s) at which a locomotion clip keeps an avatar's feet planted: the manifest's (per sex) speed of the take's root travel,
 * scaled by the avatar's hip height over the library's (a child's stride is shorter); else the root travel a raw export still carries
 * (`rootSpeed`, already scaled); else 1.2 (and the bake measures it on the soles). -> { speed, from: 'manifest' | 'root' | 'none' }
 */
export function clipSpeed(manifest, name, sex, rootScale, rootSpeed) {
  const m = manifest?.clips?.[name]?.bySex?.[sex]?.speed ?? manifest?.clips?.[name]?.speed;
  if (m > 0.3) return { speed: m * (rootScale > 0 ? rootScale : 1), from: 'manifest' };
  if (rootSpeed > 0.3) return { speed: rootSpeed, from: 'root' };
  return { speed: 1.2, from: 'none' };
}

/** Pick `n` avatars for the crowd from the manifest: pedestrians first, both sexes, one child and one elder when there are any. */
export function chooseAvatars(manifest, n) {
  const all = (manifest.avatars || []).filter((a) => a.files && (a.files.lo || a.files.hi));
  const isPed = (a) => !a.roles || a.roles.includes('pedestrian');
  // pedestrians first; other avatars only to fill the count
  const pool = [...all.filter(isPed), ...all.filter((a) => !isPed(a))];
  const out = [];
  const take = (f) => {
    const i = pool.findIndex(f);
    if (i >= 0 && out.length < n) out.push(pool.splice(i, 1)[0]);
  };
  if (n >= 4) take((a) => a.age === 'child');
  if (n >= 3) take((a) => a.age === 'elder');
  let sex = 'm';
  while (out.length < n && pool.length) {
    const i = pool.findIndex((a) => a.sex === sex);
    out.push(pool.splice(i >= 0 ? i : 0, 1)[0]);
    sex = sex === 'm' ? 'f' : 'm';
  }
  return out;
}

/**
 * The clips one avatar bakes and how many frames each: priority order, within `budget` frames, only clips its library has (layered ones need both
 * parts). `has(name)` says whether the library has the clip; `durOf(name)` its loop length (s).
 */
export function planClips({ has, durOf, speedOf, loopOf = () => true, fps, budget, age = 'adult' }) {
  const out = [];
  let used = 0;
  for (const c of CLIP_PLAN) {
    if (c.elder && age !== 'elder' && age !== 'adult') continue;
    if (c.child && age !== 'child') continue;
    const base = c.base || c.name;
    const pick = c.layer ? [].concat(c.layer).map((l) => (typeof l === 'string' ? { clip: l } : l)).find((l) => has(l.clip)) : null;
    const layer = pick ? pick.clip : null;
    if (!has(base) || (c.layer && !layer)) continue;
    const loop = c.base ? true : loopOf(base);
    const full = durOf(base) * (c.cycles || 1);
    const dur = loop && c.seg && full > c.seg * 1.25 ? c.seg : full;
    const loco = !!(c.loco || c.base);
    let n = framesFor(dur, loco ? fps * (c.fpsK || 1) : Math.max(7, fps * 0.4), { loop, max: loco ? 48 : 40, min: 6 });
    if (c.required && used + n > budget) n = Math.max(8, budget - used);
    if (used + n > budget && out.length > 0 && !c.required) continue;
    out.push({ ...c, layer, mask: pick?.mask || c.mask, hand: pick?.hand || c.hand || 'R', frames: n, dur, full, loop, speed: loco ? speedOf(base) : 0 });
    used += n;
  }
  return out;
}

export function createCrowd({ root, quality = {}, traffic = null, base = null, fetchImpl = null, seed = 2026 } = {}) {
  const knobs = crowdKnobs(quality);
  const api = {
    knobs,
    ready: false,
    failed: false,
    state: knobs.count > 0 ? 'loading' : 'off',
    sim: null,
    mesh: null,
    stats: { downloadMs: 0, bytes: 0, bakeMs: 0, bakeFrames: 0, vatBytes: 0, atlasPx: 0, avatars: 0, vertices: 0, readyAt: 0, error: null },
    update,
    dispose,
    agents: () => (api.sim ? api.sim.agents : []),
    handOf: () => null,
  };
  // nothing to do on a tier without a crowd, or outside a browser (node tests build the street too: no canvas for the atlas there)
  if (knobs.count <= 0 || (!fetchImpl && (typeof fetch === 'undefined' || typeof document === 'undefined'))) {
    api.state = 'off';
    api.update = () => {};
    api.dispose = () => {};
    return api;
  }

  // ---- the material, drawn before the reveal on a placeholder ----------------------------------------------------------------------------------------------
  const mat = createCrowdMaterial({ maxInstances: knobs.count + 1 });
  const ph = placeholderGeometry();
  const placeholder = createCrowdMesh(mat.material, [ph], 1);
  placeholder.mesh.addInstance(placeholder.geometryIds[0]);
  placeholder.mesh.perObjectFrustumCulled = false;
  placeholder.mesh.name = 'street-crowd-warm';
  root.add(placeholder.mesh);
  // the placeholder is freed once: when the crowd is ready, or by dispose() before that (BatchedMesh.dispose() nulls its textures: a second call throws)
  let placeholderAlive = true;
  const dropPlaceholder = () => {
    if (!placeholderAlive) return;
    placeholderAlive = false;
    placeholder.mesh.parent?.remove(placeholder.mesh);
    placeholder.mesh.dispose();
    ph.dispose();
  };

  let job = null; // the bake generator
  let finish = null; // what to do once the bake is done
  let disposed = false;
  const t0 = nowMs();
  // the downloads are cut when the street goes (a quit while they are still coming: a stalled request would otherwise stay open)
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const fetcher = fetchImpl ? (u) => fetchImpl(u, ctl ? { signal: ctl.signal } : undefined) : (u) => fetch(u, ctl ? { signal: ctl.signal } : undefined);
  const baseUrl = base || ASSET_BASE();
  const get = async (rel, kind) => {
    const r = await fetcher(baseUrl + rel);
    if (!r.ok) throw new Error(`${rel}: HTTP ${r.status}`);
    const v = kind === 'json' ? await r.json() : await r.arrayBuffer();
    if (kind !== 'json') api.stats.bytes += v.byteLength;
    return v;
  };

  (async () => {
    const manifest = await get('people/manifest.json', 'json');
    const chosen = chooseAvatars(manifest, knobs.avatars);
    if (!chosen.length) throw new Error('no avatars in the manifest');
    const sexes = [...new Set(chosen.map((a) => (a.sex === 'f' ? 'f' : 'm')))];
    const libsWanted = [];
    for (const s of sexes) {
      if (manifest.libs?.core?.[s]) libsWanted.push(['core', s, manifest.libs.core[s]]);
      // the extra library (umbrella, newspaper, ...: ~0.8 MB a sex) only where the crowd bakes those clips; `drink` stands in for the umbrella arm
      if (knobs.extra && manifest.libs?.extra?.[s]) libsWanted.push(['extra', s, manifest.libs.extra[s]]);
    }
    const [avatarBufs, libBufs] = await Promise.all([
      Promise.all(chosen.map((a) => get(a.files.lo || a.files.hi))),
      Promise.all(libsWanted.map(([, , f]) => get(f).catch(() => null))),
    ]);
    api.stats.downloadMs = Math.round(nowMs() - t0);
    if (disposed) return;
    // the libraries, per sex: every clip by logical name (or by its Rocketbox take name, as in a raw export)
    const libs = { m: [], f: [] };
    // one file a task: a library's JSON is ~450 KB (a 5-30 ms parse); the frame loop runs in between
    for (let i = 0; i < libsWanted.length; i++) {
      if (!libBufs[i]) continue;
      await nextTask();
      if (disposed) return;
      const g = readGlb(libBufs[i]);
      libs[libsWanted[i][1]].push({ glb: g, names: g.clipNames() });
    }
    const findClip = (sex, name) => {
      const src = manifest.clips?.[name]?.src?.[sex];
      for (const L of libs[sex]) {
        const k = L.names.findIndex((n) => n === name || (src && n === src));
        if (k >= 0) return { lib: L.glb, index: k };
      }
      return null;
    };
    // rigs, clip plans, the layout (an avatar a task)
    const entries = [];
    for (let i = 0; i < chosen.length; i++) {
      await nextTask();
      if (disposed) return;
      const a = chosen[i];
      const sex = a.sex === 'f' ? 'f' : 'm';
      const glb = readGlb(avatarBufs[i]);
      const rig = createRig(glb);
      const bound = new Map();
      // the libraries' pelvis height is the reference skeleton's (manifest.rig.hip[sex]): an avatar with another hip height (a child) scales it,
      // and its stride with it
      const hipRef = manifest.rig?.hip?.[sex];
      const rootScale = a.hip > 0 && hipRef > 0 ? a.hip / hipRef : null;
      const bind = (name) => {
        if (bound.has(name)) return bound.get(name);
        const f = findClip(sex, name);
        const loco = name.startsWith('walk') || name === 'run';
        const b = f ? bindClip(rig, f.lib, f.index, { inPlace: loco, rootScale }) : null;
        if (b) b.period = loopPeriod(b);
        bound.set(name, b);
        return b;
      };
      // the ground speed that keeps the feet planted: the take's average root travel (the manifest measures it from the MotionExtraction helper; a
      // raw export still carries it, bindClip removes it and reports it); measured on the baked soles only when neither exists (see the bake)
      const speedSrc = {};
      const speedOf = (name) => {
        const c = clipSpeed(manifest, name, sex, rootScale, bind(name)?.speed);
        speedSrc[name] = c.from;
        return c.speed;
      };
      const plan = planClips({
        has: (n) => !!bind(n),
        loopOf: (n) => manifest.clips?.[n]?.loop !== false,
        durOf: (n) => bind(n).period,
        speedOf,
        fps: knobs.frames,
        budget: a.age === 'child' ? Math.round(knobs.frameBudget * 0.6) : knobs.frameBudget, // kids only walk by (school hours)
        age: a.age || 'adult',
      });
      if (!plan.some((c) => c.name === 'walk')) throw new Error(`no walk clip for ${a.id} (${sex})`);
      const walk = bind('walk');
      // the person faces +Z by contract; a raw export that still walks along another axis is turned (its root motion says which way)
      const yaw = walk && walk.speed > 0.1 ? -Math.atan2(walk.dir[0], walk.dir[2]) : 0;
      entries.push({ avatar: a, sex, glb, rig, bind, plan, speedSrc, xf: { yaw, dy: 0 }, imageKeys: [] });
    }
    await nextTask();
    if (disposed) return;
    const layout = planLayout(entries.map((e) => ({ id: e.avatar.id, V: e.rig.V, clips: e.plan })));
    api.debug = () => entries.map((e) => ({
      id: e.avatar.id,
      V: e.rig.V,
      xf: e.xf,
      stride: e.stride || null,
      soles: e.soles ? [e.soles.left.length, e.soles.right.length] : null,
      walkSpeedUsed: layout.avatars[entries.indexOf(e)].clips.walk?.speed,
      walkSpeedFrom: e.speedSrc.walk,
      clips: e.plan.map((c) => `${c.name}:${c.frames}f/${c.dur.toFixed(2)}s@${(c.speed || 0).toFixed(2)}`),
      walk: (() => {
        const w = e.bind('walk');
        return w ? { speed: +w.speed.toFixed(3), dir: w.dir.map((x) => +x.toFixed(2)), period: +w.period.toFixed(3) } : null;
      })(),
    }));
    const data = new Float32Array(layout.width * layout.height * 4);
    // the VAT texture exists from now on and is uploaded clip by clip as the bake goes (row ranges: no 10-20 MB upload in one frame)
    const vatTex = vatTexture(layout, data);
    vatTex.needsUpdate = false;
    vatTex.version = 0;
    mat.setVat(vatTex);
    api.vatTex = vatTex;
    api.stats.vatBytes = layoutBytes(layout);
    api.stats.vertices = entries.reduce((s, e) => s + e.rig.V, 0);
    api.stats.avatars = entries.length;
    // the atlas images: one tile per distinct base-colour image, decoded off the main thread while the bake runs
    const imgs = [];
    const keyOf = new Map();
    entries.forEach((e, ai) => {
      e.rig.prims.forEach((p, k) => {
        const m = e.glb.json.materials?.[p.material];
        const ti = m?.pbrMetallicRoughness?.baseColorTexture?.index;
        const ii = ti !== undefined ? e.glb.textureImage(ti) : -1;
        const key = `${ai}:${ii}`;
        if (ii >= 0 && !keyOf.has(key)) {
          keyOf.set(key, imgs.length);
          imgs.push(e.glb.image(ii));
        }
        e.imageKeys[k] = ii >= 0 ? keyOf.get(key) : -1;
      });
    });
    const atlasP = buildAtlas(imgs, { tile: knobs.tex, cols: Math.max(2, Math.floor(2048 / knobs.tex)) }); // at most 2048 px wide
    const hands = entries.map(() => ({}));
    job = bakeJob(entries, layout, data, hands);
    entriesRef = entries;
    dataRef = data;
    finish = async () => {
      const atlas = await atlasP;
      if (disposed) {
        atlas.texture.dispose();
        return;
      }
      api.stats.atlasPx = atlas.width * atlas.height;
      mat.setMap(atlas.texture);
      // (the VAT is already uploaded, clip by clip)
      const geos = entries.map((e, ai) =>
        avatarGeometry(
          e.rig,
          data.subarray(layout.avatars[ai].base * 4, (layout.avatars[ai].base + e.rig.V) * 4),
          layout.avatars[ai],
          e.rig.prims.map((p, k) => (e.imageKeys[k] >= 0 ? atlas.tiles[e.imageKeys[k]] : null)),
        ),
      );
      const { mesh, geometryIds } = createCrowdMesh(mat.material, geos, knobs.count + 1);
      for (const g of geos) g.dispose(); // the batch holds its own copy of the vertex data
      // instance 0 is never used (the shader's instance slot 0 is the placeholder's)
      const spare = mesh.addInstance(geometryIds[0]);
      mesh.setVisibleAt(spare, false);
      const sim = createCrowdSim({
        count: knobs.count,
        seed,
        traffic,
        avatars: entries.map((e, ai) => ({ sex: e.sex, age: e.avatar.age || 'adult', id: e.avatar.id, clips: layout.avatars[ai].clips })),
        clipInfo: (ai, name) => layout.avatars[ai]?.clips[name] || null,
      });
      const ids = sim.agents.map((a) => mesh.addInstance(geometryIds[a.avatar]));
      api.sim = sim;
      api.mesh = mesh;
      api.layout = layout;
      api.hands = hands;
      state.ids = ids;
      state.geometryIds = geometryIds;
      state.avatarOf = sim.agents.map((a) => a.avatar);
      root.add(mesh);
      dropPlaceholder();
      api.ready = true;
      api.state = 'ready';
      api.stats.readyAt = Math.round(nowMs() - t0);
    };
    api.state = 'baking';
  })().catch((e) => fail(e));

  const state = { ids: null, geometryIds: null, avatarOf: null };
  let entriesRef = null;
  let dataRef = null;

  function fail(e) {
    if (disposed) return; // (the downloads were cut by dispose(): not a failure)
    api.failed = true;
    api.state = 'failed';
    api.stats.error = String(e && e.message ? e.message : e);
    job = null;
    if (typeof console !== 'undefined') console.warn('[crowd] keeping the old walkers:', api.stats.error);
  }

  function* bakeJob(entries, layout, data, hands) {
    for (let ai = 0; ai < entries.length; ai++) {
      const e = entries[ai];
      const L = layout.avatars[ai];
      const local = new Float32Array(e.rig.nodes.length * 10);
      const joints = new Float32Array(e.rig.joints.length * 16);
      const masks = {};
      const handOf = (side) => e.rig.byName.get(`Bip01 ${side} Hand`) ?? e.rig.byName.get(`Bip01_${side}_Hand`) ?? -1;
      for (const c of e.plan) {
        const clip = L.clips[c.name];
        const baseB = e.bind(c.base || c.name);
        const layerB = c.layer ? e.bind(c.layer) : null;
        if (c.mask && !masks[c.mask]) masks[c.mask] = maskOf(e.rig, c.mask);
        const handNode = handOf(c.hand === 'L' ? 'L' : 'R'); // the hand this clip's track follows (the umbrella's)
        const handTab = new Float32Array(clip.frames * 3);
        let minY = Infinity;
        // a plain clip baked as a shorter loop than its take: the take's time t, cross-faded into t - seg over the last 35 % (the loop closes)
        const segLoop = !c.layer && c.dur < baseB.period - 1e-3;
        const segStart = segLoop ? Math.min(baseB.period - c.dur, Math.max(0.35 * c.dur, 0.3 * baseB.period)) : 0;
        const layers = [{ clip: baseB, time: 0, mask: null, weight: 1 }];
        const segB = segLoop ? { clip: baseB, time: 0, mask: null, weight: 0 } : null;
        if (segB) layers.push(segB);
        const la = layerB ? { clip: layerB, time: 0, mask: masks[c.mask], weight: 1 } : null;
        const lb = layerB ? { clip: layerB, time: 0, mask: masks[c.mask], weight: 0 } : null;
        if (la) layers.push(la, lb);
        for (let k = 0; k < clip.frames; k++) {
          const t = frameTime(clip, k);
          layers[0].time = baseB.period > 0 ? t % baseB.period : t;
          if (segB) {
            layers[0].time = segStart + t;
            segB.time = Math.max(0, segStart + t - clip.dur);
            segB.weight = smoothstep((t / clip.dur - 0.65) / 0.35);
          }
          if (la) {
            if (c.still !== undefined) {
              if (k === 0) la.time = c.still === 'auto' ? handPoseTime(e, layerB, local, joints, handNode) : Math.min(layerB.period, c.still);
              lb.weight = 0;
            } else {
              // the layer loops with the clip's period: its own time, cross-faded into (time - period) over the last 40 % so the loop closes
              const P = clip.dur;
              const off = layerB.period > 2 * P ? P : 0;
              la.time = (off + t) % Math.max(1e-3, layerB.period);
              lb.time = (off + t - P + layerB.period * 4) % Math.max(1e-3, layerB.period);
              lb.weight = off > 0 ? smoothstep((t / P - 0.6) / 0.4) : 0;
            }
          }
          samplePose(e.rig, layers, local);
          jointMatrices(e.rig, local, joints);
          const y = skinFrame(e.rig, joints, data, L.base + (clip.start + k) * L.V, e.xf);
          if (y < minY) minY = y;
          if (handNode >= 0) {
            const W = e.rig.world;
            const o = handNode * 16;
            const cy = Math.cos(e.xf.yaw);
            const sy = Math.sin(e.xf.yaw);
            handTab[k * 3] = cy * W[o + 12] + sy * W[o + 14];
            handTab[k * 3 + 1] = W[o + 13] + e.xf.dy;
            handTab[k * 3 + 2] = -sy * W[o + 12] + cy * W[o + 14];
          }
          api.stats.bakeFrames++;
          yield;
        }
        // the walk sets the ground: its lowest point over the cycle is the sole on the floor (a raw export can float or sink a few cm)
        if (c.name === 'walk' && Math.abs(minY) > 0.002 && Math.abs(minY) < 0.12) {
          const dy = -minY;
          for (let k = 0; k < clip.frames; k++) {
            const o = (L.base + (clip.start + k) * L.V) * 4;
            for (let v = 0; v < L.V; v++) data[o + v * 4 + 1] += dy;
            handTab[k * 3 + 1] += dy;
          }
          e.xf.dy = dy;
        }
        if (c.name === 'walk') {
          // the no-slide speed: how fast the planted foot moves back in the baked frames (the manifest's figure is the root motion of the take)
          const frameAt = (k) => data.subarray((L.base + (clip.start + k) * L.V) * 4, (L.base + (clip.start + k + 1) * L.V) * 4);
          const soles = soleVertices(frameAt, L.V, clip.frames, footSides(e.rig));
          const m = measureStride(frameAt, clip.frames, clip.dur, soles);
          e.soles = soles;
          e.stride = m;
          if (e.speedSrc.walk === 'none' && m && m.speed > 0.5 && m.speed < 2.5) for (const k of Object.keys(L.clips)) if (L.clips[k].speed > 0) L.clips[k].speed = m.speed;
        }
        hands[ai][c.name] = handTab;
        uploadRows(api.vatTex, L.base + clip.start * L.V, clip.frames * L.V);
      }
    }
  }

  /**
   * Proof helper: world position of each foot of agent i as the GPU draws it now (the same frame blend as the shader, from the baked data and the
   * instance texture). -> { left: [x, y, z], right: [x, y, z] }
   */
  /** World position of agent i's right hand (from the baked hand track of the clip it plays now), or null. */
  api.handOf = (i, out = [0, 0, 0]) => {
    if (!api.ready) return null;
    const a = api.sim.agents[i];
    const tab = api.hands?.[a.avatar]?.[a.anim.a];
    if (!tab || a.anim.w < 0.6) return null;
    const o = state.ids[i] * 8;
    const inst = mat.inst.data;
    const start = api.layout.avatars[a.avatar].clips[a.anim.a].start;
    const f0 = inst[o] - start;
    const f1 = inst[o + 1] - start;
    const t = inst[o + 2];
    const lx = (tab[f0 * 3] + (tab[f1 * 3] - tab[f0 * 3]) * t) * a.scale;
    const ly = (tab[f0 * 3 + 1] + (tab[f1 * 3 + 1] - tab[f0 * 3 + 1]) * t) * a.scale;
    const lz = (tab[f0 * 3 + 2] + (tab[f1 * 3 + 2] - tab[f0 * 3 + 2]) * t) * a.scale;
    const c = Math.cos(a.yaw);
    const sn = Math.sin(a.yaw);
    out[0] = a.x + c * lx + sn * lz;
    out[1] = ly;
    out[2] = a.z - sn * lx + c * lz;
    return out;
  };

  api.solesOf = (i) => {
    // proof helper: world position of every sole vertex of agent i as the GPU draws it now (same frame blend as the shader, clip A only)
    if (!api.ready) return null;
    const a = api.sim.agents[i];
    const e = entriesRef[a.avatar];
    if (!e?.soles) return null;
    const L = api.layout.avatars[a.avatar];
    const o = state.ids[i] * 8;
    const inst = mat.inst.data;
    const f0 = (L.base + inst[o] * L.V) * 4;
    const f1 = (L.base + inst[o + 1] * L.V) * 4;
    const t = inst[o + 2];
    const c = Math.cos(a.yaw);
    const sn = Math.sin(a.yaw);
    const out = { left: [], right: [] };
    for (const side of ['left', 'right']) {
      for (const v of e.soles[side]) {
        const p = [0, 1, 2].map((k) => (dataRef[f0 + v * 4 + k] + (dataRef[f1 + v * 4 + k] - dataRef[f0 + v * 4 + k]) * t) * a.scale);
        out[side].push([v, a.x + c * p[0] + sn * p[2], p[1], a.z - sn * p[0] + c * p[2]]);
      }
    }
    return out;
  };

  // ---- per frame --------------------------------------------------------------------------------------------------------------------------------------
  const pairA = { f0: 0, f1: 0, t: 0 };
  const pairB = { f0: 0, f1: 0, t: 0 };
  function update(dt, t, env = {}) {
    if (disposed) return;
    if (job) {
      const t1 = nowMs();
      try {
        do {
          if (job.next().done) {
            api.stats.bakeMs += nowMs() - t1;
            job = null;
            const f = finish;
            finish = null;
            f().catch(fail);
            break;
          }
        } while (nowMs() - t1 < knobs.bakeMs);
        if (job) api.stats.bakeMs += nowMs() - t1;
      } catch (e) {
        fail(e);
      }
      return;
    }
    if (!api.ready) return;
    const sim = api.sim;
    sim.update(dt, env);
    const mesh = api.mesh;
    const L = api.layout;
    const inst = mat.inst.data;
    const cam = env.camera;
    const cx = cam ? cam.x : 0;
    const cz = cam ? cam.z : 0;
    const far2 = knobs.lodFar * knobs.lodFar;
    const cut2 = knobs.far * knobs.far;
    for (let i = 0; i < sim.agents.length; i++) {
      const a = sim.agents[i];
      const id = state.ids[i];
      if (state.avatarOf[i] !== a.avatar) {
        mesh.setGeometryIdAt(id, state.geometryIds[a.avatar]);
        state.avatarOf[i] = a.avatar;
      }
      const d2 = (a.x - cx) * (a.x - cx) + (a.z - cz) * (a.z - cz);
      const shown = !!a.on && d2 <= cut2;
      a.shown = shown; // (street.js: the blob shadow and the umbrella follow it)
      mesh.setVisibleAt(id, shown);
      if (!shown) continue;
      setPersonMatrix(mesh, id, a.x, a.path === 'road' ? -0.17 : -0.02, a.z, a.yaw, a.scale);
      const clips = L.avatars[a.avatar].clips;
      const ca = clips[a.anim.a] || clips.walk;
      const cb = clips[a.anim.b] || ca;
      const far = d2 > far2;
      framePair(ca, a.anim.pa, pairA, far);
      const o = id * 8;
      inst[o] = pairA.f0;
      inst[o + 1] = pairA.f1;
      inst[o + 2] = pairA.t;
      inst[o + 3] = far ? 1 : a.anim.w;
      if (!far && a.anim.w < 1) {
        framePair(cb, a.anim.pb, pairB, false);
        inst[o + 4] = pairB.f0;
        inst[o + 5] = pairB.f1;
        inst[o + 6] = pairB.t;
      }
      inst[o + 7] = far ? 1 : 0;
    }
    mat.inst.tex.needsUpdate = true;
  }

  function dispose() {
    if (disposed) return; // (idempotent: the scene's undo list and its dispose() may both reach here)
    disposed = true;
    job = null;
    ctl?.abort();
    dropPlaceholder();
    if (api.mesh) {
      api.mesh.parent?.remove(api.mesh);
      api.mesh.dispose();
    }
    mat.dispose();
  }

  return api;
}

/** The moment of `clip` when the given hand is in front of the chest at about two thirds of the body's height (a handle held up). */
function handPoseTime(e, clip, local, joints, handNode) {
  if (handNode < 0) return 0;
  const H = e.avatar.height || 1.75;
  let best = 0;
  let bestScore = Infinity;
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * clip.period;
    samplePose(e.rig, [{ clip, time: t, mask: null, weight: 1 }], local);
    jointMatrices(e.rig, local, joints);
    const W = e.rig.world;
    const o = handNode * 16;
    const fwd = Math.cos(e.xf.yaw) * W[o + 14] - Math.sin(e.xf.yaw) * W[o + 12];
    const score = Math.abs(W[o + 13] - 0.64 * H) + 0.6 * Math.abs(fwd - 0.18);
    if (score < bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best;
}

/** Queue the texels [first, first + count) of a VAT DataTexture for upload, one range a row (three uploads a range as one texSubImage2D row). */
export function uploadRows(tex, first, count) {
  const W = tex.image.width;
  let t = first;
  const end = first + count;
  while (t < end) {
    const rowEnd = (Math.floor(t / W) + 1) * W;
    const n = Math.min(end, rowEnd) - t;
    tex.addUpdateRange(t * 4, n * 4);
    t += n;
  }
  tex.needsUpdate = true;
}

/** Yield to the event loop (the frame loop runs before the next step of the loader). */
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

function smoothstep(x) {
  return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
}

/**
 * The loop length of a bound clip: a closed loop (last key == first key) repeats every `duration`; an open one (the exporter stops one frame short)
 * every duration + one key step.
 */
export function loopPeriod(b) {
  let open = false;
  let step = 0;
  for (const ch of b.channels) {
    if (ch.path !== 'rotation' || ch.times.length < 3) continue;
    const n = ch.times.length;
    step = ch.times[n - 1] - ch.times[n - 2];
    const v = ch.values;
    const dot = Math.abs(v[0] * v[(n - 1) * 4] + v[1] * v[(n - 1) * 4 + 1] + v[2] * v[(n - 1) * 4 + 2] + v[3] * v[(n - 1) * 4 + 3]);
    if (dot < 0.9995) {
      open = true;
      break;
    }
  }
  return Math.max(0.1, b.duration + (open ? step : 0));
}
