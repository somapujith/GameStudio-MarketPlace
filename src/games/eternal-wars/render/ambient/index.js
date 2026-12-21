// World ambient life (ambient lead): what keeps a room alive while nothing fights in it. Built once per room by render/arena/index.js
// (createAmbient(chamber, deps) -> { group, update(dt, time, player), dispose() }): the souls (souls.js, layout.js), the river Vaitarani's
// flow and floating lamps (river.js) and the low mist (mist.js). Every part has a per-tier knob in render/quality.js (souls, shades,
// river, floatLamps, mist) and costs one or two draw calls; nothing allocates per frame; everything is freed on room change.
import * as THREE from 'three';
import { soulsFor } from './layout.js';
import { buildSouls } from './souls.js';
import { buildRiver } from './river.js';
import { buildMist } from './mist.js';

// dev / ?debug: window.__ewAmbient.set(false) hides the ambient life of the current and later rooms (A/B frame-time checks, comparisons)
let enabled = true;
const live = new Set();
const hidden = new Set(); // part names hidden by the debug hook ('souls', 'river', 'mist')
const named = new Map(); // live part objects -> [name, room group]
if (typeof window !== 'undefined' && (import.meta.env?.DEV || /[?&]debug\b/.test(window.location?.search || ''))) {
  window.__ewAmbient = {
    set(on = true) {
      enabled = !!on;
      for (const g of live) g.visible = enabled;
      return enabled;
    },
    get on() {
      return enabled;
    },
    /** Show or hide one part ('souls' | 'river' | 'mist') of the current and later rooms. */
    part(name, on = true) {
      if (on) hidden.delete(name);
      else hidden.add(name);
      for (const [obj, n] of named) if (n === name) obj.visible = !!on;
      return [...hidden];
    },
  };
}

const isHall = (ch) => ch?.realm === 'hall' || ch?.kind === 'hall';
const isArrival = (ch) => ch?.kind === 'arrival' || ch?.kind === 'reward' || !!ch?.decor?.arrival || /arrival/.test(String(ch?.id || ''));

/** deps: { materials (materials.shared, .quality), cfg (the tier's QUALITY row), riverLamps (the hall's floating lamps: [[x, y, z, s]]) }. */
export function createAmbient(ch, { materials, cfg = {}, riverLamps = [] } = {}) {
  const group = new THREE.Group();
  group.name = 'ambient';
  group.visible = enabled;
  live.add(group);
  const parts = [];
  const safe = (name, fn) => {
    try {
      const p = fn();
      if (p) {
        parts.push(p);
        for (const obj of [p.mesh, p.group]) {
          if (!obj) continue;
          group.add(obj);
          named.set(obj, name);
          obj.visible = !hidden.has(name);
        }
      }
      return p;
    } catch (err) {
      console.error(`[eternal-wars] ambient ${name} failed`, err);
      return null;
    }
  };
  if (!ch?.floor?.length) return { group, update() {}, dispose: () => live.delete(group) };
  const hall = isHall(ch);
  const realm = hall ? 'hall' : 'paataala';
  const shared = materials?.shared || null;
  const souls = safe('souls', () => buildSouls(soulsFor(ch, hall ? cfg.souls : cfg.shades, { arrival: isArrival(ch) }), { realm, shared }));
  if (hall) safe('river', () => buildRiver(ch, { materials, cfg, lamps: riverLamps || [] }));
  safe('mist', () => buildMist(ch, { shared, count: cfg.mist || 0, realm, arrival: isArrival(ch) }));
  return {
    group,
    souls,
    update(dt, time, player) {
      if (souls) souls.setPlayer(player?.x ?? 0, player?.z ?? 0, !!player);
      for (const p of parts) p.update?.(dt, time, player);
    },
    dispose() {
      for (const p of parts.splice(0)) {
        named.delete(p.mesh);
        named.delete(p.group);
        p.dispose?.();
      }
      group.removeFromParent();
      live.delete(group);
    },
  };
}
