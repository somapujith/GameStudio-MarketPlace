// The people manifest (asset contract, docs/people/PLAN.md): which avatars exist, which file of each a tier loads, which clip lives in which library,
// and who plays whom (a customer kind / the rider / the inspector / a cook -> an avatar). Pure and node-safe (unit-tested).

export const MANIFEST_PATH = 'people/manifest.json';

/** Tier -> cost knobs of the people (read from QUALITY[tier] when present; these are the defaults per tier). */
export const PEOPLE_KNOBS = {
  //        files  shadows  face (0 none, 1 blink + jaw, 2 + smile / frown / brows)  lookAt (0 none, 1 head + neck, 2 + eyes)  farAnimHz (beyond 12 m)  max (visible)
  // brainHz: the brain stream's decision rate (docs/people/brain.md), read here so a person gets it at spawn
  min: { peopleFiles: 'lo', peopleShadows: false, peopleFace: 0, peopleLookAt: 1, peopleFarAnimHz: 10, peopleMax: 6, brainHz: 10 },
  lite: { peopleFiles: 'lo', peopleShadows: false, peopleFace: 1, peopleLookAt: 1, peopleFarAnimHz: 15, peopleMax: 8, brainHz: 10 },
  low: { peopleFiles: 'lo', peopleShadows: false, peopleFace: 2, peopleLookAt: 2, peopleFarAnimHz: 20, peopleMax: 10, brainHz: 15 },
  medium: { peopleFiles: 'hi', peopleShadows: true, peopleFace: 2, peopleLookAt: 2, peopleFarAnimHz: 30, peopleMax: 14, brainHz: 20 },
  high: { peopleFiles: 'hi', peopleShadows: true, peopleFace: 2, peopleLookAt: 2, peopleFarAnimHz: 60, peopleMax: 18, brainHz: 30 },
};

/** The people knobs of a tier: `cfg` (QUALITY[tier]) wins key by key, the table above fills what it does not set. */
export function peopleKnobs(tier, cfg = null) {
  const d = PEOPLE_KNOBS[tier] || PEOPLE_KNOBS.medium;
  const out = { ...d };
  if (cfg) for (const k of Object.keys(d)) if (cfg[k] !== undefined && cfg[k] !== null) out[k] = cfg[k];
  if (out.peopleFiles !== 'lo' && out.peopleFiles !== 'hi') out.peopleFiles = d.peopleFiles;
  return out;
}

const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

/**
 * Validates and normalises a manifest (throws on one that cannot work: no avatars, no core library). Defaults: height 1.7 (child 1.15), hip 0.53 of the
 * height, roles [], sex 'm', age 'adult'. Avatars without a file are dropped.
 */
export function parseManifest(json) {
  if (!json || typeof json !== 'object') throw new Error('people manifest: not an object');
  const libs = json.libs || {};
  if (!libs.core || (!libs.core.m && !libs.core.f)) throw new Error('people manifest: no core animation library');
  const avatars = [];
  for (const a of Array.isArray(json.avatars) ? json.avatars : []) {
    if (!a || !a.id || !a.files || (!a.files.hi && !a.files.lo)) continue;
    const sex = a.sex === 'f' ? 'f' : 'm';
    const age = a.age === 'child' || a.age === 'elder' ? a.age : 'adult';
    const height = num(a.height, age === 'child' ? 1.15 : 1.7);
    avatars.push({
      id: String(a.id),
      src: a.src || '',
      sex,
      age,
      height,
      hip: num(a.hip, height * 0.53),
      roles: Array.isArray(a.roles) ? a.roles.map(String) : [],
      looks: a.looks || '',
      files: { hi: a.files.hi || a.files.lo, lo: a.files.lo || a.files.hi },
      tris: a.tris || {},
      bytes: a.bytes || {},
    });
  }
  if (!avatars.length) throw new Error('people manifest: no avatars');
  const clips = {};
  for (const [name, c] of Object.entries(json.clips || {})) {
    if (!c || typeof c !== 'object') continue;
    const bySex = {};
    for (const sx of ['m', 'f']) {
      const b = c.bySex?.[sx] || {};
      bySex[sx] = { dur: Number(b.dur) || Number(c.dur) || 0, speed: Number(b.speed) || Number(c.speed) || 0, turn: Number(b.turn ?? c.turn) || 0 };
    }
    clips[name] = { lib: c.lib || 'core', loop: c.loop !== false, dur: Number(c.dur) || 0, speed: Number(c.speed) || 0, turn: Number(c.turn) || 0, src: c.src || {}, bySex };
  }
  const rig = json.rig || {};
  const hip = { m: Number(rig.hip?.m) || 0, f: Number(rig.hip?.f) || 0 };
  return { version: json.version || 1, source: json.source || '', avatars, clips, libs, hands: json.hands || null, rig: { hip } };
}

