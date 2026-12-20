// Eternal Wars (vfx): what each painted element of the atlas IS (PURE, no three). The slicer (scripts/ew/fx/slice_fx.py) writes the rects
// (atlas-index.js); this file adds, by hand, how to use them:
//   dir     the element's own direction in the image (degrees, counter-clockwise from +x, y up): where a spark points, where a crescent bulges,
//           where a wave travels. The effect turns the element so that `dir` lands on the direction it wants.
//   pivot   the anchor inside the element (0..1 from the top-left) when it is not the centre: a splash or a flame stands on its base.
//   oblique the height/width ratio of a ground shape that was PAINTED already seen from an angle (a ring drawn as an ellipse): laid on the
//           floor it is stretched back by 1/oblique so the camera (about 30 degrees above the floor) sees it as painted.
// Families and indices follow the sheets (2 rows x 4, reading order); `decal` keeps the ground sheet's crack, scorch and ink spill; `blast` is
// the explosion blob cluster flipbook (8 frames: core, growing cluster, biggest with chunks, smoke with embers, wisps).
import { FX_ATLAS, FX_RECTS } from './atlas-index.js';

export const FAMILIES = Object.freeze(['slash', 'impact', 'fire', 'lightning', 'water', 'shadow', 'dust', 'decal', 'blast']);
export const PRIMS = Object.freeze(['shard', 'drop', 'ember', 'chip', 'flake', 'twinkle', 'puff', 'blot']);

/** Hand annotations: family -> index -> { dir, pivot: [u, v], oblique }. */
const NOTES = {
  slash: { 0: { dir: 0 }, 1: { dir: 45 }, 2: { dir: -45 }, 4: { dir: 0 }, 5: { dir: 12 }, 6: { dir: 20 }, 7: { dir: 32 } },
  impact: { 0: { dir: 40 }, 2: { dir: 18 }, 3: { dir: 30 }, 4: { oblique: 0.46 }, 6: { dir: 45 } },
  lightning: { 0: { dir: 55 }, 1: { dir: 42 }, 2: { pivot: [0.5, 0.97] }, 4: { dir: 0 }, 5: { dir: 0 }, 7: { dir: 32 } },
  water: { 0: { dir: 0 }, 1: { pivot: [0.5, 0.9] }, 3: { dir: 40 }, 4: { dir: 0 }, 5: { oblique: 0.42 }, 6: { dir: 45 }, 7: { dir: 15 } },
  shadow: { 1: { pivot: [0.5, 0.9] }, 2: { pivot: [0.45, 0.95] }, 3: { pivot: [0.5, 0.08] }, 4: { dir: 18 }, 5: { oblique: 0.56 }, 7: { pivot: [0.5, 0.95] } },
  dust: { 0: { dir: 0 }, 2: { dir: 30 }, 5: { pivot: [0.5, 0.86] }, 6: { dir: 30 }, 7: { dir: 35 } },
  decal: { 2: { oblique: 0.62 } },
  prim: { shard: { dir: 0 }, drop: { dir: 0 }, ember: { dir: 90 }, blot: { dir: 0, pivot: [0.36, 0.5] } },
};

/** The flat element table: one entry per element, in a fixed order (the id is the index). */
function build() {
  const list = [];
  const base = {};
  const S = FX_ATLAS.size;
  const push = (family, key, rect) => {
    const note = NOTES[family]?.[key] || {};
    const [x, y, w, h, pu, pv] = rect;
    list.push({
      family, key, id: list.length,
      // uv rect, v from the TOP of the image (the texture is uploaded without a flip)
      u0: x / S, v0: y / S, u1: (x + w) / S, v1: (y + h) / S,
      w, h, aspect: w / h,
      dir: ((note.dir ?? 0) * Math.PI) / 180,
      pu: note.pivot ? note.pivot[0] : pu, pv: note.pivot ? note.pivot[1] : pv,
      oblique: note.oblique ?? 1,
    });
  };
  for (const f of FAMILIES) {
    const rects = FX_RECTS[f];
    if (!rects) continue;
    base[f] = list.length;
    rects.forEach((r, i) => push(f, i, r));
  }
  base.prim = list.length;
  for (const p of PRIMS) if (FX_RECTS.prim?.[p]) push('prim', p, FX_RECTS.prim[p]);
  return { list, base };
}
const TABLE = build();
export const ELEMENTS = Object.freeze(TABLE.list);

