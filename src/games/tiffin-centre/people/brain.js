// Tiffin Centre people: the BRAIN. Pure JavaScript (no three, no DOM), deterministic per seed, no allocation per update.
// It decides WHAT a person at the stall does (which looping base clip, which one-shot gesture, where they look, their face, what
// they hold) and HOW they move (a human walk with locomotion.js). The runtime plays the clips on the avatar; see docs/people/brain.md.
//
//   const brain = createBrain({ role, kind, seed, sex, age, traits, hz });
//   const intent = brain.update(dt, ctx);   // the SAME object every call
//   brain.trigger('cheer' | 'served' | 'verdict' | 'moment', value);   // optional discrete events (the ctx counters do the same)
//
// Architecture (skills: game-ai "FSM outside", ai-behavior-trees-utility-ai "utility inside, hysteresis, cooldowns, decision cadence"):
//   * a top-level FSM per person: approach -> greet -> stand (wait / eat / pay) -> farewell -> depart -> gone  (visitors),
//     free (cooks and pedestrians the runtime moves);
//   * inside `stand`, utility scoring picks the looping base (weighted roll among the scored idles, an inertia bonus for the current one,
//     a recency penalty, a minimum dwell of 3-8 s, per-clip cooldowns) and one-shot fidgets on their own timer;
//   * the DECISIONS run on a fixed tick (`hz`, default 20 Hz, staggered per seed) from an accumulator, so the same seed gives the same
//     behaviour at 30 or 144 fps and the cost can be cut on weak machines (brainHz); locomotion sampling, the body yaw, the face and the
//     arm cycles run every frame and are frame-rate independent (exponential damping, closed-form paths).
import { nextFloat, seedToUint32 } from '../../../../shared/rng.js';
import { CUSTOMER_KINDS, DISHES, LAYOUT, STATIONS } from '../../../../shared/tiffin-centre/catalog.js';
import { Path, routeToSpot, routeFromSpot, cruiseFor, gaitClip, wrapAngle, HURRY, RUN_SPEED, GAIT } from './locomotion.js';

// ---- the clip vocabulary (docs/people/PLAN.md "Logical clip vocabulary"): every clip a brain emits is one of these ----------------
export const CLIPS_CORE = Object.freeze([
  'idle', 'idle2', 'wait', 'look_around', 'impatient', 'angry_idle', 'walk', 'walk_slow', 'walk_fast', 'turn_l90', 'turn_r90', 'turn_180',
  'talk', 'listen', 'nod', 'headshake', 'wave', 'cheer', 'clap', 'laugh', 'drink', 'phone_text', 'work_table', 'work_mid', 'point',
]);
export const CLIPS_EXTRA = Object.freeze([
  'run', 'shake_leg', 'scratch_head', 'touch_face', 'yawn', 'stretch', 'cough', 'dust', 'phone_talk', 'drink_idle', 'newspaper', 'umbrella',
  'bag', 'documents_check', 'documents_note', 'talk_excited', 'talk_angry', 'shrug', 'thoughtful', 'dance', 'crouch',
]);
export const CLIPS = Object.freeze([...CLIPS_CORE, ...CLIPS_EXTRA]);
export const CLIP_SET = new Set(CLIPS);
const CLIP_INDEX = {};
CLIPS.forEach((c, i) => {
  CLIP_INDEX[c] = i;
});
/**
 * While the `extra` library is not loaded yet (ctx.extra === false) the brain only emits core clips: a base maps to its stand-in here,
 * a gesture with no stand-in is simply not started.
 */
export const FALLBACK = Object.freeze({
  run: 'walk_fast', shake_leg: 'impatient', scratch_head: null, touch_face: null, yawn: null, stretch: null, cough: null, dust: null,
  phone_talk: 'phone_text', drink_idle: 'idle', newspaper: 'wait', umbrella: 'idle', bag: 'idle', documents_check: 'wait',
  documents_note: 'wait', talk_excited: 'talk', talk_angry: 'talk', shrug: null, thoughtful: 'idle2', dance: 'cheer', crouch: 'idle',
});

/** Seconds each one-shot lasts (defaults; setClipDurations(manifest.clips) replaces them with the real takes). */
export const GESTURE_DUR = {
  nod: 1.3, headshake: 1.5, wave: 2.0, cheer: 2.2, clap: 2.4, laugh: 2.2, drink: 2.6, point: 1.8, scratch_head: 2.4, touch_face: 1.8,
  yawn: 3.2, stretch: 3.4, cough: 1.6, dust: 2.4, shrug: 1.6, talk_angry: 2.6, talk_excited: 2.4, talk: 2.4, dance: 5.0,
};
/** Use the measured clip lengths from the asset manifest (`manifest.clips.<name>.dur`, seconds). */
export function setClipDurations(clips) {
  if (!clips) return;
  for (const k of Object.keys(GESTURE_DUR)) {
    const d = clips[k]?.dur;
    if (Number.isFinite(d) && d > 0.3 && d < 12) GESTURE_DUR[k] = d;
  }
}

export const CUSTOMER_ROLES = Object.freeze(Object.keys(CUSTOMER_KINDS));
export const ROLES = Object.freeze([...CUSTOMER_ROLES, 'customer', 'family-kid', 'rider', 'inspector', 'cook', 'pedestrian']);
export const GAZE = Object.freeze(['cook', 'plate', 'menu', 'street', 'friend', 'phone', 'down', 'up', 'stall', null]);

// ---- tuning (why: docs/people/brain.md "Tuning") ----------------------------------------------------------------------------------
export const DEFAULT_HZ = 20;
export const MAX_DT = 1; // seconds of brain time one update may advance
const MAX_TICKS = 64; // decision ticks one update may run (60 Hz x 1 s, plus slack) // decision ticks per second (brainHz); 10 is plenty for people, 30 only buys a few ms of reaction latency
export const DWELL = {
  // minimum..maximum seconds a looping base is held once chosen (never below 3 s: no flip-flop)
  idle: [4, 9], idle2: [3.5, 7], wait: [5, 10], look_around: [3.5, 6], phone_text: [7, 15], phone_talk: [8, 16], newspaper: [10, 20],
  bag: [5, 9], thoughtful: [4.5, 8], impatient: [3.5, 7], shake_leg: [3.5, 6.5], angry_idle: [4, 8], umbrella: [8, 16], crouch: [3.5, 6],
  drink_idle: [4, 8], documents_check: [4, 8], documents_note: [3.5, 6], talk: [3, 6], listen: [3, 6], work_table: [3, 6], work_mid: [3, 6],
};
export const STAGE_NAMES = Object.freeze(['calm', 'bored', 'impatient', 'angry']);
export const STAGE_UP = Object.freeze([0.6, 0.36, 0.16]); // effective patience below STAGE_UP[s] -> stage s + 1
export const STAGE_DOWN = Object.freeze([0.68, 0.44, 0.24]); // above STAGE_DOWN[s] -> back to stage s (hysteresis 0.08)
export const MIN_PRIORITY_HOLD = 1.0; // a priority change (stage, speech, event, chat) may cut a base short after this long
export const DESYNC_SAME = 2.5; // neighbours never start the same fidget within this many seconds
export const DESYNC_ANY = 0.35; // ... nor any gesture within this
export const SPEECH_RELEASE = 0.6; // a gap in speech shorter than this keeps the talking pose
export const TALK_MIN = 1.2; // the talking base is held at least this long
export const BODY_TURN = 0.35; // standing at the counter, the body turns this share of the way to the cook (the head does the rest)
export const GREET_GAP = 0.25;

// Per-role behaviour profile (0..1 propensities, multiplied by a personal jitter and traits).
const P = {
  office: { phone: 0.8, call: 0.3, paper: 0, bag: 0.7, social: 0.35, fidget: 1.0, cheer: 0.5, fuse: 0.05, umbrella: 0.6, wave: 0.2, dance: 0, warm: 0.4, smile: 0.15, point: 0.15, thought: 0.2, crouch: 0 },
  student: { phone: 0.9, call: 0.15, paper: 0, bag: 0.25, social: 0.8, fidget: 1.2, cheer: 0.95, fuse: 0, umbrella: 0.3, wave: 0.45, dance: 0.6, warm: 0.6, smile: 0.3, point: 0.35, thought: 0.1, crouch: 0 },
  family: { phone: 0.35, call: 0.1, paper: 0, bag: 0, social: 0.6, fidget: 0.8, cheer: 0.5, fuse: -0.02, umbrella: 0.65, wave: 0.3, dance: 0.1, warm: 0.6, smile: 0.3, point: 0.4, thought: 0.2, crouch: 0 },
  uncle: { phone: 0.15, call: 0.1, paper: 0.75, bag: 0, social: 0.9, fidget: 0.7, cheer: 0.35, fuse: -0.05, umbrella: 0.75, wave: 0.1, dance: 0, warm: 0.7, smile: 0.2, point: 0.2, thought: 0.6, crouch: 0 },
  autowala: { phone: 0.5, call: 0.25, paper: 0.1, bag: 0, social: 0.75, fidget: 1.0, cheer: 0.9, fuse: 0.02, umbrella: 0.1, wave: 0.35, dance: 0.25, warm: 0.55, smile: 0.25, point: 0.25, thought: 0.15, crouch: 0 },
  techie: { phone: 1.0, call: 0.35, paper: 0, bag: 0.45, social: 0.3, fidget: 0.8, cheer: 0.5, fuse: 0.06, umbrella: 0.5, wave: 0.15, dance: 0.1, warm: 0.35, smile: 0.15, point: 0.15, thought: 0.2, crouch: 0 },
  'family-kid': { phone: 0, call: 0, paper: 0, bag: 0, social: 0.2, fidget: 2.0, cheer: 1.0, fuse: 0.08, umbrella: 0.1, wave: 0.8, dance: 0.6, warm: 0.8, smile: 0.4, point: 0.8, thought: 0, crouch: 0.7 },
  rider: { phone: 3.0, call: 0.3, paper: 0, bag: 2.0, social: 0.2, fidget: 0.6, cheer: 0.6, fuse: 0.12, umbrella: 0, wave: 0.7, dance: 0, warm: 0.5, smile: 0.2, point: 0.1, thought: 0, crouch: 0 },
  inspector: { phone: 0, call: 0, paper: 0, bag: 0, social: 0, fidget: 0.6, cheer: 0.1, fuse: 0, umbrella: 0.8, wave: 0, dance: 0, warm: 0.3, smile: 0.05, point: 0.6, thought: 0.4, crouch: 0 },
  cook: { phone: 0.1, call: 0, paper: 0, bag: 0, social: 0.3, fidget: 0.8, cheer: 0.9, fuse: 0, umbrella: 0, wave: 0.3, dance: 0.1, warm: 0.6, smile: 0.35, point: 0.2, thought: 0.1, crouch: 0 },
  pedestrian: { phone: 0.5, call: 0.2, paper: 0.1, bag: 0.2, social: 0.6, fidget: 0.9, cheer: 0.8, fuse: 0, umbrella: 0.55, wave: 0.2, dance: 0.2, warm: 0.4, smile: 0.25, point: 0.2, thought: 0.15, crouch: 0 },
};
export const PROFILES = P;
const TRAIT_KEYS = Object.keys(P.office);