/** The clip table of one sex: { name: { speed, loop, turn, dur, lib } } (per-sex values where the manifest has them: the walk is 1.01 m/s for him, 1.21 for her). */
export function clipMetaFor(manifest, sex) {
  const out = {};
  for (const [name, c] of Object.entries(manifest.clips)) {
    const b = c.bySex?.[sex === 'f' ? 'f' : 'm'] || {};
    out[name] = { speed: b.speed || c.speed, loop: c.loop, turn: b.turn || c.turn, dur: b.dur || c.dur, lib: c.lib };
  }
  return out;
}

/** The file a tier loads for an avatar ('hi' | 'lo'), resolved against `base` (which ends with '/'). */
export function avatarUrl(avatar, variant, base) {
  const f = variant === 'lo' ? avatar.files.lo : avatar.files.hi;
  return joinUrl(base, f);
}
export const joinUrl = (base, file) => `${String(base || '/').replace(/\/?$/, '/')}${String(file || '').replace(/^\/+/, '')}`;

/**
 * A `?name=/dir/` override of the folder asset files load from (tooling: `tcpeoplebase`, `tccrowdbase`). Only a same-origin absolute path (`/dir/`: not
 * `//host/`, not a scheme, no `\\`) is honoured in a production build; a dev build (`dev`) takes any URL (another stream's dev server). -> base with a
 * trailing slash, or null.
 */
export function assetBaseParam(search, name, { dev = false } = {}) {
  let v = null;
  try {
    v = new URLSearchParams(search || '').get(name);
  } catch {
    return null;
  }
  if (!v) return null;
  if (!dev && !/^\/(?![/\\])[\w\-./]*$/.test(v)) return null;
  return v.endsWith('/') ? v : `${v}/`;
}

/** The library files ({ m, f } urls) of a library name ('core' | 'extra'). */
export function libraryUrls(manifest, lib, base) {
  const l = manifest.libs[lib] || {};
  const out = {};
  if (l.m) out.m = joinUrl(base, l.m);
  if (l.f) out.f = joinUrl(base, l.f);
  return out;
}

/** Customer kind / official / cook -> the manifest role that plays it. */
export const ROLE_OF = {
  office: 'office',
  student: 'student',
  family: 'family',
  uncle: 'uncle',
  autowala: 'autowala',
  techie: 'techie',
  child: 'child',
  delivery: 'delivery',
  inspector: 'inspector',
  cook: 'cook',
};

/** The assets' role names for ours (the manifest says `rider` and `family-kid`, as the brain does). */
export const ROLE_ALIAS = { delivery: 'rider', rider: 'delivery', child: 'family-kid', 'family-kid': 'child' };

/** The roles a shift can bring to the counter (what the loading screen holds one avatar of each). */
export const SHIFT_ROLES = ['office', 'student', 'family', 'child', 'uncle', 'autowala', 'techie', 'delivery', 'inspector', 'cook'];

/** Small deterministic hash (FNV-1a) of anything, as a non-negative integer. */
export function hashOf(v) {
  const s = String(v);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Who plays `role` for `seed`: the avatars listing the role, else (no avatar has it) the ones of the right age (a child for 'child', a grown-up
 * otherwise), else any. `sex` narrows the choice when it can, `avoid` (a Set of ids) is skipped when another candidate exists (two neighbours at the counter
 * should not be twins). `ready(id)` narrows to avatars already loaded when any of them fits (a person appears now instead of waiting for a download).
 * Deterministic in the seed. Returns an avatar entry.
 */
export function pickAvatar(manifest, { role = 'office', seed = 0, sex = null, avoid = null, ready = null } = {}) {
  const all = manifest.avatars;
  const child = role === 'child';
  const alias = ROLE_ALIAS[role];
  let pool = all.filter((a) => a.roles.includes(role) || (alias && a.roles.includes(alias)));
  if (!pool.length) pool = all.filter((a) => (child ? a.age === 'child' : a.age !== 'child'));
  if (!pool.length) pool = all.slice();
  if (sex) {
    const s = pool.filter((a) => a.sex === sex);
    if (s.length) pool = s;
  }
  if (avoid && avoid.size) {
    const s = pool.filter((a) => !avoid.has(a.id));
    if (s.length) pool = s;
  }
  if (ready) {
    const s = pool.filter((a) => ready(a.id));
    if (s.length) pool = s;
  }
  return pool[hashOf(`${role}:${seed}`) % pool.length];
}

/** Every avatar a shift can bring to the counter (all customer kinds, the child, the rider, the inspector): what the loading screen preloads. */
export function shiftAvatars(manifest) {
  const ids = new Set();
  for (const a of manifest.avatars) {
    if (a.roles.some((r) => r in ROLE_OF || r in ROLE_ALIAS) || !a.roles.length) ids.add(a.id);
  }
  return [...ids];
}
