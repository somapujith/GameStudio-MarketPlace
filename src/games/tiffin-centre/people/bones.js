// The Rocketbox `Bip01` skeleton as three.js sees it. GLTFLoader passes every node name through PropertyBinding.sanitizeNodeName (white space becomes `_`), so
// `Bip01 L Thigh` in the file is `Bip01_L_Thigh` on the bone and in the track names. Everything here speaks the sanitized form; `boneKey()` turns either form
// into it. Node-safe (no three import).

/** `Bip01 L Thigh` / `Bip01_L_Thigh` -> `Bip01_L_Thigh` (what GLTFLoader names the bone). */
export const boneKey = (name) => String(name || '').trim().replace(/\s+/g, '_');

export const B = {
  pelvis: 'Bip01_Pelvis',
  spine: 'Bip01_Spine',
  spine1: 'Bip01_Spine1',
  spine2: 'Bip01_Spine2',
  neck: 'Bip01_Neck',
  head: 'Bip01_Head',
  jaw: 'Bip01_MJaw',
  eyeL: 'Bip01_LEye',
  eyeR: 'Bip01_REye',
  blinkTopL: 'Bip01_LEyeBlinkTop',
  blinkTopR: 'Bip01_REyeBlinkTop',
  blinkBotL: 'Bip01_LEyeBlinkBottom',
  blinkBotR: 'Bip01_REyeBlinkBottom',
  cornerL: 'Bip01_LMouthCorner',
  cornerR: 'Bip01_RMouthCorner',
  browOutL: 'Bip01_LOuterEyebrow',
  browOutR: 'Bip01_ROuterEyebrow',
  browInL: 'Bip01_LInnerEyebrow',
  browInR: 'Bip01_RInnerEyebrow',
  browMid: 'Bip01_MMiddleEyebrow',
  lipTop: 'Bip01_MUpperLip',
  lipBot: 'Bip01_MBottomLip',
  cheekL: 'Bip01_LCheek',
  cheekR: 'Bip01_RCheek',
  clavL: 'Bip01_L_Clavicle',
  clavR: 'Bip01_R_Clavicle',
  upperL: 'Bip01_L_UpperArm',
  upperR: 'Bip01_R_UpperArm',
  foreL: 'Bip01_L_Forearm',
  foreR: 'Bip01_R_Forearm',
  handL: 'Bip01_L_Hand',
  handR: 'Bip01_R_Hand',
  thighL: 'Bip01_L_Thigh',
  thighR: 'Bip01_R_Thigh',
  footL: 'Bip01_L_Foot',
  footR: 'Bip01_R_Foot',
  toeL: 'Bip01_L_Toe0',
  toeR: 'Bip01_R_Toe0',
};

/** The arm chain of a side ('L' | 'R' | 'left' | 'right'). */
export function armBones(side) {
  const s = side === 'L' || side === 'left' ? 'L' : 'R';
  return {
    clavicle: `Bip01_${s}_Clavicle`,
    upper: `Bip01_${s}_UpperArm`,
    fore: `Bip01_${s}_Forearm`,
    hand: `Bip01_${s}_Hand`,
    // base joints of the fingers: thumb (0), index (1), middle (2), ring (3), little (4)
    fingers: [0, 1, 2, 3, 4].map((i) => `Bip01_${s}_Finger${i}`),
  };
}

// Face bones: `Bip01 L...` / `Bip01 M...` / `Bip01 R...` with NO space after the side letter (body bones have one: `Bip01 L Thigh`).
const FACE_RE = /^Bip01_[LMR](?!_)[A-Z]/;
/** A bone of the face (jaw, lips, lids, brows, eyes, cheeks ...): the animation libraries carry none of them; the runtime drives them. */
export const isFaceBone = (name) => FACE_RE.test(boneKey(name));
/** The `...Nub` end bones and the `Bip01 Footsteps` helper: never animated. */
export const isHelperBone = (name) => {
  const k = boneKey(name);
  return /Nub$/.test(k) || k === 'Bip01_Footsteps' || k === 'Bip01';
};
