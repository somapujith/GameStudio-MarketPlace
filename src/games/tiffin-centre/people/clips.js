// Shared animation clips for the Rocketbox people: binding by bone name, the asset contract's channel rules, and the per-avatar pelvis scale.
//
// One clip library (anims/{m,f}-{core,extra}.glb) drives every avatar of that sex: all avatars have the same 80-bone `Bip01` skeleton with the same bone
// names, so a track `Bip01_L_Thigh.quaternion` binds to whichever person plays it. Only rotations are shared as they are; the one translation track (the
// pelvis) is in metres of the library's rig, so a shorter avatar (a child: same bones, shorter legs) gets a copy of that one track scaled by its hip
// height over the library's: otherwise its pelvis would be held at adult height, feet in the air. Every other track object is shared between the copies.
//
// Node-safe: three's AnimationClip / KeyframeTrack need no WebGL.
import { AnimationClip } from 'three';
import { B, boneKey, isFaceBone, isHelperBone } from './bones.js';

/** 'Bip01_L_Thigh.quaternion' -> { bone: 'Bip01_L_Thigh', prop: 'quaternion' } (a name with no dot: prop ''). */
export function trackTarget(trackName) {
  const s = String(trackName || '');
  const i = s.lastIndexOf('.');
  if (i < 0) return { bone: boneKey(s), prop: '' };
  return { bone: boneKey(s.slice(0, i)), prop: s.slice(i + 1) };
}

/**
 * The channels a shared clip may keep (asset contract): quaternion tracks of body bones, and the pelvis position. Face bones (the runtime drives them),
 * helper / `Nub` bones, scale tracks, translations of anything but the pelvis and tracks of bones the avatar does not have are dropped.
 * `bones`: a Set of (sanitized) bone names the clip will be played on, or null to keep any body bone.
 */
export function keepTrack(trackName, bones = null) {
  const { bone, prop } = trackTarget(trackName);
  if (!bone.startsWith('Bip01_') || isFaceBone(bone) || isHelperBone(bone)) return false; // (the import's own root node, e.g. `rig`, is no bone)
  if (bones && !bones.has(bone)) return false;
  if (prop === 'quaternion') return true;
  if (prop === 'position') return bone === B.pelvis;
  return false;
}

/** A copy of `clip` with only the tracks keepTrack() allows (the track objects are shared, not copied). Name and duration are kept. */
export function cleanClip(clip, bones = null, name = clip.name) {
  const tracks = clip.tracks.filter((t) => keepTrack(t.name, bones));
  const out = new AnimationClip(name, clip.duration, tracks);
  out.userData = { ...(clip.userData || {}) };
  return out;
}

/** The pelvis position track of a clip, or null. */
export function pelvisTrack(clip) {
  for (const t of clip.tracks) {
    const { bone, prop } = trackTarget(t.name);
    if (bone === B.pelvis && prop === 'position') return t;
  }
  return null;
}

/** Mean height (y) of the pelvis over the clip, in the clip's units; null when it has no pelvis track. */
export function pelvisHeight(clip) {
  const t = pelvisTrack(clip);
  if (!t || !t.values.length) return null;
  let sum = 0;
  let n = 0;
  for (let i = 1; i < t.values.length; i += 3) {
    sum += t.values[i];
    n++;
  }
  return n ? sum / n : null;
}

/**
 * `clip` for an avatar whose hip height is `s` times the library's: every track is shared except the pelvis position, which is a scaled copy (x, y and z:
 * the small sway and the in-place drift shrink with the legs too). s within 0.5 % of 1 returns the clip itself.
 */
export function scalePelvis(clip, s) {
  if (!(s > 0) || Math.abs(s - 1) < 0.005) return clip;
  const tracks = clip.tracks.map((t) => {
    const { bone, prop } = trackTarget(t.name);
    if (bone !== B.pelvis || prop !== 'position') return t;
    const c = t.clone();
    for (let i = 0; i < c.values.length; i++) c.values[i] *= s;
    return c;
  });
  const out = new AnimationClip(clip.name, clip.duration, tracks);
  out.userData = { ...(clip.userData || {}), pelvisScale: s };
  return out;
}

/** The pelvis scale an avatar uses: hip / libHip rounded to 1 % (so avatars of nearly the same build share one copy of each clip). */
export function hipScale(hip, libHip) {
  if (!(hip > 0) || !(libHip > 0)) return 1;
  return Math.round((hip / libHip) * 100) / 100;
}

/**
 * The logical clips of one library file: `anims` are the GLB's AnimationClips (named by the LOGICAL name per the asset contract; a clip named by its
 * Rocketbox source, e.g. `m_walk_neutral_01`, is found through the manifest's `src` too), `clips` the manifest's clip table, `sex` 'm' | 'f'.
 * Returns Map(logical name -> cleaned clip) with userData { loop, speed, lib }.
 */
export function libraryClips(anims, clips, sex, lib, bones = null) {
  const byName = new Map();
  for (const a of anims || []) byName.set(a.name, a);
  const out = new Map();
  for (const [name, meta] of Object.entries(clips || {})) {
    if (lib && meta.lib && meta.lib !== lib) continue;
    const src = meta.src ? meta.src[sex] || meta.src.m || meta.src.f : null;
    const raw = byName.get(name) || (src ? byName.get(src) : null);
    if (!raw) continue;
    const c = cleanClip(raw, bones, name);
    c.userData = { loop: meta.loop !== false, speed: Number(meta.speed) || 0, lib: meta.lib || lib || 'core', src: raw.name };
    out.set(name, c);
  }
  return out;
}
