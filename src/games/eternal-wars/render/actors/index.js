// STAND-IN (lead) until the ACTORS agent replaces this folder: a capsule per entity, turned to its facing.
import * as THREE from 'three';
import { rotYFor } from '../../game/config.js';

export function createActors({ scene, materials }) {
  const actors = new Map();
  const geo = new THREE.CapsuleGeometry(0.45, 1, 4, 8);
  const make = (e) => {
    const g = new THREE.Group();
    const color = e.id === 'player' ? '#c8283c' : e.boss ? '#ffe998' : '#7a3a8a';
    const body = new THREE.Mesh(geo, materials.paint({ color }));
    body.position.y = 0.95;
    g.add(body);
    scene.add(g);
    return g;
  };
  const place = (g, e, alpha) => {
    g.position.set(e.px + (e.x - e.px) * alpha, 0, e.pz + (e.z - e.pz) * alpha);
    g.rotation.y = rotYFor(e.fx, e.fz);
    g.scale.setScalar(e.alive === false ? Math.max(0.01, 1 - (e.dying || 0)) : 1);
  };
  return {
    update(state, alpha) {
      const seen = new Set();
      for (const e of [state.player, ...state.enemies]) {
        if (!actors.has(e.id)) actors.set(e.id, make(e));
        place(actors.get(e.id), e, alpha);
        seen.add(e.id);
      }
      for (const [id, g] of actors) {
        if (!seen.has(id)) {
          scene.remove(g);
          actors.delete(id);
        }
      }
    },
    dispose() {
      for (const g of actors.values()) scene.remove(g);
      actors.clear();
      geo.dispose();
    },
  };
}