// Waiting bases: [calm, bored, impatient, angry] weights (before the person's propensities and the context).
const BASE_W = {
  idle: [1.0, 0.7, 0.35, 0.1], idle2: [0.8, 0.8, 0.45, 0.15], wait: [0.7, 0.6, 0.2, 0], look_around: [0.35, 0.8, 0.6, 0.15],
  phone_text: [0.9, 1.1, 0.3, 0], phone_talk: [0.25, 0.2, 0, 0], newspaper: [1.3, 0.8, 0, 0], bag: [0.6, 0.5, 0.2, 0], thoughtful: [0.5, 0.4, 0, 0],
  impatient: [0, 0.15, 1.2, 0.5], shake_leg: [0, 0.2, 0.8, 0.2], angry_idle: [0, 0, 0.15, 1.6], crouch: [0.4, 0.5, 0.2, 0], chat: [1.0, 1.2, 0.25, 0],
};
const WAIT_BASES = Object.keys(BASE_W);
// One-shot fidgets while waiting: [calm, bored, impatient, angry] weights and a cooldown (s).
const FIDGET_W = {
  scratch_head: [1, 1, 0.5, 0], touch_face: [1, 1, 0.7, 0.2], yawn: [0.5, 1.0, 0.1, 0], stretch: [0.35, 0.8, 0.2, 0], cough: [0.25, 0.25, 0.2, 0.1],
  dust: [0.3, 0.3, 0.1, 0], shrug: [0.1, 0.4, 0.8, 0.3], headshake: [0, 0, 0.6, 0.9], talk_angry: [0, 0, 0.2, 1.3], point: [0.15, 0.1, 0.3, 0.5],
};
const FIDGETS = Object.keys(FIDGET_W);
export const COOLDOWN = {
  scratch_head: 18, touch_face: 14, yawn: 45, stretch: 45, cough: 30, dust: 35, shrug: 16, headshake: 10, talk_angry: 9, point: 20,
  nod: 4, wave: 6, cheer: 4, clap: 4, laugh: 6, dance: 60, drink: 3, talk: 8,
};
const HANDS_FREE = { idle: 1, idle2: 1, wait: 1, look_around: 1, impatient: 1, angry_idle: 1, thoughtful: 1, shake_leg: 1 };
const HEAD_ONLY = { cough: 1, headshake: 1, nod: 1 };
const INSPECT_BASES = ['documents_check', 'documents_note', 'thoughtful'];
const INSPECT_W = [1.0, 0.55, 0.2];
const INSPECT_FIDGETS = ['point', 'nod', 'touch_face', 'headshake', 'scratch_head'];
const INSPECT_FW = [1.0, 0.7, 0.5, 0.25, 0.3];
const INSPECT_STATIONS = ['tawa1', 'steamer1', 'kadai1', 'tawa2', 'chai1'];
const TV = { x: -5.7, y: 2.55, z: -16.45 }; // the shop television across the road (scene/events-fx.js)
const PLATE_Z = LAYOUT.counterZ + 0.1;
const FACE_RATE = { smile: 3, frown: 3, brow: 4, talk: 12 };
const FACE_SMILE = [0.15, 0.05, 0, 0]; // by stage, + FACE_SMILE_P * the person's smile propensity
const FACE_SMILE_P = [0.3, 0.1, 0, 0];
const FACE_FROWN = [0, 0.05, 0.45, 0.9];
const FACE_BROW = [0, -0.1, -0.4, -0.9];
const GAZE_COOK_W = [0.42, 0.32, 0.7, 0.9]; // how much a waiting customer looks at the cook, by stage
const GAZE_STREET_W = [0.2, 0.32, 0.15, 0.05];

// Numeric fields that will hold fractions are BORN as doubles: V8 gives a field the representation of its first value, and a field born as
// the Smi 0 that later receives 0.37 is generalised (the object's hidden class and every hidden class after it are deprecated, the
// optimised code that relied on them is thrown away and recompiled). -0 is never a Smi, so a field initialised with it is a double from
// the start and stays monomorphic.
const D0 = -0;
const D1 = 1 + Number.EPSILON;
const LONG_AGO = -1e9 - 0.5;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (u) => {
  const x = u <= 0 ? 0 : u >= 1 ? 1 : u;
  return x * x * (3 - 2 * x);
};
const rnd = (S, a, b) => a + (b - a) * nextFloat(S);
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const isDrink = (id) => DISHES[id]?.tag === 'drink';
const isVisitor = (role) => role !== 'cook' && role !== 'pedestrian';

/** Normalise the role / kind pair: a customer kind given as the role is a customer of that kind. */
function normRole(role, kind) {
  if (role === 'customer') return { role: kind && P[kind] ? kind : 'student', kind: kind || 'student' };
  if (CUSTOMER_KINDS[role]) return { role, kind: role };
  if (role === 'family-kid' || role === 'rider' || role === 'inspector' || role === 'cook' || role === 'pedestrian') return { role, kind: kind || role };
  return { role: 'pedestrian', kind: kind || 'pedestrian' };
}

/**
 * Create a brain. role: a customer kind ('office' | 'student' | 'family' | 'uncle' | 'autowala' | 'techie'), 'customer' with `kind`,
 * 'family-kid', 'rider', 'inspector', 'cook' or 'pedestrian'. seed: any number / string. sex 'm' | 'f'. age 'adult' | 'elder' | 'child'.
 * traits: overrides of the profile propensities (0..1 or more), e.g. { phone: 0, social: 1 }. hz: decision ticks per second.
 */
export function createBrain({ role = 'pedestrian', kind = null, seed = 1, sex = 'm', age = null, traits = null, hz = DEFAULT_HZ, id = null } = {}) {
  const rk = normRole(role, kind);
  const roleId = rk.role;
  const S = makeState(roleId, rk.kind, seed, sex, age || (roleId === 'family-kid' ? 'child' : roleId === 'uncle' ? 'elder' : 'adult'), traits, hz);
  const intent = {
    base: 'idle', gesture: null, gestureId: 0, gestureWhy: null, fade: 0.5,
    speed: D0, x: D0, z: D0, yaw: D0, moving: false, turning: 0, turnT: D0, turnDur: D0,
    gaze: 'cook', gazeX: NaN, gazeY: NaN, gazeZ: NaN,
    face: { smile: D0, frown: D0, brow: D0, talk: D0 },
    props: { right: null, left: null },
    arm: { mode: 'none', t: D0, n: 0 },
    arrived: false, done: false,
    mode: 'init', stage: 0, reason: 'init',
  };
  const pub = S.pub;
  const brain = {
    id: id ?? seed,
    role: roleId,
    kind: rk.kind,
    sex: S.sex,
    age: S.age,
    profile: S.p,
    cruise: S.cruise,
    intent,
    pub,
    path: S.path,
    get hz() {
      return 1 / S.tickDt;
    },
    /** Change the decision rate (ticks per second, 2..60). Behaviour stays the same statistically; only the reaction latency moves. */
    setHz(h) {
      S.tick0 = S.tt; // a new grid from the last tick
      S.tickN = 0;
      S.tickDt = 1 / clamp(num(h, DEFAULT_HZ), 2, 60);
    },
    /** A discrete event: 'cheer' (a cook's combo), 'served' (value: quality), 'verdict' ('pass' | 'fail'), 'moment' (a six on the TV). */
    trigger(name, value) {
      if (name === 'cheer') S.trigCheer++;
      else if (name === 'served') {
        S.trigServed++;
        S.trigQuality = typeof value === 'string' ? value : 'good';
      } else if (name === 'verdict') S.trigVerdict = value === 'fail' || value === false ? 'fail' : 'pass';
      else if (name === 'moment') S.trigMoment++;
    },
    update(dt, ctx) {
      return update(brain, S, intent, dt, ctx || EMPTY_CTX);
    },
    /** The private state (tests and debugging only). */
    get _state() {
      return S;
    },
    /** A snapshot for tests and tuning overlays (allocates; never call per frame in the game). */
    debug() {
      return { mode: S.mode, stage: S.stage, base: S.base, baseSince: S.baseSince, baseUntil: S.baseUntil, reason: S.reason, lock: S.lock, gesture: S.gesture, time: S.time, chat: !!S.chatWith };
    },
  };
  S.brain = brain;
  pub.brain = brain;
  return brain;
}

const EMPTY_CTX = Object.freeze({});

/**
 * The private state of one brain. A class whose constructor assigns EVERY field (this.x = ...): V8 sizes the object for all of them
 * in-object, so the ~140 numeric fields stay unboxed doubles written in place. (Grown by assignment on a small literal, the object
 * would pass V8's 128 out-of-object fields and turn into a dictionary, where every double store allocates.)
 */
class BrainState {
  constructor(role, kind, seed, sex, age, traits, hz) {
    this.rng = seedToUint32(seed ?? 1) || 0x9e3779b9;
    this.brain = null;
    this.dt = D0;
    this.moving = false;
    this.loco = null;
    this.outBase = 'idle';
    this.standYawV = D0;
    // warm the generator so that nearby seeds do not start alike
    nextFloat(this);
    nextFloat(this);
    const base = P[role] || P.pedestrian;
    const p = {};
    for (const k of TRAIT_KEYS) {
      const jitter = k === 'fuse' ? 0 : 0.75 + 0.5 * nextFloat(this);
      let v = base[k] * jitter;
      if (age === 'elder') {
        if (k === 'phone' || k === 'call') v *= 0.4;
        else if (k === 'thought') v *= 1.5;
        else if (k === 'dance') v = 0;
        else if (k === 'fidget') v *= 0.85;
      }
      if (traits && Number.isFinite(traits[k])) v = traits[k];
      p[k] = v;
    }
    if (traits && Number.isFinite(traits.patience)) p.fuse = (0.5 - clamp(traits.patience, 0, 1)) * 0.2; // patient people escalate later
    this.p = p;
    // separate random streams per subsystem: a ctx change seen one tick earlier (30 vs 144 fps) shifts one subsystem's draws in time
    // but never reorders another's, so the same seed gives the same clips at any frame rate
    this.rG = { rng: seedToUint32(`${seed}:gaze`) || 1 }; // where they look
    this.rF = { rng: seedToUint32(`${seed}:fidget`) || 1 }; // fidget timers and choices
    this.rX = { rng: seedToUint32(`${seed}:act`) || 1 }; // scripts, reactions, events, social, eating
    this.role = role;
    this.kind = kind;
    this.sex = sex === 'f' ? 'f' : 'm';
    this.age = age;
    this.visitor = isVisitor(role);
    this.kid = role === 'family-kid';
    this.cruise = cruiseFor({ role, kind, age, sex: this.sex, u: nextFloat(this) });
    this.umbrellaOwner = nextFloat(this) < p.umbrella;
    this.torchUser = nextFloat(this) < 0.3 + 0.6 * Math.min(1, p.phone);
    this.headY = this.kid ? 1.1 : this.sex === 'f' ? 1.52 : 1.62;
    this.tickDt = 1 / clamp(num(hz, DEFAULT_HZ), 2, 60);
    this.acc = nextFloat(this) * this.tickDt; // stagger the ticks of a crowd across frames
    this.tick0 = -this.acc; // tick n happens at tick0 + n * tickDt
    this.tickN = 0;
    this.time = D0;
    this.tt = D0; // the time of the last decision tick (brain clock)
    this.wt = D0; // world time (ctx.t) for the timing shared between people
    this.mode = 'init';
    this.reason = 'init';
    this.phase = '';
    this.phasePrev = '';
    this.standPhase = '';
    this.stage = 0;
    this.stagePrev = 0;
    this.base = 'idle';
    this.baseSince = D0;
    this.baseUntil = D0;
    this.fadeNext = 0.5;
    this.lock = null; // null | 'speech' | 'chat' | 'event'
    this.resumeBase = null;
    this.resumeLeft = D0;
    this.lastUse = new Float64Array(CLIPS.length).fill(-1e9); // brain clock, for cooldowns and recency
    this.scores = new Float64Array(Math.max(WAIT_BASES.length, FIDGETS.length, 8));
    // gesture slot
    this.gesture = null;
    this.gestureEnd = D0;
    this.gestureId = 0;
    this.gesturePrio = 0;
    this.gestureWhy = null;
    this.nextFidget = rnd(this.rF, 3, 8) / Math.max(0.3, p.fidget);
    // pending reaction (a timed one-shot): clip, due time, priority
    this.reClip = null;
    this.reAt = D0;
    this.reUntil = D0;
    this.rePrio = 0;
    this.reWhy = 'react';
    // gaze
    this.gaze = 'cook';
    this.gazeUntil = D0;
    this.gazeLock = D0; // a timed override until this time
    this.gazeLockTo = null;
    this.gazeLockFrom = D0;
    this.gazeStation = 'tawa1';
    this.streetSide = 1;
    // face targets and timed overlays
    this.fSmile = D0;
    this.fFrown = D0;
    this.fBrow = D0;
    this.fTalk = D0;
    this.boostSmile = D0;
    this.boostFrown = D0;
    this.boostUntil = D0;
    // inputs
    this.patience = D1;
    this.servedSeen = -1;
    this.trigServed = 0;
    this.trigServedSeen = 0;
    this.trigQuality = 'good';
    this.trigCheer = 0;
    this.trigCheerSeen = 0;
    this.cheerSeen = -1;
    this.trigVerdict = null;
    this.verdictSeen = null;
    this.trigMoment = 0;
    this.trigMomentSeen = 0;
    this.momentSeen = -1;
    this.momentCheck = -1;
    this.momentAt = -1.5;
    this.spk = false;
    this.spkLast = LONG_AGO;
    this.talkMinEnd = D0;
    this.rain = false;
    this.power = false;
    this.cricket = false;
    this.festival = false;
    this.rainLvl = D0;
    this.powerLvl = D0;
    this.cricketLvl = D0;
    this.festLvl = D0;
    this.umbrellaUp = false;
    this.torch = false;
    this.danced = false;
    this.nextClap = D0;
    this.extra = true;
    this.regular = false;
    this.parcel = false;
    this.drinkOnly = false;
    this.hasDrink = false;
    this.outcome = null;
    // position
    this.x = D0;
    this.z = D0;
    this.yaw = D0;
    this.yawGoal = D0;
    this.spotX = NaN;
    this.spotZ = NaN;
    this.exitX = NaN;
    this.exitZ = NaN;
    this.fromX = NaN;
    this.cookX = D0;
    this.cookZ = LAYOUT.cookZ - D0;
    this.owned = false; // the brain moves the body (visitors); false: the runtime does (cooks, pedestrians without a target)
    this.path = new Path();
    this.pathOn = false;
    this.pathT0 = D0;
    this.pathKind = 0; // 1 approach, 2 depart
    this.speed = D0;
    this.buildOpts = { yaw0: 0, endYaw: NaN, cruise: 1.2, v0: 0, gait: null, delay: 0 };
    // greet / farewell scripts
    this.step = 0;
    this.stepAt = D0;
    this.farewellEnd = D0;
    this.glanceBack = -1.5;
    // eating / paying
    this.biteAt = D0;
    this.biteStart = LONG_AGO;
    this.biteDur = 1.6;
    this.biteN = 0;
    this.drinkAt = D0;
    this.armMode = 'none';
    this.armT = D0;
    // social
    this.leader = null; // the party's adult (for a kid)
    this.chatWith = null; // the brain I am talking with
    this.chatOwner = false; // I started it (I run the turns)
    this.chatPending = false;
    this.chatReqAt = D0;
    this.chatEnd = D0;
    this.chatTurnEnd = D0;
    this.chatCool = rnd(this.rX, 4, 14);
    this.chatCand = null;
    this.laughSeen = 0;
    this.glanceAt = rnd(this.rX, 5, 12);
    this.kidGlance = null;
    // work (cooks)
    this.workEnd = LONG_AGO;
    this.lastWork = 'tawa';
    // the public state neighbours read (no copies: the same object for the brain's life)
    this.pub = {
      brain: null, role, x: D0, z: D0, headY: this.headY, mode: 'init', stage: 0, base: 'idle', gesture: null, speaking: false, busy: false, standing: false,
      lastStart: new Float64Array(CLIPS.length).fill(-1e9), // world time each clip last started (de-synchronisation)
      lastAny: -1e9,
      chatWith: null, chatSpeaker: null, chatPending: null, laughId: 0, laughBy: null, cruise: this.cruise,
    };
  }
}

