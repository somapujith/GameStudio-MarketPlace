// Eternal Wars (ACTORS): the characters. createActors({ scene, materials, ctx }) -> { update(simState, alpha, dt), dispose(), anchor(id) }.
// One actor per entity id: the player, every enemy, the hall NPCs (Yama at the 'throne' station, Chitragupta behind the 'desk',
// Vishasura at the 'vishasura' station; or chamber.npcs) and the debug gallery. Each kind first tries
// /models/eternal-wars/<kind>.glb (glb.js) and otherwise draws its procedural stand-in (designs.js), animated procedurally from the
// sim fields (pose.js). Cost per actor: 1 draw call (painted vertex colours) or one per colour slot, +1 ink outline (not on 'low'),
// +1 hit-flash shell only while flashing; every blob shadow together is 1 draw call. No per-frame allocations.
// Hit reactions (feel): a struck enemy flashes solid white (brass when a shield stops the blow) for 1-2 frames under its ink outline,
// is shoved along the blow and shivers through the hit-stop; a death floods the body with ink as it sinks (vfx adds the burst).
// Animation runs on the presentation time-scale (ctx.feel.scale: everything slows in a hit-stop); flashes and recoil in screen time.
import * as THREE from 'three';
import { rotYFor } from '../../game/config.js';
import { B, NB, makeSkeleton } from './rig.js';
import { DESIGNS, designKindFor } from './designs.js';
import { DUR, HERO_SPECIAL_WINDUP, HERO_SWING, PL, R_P, R_ROLL, R_S, R_Y, R_YAW, R_Z, addLayers, blendPose, clipDur, clipOf, clipPose, clamp01, createChain, familyOf, heroSet, heroSwingU, runPhaseRate, smooth, swingOf, updateChain } from './pose.js';
import { createFlash, createInk, createInkLevels, createShadows, createShellLevels, recoilAt, shellLevel } from './shells.js';
import { createGhosts } from './ghosts.js';
import { createGallery } from './gallery.js';
import { HOLD, instantiateModel, modelNow, preloadModels } from './glb.js';
import { createLivePose } from './livepose.js';
import { ARMS, HERO_ARMS, attachHeld, detachHeld, disposeHeld, heldShown, heldSpecs, heldTip, loadWeapon, setHeldModel, weaponNow } from './held.js';
import { createToonKit } from './toon.js';
import { createLean, updateLean } from './lean.js';
import { npcsForChamber, sharedFor } from './shared.js';
import { createRack } from './rack.js';

const TAU = Math.PI * 2;
const wrap = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);
const FADE = { strike1: 0.035, strike2: 0.035, strike3: 0.05, strike4: 0.035, strike5: 0.05, dash: 0.05, hurt: 0.05, stagger: 0.05, attack: 0.05, release: 0.05, dead: 0.1, idle: 0.18, run: 0.14 };
const CLIP_ID = Object.fromEntries(['idle', 'run', 'strike1', 'strike2', 'strike3', 'strike4', 'strike5', 'dash', 'cast', 'special', 'release', 'hurt', 'stagger', 'dead', 'rise', 'spawn', 'talk', 'windup', 'attack', 'recover', 'block'].map((c, i) => [c, i + 1]));
const SIM_TIMED = new Set(['strike1', 'strike2', 'strike3', 'strike4', 'strike5', 'dash', 'cast', 'hurt', 'stagger', 'windup', 'attack', 'recover', 'block']);
// the prince's facing: shown at once for these actions; a run turns at PLAYER_TURN rad/s (180 degrees in 26 ms: one in-between frame)
const SNAP_ACTIONS = new Set(['strike', 'dash', 'cast', 'special', 'hurt']);
const PLAYER_TURN = 120;
// contact shadow radii (m): a little wider than the feet so the dark ellipse frames them
const SHADOW_R = { brute: 1.0, yama: 0.55, dummy: 0.4, prince: 0.7, player: 0.7, spear: 0.62, dancer: 0.6 };
// cloth chain tuning per family: rest angle, swing gain, parent compensation and which parents carry it
const CHAIN = {
  hero: { rest: 0.14, gain: 0.12, max: 1.35, comp: [B.hips, B.spine, B.chest] },
  spear: { rest: 0.12, gain: 0.12, max: 1.2, comp: [B.hips] },
  brute: { rest: 0.12, gain: 0.1, max: 1.0, comp: [B.hips] },
  dancer: { rest: 0.16, gain: 0.18, max: 1.5, comp: [B.hips] },
  vishasura: { rest: 0.1, gain: 0.1, max: 1.1, comp: [B.hips, B.spine, B.chest] },
  yama: { rest: 0.35, gain: 0.05, max: 0.6, comp: [] },
  chitra: { rest: 0.1, gain: 0.08, max: 0.8, comp: [B.hips, B.spine, B.chest] },
  dummy: { rest: 0, gain: 0, max: 0, comp: [] },
};

// the look of every character: the toon kit (toon.js: hard cel bands, the realm's shade, a hard warm rim, interior ink), per-kind
// texture gain / chroma in toon.js LOOK so the prince pops off the plates and Yama stays dark
// a model's size over its stand-in's (the models are built at the sheets' heights; Yama fills his giant's throne)
const GLB_SCALE = { yama: 1.25 };
// LIVE: the painted models are posed every frame by the same pose code as the stand-ins (livepose.js, the runtime twin of the Blender bake),
// with the lean, the cloth / hair follow-through and every procedural layer on top; false plays the baked clips (debug.actors.live(false))
let LIVE = true;
// the ink outlines, in screen pixels at 1080p (the hull is pushed by the width in metres that the orthographic view's zoom gives those
// pixels, every frame, so the line holds at every zoom and resolution): the prince boldest, the weapons thin (a blade is 2 cm thick)
const INK_PX = { hero: 2.6, model: 2.2, standin: 2.0, held: 1.4 };
const GLB_INK = 0.045; // (metres, until a camera is known)
const HELD_INK = 0.016;

