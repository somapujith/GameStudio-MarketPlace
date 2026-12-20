// The Eternal Wars view (WORLD agent): createView({ canvas, ctx }) per ARCHITECTURE.md "Rendering" and "SLICE 1".
//   { scene, camera, renderer, materials, quality, governor, gpuTimer, aspect, rig, render(alpha, dt), resize(w, h), setChamber(chamber),
//     worldToScreen(x, y, z) -> {x, y, visible}, screenToGround(sx, sy) -> {x, z} | null, setQuality(tier | 'auto'), cinematic(spec | null),
//     cinematicActive, dispose() }
// The renderer runs through the platform's governor (tiers low / medium / high, dynamic resolution, a 30 fps floor); the camera is the fixed
// ORTHOGRAPHIC isometric view of camera.js (30 degrees down, turned 45 degrees; `camera` has no aspect: read view.aspect), following the
// prince; the painted materials (materials.js) light everything; the arena of the chamber (arena/) and the realm's backdrop (sky/)
// are rebuilt on setChamber; the transitions (transitions.js) move the camera and fade the scene; actors and vfx (ACTORS agent) are called
// every frame. Additions to the contract (WORLD): view.setQuality, view.cinematic, view.cinematicActive, view.gfx, view.stats(), the event
// 'view:cinematic' {active, letterbox, target}, the snapshot key `cinematic` {active, letterbox}, debug.world.* (dev / ?debug).
import * as THREE from 'three';
import { createMaterials } from './materials.js';
import { createActors } from './actors/index.js';
import { createVfx } from './vfx/index.js';
import { attachHitboxes } from './debug-hitboxes.js';
import { createGfx } from './renderer.js';
import { setupGovernor } from './adapt.js';
import { TIERS, prefOf, tierConfig } from './quality.js';
import { CAM, createCameraRig, toView, viewBoundsOf } from './camera.js';
import { createLightRig } from './lights.js';
import { buildArena } from './arena/index.js';
import { createBackdrop } from './sky/index.js';
import { createPlates, platePose } from './plate.js';
import { allPlates, chamberForPlate } from '../run/rooms.js';
import { transitionPose } from './transitions.js';
import { sampleChamber, sampleDoors, sampleWave } from './samples.js';

/** Which station a talking NPC stands at (for view.cinematic({ target: 'npc:<id>' })). */
const NPC_STATION = { yama: 'throne', chitragupta: 'desk', vishasura: 'vishasura' };