function makeState(role, kind, seed, sex, age, traits, hz) {
  return new BrainState(role, kind, seed, sex, age, traits, hz);
}

// ============================================================================================================================
// update: inputs -> fixed-rate decision ticks -> per-frame continuous output
// ============================================================================================================================
function update(B, S, I, dt, ctx) {
  // up to MAX_DT per call: a far person may be updated at a few Hz with the accumulated dt; a longer gap (a hidden tab) is clipped
  S.dt = dt > 0 && dt < 1e6 ? (dt < MAX_DT ? dt : MAX_DT) : 0;
  S.time += S.dt;
  S.acc += S.dt;
  if (S.mode === 'init') {
    // the very first update decides at once (so nobody shows a default pose for a frame), then the staggered cadence takes over
    S.tt = 0; // on the same grid as every later tick, whatever the frame rate
    S.wt = num(ctx.t, S.tt);
    tick(B, S, ctx);
  }
  let n = 0;
  while (S.acc >= S.tickDt) {
    S.acc -= S.tickDt;
    // tick times on an exact grid (an integer count, not an accumulated sum): the same values at 30 or 144 fps, so a timer due at
    // exactly 4.304 s fires on the same tick whatever the frame rate
    S.tickN++;
    S.tt = S.tick0 + S.tickN * S.tickDt;
    S.wt = num(ctx.t, S.tt);
    tick(B, S, ctx);
    if (++n >= MAX_TICKS) {
      S.acc = 0;
      break;
    }
  }
  frame(S, I, ctx);
  return I;
}

// ---------------------------------------------------------------------------------------------------------------------------
// inputs
function readInputs(S, ctx) {
  const now = S.tt;
  const ph = typeof ctx.phase === 'string' ? ctx.phase : S.visitor ? 'wait' : 'idle';
  S.phasePrev = S.phase;
  S.phase = ph;
  S.patience = clamp(num(ctx.patience, 1), 0, 1);
  S.extra = ctx.extra !== false;
  S.regular = !!ctx.regular;
  S.parcel = !!ctx.parcel;
  if (typeof ctx.outcome === 'string') S.outcome = ctx.outcome;
  else if (ph === 'leave' && S.outcome === null) S.outcome = ctx.mood === 'angry' ? 'angry' : ctx.mood === 'walkaway' ? 'unpaid' : 'paid';
  const got = ctx.got;
  if (got && got.length) {
    let drinks = 0;
    for (let i = 0; i < got.length; i++) if (isDrink(got[i])) drinks++;
    S.hasDrink = drinks > 0;
    S.drinkOnly = drinks === got.length;
  }
  // where things are
  const cook = ctx.cook;
  if (cook) {
    S.cookX = num(cook.x, S.cookX);
    S.cookZ = num(cook.z, S.cookZ);
  }
  const spot = ctx.spot;
  if (spot) {
    S.spotX = num(spot.x, S.spotX);
    S.spotZ = num(spot.z, S.spotZ);
  } else if (Number.isInteger(ctx.spotIndex)) {
    S.spotX = LAYOUT.spotX(ctx.spotIndex);
    S.spotZ = LAYOUT.spotZ;
  }
  const exit = ctx.exit;
  if (exit) {
    S.exitX = num(exit.x, S.exitX);
    S.exitZ = num(exit.z, S.exitZ);
  }
  // speech (from the dialogue director through Person.setSpeaking): number of ms left, or a boolean
  const sp = ctx.speaking;
  const speaking = typeof sp === 'number' ? sp > 0 : !!sp;
  if (speaking) S.spkLast = now;
  S.spk = speaking || now - S.spkLast < SPEECH_RELEASE;
  // world events with hysteresis (on above 0.35, off below 0.15; the power cut is sharper)
  const ev = ctx.events;
  S.rainLvl = ev ? clamp(num(ev.rain, 0), 0, 1) : 0;
  S.powerLvl = ev ? clamp(num(ev.power, 0), 0, 1) : 0;
  S.cricketLvl = ev ? clamp(num(ev.cricket, 0), 0, 1) : 0;
  S.festLvl = ev ? clamp(num(ev.festival, 0), 0, 1) : 0;
}

function edgesRain(S, on) {
  if (!S.rain && on > 0.35) {
    S.rain = true;
    return 1;
  }
  if (S.rain && on < 0.15) {
    S.rain = false;
    return -1;
  }
  return 0;
}

// ---------------------------------------------------------------------------------------------------------------------------
// the decision tick
function tick(B, S, ctx) {
  const now = S.tt;
  readInputs(S, ctx);
  const rainEdge = edgesRain(S, S.rainLvl);
  let powerEdge = 0;
  if (!S.power && S.powerLvl > 0.5) {
    S.power = true;
    powerEdge = 1;
  } else if (S.power && S.powerLvl < 0.2) {
    S.power = false;
    powerEdge = -1;
  }
  S.cricket = S.cricket ? S.cricketLvl > 0.15 : S.cricketLvl > 0.35;
  S.festival = S.festival ? S.festLvl > 0.15 : S.festLvl > 0.35;
  if (!S.festival) S.danced = false;
  S.umbrellaUp = S.rain && S.umbrellaOwner && !ctx.covered && S.role !== 'cook';
  S.torch = S.power && S.torchUser && S.visitor;
  if (S.mode === 'init') init(S, ctx); // after the world flags: someone who arrives in the rain hurries in

  switch (S.mode) {
    case 'approach':
      tickApproach(S, ctx);
      break;
    case 'greet':
      tickGreet(S, ctx);
      break;
    case 'stand':
      tickStand(S, ctx, rainEdge, powerEdge);
      break;
    case 'farewell':
      tickFarewell(S, ctx);
      break;
    case 'depart':
      tickDepart(S, ctx);
      break;
    case 'free':
      tickFree(S, ctx, rainEdge, powerEdge);
      break;
    default:
      break;
  }
  if (S.mode !== 'depart' && S.mode !== 'gone') tickReactions(S, ctx);
  tickGesture(S);
  tickGaze(S, ctx);
  tickFaceTargets(S);
  // what the neighbours see
  const pub = S.pub;
  pub.mode = S.mode;
  pub.stage = S.stage;
  pub.base = S.base;
  pub.gesture = S.gesture;
  pub.speaking = S.spk;
  pub.standing = S.mode === 'stand' || (S.mode === 'free' && S.speed <= 0.15 && S.role !== 'cook' && S.phase !== 'walk');
  pub.busy = !pub.standing || S.spk || S.phase === 'pay' || S.phase === 'eat' || S.stage >= 2 || S.base === 'phone_talk' || S.gesture !== null;
}

function init(S, ctx) {
  const now = S.tt;
  const self = ctx.self;
  S.x = self ? num(self.x, 0) : 0;
  S.z = self ? num(self.z, 0) : 0;
  S.yaw = self ? num(self.yaw, 0) : 0;
  S.yawGoal = S.yaw;
  // the party's adult, for a kid
  const comp = ctx.companions;
  if (S.kid && comp) {
    for (let i = 0; i < comp.length; i++) {
      const c = comp[i];
      if (c && c.role !== 'family-kid') {
        S.leader = c;
        break;
      }
    }
  }
  if (S.visitor) {
    S.owned = true;
    if (!Number.isFinite(S.spotX)) {
      S.spotX = S.x;
      S.spotZ = S.z;
    }
    const far = Math.hypot(S.x - S.spotX, S.z - S.spotZ) > 0.25;
    S.fromX = S.x;
    if (far && S.phase !== 'leave') {
      startApproach(S, S.phase === 'arrive' || S.phase === 'wait' ? S.cruise * 0.92 : 0);
      return;
    }
    if (S.phase === 'leave') {
      S.x = S.spotX;
      S.z = S.spotZ;
      enterFarewell(S);
      return;
    }
    S.x = S.spotX;
    S.z = S.spotZ;
    enterStand(S, false);
    return;
  }
  S.mode = 'free';
  S.owned = false;
  setBase(S, 'idle', 'init', 0.5);
}

// ---------------------------------------------------------------------------------------------------------------------------
// base selection helpers
function setBase(S, name, reason, fade) {
  const now = S.tt;
  if (S.base !== name) {
    S.base = name;
    S.baseSince = now;
    S.lastUse[CLIP_INDEX[name] ?? 0] = now;
  }
  S.reason = reason;
  S.fadeNext = fade;
  const d = DWELL[name];
  S.baseUntil = now + (d ? rnd(S, d[0], d[1]) : rnd(S, 3, 6)) * (S.stage >= 2 ? 0.8 : 1);
  if (S.baseUntil < now + 3) S.baseUntil = now + 3;
}

