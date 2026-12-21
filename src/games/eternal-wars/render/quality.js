// Eternal Wars graphics tiers (WORLD agent). Pure: no WebGL, no DOM, so every rule is unit-tested (quality.test.js).
//
// Three tiers. Every visual feature has a knob here, so the 30 fps floor holds on an integrated GPU (ARCHITECTURE.md conventions):
//   low     direct to the canvas, pixel ratio 1, no MSAA, one brush sample, 4 point lights, fewer lamps / gems, flat backdrop
//   medium  MSAA x2 through a target, two brush samples (biplanar), 6 point lights, ink hulls off
//   high    MSAA x4, pixel ratio up to 1.5, 8 point lights, ink hulls on the big set pieces, every lamp and gem, deeper backdrop
// Ambient life (souls, shades, river flow, floating lamps, mist) scales with the tier too: low keeps a small crowd and the river's flow.
// The shared frame governor (platform/gfx) picks the tier and the render scale at run time; the player can pin a tier (view.setQuality).

export const TIERS = ['low', 'medium', 'high'];

export const QUALITY = Object.freeze({
  low: Object.freeze({
    pixelRatio: 1, // never above the device's own
    pixelBudget: 1.5, // megapixels the scene may shade at render scale 1 (1080p: ratio 0.85; the governor lowers the scale further if it must)
    msaa: 0,
    points: 6, // point lights the paint shader adds (braziers, gold, lamps nearest the camera)
    brush: 1, // brush texture samples per pixel (0 none, 1 top-down, 2 biplanar)
    halftone: 1, // the screen-space dots in the shadows (cheap ALU)
    hull: false, // inverted-hull ink outlines on the big set pieces (one extra draw each)
    lampShare: 0.45, // share of the hall's oil lamps drawn (instanced)
    gems: 22, // gem crystals in the Paataala cavern ceiling
    backdrop: 1, // backdrop depth layers
    floorTex: 1024, // the painted floor texture's size (px)
    dust: 0, // floating dust motes (instanced points)
    flames: true,
    // world ambient life (render/ambient/): one draw call each, all motion on the GPU
    souls: 18, // the departed in the hall of Yama (instanced painted figures + contact shadows)
    shades: 10, // lost shades and wisps beyond the Paataala arenas
    river: 1, // the river Vaitarani's painted flow layer (0 off, 1 one ripple layer, 2 + travelling glints)
    floatLamps: 0.4, // share of the floating river lamps that bob (the rest are not drawn)
    mist: 0, // low mist sheets at the near edges and the abyss
  }),
  medium: Object.freeze({
    pixelRatio: 1.25,
    pixelBudget: 2.2,
    msaa: 2,
    points: 8,
    brush: 2,
    halftone: 1,
    hull: false,
    lampShare: 0.75,
    gems: 44,
    backdrop: 2,
    floorTex: 1024,
    dust: 40,
    flames: true,
    souls: 34,
    shades: 18,
    river: 2,
    floatLamps: 0.75,
    mist: 2,
  }),
  high: Object.freeze({
    pixelRatio: 1.5,
    pixelBudget: 3.2,
    msaa: 4,
    points: 12,
    brush: 2,
    halftone: 1,
    hull: true,
    lampShare: 1,
    gems: 80,
    backdrop: 3,
    floorTex: 2048,
    dust: 90,
    flames: true,
    souls: 56,
    shades: 28,
    river: 2,
    floatLamps: 1,
    mist: 5,
  }),
});

/** The settings of a tier (an unknown name is 'medium'). */
export const tierConfig = (tier, table = QUALITY) => table[tier] || table.medium;

/** The gfx layer knows lite / low / medium / high; this game has no `lite`. A cap outside the ladder maps to the nearest tier at or below it. */
const GENERIC = ['lite', 'low', 'medium', 'high'];
export function mapTierCap(cap, tiers = TIERS) {
  if (tiers.includes(cap)) return cap;
  const at = GENERIC.indexOf(cap);
  for (let i = at; i >= 0; i--) if (tiers.includes(GENERIC[i])) return GENERIC[i];
  return tiers[0];
}

/**
 * The pixel ratio a tier draws at: its own ratio, never above the device's, never so high that the frame shades more than the tier's pixel budget
 * (megapixels), never below 0.5. `view` = { w, h (css px), dpr }.
 */
export function pixelRatioFor(cfg, { w, h, dpr = 1 }) {
  const want = Math.min(cfg.pixelRatio, dpr || 1);
  const area = Math.max(1, w * h);
  const cap = cfg.pixelBudget > 0 ? Math.sqrt((cfg.pixelBudget * 1e6) / area) : Infinity;
  return Math.max(0.5, Math.min(want, cap));
}

/** One tier down / up (clamped to the ladder). */
export const tierBelow = (t, tiers = TIERS) => tiers[Math.max(0, tiers.indexOf(t) - 1)];
export const tierAbove = (t, tiers = TIERS) => tiers[Math.min(tiers.length - 1, Math.max(0, tiers.indexOf(t)) + 1)];

/** The player's saved graphics choice as the gfx layer wants it: a tier, or 'auto'. */
export const prefOf = (saved) => (TIERS.includes(saved) ? saved : 'auto');

/**
 * Should the scene be drawn through an offscreen target (then blitted) rather than straight to the canvas?
 * Yes for MSAA (the canvas itself is made without it, so a tier step never needs a new context) and for a governor scale below 1 (dynamic resolution
 * draws a sub-rectangle of a target allocated once).
 */
export const needsTarget = (cfg, scale) => (cfg.msaa || 0) > 0 || scale < 0.999;

/** How many of `total` instanced items a tier draws (at least `min` when there are any). */
export const shareOf = (total, share, min = 1) => (total <= 0 ? 0 : Math.max(Math.min(total, min), Math.round(total * Math.max(0, Math.min(1, share)))));

/** Draw-call budgets the governor compares against (a tier far over its budget while missing the frame steps down). */
export const CALL_BUDGET = Object.freeze({ low: 260, medium: 420, high: 650 });
/** The relative GPU cost of the tiers (the governor's tier-up predictions). */
export const TIER_COST = Object.freeze({ low: 1, medium: 1.6, high: 2.6 });
/** The lowest render scale per tier before the governor steps the tier down instead. */
export const SCALE_MIN = Object.freeze({ low: 0.6, medium: 0.7, high: 0.75 });
