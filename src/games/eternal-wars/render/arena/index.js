// The arena of the current chamber (WORLD agent): picks the builder for the realm. Every builder returns
// { group, floor, update(dt, time, runState), dispose() } and registers its light sources in the light rig.
import { buildHall } from './hall.js';
import { buildPaataala } from './paataala.js';
import { disposeGroup } from './common.js';
import { preloadSurfaces } from './surfaces.js';

export function buildArena(ch, deps) {
  preloadSurfaces(deps.materials.quality); // both realms' paintings start loading with the first room
  deps.materials.setRoom?.(ch.floor);
  // slice 1 has the hall and Paataala; any other realm borrows Paataala's stones under its own palette
  const a = ch.realm === 'hall' || ch.kind === 'hall' ? buildHall(ch, deps) : buildPaataala(ch, deps);
  const dispose = a.dispose;
  a.dispose = () => {
    dispose?.();
    disposeGroup(a.group);
  };
  return a;
}