/** The base candidates of a waiting person, scored (utility), then a weighted roll; inertia for the current one, recency penalty. */
function chooseWaitBase(S, ctx, reason) {
  const now = S.tt;
  const st = S.stage;
  const p = S.p;
  let total = 0;
  for (let i = 0; i < WAIT_BASES.length; i++) {
    const name = WAIT_BASES[i];
    let w = BASE_W[name][st];
    if (w > 0) {
      switch (name) {
        case 'phone_text':
          w *= p.phone * (S.power ? 0.3 : 1);
          break;
        case 'phone_talk':
          w *= S.age === 'adult' ? p.call : 0;
          break;
        case 'newspaper':
          w *= S.power || S.parcel ? 0 : p.paper;
          break;
        case 'bag':
          w *= p.bag;
          break;
        case 'thoughtful':
          w *= p.thought;
          break;
        case 'crouch':
          w *= p.crouch;
          break;
        case 'shake_leg':
          w *= Math.min(1.5, p.fidget);
          break;
        case 'look_around':
          w *= (S.power ? 2.5 : 1) * (S.cricket ? 1.4 : 1) * (S.kid ? 1.8 : 1);
          break;
        case 'chat':
          w *= p.social * (now >= S.chatCool && !S.spk ? chatPartnerScore(S, ctx) : 0);
          break;
        default:
          break;
      }
      if (S.torch && (name === 'newspaper' || name === 'bag')) w = 0;
      if (S.phase === 'eat' && (name === 'newspaper' || name === 'crouch' || name === 'chat')) w = 0;
      if (w > 0 && name !== 'chat') {
        const last = S.lastUse[CLIP_INDEX[name]];
        if (name === S.base) w *= 1.3; // inertia: commit to what you are doing
        else if (now - last < 20) w *= 0.5; // recency: people do not cycle the same two things
      }
    }
    if (w < 0) w = 0;
    S.scores[i] = w;
    total += w;
  }
  let pick = 0;
  if (total > 0) {
    let r = nextFloat(S) * total;
    for (let i = 0; i < WAIT_BASES.length; i++) {
      r -= S.scores[i];
      if (r < 0) {
        pick = i;
        break;
      }
    }
  }
  const name = WAIT_BASES[pick];
  if (name === 'chat') {
    if (requestChat(S, ctx)) return; // the base changes when the partner accepts
    setBase(S, S.stage >= 2 ? 'impatient' : 'idle', reason, 0.6);
    return;
  }
  setBase(S, name, reason, reason === 'idle' ? 0.6 : 0.4);
}

// ---------------------------------------------------------------------------------------------------------------------------
// approach (walking in)
function startApproach(S, v0) {
  const now = S.tt;
  S.mode = 'approach';
  routeToSpot(S.path, S.x, S.z, S.spotX, S.spotZ);
  const o = S.buildOpts;
  o.yaw0 = S.yaw;
  o.endYaw = standYaw(S);
  let cruise = S.cruise;
  if (S.leader) cruise = Math.min(cruise, S.leader.pub.cruise);
  if (S.role === 'family') cruise = Math.min(cruise, 1.1);
  let style = null;
  if (S.rain && !S.umbrellaOwner) {
    cruise = Math.min(1.75, cruise * HURRY);
    style = 'hurry';
  }
  if (S.role === 'rider') style = 'hurry';
  o.cruise = cruise;
  o.v0 = Math.min(v0, cruise);
  o.gait = gaitClip(cruise, style);
  o.delay = 0;
  S.path.build(o);
  S.pub.cruise = cruise;
  S.pathOn = true;
  S.pathT0 = S.tt;
  S.pathKind = 1;
  S.reason = 'approach';
  S.fadeNext = 0.3;
}

function tickApproach(S, ctx) {
  const now = S.tt;
  if (S.phase === 'leave') {
    // they give up before reaching the counter (sold out, the shift ended): turn away from where they are
    (S.path.t = now - S.pathT0, S.path.sampleCur(S.path.out));
    S.speed = S.path.out.speed;
    startDepart(S);
    return;
  }
  const o = (S.path.t = now - S.pathT0, S.path.sampleCur(S.path.out));
  if (o.done) {
    S.pathOn = false;
    S.x = S.spotX;
    S.z = S.spotZ;
    S.yaw = o.yaw;
    S.yawGoal = o.yaw;
    enterGreet(S);
    return;
  }
  // the last couple of metres: eyes on the stall
  const left = S.path.L - S.path.distAt(Math.max(0, now - S.pathT0 - S.path.delay - S.path.t0));
  if (left < 2.2 && now >= S.gazeLock) lockGaze(S, S.regular || S.role === 'rider' ? 'cook' : 'menu', now, 1.2);
}

// ---------------------------------------------------------------------------------------------------------------------------
// greet: glance at the menu (sometimes point), greet the cook (a nod, a wave; warmer for regulars)
function enterGreet(S) {
  const now = S.tt;
  S.mode = 'greet';
  setBase(S, S.umbrellaUp ? 'umbrella' : S.role === 'inspector' ? 'documents_check' : 'idle', 'arrive', 0.4);
  S.step = 0;
  S.stepAt = now + 0.3;
}

function tickGreet(S, ctx) {
  const now = S.tt;
  if (S.phase === 'leave') {
    enterFarewell(S);
    return;
  }
  if (now < S.stepAt) return;
  const p = S.p;
  if (S.step === 0) {
    S.step = 1;
    if (S.rain && !S.umbrellaOwner && S.extra) {
      // came in out of the rain: brush the water off, look up at the sky
      startGesture(S, 'dust', 2, 'greet');
      lockGaze(S, 'up', now, 1.2);
      S.stepAt = now + GESTURE_DUR.dust + GREET_GAP;
      return;
    }
    if (!S.regular && S.role !== 'rider' && S.role !== 'inspector' && S.phase === 'wait') {
      // read the board; some point at what they want
      const look = rnd(S.rX, 1.0, 2.0);
      lockGaze(S, 'menu', now, look);
      if (nextFloat(S.rX) < p.point) startGesture(S, 'point', 1, 'greet');
      S.stepAt = now + Math.max(look, S.gesture ? GESTURE_DUR.point : 0) + GREET_GAP;
      return;
    }
    S.stepAt = now;
    return;
  }
  if (S.step === 1) {
    S.step = 2;
    lockGaze(S, 'cook', now, 2.0);
    let g = null;
    const r = nextFloat(S.rX);
    if (S.role === 'inspector') g = 'nod';
    else if (S.regular) {
      g = 'wave';
      boostFace(S, 0.85, 0, 3);
    } else if (S.role === 'rider') g = r < 0.7 ? 'wave' : 'nod';
    else if (S.age === 'elder' || S.role === 'uncle') g = r < 0.85 ? 'nod' : null;
    else if (r < p.wave) g = 'wave';
    else if (r < p.wave + 0.55) g = 'nod';
    if (g) {
      startGesture(S, g, 1, 'greet');
      boostFace(S, Math.max(S.fSmile, 0.35 + 0.4 * p.warm), 0, 2);
      S.stepAt = now + GESTURE_DUR[g] + GREET_GAP;
    } else S.stepAt = now + 0.6;
    return;
  }
  enterStand(S, true);
}

// ---------------------------------------------------------------------------------------------------------------------------
// stand: wait / eat / pay at the spot
function enterStand(S, greeted) {
  const now = S.tt;
  S.mode = 'stand';
  S.x = S.spotX;
  S.z = S.spotZ;
  S.stage = 0;
  updateStage(S);
  S.stagePrev = S.stage;
  S.standPhase = '';
  S.nextFidget = now + (greeted ? rnd(S.rF, 4, 9) : rnd(S.rF, 2, 6)) / Math.max(0.5, S.p.fidget);
  if (S.role === 'inspector') setBase(S, 'documents_check', 'arrive', 0.5);
  else if (S.role === 'rider') setBase(S, 'phone_text', 'arrive', 0.5);
  else if (S.umbrellaUp) setBase(S, 'umbrella', 'arrive', 0.5);
  else setBase(S, 'idle', 'arrive', 0.5);
}

function updateStage(S) {
  const pay = S.phase === 'pay';
  const eff = S.patience - (pay ? 0 : S.p.fuse);
  const cap = pay ? 2 : S.phase === 'eat' ? 0 : 3;
  let st = S.stage;
  while (st < cap && eff < STAGE_UP[st]) st++;
  while (st > 0 && eff > STAGE_DOWN[st - 1]) st--;
  if (st > cap) st = cap;
  S.stage = st;
}

function tickStand(S, ctx, rainEdge, powerEdge) {
  const now = S.tt;
  const ph = S.phase;
  if (ph === 'leave') {
    endChat(S);
    enterFarewell(S);
    return;
  }
  // a spot that moves (the runtime re-seats someone): walk over
  if (Number.isFinite(S.spotX) && Math.hypot(S.x - S.spotX, S.z - S.spotZ) > 0.25) {
    endChat(S);
    startApproach(S, 0);
    return;
  }
  if (S.standPhase !== ph) {
    const was = S.standPhase;
    S.standPhase = ph;
    enterStandPhase(S, ctx, was);
  }
  updateStage(S);
  const stageUp = S.stage > S.stagePrev;
  const stageChanged = S.stage !== S.stagePrev;
  S.stagePrev = S.stage;
  if (S.role === 'inspector') {
    tickInspect(S, ctx);
    return;
  }
  // events: the power goes (look up, then around; phones come out as torches), the rain starts (umbrellas)
  if (powerEdge === 1) {
    lockGaze(S, 'up', now + rnd(S.rX, 0.2, 1.0), rnd(S.rX, 1.5, 2.5));
    if (ph === 'wait' && S.lock === null && now - S.baseSince >= MIN_PRIORITY_HOLD) setBase(S, 'look_around', 'event', 0.4);
  }
  if (rainEdge === 1) lockGaze(S, 'up', now + rnd(S.rX, 0.3, 1.5), rnd(S.rX, 1.0, 2.0));
  if (S.umbrellaUp !== (S.base === 'umbrella') && ph !== 'pay' && S.lock === null && now - S.baseSince >= MIN_PRIORITY_HOLD) {
    if (S.umbrellaUp) setBase(S, 'umbrella', 'event', 0.5);
    else if (ph === 'wait') chooseWaitBase(S, ctx, 'event');
    else setBase(S, 'idle', 'event', 0.5);
  }

  // speech: talk while the line lasts (priority over the idle choice; the previous base resumes afterwards)
  if (tickSpeech(S, ph)) return;

  if (ph === 'eat') {
    tickEat(S, ctx);
    return;
  }
  if (ph === 'pay') {
    tickPay(S, ctx, stageChanged);
    return;
  }
  // waiting (or a pedestrian / anyone just standing)
  tickChat(S, ctx);
  if (S.lock === 'chat') {
    if (S.stage >= 2) endChat(S);
    else return;
  }
  if (S.umbrellaUp) {
    if (S.base !== 'umbrella' && now - S.baseSince >= MIN_PRIORITY_HOLD) setBase(S, 'umbrella', 'event', 0.5);
  } else if (stageUp && now - S.baseSince >= MIN_PRIORITY_HOLD) chooseWaitBase(S, ctx, 'stage');
  else if (now >= S.baseUntil) chooseWaitBase(S, ctx, 'idle');
  tickFidget(S, ctx);
  tickSocial(S, ctx);
  tickWorldMoments(S, ctx);
}

function enterStandPhase(S, ctx, was) {
  const now = S.tt;
  const ph = S.standPhase;
  if (ph === 'eat') {
    endChat(S);
    S.stage = 0;
    S.biteN = 0;
    S.biteAt = now + rnd(S.rX, 0.7, 1.2);
    S.drinkAt = now + rnd(S.rX, 0.8, 1.6);
    S.lock = null;
    if (S.parcel) setBase(S, S.role === 'rider' ? 'phone_text' : 'idle', 'phase', 0.5);
    else if (S.drinkOnly) setBase(S, 'drink_idle', 'phase', 0.5);
    else setBase(S, S.umbrellaUp ? 'umbrella' : 'idle', 'phase', 0.5);
  } else if (ph === 'pay') {
    endChat(S);
    S.lock = null;
    S.stage = 0;
    updateStage(S);
    setBase(S, S.stage >= 2 ? 'impatient' : 'idle', 'phase', 0.45);
    lockGaze(S, 'cook', now, 2.5);
  } else if (was === 'eat' || was === 'pay') {
    setBase(S, 'idle', 'phase', 0.5);
  }
}