function createLibrary(materials, toon) {
  const designs = new Map();
  const glbMats = new Map();
  let vc;
  let own = null;
  return {
    /** The stand-ins' and fallback props' toon material (vertex colours). */
    toonVertex: () => toon.material({ vertexColors: true, look: 'standin' }),
    design(kind) {
      if (!designs.has(kind)) designs.set(kind, DESIGNS[kind]());
      return designs.get(kind);
    },
    /** The painted material with vertex colours when the WORLD materials support it (paint({ vertexColors: true })), else null. */
    vertexMaterial() {
      if (vc === undefined) {
        vc = null;
        try {
          const m = materials.paint({ color: '#ffffff', vertexColors: true });
          if (m && m.vertexColors === true) vc = m;
          else if (m && !m.isShaderMaterial && m.color) {
            // the painted material does not take the option yet: our own white copy with vertex colours, keeping its shader hooks
            own = m.clone();
            own.onBeforeCompile = m.onBeforeCompile;
            own.customProgramCacheKey = m.customProgramCacheKey;
            own.color.set('#ffffff');
            own.vertexColors = true;
            own.needsUpdate = true;
            vc = own;
          }
        } catch {
          vc = null;
        }
      }
      return vc;
    },
    /** The toon material for a model's own (PBR) material: its colour texture in the character look, one per texture and kind. */
    glbMaterial(src, kind) {
      const map = src?.map || null;
      const key = `${kind}:${map ? map.uuid : `c:${src?.color?.getHexString?.() || 'fff'}`}`;
      if (!glbMats.has(key)) {
        let m = null;
        try {
          m = map ? toon.material({ map, look: kind }) : toon.material({ color: `#${src?.color?.getHexString?.() || 'ffffff'}`, look: kind });
        } catch {
          m = null;
        }
        glbMats.set(key, m || src);
      }
      return glbMats.get(key);
    },
    /** A held weapon's material: its painted texture, or the fallback's vertex colours. */
    heldMaterial: (w) => (w?.map ? toon.material({ map: w.map, look: 'weapon' }) : toon.material({ vertexColors: true, look: 'standin' })),
    dispose() {
      glbMats.clear();
      own?.dispose();
      for (const d of designs.values()) {
        d.geo.all.dispose();
        for (const s of d.geo.slots) s.geometry.dispose();
      }
      designs.clear();
    },
  };
}

function skinned(geometry, material, skeleton) {
  const m = new THREE.SkinnedMesh(geometry, material);
  m.bind(skeleton, new THREE.Matrix4());
  m.frustumCulled = false;
  return m;
}

