// The arena of the current chamber (WORLD agent): picks the builder for the realm. Every builder returns
// { group, floor, update(dt, time, runState), dispose(), waitsFor?: [prop ids drawn as stand-ins] } and registers its light sources in the
// light rig. buildArena wraps it: the returned group is a container that stays in the scene, and when a prop the room drew as a stand-in
// finishes loading the room rebuilds itself inside it (its own light sources swapped, the backdrop's kept).
// Painted plates (render/plate.js, lead) project a painting onto this geometry: anything that moves or changes per visit carries
// mesh.userData.dynamic = true (gates, emblems, veils, flames, molten gold, water) so the projection leaves it live.
import * as THREE from 'three';
import { buildHall } from './hall.js';
import { buildPaataala } from './paataala.js';
import { disposeGroup } from './common.js';
import { preloadSurfaces } from './surfaces.js';
import { preloadProps, propPending, propsEnabled, propsVersion, setPropsEnabled } from './props.js';
import { createAmbient } from '../ambient/index.js';

// dev / ?debug: window.__ewSurf.props(true) turns the pod's models on (rooms built after it; the current one rebuilds as they land)
if (typeof window !== 'undefined' && (import.meta.env?.DEV || /[?&]debug\b/.test(window.location?.search || ''))) {
  window.__ewSurf = { props: (on = true) => (setPropsEnabled(on), propsEnabled()) };
}

export function buildArena(ch, deps) {
  const tier = deps.materials.quality;
  preloadSurfaces(tier); // both realms' paintings start loading with the first room
  preloadProps(null, tier);
  deps.materials.setRoom?.(ch.floor);
  // slice 1 has the hall and Paataala; any other realm borrows Paataala's stones under its own palette
  const hall = ch.realm === 'hall' || ch.kind === 'hall';
  const container = new THREE.Group();
  container.name = 'arena';
  const mine = [];
  const rig = deps.lights;
  const lights = {
    ...rig,
    add(s) {
      const src = rig.add(s);
      mine.push(src);
      return src;
    },
  };
  let inner = null;
  let seen = propsVersion();
  let check = 0;
  const build = () => {
    inner = hall ? buildHall(ch, { ...deps, lights }) : buildPaataala(ch, { ...deps, lights });
    container.add(inner.group);
  };
  const teardown = () => {
    if (!inner) return;
    container.remove(inner.group);
    inner.dispose?.();
    disposeGroup(inner.group);
    for (const s of mine.splice(0)) {
      const i = rig.sources?.indexOf(s) ?? -1;
      if (i >= 0) rig.sources.splice(i, 1);
    }
    inner = null;
  };
  build();
  // the room's ambient life (souls, the river's flow, mist: render/ambient/), built once per room, kept across prop rebuilds
  const ambient = createAmbient(ch, { ...deps, riverLamps: inner?.riverLamps });
  container.add(ambient.group);
  return {
    group: container,
    ambient,
    get floor() {
      return inner?.floor;
    },
    get gates() {
      return inner?.gates;
    },
    get stations() {
      return inner?.stations;
    },
    /** Prop ids this room still draws as procedural stand-ins (their files have not arrived). */
    get waitsFor() {
      return inner?.waitsFor || [];
    },
    update(dt, time, run, player) {
      inner?.update?.(dt, time, run, player);
      ambient.update(dt, time, player);
      // a prop this room stood in for has landed: rebuild (checked twice a second, only while the room still waits for one)
      if (inner?.waitsFor?.length && (check += dt) > 0.5) {
        check = 0;
        const v = propsVersion();
        if (v !== seen) {
          seen = v;
          if (inner.waitsFor.some((id) => !propPending(id, tier))) {
            teardown();
            build();
          }
        }
      }
    },
    dispose() {
      teardown();
      ambient.dispose();
    },
  };
}