/** Speech lock. Returns true when the tick is spent talking. */
function tickSpeech(S, ph) {
  const now = S.tt;
  if (S.spk) {
    if (S.lock !== 'speech') {
      if (ph === 'eat' || S.base === 'newspaper' || S.base === 'umbrella') return false; // mouth only (eating, reading, under the umbrella)
      if (S.lock === 'chat') endChat(S);
      S.resumeBase = S.base;
      S.resumeLeft = Math.max(0, S.baseUntil - now);
      S.lock = 'speech';
      setBase(S, talkClip(S, ph), 'speech', 0.3);
      S.talkMinEnd = now + TALK_MIN;
    }
    return true;
  }
  if (S.lock === 'speech') {
    if (now < S.talkMinEnd) return true;
    S.lock = null;
    const back = S.resumeBase;
    if (back && S.resumeLeft > 1.5 && back !== 'talk' && back !== 'talk_angry' && back !== 'talk_excited' && back !== 'listen') {
      S.base = back;
      S.baseSince = now;
      S.baseUntil = now + Math.max(3, S.resumeLeft);
      S.reason = 'speech-end';
      S.fadeNext = 0.4;
    } else if (ph === 'wait') chooseWaitBase(S, null, 'speech-end');
    else setBase(S, ph === 'pay' && S.stage >= 2 ? 'impatient' : S.drinkOnly && ph === 'eat' ? 'drink_idle' : 'idle', 'speech-end', 0.4);
    return true;
  }
  return false;
}

function talkClip(S, ph) {
  if (S.stage >= 3 || (S.stage >= 2 && ph !== 'pay')) return S.extra ? 'talk_angry' : 'talk';
  if (S.boostSmile > 0.6 && S.extra) return 'talk_excited';
  return 'talk';
}

function tickEat(S, ctx) {
  const now = S.tt;
  if (S.parcel) {
    // a parcel is being packed: they wait (phone, idle), no eating
    if (now >= S.baseUntil) setBase(S, S.p.phone > 0.5 && nextFloat(S) < 0.6 ? 'phone_text' : 'idle', 'idle', 0.6);
    return;
  }
  if (S.drinkOnly || (S.hasDrink && now >= S.drinkAt && S.biteN >= 2)) {
    if (S.gesture === null && now >= S.drinkAt && !S.spk) {
      startGesture(S, 'drink', 1, 'eat');
      S.drinkAt = now + GESTURE_DUR.drink + rnd(S.rX, 1.5, 3.5);
      S.biteN++;
    }
    return;
  }
  if (now >= S.biteAt && !S.spk && (S.gesture === null || HEAD_ONLY[S.gesture])) {
    S.biteStart = now;
    S.biteDur = rnd(S.rX, 1.4, 1.9);
    S.biteN++;
    S.biteAt = now + S.biteDur + rnd(S.rX, 0.6, 1.8);
  }
}

function tickPay(S, ctx, stageChanged) {
  const now = S.tt;
  const want = S.stage >= 2 ? 'impatient' : 'idle';
  if (S.base !== want && (now >= S.baseUntil || (stageChanged && now - S.baseSince >= MIN_PRIORITY_HOLD))) setBase(S, want, stageChanged ? 'stage' : 'idle', 0.45);
  else if (now >= S.baseUntil) setBase(S, want === 'idle' && nextFloat(S) < 0.4 ? 'idle2' : want, 'idle', 0.6);
}

