import { describe, expect, it } from 'vitest';
import { AnimationClip, QuaternionKeyframeTrack, VectorKeyframeTrack } from 'three';
import { boneKey, isFaceBone, isHelperBone, armBones } from './bones.js';
import { cleanClip, hipScale, keepTrack, libraryClips, pelvisHeight, pelvisTrack, scalePelvis, trackTarget } from './clips.js';

const q = (bone) => new QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]);
const p = (bone, y = 0.95) => new VectorKeyframeTrack(`${bone}.position`, [0, 1], [0, y, 0, 0.01, y + 0.02, 0]);
const s = (bone) => new VectorKeyframeTrack(`${bone}.scale`, [0, 1], [1, 1, 1, 1, 1, 1]);

function rawClip(name = 'm_walk_neutral_01') {
  return new AnimationClip(name, 1, [
    p('Bip01_Pelvis'), q('Bip01_Pelvis'), q('Bip01_L_Thigh'), p('Bip01_L_Thigh', 0.1), s('Bip01_L_Thigh'),
    q('Bip01_MJaw'), q('Bip01_LEyeBlinkTop'), q('Bip01_Head'), q('Bip01_Footsteps'), q('rig'), q('Bip01_R_Finger0Nub'),
  ]);
}

describe('bone names', () => {
  it('sanitizes like GLTFLoader (white space -> _)', () => {
    expect(boneKey('Bip01 L Thigh')).toBe('Bip01_L_Thigh');
    expect(boneKey('Bip01_L_Thigh')).toBe('Bip01_L_Thigh');
  });
  it('tells face bones from body bones', () => {
    for (const f of ['Bip01 MJaw', 'Bip01 LEyeBlinkTop', 'Bip01_RMouthCorner', 'Bip01 LCaninus', 'Bip01 MMiddleEyebrow']) expect(isFaceBone(f)).toBe(true);
    for (const b of ['Bip01 L Thigh', 'Bip01 R Hand', 'Bip01 Head', 'Bip01 Neck', 'Bip01 Pelvis', 'Bip01 L Finger02']) expect(isFaceBone(b)).toBe(false);
    expect(isHelperBone('Bip01 Footsteps')).toBe(true);
    expect(isHelperBone('Bip01 R Finger0Nub')).toBe(true);
    expect(armBones('left').hand).toBe('Bip01_L_Hand');
    expect(armBones('R').upper).toBe('Bip01_R_UpperArm');
  });
});

describe('clip binding', () => {
  it('parses a track name into bone and property', () => {
    expect(trackTarget('Bip01_L_Thigh.quaternion')).toEqual({ bone: 'Bip01_L_Thigh', prop: 'quaternion' });
  });
  it('keeps body rotations and the pelvis translation only', () => {
    expect(keepTrack('Bip01_L_Thigh.quaternion')).toBe(true);
    expect(keepTrack('Bip01_Pelvis.position')).toBe(true);
    expect(keepTrack('Bip01_L_Thigh.position')).toBe(false);
    expect(keepTrack('Bip01_L_Thigh.scale')).toBe(false);
    expect(keepTrack('Bip01_MJaw.quaternion')).toBe(false);
    expect(keepTrack('rig.quaternion')).toBe(false);
    expect(keepTrack('Bip01_Footsteps.quaternion')).toBe(false);
  });
  it('drops tracks of bones the avatar does not have', () => {
    const bones = new Set(['Bip01_Pelvis', 'Bip01_Head']);
    const c = cleanClip(rawClip(), bones, 'walk');
    expect(c.name).toBe('walk');
    expect(c.tracks.map((t) => t.name).sort()).toEqual(['Bip01_Head.quaternion', 'Bip01_Pelvis.position', 'Bip01_Pelvis.quaternion']);
  });
  it('shares the track objects (no copy) when cleaning', () => {
    const raw = rawClip();
    const c = cleanClip(raw);
    expect(c.tracks.every((t) => raw.tracks.includes(t))).toBe(true);
  });
  it('builds the logical library from source names via the manifest', () => {
    const lib = libraryClips([rawClip('m_walk_neutral_01'), rawClip('idle')], {
      walk: { lib: 'core', loop: true, speed: 1.01, src: { m: 'm_walk_neutral_01', f: 'f_walk_neutral_01' } },
      idle: { lib: 'core', loop: true, src: { m: 'm_idle_neutral_01' } },
      run: { lib: 'extra', loop: true, speed: 3, src: { m: 'm_run_01' } },
    }, 'm', 'core');
    expect([...lib.keys()].sort()).toEqual(['idle', 'walk']);
    expect(lib.get('walk').userData.speed).toBeCloseTo(1.01);
    expect(lib.get('walk').userData.loop).toBe(true);
  });
});

describe('pelvis scale for shorter avatars', () => {
  it('scales only the pelvis translation and shares everything else', () => {
    const c = cleanClip(rawClip());
    const k = scalePelvis(c, 0.6);
    expect(pelvisHeight(k)).toBeCloseTo(pelvisHeight(c) * 0.6, 6);
    const pt = pelvisTrack(k);
    expect(pt).not.toBe(pelvisTrack(c));
    for (const t of k.tracks) if (t !== pt) expect(c.tracks).toContain(t);
    // the source is untouched
    expect(pelvisHeight(c)).toBeCloseTo(0.96, 6);
  });
  it('returns the same clip for a scale of ~1 and rounds the scale to 1 %', () => {
    const c = cleanClip(rawClip());
    expect(scalePelvis(c, 1.003)).toBe(c);
    expect(hipScale(0.6, 0.95)).toBe(0.63);
    expect(hipScale(0, 0.95)).toBe(1);
  });
});
