// Eternal Wars (ACTORS): the effects. createVfx({ scene, materials, ctx }) -> { onEvent(type, data), update(sim, run, alpha, dt), dispose() }.
// The combat effects are PAINTED (painted-fx.js): bold hand-painted 2D shapes with dark ink outlines and flat colour, cut from one atlas,
// that pop, hold and are eaten away (alpha erosion) instead of fading as glows: strike arcs per combo step, hit stars and shards, impact
// rings and cracks by weight, a cast per element, the projectiles, zones, dust, slams, ink splats that stay on the floor, the last-kill
// burst. Telegraphs are crisp thin red floor marks (telegraphs.js). Three draw calls for all of it (floor, telegraphs, air).
// Feel (feel.js, numbers.js, bars.js, slashes.js): hit-stop / last-kill time-scale, rumble and the ink vignette; painted damage numbers;
// enemy health bars; an ink slash along the swing across every struck foe.
// World effects run on the presentation time-scale (they slow with a hit-stop); numbers, bars and the vignette run in screen time.
// The dash after-images live with the characters (render/actors/ghosts.js), which own the skeletons they freeze.
import * as THREE from 'three';
import { rotYFor } from '../../game/config.js';
import { sharedFor } from '../actors/shared.js';
import { createPickups, pickupColour } from './pickups.js';
import { createFeel } from './feel.js';
import { createNumberLayer } from './numbers.js';
import { createBarLayer } from './bars.js';
import { createSlashes, slashTangent } from './slashes.js';
import { createPaintedFx } from './painted-fx.js';
import { createTelegraphs } from './telegraphs.js';

const EMPTY = Object.freeze([]);

