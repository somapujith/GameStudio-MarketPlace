import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createMaterials } from '../materials.js';
import { createActors } from './index.js';

function player(over = {}) {
  return { id: 'player', x: 0, z: 0, px: 0, pz: 0, fx: 0, fz: -1, r: 0.45, hp: 100, maxHp: 100, alive: true, action: 'idle', combo: 0, actionT: 0, charge: 0, hurtFlash: 0, speed: 0, ...over };
}

describe('the actor manager', () => {
  it('drives a running, striking, dashing player and enemies without NaNs, and cleans up', () => {
    const scene = new THREE.Scene();
    const materials = createMaterials({});
    const listeners = [];
    const ctx = { quality: { tier: 'medium' }, state: { chamber: { stations: [{ id: 'throne', x: 0, z: -8 }, { id: 'desk', x: 5, z: -4 }, { id: 'rack', x: -6, z: -3 }] } }, on: (fn) => (listeners.push(fn), () => {}) };
    const actors = createActors({ scene, materials, ctx });
    const p = player();
    const enemies = [
      { id: 'e1', kind: 'brute', x: 3, z: 0, px: 3, pz: 0, fx: 0, fz: 1, alive: true, dying: 0, spawn: 1, action: 'windup', actionT: 0.2, telegraph: { shape: 'circle', x: 3, z: 1, r: 1.5, t: 0.5 }, hurtFlash: 0 },
      { id: 'e2', kind: 'dancer', x: -3, z: 0, px: -3, pz: 0, fx: 1, fz: 0, alive: false, dying: 0.4, spawn: 1, action: 'dead', actionT: 0.3, hurtFlash: 0 },
    ];
    const state = { player: p, enemies, projectiles: [], zones: [] };
    const actions = ['idle', 'run', 'strike', 'strike', 'dash', 'cast', 'special', 'hurt', 'run', 'dead'];
    for (let f = 0; f < 240; f++) {
      const act = actions[Math.floor(f / 24)];
      p.px = p.x;
      p.pz = p.z;
      p.action = act;
      p.combo = act === 'strike' ? 1 + (Math.floor(f / 8) % 3) : 0;
      p.speed = act === 'run' ? 6 : act === 'dash' ? 18 : act === 'idle' ? NaN : 0; // the stand-in sim reports NaN while idle
      p.x += (Number.isFinite(p.speed) ? p.speed : 0) / 60;
      p.fx = 1;
      p.fz = 0;
      p.actionT = (f % 24) / 60;
      p.alive = act !== 'dead';
      if (f === 30) for (const fn of listeners) fn('swing', { combo: 1, x: p.x, z: p.z, fx: 1, fz: 0 });
      if (f === 100) for (const fn of listeners) fn('transition', { kind: 'rebirth', phase: 'in' });
      actors.update(state, 0.5, 1 / 60);
      scene.updateMatrixWorld(true);
      const pa = actors.anchor('player');
      expect(Number.isFinite(pa.x) && Number.isFinite(pa.y)).toBe(true);
      let bad = null;
      scene.traverse((o) => {
        const e = o.matrixWorld.elements;
        for (let i = 0; i < 16; i++) if (!Number.isFinite(e[i])) bad = `${o.name || o.type} at frame ${f} (${act})`;
      });
      expect(bad).toBe(null);
    }
    expect(actors.anchor('npc:yama')).not.toBe(null);
    expect(actors.anchor('npc:chitragupta')).not.toBe(null);
    const before = scene.children.length;
    state.enemies = [];
    actors.update(state, 1, 1 / 60);
    expect(scene.children.length).toBe(before - 2);
    actors.dispose();
    expect(scene.children.filter((c) => c.name.startsWith('ew-actor:')).length).toBe(0);
  });
});