export function createActors({ scene, materials, ctx }) {
  const shared = sharedFor(ctx);
  const toon = createToonKit({ materials, anisotropy: 8 });
  // every character and weapon model starts loading now (a kind's first entrance is its model, never its stand-in); in a browser only
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    preloadModels(['prince', 'spear', 'brute', 'dancer', 'vishasura', 'yama', 'chitragupta']);
    for (const list of [...Object.values(ARMS), ...Object.values(HERO_ARMS)]) for (const w of list) loadWeapon(w.id);
  }
  const lib = createLibrary(materials, toon);
  const ink = createInk();
  const inkGlb = createInk(undefined, GLB_INK, { smooth: true });
  const inkHero = createInk(undefined, GLB_INK, { smooth: true });
  const inkHeld = createInk(undefined, HELD_INK);
  const flashLv = createShellLevels('#b8b0a8', 4);
  const emberLv = createInkLevels('#0e0816', 4); // a death floods the body with ink
  const flashWhite = createFlash('#ffffff');
  const flashBrass = createFlash('#ffd24a');
  const flashCoral = createFlash('#ff5367');
  const recoil = { along: 0, across: 0 };
  const spawnLv = createShellLevels('#7a4cc0', 4);
  const shadows = createShadows(scene);
  // the dash's afterimages in the prince's own saffron (they were a hot pink that read as a foreign effect)
  const ghosts = createGhosts({ scene, materials, color: '#ffc26b' });
  const gallery = createGallery({ ctx, shared, emitFx: (type, data) => shared.fx?.(type, { ...data, gallery: true }) });
  const actors = new Map();
  const rack = createRack({ scene, material: lib.vertexMaterial() });
  let forgeState = null;
  let frame = 0;
  let talkSpeaker = null;
  let npcChamber = undefined;
  const npcs = [];
  const offs = [];
  const playerPos = { x: 0, z: 0, ok: false };
  let pendingRise = false;

  // ---------------------------------------------------------------- events
  if (ctx?.on) {
    offs.push(
      ctx.on((type, d = {}) => {
        switch (type) {
          case 'transition':
            if (d.kind === 'rebirth' && d.phase === 'in') {
              const a = actors.get('player');
              if (a) a.riseT = 0;
              else pendingRise = true;
            }
            break;
          case 'special': {
            const a = actors.get('player');
            if (a) a.releaseT = 0;
            break;
          }
          case 'swing': {
            const a = actors.get('player');
            if (a) a.local = { clip: `strike${Math.min(3, Math.max(1, d.combo || 1))}`, t: 0, n: (a.local?.n || 0) + 1 };
            break;
          }
          case 'cast': {
            const a = actors.get('player');
            if (a) a.local = { clip: 'cast', t: 0, n: (a.local?.n || 0) + 1 };
            break;
          }
          case 'dialogue:start':
          case 'dialogue:line':
            talkSpeaker = d.speaker ?? d.line?.speaker ?? talkSpeaker;
            break;
          case 'dialogue:end':
            talkSpeaker = null;
            break;
          case 'hit': {
            const a = actors.get(d.id || (d.target === 'player' ? 'player' : ''));
            if (a) {
              const tick = d.source === 'status' || d.source === 'zone' || d.source === 'hazard';
              a.kick = tick ? Math.max(a.kick, 0.3) : 1;
              a.pulse = !tick;
              // the crisp flash: 1-2 frames of solid colour (a tick only glints)
              a.flashT = 0;
              a.flashDur = tick ? 0.018 : d.heavy ? 0.052 : 0.035; // 1-2 frames at 60 fps (1 at 30)
              // (reduced motion: a softer glint instead of a solid flash)
              a.flashMat = ctx?.quality?.reducedMotion ? flashLv[tick ? 2 : 1] : d.target === 'player' ? flashCoral : d.blocked ? flashBrass : tick ? flashLv[1] : flashWhite;
              if (!tick && d.target !== 'player') {
                // shoved along the blow (from the prince), harder for heavy blows, barely when a shield takes it
                const p = playerPos.ok ? playerPos : null;
                let ux = p ? d.x - p.x : 0;
                let uz = p ? d.z - p.z : 1;
                const l = Math.hypot(ux, uz) || 1;
                a.recoilX = ux / l;
                a.recoilZ = uz / l;
                a.recoilT = 0;
                a.recoilAmp = d.blocked ? 0.05 : d.heavy ? 0.2 : 0.12;
              }
            }
            break;
          }
          default:
            break;
        }
      }),
    );
  }

  // ---------------------------------------------------------------- actors
  function createActor(id, kind, npc) {
    const dk = designKindFor(kind === 'player' ? 'prince' : kind);
    const d = lib.design(dk);
    const group = new THREE.Group();
    group.name = `ew-actor:${id}`;
    const body = new THREE.Group();
    group.add(body);
    const { root, bones, skeleton } = makeSkeleton(d.layout);
    for (const b of bones) b.rotation.order = 'YXZ';
    body.add(root);
    const meshes = [];
    const vc = lib.toonVertex();
    if (vc) meshes.push(skinned(d.geo.all, vc, skeleton));
    else for (const s of d.geo.slots) meshes.push(skinned(s.geometry, materials.paint({ color: s.color }), skeleton));
    for (const m of meshes) body.add(m);
    const inkMesh = skinned(d.geo.all, ink, skeleton);
    body.add(inkMesh);
    const shell = skinned(d.geo.all, flashLv[0], skeleton);
    shell.visible = false;
    shell.renderOrder = 3;
    body.add(shell);
    scene.add(group);
    const family = familyOf(kind === 'player' ? 'prince' : kind);
    const a = {
      id, kind, dk, npc, family, d, group, body, bones, skeleton, meshes, inkMesh, shell,
      scale: d.scale,
      out: new Float32Array(PL), from: new Float32Array(PL), target: new Float32Array(PL),
      key: -1, clip: 'idle', t: 0, fade: 1, fadeDur: 0.15,
      phase: 0, time: Math.random() * 10, chain: createChain(),
      yaw: 0, lx: NaN, lz: NaN, vx: 0, vz: 0, turn: 0,
      riseT: -1, releaseT: -1, local: null, localN: 0, kick: 0, wobble: { x: 0, v: 0 }, wobbleZ: { x: 0, v: 0 },
      flashT: 9, flashDur: 0, flashMat: null, recoilT: 9, recoilX: 0, recoilZ: 0, recoilAmp: 0,
      spawnT: npc || id === 'player' ? 9 : 0, spawnMode: null, lastSpawn: null,
      talkW: 0, look: 0, ghostT: 0, glb: null, glbState: 'pending', held: [], heldPending: false, lean: createLean(), postMixer: [], postMixerN: 0, ghostSkeleton: skeleton, ghostGeo: d.geo.all, anchor: { x: 0, y: 0, z: 0 }, frame: 0,
      view: { action: 'idle', combo: 1, speed: 0, alive: true, rising: false, releasing: false, spawning: false, talking: false },
    };
    a.out[R_S] = 1;
    if (id === 'player' && pendingRise) {
      a.riseT = 0;
      pendingRise = false;
    }
    return a;
  }

  function destroy(a) {
    scene.remove(a.group);
    a.skeleton.dispose();
    a.glb?.dispose();
    shared.anchors.delete(a.id);
  }

  /** A skinned twin of a model mesh (same geometry and skeleton) in another material: the ink hull, the flash / ember shell. */
  function twin(src, material) {
    const m = new THREE.SkinnedMesh(src.geometry, material);
    m.bind(src.skeleton, src.bindMatrix);
    m.bindMode = src.bindMode;
    m.frustumCulled = false;
    m.position.copy(src.position);
    m.quaternion.copy(src.quaternion);
    m.scale.copy(src.scale);
    src.parent.add(m);
    return m;
  }

  /** Put a kind's held weapons in its model's hands (the prince: those of `weapon`), replacing any it held. */
  function attachWeapons(a, weapon) {
    for (const h of a.held) detachHeld(h);
    a.held.length = 0;
    for (const spec of heldSpecs(a.dk, weapon)) {
      loadWeapon(spec.id);
      const h = attachHeld(a.glb.bones[`hand${spec.hand}`], a.glb.sockets[`hand${spec.hand}`], spec, lib.heldMaterial, inkHeld);
      if (h) a.held.push(h);
    }
    a.heldWeapon = weapon;
    a.heldPending = a.held.some((h) => !h.painted);
  }

  function swapToModel(a, model) {
    try {
      const glb = instantiateModel(model, { materialFor: (m) => lib.glbMaterial(m, a.dk) });
      const src = glb.skinned[0];
      if (!src) throw new Error('no skinned mesh');
      // the stand-in goes; the model brings its own ink hull and flash shell (twins of its mesh), so hits and deaths read the same
      for (const m of [...a.meshes, a.inkMesh, a.shell]) a.body.remove(m);
      a.body.add(glb.root);
      a.glb = glb;
      a.live = createLivePose(model, glb.bones, HOLD[a.dk] || []);
      a.liveOut = new Float32Array(PL);
      a.meshes = glb.skinned;
      a.inkMesh = twin(src, a.dk === 'prince' ? inkHero : inkGlb);
      a.shell = twin(src, flashLv[0]);
      a.shell.visible = false;
      a.shell.renderOrder = 3;
      a.ghostSkeleton = src.skeleton;
      a.ghostGeo = src.geometry;
      // the weapons in the hands (the models are made without them): heldSpecs in held.js (the prince: his equipped weapon's)
      attachWeapons(a, a.heldWeapon || 'khadga');
      a.glbState = 'glb';
    } catch (err) {
      console.warn('[eternal-wars] model swap failed, keeping the stand-in', err);
      a.glb?.dispose?.();
      a.glb = null;
      a.glbState = 'none';
    }
  }

  function drive(e, kind, alpha, dt, npc, tier) {
    let a = actors.get(e.id);
    if (a && a.kind !== kind) {
      destroy(a);
      actors.delete(e.id);
      a = null;
    }
    if (!a) {
      a = createActor(e.id, kind, npc);
      actors.set(e.id, a);
    }
    a.frame = frame;
    if (a.glbState === 'pending') {
      const m = modelNow(a.dk);
      if (m === null) a.glbState = 'none';
      else if (m) swapToModel(a, m);
    }
    animate(a, e, alpha, dt, tier);
  }

  function animate(a, e, alpha, dt, tier) {
    let x = e.px != null ? e.px + (e.x - e.px) * alpha : e.x;
    let z = e.pz != null ? e.pz + (e.z - e.pz) * alpha : e.z;
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      // never let a bad sim value poison the springs: hold the last good position
      x = Number.isFinite(a.lx) ? a.lx : 0;
      z = Number.isFinite(a.lz) ? a.lz : 0;
    }
    a.time += dt;
    // velocity (for the cloth and the run cycle of entities without a speed field)
    if (Number.isNaN(a.lx) || dt <= 0) {
      a.lx = x;
      a.lz = z;
    }
    const k = 1 - Math.exp(-dt * 12);
    const ivx = dt > 0 ? (x - a.lx) / dt : 0;
    const ivz = dt > 0 ? (z - a.lz) / dt : 0;
    const jump = Math.abs(ivx) > 40 || Math.abs(ivz) > 40; // a teleport: no cloth whip
    a.vx += ((jump ? 0 : ivx) - a.vx) * k;
    a.vz += ((jump ? 0 : ivz) - a.vz) * k;
    a.lx = x;
    a.lz = z;
    const rawSpeed = e.speed != null && !e.galleryClip ? e.speed : e.galleryClip ? e.speed || 0 : Math.hypot(a.vx, a.vz);
    const speed = Number.isFinite(rawSpeed) ? Math.min(rawSpeed, 30) : 0; // a sim may report NaN while idle

    // facing. The prince: every action (swing, dash, cast, special, flinch) shows its facing on the frame the sim sets it; running turns
    // at a fixed PLAYER_TURN (a reversal in 26 ms, a quarter turn inside one frame). Everyone else eases toward the sim's facing.
    const fx = e.fx ?? 0;
    const fz = e.fz ?? 1;
    const targetYaw = fx || fz ? rotYFor(fx, fz) : a.yaw;
    const prevYaw = a.yaw;
    if (a.key === -1) a.yaw = targetYaw;
    const dy = wrap(targetYaw - a.yaw);
    if (a.id === 'player' && !e.galleryClip) {
      if (SNAP_ACTIONS.has(e.action)) a.yaw = targetYaw;
      else a.yaw = wrap(a.yaw + Math.max(-PLAYER_TURN * dt, Math.min(PLAYER_TURN * dt, dy)));
    } else a.yaw = wrap(a.yaw + dy * (1 - Math.exp(-dt * 11)));
    a.turn += ((dt > 0 ? wrap(a.yaw - prevYaw) / dt : 0) - a.turn) * k;

    // local timers
    a.flashT += rdtNow;
    a.recoilT += rdtNow;
    if (a.riseT >= 0) a.riseT += dt;
    if (a.releaseT >= 0) a.releaseT += dt;
    if (a.local) a.local.t += dt;
    a.spawnT += dt;
    a.kick = Math.max(0, a.kick - dt * 4);

    // which clip
    const v = a.view;
    v.action = e.action;
    v.combo = e.combo;
    v.speed = speed;
    v.alive = e.alive !== false;
    v.rising = a.riseT >= 0 && a.riseT < DUR.rise;
    const busy = e.action === 'dash' || e.action === 'hurt' || e.action === 'dead' || e.action === 'strike';
    // a sim that reports its actions (actionT) ends the slam's release when it leaves the special (a run out of its recovery)
    v.releasing = a.releaseT >= 0 && a.releaseT < DUR.release && !busy && (typeof e.actionT !== 'number' || e.action === 'special');
    let spawnP = a.spawnT / DUR.spawn;
    if (!a.npc && a.id !== 'player' && typeof e.spawn === 'number') {
      if (a.lastSpawn != null && e.spawn !== a.lastSpawn) a.spawnMode = e.spawn > a.lastSpawn ? 'up' : 'down';
      a.lastSpawn = e.spawn;
      if (a.spawnMode === 'up') spawnP = e.spawn;
      else if (a.spawnMode === 'down') spawnP = 1 - e.spawn;
    }
    v.spawning = !a.npc && a.id !== 'player' && spawnP < 1 && v.alive && !e.galleryClip;
    const talking = a.npc ? talkSpeaker === a.kind : a.id === 'player' && talkSpeaker === 'prince';
    v.talking = talking || e.galleryClip === 'talk';
    a.talkW += ((v.talking ? 1 : 0) - a.talkW) * (1 - Math.exp(-dt * 6));

    // the prince's weapon changed (the rack, debug): its own weapons go into his hands
    if (a.glb && a.dk === 'prince' && (e.weapon || 'khadga') !== a.heldWeapon) attachWeapons(a, e.weapon || 'khadga');
    let clip = e.galleryClip || clipOf(v);
    let t;
    // the stand-in sims do not always set strike/cast actions: play them from the swing / cast events
    const local = a.local;
    if (!e.galleryClip && local && typeof e.actionT !== 'number' && local.t < (DUR[local.clip] || 0.4) && (clip === 'idle' || clip === 'run') && v.alive) {
      clip = local.clip;
      t = local.t;
    }
    // a number, so a frame allocates nothing: the clip, and for strikes the combo step and the swing count (a new swing restarts it)
    // (a sim that reports actionT numbers its swings itself: a new swing restarts its clock. The swing event comes on the ACTIVE frame,
    // so keying on it would restart the clip, and its cross-fade, right as the blade sweeps.)
    const simT = typeof e.actionT === 'number' && !e.galleryClip;
    if (simT && e.actionT < (a.lastActionT ?? 0)) a.swingN = (a.swingN || 0) + 1;
    a.lastActionT = simT ? e.actionT : 0;
    const serial = simT ? a.swingN || 0 : local?.n || 0;
    const key = (CLIP_ID[clip] || 0) * 1e6 + (clip.startsWith('strike') ? (e.combo || 0) * 1000 + (serial % 1000) : 0);
    if (key !== a.key) {
      // the prince stopping from a run plants and settles (pose.js addLayers `stop`) instead of snapping to his stance
      if (a.family === 'hero' && a.clip === 'run' && clip === 'idle') a.stopT = 1;
      else if (clip !== 'idle') a.stopT = 0;
      a.from.set(a.out);
      a.fade = a.key === -1 ? 1 : 0;
      a.fadeDur = FADE[clip] || 0.12;
      a.key = key;
      a.clip = clip;
      a.t = 0;
    } else a.t += dt;
    if (t == null) {
      if (e.galleryClip) t = e.galleryT;
      else if (clip === 'rise') t = a.riseT;
      else if (clip === 'release') t = a.releaseT;
      else if (clip === 'spawn') t = spawnP * DUR.spawn;
      else if (clip === 'dead' && typeof e.dying === 'number' && e.alive === false && a.id !== 'player') t = e.dying * DUR.dead;
      else if ((SIM_TIMED.has(clip) || clip === 'dead') && typeof e.actionT === 'number') t = e.actionT;
      else t = a.t;
    }
    // the prince's swings: the blade crosses the front on the sim's active frame (HERO_SWING), for the stand-in and the 3D model alike
    // (each weapon's own map: moves/<id>.js `swing` puts its track's blow on the sim's active frame; without one its track runs on the sim clock)
    const swing = a.id === 'player' ? swingOf(e.weapon) : null;
    if (swing && !e.galleryClip && swing[clip] && e.hitAt > 0 && e.actionDur > 0) t = heroSwingU(clip, t, e.hitAt, e.actionDur, swing) * e.actionDur;

    // GLB: the model's own clips (the stand-in's animation, baked). One-shots are placed on the sim's clock (the same t the stand-in
    // poses from), the run on its stride phase (no skating at any speed); idle / talk / holds loop on their own. Only the sink and
    // shrink of dying and the hit recoil stay procedural (finishActor).
    if (a.glb && !(LIVE && a.live)) {
      a.phase = (a.phase + runPhaseRate(speed, a.scale, a.family) * dt) % TAU;
      if (!Number.isFinite(a.phase)) a.phase = 0;
      a.glb.play(clip, key, FADE[clip] || 0.12);
      // bones turned after the mixer last frame (lean, look) go back first: a clip that does not key a bone (its channel was
      // constant and dropped at export) would otherwise let the turns pile up frame after frame
      for (const [bone, q] of a.postMixer) bone.quaternion.copy(q);
      a.postMixerN = 0;
      a.glb.update(dt, glbProgress(clip, t, a.phase, e, a.family));
      for (const n of ['spine', 'chest', 'head']) {
        const bone = a.glb.bones[n];
        if (!bone) continue;
        const slot = a.postMixer[a.postMixerN++] || (a.postMixer[a.postMixerN - 1] = [bone, new THREE.Quaternion()]);
        slot[0] = bone;
        slot[1].copy(bone.quaternion);
      }
      a.postMixer.length = a.postMixerN;
      if ((a.npc || v.talking) && playerPos.ok && a.id !== 'player') lookAt(a, x, z, dt, true);
      const ln = leanFor(a, e, clip, dt);
      leanBones(a, ln);
      a.body.position.set(0, 0, 0);
      a.body.rotation.set(0, 0, ln.bank * 0.5);
      a.body.scale.setScalar(GLB_SCALE[a.dk] || 1);
      finishActor(a, e, x, z, clip, t, tier, dt);
      return;
    }

    const ex = poseExtras;
    ex.charge = e.charge;
    ex.telegraphT = e.telegraph ? e.telegraph.t : null;
    ex.dur = e.actionDur || null;
    ex.gather = clip === 'special' && a.id === 'player' ? clamp01(t / HERO_SPECIAL_WINDUP) : 1;
    ex.weapon = a.family === 'hero' ? e.weapon || null : null; // the equipped weapon's own stance, carry and strikes (moves/)
    clipPose(a.target, a.family, clip, t, ex);
    a.target[R_YAW] = wrap(a.target[R_YAW]);
    const moving = clip === 'run' || clip === 'idle' || clip === 'talk' || clip === 'cast';
    const amount = moving ? clamp01(speed / (3.0 * a.scale)) : 0;
    a.phase = (a.phase + runPhaseRate(speed, a.scale, a.family) * dt) % TAU;
    if (!Number.isFinite(a.phase)) a.phase = 0;
    const hurtExtra = Math.max(clip === 'hurt' || clip === 'stagger' ? 0 : a.kick * 0.8, 0);
    layerOpts.phase = a.phase;
    layerOpts.amount = amount;
    layerOpts.time = a.time;
    layerOpts.talk = a.talkW;
    layerOpts.hurt = hurtExtra;
    a.stopT = Math.max(0, (a.stopT || 0) - dt / 0.3);
    layerOpts.stop = a.stopT;
    layerOpts.weapon = ex.weapon;
    addLayers(a.target, a.family, clip, layerOpts);

    // NPCs (and the prince while he talks) turn their heads toward whoever is near
    if ((a.npc || v.talking) && playerPos.ok && a.id !== 'player') lookAt(a, x, z, dt, false);
    if (a.fade < 1) {
      a.fade = Math.min(1, a.fade + dt / a.fadeDur);
      blendPose(a.out, a.from, a.target, smooth(a.fade));
    } else a.out.set(a.target);

    // bones
    const o = a.out;
    // the locomotion lean on top of the clip (lean.js): pitch in the spine and chest, the bank half from the feet
    const ln = leanFor(a, e, clip, dt);
    o[B.spine * 3] += ln.pitch * 0.55;
    o[B.chest * 3] += ln.pitch * 0.45;
    o[B.spine * 3 + 2] += ln.bank * 0.3;
    o[B.chest * 3 + 2] += ln.bank * 0.2;
    o[R_ROLL] += ln.bank * 0.5;
    const live = a.glb && LIVE && a.live;
    const bones = a.bones;
    if (!live) for (let i = 1; i < NB; i++) bones[i].rotation.set(o[i * 3], o[i * 3 + 1], o[i * 3 + 2]);
    // cloth: velocity in the actor's local frame
    const cy = Math.cos(a.yaw);
    const sy = Math.sin(a.yaw);
    const lvx = a.vx * cy - a.vz * sy;
    const lvz = a.vx * sy + a.vz * cy;
    const cc = CHAIN[a.family] || CHAIN.spear;
    const ch = updateChain(a.chain, lvx, lvz, a.turn, Math.min(dt, 0.05), a.time, cc);
    let comp = o[R_P];
    for (const bi of cc.comp) comp += o[bi * 3];
    const lo = live ? a.liveOut : null;
    if (lo) {
      // the model: the pose with the follow-through folded in, written onto its bones by livePose (below, after the dummy's wobble)
      lo.set(o);
      lo[B.tail0 * 3] += ch[0] - comp * 0.85;
      lo[B.tail0 * 3 + 2] += ch[1];
      lo[B.tail1 * 3] += ch[2];
      lo[B.tail1 * 3 + 2] += ch[3];
      lo[B.tail2 * 3] += ch[4];
      lo[B.tail2 * 3 + 2] += ch[5];
      lo[B.hair * 3] += ch[6] - (o[B.spine * 3] + o[B.chest * 3] + o[B.head * 3]) * 0.5;
    } else {
      bones[B.tail0].rotation.x = o[B.tail0 * 3] + ch[0] - comp * 0.85;
      bones[B.tail0].rotation.z = o[B.tail0 * 3 + 2] + ch[1];
      bones[B.tail1].rotation.x = o[B.tail1 * 3] + ch[2];
      bones[B.tail1].rotation.z = o[B.tail1 * 3 + 2] + ch[3];
      bones[B.tail2].rotation.x = o[B.tail2 * 3] + ch[4];
      bones[B.tail2].rotation.z = o[B.tail2 * 3 + 2] + ch[5];
      bones[B.hair].rotation.x = o[B.hair * 3] + ch[6] - (o[B.spine * 3] + o[B.chest * 3] + o[B.head * 3]) * 0.5;
    }

    // the training dummy wobbles when struck (an underdamped spring kicked by each hit)
    if (a.family === 'dummy') {
      const hf = e.hurtFlash || 0;
      if (hf > (a.lastFlash || 0) + 0.3 || a.pulse) a.wobble.v -= 3.2;
      a.pulse = false;
      a.lastFlash = hf;
      o[R_P] = springTo(a.wobble, 0, 9, dt);
    }

    // root channels
    if (lo) {
      lo[R_P] = o[R_P];
      a.live.apply(lo);
      a.body.position.set(0, 0, 0);
      a.body.rotation.set(0, 0, 0);
      a.body.scale.setScalar(GLB_SCALE[a.dk] || 1);
      finishActor(a, e, x, z, clip, t, tier, dt);
      return;
    }
    const s = a.scale;
    const st = o[R_S] || 1;
    a.body.position.set(0, o[R_Y] * s, o[R_Z] * s);
    a.body.rotation.set(o[R_P], o[R_YAW], o[R_ROLL], 'YXZ');
    a.body.scale.set(s / Math.sqrt(st), s / Math.sqrt(st), s * st);
    finishActor(a, e, x, z, clip, t, tier, dt);
  }

  const poseExtras = { charge: 0, telegraphT: null, dur: null, gather: 1, weapon: null };
  const heldCtx = { clip: 'idle', t: 0, u: 0, dt: 0, time: 0, speed: 0, charge: 0, combo: 0 };
  let leanOn = true;
  const NO_LEAN = Object.freeze({ pitch: 0, bank: 0 });

  /** This frame's lean of an actor (lean.js): from its smoothed velocity and turn rate (a gallery run: its facing x its speed). */
  function leanFor(a, e, clip, dt) {
    if (!leanOn) return NO_LEAN;
    let vx = a.vx;
    let vz = a.vz;
    if ((e.galleryClip === 'run' || e.galleryClip === 'dash') && !e.motionLean) {
      const sp = e.galleryClip === 'dash' ? 20 : e.speed || 0;
      vx = Math.sin(a.yaw) * sp;
      vz = Math.cos(a.yaw) * sp;
    }
    return updateLean(a.lean, { vx, vz, yaw: a.yaw, turn: a.turn, dt, family: a.family, clip });
  }

  // a model's lean: turn the spine and chest about the body's own right axis (pitch) and facing axis (bank), after the mixer
  const AXIS_X = new THREE.Vector3(1, 0, 0);
  const AXIS_Z = new THREE.Vector3(0, 0, 1);
  const _lqb = new THREE.Quaternion();
  const _lqp = new THREE.Quaternion();
  const _lqr = new THREE.Quaternion();
  function leanBones(a, ln) {
    if (Math.abs(ln.pitch) < 1e-4 && Math.abs(ln.bank) < 1e-4) return;
    const bones = a.glb.bones;
    bodyTurn(a, bones.spine, ln.pitch * 0.55, ln.bank * 0.3);
    bodyTurn(a, bones.chest, ln.pitch * 0.45, ln.bank * 0.2);
  }
  // local' = P^-1 . R . P . local, P = the bone's parent in the body frame (the actor's yaw cancels out: no stale-matrix error)
  function bodyTurn(a, bone, pitch, bank) {
    if (!bone?.parent) return;
    a.body.getWorldQuaternion(_lqb).invert();
    bone.parent.getWorldQuaternion(_lqp).premultiply(_lqb);
    _lqr.setFromAxisAngle(AXIS_X, pitch);
    _lqb.setFromAxisAngle(AXIS_Z, bank);
    _lqr.multiply(_lqb);
    bone.quaternion.premultiply(_lqp).premultiply(_lqr).premultiply(_lqp.invert());
  }
  let rdtNow = 0; // this frame's screen seconds (update() sets it)
  const layerOpts = { phase: 0, amount: 0, time: 0, talk: 0, hurt: 0, stop: 0, weapon: null };

  /** The 0..1 progress of a driven model clip (null: let it loop on the mixer). The stand-in's own u = t / dur, so both match. */
  function glbProgress(clip, t, phase, e, family) {
    if (clip === 'run') return phase / TAU;
    if (clip === 'idle' || clip === 'talk' || clip === 'special' || clip === 'block') return null;
    const dur = (SIM_TIMED.has(clip) && e.actionDur) || clipDur(family, clip);
    if (clip === 'windup' && e.telegraph && typeof e.telegraph.t === 'number') return clamp01(e.telegraph.t);
    return clamp01((t || 0) / dur);
  }

  /** Turn the head (and a little of the chest) toward the prince when he is near: pose channels for the stand-in, bones for a model. */
  function lookAt(a, x, z, dt, model) {
    const dx = playerPos.x - x;
    const dz = playerPos.z - z;
    const dist = Math.hypot(dx, dz);
    const want = dist < 8 ? Math.max(-0.9, Math.min(0.9, wrap(Math.atan2(dx, dz) - a.yaw))) : 0;
    a.look += (want - a.look) * (1 - Math.exp(-dt * 4));
    if (!model) {
      a.target[B.head * 3 + 1] += a.look * 0.75;
      a.target[B.chest * 3 + 1] += a.look * 0.2;
      return;
    }
    if (Math.abs(a.look) < 1e-3) return;
    yawBone(a.glb.bones.chest, a.look * 0.2);
    yawBone(a.glb.bones.head, a.look * 0.75);
  }

  // a turn about the world's up axis at a bone (the actor's own yaw commutes with it): local' = P^-1 . Ry . P . local
  const _qp = new THREE.Quaternion();
  const _qy = new THREE.Quaternion();
  const _up = new THREE.Vector3(0, 1, 0);
  function yawBone(bone, angle) {
    if (!bone?.parent) return;
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(_qp);
    _qy.setFromAxisAngle(_up, angle);
    bone.quaternion.premultiply(_qp).premultiply(_qy).premultiply(_qp.invert());
  }

  function springTo(sp, target, w, dt) {
    sp.v += (-(sp.x - target) * w * w - 2 * w * sp.v * 0.18) * dt;
    sp.x += sp.v * dt;
    return sp.x;
  }

  function finishActor(a, e, x, z, clip, t, tier, dt) {
    // recoil and the hit shiver, in screen time (they read through the hit-stop); none with reduced motion
    if (a.recoilT < 0.3 && !ctx?.quality?.reducedMotion) {
      recoilAt(a.recoilT, a.recoilAmp, recoil);
      x += a.recoilX * recoil.along - a.recoilZ * recoil.across;
      z += a.recoilZ * recoil.along + a.recoilX * recoil.across;
    }
    a.group.position.set(x, 0, z);
    a.group.rotation.y = a.yaw;
    a.group.visible = true;
    // spawning: rise out of the floor in a violet flush; dying enemies sink, flush ember-orange and shrink away
    let shellMat = null;
    let shadowK = 1;
    const flashing = a.flashT < a.flashDur && a.flashMat;
    if (e.alive === false && a.id !== 'player' && typeof e.dying === 'number') {
      const dz = smooth(clamp01((e.dying - 0.3) / 0.7));
      a.body.position.y -= 0.35 * dz * a.scale;
      a.body.scale.multiplyScalar(1 - 0.55 * dz * dz);
      // the killing blow's white flash, then ink floods the body (solid by ~0.25 of the death) while it sinks and shrinks
      const lv = shellLevel(clamp01((e.dying - 0.03) / 0.22), 4);
      if (flashing) shellMat = a.flashMat;
      else if (lv >= 0) shellMat = emberLv[lv];
      shadowK = 1 - dz;
      if (e.dying >= 0.985) a.group.visible = false;
    } else if (clip === 'spawn') {
      const p = clamp01(t / DUR.spawn);
      const lv = shellLevel(1 - p, 4);
      if (lv >= 0) shellMat = spawnLv[lv];
      shadowK = p;
    } else if (flashing) {
      shellMat = a.flashMat;
    }
    if (clip === 'rise') shadowK = clamp01(t / (DUR.rise * 0.45));
    a.shell.visible = !!shellMat;
    if (shellMat) a.shell.material = shellMat;
    a.inkMesh.visible = tier !== 'low' && a.group.visible && !(e.alive === false && (e.dying || 0) > 0.6);
    if (a.heldPending) {
      // a weapon model that has arrived since replaces its fallback (or appears)
      let pending = false;
      for (const h of a.held) {
        if (h.painted) continue;
        const w = weaponNow(h.id);
        if (w) setHeldModel(h, w, lib.heldMaterial, inkHeld);
        else if (w === undefined) pending = true;
      }
      a.heldPending = pending;
    }
    const shown = a.held.length ? heldShown(a.dk, clip, clamp01((t || 0) / clipDur(a.family, clip))) : true;
    for (const h of a.held) {
      h.group.visible = shown;
      if (h.inkMesh) h.inkMesh.visible = a.inkMesh.visible;
    }
    // a weapon that moves in the hand (the urumi's flexible blade, the bow's string, the chakra's spin): moves/<id>.js heldUpdate
    if (a.dk === 'prince' && a.held.length && a.heldWeapon) {
      const hu = heroSet(a.heldWeapon).heldUpdate;
      if (hu) {
        const cd = (SIM_TIMED.has(clip) && e.actionDur) || clipDur(a.family, clip);
        heldCtx.clip = clip;
        heldCtx.t = t || 0;
        heldCtx.u = clamp01((t || 0) / cd);
        heldCtx.dt = dt;
        heldCtx.time = a.time;
        heldCtx.speed = Math.hypot(a.vx, a.vz);
        heldCtx.charge = e.charge || 0;
        heldCtx.combo = e.combo || 0;
        try {
          hu(a.held, heldCtx);
        } catch (err) {
          console.warn(`[eternal-wars] the ${a.heldWeapon}'s held update failed`, err);
          a.heldWeapon = null; // re-attached cleanly next frame
        }
      }
    }
    // the dash after-images (player only)
    if (a.id === 'player' || e.galleryClip === 'dash') {
      a.ghostT -= dt;
      if (clip === 'dash' && a.ghostT <= 0 && tier !== 'low') {
        a.group.updateMatrixWorld(true);
        ghosts.spawn(a.ghostSkeleton, a.ghostGeo, 1);
        a.ghostT = 0.045;
      }
    }
    if (a.group.visible) shadows.add(x, z, (SHADOW_R[a.kind] ?? SHADOW_R[a.dk] ?? 0.55) * (a.glb || a.kind === 'brute' ? 1 : a.scale), shadowK);
    const an = a.anchor;
    an.x = x;
    an.z = z;
    an.y = (a.family === 'yama' ? 1.31 : 1.72) * a.scale;
    shared.anchors.set(a.id, an);
  }

  // ---------------------------------------------------------------- npcs
  function syncNpcs() {
    const ch = ctx?.state?.chamber || null;
    if (ch === npcChamber) return;
    npcChamber = ch;
    npcs.length = 0;
    for (const n of npcsForChamber(ch)) {
      npcs.push({ ...n, px: n.x, pz: n.z, action: 'idle', alive: true, speed: 0, hurtFlash: 0 });
    }
  }

  // ---------------------------------------------------------------- debug hooks (installed lazily: createView runs before installDebug)
  let debugDone = false;
  function ensureDebug() {
    if (debugDone || typeof window === 'undefined') return;
    const dbg = window.__eternalwars?.debug;
    if (!dbg || window.__eternalwars.ctx !== ctx) return;
    debugDone = true;
    dbg.actors = {
      /** One of each kind in a row with cycling actions: gallery({ facing: 'front'|'side'|'back', x, z, kinds }) ; gallery(false) */
      gallery(opts = {}) {
        if (opts === false) return gallery.stop();
        return gallery.start(opts || {});
      },
      /** Hold every gallery actor at a clip and time: freeze('strike1', 0.15); freeze(null) resumes cycling. */
      freeze: (clip, t) => gallery.freeze(clip, t),
      /** A close debug camera: camera('close') frames the row, camera('close', 'brute') one kind, camera(null) restores the game camera. */
      camera: (mode = 'close', target = null) => gallery.camera(mode, target),
      list: () => [...actors.keys()],
      inspect(id = 'player') {
        const a = actors.get(id);
        if (!a) return null;
        const p = a.group.position;
        const firstNaN = (arr) => Array.prototype.findIndex.call(arr, (v) => !Number.isFinite(v));
        return {
          clip: a.clip, t: a.t, riseT: a.riseT, visible: a.group.visible, x: p.x, z: p.z, bodyY: a.body.position.y, scale: a.body.scale.toArray(),
          glb: a.glbState, glbClip: a.glb?.clip ?? null, meshes: a.meshes.map((m) => m.visible), nanOut: firstNaN(a.out), nanTarget: firstNaN(a.target), nanFrom: firstNaN(a.from),
          fade: a.fade, vx: a.vx, vz: a.vz, turn: a.turn, phase: a.phase, time: a.time, yaw: a.yaw,
        };
      },
      stats: () => stats(),
      /** Tune the characters' look live: look({ gain, sat, lift, rim, ink, mid, outline, heldOutline }) (toon.js; outlines in metres). */
      look(o = {}) {
        toon.tune(o);
        if (o.outline != null) {
          outlineK = o.outline; // a multiplier of the screen-space widths (INK_PX)
          inkScale = -1;
        }
        return { outlineK, hero: inkHero.userData.push.value, model: inkGlb.userData.push.value, held: inkHeld.userData.push.value };
      },
      /** The locomotion lean layer on / off (lean.js), for before / after comparisons: lean(false). */
      lean(on = true) {
        leanOn = !!on;
        return leanOn;
      },
      /** Live posing of the painted models on / off (off: their baked clips), for comparisons. */
      live(on = true) {
        LIVE = !!on;
        return LIVE;
      },
      /** The world position of an actor's weapon tip and grip: weaponTip('player') -> { x, y, z, gx, gy, gz } | null. */
      weaponTip: (id = 'player') => weaponTip(id),
    };
  }

  // the visible weapon's tip and grip in world space, this frame (the actor's world matrices are brought up to date first)
  const _tip = new THREE.Vector3();
  const _grip = new THREE.Vector3();
  function weaponTip(id = 'player', out = {}) {
    const a = actors.get(id);
    const h = a?.held?.[0];
    if (!a || !h || !a.group.visible) return null;
    a.group.updateMatrixWorld(true);
    heldTip(h, _tip);
    h.inner.getWorldPosition(_grip);
    out.x = _tip.x;
    out.y = _tip.y;
    out.z = _tip.z;
    out.gx = _grip.x;
    out.gy = _grip.y;
    out.gz = _grip.z;
    return out;
  }
  shared.weaponTip = weaponTip;

  // the outlines' widths in metres for this frame's view (see INK_PX)
  let inkScale = -1;
  function inkWidths() {
    const cam = ctx?.view?.camera;
    if (!cam?.isOrthographicCamera) return;
    const m = (cam.top - cam.bottom) / (cam.zoom || 1) / 1080; // metres per 1080p pixel
    if (!(m > 0) || Math.abs(m - inkScale) < 1e-6) return;
    inkScale = m;
    inkHero.userData.push.value = INK_PX.hero * m * outlineK;
    inkGlb.userData.push.value = INK_PX.model * m * outlineK;
    ink.userData.push.value = INK_PX.standin * m * outlineK;
    inkHeld.userData.push.value = INK_PX.held * m * outlineK;
  }
  let outlineK = 1;

  function stats() {
    let calls = 1;
    for (const a of actors.values()) {
      if (!a.group.visible) continue;
      calls += a.meshes.length + (a.inkMesh.visible ? 1 : 0) + (a.shell.visible ? 1 : 0);
      for (const h of a.held) if (h.mesh) calls += 1 + (h.inkMesh.visible ? 1 : 0);
    }
    return { actors: actors.size, drawCalls: calls, vertexColours: !!lib.vertexMaterial(), kinds: [...new Set([...actors.values()].map((a) => a.kind))] };
  }

  return {
    update(state, alpha = 1, dtIn = 1 / 60) {
      inkWidths();
      // screen time for flashes and recoil; the presentation time-scale (hit-stop, slow motion) for the animation
      const rdt = Math.min(Math.max(dtIn || 0, 0), 0.1);
      const ts = ctx?.feel?.scale ?? 1;
      const dt = rdt * (Number.isFinite(ts) ? Math.max(0, Math.min(1, ts)) : 1);
      rdtNow = rdt;
      frame++;
      ensureDebug();
      const tier = ctx?.quality?.tier || 'medium';
      shadows.begin();
      const p = state?.player;
      if (p) {
        playerPos.x = p.px != null ? p.px + (p.x - p.px) * alpha : p.x;
        playerPos.z = p.pz != null ? p.pz + (p.z - p.pz) * alpha : p.z;
        playerPos.ok = true;
        drive(p, 'player', alpha, dt, false, tier);
      }
      const list = state?.enemies;
      if (list) for (let i = 0; i < list.length; i++) drive(list[i], list[i].kind, alpha, dt, false, tier);
      syncNpcs();
      for (const n of npcs) drive(n, n.kind, 1, dt, true, tier);
      if (frame % 30 === 1) {
        // the forge state for the weapons on the rack: ctx.run.forge or ctx.run.state.forge ({ weapons: [{ id, unlocked, equipped }] })
        const fg = ctx?.run?.forge;
        forgeState = (fg && typeof fg === 'object' ? fg : null) ?? ctx?.run?.state?.forge ?? null;
      }
      rack.update(ctx?.state?.chamber, forgeState);
      if (shared.galleryOn) {
        gallery.step(rdt);
        for (const g of shared.gallery) drive(g, g.kind, 1, dt, g.npc, tier);
      }
      for (const a of actors.values()) {
        if (a.frame !== frame) {
          destroy(a);
          actors.delete(a.id);
        }
      }
      shadows.end();
      ghosts.update(dt);
      shared.player = actors.get('player') || null;
    },
    /** Head position of an actor ('player', 'npc:yama', an enemy id), for cinematic cameras and effects. null when not drawn. */
    anchor(id) {
      return shared.anchors.get(id) || null;
    },
    weaponTip,
    stats,
    dispose() {
      for (const off of offs) off();
      gallery.dispose();
      for (const a of actors.values()) destroy(a);
      actors.clear();
      ghosts.dispose();
      rack.dispose();
      shadows.dispose();
      ink.dispose();
      inkGlb.dispose();
      inkHero.dispose();
      inkHeld.dispose();
      toon.dispose();
      if (shared.weaponTip === weaponTip) shared.weaponTip = null;
      for (const m of [...flashLv, ...emberLv, ...spawnLv, flashWhite, flashBrass, flashCoral]) m.dispose();
      lib.dispose();
      disposeHeld();
      if (typeof window !== 'undefined' && window.__eternalwars?.debug?.actors && window.__eternalwars.ctx === ctx) delete window.__eternalwars.debug.actors;
    },
  };
}