export function createView({ canvas, ctx }) {
  const view0 = { w: canvas.clientWidth || innerWidth || 1280, h: canvas.clientHeight || innerHeight || 720, dpr: devicePixelRatio || 1 };
  const gfx = createGfx(canvas, { tier: 'medium' });
  const renderer = gfx.renderer;
  const pref = prefOf(ctx.save?.get('gfx', 'auto'));
  let tier = 'medium';
  let pendingRebuild = false;
  const gov = setupGovernor({
    gl: renderer.getContext(),
    view: view0,
    pref,
    onScale: (s) => gfx.setScale(s),
    onTier: (t) => applyTier(t, false),
  });
  tier = gov.aq.initial.tier;
  gfx.setTier(tier);
  gfx.setScale(gov.aq.initial.scale ?? 1);
  ctx.quality.tier = tier;

  const materials = createMaterials({ quality: tier });
  const lights = createLightRig(materials.shared);
  lights.setCount(tierConfig(tier).points);
  const scene = new THREE.Scene();
  const plates = createPlates({ scene, shared: materials.shared, tier: () => tier });
  // the hand-drawn finish: a painted paper grain over the 3D frame (rooms, characters and effects share it; the UI sits above it).
  // A CSS soft-light layer, so it costs the GPU nothing; reduced to nothing in tests (no DOM).
  const paper = typeof document !== 'undefined' && canvas.parentElement ? document.createElement('div') : null;
  if (paper) {
    paper.className = 'ew-paper';
    Object.assign(paper.style, {
      position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '0',
      backgroundImage: 'url(/art/eternal-wars/paper.webp)', backgroundSize: '640px 640px', backgroundRepeat: 'repeat',
      mixBlendMode: 'soft-light', opacity: '0.55',
    });
    canvas.insertAdjacentElement('afterend', paper);
  }
  scene.background = new THREE.Color('#140e1f');
  // the fixed isometric view (camera.js): orthographic; the rig writes left / right / top / bottom / zoom every frame from `aspect`
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, CAM.near, CAM.far);
  let capture = null; // plate capture mode: { pose, hidden: [[obj, visible]] }
  let aspect = view0.w / Math.max(1, view0.h);
  const rig = createCameraRig(camera);
  rig.update(0, { aspect });

  const safe = (name, fn, fallback) => {
    try {
      return fn();
    } catch (err) {
      console.error(`[eternal-wars] ${name} failed`, err);
      return fallback;
    }
  };
  const actors = safe('actors', () => createActors({ scene, materials, ctx }), { update() {}, dispose() {} });
  const vfx = safe('vfx', () => createVfx({ scene, materials, ctx }), { onEvent() {}, update() {}, dispose() {} });
  safe('hitboxes', () => attachHitboxes({ scene, ctx })); // COMBAT's debug overlay of the hurtboxes (F9 in dev / ?debug)

  let arena = null;
  let backdrop = null;
  let chamber = null;
  let bounds = null;
  let time = 0;
  let tr = null; // the running transition { kind, phase, duration, t, anchors }
  let cine = null; // { target, zoom, letterbox }
  let exposure = 1;
  const playerAt = { x: 0, z: 0 };
  const gamePose = { x: 0, z: 0, zoom: CAM.zoom };
  const lookUV = { u: 0, v: 0 };

  function anchorsFor(ch) {
    const st = (id) => (ch?.stations || []).find((s) => s.id === id) || null;
    const p = ctx.sim?.state?.player;
    const player = p ? { x: p.x, z: p.z } : null;
    let door = null;
    if (ch?.exits?.length && player) {
      door = ch.exits.reduce((b, e) => (!b || Math.hypot(e.x - player.x, e.z - player.z) < Math.hypot(b.x - player.x, b.z - player.z) ? e : b), null);
    }
    const gate = st('gate') || (ch?.kind === 'hall' ? ch.exits?.[0] : null) || door;
    return { player, door, gate, pool: st('pool'), entry: ch?.entry || null };
  }

  const offEvents = ctx.on((type, data) => {
    try {
      vfx.onEvent(type, data);
    } catch (err) {
      console.error('[eternal-wars] vfx.onEvent failed', err);
    }
    if (type === 'transition') {
      tr = { kind: data.kind, phase: data.phase, duration: data.duration || 0.6, t: 0, anchors: anchorsFor(chamber) };
    } else if (type === 'transition:done') {
      tr = null;
    } else if (type === 'camera:punch') {
      // { zoom (1.03 = 3 % closer; below 1 pulls out), in (s), hold (s), out (s) }: a short zoom accent (hits, last kill, death defiance)
      if (!ctx.quality.reducedMotion) rig.punch(data?.zoom ?? 1.03, data?.in ?? 0.045, data?.hold ?? 0, data?.out ?? 0.25);
    }
    // no shake of our own on heavy hits / player-hurt: the sim's state.shake (decayed in screen time by vfx/feel.js) is the one source
  });

  function rebuildArena() {
    if (!chamber) return;
    if (arena) {
      scene.remove(arena.group);
      arena.dispose();
      arena = null;
    }
    lights.clear();
    const realm = chamber.realm === 'hall' || chamber.kind === 'hall' ? 'hall' : chamber.realm || 'paataala';
    if (!backdrop || backdrop.realm !== realm || pendingRebuild) {
      if (backdrop) {
        scene.remove(backdrop.group);
        backdrop.dispose();
      }
      backdrop = safe('backdrop', () => createBackdrop(realm, { materials, cfg: tierConfig(tier) }), null);
      if (backdrop) scene.add(backdrop.group);
    }
    for (const s of backdrop?.lights || []) lights.add(s);
    const pal = materials.setPalette(realm);
    // the palette's distance haze (fogD) was tuned for a camera 24 m from the look point; the orthographic rig sits CAM.dist away
    // (60 m) at the same framing, so the haze bands move out by the difference (the paint shader measures from cameraPosition)
    const fog = materials.shared?.uFog?.value;
    if (fog) {
      fog.z += CAM.dist - 24;
      fog.w += CAM.dist - 24;
    }
    scene.background.set(pal.fog);
    arena = safe('arena', () => buildArena(chamber, { materials, cfg: tierConfig(tier), lights }), null);
    if (arena) scene.add(arena.group);
    pendingRebuild = false;
    // a catalogue room's painting, projected onto its geometry (render/plate.js); the code-built room shows until it loads
    if (!capture) plates.attach(chamber, { arena, backdrop });
  }

  function applyTier(t, rebuildNow) {
    if (!TIERS.includes(t)) return;
    tier = t;
    ctx.quality.tier = t;
    gfx.setTier(t);
    materials.setTier(t);
    lights.setCount(tierConfig(t).points);
    // the build-time knobs (hulls, lamp count, gems, floor texture size) follow at the next chamber, or now when the player chose
    pendingRebuild = true;
    if (rebuildNow) {
      rebuildArena();
      gfx.warm(scene, camera);
    }
    gov.governor.hold?.(1200);
  }

  function resolveTarget(target) {
    if (!target) return null;
    if (typeof target === 'object' && Number.isFinite(target.x)) return { x: target.x, z: target.z };
    if (typeof target === 'string' && target.startsWith('npc:')) {
      const id = target.slice(4);
      const fromActors = actors.positionOf?.(id);
      if (fromActors) return fromActors;
      const e = ctx.sim?.state?.enemies?.find((x) => x.id === id || x.kind === id);
      if (e) return { x: e.x, z: e.z };
      const sid = NPC_STATION[id] || id;
      const s = (chamber?.stations || []).find((x) => x.id === sid) || chamber?.decor?.[id];
      if (s && Number.isFinite(s.x)) return { x: s.x, z: s.z };
    }
    if (target === 'player') return { ...playerAt };
    return null;
  }

  const ray = new THREE.Raycaster();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const ndc = new THREE.Vector2();
  const hitV = new THREE.Vector3();
  const projV = new THREE.Vector3();
  let rect = { left: 0, top: 0, width: view0.w, height: view0.h };

  ctx.addSnapshot?.(() => ({ cinematic: { active: !!cine, letterbox: !!cine?.letterbox } }));

  const view = {
    scene,
    camera,
    renderer,
    materials,
    gfx,
    get quality() {
      return tier;
    },
    get governor() {
      return gov.governor;
    },
    get gpuTimer() {
      return gov.timer;
    },
    get cinematicActive() {
      return !!cine;
    },
    /** The canvas aspect (width / height): the orthographic camera has none of its own. */
    get aspect() {
      return aspect;
    },
    /** The camera rig (camera.js): rig.pose, rig.look, rig.zoom, rig.punch(...). */
    rig,
    /**
     * Painted room plates (render/plate.js). capture(true) frames the current room from its plate pose with only the room visible
     * (for painting it); capture(false) returns to play and projects the painting if there is one. pose() is the pose to save.
     */
    plate: {
      capture(on) {
        if (on && chamber) {
          plates.setDisabled(true);
          capture = { pose: platePose(chamber.floor, rig.zoom), hidden: [] };
          gfx.setScale?.(1);
          gov.governor.hold?.(600000);
        } else if (!on && capture) {
          for (const [o, v] of capture.hidden) o.visible = v;
          capture = null;
          plates.setDisabled(false);
          plates.attach(chamber, { arena, backdrop });
        }
        return !!capture;
      },
      pose: () => (capture ? { ...capture.pose } : chamber ? platePose(chamber.floor, rig.zoom) : null),
      get active() {
        return plates.active;
      },
      off(v = true) {
        plates.setDisabled(v);
        if (!v) plates.attach(chamber, { arena, backdrop });
      },
    },
    setChamber(ch) {
      chamber = ch;
      bounds = viewBoundsOf(ch?.floor);
      const hall = ch?.realm === 'hall' || ch?.kind === 'hall';
      rig.setZoom(ch?.zoom ?? (hall ? 0.8 : CAM.zoom));
      rebuildArena();
      const p = ctx.sim?.state?.player;
      const at = p ? { x: p.x, z: p.z } : ch?.entry || { x: 0, z: 0 };
      rig.snap(at.x, at.z, bounds, aspect);
      cine = null;
      // build every program of the new area now (inside the transition's dark), not when it first shows
      rig.update(0, { target: at, bounds, aspect });
      gfx.warm(scene, camera);
      gov.governor.hold?.(1000);
    },
    resize(w, h) {
      gfx.resize(w, h);
      aspect = w / Math.max(1, h); // the rig rewrites the frustum on the next frame
    },
    /**
     * A world point -> page CSS pixels { x, y, visible } (for HUD anchors: damage numbers, enemy bars, door previews). Valid for the frame
     * just rendered: call it from a ctx.addFrame hook (they run right after view.render). `out` is reused when given.
     */
    worldToScreen(x, y, z, out = { x: 0, y: 0, visible: false }) {
      projV.set(x, y, z).project(camera);
      out.x = rect.left + (projV.x * 0.5 + 0.5) * rect.width;
      out.y = rect.top + (-projV.y * 0.5 + 0.5) * rect.height;
      out.visible = projV.z > -1 && projV.z < 1 && Math.abs(projV.x) <= 1.05 && Math.abs(projV.y) <= 1.05;
      return out;
    },
    screenToGround(sx, sy) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      return ray.ray.intersectPlane(groundPlane, hitV) ? { x: hitV.x, z: hitV.z } : null;
    },
    /** A tier ('low' | 'medium' | 'high') pins the graphics (saved, the governor only adapts the resolution); 'auto' hands it back. */
    setQuality(q) {
      if (TIERS.includes(q)) {
        ctx.save?.set('gfx', q);
        gov.governor.setTier(q, { lock: true });
        applyTier(q, true);
      } else {
        ctx.save?.set('gfx', 'auto');
        gov.governor.setLock(false);
      }
      return tier;
    },
    /** { target: {x, z} | 'npc:<id>' | 'player', zoom = 1.35 (x the room zoom), letterbox = true } pans and zooms onto a speaker; null returns. */
    cinematic(spec) {
      const was = !!cine;
      cine = spec ? { zoom: CAM.cineZoom, letterbox: true, ...spec } : null;
      if (!cine) rig.cinematic(null);
      if (was !== !!cine || cine) ctx.emit('view:cinematic', { active: !!cine, letterbox: !!cine?.letterbox, target: cine?.target ?? null });
    },
    stats() {
      const g = gov.governor.stats?.();
      return { tier, scale: gfx.scale, pixelRatio: gfx.pixelRatio, path: gfx.cost.path, samples: gfx.cost.samples, calls: gfx.cost.calls, triangles: gfx.cost.triangles, programs: gfx.cost.programs, gov: g ? { tier: g.tier, scale: g.scale, locked: g.locked, budgetMs: g.budgetMs } : null, start: gov.aq.describe() };
    },
    render(alpha, dt) {
      time += dt;
      rect = canvas.getBoundingClientRect();
      const st = ctx.sim?.state;
      const p = st?.player;
      if (p) {
        playerAt.x = p.px + (p.x - p.px) * alpha;
        playerAt.z = p.pz + (p.z - p.pz) * alpha;
      }
      // the transition's progress follows the core's own clock (debug.step fast-forwards it)
      let override = null;
      exposure = 1;
      if (tr) {
        const s = ctx.state.transition;
        if (s && s.kind === tr.kind && s.phase === tr.phase && Number.isFinite(s.left)) tr.t = 1 - s.left / Math.max(1e-3, tr.duration);
        else tr.t = Math.min(1, tr.t + dt / Math.max(1e-3, tr.duration));
        if (tr.phase === 'in' && !tr.inAnchored) {
          tr.anchors = anchorsFor(chamber);
          tr.inAnchored = true;
        }
        // the gameplay pose (not last frame's blended one): the look point and the room zoom the moves are multiples of
        const lk = rig.look;
        gamePose.x = lk.x;
        gamePose.z = lk.z;
        gamePose.zoom = rig.zoom;
        const r = transitionPose(tr.kind, tr.phase, Math.max(0, Math.min(1, tr.t)), gamePose, tr.anchors);
        // with reduced motion the camera holds still and only the light fades
        override = ctx.quality.reducedMotion ? null : { pose: r.pose, weight: r.weight };
        exposure = r.exposure;
      }
      if (capture) {
        // plate capture: the fixed plate pose, only the room (and the abyss behind it) visible
        override = { pose: capture.pose, weight: 1 };
        exposure = 1;
      }
      if (cine && !capture) {
        const pt = resolveTarget(cine.target) || { ...playerAt };
        rig.cinematic({ point: pt, zoom: cine.zoom });
      }
      rig.update(dt, {
        target: p ? playerAt : null,
        aim: ctx.input?.actions,
        bounds,
        shake: st?.shake || 0,
        time,
        reducedMotion: !!ctx.quality.reducedMotion,
        aspect,
        override,
      });
      lights.update(rig.pose.x, rig.pose.z, time);
      backdrop?.update?.(toView(rig.pose.x, rig.pose.z, CAM.yaw, lookUV)); // the painting's parallax
      try {
        arena?.update(dt, time, ctx.run?.state, p ? playerAt : null);
      } catch (err) {
        console.error('[eternal-wars] arena update failed', err);
        arena.update = () => {};
      }
      if (st) {
        actors.update(st, alpha, dt);
        vfx.update(st, ctx.run?.state, alpha, dt);
      }
      if (capture) {
        // after the actors and effects updated (they re-show themselves every frame): only the room and the abyss behind it
        for (const c of scene.children) {
          const keep = c === arena?.group || c === backdrop?.group || c.isLight;
          if (c.visible !== keep) {
            capture.hidden.push([c, c.visible]);
            c.visible = keep;
          }
        }
        arena?.group?.traverse((o) => {
          if (o.userData?.dynamic && o.visible) {
            capture.hidden.push([o, true]);
            o.visible = false;
          }
        });
      }
      materials.frame({ time, exposure, width: gfx.drawSize.w, height: gfx.drawSize.h, dot: Math.max(3, 4.5 * gfx.pixelRatio * gfx.scale) });
      gfx.render(scene, camera);
      if (!debugAttached) attachDebug();
    },
    dispose() {
      paper?.remove();
      offEvents();
      actors.dispose();
      vfx.dispose();
      if (arena) {
        scene.remove(arena.group);
        arena.dispose();
      }
      backdrop?.dispose();
      materials.dispose();
      gov.dispose();
      gfx.dispose();
    },
  };

  // ---- debug hooks (dev and ?debug): window.__eternalwars.debug.world
  let debugAttached = typeof window === 'undefined';
  function attachDebug() {
    const d = window.__eternalwars?.debug;
    if (!d || window.__eternalwars.ctx !== ctx) return;
    debugAttached = true;
    d.plate = {
      /** Every plate id of the catalogue. */
      list: () => allPlates(),
      /** Load the room a plate id stands for (no enemies). */
      load(id) {
        const ch = chamberForPlate(id);
        if (!ch) return null;
        ch.waves = [];
        ctx.loadChamber(ch);
        if (ctx.run?.state) ctx.run.state.doors = [];
        return ch.id;
      },
      capture: (on = true) => view.plate.capture(on),
      pose: () => view.plate.pose(),
      off: (v = true) => view.plate.off(v),
      grade: (g) => plates.setGrade(g),
      projection: () => plates.projection,
      get active() {
        return view.plate.active;
      },
    };
    d.world = {
      view,
      /** Load a sample chamber: 'hall' | 'arrival' | 'combat' | 'combat3'. */
      preview(kind = 'combat', seed = 7) {
        ctx.loadChamber(sampleChamber(kind, seed));
        if (ctx.run?.state) ctx.run.state.doors = [];
        return kind;
      },
      /** Open the gates with sample rewards (or a doors list). */
      doors(list = 'combat3') {
        if (ctx.run?.state) ctx.run.state.doors = Array.isArray(list) ? list : sampleDoors(list);
        return ctx.run?.state?.doors;
      },
      /** Spawn ~n stand-in enemies (the bench's load). */
      wave(n = 12) {
        ctx.sim?.spawnWave?.(sampleWave(n));
        return n;
      },
      quality: (q) => view.setQuality(q),
      stats: () => view.stats(),
      cinematic: (spec) => view.cinematic(spec),
      /** Play a transition without the run flow: its 'out', then (optionally) a sample chamber loaded, then its 'in'. */
      transition: (kind = 'descent', next = null) => ctx.transition?.(kind, () => next && ctx.loadChamber(sampleChamber(next))),
      lock(on = true) {
        gov.governor.setLock(on);
        return on;
      },
      /** The camera now: { pose, look, zoom, aspect }; with a page point (sx, sy) also the ground under it and back to the screen. */
      cam(sx = null, sy = null) {
        const out = { pose: { ...rig.pose }, look: { ...rig.look }, zoom: rig.zoom, aspect };
        if (sx !== null) {
          const g = view.screenToGround(sx, sy);
          out.ground = g;
          out.back = g ? view.worldToScreen(g.x, 0, g.z, {}) : null;
        }
        return out;
      },
    };
  }

  return view;
}