// ---------------------------------------------------------------------------------------------------------------------------
// the inspector at work: reads his clipboard, writes, looks the stall over, points at a station, nods or tuts
function tickInspect(S, ctx) {
  const now = S.tt;
  if (tickSpeech(S, 'wait')) return;
  if (now >= S.baseUntil) {
    let total = 0;
    for (let i = 0; i < INSPECT_BASES.length; i++) {
      let w = INSPECT_W[i] * (INSPECT_BASES[i] === 'thoughtful' ? S.p.thought * 2 : 1);
      if (INSPECT_BASES[i] === S.base) w *= 0.6; // he alternates reading and writing
      S.scores[i] = w;
      total += w;
    }
    let r = nextFloat(S) * total;
    let pick = 0;
    for (let i = 0; i < INSPECT_BASES.length; i++) {
      r -= S.scores[i];
      if (r < 0) {
        pick = i;
        break;
      }
    }
    setBase(S, INSPECT_BASES[pick], 'idle', 0.6);
  }
  if (S.gesture === null && S.reClip === null && now >= S.nextFidget) {
    let total = 0;
    for (let i = 0; i < INSPECT_FIDGETS.length; i++) {
      const c = INSPECT_FIDGETS[i];
      const w = now - S.lastUse[CLIP_INDEX[c]] < (COOLDOWN[c] || 10) ? 0 : INSPECT_FW[i];
      S.scores[i] = w;
      total += w;
    }
    S.nextFidget = now + rnd(S.rF, 4, 9);
    if (total > 0) {
      let r = nextFloat(S.rF) * total;
      for (let i = 0; i < INSPECT_FIDGETS.length; i++) {
        r -= S.scores[i];
        if (r < 0) {
          const c = INSPECT_FIDGETS[i];
          if (c === 'point') lockGaze(S, 'stall', now, GESTURE_DUR.point + 0.4);
          startGesture(S, c, 0, 'fidget');
          break;
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// fidgets: one-shots on their own timer, utility-weighted, cooldowns, never in sync with a neighbour
function tickFidget(S, ctx) {
  const now = S.tt;
  if (now < S.nextFidget || S.gesture !== null || S.lock !== null || S.reClip !== null) return;
  const st = S.stage;
  const handsFree = HANDS_FREE[S.base] === 1;
  let total = 0;
  for (let i = 0; i < FIDGETS.length; i++) {
    const c = FIDGETS[i];
    let w = FIDGET_W[c][st];
    if (w > 0) {
      if (!handsFree && !HEAD_ONLY[c]) w = 0;
      else if (!S.extra && FALLBACK[c] === null) w = 0;
      else if (now - S.lastUse[CLIP_INDEX[c]] < COOLDOWN[c]) w = 0;
      else if (sameRecently(S, ctx, c)) w = 0;
      else {
        if (c === 'cough' && S.age === 'elder') w *= 2;
        if (c === 'point') w *= S.p.point;
        if (c === 'talk_angry' && !S.extra) w = 0;
        if (c === 'yawn' && S.kid) w *= 0.5;
      }
    }
    S.scores[i] = w;
    total += w;
  }
  const mult = st === 0 ? 1 : st === 1 ? 0.75 : st === 2 ? 0.6 : 0.8;
  S.nextFidget = now + (rnd(S.rF, 6, 16) * mult) / Math.max(0.3, S.p.fidget);
  if (total <= 0) return;
  if (anyRecently(S, ctx)) {
    S.nextFidget = now + rnd(S.rF, 0.4, 1.2); // someone next to me just moved: wait a beat
    return;
  }
  let r = nextFloat(S.rF) * total;
  for (let i = 0; i < FIDGETS.length; i++) {
    r -= S.scores[i];
    if (r < 0) {
      const c = FIDGETS[i];
      if (c === 'talk_angry' || c === 'headshake' || (c === 'point' && st >= 2)) lockGaze(S, 'cook', now, GESTURE_DUR[c] + 0.3);
      else if (c === 'point') lockGaze(S, S.kid ? 'plate' : 'menu', now, GESTURE_DUR.point + 0.3);
      startGesture(S, c, 0, 'fidget');
      return;
    }
  }
}

function forNeighbours(ctx, fn, a, b) {
  const lists = 2;
  for (let l = 0; l < lists; l++) {
    const list = l === 0 ? ctx?.companions : ctx?.neighbours;
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o && o.pub && fn(o.pub, a, b)) return true;
    }
  }
  return false;
}
const sameTest = (pub, idx, wt) => pub.gesture === CLIPS[idx] || Math.abs(wt - pub.lastStart[idx]) < DESYNC_SAME;
const anyTest = (pub, wt) => Math.abs(wt - pub.lastAny) < DESYNC_ANY;
function sameRecently(S, ctx, clip) {
  return forNeighbours(ctx, sameTest, CLIP_INDEX[clip], S.wt);
}
function anyRecently(S, ctx) {
  return forNeighbours(ctx, anyTest, S.wt, 0);
}

// ---------------------------------------------------------------------------------------------------------------------------
// gestures and reactions
function startGesture(S, clip, prio, why) {
  const now = S.tt;
  if (!S.extra && FALLBACK[clip] === null) return false;
  const idx = CLIP_INDEX[clip];
  S.gesture = clip;
  S.gestureWhy = why;
  S.gesturePrio = prio;
  S.gestureEnd = now + (GESTURE_DUR[clip] || 2);
  S.gestureId++;
  S.lastUse[idx] = now;
  S.pub.lastStart[idx] = S.wt;
  S.pub.lastAny = S.wt;
  S.pub.gesture = clip;
  return true;
}

function tickGesture(S) {
  const now = S.tt;
  if (S.gesture !== null && now >= S.gestureEnd) {
    S.gesture = null;
    S.gesturePrio = 0;
    S.pub.gesture = null;
  }
  if (S.reClip !== null && now >= S.reAt) {
    if (now > S.reUntil) S.reClip = null;
    else if ((S.gesture === null || S.gesturePrio < S.rePrio) && !(S.pathOn && S.mode !== 'stand') && S.speed <= 0.15) {
      startGesture(S, S.reClip, S.rePrio, S.reWhy);
      S.reClip = null;
    }
  }
}

/** Queue a reaction one-shot `delay` seconds from now (human reaction time), valid for `window` seconds, with a priority. */
function react(S, clip, delay, window, prio, why = 'react') {
  const now = S.tt;
  if (!S.extra && FALLBACK[clip] === null) return;
  if (S.reClip !== null && S.rePrio > prio) return;
  S.reClip = clip;
  S.reWhy = why;
  S.reAt = now + delay;
  S.reUntil = now + delay + window;
  S.rePrio = prio;
}

function boostFace(S, smile, frown, secs) {
  const now = S.tt;
  S.boostSmile = smile;
  S.boostFrown = frown;
  S.boostUntil = now + secs;
}

/** Being served, a cook's combo, the inspector's verdict: the discrete things people react to. */
function tickReactions(S, ctx) {
  const now = S.tt;
  // served: ctx.served (dishes received so far) going up, or trigger('served', quality)
  const served = num(ctx.served, -1);
  let q = null;
  if (served >= 0) {
    if (S.servedSeen < 0) S.servedSeen = served;
    else if (served > S.servedSeen) {
      S.servedSeen = served;
      q = typeof ctx.quality === 'string' ? ctx.quality : 'good';
    }
  }
  if (S.trigServed !== S.trigServedSeen) {
    S.trigServedSeen = S.trigServed;
    q = S.trigQuality;
  }
  if (q !== null && (S.mode === 'stand' || S.mode === 'greet')) {
    const d = rnd(S.rX, 0.3, 0.7);
    if (q === 'burnt' || q === 'broken') {
      react(S, 'headshake', d, 1.5, 2);
      boostFace(S, 0, 0.8, 4);
    } else if (q === 'ok') {
      if (nextFloat(S.rX) < 0.35) react(S, 'shrug', d, 1.5, 2);
      boostFace(S, 0.1, 0.15, 2.5);
    } else {
      if (S.kid && q === 'perfect') react(S, nextFloat(S.rX) < 0.5 ? 'clap' : 'cheer', d, 1.5, 2);
      else react(S, 'nod', d, 1.5, 2);
      boostFace(S, q === 'perfect' ? 0.95 : 0.65, 0, 3.5);
    }
    lockGaze(S, 'plate', now + d * 0.5, 1.4);
  }
  // a cook's combo (cooks only): ctx.cheer counter or trigger('cheer')
  const ch = num(ctx.cheer, -1);
  let cheer = false;
  if (ch >= 0) {
    if (S.cheerSeen < 0) S.cheerSeen = ch;
    else if (ch > S.cheerSeen) {
      S.cheerSeen = ch;
      cheer = true;
    }
  }
  if (S.trigCheer !== S.trigCheerSeen) {
    S.trigCheerSeen = S.trigCheer;
    cheer = true;
  }
  if (cheer) {
    react(S, 'cheer', rnd(S.rX, 0.05, 0.25), 1.6, 3);
    boostFace(S, 1, 0, 2.5);
  }
  // the inspector's verdict
  const v = typeof ctx.verdict === 'string' ? ctx.verdict : S.trigVerdict;
  if (v !== null && v !== S.verdictSeen) {
    S.verdictSeen = v;
    if (S.role === 'inspector') {
      if (v === 'pass') {
        react(S, 'nod', rnd(S.rX, 0.2, 0.5), 2, 3);
        boostFace(S, 0.7, 0, 4);
      } else {
        react(S, 'headshake', rnd(S.rX, 0.2, 0.5), 2, 3);
        boostFace(S, 0, 0.8, 5);
        if (S.mode === 'stand') setBase(S, 'documents_note', 'verdict', 0.4); // writing the fine
      }
      lockGaze(S, 'cook', now, 2.5);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// the world: cricket moments (staggered cheers and claps), festival claps and the odd dance
function momentHash(k) {
  let h = Math.imul(k ^ 0x5bd1e995, 0x27d4eb2d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}
export const MOMENT_SLOT = 7; // seconds; a big moment on the TV happens in ~30% of the slots, the same for everybody (shared world time)
/** The world time of the cricket moment in slot k, or -1 (pure: the runtime can show the same moment on the TV). */
export function momentTime(k) {
  const h = momentHash(k);
  if (h % 100 >= 30) return -1;
  return k * MOMENT_SLOT + ((h >>> 8) % 600) / 100;
}

function tickWorldMoments(S, ctx) {
  const now = S.tt;
  if (S.phase === 'pay' || S.lock === 'speech') return;
  const p = S.p;
  if (S.cricket) {
    let moment = false;
    const m = num(ctx.events?.moment, -1);
    if (m >= 0) {
      if (S.momentSeen < 0) S.momentSeen = m;
      else if (m > S.momentSeen) {
        S.momentSeen = m;
        moment = true;
      }
    } else {
      const k = Math.floor(S.wt / MOMENT_SLOT);
      if (k !== S.momentCheck) {
        S.momentCheck = k;
        S.momentAt = momentTime(k);
      }
      if (S.momentAt >= 0 && S.wt >= S.momentAt) {
        S.momentAt = -1;
        moment = true;
      }
    }
    if (S.trigMoment !== S.trigMomentSeen) {
      S.trigMomentSeen = S.trigMoment;
      moment = true;
    }
    if (moment && nextFloat(S.rX) < 0.3 + 0.6 * Math.min(1, p.cheer)) {
      // eyes to the TV straight away, the body reacts a moment later (and never on the same frame as the neighbour)
      const delay = rnd(S.rX, 0.25, 1.6) + (sameRecently(S, ctx, 'cheer') ? 0.3 : 0);
      lockGaze(S, 'tv', now, delay + 2.5);
      const loud = p.cheer > 0.7 || S.kid;
      react(S, loud && nextFloat(S.rX) < 0.7 ? 'cheer' : 'clap', delay, 2, 1, 'event');
      boostFace(S, 0.9, 0, delay + 3);
    }
  }
  if (S.festival) {
    if (S.nextClap === 0) S.nextClap = now + rnd(S.rX, 3, 12);
    if (now >= S.nextClap && S.gesture === null) {
      S.nextClap = now + rnd(S.rX, 12, 30);
      if (!S.danced && p.dance > 0.3 && S.stage === 0 && S.phase === 'wait' && nextFloat(S.rX) < p.dance * 0.5) {
        S.danced = true;
        if (!sameRecently(S, ctx, 'dance')) react(S, 'dance', 0.1, 1, 1, 'event');
      } else if (nextFloat(S.rX) < 0.25 + 0.5 * Math.min(1, p.cheer)) react(S, 'clap', rnd(S.rX, 0, 0.8), 1.5, 1, 'event');
      boostFace(S, 0.6, 0, 3);
    }
  } else S.nextClap = 0;
}

// ---------------------------------------------------------------------------------------------------------------------------
// social: a parent glances at the child, a child at the parent; neighbours chat (talk / listen turns, laughs)
function tickSocial(S, ctx) {
  const now = S.tt;
  if (now < S.glanceAt) return;
  const comp = ctx.companions;
  let other = null;
  if (comp) {
    for (let i = 0; i < comp.length; i++) {
      const c = comp[i];
      if (c && c.pub && c !== S.brain && c.pub.mode !== 'gone') {
        other = c;
        break;
      }
    }
  }
  if (!other) {
    S.glanceAt = now + 30;
    return;
  }
  S.kidGlance = other;
  if (S.kid) {
    // look up at the parent; sometimes point at the food ("that one!")
    lockGaze(S, 'friend', now, rnd(S.rX, 1.0, 2.0));
    if (S.gesture === null && nextFloat(S.rX) < 0.3 && now - S.lastUse[CLIP_INDEX.point] > COOLDOWN.point) startGesture(S, 'point', 0, 'social');
    S.glanceAt = now + rnd(S.rX, 6, 12);
  } else {
    lockGaze(S, 'friend', now, rnd(S.rX, 1.2, 2.4));
    const kidBase = other.pub.base;
    if ((kidBase === 'crouch' || kidBase === 'shake_leg' || other.pub.stage >= 2) && S.gesture === null && nextFloat(S.rX) < 0.4) {
      startGesture(S, 'talk', 0, 'social'); // a word to the child
    }
    S.glanceAt = now + rnd(S.rX, 7, 15);
  }
}

function chatFree(pub, me) {
  return pub.standing && !pub.busy && pub.chatWith === null && (pub.chatPending === null || pub.chatPending === me) && pub.role !== 'inspector' && pub.role !== 'cook';
}

/** 0..1: is there a neighbour free to chat with? (also stores the best one in S.chatCand) */
function chatPartnerScore(S, ctx) {
  S.chatCand = null;
  if (S.kid || S.role === 'inspector' || S.role === 'rider') return 0;
  const lists = 2;
  for (let l = 0; l < lists; l++) {
    const list = l === 0 ? ctx?.companions : ctx?.neighbours;
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (!o || !o.pub || o === S.brain || o.role === 'family-kid') continue;
      if (!chatFree(o.pub, S.brain)) continue;
      if (Math.hypot(o.pub.x - S.x, o.pub.z - S.z) > 2.4) continue;
      S.chatCand = o;
      return Math.min(1, 0.4 + o.profile.social);
    }
  }
  return 0;
}

function requestChat(S, ctx) {
  const now = S.tt;
  const o = S.chatCand;
  if (!o) return false;
  S.chatWith = o;
  S.chatOwner = true;
  S.chatPending = true;
  S.chatReqAt = now;
  S.pub.chatPending = o;
  S.baseUntil = now + 1.2;
  return true;
}

function endChat(S) {
  if (S.chatWith === null && !S.chatPending) return;
  S.chatWith = null;
  S.chatPending = false;
  S.chatOwner = false;
  S.pub.chatWith = null;
  S.pub.chatPending = null;
  S.pub.chatSpeaker = null;
  if (S.lock === 'chat') S.lock = null;
  S.chatCool = S.tt + rnd(S.rX, 25, 40);
}

function tickChat(S, ctx) {
  const now = S.tt;
  const me = S.brain;
  // somebody asks me?
  if (S.chatWith === null && !S.chatPending && S.lock === null && S.stage <= 1 && !S.spk && now - S.baseSince >= 1.5 && now >= S.chatCool - 15) {
    const lists = 2;
    for (let l = 0; l < lists; l++) {
      const list = l === 0 ? ctx.companions : ctx.neighbours;
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (o && o.pub && o.pub.chatPending === me && o.pub.chatWith === null) {
          // yes: I listen first
          S.chatWith = o;
          S.chatOwner = false;
          S.pub.chatWith = o;
          S.lock = 'chat';
          setBase(S, 'listen', 'chat', 0.4);
          return;
        }
      }
    }
  }
  if (S.chatWith === null) return;
  const o = S.chatWith;
  const op = o.pub;
  if (S.chatPending) {
    if (op.chatWith === me) {
      S.chatPending = false;
      S.pub.chatPending = null;
      S.pub.chatWith = o;
      S.lock = 'chat';
      S.chatEnd = now + rnd(S.rX, 10, 22);
      S.chatTurnEnd = now + rnd(S.rX, 3, 6);
      S.pub.chatSpeaker = me;
      setBase(S, 'talk', 'chat', 0.4);
    } else if (now - S.chatReqAt > 1.0) endChat(S); // no answer: never mind
    return;
  }
  // partner gone or turned away
  if (op.chatWith !== me || !op.standing) {
    endChat(S);
    chooseWaitBase(S, ctx, 'chat-end');
    return;
  }
  if (S.chatOwner) {
    if (now >= S.chatEnd) {
      endChat(S);
      chooseWaitBase(S, ctx, 'chat-end');
      return;
    }
    if (now >= S.chatTurnEnd) {
      // next turn: usually the other one speaks; now and then somebody laughs
      const swap = nextFloat(S.rX) < 0.7;
      const speaker = S.pub.chatSpeaker === me ? (swap ? o : me) : swap ? me : o;
      if (nextFloat(S.rX) < 0.3) {
        S.pub.laughId++;
        S.pub.laughBy = speaker === me ? o : me; // the listener laughs at the punchline
      }
      S.pub.chatSpeaker = speaker;
      S.chatTurnEnd = now + rnd(S.rX, 3, 6);
    }
    const want = S.pub.chatSpeaker === me ? 'talk' : 'listen';
    if (S.base !== want) setBase(S, want, 'chat', 0.4);
    if (S.pub.laughBy === me && S.laughSeen !== S.pub.laughId) {
      S.laughSeen = S.pub.laughId;
      react(S, 'laugh', rnd(S.rX, 0.2, 0.5), 1.5, 1, 'social');
      boostFace(S, 0.9, 0, 2.5);
    }
  } else {
    const want = op.chatSpeaker === o ? 'listen' : 'talk';
    if (S.base !== want) setBase(S, want, 'chat', 0.4);
    if (op.laughBy === me && S.laughSeen !== op.laughId) {
      S.laughSeen = op.laughId;
      react(S, 'laugh', rnd(S.rX, 0.2, 0.5), 1.5, 1, 'social');
      boostFace(S, 0.9, 0, 2.5);
    }
  }
  lockGaze(S, 'friend', now, 0.5);
}

// ---------------------------------------------------------------------------------------------------------------------------
// farewell and departure
function enterFarewell(S) {
  const now = S.tt;
  S.mode = 'farewell';
  S.lock = null;
  endChat(S);
  const out = S.outcome || 'paid';
  setBase(S, S.umbrellaUp ? 'umbrella' : 'idle', 'leave', 0.4);
  S.farewellEnd = now + 0.6;
  if (out === 'unpaid') {
    lockGaze(S, 'cook', now, 0.5); // a glance, and off they go
    S.farewellEnd = now + 0.4;
    return;
  }
  lockGaze(S, 'cook', now, 2.5);
  let g = null;
  if (out === 'angry') {
    g = S.extra && nextFloat(S.rX) < 0.6 ? 'talk_angry' : 'headshake';
    boostFace(S, 0, 1, 6);
  } else if (out === 'soldout') {
    g = S.extra ? 'shrug' : 'nod';
  } else if (S.role === 'inspector') {
    g = 'nod';
  } else {
    const r = nextFloat(S.rX);
    const p = S.p;
    if (S.kid || S.regular || S.role === 'rider') g = 'wave';
    else if (S.age === 'elder' || S.role === 'uncle') g = r < 0.8 ? 'nod' : 'wave';
    else g = r < 0.35 + p.wave ? 'wave' : 'nod';
    boostFace(S, 0.9, 0, 4);
  }
  if (S.kid && S.leader) {
    // the child waves a little after the parent
    react(S, g, rnd(S.rX, 0.3, 0.7), 2, 2, 'farewell');
    S.farewellEnd = now + 0.7 + GESTURE_DUR[g];
    return;
  }
  const d = rnd(S.rX, 0.15, 0.35);
  react(S, g, d, 1, 2, 'farewell');
  S.farewellEnd = now + d + (GESTURE_DUR[g] || 1.5) + 0.1;
}

function tickFarewell(S, ctx) {
  const now = S.tt;
  if (now < S.farewellEnd) return;
  if (S.kid && S.leader && S.leader.pub.mode !== 'depart' && S.leader.pub.mode !== 'gone' && now < S.farewellEnd + 8) return; // go with the parent
  startDepart(S);
}

function startDepart(S) {
  const now = S.tt;
  const out = S.outcome || 'paid';
  // where to: ctx.exit, else back the way they came, along the street
  if (!Number.isFinite(S.exitX)) {
    const side = Number.isFinite(S.fromX) && Math.abs(S.fromX - S.spotX) > 0.2 ? Math.sign(S.fromX - S.spotX) : S.spotX >= S.cookX ? 1 : -1;
    S.exitX = S.x + side * 3.6;
    S.exitZ = (Number.isFinite(S.spotZ) ? S.spotZ : S.z) - 3.2;
  }
  const atSpot = !S.pathOn && Math.hypot(S.x - S.spotX, S.z - S.spotZ) < 0.3;
  if (atSpot) routeFromSpot(S.path, S.x, S.z, S.exitX, S.exitZ);
  else {
    S.path.reset(S.x, S.z);
    S.path.to(S.exitX, S.exitZ);
  }
  const o = S.buildOpts;
  o.yaw0 = S.yaw;
  o.endYaw = NaN;
  let cruise = S.cruise;
  let style = null;
  if (out === 'angry') {
    cruise = Math.min(1.75, S.cruise * HURRY);
    style = 'hurry';
  } else if (out === 'unpaid') {
    const runner = S.extra && (S.kid || S.role === 'student' || S.role === 'autowala' || nextFloat(S.rX) < 0.2);
    cruise = runner ? RUN_SPEED : Math.min(1.8, S.cruise * 1.3);
    style = runner ? 'run' : 'hurry';
  } else if (S.rain && !S.umbrellaOwner) {
    cruise = Math.min(1.75, S.cruise * HURRY);
    style = 'hurry';
  } else if (S.role === 'rider') style = 'hurry';
  if (S.leader) cruise = Math.min(cruise, S.leader.pub.cruise);
  if (S.role === 'family' && out === 'paid') cruise = Math.min(cruise, 1.1);
  o.cruise = cruise;
  o.v0 = S.pathOn ? Math.min(S.speed, cruise) : 0;
  o.gait = gaitClip(cruise, style);
  o.delay = 0;
  S.path.build(o);
  S.pub.cruise = cruise;
  S.pathOn = true;
  S.pathT0 = S.tt;
  S.pathKind = 2;
  S.mode = 'depart';
  S.reason = 'depart';
  S.glanceBack = out === 'angry' && nextFloat(S.rX) < 0.6 ? 0.4 : -1;
}

function tickDepart(S, ctx) {
  const now = S.tt;
  const o = (S.path.t = now - S.pathT0, S.path.sampleCur(S.path.out));
  if (S.glanceBack > 0 && now - S.pathT0 > S.path.duration * S.glanceBack) {
    S.glanceBack = -1;
    lockGaze(S, 'cook', now, 0.9);
  }
  const mate = S.leader || S.kidGlance;
  if (mate && mate.pub.mode === 'depart' && now >= S.gazeLock + 1.5 && nextFloat(S.rX) < 0.05) lockGaze(S, 'friend', now, rnd(S.rX, 0.8, 1.6));
  if (o.done) {
    S.pathOn = false;
    S.mode = 'gone';
    S.x = o.x;
    S.z = o.z;
    S.yaw = o.yaw;
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// free: cooks at the line (work / walk / idle) and pedestrians the runtime moves
const WORK_MID = { serve: 1, collect: 1, discard: 1, bin: 1 };
function tickFree(S, ctx, rainEdge, powerEdge) {
  const now = S.tt;
  const ph = S.phase;
  const speed = num(ctx.speed, ph === 'walk' ? S.cruise : 0);
  S.speed = speed;
  if (tickSpeech(S, 'wait')) return;
  if (S.role === 'cook') {
    if (ph === 'work' || (typeof ctx.work === 'string' && ctx.work !== '')) {
      const w = typeof ctx.work === 'string' ? ctx.work : S.lastWork;
      S.lastWork = w;
      const clip = w === 'gas' ? (S.extra ? 'crouch' : 'work_mid') : WORK_MID[w] ? 'work_mid' : 'work_table';
      if (S.base !== clip) setBase(S, clip, 'work', 0.3);
      S.workEnd = now;
      S.baseUntil = now + 3;
      return;
    }
    if (ph === 'walk' || speed > 0.15) return; // the gait comes from the speed, per frame
    if (now - S.workEnd < 0.35) return; // a gap between two jobs is not a pose change
  }
  if (ph === 'walk' || speed > 0.15) return;
  if (S.lock === 'chat') {
    tickChat(S, ctx);
    if (S.lock === 'chat') return;
  }
  updateStage(S);
  if (powerEdge === 1) lockGaze(S, 'up', now + rnd(S.rX, 0.2, 1.0), rnd(S.rX, 1.5, 2.5));
  if (rainEdge === 1 && S.role !== 'cook') lockGaze(S, 'up', now + rnd(S.rX, 0.3, 1.5), rnd(S.rX, 1.0, 2.0));
  if (S.umbrellaUp) {
    if (S.base !== 'umbrella' && now - S.baseSince >= MIN_PRIORITY_HOLD) setBase(S, 'umbrella', 'event', 0.5);
  } else if (WALKISH[S.base] === 1) chooseWaitBase(S, ctx, 'work'); // the job (or the walk) ended: stand there
  else if (now >= S.baseUntil) chooseWaitBase(S, ctx, 'idle');
  tickChat(S, ctx);
  tickFidget(S, ctx);
  tickWorldMoments(S, ctx);
}
const WALKISH = { walk: 1, walk_slow: 1, walk_fast: 1, run: 1, work_table: 1, work_mid: 1 };

// ---------------------------------------------------------------------------------------------------------------------------
// gaze: where the eyes and head go (symbolic; the frame resolves a world point)
function lockGaze(S, to, from, secs) {
  S.gazeLockTo = to;
  S.gazeLockFrom = from;
  S.gazeLock = from + secs;
}

function tickGaze(S, ctx) {
  const now = S.tt;
  if (S.gazeLockTo !== null && now < S.gazeLock && now >= S.gazeLockFrom) {
    S.gaze = S.gazeLockTo;
    return;
  }
  if (S.gazeLockTo !== null && now >= S.gazeLock) S.gazeLockTo = null;
  // the base dictates the eyes for some clips
  switch (S.base) {
    case 'phone_text':
    case 'phone_talk':
      S.gaze = S.base === 'phone_text' ? 'phone' : now % 9 < 5 ? 'down' : 'street';
      return;
    case 'newspaper':
    case 'documents_note':
      S.gaze = 'down';
      return;
    case 'look_around':
    case 'crouch':
      S.gaze = null; // the clip moves the head
      return;
    case 'listen':
    case 'talk':
      if (S.lock === 'chat') {
        S.gaze = 'friend';
        return;
      }
      break;
    default:
      break;
  }
  if (S.lock === 'speech') {
    S.gaze = 'cook';
    return;
  }
  if (S.mode === 'approach' || S.mode === 'depart') {
    if (now >= S.gazeUntil) {
      S.gaze = null; // where they are going
      S.gazeUntil = now + 1;
    }
    return;
  }
  if (S.phase === 'eat' && !S.parcel) {
    // eyes on the plate while the hand goes to it; up between bites
    const u = (S.time - S.biteStart) / S.biteDur;
    if (u >= -0.1 && u < 0.45) {
      S.gaze = S.drinkOnly ? 'cook' : 'plate';
      return;
    }
  }
  if (S.phase === 'pay') {
    S.gaze = 'cook';
    return;
  }
  if (now < S.gazeUntil) return;
  if (S.role === 'inspector') {
    const r = nextFloat(S.rG);
    S.gaze = r < 0.55 ? 'stall' : r < 0.8 ? 'cook' : 'down';
    S.gazeStation = INSPECT_STATIONS[Math.floor(nextFloat(S.rG) * INSPECT_STATIONS.length) % INSPECT_STATIONS.length];
    S.gazeUntil = now + rnd(S.rG, 1.5, 3.5);
    return;
  }
  if (S.role === 'cook') {
    const r = nextFloat(S.rG);
    S.gaze = r < 0.5 ? 'down' : r < 0.8 ? 'street' : 'friend';
    S.gazeUntil = now + rnd(S.rG, 1.5, 4);
    return;
  }
  // a waiting customer / a pedestrian
  const st = S.stage;
  const hasFriend = (ctx.companions && ctx.companions.length > 0) || S.chatWith !== null;
  const wCook = S.role === 'pedestrian' ? 0.1 : GAZE_COOK_W[st];
  let wStreet = GAZE_STREET_W[st];
  const wPlate = S.phase === 'eat' ? 0.3 : 0.08;
  const wMenu = st <= 1 && S.role !== 'pedestrian' ? 0.07 : 0;
  const wFriend = hasFriend ? 0.15 : 0;
  const wDown = st <= 1 ? 0.06 : 0;
  const wTv = S.cricket ? 0.25 + 0.4 * Math.min(1, S.p.cheer) : 0;
  const wUp = S.festival ? 0.12 : S.power ? 0.15 : 0;
  if (S.role === 'pedestrian') wStreet += 0.3;
  const total = wCook + wStreet + wPlate + wMenu + wFriend + wDown + wTv + wUp;
  let r = nextFloat(S.rG) * total;
  if ((r -= wCook) < 0) S.gaze = 'cook';
  else if ((r -= wStreet) < 0) S.gaze = 'street';
  else if ((r -= wPlate) < 0) S.gaze = 'plate';
  else if ((r -= wMenu) < 0) S.gaze = 'menu';
  else if ((r -= wFriend) < 0) S.gaze = 'friend';
  else if ((r -= wDown) < 0) S.gaze = 'down';
  else if ((r -= wTv) < 0) S.gaze = 'tv';
  else S.gaze = 'up';
  S.streetSide = nextFloat(S.rG) < 0.5 ? -1 : 1;
  S.gazeUntil = now + (st >= 2 ? rnd(S.rG, 0.8, 2.5) : rnd(S.rG, 1.2, 4.5));
}

// ---------------------------------------------------------------------------------------------------------------------------
// face targets (the frame damps towards them)
function tickFaceTargets(S) {
  const now = S.tt;
  const st = S.stage;
  const p = S.p;
  let smile = FACE_SMILE[st] + FACE_SMILE_P[st] * p.smile;
  let frown = FACE_FROWN[st];
  let brow = FACE_BROW[st];
  if (S.phase === 'eat') {
    smile = 0.35;
    frown = 0;
    brow = 0;
  } else if (S.phase === 'pay') {
    smile = st >= 2 ? 0 : 0.3;
    frown = st >= 2 ? 0.3 : 0;
    brow = st >= 2 ? 0.3 : 0.1; // eyebrows up: "here, take it"
  }
  if (S.mode === 'depart' || S.mode === 'farewell') {
    const out = S.outcome;
    if (out === 'angry') {
      smile = 0;
      frown = 1;
      brow = -1;
    } else if (out === 'unpaid') {
      smile = 0;
      frown = 0.3;
      brow = 0.2;
    } else if (out === 'paid') {
      smile = 0.6;
      frown = 0;
      brow = 0.1;
    }
  }
  if (now < S.boostUntil) {
    smile = Math.max(smile, S.boostSmile);
    if (S.boostFrown > 0) {
      frown = Math.max(frown, S.boostFrown);
      smile = Math.min(smile, 0.1);
      brow = Math.min(brow, -0.5);
    }
  }
  if (S.festival) smile = Math.min(1, smile + 0.15);
  S.fSmile = smile;
  S.fFrown = frown;
  S.fBrow = brow;
  let talk = 0;
  if (S.spk) talk = 1;
  else if (S.lock === 'chat' && S.pub.chatWith !== null && S.base === 'talk') talk = 0.75;
  else if (S.base === 'phone_talk') talk = now % 5 < 3 ? 0.6 : 0;
  else if (S.gesture === 'laugh' || S.gesture === 'talk' || S.gesture === 'talk_angry' || S.gesture === 'cheer') talk = 0.7;
  S.fTalk = talk;
}

// ============================================================================================================================
// the per-frame part: locomotion sampling, body yaw, face damping, the arm cycles, gaze points, props, the output clips
// ============================================================================================================================
/** Facing at the counter: a share of the way to the cook. Written to S.standYawV (a field, not a return value: see frame()). */
function standYawInto(S) {
  if (!Number.isFinite(S.spotX)) {
    S.standYawV = S.yaw;
    return;
  }
  let a = Math.atan2(S.cookX - S.spotX, S.cookZ - S.spotZ) * BODY_TURN;
  a = a < -0.6 ? -0.6 : a > 0.6 ? 0.6 : a;
  S.standYawV = a;
}
function standYaw(S) {
  standYawInto(S);
  return S.standYawV;
}
/** (-PI, PI]; small enough to be inlined wherever it is used. */
function wrapA(a) {
  let x = (a + Math.PI) % TAU;
  if (x < 0) x += TAU;
  return x - Math.PI;
}
const TAU = Math.PI * 2;

/**
 * The per-frame part. Doubles travel between these steps through object fields, never as call arguments or return values: V8 boxes a
 * double that crosses a call it does not inline into a new HeapNumber, while a double FIELD is written in place. That is what keeps a
 * standing crowd at zero garbage per frame (brain.test.js "a million updates without a single garbage collection").
 */
function frame(S, I, ctx) {
  frameBody(S, I, ctx);
  frameClips(S, I);
  frameFace(S, I);
  frameArm(S, I);
  frameProps(S, I);
  resolveGaze(S, I, ctx);
  I.arrived = S.mode === 'stand' || S.mode === 'greet' || S.mode === 'farewell';
  I.done = S.mode === 'gone';
  I.mode = S.mode;
  I.stage = S.stage;
  I.reason = S.reason;
}

function frameBody(S, I, ctx) {
  S.loco = null;
  S.moving = false;
  I.turning = 0;
  I.turnT = 0;
  I.turnDur = 0;
  if (S.pathOn) {
    const P = S.path;
    P.t = S.time - S.pathT0;
    const o = P.sampleCur(P.out);
    S.x = o.x;
    S.z = o.z;
    S.yaw = o.yaw;
    S.speed = o.speed;
    S.moving = !o.done;
    S.loco = o.clip;
    I.turning = o.turning;
    I.turnT = o.turnT;
    I.turnDur = o.turnDur;
  } else if (S.owned) {
    if (S.mode === 'stand' || S.mode === 'greet' || S.mode === 'farewell') {
      // standing at the counter: the body turns a share of the way to the cook (and to a chat partner), slowly
      standYawInto(S);
      let goal = S.standYawV;
      if (S.gaze === 'tv') {
        // the cricket is on the shop TV across the road, behind them: they turn over the shoulder (the head does the rest)
        let off = (Math.atan2(TV.x - S.x, TV.z - S.z) - goal + Math.PI) % TAU;
        if (off < 0) off += TAU;
        off -= Math.PI;
        goal += off < -1.1 ? -1.1 : off > 1.1 ? 1.1 : off;
      }
      const cw = S.chatWith;
      if (cw !== null) {
        let off = (Math.atan2(cw.pub.x - S.x, cw.pub.z - S.z) - goal + Math.PI) % TAU;
        if (off < 0) off += TAU;
        off = (off - Math.PI) * 0.3;
        off = off < -0.6 ? -0.6 : off > 0.6 ? 0.6 : off;
        goal += off;
      }
      const dt = S.dt;
      let d = (goal - S.yaw + Math.PI) % TAU; // wrapped inline (a call returning a double would box it)
      if (d < 0) d += TAU;
      d -= Math.PI;
      const maxStep = 0.8 * dt; // rad/s: a weight shift, never a spin
      let step = d * (1 - Math.exp(-2.5 * dt));
      step = step < -maxStep ? -maxStep : step > maxStep ? maxStep : step;
      let y = (S.yaw + step + Math.PI) % TAU;
      if (y < 0) y += TAU;
      S.yaw = y - Math.PI;
    }
    S.speed = 0;
  } else {
    const self = ctx.self;
    if (self) {
      const x = self.x;
      const z = self.z;
      const y = self.yaw;
      // store only on change: rewriting an unchanged double here was measured to box a HeapNumber every frame (V8 13, Node 24)
      if (typeof x === 'number' && x === x && x !== S.x) S.x = x;
      if (typeof z === 'number' && z === z && z !== S.z) S.z = z;
      if (typeof y === 'number' && y === y && y !== S.yaw) S.yaw = y;
    }
  }
  I.x = S.x;
  I.z = S.z;
  I.yaw = S.yaw;
  I.moving = S.moving;
  const pub = S.pub;
  pub.x = S.x;
  pub.z = S.z;
}

function frameClips(S, I) {
  const loco = S.loco;
  let base = S.base;
  if (loco !== null) base = loco;
  else if (!S.owned && (S.phase === 'walk' || S.speed > 0.15) && S.mode === 'free') {
    const v = S.speed;
    base = v >= GAIT.run ? 'run' : v >= GAIT.fast ? 'walk_fast' : v < GAIT.slow * 0.95 ? 'walk_slow' : 'walk';
  }
  if (!S.extra) {
    const fb = FALLBACK[base];
    if (fb !== undefined) base = fb || 'idle';
  }
  if (base !== I.base) {
    const locoNow = loco !== null || WALKISH[base] === 1;
    I.fade = locoNow || WALKISH[I.base] === 1 ? 0.3 : S.fadeNext;
    if (base === 'turn_l90' || base === 'turn_r90' || base === 'turn_180') I.fade = 0.25;
    I.base = base;
  }
  S.outBase = base;
  I.speed = S.moving || !S.owned ? S.speed : 0;
  // gestures never play while walking (a full-body one-shot would break the stride)
  let g = S.moving ? null : S.gesture;
  if (g !== null && !S.extra && FALLBACK[g] === null) g = null;
  I.gesture = g;
  I.gestureId = S.gestureId;
  I.gestureWhy = g === null ? null : S.gestureWhy;
}

function frameFace(S, I) {
  // exponential damping: frame-rate independent
  const dt = S.dt;
  const f = I.face;
  f.smile += (S.fSmile - f.smile) * (1 - Math.exp(-FACE_RATE.smile * dt));
  f.frown += (S.fFrown - f.frown) * (1 - Math.exp(-FACE_RATE.frown * dt));
  f.brow += (S.fBrow - f.brow) * (1 - Math.exp(-FACE_RATE.brow * dt));
  f.talk += (S.fTalk - f.talk) * (1 - Math.exp(-FACE_RATE.talk * dt));
}

function frameArm(S, I) {
  // the right arm: bites (hand plate -> mouth -> plate), the note held out over the counter
  const dt = S.dt;
  const arm = I.arm;
  let armMode = 'none';
  let armT = 0;
  if (S.mode === 'stand' && S.phase === 'eat' && !S.parcel && !S.drinkOnly) {
    armMode = 'eat';
    const u = (S.time - S.biteStart) / S.biteDur;
    if (u >= 0 && u < 1) {
      if (u < 0.4) {
        const x = u / 0.4;
        armT = x * x * (3 - 2 * x);
      } else if (u < 0.6) armT = 1;
      else {
        const x = (u - 0.6) / 0.4;
        armT = 1 - x * x * (3 - 2 * x);
      }
    }
  } else if (S.mode === 'stand' && S.phase === 'pay') {
    armMode = 'pay';
    const target = S.stage >= 2 ? 0.86 + 0.14 * Math.sin(S.time * 5.5) : 1; // waving the note when nobody takes it
    S.armT += (target - S.armT) * (1 - Math.exp(-5 * dt));
    armT = S.armT;
  } else if (S.armMode === 'pay' && S.armT > 0.02) {
    // the hand comes back after paying
    armMode = 'pay';
    S.armT -= S.armT * (1 - Math.exp(-6 * dt));
    armT = S.armT;
  } else S.armT = 0;
  S.armMode = armMode;
  arm.mode = armMode;
  arm.t = armT;
  arm.n = S.biteN;
}

function frameProps(S, I) {
  const base = S.outBase;
  const g = I.gesture;
  const pr = I.props;
  let right = null;
  let left = null;
  if (S.role === 'inspector') left = 'clipboard';
  if (S.armMode === 'pay' && S.phase === 'pay') right = 'note';
  else if (g === 'drink' || base === 'drink_idle' || (S.mode === 'stand' && S.phase === 'eat' && S.drinkOnly)) right = 'glass';
  else if (base === 'phone_text' || base === 'phone_talk' || (S.torch && !S.moving)) right = 'phone';
  else if (base === 'newspaper') right = 'paper';
  if (S.umbrellaUp && left === null) left = 'umbrella';
  else if (left === null && (base === 'bag' || S.role === 'rider' || (S.parcel && (S.phase === 'eat' || S.phase === 'pay' || S.phase === 'leave')))) left = 'bag';
  pr.right = right;
  pr.left = left;
}

function resolveGaze(S, I, ctx) {
  let gz = S.gaze;
  let x = NaN;
  let y = NaN;
  let z = NaN;
  switch (gz) {
    case 'cook':
      x = S.cookX;
      y = LAYOUT.eyeHeight;
      z = S.cookZ;
      break;
    case 'plate':
      x = Number.isFinite(S.spotX) ? S.spotX : S.x;
      y = 0.86;
      z = PLATE_Z;
      break;
    case 'menu':
      x = S.x * 0.8;
      y = 2.3;
      z = LAYOUT.counterZ - 0.05;
      break;
    case 'street':
      x = S.x + (S.streetSide || 1) * 4;
      y = 1.55;
      z = S.z - 2.5;
      break;
    case 'tv':
      gz = 'street';
      x = TV.x;
      y = TV.y;
      z = TV.z;
      break;
    case 'up':
      x = S.x;
      y = 3.4;
      z = S.z + 0.8;
      break;
    case 'friend': {
      const o = S.chatWith || S.kidGlance || S.leader;
      if (o && o.pub) {
        x = o.pub.x;
        y = o.pub.headY;
        z = o.pub.z;
      } else gz = 'cook';
      break;
    }
    case 'phone':
      // the phone in the right hand, in front of the chest
      x = S.x + Math.sin(S.yaw) * 0.32 - Math.cos(S.yaw) * 0.08;
      y = S.headY - 0.42;
      z = S.z + Math.cos(S.yaw) * 0.32 + Math.sin(S.yaw) * 0.08;
      break;
    case 'down':
      x = S.x + Math.sin(S.yaw) * 0.7;
      y = S.headY - 0.9;
      z = S.z + Math.cos(S.yaw) * 0.7;
      break;
    case 'stall': {
      const st = STATIONS[S.gazeStation || 'tawa1'];
      x = st.x;
      y = 1.0;
      z = st.z;
      break;
    }
    default:
      break;
  }
  if (gz === 'cook' && Number.isNaN(x)) {
    x = S.cookX;
    y = LAYOUT.eyeHeight;
    z = S.cookZ;
  }
  I.gaze = gz;
  I.gazeX = x;
  I.gazeY = y;
  I.gazeZ = z;
}
