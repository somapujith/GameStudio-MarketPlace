// Player settings (UI agent): saved in ctx.save 'settings' = { quality, volume, music, sfx, reducedMotion, hints }.
// Applying them: ctx.view.setQuality?.(tier) (WORLD), ctx.quality.reducedMotion, and a `settings` event with the whole object for the
// AUDIO agent (volumes) and anyone else. Pure helpers + one apply function; unit-tested in settings.test.js.

export const QUALITY_TIERS = ['low', 'medium', 'high'];
export const HINT_MODES = ['auto', 'always', 'off'];
export const DEFAULTS = Object.freeze({ quality: 'medium', volume: 0.8, music: 0.7, sfx: 0.9, reducedMotion: false, hints: 'auto' });

const vol = (v, d) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(1, Math.max(0, Math.round(Number(v) * 100) / 100)) : d);

/** Any stored value (old, partial, garbage) -> a complete, valid settings object. `base` fills the gaps (the live quality etc.). */
export function sanitizeSettings(raw, base = DEFAULTS) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const b = { ...DEFAULTS, ...(base || {}) };
  return {
    quality: QUALITY_TIERS.includes(r.quality) ? r.quality : QUALITY_TIERS.includes(b.quality) ? b.quality : DEFAULTS.quality,
    volume: vol(r.volume, b.volume),
    music: vol(r.music, b.music),
    sfx: vol(r.sfx, b.sfx),
    reducedMotion: typeof r.reducedMotion === 'boolean' ? r.reducedMotion : !!b.reducedMotion,
    // control hints in the HUD: 'auto' (the first chamber only), 'always', 'off'
    hints: HINT_MODES.includes(r.hints) ? r.hints : HINT_MODES.includes(b.hints) ? b.hints : DEFAULTS.hints,
  };
}

/** The saved settings, completed from what the game runs with now (quality tier, the system's reduced-motion preference). */
export function loadSettings(ctx) {
  const live = { quality: ctx?.quality?.tier, reducedMotion: !!ctx?.quality?.reducedMotion };
  return sanitizeSettings(ctx?.save?.get?.('settings', null), live);
}

/** Save + apply `next` (a patch or a whole object). Returns the full new settings. Never throws. */
export function applySettings(ctx, patch, { save = true, emit = true } = {}) {
  const prev = loadSettings(ctx);
  const next = sanitizeSettings({ ...prev, ...(patch || {}) }, prev);
  try {
    if (save) ctx?.save?.set?.('settings', next);
    if (ctx?.quality) {
      if (ctx.quality.tier !== next.quality) ctx.view?.setQuality?.(next.quality);
      ctx.quality.reducedMotion = next.reducedMotion;
    }
    if (emit) ctx?.emit?.('settings', { ...next });
  } catch (err) {
    console.error('[eternal-wars] applying settings failed', err);
  }
  return next;
}

/** The controls list for the settings screen: [{ action, keys, pad, touch }]. */
export const CONTROLS = Object.freeze([
  { action: 'Move', keys: 'W A S D / arrows', pad: 'Left stick', touch: 'Left thumb stick' },
  { action: 'Strike', keys: 'Left click / J', pad: 'X / Square', touch: 'Sword button' },
  { action: 'Special (tap, hold to power)', keys: 'Right click / L', pad: 'Y / Triangle', touch: 'Special button' },
  { action: 'Dash (2 charges)', keys: 'Shift / Space', pad: 'A / Cross', touch: 'Dash button' },
  { action: 'Divine cast', keys: 'Q / K', pad: 'RT / R2', touch: 'Cast button' },
  { action: 'Interact', keys: 'E', pad: 'B / Circle', touch: 'Tap the prompt' },
  { action: 'Pause', keys: 'Esc / P', pad: 'Menu / Options', touch: 'Pause button' },
]);
