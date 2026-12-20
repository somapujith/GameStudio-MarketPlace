// Eternal Wars audio (AUDIO agent): mixer maths. Settings, volume curves, ducking under menus, stereo pan, combat intensity and
// which music plays when. PURE: unit-tested in mixer.test.js.

/** ctx.save 'settings' defaults (ARCHITECTURE: { volume, music, sfx }). */
export const DEFAULT_SETTINGS = Object.freeze({ volume: 0.8, music: 0.6, sfx: 0.9, muted: false });

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const level = (v, d) => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return d;
  const n = Number(v);
  return Number.isFinite(n) ? clamp01(n) : d;
};

/**
 * Settings from the save or a `settings` event payload: either the settings themselves ({ volume, music, sfx, muted? }) or
 * { settings: {...} }. Missing or broken values keep `base` (so a partial update changes only what it names).
 */
export function normalizeSettings(raw, base = DEFAULT_SETTINGS) {
  const src = raw && typeof raw === 'object' ? (raw.settings && typeof raw.settings === 'object' ? raw.settings : raw) : {};
  return {
    volume: level(src.volume, base.volume),
    music: level(src.music, base.music),
    sfx: level(src.sfx, base.sfx),
    muted: typeof src.muted === 'boolean' ? src.muted : !!base.muted,
  };
}

/** Does a payload carry any setting at all (else the listener re-reads the save)? */
export const hasSettings = (raw) => {
  const src = raw && typeof raw === 'object' ? (raw.settings && typeof raw.settings === 'object' ? raw.settings : raw) : null;
  return !!src && ['volume', 'music', 'sfx', 'muted'].some((k) => k in src);
};

/** Slider 0..1 -> gain: a perceptual (40 dB/decade, x^2) taper, 0 -> silent, 1 -> unity. */
export const sliderGain = (v) => {
  const x = level(v, 0);
  return x <= 0 ? 0 : x * x;
};

/** Gains for the buses: { master, music, sfx } (the UI sounds ride the sfx level). */
export function busGains(settings) {
  const s = normalizeSettings(settings);
  return { master: s.muted ? 0 : sliderGain(s.volume), music: sliderGain(s.music), sfx: sliderGain(s.sfx) };
}

/**
 * Ducking under menus: multipliers for { music, sfx }. Dialogue lowers the music but never silences it; pause pulls both well down;
 * any other menu (blessing offer, rack, dead screen) dips the music a little. `dead`: the player just died (music sinks under the gong).
 */
export function duckFor(menu, { dead = false, slow = false } = {}) {
  let d;
  if (!menu || menu === 'title') d = { music: 1, sfx: 1 }; // a title-screen menu is where the title theme plays
  else if (menu === 'pause') d = { music: 0.3, sfx: 0.25 };
  else if (menu === 'dialogue') d = { music: 0.45, sfx: 0.85 };
  else d = { music: 0.7, sfx: 1 };
  if (dead) d = { music: Math.min(d.music, 0.3), sfx: d.sfx };
  // the last kill's slow motion: the music draws back under the sting
  if (slow) d = { music: Math.min(d.music, 0.5), sfx: d.sfx };
  return d;
}

/** Light stereo pan from a world x relative to the player's (screen-right is +x): -0.6..0.6. */
export function panFor(x, playerX, width = 11, maxPan = 0.6) {
  if (!Number.isFinite(x) || !Number.isFinite(playerX)) return 0;
  return Math.max(-maxPan, Math.min(maxPan, ((x - playerX) / width) * maxPan));
}

/** A little quieter far away (never below 60 %). */
export function distanceGain(x, z, px, pz) {
  if (![x, z, px, pz].every(Number.isFinite)) return 1;
  return 1 - Math.min(0.4, Math.hypot(x - px, z - pz) / 40);
}

/** Combat intensity 0..1 from the enemies alive: 0 -> calm, one enemy is already a fight, five or more is the full storm. */
export function intensityFor(enemiesAlive) {
  const n = Math.max(0, Math.floor(Number(enemiesAlive) || 0));
  return n === 0 ? 0 : Math.min(1, 0.35 + 0.13 * n);
}

/** The tabla's density level 0..3 for an intensity (low tier: at most `cap`). */
export function densityLevel(intensity, cap = 3) {
  const x = Number(intensity) || 0;
  const lv = x <= 0.05 ? 0 : x < 0.55 ? 1 : x < 0.85 ? 2 : 3;
  return Math.min(cap, lv);
}

/** Exponential approach of `cur` to `target` over dt: rises with time constant `up`, falls with `down` (seconds). */
export function approach(cur, target, dt, up = 1.2, down = 3.5) {
  const tau = target > cur ? up : down;
  if (!(dt > 0)) return cur;
  if (!(tau > 0)) return target;
  return target + (cur - target) * Math.exp(-dt / tau);
}

/** Simultaneous sound-effect voices per quality tier (the 30 fps floor: the low tier does far less). */
export const VOICE_CAP = Object.freeze({ low: 10, medium: 18, high: 26 });
export const voiceCapFor = (tier) => VOICE_CAP[tier] || VOICE_CAP.medium;

/**
 * Which music plays: { theme: 'title'|'hall'|'paataala'|null, intensity 0..1 }.
 * The title theme while the run is on the title screen; else by the chamber's realm (the realms past Paataala reuse its music for now).
 */
export function musicScene({ phase, realm, enemiesAlive = 0 } = {}) {
  if (phase === 'title') return { theme: 'title', intensity: 0 };
  if (!realm) return { theme: null, intensity: 0 };
  if (realm === 'hall') return { theme: 'hall', intensity: 0 };
  return { theme: 'paataala', intensity: intensityFor(enemiesAlive) };
}
