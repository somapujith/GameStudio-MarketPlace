// The light rig (WORLD agent): no three.js light objects at all (a light count change would recompile every program). The paint shader reads
// a fixed array of point lights (materials.shared.uPointPos / uPointCol); each frame the `n` sources that matter most near the camera's look
// point are packed into it, with a candle flicker. Sources are registered by the arena (braziers, molten gold, lamps, the pool, the veils).
import * as THREE from 'three';
import { flameSeed, flicker } from './vfx/flames.js';

/** Pick the indices of the `n` best sources for a look point: the strongest after distance (a pure helper, unit-tested). */
export function pickLights(sources, lx, lz, n, out = []) {
  out.length = 0;
  if (n <= 0) return out;
  // what a source adds to the part of the room in view (~12 m around the look point): strong and near wins, a big far light does not
  const score = (s) => {
    const d = Math.hypot(s.x - lx, s.z - lz);
    return s.intensity * s.r * Math.max(0, 1 - Math.max(0, d - s.r * 0.5) / 13);
  };
  for (let i = 0; i < sources.length; i++) {
    const sc = score(sources[i]);
    if (out.length < n) {
      out.push(i);
      continue;
    }
    let worst = 0;
    for (let k = 1; k < out.length; k++) if (score(sources[out[k]]) < score(sources[out[worst]])) worst = k;
    if (sc > score(sources[out[worst]])) out[worst] = i;
  }
  return out;
}

export function createLightRig(shared) {
  const sources = [];
  const picked = [];
  const tmp = new THREE.Color();
  let count = shared.uPointPos.value.length;
  return {
    sources,
    /** { x, y, z, r (reach m), color, intensity, flicker (0..1) } */
    add(s) {
      // a light at a flame breathes with it: the same seed as the flame's (vfx/flames.js)
      const src = { y: 1, r: 5, intensity: 1, flicker: 0, ...s, col: new THREE.Color(s.color || '#ffb060'), seed: flameSeed(s.x ?? 0, s.z ?? 0) };
      sources.push(src);
      return src;
    },
    clear() {
      sources.length = 0;
    },
    /** How many slots the tier uses (the shader's POINTS); the rest are zeroed. */
    setCount(n) {
      count = Math.min(n, shared.uPointPos.value.length);
    },
    update(lx, lz, time) {
      pickLights(sources, lx, lz, count, picked);
      const pos = shared.uPointPos.value;
      const col = shared.uPointCol.value;
      for (let i = 0; i < pos.length; i++) {
        const s = i < picked.length ? sources[picked[i]] : null;
        if (!s) {
          pos[i].set(0, -100, 0, 0);
          col[i].setRGB(0, 0, 0);
          continue;
        }
        const f = s.flicker ? flicker(time, s.seed, s.flicker * 0.75) : 1;
        pos[i].set(s.x, s.y, s.z, s.r);
        col[i].copy(tmp.copy(s.col).multiplyScalar(s.intensity * f));
      }
    },
  };
}