/** The id of an element: el('slash', 3), el('prim', 'shard'). Throws on a typo (a missing element is a broken atlas). */
export function el(family, key) {
  if (family === 'prim') {
    const i = PRIMS.indexOf(key);
    const id = TABLE.base.prim + i;
    if (i < 0 || !ELEMENTS[id] || ELEMENTS[id].key !== key) throw new Error(`fx atlas: no prim '${key}'`);
    return id;
  }
  const b = TABLE.base[family];
  const n = FX_RECTS[family]?.length || 0;
  if (b == null || !(key >= 0 && key < n)) throw new Error(`fx atlas: no ${family}[${key}]`);
  return b + key;
}

/** Packed per-element arrays for the hot loop: UV (u0, v0, u1, v1), PIV (pu, pv), DIR, ASPECT, OBL. */
export function packTables() {
  const n = ELEMENTS.length;
  const UV = new Float32Array(n * 4);
  const PIV = new Float32Array(n * 2);
  const DIR = new Float32Array(n);
  const ASPECT = new Float32Array(n);
  const OBL = new Float32Array(n);
  for (const e of ELEMENTS) {
    UV.set([e.u0, e.v0, e.u1, e.v1], e.id * 4);
    PIV[e.id * 2] = e.pu;
    PIV[e.id * 2 + 1] = e.pv;
    DIR[e.id] = e.dir;
    ASPECT[e.id] = e.aspect;
    OBL[e.id] = e.oblique;
  }
  return { n, UV, PIV, DIR, ASPECT, OBL };
}

/** Width and height (metres) of an element whose LONGER side is `size` metres (keeps the painted aspect). */
export function fitSize(id, size, out) {
  const a = ELEMENTS[id].aspect;
  if (a >= 1) {
    out.w = size;
    out.h = size / a;
  } else {
    out.h = size;
    out.w = size * a;
  }
  return out;
}

/**
 * Recolour ramps by giver (the shader maps the paint's lightness: ink -> mid -> hot). `null` = keep the painted colours.
 * Indra blue/gold, Agni orange/red (the sheets are painted in fire: kept), Varuna teal, Vishasura violet/green.
 */
export const RAMPS = Object.freeze({
  khadga: Object.freeze({ mid: '#ffab2e', hot: '#fffdf2' }), // the bare blade: white-hot with a saturated gold body
  indra: Object.freeze({ mid: '#2f6bff', hot: '#fff1b8' }),
  agni: null,
  varuna: Object.freeze({ mid: '#12a8a4', hot: '#eafffb' }),
  vishasura: Object.freeze({ mid: '#7b36e8', hot: '#d6ff7a' }),
  // utility ramps for the greyscale particle sprites and recoloured hits
  spark: Object.freeze({ mid: '#ff9a12', hot: '#fffbe6' }),
  blood: Object.freeze({ mid: '#d2182c', hot: '#ffd3c8' }),
  steel: Object.freeze({ mid: '#8f9bb3', hot: '#ffffff' }),
  ink: Object.freeze({ mid: '#2a1836', hot: '#5e4474' }),
  inkFloor: Object.freeze({ mid: '#1c0f24', hot: '#3a2348' }),
  smoke: Object.freeze({ mid: '#3b3040', hot: '#7a6a78' }),
  fireCore: Object.freeze({ mid: '#ffb000', hot: '#fffbe0' }),
  dust: Object.freeze({ mid: '#c9a77a', hot: '#f3e2c2' }),
  stone: Object.freeze({ mid: '#8a6a52', hot: '#e0b27a' }),
  ember: Object.freeze({ mid: '#ff5a12', hot: '#ffe27a' }),
  bolt: Object.freeze({ mid: '#4a8cff', hot: '#f4fbff' }),
  water: Object.freeze({ mid: '#18b4b0', hot: '#e8fffb' }),
  venom: Object.freeze({ mid: '#7fd61c', hot: '#eaff9a' }),
  violet: Object.freeze({ mid: '#7a3ad8', hot: '#e2c8ff' }),
  heal: Object.freeze({ mid: '#6fd04a', hot: '#f0ffd0' }),
  red: Object.freeze({ mid: '#e01e32', hot: '#ffd0c0' }),
  slamDust: Object.freeze({ mid: '#d89a52', hot: '#fff0c8' }), // the brute's slam: a burst of warm stone dust
  bronze: Object.freeze({ mid: '#c98a2e', hot: '#ffe6a8' }), // the spearmen's bronze
  flash: Object.freeze({ mid: '#fff3d6', hot: '#ffffff' }), // a kill's white flash
});

/** The giver behind an element (casts and elemental hits). */
export const GIVER_OF = Object.freeze({ lightning: 'indra', fire: 'agni', water: 'varuna', wave: 'varuna', shadow: 'vishasura', venom: 'vishasura' });
