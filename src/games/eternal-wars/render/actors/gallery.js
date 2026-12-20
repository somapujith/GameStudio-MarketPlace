// Eternal Wars (ACTORS, debug only): one of every kind in a row, cycling through their actions, drawn by the real actor manager
// (and the effects read their telegraphs / deaths), plus an optional close debug camera. window.__eternalwars.debug.actors.gallery().
import * as THREE from 'three';
import { DUR } from './pose.js';
import { CAM, posePosition, viewHalf } from '../camera.js';

const KINDS = ['prince', 'spear', 'brute', 'dancer', 'vishasura', 'yama', 'chitragupta', 'dummy'];
const ENEMY = new Set(['spear', 'brute', 'dancer', 'dummy']);

// [clip, seconds, extras]
const PROGRAMS = {
  prince: [['idle', 1.2], ['run', 1.4, { speed: 6.5 }], ['strike1', 0.45, { swing: 1 }], ['strike2', 0.45, { swing: 2 }], ['strike3', 0.7, { swing: 3 }], ['dash', 0.35, { dash: true }], ['cast', 0.8, { cast: true }], ['special', 1.2, { charge: true }], ['release', 0.8], ['hurt', 0.45, { flash: true }], ['dead', 1.4], ['rise', 1.6]],
  spear: [['idle', 1.0], ['run', 1.2, { speed: 3.5 }], ['windup', 1.0, { tele: 'line' }], ['attack', 0.5], ['recover', 0.5], ['stagger', 0.5, { flash: true }], ['dead', 1.3, { die: true }], ['spawn', 1.2]],
  brute: [['idle', 1.0], ['run', 1.2, { speed: 2.6 }], ['windup', 1.1, { tele: 'circle' }], ['attack', 0.6], ['recover', 0.5], ['block', 1.0], ['stagger', 0.5, { flash: true }], ['dead', 1.3, { die: true }], ['spawn', 1.2]],
  dancer: [['idle', 1.0], ['run', 1.2, { speed: 5 }], ['windup', 0.9, { tele: 'cone' }], ['attack', 0.8], ['recover', 0.5], ['stagger', 0.5, { flash: true }], ['dead', 1.3, { die: true }], ['spawn', 1.2]],
  vishasura: [['idle', 2.4], ['talk', 2.4]],
  yama: [['idle', 2.4], ['talk', 2.4]],
  chitragupta: [['idle', 2.4], ['talk', 2.4]],
  dummy: [['idle', 1.4], ['hurt', 0.6, { flash: true }]],
};

