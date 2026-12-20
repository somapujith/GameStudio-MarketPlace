// Eternal Wars (ACTORS): which animation clip of a real 3D model (public/models/eternal-wars/<kind>.glb) to play. PURE.
// Clip names of the contract: idle run dash strike1 strike2 strike3 special cast hurt death rise talk. A model may add
// windup / attack / block / recover for enemies; anything missing falls back down the list and finally to idle.
export const CLIP_NAMES = Object.freeze(['idle', 'run', 'dash', 'strike1', 'strike2', 'strike3', 'special', 'cast', 'hurt', 'death', 'rise', 'talk']);

const FALLBACK = {
  idle: ['idle'],
  run: ['run', 'idle'],
  dash: ['dash', 'run', 'idle'],
  strike1: ['strike1', 'idle'],
  strike2: ['strike2', 'strike1', 'idle'],
  strike3: ['strike3', 'strike1', 'idle'],
  cast: ['cast', 'strike1', 'idle'],
  special: ['special', 'idle'],
  release: ['release', 'strike3', 'special', 'idle'],
  hurt: ['hurt', 'idle'],
  stagger: ['hurt', 'idle'],
  dead: ['death', 'hurt', 'idle'],
  rise: ['rise', 'idle'],
  spawn: ['rise', 'idle'],
  talk: ['talk', 'idle'],
  windup: ['windup', 'special', 'idle'],
  attack: ['attack', 'strike1', 'idle'],
  recover: ['recover', 'idle'],
  block: ['block', 'special', 'idle'],
};

/** Clips that play once and hold their last frame (the rest loop). */
export const ONE_SHOT = new Set(['dash', 'strike1', 'strike2', 'strike3', 'cast', 'hurt', 'death', 'rise', 'attack', 'windup', 'recover']);

/**
 * The model clip for an actor clip (from pose.clipOf). available: a Set (or array) of the model's clip names.
 * Returns the name to play, or null when the model has no clips at all.
 */
export function chooseClip(clip, available) {
  const has = available instanceof Set ? (n) => available.has(n) : (n) => available.includes(n);
  for (const n of FALLBACK[clip] || ['idle']) if (has(n)) return n;
  if (has('idle')) return 'idle';
  const first = available instanceof Set ? available.values().next().value : available[0];
  return first ?? null;
}
