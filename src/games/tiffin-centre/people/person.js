// A Rocketbox person: one GPU-skinned avatar (SkeletonUtils.clone of a loaded template: shared geometry, materials and textures, its own bones), one
// AnimationMixer playing the SHARED clips of its sex, and the procedural layer the clips do not carry, applied AFTER the mixer every frame:
//   - cross-fades by weight (blend.js: never shorter than 0.25 s, the weights always sum to 1, an interrupted fade continues where it was);
//   - locomotion: the walk clip whose own ground speed is nearest, timeScale = speed / clip speed (feet planted), phase-matched across walk clips;
//   - one-shot gestures that fade back into the base;
//   - arm IK (two-bone, blended over the clip): a hand to a point (eating: plate -> mouth, paying: the note over the counter);
//   - head / neck / eye look-at with limits and damping, the eyes leading;
//   - the face on its bones: blinks, the jaw while speaking, mouth corners (smile / frown), brows (angry / surprised);
//   - props in the hands (`hold`).
//
//   createPerson(lib, entry, opts) -> Person (see the API at the bottom). Coordinates: the group FACES +z, feet at y = 0.
import { AnimationMixer, Group, LoopOnce, LoopRepeat, Matrix3, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { B, armBones } from './bones.js';
import { MIN_FADE, STAND_SPEED, blendTo, createBlend, matchPhase, pickLocomotion, stepBlend } from './blend.js';
import { aimAngles, clamp, damp, makeIkOut, rotateBoneWorld, solveTwoBone } from './ik.js';

/** Per-frame cost of the people (performance.now around an actor's whole update: brain, mixer, IK, look-at, face, props): read by the perf probes. `calls` counts persons. `on` false = no timing at all. */
export const PEOPLE_STATS = {
  on: false, ms: 0, calls: 0, parts: { mixer: 0, ik: 0, look: 0, face: 0 },
  reset() {
    this.ms = 0;
    this.calls = 0;
    for (const k of Object.keys(this.parts)) this.parts[k] = 0;
  },
};
const tnow = () => (PEOPLE_STATS.on ? performance.now() : 0);

const LOCO_SET = new Set(['walk_slow', 'walk', 'walk_fast', 'run']);
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

// scratch (no allocation per frame)
const _v1 = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();
const _v4 = new Vector3();
const _pole = new Vector3();
const _q1 = new Quaternion();
const _q2 = new Quaternion();
const _q3 = new Quaternion();
const _gq = new Quaternion();
const _gqi = new Quaternion();
const _pq = new Quaternion();
const _ang = { yaw: 0, pitch: 0 };
const _ik = makeIkOut();
const _m4 = new Matrix4();
const _mA = new Matrix4();
const _mB = new Matrix4();
const _mC = new Matrix4();
const _mL = new Matrix4();
const _t3 = new Vector3();
const _s3 = new Vector3();

/** The clip names a person falls back to when the library has not got the one asked for. */
const FALLBACK = {
  idle2: 'idle', wait: 'idle', look_around: 'idle', impatient: 'wait', angry_idle: 'impatient', listen: 'idle', phone_talk: 'phone_text',
  walk_slow: 'walk', walk_fast: 'walk', run: 'walk_fast', talk_excited: 'talk', talk_angry: 'talk', work_mid: 'work_table', work_table: 'idle',
  // one-shots the library may not have yet (m1): the nearest it has
  cheer: 'wave', clap: 'wave', laugh: 'nod', drink_idle: 'idle', phone_text: 'idle',
};

export function createPerson(lib, entry, opts = {}) {
  const knobs = lib.knobs || {};
  const faceLevel = opts.face ?? knobs.peopleFace ?? 2;
  const lookLevel = opts.look ?? knobs.peopleLookAt ?? 2;
  const root = skeletonClone(entry.template);
  root.position.set(0, 0, 0);
  const group = new Group();
  group.name = opts.name || `person-${entry.def.id}`;
  group.userData.avatar = entry.def.id;
  group.add(root);
  // one skeleton for every skinned primitive of the person (SkeletonUtils clones one per mesh: two bone uploads a frame for nothing)
  const meshes = [];
  root.traverse((o) => {
    if (o.isMesh) meshes.push(o);
  });
  const shared = meshes.find((m) => m.isSkinnedMesh)?.skeleton || null;
  for (const m of meshes) {
    if (m.isSkinnedMesh && shared && m.skeleton !== shared && m.skeleton.bones.length === shared.bones.length && m.skeleton.bones.every((b, i) => b === shared.bones[i])) {
      m.skeleton.dispose();
      m.bind(shared, m.bindMatrix);
    }
    m.frustumCulled = false;
  }
  const bones = new Map();
  root.traverse((o) => {
    if (o.isBone || /^Bip01/.test(o.name)) bones.set(o.name, o);
  });
  const bone = (n) => bones.get(n) || null;

  // ---- rest data (the template's node transforms are the bind pose), measured in the avatar's own space (group at the origin, facing +z)
  group.updateMatrixWorld(true);
  const restQ = new Map();
  const restP = new Map();
  const restWorldQ = new Map();
  const parentToLocal = new Map(); // avatar-space direction -> parent-local (with the parent's scale: the import may scale bones)
  const remember = (name) => {
    const b = bone(name);
    if (!b) return;
    restQ.set(name, b.quaternion.clone());
    restP.set(name, b.position.clone());
    restWorldQ.set(name, b.getWorldQuaternion(new Quaternion()));
    if (b.parent) parentToLocal.set(name, new Matrix3().setFromMatrix4(_m4.copy(b.parent.matrixWorld).invert()));
  };
  const FACE = [B.jaw, B.eyeL, B.eyeR, B.blinkTopL, B.blinkTopR, B.blinkBotL, B.blinkBotR, B.cornerL, B.cornerR, B.browInL, B.browInR, B.browOutL, B.browOutR, B.browMid, B.lipBot, B.cheekL, B.cheekR];
  for (const n of [...FACE, B.neck, B.head]) remember(n);
  // local axes of a bone that point along an avatar-space direction (so "forward", "left" mean the same on every rig)
  const localAxis = (name, dir) => {
    const q = restWorldQ.get(name);
    return q ? dir.clone().applyQuaternion(q.clone().invert()).normalize() : dir.clone();
  };
  const headFwd = localAxis(B.head, Z);
  const eyeFwdL = localAxis(B.eyeL, Z);
  const eyeFwdR = localAxis(B.eyeR, Z);
  const jawAxis = localAxis(B.jaw, X);
  const lidAxisL = localAxis(B.blinkTopL, X);
  const lidAxisR = localAxis(B.blinkTopR, X);
  const lidBotAxisL = localAxis(B.blinkBotL, X);
  const lidBotAxisR = localAxis(B.blinkBotR, X);
  // avatar-space offsets -> each face bone's parent space
  const offsetLocal = (name, x, y, z) => {
    const m = parentToLocal.get(name);
    return m ? new Vector3(x, y, z).applyMatrix3(m) : new Vector3(x, y, z);
  };
  const SMILE = { L: offsetLocal(B.cornerL, 0.006, 0.008, -0.0035), R: offsetLocal(B.cornerR, -0.006, 0.008, -0.0035), CL: offsetLocal(B.cheekL, 0.001, 0.003, 0.001), CR: offsetLocal(B.cheekR, -0.001, 0.003, 0.001) };
  const FROWN = { L: offsetLocal(B.cornerL, 0.001, -0.0065, -0.001), R: offsetLocal(B.cornerR, -0.001, -0.0065, -0.001) };
  const BROW_DOWN = { L: offsetLocal(B.browInL, -0.003, -0.006, 0.0015), R: offsetLocal(B.browInR, 0.003, -0.006, 0.0015), M: offsetLocal(B.browMid, 0, -0.005, 0.001) };
  // blinks: the lid bones sit ON the lids (not at the eye's centre): they slide down over the eyeball (and a little forward round it), the lower lid rises a little
  const LID = { L: offsetLocal(B.blinkTopL, 0, -0.0115, 0.0025), R: offsetLocal(B.blinkTopR, 0, -0.0115, 0.0025), BL: offsetLocal(B.blinkBotL, 0, 0.0025, 0.0005), BR: offsetLocal(B.blinkBotR, 0, 0.0025, 0.0005) };
  const BROW_UP = { L: offsetLocal(B.browOutL, 0, 0.005, 0), R: offsetLocal(B.browOutR, 0, 0.005, 0), IL: offsetLocal(B.browInL, 0, 0.007, 0), IR: offsetLocal(B.browInR, 0, 0.007, 0) };

  // hand grips: a frame at the palm (x along the fingers, y towards the thumb side, z out of the palm), from the rest pose's finger joints
  const grips = { left: null, right: null };
  const gripFor = (side) => {
    if (grips[side]) return grips[side];
    const a = armBones(side);
    const hand = bone(a.hand);
    if (!hand) return null;
    group.updateMatrixWorld(true);
    // rest positions (the bones may be animated now: measure on the template, which never moves)
    const tpl = (n) => entry.template.getObjectByName(n);
    entry.template.updateMatrixWorld(true);
    const hp = tpl(a.hand).getWorldPosition(new Vector3());
    const mid = tpl(a.fingers[2])?.getWorldPosition(new Vector3()) || hp.clone().add(new Vector3(side === 'left' ? 0.08 : -0.08, 0, 0));
    const idx = tpl(a.fingers[1])?.getWorldPosition(new Vector3()) || mid.clone().add(new Vector3(0, 0, 0.02));
    const pinky = tpl(a.fingers[4])?.getWorldPosition(new Vector3()) || mid.clone().add(new Vector3(0, 0, -0.02));
    const fx = mid.clone().sub(hp).normalize();
    const fy = idx.clone().sub(pinky);
    fy.addScaledVector(fx, -fy.dot(fx)).normalize();
    const fz = new Vector3().crossVectors(fx, fy).normalize();
    // the palm faces down in the bind pose's T: make z point OUT of the palm (down at rest) on both sides
    if (fz.y > 0) {
      fz.negate();
      fy.negate();
    }
    const len = mid.distanceTo(hp);
    const origin = hp.clone().addScaledVector(fx, len * 0.75).addScaledVector(fz, len * 0.35);
    const gripRest = new Matrix4().makeBasis(fx, fy, fz).setPosition(origin);
    const handRest = tpl(a.hand).matrixWorld;
    const g = new Object3D();
    g.name = `grip-${side}`;
    new Matrix4().copy(handRest).invert().multiply(gripRest).decompose(g.position, g.quaternion, g.scale);
    hand.add(g);
    grips[side] = g;
    return g;
  };

  // ---- animation
  const meta = lib.clipMetaFor ? lib.clipMetaFor(entry.sex) : lib.clipMeta || {};
  const mixer = new AnimationMixer(root);
  const actions = new Map();
  const actionList = [];
  const action = (name) => {
    let n = name;
    for (let i = 0; i < 4 && n && !lib.hasClip(entry.sex, n); i++) n = FALLBACK[n];
    if (!n || !lib.hasClip(entry.sex, n)) return null;
    let a = actions.get(n);
    if (!a) {
      const clip = lib.clipFor(entry, n);
      if (!clip) return null;
      a = mixer.clipAction(clip);
      const loop = clip.userData?.loop !== false && meta[n]?.loop !== false;
      a.setLoop(loop ? LoopRepeat : LoopOnce, Infinity);
      a.clampWhenFinished = !loop;
      a.userData = { name: n, loop, speed: meta[n]?.speed || clip.userData?.speed || 0 };
      actions.set(n, a);
      actionList.push(a);
    }
    return a;
  };
  const blend = createBlend();
  // turn clips rotate the body in place (manifest `turn`): the brain's path turns the group instead, so the clip's own yaw is cancelled on the avatar's
  // root, weighted like the clip (a turn fading out un-cancels as it goes): the feet step, the body faces where the path says, never twice the turn
  const yawTables = new Map();
  const yawTable = (clip) => {
    let tb = yawTables.get(clip);
    if (tb) return tb;
    const tr = clip.tracks.find((k) => k.name === `${B.pelvis}.quaternion`);
    tb = { times: tr ? tr.times : new Float32Array([0]), yaw: new Float32Array(tr ? tr.times.length : 1) };
    if (tr) {
      const v = tr.values;
      _q2.set(v[0], v[1], v[2], v[3]).invert();
      let prev = 0;
      for (let i = 0; i < tr.times.length; i++) {
        _q1.set(v[i * 4], v[i * 4 + 1], v[i * 4 + 2], v[i * 4 + 3]).multiply(_q2);
        let y = 2 * Math.atan2(_q1.y, _q1.w);
        while (y - prev > Math.PI) y -= 2 * Math.PI;
        while (y - prev < -Math.PI) y += 2 * Math.PI;
        tb.yaw[i] = y;
        prev = y;
      }
    }
    yawTables.set(clip, tb);
    return tb;
  };
  const yawAt = (tb, t) => {
    const T = tb.times;
    if (t <= T[0]) return tb.yaw[0];
    const n = T.length - 1;
    if (t >= T[n]) return tb.yaw[n];
    let i = 1;
    while (T[i] < t) i++;
    const k = (t - T[i - 1]) / (T[i] - T[i - 1] || 1);
    return tb.yaw[i - 1] + (tb.yaw[i] - tb.yaw[i - 1]) * k;
  };
  const turnComp = () => {
    let c = 0;
    for (const e of blend.list) {
      const a = e.key;
      if (!a.userData.name.startsWith('turn_')) continue;
      c += e.w * yawAt(yawTable(a.getClip()), a.time);
    }
    root.rotation.y = -c;
  };
  const st = {
    base: null, // the intent's base clip (looping)
    baseAct: null, // the action playing as the base now (a walk clip while moving)
    gesture: null, // { act, id, fade }
    gestureId: null,
    speed: 0,
    turn: 0,
    loco: null, // current locomotion clip name
    turnClip: null, // a turn-in-place clip the brain asked for (turn_l90 / turn_r90 / turn_180)
    turnDur: 0,
    seed: Number(opts.seed) || 0,
  };
  const setTop = (act, fade) => {
    if (!act) return;
    if (!act.isRunning()) {
      act.reset();
      act.play();
    }
    act.enabled = true;
    blendTo(blend, act, fade);
  };
  const startBase = (fade) => {
    // what plays as the base: a turn clip while turning in place, a walk clip matched to the ground speed while moving, else the intent's base
    let act = null;
    const moving = st.speed >= STAND_SPEED || Math.abs(st.turn) > 0.4;
    if (st.turnClip && !(st.speed >= STAND_SPEED)) {
      act = action(st.turnClip);
      if (act && act !== st.baseAct) {
        act.reset();
        act.play();
        // the clip's steps over the brain's turn time (the body's yaw comes from the walk path: the clip's own turn is cancelled, see turnComp)
        const cd = act.getClip().duration;
        act.setEffectiveTimeScale(st.turnDur > 0.1 ? Math.min(3, Math.max(0.6, cd / st.turnDur)) : 1);
      }
      if (act) st.loco = null;
    }
    if (!act && moving) {
      // a shorter avatar strides shorter on the same clip (its pelvis track is scaled): its cadence is the ground speed over the scaled clip speed
      const sc = entry.scale > 0 ? entry.scale : 1;
      const pick = pickLocomotion(Math.max(st.speed, Math.abs(st.turn) > 0.4 ? 0.45 : 0) / sc, meta, st.loco);
      if (pick) {
        act = action(pick.name);
        if (act) {
          const prev = st.baseAct;
          if (prev !== act && prev && LOCO_SET.has(prev.userData.name) && !act.isRunning()) {
            act.reset();
            act.play();
            act.time = matchPhase(prev.time, prev.getClip().duration, act.getClip().duration);
          }
          act.setEffectiveTimeScale(st.speed >= STAND_SPEED ? pick.timeScale : 0.6);
          st.loco = act.userData.name;
        }
      }
    }
    if (!act) {
      st.loco = null;
      // a walk clip asked for as the base while standing would walk on the spot: stand instead
      const want = st.base && !LOCO_SET.has(st.base) ? st.base : 'idle';
      act = action(want) || action('idle');
      if (act) act.setEffectiveTimeScale(1);
    }
    if (!act) return;
    if (act !== st.baseAct) {
      if (!act.isRunning()) {
        act.reset();
        act.play();
        // two people starting the same idle on the same frame should not breathe in sync
        if (act.userData.loop) act.time = ((st.seed * 0.618) % 1) * act.getClip().duration;
      }
      st.baseAct = act;
    }
    if (!st.gesture) setTop(act, fade);
  };

  // ---- the procedural layer's state
  const look = { target: new Vector3(), has: false, w: 0, yaw: 0, pitch: 0, eyeW: 0 };
  const face = {
    smile: 0, frown: 0, brow: 0, // targets (-1..1 for brow: + angry, - surprised)
    s: 0, f: 0, b: 0, // smoothed
    talkUntil: 0, talkAmp: 0, jaw: 0,
    blinkAt: 1 + (st.seed % 7) * 0.5, blink: 0,
  };
  const reach = { left: { w: 0, goal: 0, target: new Vector3(), pole: new Vector3(), has: false }, right: { w: 0, goal: 0, target: new Vector3(), pole: new Vector3(), has: false } };
  const held = { left: null, right: null };
  let clock = 0;
  let disposed = false;

  // ---- per-frame procedural passes

  // World transforms are composed by hand along the few chains the passes need (parent's matrixWorld x local TRS): getWorldPosition /
  // getWorldQuaternion / updateMatrixWorld would each recompute a whole ancestor chain or subtree, several times a frame per person.
  const localM = (b, out) => out.compose(b.position, b.quaternion, b.scale);
  const quatOf = (m, out) => {
    m.decompose(_t3, out, _s3);
    return out;
  };

  function applyReach(side, dt) {
    const r = reach[side];
    r.w = damp(r.w, r.has ? r.goal : 0, 7, dt);
    if (r.w < 0.003) return;
    const a = armBones(side);
    const up = bone(a.upper);
    const fo = bone(a.fore);
    const ha = bone(a.hand);
    if (!up || !fo || !ha || !up.parent) return;
    up.parent.updateWorldMatrix(true, false); // the spine chain and the clavicle, once
    _mA.multiplyMatrices(up.parent.matrixWorld, localM(up, _mL));
    _mB.multiplyMatrices(_mA, localM(fo, _mL));
    _mC.multiplyMatrices(_mB, localM(ha, _mL));
    _v1.setFromMatrixPosition(_mA);
    _v2.setFromMatrixPosition(_mB);
    _v3.setFromMatrixPosition(_mC);
    // the pole: out to the side, behind and below the elbow (a natural elbow), in the body's frame
    _pole.set(side === 'left' ? 0.35 : -0.35, -0.45, -0.3).applyQuaternion(_gq).add(_v2);
    solveTwoBone(_v1, _v2, _v3, r.target, r.pole.lengthSq() > 0 ? r.pole : _pole, _ik);
    quatOf(up.parent.matrixWorld, _pq);
    rotateBoneWorld(up, _ik.q1, _pq, r.w);
    _q3.copy(_pq).multiply(up.quaternion); // the upper arm's new world rotation
    rotateBoneWorld(fo, _ik.q2, _q3, r.w);
  }

  function applyLook(dt) {
    const head = bone(B.head);
    const neck = bone(B.neck);
    if (!head || !neck || !neck.parent || lookLevel <= 0) return;
    look.w = damp(look.w, look.has ? 1 : 0, look.has ? 4 : 2.5, dt);
    if (look.w < 0.003) return;
    const n2 = neck.parent;
    n2.updateWorldMatrix(true, false);
    _mA.multiplyMatrices(n2.matrixWorld, localM(neck, _mL));
    _mB.multiplyMatrices(_mA, localM(head, _mL));
    _v1.setFromMatrixPosition(_mB);
    // the target in the body frame, its aim angles, clamped to what a neck does
    _v2.copy(look.target).sub(_v1).applyQuaternion(_gqi);
    aimAngles(_v2.x, _v2.y, _v2.z, _ang);
    let gy = _ang.yaw;
    let gp = _ang.pitch;
    const behind = Math.abs(gy) > 1.75;
    gy = clamp(gy, -1.15, 1.15);
    gp = clamp(gp, -0.5, 0.38);
    const k = behind ? 0 : 1;
    look.yaw = damp(look.yaw, gy * k, 6, dt);
    look.pitch = damp(look.pitch, gp * k, 6, dt);
    // where the animated head looks now (body frame)
    quatOf(_mB, _q1);
    _v3.copy(headFwd).applyQuaternion(_q1).applyQuaternion(_gqi);
    aimAngles(_v3.x, _v3.y, _v3.z, _ang);
    const dy = (look.yaw - _ang.yaw) * look.w;
    const dp = (look.pitch - _ang.pitch) * look.w;
    // the correction as a world rotation: pitch about the body's left axis (after the yaw), yaw about up
    _q2.setFromAxisAngle(Y, dy);
    _q3.setFromAxisAngle(_v4.copy(X).applyAxisAngle(Y, look.yaw), -dp);
    _q2.premultiply(_q3);
    _q2.premultiply(_gq).multiply(_gqi);
    quatOf(n2.matrixWorld, _pq);
    rotateBoneWorld(neck, _q2, _pq, 0.4);
    _pq.multiply(neck.quaternion); // the neck's new world rotation
    rotateBoneWorld(head, _q2, _pq, 0.6);
    // the eyes go straight to the target within ~25 degrees of the head (they lead: no damping beyond their own fast one)
    if (lookLevel >= 2) {
      _mA.multiplyMatrices(n2.matrixWorld, localM(neck, _mL));
      _mB.multiplyMatrices(_mA, localM(head, _mL)); // the head after the look
      _q3.copy(_pq).multiply(head.quaternion);
      for (let i = 0; i < 2; i++) {
        const name = i ? B.eyeR : B.eyeL;
        const e = bone(name);
        if (!e) continue;
        e.quaternion.copy(restQ.get(name));
        _mC.multiplyMatrices(_mB, localM(e, _mL));
        _v1.setFromMatrixPosition(_mC);
        _q1.copy(_q3).multiply(e.quaternion);
        _v2.copy(i ? eyeFwdR : eyeFwdL).applyQuaternion(_q1);
        _v3.copy(look.target).sub(_v1).normalize();
        const ang = _v2.angleTo(_v3);
        if (ang < 1e-4) continue;
        _q2.setFromUnitVectors(_v2, _v3);
        rotateBoneWorld(e, _q2, _q3, Math.min(1, 0.42 / ang) * look.w);
      }
    }
  }

  function setFaceBone(name, rot, axis, angle, off) {
    const b = bone(name);
    if (!b || !restQ.has(name)) return;
    b.quaternion.copy(restQ.get(name));
    if (axis && angle) b.quaternion.multiply(_q1.setFromAxisAngle(axis, angle));
    b.position.copy(restP.get(name));
    if (off) b.position.add(off);
    void rot;
  }
  function applyFace(dt) {
    if (faceLevel <= 0) return;
    // blinks: every 2 to 6 s, 0.16 s shut-and-open (a double blink now and then)
    if (clock >= face.blinkAt) {
      face.blink = 1e-3;
      const r = ((Math.sin(st.seed * 12.9898 + clock * 78.233) * 43758.5453) % 1 + 1) % 1;
      face.blinkAt = clock + (r < 0.12 ? 0.32 : 2 + 4 * r);
    }
    let lid = 0;
    if (face.blink > 0) {
      face.blink += dt / 0.16;
      lid = Math.sin(Math.min(1, face.blink) * Math.PI);
      if (face.blink >= 1) face.blink = 0;
    }
    if (face.debugLid !== undefined) lid = face.debugLid;
    // speech: the jaw opens on a syllable rhythm while talking
    const talking = clock < face.talkUntil;
    const syl = talking ? Math.max(0, Math.sin(clock * 15.7) * 0.6 + Math.sin(clock * 9.3 + 1.3) * 0.4) : 0;
    face.jaw = face.debugJaw !== undefined ? face.debugJaw : damp(face.jaw, syl * face.talkAmp, 22, dt);
    const lidBase = face.b > 0 ? 0.22 * face.b : 0; // angry: narrowed eyes
    const lidT = Math.min(1, lid + lidBase);
    setFaceBone(B.blinkTopL, 0, null, 0, _v1.copy(LID.L).multiplyScalar(lidT));
    setFaceBone(B.blinkTopR, 0, null, 0, _v1.copy(LID.R).multiplyScalar(lidT));
    setFaceBone(B.blinkBotL, 0, null, 0, _v1.copy(LID.BL).multiplyScalar(lid));
    setFaceBone(B.blinkBotR, 0, null, 0, _v1.copy(LID.BR).multiplyScalar(lid));
    setFaceBone(B.jaw, 0, jawAxis, face.jaw * 0.2 * JAW_SIGN, null);
    if (faceLevel < 2) return;
    face.s = damp(face.s, face.smile, 5, dt);
    face.f = damp(face.f, face.frown, 5, dt);
    face.b = damp(face.b, face.brow, 6, dt);
    _v1.copy(SMILE.L).multiplyScalar(face.s).addScaledVector(FROWN.L, face.f);
    setFaceBone(B.cornerL, 0, null, 0, _v1);
    _v2.copy(SMILE.R).multiplyScalar(face.s).addScaledVector(FROWN.R, face.f);
    setFaceBone(B.cornerR, 0, null, 0, _v2);
    setFaceBone(B.cheekL, 0, null, 0, _v3.copy(SMILE.CL).multiplyScalar(face.s));
    setFaceBone(B.cheekR, 0, null, 0, _v3.copy(SMILE.CR).multiplyScalar(face.s));
    const down = Math.max(0, face.b);
    const upB = Math.max(0, -face.b);
    _v1.copy(BROW_DOWN.L).multiplyScalar(down).addScaledVector(BROW_UP.IL, upB);
    setFaceBone(B.browInL, 0, null, 0, _v1);
    _v2.copy(BROW_DOWN.R).multiplyScalar(down).addScaledVector(BROW_UP.IR, upB);
    setFaceBone(B.browInR, 0, null, 0, _v2);
    _v3.copy(BROW_DOWN.M).multiplyScalar(down);
    setFaceBone(B.browMid, 0, null, 0, _v3);
    _v1.copy(BROW_UP.L).multiplyScalar(upB);
    setFaceBone(B.browOutL, 0, null, 0, _v1);
    _v2.copy(BROW_UP.R).multiplyScalar(upB);
    setFaceBone(B.browOutR, 0, null, 0, _v2);
  }

  // ---- API
  const api = {
    group,
    root,
    meshes,
    avatar: entry.def,
    sex: entry.sex,
    height: entry.height,
    hip: entry.hip,
    get triangles() {
      return entry.tris;
    },
    get mixer() {
      return mixer;
    },
    /** A bone by its (sanitized) name: `Bip01_R_Hand` (or `Bip01 R Hand`). */
    bone: (name) => bone(String(name).replace(/\s+/g, '_')),
    /** The base (looping) clip: idle, wait, talk ... It plays whenever the person is not moving and no gesture is on top. */
    setBase(name, fade = MIN_FADE) {
      if (!name || name === st.base) return;
      st.base = name;
      startBase(fade);
    },
    /** A one-shot clip over the base (nod, wave, headshake ...), back to the base `fade` s before its end. `id` dedupes repeats of the same intent. */
    gesture(name, fade = MIN_FADE, id = null) {
      const act = action(name);
      if (!act) return false;
      st.gesture = { act, fade: Math.max(MIN_FADE, fade), id };
      act.reset();
      act.setEffectiveTimeScale(1);
      act.play();
      blendTo(blend, act, fade);
      return true;
    },
    /** Ground speed (m/s) and in-place turn rate (rad/s): picks and times the walk clip (or the base when standing). */
    setMotion({ speed = 0, turn = 0 } = {}) {
      const s = Math.max(0, Number(speed) || 0);
      const tr = Number(turn) || 0;
      const wasMoving = st.speed >= STAND_SPEED || Math.abs(st.turn) > 0.4;
      st.speed = s;
      st.turn = tr;
      const moving = s >= STAND_SPEED || Math.abs(tr) > 0.4;
      if (moving !== wasMoving || moving) {
        if (moving && st.gesture) {
          // walking off cancels a gesture (full-body clips: legs would freeze)
          st.gesture = null;
        }
        startBase(moving !== wasMoving ? 0.3 : MIN_FADE);
      }
    },
    /**
     * Apply a brain intent (docs/people/PLAN.md): base, gesture / gestureId, fade, speed, gaze point (gazeX/Y/Z, or `gazeAt` already resolved by the
     * caller), face { smile, frown, brow, talk }. Props are the caller's (it owns the objects): see hold().
     */
    play(intent) {
      if (!intent) return;
      const fade = Math.max(MIN_FADE, Number(intent.fade) || MIN_FADE);
      if (intent.base && intent.base !== st.base) api.setBase(intent.base, fade);
      if (intent.gesture && intent.gestureId !== st.gestureId) {
        st.gestureId = intent.gestureId;
        if (st.speed < STAND_SPEED) api.gesture(intent.gesture, fade, intent.gestureId);
      } else if (!intent.gesture) st.gestureId = intent.gestureId ?? st.gestureId;
      if (intent.speed !== undefined && intent.speed !== null) api.setMotion({ speed: intent.speed, turn: intent.turn || 0 });
      if (Number.isFinite(intent.gazeX) && Number.isFinite(intent.gazeY) && Number.isFinite(intent.gazeZ)) api.lookAt(_v4.set(intent.gazeX, intent.gazeY, intent.gazeZ));
      else if (intent.gaze === null) api.lookAt(null);
      if (intent.face) api.setFace(intent.face);
    },
    /** World point the head and eyes turn to (null: back to the animation's own head). */
    lookAt(v) {
      if (v && Number.isFinite(v.x + v.y + v.z)) {
        look.target.copy(v);
        look.has = true;
      } else look.has = false;
    },
    /** { smile 0..1, frown 0..1, brow -1..1 (+ angry, - raised), talk 0..1 (opens the jaw like setSpeaking) } */
    setFace(f = {}) {
      if (f.smile !== undefined) face.smile = clamp(Number(f.smile) || 0, 0, 1);
      if (f.frown !== undefined) face.frown = clamp(Number(f.frown) || 0, 0, 1);
      if (f.brow !== undefined) face.brow = clamp(Number(f.brow) || 0, -1, 1);
      if (f.talk > 0 && clock >= face.talkUntil) api.setSpeaking(400, f.talk);
    },
    /** The mouth moves for `ms` milliseconds. */
    setSpeaking(ms, intensity = 0.7) {
      const s = Math.max(0, Number(ms) || 0) / 1000;
      face.talkUntil = Math.max(face.talkUntil, clock + s);
      face.talkAmp = clamp(Number(intensity) || 0.7, 0.2, 1);
    },
    /** Tuning / screenshots: hold the lids (0 open .. 1 shut) and the jaw (0 .. 1); undefined releases. */
    debugFace({ lid, jaw } = {}) {
      face.debugLid = lid;
      face.debugJaw = jaw;
    },
    get speaking() {
      return clock < face.talkUntil;
    },
    /** Milliseconds of speech left (the brain's ctx.speaking). */
    get speakingMs() {
      return clock < face.talkUntil ? (face.talkUntil - clock) * 1000 : 0;
    },
    /** A turn-in-place clip the brain asked for (null: none) and the time the brain gives the turn (s). */
    setTurn(name, dur = 0) {
      const n = name && lib.hasClip(entry.sex, name) ? name : null;
      if (n === st.turnClip) return;
      st.turnClip = n;
      st.turnDur = Number(dur) || 0;
      startBase(0.25);
    },
    /** Put `obj` in a hand ('left' | 'right'), positioned in the palm's grip frame (x along the fingers, y to the thumb side, z out of the palm); null empties it. */
    hold(side, obj) {
      const s = side === 'left' || side === 'L' ? 'left' : 'right';
      if (held[s] === obj) return;
      if (held[s]) held[s].removeFromParent();
      held[s] = obj || null;
      if (obj) gripFor(s)?.add(obj);
    },
    held: (side) => held[side === 'left' || side === 'L' ? 'left' : 'right'],
    grip: (side) => gripFor(side === 'left' || side === 'L' ? 'left' : 'right'),
    /** Move a hand to a world point (two-bone IK over the clip), weight 0..1 (smoothed); null releases it. `pole` (optional world point) bends the elbow. */
    reach(side, target, weight = 1, pole = null) {
      const r = reach[side === 'left' || side === 'L' ? 'left' : 'right'];
      if (target) {
        r.target.copy(target);
        r.goal = clamp(weight, 0, 1);
        r.has = true;
        if (pole) r.pole.copy(pole);
        else r.pole.set(0, 0, 0);
      } else r.has = false;
    },
    /** Where the mouth is (world): the eating IK's goal. */
    mouth(out) {
      const h = bone(B.head);
      if (!h) return out.set(0, entry.height - 0.12, 0.1).applyMatrix4(group.matrixWorld);
      h.getWorldPosition(out);
      group.getWorldQuaternion(_gq);
      return out.add(_v4.set(0, -0.07, 0.1).applyQuaternion(_gq));
    },
    /** Ground speed now (m/s): what setMotion was given. */
    get speed() {
      return st.speed;
    },
    get state() {
      return { base: st.base, playing: st.baseAct?.userData.name || null, loco: st.loco, gesture: st.gesture?.act.userData.name || null, speed: st.speed, weights: blend.list.map((e) => [e.key.userData.name, +e.w.toFixed(3)]) };
    },
    /**
     * Advance by dt seconds. `full` false = animation only (an off-screen person: no look-at, IK or face, which nobody sees).
     */
    update(dt, t, full = true) {
      if (disposed) return;
      const d = Math.min(0.25, Math.max(0, Number(dt) || 0));
      clock += d;
      if (!st.baseAct) startBase(MIN_FADE);
      // a gesture hands back to the base before it ends
      const g = st.gesture;
      if (g) {
        const dur = g.act.getClip().duration;
        if (!g.act.isRunning() || g.act.time >= dur - g.fade || g.act.time >= dur - 1e-3) {
          st.gesture = null;
          if (st.baseAct) setTop(st.baseAct, g.fade);
        }
      }
      stepBlend(blend, d);
      // weights onto the actions; a clip that left the blend stops (plain loops: no iterator or closure per frame)
      for (let i = 0; i < actionList.length; i++) actionList[i].userData.w = -1;
      for (let i = 0; i < blend.list.length; i++) blend.list[i].key.userData.w = blend.list[i].w;
      for (let i = 0; i < actionList.length; i++) {
        const a = actionList[i];
        const w = a.userData.w;
        if (w >= 0) {
          if (!a.isRunning()) a.play();
          a.setEffectiveWeight(w);
        } else if (a.isRunning() && a !== st.baseAct) a.stop();
        else if (a === st.baseAct) a.setEffectiveWeight(0);
      }
      const P = PEOPLE_STATS;
      const t0 = tnow();
      mixer.update(d);
      if (st.turnClip || root.rotation.y !== 0) turnComp();
      let tA = tnow();
      if (t0) P.parts.mixer += tA - t0;
      if (full) {
        group.updateWorldMatrix(true, false);
        quatOf(group.matrixWorld, _gq);
        _gqi.copy(_gq).invert();
        if (reach.left.has || reach.left.w > 0.003) applyReach('left', d);
        if (reach.right.has || reach.right.w > 0.003) applyReach('right', d);
        let tB = tnow();
        if (tA) P.parts.ik += tB - tA;
        applyLook(d);
        tA = tnow();
        if (tB) P.parts.look += tA - tB;
        applyFace(d);
        tB = tnow();
        if (tA) P.parts.face += tB - tA;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      mixer.stopAllAction();
      for (const a of actions.values()) mixer.uncacheAction(a.getClip(), root);
      mixer.uncacheRoot(root);
      for (const m of meshes) if (m.isSkinnedMesh) m.skeleton?.dispose?.();
      held.left?.removeFromParent();
      held.right?.removeFromParent();
      group.removeFromParent();
    },
  };
  startBase(MIN_FADE);
  return api;
}

// The sign of the lid and jaw rotations about the face's left-right axis (measured on the Rocketbox rig in the lab: + closes the lid / opens the jaw)
export const LID_SIGN = 1;
export const JAW_SIGN = 1;
void Group;