export function createGallery({ ctx, shared, emitFx = null }) {
  let freeze = null; // { clip, t }
  let cam = null; // { mode, target, camera, orig }
  const make = (kind, i, n, cx, cz, facing, hold = null) => ({
    id: hold ? `gallery:${kind}:${i}` : `gallery:${kind}`,
    hold,
    kind,
    npc: !ENEMY.has(kind) && kind !== 'prince',
    x: cx + (i - (n - 1) / 2) * 1.9,
    z: cz,
    px: 0,
    pz: 0,
    fx: facing === 'side' ? 1 : facing === 'back' ? 0 : 0,
    fz: facing === 'side' ? 0 : facing === 'back' ? -1 : 1,
    action: 'idle',
    actionT: 0,
    combo: 1,
    speed: 0,
    alive: true,
    dying: 0,
    spawn: 1,
    hurtFlash: 0,
    charge: 0,
    telegraph: null,
    galleryClip: 'idle',
    galleryT: 0,
    step: 0,
    stepT: 0,
    r: kind === 'brute' ? 0.7 : 0.45,
  });

  function setStep(e, i) {
    const prog = PROGRAMS[e.kind];
    e.step = i % prog.length;
    e.stepT = 0;
    const [clip, , ex = {}] = prog[e.step];
    e.galleryClip = clip;
    e.galleryT = 0;
    e.speed = ex.speed || 0;
    e.alive = clip !== 'dead';
    e.dying = 0;
    e.telegraph = null;
    e.action = clip === 'run' ? (e.kind === 'prince' ? 'run' : 'move') : clip;
    if (ex.swing) emitFx?.('swing', { combo: ex.swing, x: e.x, z: e.z, fx: e.fx, fz: e.fz, heavy: ex.swing === 3 });
    if (ex.dash) emitFx?.('dash', { x: e.x, z: e.z, fx: e.fx, fz: e.fz });
    if (ex.cast) emitFx?.('cast', { kind: 'bolt', x: e.x, z: e.z, fx: e.fx, fz: e.fz });
    if (clip === 'spawn') emitFx?.('spawn', { id: e.id, kind: e.kind, x: e.x, z: e.z });
    if (clip === 'dead' && ENEMY.has(e.kind)) emitFx?.('kill', { id: e.id, kind: e.kind, x: e.x, z: e.z, boss: false, gallery: true });
  }

  // the locomotion test track (gallery({ motion: true })): a full-speed circle, a sudden stop, a straight run into a dash, a stop
  const MOTION = [['circle', 2.4], ['stop', 0.9], ['straight', 0.5], ['dash', 0.22], ['straight', 0.3], ['stop', 1.2]];
  function moveOn(e, dt) {
    e.mt = (e.mt || 0) + dt;
    let t = e.mt;
    let seg = MOTION.length - 1;
    for (let i = 0; i < MOTION.length; i++) {
      if (t < MOTION[i][1]) {
        seg = i;
        break;
      }
      t -= MOTION[i][1];
      if (i === MOTION.length - 1) e.mt = 0; // loop
    }
    const kind = MOTION[seg][0];
    const sp = kind === 'circle' || kind === 'straight' ? (e.kind === 'brute' ? 2.6 : e.kind === 'prince' ? 6.5 : 4.5) : kind === 'dash' ? 20 : 0;
    if (kind === 'circle') {
      const w = sp / 2.2; // a 2.2 m radius, turning left
      const a = Math.atan2(e.fx, e.fz) + w * dt;
      e.fx = Math.sin(a);
      e.fz = Math.cos(a);
    }
    e.x += e.fx * sp * dt;
    e.z += e.fz * sp * dt;
    e.speed = sp;
    e.galleryClip = kind === 'dash' ? 'dash' : sp > 0 ? 'run' : 'idle';
    e.galleryT = kind === 'dash' ? t : e.mt;
    e.action = e.galleryClip === 'run' ? (e.kind === 'prince' ? 'run' : 'move') : e.galleryClip;
    e.motionLean = true;
  }

  function step(dt) {
    for (const e of shared.gallery) {
      e.px = e.x;
      e.pz = e.z;
      if (e.motion) {
        moveOn(e, dt);
        continue;
      }
      const fz = e.hold || freeze;
      if (fz) {
        e.galleryClip = fz.clip;
        e.galleryT = fz.t;
        e.action = fz.clip;
        e.alive = fz.clip !== 'dead';
        e.dying = fz.clip === 'dead' && ENEMY.has(e.kind) ? Math.min(1, fz.t / DUR.dead) : 0;
        e.charge = Math.min(1, fz.t);
        e.hurtFlash = fz.clip === 'hurt' || fz.clip === 'stagger' ? 0.6 : 0;
        e.speed = fz.clip === 'run' ? 6 : 0;
        e.telegraph = fz.clip === 'windup' ? tele(e, Math.min(1, fz.t)) : null;
        continue;
      }
      const prog = PROGRAMS[e.kind];
      const [, len, ex = {}] = prog[e.step];
      e.stepT += dt;
      e.galleryT += dt;
      e.actionT = e.galleryT;
      if (ex.charge) e.charge = Math.min(1, e.stepT / len);
      if (ex.flash) e.hurtFlash = Math.max(0, 1 - e.stepT / 0.25);
      if (ex.die) e.dying = Math.min(1, e.stepT / len);
      if (ex.tele) e.telegraph = tele(e, Math.min(1, e.stepT / len), ex.tele);
      if (e.stepT >= len) setStep(e, e.step + 1);
    }
  }

  function tele(e, t, shape = e.kind === 'brute' ? 'circle' : e.kind === 'dancer' ? 'cone' : 'line') {
    const tg = e.tg || (e.tg = { shape, x: 0, z: 0, r: 0, len: 0, w: 0, fx: 0, fz: 1, t: 0 });
    tg.shape = shape;
    tg.fx = e.fx;
    tg.fz = e.fz;
    tg.t = t;
    if (shape === 'circle') Object.assign(tg, { x: e.x + e.fx * 1.4, z: e.z + e.fz * 1.4, r: 1.6 });
    else if (shape === 'line') Object.assign(tg, { x: e.x, z: e.z, len: 7, w: 0.6 });
    else Object.assign(tg, { x: e.x, z: e.z, r: 2.6, w: 1.4 });
    return tg;
  }

  function camera(mode, target) {
    const view = ctx?.view;
    const renderer = view?.renderer;
    if (!renderer || !view.camera) return false;
    if (!mode) {
      if (cam) renderer.render = cam.orig;
      cam = null;
      return true;
    }
    if (!cam) {
      const orig = renderer.render;
      const c = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 200);
      // 'world' mode frames the gallery exactly as the game does: the fixed orthographic isometric view (camera.js)
      const o = new THREE.OrthographicCamera(-1, 1, 1, -1, CAM.near, CAM.far);
      cam = { mode, target, camera: c, ortho: o, orig };
      renderer.render = function render(scene, camIn) {
        if (cam && camIn === view.camera) {
          place();
          return orig.call(renderer, scene, cam.mode === 'world' ? cam.ortho : cam.camera);
        }
        return orig.call(renderer, scene, camIn);
      };
    }
    cam.mode = mode;
    cam.target = target;
    return true;
  }

  function place() {
    const c = cam.camera;
    c.aspect = ctx.view.aspect || 16 / 9;
    const list = shared.gallery;
    let cx = 0;
    let cz = 0;
    let width = 16;
    const one = cam.target === 'player' ? shared.anchors.get('player') || null : cam.target ? list.find((e) => e.kind === cam.target) : null;
    if (one) {
      cx = one.x;
      cz = one.z;
      width = one.kind === 'yama' || one.kind === 'brute' ? 4.2 : 3.4;
    } else if (list.length) {
      cx = (list[0].x + list[list.length - 1].x) / 2;
      cz = list[0].z;
      width = Math.abs(list[list.length - 1].x - list[0].x) + 2.4;
    }
    if (cam.mode === 'world') {
      // the gameplay camera of ARCHITECTURE.md (orthographic, 30 degrees down, turned 45 degrees, the room zoom): readability at real scale
      const o = cam.ortho;
      const { w, h } = viewHalf(c.aspect);
      Object.assign(o, { left: -w, right: w, top: h, bottom: -h, zoom: CAM.zoom });
      const at = posePosition({ x: cx, y: 0, z: cz, dist: CAM.dist, pitch: CAM.pitch, yaw: CAM.yaw });
      o.position.set(at.x, at.y, at.z);
      o.lookAt(cx, 0, cz);
      o.updateProjectionMatrix();
      o.updateMatrixWorld();
      return;
    }
    c.fov = 30;
    const halfH = width / 2 / c.aspect;
    const dist = Math.max(3, (halfH * 1.35) / Math.tan(THREE.MathUtils.degToRad(c.fov / 2)));
    const pitch = cam.mode === 'top' ? 0.9 : 0.32;
    const lookY = 1.0;
    c.position.set(cx, lookY + Math.sin(pitch) * dist, cz + Math.cos(pitch) * dist);
    c.lookAt(cx, lookY, cz);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  return {
    start({ x = null, z = null, facing = 'front', kinds = KINDS, poses = null, motion = false } = {}) {
      const p = ctx?.sim?.state?.player;
      const cx = x ?? 0;
      const cz = z ?? (p ? p.z - 3 : 0);
      shared.gallery.length = 0;
      if (poses) poses.forEach(([clip, t], i) => shared.gallery.push(make(kinds[0], i, poses.length, cx, cz, facing, { clip, t })));
      else kinds.forEach((k, i) => shared.gallery.push(make(k, i, kinds.length, cx, cz, facing)));
      for (const e of shared.gallery) {
        setStep(e, 0);
        if (motion) e.motion = true;
      }
      shared.galleryOn = true;
      freeze = null;
      return shared.gallery.map((e) => e.id);
    },
    stop() {
      shared.galleryOn = false;
      shared.gallery.length = 0;
      freeze = null;
      camera(null);
    },
    freeze(clip, t = 0.2) {
      freeze = clip ? { clip, t } : null;
      if (!clip) for (const e of shared.gallery) setStep(e, 0);
    },
    step,
    camera,
    dispose() {
      camera(null);
      shared.galleryOn = false;
      shared.gallery.length = 0;
    },
  };
}