export function createVfx({ scene, materials, ctx }) {
  const shared = sharedFor(ctx);
  const geos = [];
  const keepG = (g) => (geos.push(g), g);
  const root = new THREE.Group();
  root.name = 'ew-vfx';
  scene.add(root);
  const tier = () => ctx?.quality?.tier || 'medium';

  const feel = createFeel({ ctx, root });
  const numbers = createNumberLayer({ ctx, root, anchors: shared.anchors });
  const bars = createBarLayer({ ctx, root, anchors: shared.anchors });
  const slashes = createSlashes({ root, ctx });
  const paint = createPaintedFx({ root, ctx });
  const teles = createTelegraphs({ root });

  // ------------------------------------------------------------------ the Asura spear in flight (a real object, not an effect)
  const spearShaft = keepG(new THREE.CylinderGeometry(0.025, 0.025, 1.7, 5).rotateX(Math.PI / 2));
  const spearHead = keepG(new THREE.ConeGeometry(0.07, 0.3, 4).rotateX(Math.PI / 2).translate(0, 0, 0.98));
  const spears = [];
  for (let i = 0; i < 10; i++) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(spearShaft, materials.paint({ color: '#5a3a24' })), new THREE.Mesh(spearHead, materials.paint({ color: '#dfe5ee' })));
    g.visible = false;
    root.add(g);
    spears.push({ g, id: null, used: false });
  }

  // ------------------------------------------------------------------ pickups
  const pickups = createPickups({ scene: root, materials });
  let lastReward = null;
  let lastRewardTaken = false;

  // ------------------------------------------------------------------ state from events
  let healT = 0;
  const playerPos = { x: 0, z: 0 };
  let clock = 0; // screen seconds (for pairing hits with their swing)
  const lastSwing = { combo: 1, heavy: false, x: 0, z: 0, fx: 0, fz: 1, t: -9 };
  const tan = { x: 0, z: 0, drop: 0 };
  const TICKS = { status: 1, zone: 1, hazard: 1 };

  function onEvent(type, d = {}) {
    try {
      feel.onEvent(type, d);
    } catch (err) {
      console.error('[eternal-wars] feel failed', err);
    }
    try {
      paint.onEvent(type, d, playerPos);
    } catch (err) {
      console.error('[eternal-wars] painted fx failed', type, err);
    }
    switch (type) {
      case 'swing':
        if (d.gallery !== true) Object.assign(lastSwing, { combo: d.combo || 1, heavy: !!d.heavy, x: d.x, z: d.z, fx: d.fx || 0, fz: d.fz || 1, t: clock });
        break;
      case 'hit': {
        if (d.gallery !== true) numbers.hit(d);
        if (d.target === 'player' || d.blocked || TICKS[d.source]) break;
        if (d.source === 'strike' && clock - lastSwing.t < 0.3) {
          // the ink stroke the blade leaves across the struck foe
          const big = d.heavy || d.crit;
          slashTangent(lastSwing, d.x, d.z, tan);
          const drop = tan.drop * 0.5 + (Math.random() - 0.5) * 0.25;
          slashes.spawn(d.x - tan.x * 0.1, 1.05, d.z - tan.z * 0.1, tan.x, drop, tan.z, big ? 2.6 : 1.95, big);
        }
        break;
      }
      case 'heal':
        healT = 0.7;
        numbers.heal(d.amount, playerPos.x, playerPos.z);
        break;
      case 'chamber':
        clear();
        break;
      default:
        break;
    }
  }
  shared.fx = onEvent;

  function clear() {
    numbers.clear();
    bars.clear();
    slashes.clear();
    paint.clear();
    teles.clear();
  }

  // ------------------------------------------------------------------ per frame
  let flakeAcc = 0;
  let debugDone = false;
  // debug (screenshots): freeze the world's effects and advance them by exact amounts (debug.vfx.freeze(true); debug.vfx.tick(0.05))
  let frozen = false;
  let pendingTick = 0;
  function update(sim, run, alpha = 1, dtIn = 1 / 60) {
    // screen time for what is read (numbers, bars, the vignette); the presentation time-scale for the world's effects
    const rdt = Math.min(Math.max(dtIn || 0, 0), 0.1);
    const ts = ctx?.feel?.scale ?? 1;
    let dt = rdt * (Number.isFinite(ts) ? Math.max(0, Math.min(1, ts)) : 1);
    if (frozen) {
      dt = pendingTick;
      pendingTick = 0;
    }
    clock += rdt;
    if (!debugDone && typeof window !== 'undefined' && window.__eternalwars?.debug && window.__eternalwars.ctx === ctx) {
      debugDone = true;
      window.__eternalwars.debug.vfx = {
        fire: onEvent, stats: () => api.stats(), clear, feel: () => feel.state(), numbers: numbers.nums, bars: bars.bars, show: paint.show,
        freeze: (on = true) => ((frozen = !!on), (pendingTick = 0), frozen),
        tick: (s = 1 / 60) => ((pendingTick += Math.max(0, s)), pendingTick),
        ready: () => paint.ready,
      };
    }
    const tr = tier();
    const p = sim?.player;
    if (p) {
      const px = p.px != null ? p.px + (p.x - p.px) * alpha : p.x;
      const pz = p.pz != null ? p.pz + (p.z - p.pz) * alpha : p.z;
      if (Number.isFinite(px) && Number.isFinite(pz)) {
        playerPos.x = px;
        playerPos.z = pz;
      }
    }

    // telegraphs and the ink a dying body sheds, from the sim's enemies and the debug gallery
    teles.begin();
    flakeAcc += dt * (tr === 'low' ? 12 : 22);
    const flakeN = Math.floor(flakeAcc);
    flakeAcc -= flakeN;
    scan(sim?.enemies, flakeN, alpha);
    if (shared.galleryOn) scan(shared.gallery, flakeN, alpha);
    teles.end(dt);

    updateSpears(sim, alpha);

    // heal motes
    if (healT > 0) {
      healT -= dt;
      if (Math.random() < dt * 30) paint.motes(playerPos.x, 0.1, 1.2, playerPos.z, 1, 0.45, 'heal', 'twinkle');
    }

    // the reward pickup (and its collect burst)
    const reward = run?.reward || null;
    if (reward && reward === lastReward && reward.taken && !lastRewardTaken) paint.collect(reward.x, reward.z, pickupColour(reward.kind, reward.giver));
    lastReward = reward;
    lastRewardTaken = !!reward?.taken;
    pickups.update(reward, dt);
    if (reward && !reward.taken && Math.random() < dt * 5) paint.motes(reward.x, 0.3, 0.9, reward.z, 1, 0.3, 'spark', 'twinkle');

    paint.update(sim, dt, alpha, ctx?.view?.camera);
    slashes.update(dt);
    // what the player reads: hidden in cinematics, dialogue and transitions
    const hidden = !!ctx?.view?.cinematicActive || ctx?.state?.menu === 'dialogue' || !!ctx?.state?.transition;
    numbers.update(rdt, p ? playerPos : null, hidden);
    bars.update(sim?.enemies, rdt, hidden, { elite: ctx?.state?.chamber?.kind === 'elite', alpha });
    feel.update(rdt);
  }

  function scan(list, flakeN, alpha) {
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.telegraph && e.alive !== false && e.galleryClip !== 'dead') teles.show(e);
      if (e.alive === false && (e.dying || 0) < 0.85 && flakeN > 0) {
        const x = e.px != null ? e.px + (e.x - e.px) * alpha : e.x;
        const z = e.pz != null ? e.pz + (e.z - e.pz) * alpha : e.z;
        // the body dissolves into ink: dark flakes, a few embers in it
        const top = 1.4 * (1 - (e.dying || 0) * 0.6);
        const nEmber = flakeN > 2 ? 1 : 0;
        paint.flakes(x, 0.2, top, z, flakeN - nEmber, 0.3);
        if (nEmber) paint.motes(x, 0.2, top, z, nEmber, 0.3, paint.kindRamp(e.kind), 'ember');
      }
    }
  }

  function updateSpears(sim, alpha) {
    for (const s of spears) s.used = false;
    for (const pr of sim?.projectiles || EMPTY) {
      if (!(pr.owner === 'enemy' && pr.kind === 'spear')) continue;
      let slot = null;
      for (const s of spears) if (s.id === pr.id) slot = s;
      if (!slot) for (const s of spears) if (s.id === null) slot = s;
      if (!slot) continue;
      slot.id = pr.id;
      slot.used = true;
      const x = pr.px != null ? pr.px + (pr.x - pr.px) * alpha : pr.x;
      const z = pr.pz != null ? pr.pz + (pr.z - pr.pz) * alpha : pr.z;
      slot.g.position.set(x, 1.2, z);
      slot.g.rotation.set(0, rotYFor(pr.vx || 0, pr.vz || 1), 0);
      slot.g.visible = true;
    }
    for (const s of spears) {
      if (!s.used) {
        s.g.visible = false;
        s.id = null;
      }
    }
  }

  const api = {
    onEvent,
    update,
    /** Debug: fire an effect by event name with a payload (window.__eternalwars.debug.vfx.fire('hit', {...})). */
    fire: onEvent,
    /** Debug: the feel state (time-scale, last-kill sequence, vignette). */
    feel: () => feel.state(),
    stats() {
      const ps = paint.stats();
      let calls = ps.drawCalls + (teles.count() ? 1 : 0);
      if (slashes.count()) calls += 2;
      for (const s of spears) if (s.g.visible) calls += 2;
      return { drawCalls: calls, painted: ps, telegraphs: teles.count() };
    },
    dispose() {
      if (shared.fx === onEvent) shared.fx = null;
      feel.dispose();
      numbers.dispose();
      bars.dispose();
      slashes.dispose();
      paint.dispose();
      teles.dispose();
      pickups.dispose();
      scene.remove(root);
      for (const g of geos) g.dispose();
      if (typeof window !== 'undefined' && window.__eternalwars?.debug?.vfx && window.__eternalwars.ctx === ctx) delete window.__eternalwars.debug.vfx;
    },
  };
  return api;
}
