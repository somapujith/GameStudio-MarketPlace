// Eternal Wars (vfx): hand-painted FIRE. ONE shader draws every flame of the game: the braziers, naga lamps and diyas of the rooms
// (arena/common.js createFlames: one draw call per room), Vishasura's violet braziers, the far fires of the backdrop, and Agni's fire in
// combat (painted-fx.js: the burning ground, the fireball's tail) through a per-frame layer (createFlameLayer, one more draw call).
//
// A flame is a screen-facing quad standing on its base. The fragment shader builds a luminous painted mass: an egg drawn up into a point,
// eaten and extended by value noise that SCROLLS UP through it. The big licks use linearly interpolated noise, so the tongues are flat
// painted shapes with angular facets whose silhouette keeps morphing; a faster, finer noise makes the tips flicker; the column sways slowly
// from its base. Colour comes in hard bands (no gradients): a thin deep-hued painted edge, a translucent single-hue body, lighter facets and
// a white-hot heart that swells and shrinks with the flame's breath. Per-instance seed, size, speed, kind and tone, so no two flames are in
// step. The breath is breath() below: the light rig (render/lights.js) uses the same function and seed, so the light a flame throws on the
// room pulses with it.
// Round a flame, from the same instance buffer and draw call (all GPU-driven from the time uniform: no CPU work per frame):
//   halo    a big soft glow shape round the flame (additive through the premultiplied blend: alpha 0), breathing with it;
//   coals   a bed of glowing coals in a brazier's bowl, cracks pulsing (a diya gets a glowing wick tip instead);
//   embers  hot motes that spawn, spiral up, drift, cool from yellow to red and wink out (each looping life randomly shown or skipped);
//   sparks  rare fast streaks flicked out of a big fire;
//   smoke   a translucent curl rising above a brazier, a thin wavy thread above some lamps;
//   pool    a faint warm glow on the floor under a brazier.
// Low tier: one noise octave, fewer embers, no sparks, smoke, coals or pools (each instance carries the lowest tier that draws it).
// Ambient life (MOTION-SPEC 8.1-8.2): a room's flames are DRAWN like a flipbook: each flame redraws at its own 28-42 drawings a second
// (lamps 30-40), so the silhouette steps instead of sliding; a brazier carries a tall translucent heat column; its floor light breathes on
// its own clock, out of step with the flame; embers are sparse and each may drop up to two after-sparks that hang, sink and shrink.
import * as THREE from 'three';

export const FLAME_TYPE = Object.freeze({ flame: 0, pool: 1, ember: 2, spark: 3, smoke: 4, halo: 5, coals: 6 });
/** Draw order inside the one draw call (by type): floor glow, coals, halo, smoke, the flame, then the embers on top. */
const ORDER = [4, 0, 5, 5, 3, 2, 1];
export const FLAME_KIND = Object.freeze({ lamp: 0, brazier: 1, agni: 2 });
export const FLAME_TONE = Object.freeze({ fire: 0, violet: 1, teal: 2, candle: 3 });
export const TIER_INDEX = Object.freeze({ low: 0, medium: 1, high: 2 });
const STRIDE = 12;
/** A flame's height per unit of `size` (the arena's flames.add size: 0.85 = the big brazier, 0.17 = a diya). */
export const FLAME_H = Object.freeze({ lamp: 1.9, brazier: 2.05, agni: 2.0 });
/** How many embers / sparks / smoke curls a brazier carries, and the tier (0 low, 1 medium, 2 high) from which each draws. */
export const BRAZIER_PARTS = Object.freeze({
  embers: Object.freeze([0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2]),
  sparks: Object.freeze([1, 1, 2, 2]),
  smoke: Object.freeze([1, 2]), // the first is the heat column (a broad translucent shimmer), the second a curl of smoke
  after: Object.freeze([1, 1, 2, 2]), // after-sparks dropped by the first embers (ember k drops after-spark k: 1 or 2 per ember)
});

/** A stable 0..1 seed for a flame at (x, z) (the light rig uses the same, so a flame and its light breathe together). Pure. */
export function flameSeed(x, z) {
  let h = Math.imul(Math.round(x * 97) | 0, 73856093) ^ Math.imul(Math.round(z * 89) | 0, 19349663);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The hash of the flame shader (h11), in JS: fract-based, the same on the GPU to well under 1e-3. Pure. */
export function hash11(p) {
  p = (p * 0.1031) % 1;
  if (p < 0) p += 1;
  p *= p + 33.33;
  p *= p + p;
  return p - Math.floor(p);
}
/** Smooth 1D value noise, 0..1 (the shader's n1). Pure. */
export function noise1(x) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash11(i) * (1 - u) + hash11(i + 1) * u;
}
/** The flame clock wraps (the shader keeps its noise coordinates small): both sides use the same wrap. */
export const FLAME_WRAP = 900;
/**
 * A flame's breath, 0..1 (1 = full): a slow swell, a quicker flutter and now and then a short dip when a gust pulls the flame down. The
 * shader computes the same from the same seed, so flicker() below is the light a flame throws. Pure.
 */
export function breath(t, seed = 0) {
  const w = t % FLAME_WRAP;
  const p = seed * 97;
  const swell = noise1(w * 1.3 + p);
  const flutter = noise1(w * 4.1 + p * 1.7);
  const gust = Math.max(0, noise1(w * 0.55 + p * 0.37) - 0.7) * 3.3;
  return Math.max(0, Math.min(1, 0.4 + 0.42 * swell + 0.18 * flutter - gust * 0.35));
}
/** The candle flicker of a light (render/lights.js): 1 - amount * (1 - breath). amount 0 = steady. Pure. */
export function flicker(t, seed = 0, amount = 0.5) {
  if (!(amount > 0)) return 1;
  return 1 - amount * (1 - breath(t, seed));
}

const VERT = /* glsl */ `
attribute vec4 f0; // x, y, z (the flame's base; a pool's floor point), size
attribute vec4 f1; // seed, kind (0 lamp 1 brazier 2 agni), type (FLAME_TYPE), lowest tier
attribute vec4 f2; // tone, screen turn (rad, 0 = tip up), speed, alpha
uniform float uTime;
uniform float uTier;
uniform float uBias;
varying vec2 vQ;
varying vec4 vI; // seed, kind, type, local time
varying vec4 vJ; // tone, alpha, gust / life phase, breath
varying vec3 vWorld;
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float n1(float x) { float i = floor(x); float f = x - i; float u = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), u); }
float breathOf(float w, float seed) {
  float p = seed * 97.0;
  float gust = max(0.0, n1(w * 0.55 + p * 0.37) - 0.7) * 3.3;
  return clamp(0.4 + 0.42 * n1(w * 1.3 + p) + 0.18 * n1(w * 4.1 + p * 1.7) - gust * 0.35, 0.0, 1.0);
}
void main() {
  vec3 base = f0.xyz;
  float size = f0.w;
  float seed = f1.x;
  float kind = f1.y;
  float type = f1.z;
  float speed = f2.z;
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec2 q = position.xy; // -0.5 .. 0.5
  float w = mod(uTime, ${FLAME_WRAP.toFixed(1)});
  // a room's flame and smoke are DRAWN: each holds a drawing for 1 / fps s, its own fps (lamps 30-40, braziers 28-42), never in step
  if ((type < 0.5 || (type > 3.5 && type < 4.5)) && kind < 1.5) {
    float fps = kind < 0.5 ? mix(30.0, 40.0, h11(seed * 91.7)) : mix(28.0, 42.0, h11(seed * 91.7));
    w = (floor(w * fps + seed * 13.0) - seed * 13.0) / fps;
  }
  float tt = w * speed + seed * 61.0;
  float H = size * (kind < 0.5 ? ${FLAME_H.lamp.toFixed(3)} : kind < 1.5 ? ${FLAME_H.brazier.toFixed(3)} : ${FLAME_H.agni.toFixed(3)});
  float br = breathOf(w, seed);
  vec3 p = base;
  float bias = 0.0;
  float alive = step(f1.w, uTier + 0.5);
  float phase = 0.0;
  if (type < 0.5) {
    // FLAME: x in height units across [-asp/2, asp/2], y from -0.16 (the round bottom) to 1.24 (room for a gust and the broken tips)
    float asp = kind < 0.5 ? 0.66 : 1.2;
    vec2 l = vec2(q.x * asp, q.y * 1.4 + 0.54);
    vQ = l;
    l *= H * (0.94 + 0.1 * br);
    float c = cos(f2.y);
    float s = sin(f2.y);
    l = vec2(l.x * c - l.y * s, l.x * s + l.y * c);
    p = base + camR * l.x + camU * l.y;
    bias = H * uBias;
    // the gust: the flame breathes taller and shorter
    phase = 1.0 + 0.07 * sin(tt * 1.7) + 0.05 * sin(tt * 3.13 + 1.3) + 0.03 * sin(tt * 7.9);
  } else if (type < 1.5) {
    // POOL: a disc on the floor
    float R = size * 3.6;
    p = base + vec3(q.x * 2.0 * R, 0.0, q.y * 2.0 * R);
    vQ = q * 2.0;
    // the floor light breathes on its own clock (0.5 .. 1, ~0.4-0.8 s swings), out of step with the flame drawing
    phase = 0.5 + 0.5 * smoothstep(0.15, 0.85, n1(w * 1.6 + seed * 91.0));
  } else if (type < 3.5) {
    // EMBER / SPARK: one looping life; each life is shown or skipped at random, so they come irregularly. An ember instance with
    // f2.y = k > 0 is ember k's AFTER-SPARK: dropped where the ember was at a random moment of its life, it hangs, sinks and shrinks.
    bool spark = type > 2.5;
    float after = spark ? 0.0 : f2.y;
    float k = seed * 37.0;
    float P = spark ? mix(0.45, 0.8, h11(k + 3.0)) : mix(1.3, 2.4, h11(k + 1.0));
    float u = w * speed / P + h11(k + 5.0);
    float life = floor(u);
    phase = u - life;
    alive *= step(h11(life * 13.7 + k), spark ? 0.32 : (kind < 0.5 ? 0.4 : 0.55));
    float r1 = h11(life * 3.1 + k + 7.0);
    float r2 = h11(life * 5.3 + k + 11.0);
    float drop = 0.0;
    float ph = phase;
    if (after > 0.5) {
      drop = 0.18 + 0.32 * h11(life * 7.7 + k + after * 3.0) + (after - 1.0) * 0.25;
      alive *= step(drop, phase) * step(h11(life * 2.9 + k + after), 0.7);
      ph = drop; // where the ember was when it let this one go
    }
    vec3 o;
    vec3 v;
    if (spark) {
      // flicked out of the fire: a fast arc up and to a side, pulled back down
      float a = r1 * 6.2832;
      vec3 d = vec3(cos(a) * 0.8, 2.4 + r2 * 1.6, sin(a) * 0.8) * H * 1.4;
      float tl = phase * P;
      o = d * tl + vec3(0.0, H * (0.3 - 2.8 * tl * tl), 0.0);
      v = d + vec3(0.0, -5.6 * H * tl, 0.0);
    } else {
      // an ember: a slowing rise, spiralling round the column, drifting off with the draught
      float rise = 1.0 - pow(1.0 - ph, 1.7);
      float a = r1 * 6.2832 + ph * (2.0 + r2 * 3.0) * (r2 > 0.5 ? 1.0 : -1.0);
      float rad = H * (0.06 + 0.26 * ph) * (0.6 + 0.8 * r2);
      o = vec3(cos(a) * rad + ph * H * 0.18 * (r1 - 0.35), H * (0.25 + 1.6 * rise * (0.75 + 0.5 * r1)), sin(a) * rad);
      v = vec3(-sin(a) * 0.6, 1.0, cos(a) * 0.6);
      if (after > 0.5) {
        // hanging: drifts a hand's width, sinks a little, shrinks to nothing
        float ha = (phase - drop) / max(0.05, 1.0 - drop);
        o += vec3((r2 - 0.5) * 0.12, -0.12 * ha, (r1 - 0.5) * 0.12) * H * ha;
        v = vec3(0.0, 1.0, 0.0);
        phase = mix(0.45, 1.0, ha); // cools as it hangs
      }
    }
    // a screen-facing mote (an ember) or a streak along its screen velocity (a spark)
    float es = max(kind < 0.5 ? 0.02 : 0.034, size * 0.045) * (1.0 - 0.5 * phase) * (0.75 + 0.5 * r2) * (after > 0.5 ? 0.6 : 1.0);
    vec2 sv = vec2(dot(v, camR), dot(v, camU));
    vec2 dir = length(sv) > 1e-4 ? normalize(sv) : vec2(0.0, 1.0);
    vec2 side = vec2(-dir.y, dir.x);
    float len = spark ? es * 5.0 : es;
    float wid = spark ? es * 0.55 : es;
    vec2 l = dir * q.y * 2.0 * len + side * q.x * 2.0 * wid;
    p = base + o + camR * l.x + camU * l.y;
    vQ = q * 2.0;
    bias = H * 0.4;
  } else if (type < 4.5) {
    // SMOKE: a tall quad above the flame (a lamp's thread is narrow); f2.y = 1 makes a brazier's broad HEAT COLUMN
    float column = step(0.5, f2.y);
    float Wd = H * (kind < 0.5 ? 0.5 : mix(0.7, 1.15, column));
    float Hs = H * (kind < 0.5 ? 2.6 : mix(2.2, 3.1, column));
    vec2 l = vec2(q.x * Wd, (q.y + 0.5) * Hs + H * (kind < 0.5 ? 0.85 : mix(0.6, 0.42, column)));
    p = base + camR * l.x + camU * l.y;
    vQ = vec2(q.x * Wd / Hs, q.y + 0.5);
    phase = column;
    bias = -H * 0.05;
  } else if (type < 5.5) {
    // HALO: a big soft glow shape round the flame's heart
    float R = H * (kind < 0.5 ? 1.45 : 1.3);
    vec2 l = q * 2.0 * R;
    p = base + camU * H * 0.4 + camR * l.x + camU * l.y;
    vQ = q * 2.0;
    // pulled toward the camera by as much as it dips under the floor (a blast's glow low on the ground): the floor never cuts it, while a
    // raised brazier's glow keeps its depth and does not wash over a character in front of it
    bias = H * 0.2 + max(0.0, R - base.y - H * 0.4) * 2.2;
  } else {
    // COALS: a disc lying in the brazier's bowl, a little under the flame's base
    float R = H * 0.33;
    p = base + vec3(q.x * 2.0 * R, -H * 0.03, q.y * 2.0 * R);
    vQ = q * 2.0;
    bias = H * 0.05;
  }
  vI = vec4(seed, kind, type, tt);
  vJ = vec4(f2.x, f2.w, phase, br);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.z += bias;
  vWorld = p;
  gl_Position = projectionMatrix * mv;
  if (alive < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // collapsed off screen: not drawn on this tier / in this life
}`;

const FRAG = /* glsl */ `
uniform float uTier;
uniform float uExposure;
uniform vec3 uFogColor;
uniform vec4 uFog;
uniform vec3 uPal[20]; // per tone: painted edge, body, mid, light, heart
uniform vec3 uCoal;
varying vec2 vQ;
varying vec4 vI;
varying vec4 vJ;
varying vec3 vWorld;
float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// smooth value noise, and a LINEAR one (its contours run in straight facets: the flat painted tongues)
float vn(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), u.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float vl(vec2 p) {
  vec2 i = floor(p);
  vec2 u = fract(p);
  return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), u.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 pal(float tone, int k) { return uPal[int(tone + 0.5) * 5 + k]; }
float edge(float g, float th, float fw) { return smoothstep(th - fw, th + fw, g); }
void main() {
  float seed = vI.x;
  float kind = vI.y;
  float type = vI.z;
  float t = vI.w;
  float tone = vJ.x;
  float br = vJ.w;
  vec3 col;
  float a;
  float add = 0.0; // 1 = additive (alpha 0 through the premultiplied blend)
  if (type < 0.5) {
    // ------------------------------------------------ the flame
    vec2 p = vQ;
    float calm = kind < 0.5 ? 1.0 : 0.0;
    float hot = kind > 1.5 ? 1.0 : 0.0;
    float gust = vJ.z;
    float rise = mix(2.3 + hot * 0.3, 1.25, calm);
    // the big licks (faceted, tall narrow cells: vertical tongues), and a finer, faster noise that flickers the tips
    vec2 np = vec2(p.x * mix(5.2, 2.6, calm), p.y * mix(1.9, 1.5, calm) - t * rise);
    float n1 = vl(np + seed * 19.0);
    float n2 = uTier > 0.5 ? vn(vec2(p.x * 9.0 + seed * 7.0, p.y * 4.6 - t * rise * 2.4)) : 0.5;
    float y = p.y / gust;
    float up = smoothstep(0.05, 0.85, y);
    float n = mix(n1, n2, 0.2 + 0.32 * up);
    // the column bends: a slow sway from the base, the big lick near the top
    float sway = (vn(vec2(t * 0.55, seed * 13.0)) - 0.5) * mix(0.38, 0.16, calm);
    float x = p.x - sway * y * y - (n1 - 0.5) * mix(0.14, 0.05, calm) * y;
    // the body: an egg, round below its heart, drawn up into a point
    float heart = mix(0.2, 0.2, calm);
    float wy = mix(0.27, 0.2, calm) * (1.0 - 0.5 * smoothstep(heart, 1.05, y));
    float ry = y < heart ? heart + 0.05 : 1.0 - heart;
    float e = length(vec2(x / wy, (y - heart) / ry));
    float g = 1.0 - e;
    // the tongues: 2-3 licks across the top that wander, merge and split (their phase drifts with the noise)
    float tph = (vn(vec2(t * 0.95, seed * 3.0)) - 0.5) * 6.0 + n1 * 2.6;
    float tongue = 0.5 + 0.5 * cos(x * 24.0 + tph);
    g -= up * up * (1.0 - tongue) * 0.72 * (1.0 - calm);
    // licks: the rising noise eats and extends the outline, most near the top -> tongues that split, morph and break off
    g += (n - 0.5) * mix(1.12 + hot * 0.1, 0.46, calm) * (0.25 + 1.15 * up);
    g -= up * mix(0.04, 0.0, calm);
    float fw = max(fwidth(g), 1e-4);
    float low = 1.0 - up;
    float bEdge = edge(g, -fw * mix(1.5, 1.0, calm), fw * 0.6);
    float bBody = edge(g, 0.0, fw * 0.6);
    float bMid = edge(g + low * 0.04, 0.17, fw * 0.6);
    float bLight = edge(g + low * 0.08 - up * 0.06, 0.36 + (1.0 - br) * 0.06, fw * 0.6);
    float bHeart = edge(g + low * 0.1 - up * 0.3, 0.56 + (1.0 - br) * 0.14 - hot * 0.05, fw * 0.6);
    col = pal(tone, 0);
    col = mix(col, pal(tone, 1), bBody);
    col = mix(col, pal(tone, 2), bMid);
    col = mix(col, pal(tone, 3), bLight);
    col = mix(col, pal(tone, 4), bHeart);
    // a translucent body: the edge and the outer body let the room through a little, the heart is solid
    a = bEdge * mix(0.9, 0.8, bBody);
    a = mix(a, 0.9, bMid);
    a = mix(a, 1.0, bLight);
    if (uTier > 0.5) {
      // facets: a lighter plane across the body where the big noise turns (the flat painted strokes), and hot flecks riding up
      float facet = step(0.62, vl(vec2(x * 4.5 + seed * 5.0, y * 2.6 - t * rise * 1.2))) * bBody * (1.0 - bLight);
      col = mix(col, pal(tone, 3), facet * 0.45 * (1.0 - calm));
      float fleck = step(0.91, vn(vec2(x * 21.0 + seed * 3.0, y * 13.0 - t * 4.2)));
      col = mix(col, pal(tone, 4), fleck * bBody * (1.0 - bLight) * (1.0 - calm) * 0.8);
    }
    if (calm > 0.5) {
      // a diya: the dark wick standing in the bottom of the flame, its tip glowing
      float wick = (1.0 - smoothstep(0.014, 0.03, abs(x))) * (1.0 - smoothstep(0.03, 0.1, y)) * step(-0.1, y);
      col = mix(col, vec3(0.05, 0.02, 0.01), wick * 0.85);
      float tip = 1.0 - smoothstep(0.012, 0.035, length(vec2(x, y - 0.09)));
      col = mix(col, vec3(1.0, 0.55, 0.15), tip);
      a = max(a, max(wick * 0.9, tip));
    }
  } else if (type < 1.5) {
    // ------------------------------------------------ the warm pool on the floor
    float r = length(vQ);
    float glow = pow(max(0.0, 1.0 - r), 2.0) * 0.22 * vJ.z;
    col = pal(tone, 2) * glow;
    a = glow;
    add = 1.0;
  } else if (type < 3.5) {
    // ------------------------------------------------ an ember (a hot round mote) or a spark (a white-hot streak)
    float ph = vJ.z;
    float d = length(vQ);
    a = 1.0 - smoothstep(0.6, 0.95, d);
    float cool = smoothstep(0.35, 1.0, ph);
    col = mix(mix(pal(tone, 4), pal(tone, 3), smoothstep(0.0, 0.4, ph)), pal(tone, 1), cool);
    col = mix(col, pal(tone, 4), (1.0 - smoothstep(0.0, 0.45, d)) * (1.0 - cool * 0.7)); // the hot centre
    // twinkle, then wink out
    float tw = 0.7 + 0.3 * sin(t * 29.0 + seed * 80.0);
    a *= (1.0 - smoothstep(0.84, 1.0, ph)) * tw;
    if (type > 2.5) a *= 1.0 - smoothstep(0.5, 1.0, ph);
  } else if (type < 4.5) {
    // ------------------------------------------------ smoke: a translucent curl above a brazier, a thin wavy thread above a lamp
    vec2 p = vQ; // x in height units, y 0..1
    float s1 = seed * 31.0;
    float thin = kind < 0.5 ? 1.0 : 0.0;
    float cx = sin(p.y * mix(7.0, 11.0, thin) - t * 1.25 + s1) * mix(0.06, 0.035, thin) * (0.3 + p.y)
             + sin(p.y * 15.0 - t * 2.1 + s1 * 1.7) * 0.022 * p.y + (vn(vec2(t * 0.25, s1)) - 0.5) * 0.12 * p.y;
    float wd = mix(0.014 + 0.055 * p.y, 0.006 + 0.008 * p.y, thin);
    float dd = abs(p.x - cx);
    float bk = vn(vec2(p.y * 5.5 - t * 1.4, s1));
    float fw = max(fwidth(dd), 1e-4);
    float body = 1.0 - smoothstep(wd - fw, wd + fw, dd + (0.42 - bk) * mix(0.05, 0.012, thin));
    a = body * smoothstep(0.0, 0.1, p.y) * (1.0 - smoothstep(0.45, 1.0, p.y)) * mix(0.26, 0.5, thin);
    col = mix(mix(pal(tone, 2), vec3(0.32, 0.27, 0.33), 0.72), vec3(0.92, 0.9, 0.95), thin);
    if (vJ.z > 0.5) {
      // the HEAT COLUMN: a broad translucent shimmer of hot air and soot standing over a brazier, wavering, in two flat bands
      float hx = sin(p.y * 4.2 - t * 1.1 + s1) * 0.035 * p.y + (vn(vec2(t * 0.2, s1)) - 0.5) * 0.08 * p.y;
      float hw = 0.07 + 0.09 * p.y + (vn(vec2(p.y * 3.0 - t * 0.9, s1 * 1.3)) - 0.5) * 0.05;
      float hd = abs(p.x - hx);
      float hf = max(fwidth(hd), 1e-4);
      float outer = 1.0 - smoothstep(hw - hf, hw + hf, hd);
      float inner = 1.0 - smoothstep(hw * 0.5 - hf, hw * 0.5 + hf, hd + (0.5 - bk) * 0.03);
      a = (outer * 0.13 + inner * 0.08) * smoothstep(0.0, 0.12, p.y) * (1.0 - smoothstep(0.55, 1.0, p.y));
      col = mix(pal(tone, 0) * 0.75, mix(pal(tone, 0), pal(tone, 1), 0.4), inner);
    }
  } else if (type < 5.5) {
    // ------------------------------------------------ the halo: a broad soft glow shape (slightly faceted), breathing with the flame
    // painted in BANDS (three flat soft-edged rings, faceted like the flame), all breathing with it: the rings swell and brighten together
    float r = length(vQ) / (0.9 + 0.12 * br);
    float ang = atan(vQ.y, vQ.x);
    float rp = r * (1.0 + 0.045 * cos(6.0 * ang + seed * 6.28) + 0.03 * cos(9.0 * ang - seed * 3.1));
    float hf = max(fwidth(rp), 1e-3) * 1.2;
    float b1 = 1.0 - smoothstep(0.9 - hf, 0.9 + hf, rp);
    float b2 = 1.0 - smoothstep(0.58 - hf, 0.58 + hf, rp);
    float b3 = 1.0 - smoothstep(0.3 - hf, 0.3 + hf, rp);
    float glow = (b1 * 0.045 + b2 * 0.06 + b3 * 0.1) * (0.45 + 0.75 * br) * (kind < 0.5 ? 0.85 : 1.0);
    // warm painted rings in the flame's body hue (added yellow turns olive over the violet stone), the inner ring a little lighter
    col = mix(pal(tone, 1), pal(tone, 2), b3 * 0.55) * glow;
    a = glow;
    add = 1.0;
  } else {
    // ------------------------------------------------ the coal bed: dark lumps, hot cracks between them, pulsing with the breath
    vec2 p = vQ;
    float r = length(p);
    float lump = vn(p * 4.2 + seed * 11.0) * 0.65 + vn(p * 9.0 - seed * 7.0) * 0.35;
    float crack = 1.0 - smoothstep(0.035, 0.075, abs(lump - 0.5));
    float heat = clamp((1.0 - r) * 0.9 + (vn(p * 3.0 + vec2(t * 0.15, -t * 0.1)) - 0.5) * 0.5, 0.0, 1.0) * (0.75 + 0.35 * br);
    col = mix(uCoal, pal(tone, 1) * 0.55, smoothstep(0.35, 0.8, heat) * step(lump, 0.5));
    col = mix(col, pal(tone, 3), crack * smoothstep(0.2, 0.6, heat));
    col = mix(col, pal(tone, 4), crack * smoothstep(0.65, 0.95, heat));
    a = 1.0 - smoothstep(0.86, 1.0, r + (lump - 0.5) * 0.18);
  }
  a *= vJ.y;
  if (a < 0.003) discard;
  float fogD = smoothstep(uFog.z, uFog.w, length(cameraPosition - vWorld));
  col = mix(col, uFogColor, fogD * 0.8) * uExposure;
  gl_FragColor = add > 0.5 ? vec4(col * vJ.y, 0.0) : vec4(col * a, a); // additive glows scale by the instance alpha too
  #include <colorspace_fragment>
}`;

/** The colour bands per tone: painted edge, body, mid, light, white-hot heart (sRGB hex; three converts to linear). */
export const FLAME_PALETTE = Object.freeze({
  fire: Object.freeze(['#8f1d07', '#ff5f0f', '#ff9420', '#ffd04a', '#fffbe6']), // warm gold-orange braziers, Agni
  violet: Object.freeze(['#3a0f72', '#8a3cf2', '#b46cff', '#e2bcff', '#fdf6ff']), // Vishasura's braziers
  teal: Object.freeze(['#06505a', '#13b3ad', '#38e0cc', '#a8fff0', '#f4fffd']), // the naga lamps (they echo the teal crystals)
  candle: Object.freeze(['#8f3a08', '#ff9618', '#ffc338', '#ffe784', '#fffdf2']), // the diyas
});
const TONE_LIST = ['fire', 'violet', 'teal', 'candle'];
export const toneOf = (name) => (typeof name === 'number' ? name : Math.max(0, TONE_LIST.indexOf(name || 'fire')));

/**
 * The flame material. `shared` (optional): the world's shared uniforms (materials.shared: uTime, uExposure, uFog, uFogColor) so the
 * flames follow the room's clock, fog and fades; without it the material has its own (set uniforms.uTime yourself).
 */
export function createFlameMaterial(shared = null) {
  const palette = [];
  for (const k of TONE_LIST) for (const hex of FLAME_PALETTE[k]) palette.push(new THREE.Color(hex));
  const u = {
    uTime: shared?.uTime || { value: 0 },
    uExposure: shared?.uExposure || { value: 1 },
    uFogColor: shared?.uFogColor || { value: new THREE.Color('#000000') },
    uFog: shared?.uFog || { value: new THREE.Vector4(0, 1, 1e4, 2e4) },
    uTier: { value: 1 },
    uBias: { value: 0.0 },
    uPal: { value: palette },
    uCoal: { value: new THREE.Color('#1e0806') },
  };
  return new THREE.ShaderMaterial({
    name: 'ew-fire',
    uniforms: u,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    fog: false,
  });
}

function makeGeometry(cap) {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  const arr = new Float32Array(Math.max(1, cap) * STRIDE);
  const ib = new THREE.InstancedInterleavedBuffer(arr, STRIDE, 1);
  for (let k = 0; k < 3; k++) geo.setAttribute(`f${k}`, new THREE.InterleavedBufferAttribute(ib, 4, k * 4));
  geo.instanceCount = 0;
  return { geo, arr, ib };
}

/** Write one instance at slot n of a packed array; returns n + 1. Pure. */
export function writeInstance(arr, n, x, y, z, size, seed, kind, type, tierMin, tone, rot, speed, alpha) {
  const o = n * STRIDE;
  arr[o] = x;
  arr[o + 1] = y;
  arr[o + 2] = z;
  arr[o + 3] = size;
  arr[o + 4] = seed;
  arr[o + 5] = kind;
  arr[o + 6] = type;
  arr[o + 7] = tierMin;
  arr[o + 8] = tone;
  arr[o + 9] = rot;
  arr[o + 10] = speed;
  arr[o + 11] = alpha;
  return n + 1;
}

const kindOf = (f) => (f.kind != null ? (typeof f.kind === 'number' ? f.kind : FLAME_KIND[f.kind] ?? 1) : f.s >= 0.45 ? FLAME_KIND.brazier : FLAME_KIND.lamp);
const TYPE_NAMES = Object.keys(FLAME_TYPE);

/**
 * The instances of a room's flames, in draw order (pools, coals, halos, smoke, flames, then embers and sparks on top). Pure.
 * list: [{ x, y, z, s, kind?, tone?, floor? (y of the floor under it: draws the warm pool), embers?, coals?, seed? }]
 * -> { arr, count, counts (per type) }.
 */
export function flameInstances(list) {
  const rows = [];
  const counts = { flame: 0, pool: 0, ember: 0, spark: 0, smoke: 0, halo: 0, coals: 0 };
  const push = (type, f, seed, kind, tierMin, speed = 1) => {
    rows.push([ORDER[type], rows.length, f.x, type === FLAME_TYPE.pool ? f.floor + 0.03 : f.y, f.z, f.s, seed % 1, kind, type, tierMin, toneOf(f.tone), 0, speed, 1]);
    counts[TYPE_NAMES[type]]++;
  };
  for (const f of list) {
    const seed = f.seed ?? flameSeed(f.x, f.z);
    const kind = kindOf(f);
    const lamp = kind === FLAME_KIND.lamp;
    push(FLAME_TYPE.flame, f, seed, kind, 0, (lamp ? 0.85 : 1) * (0.88 + seed * 0.3));
    const rot = (n) => (rows[rows.length - 1][11] = n);
    push(FLAME_TYPE.halo, f, seed, kind, lamp ? 1 : 0);
    if (!lamp) {
      if (f.floor != null) push(FLAME_TYPE.pool, f, seed, kind, 1);
      if (f.coals !== false) push(FLAME_TYPE.coals, f, seed, kind, 1);
      if (f.s >= 0.45) {
        BRAZIER_PARTS.smoke.forEach((tier, k) => {
          push(FLAME_TYPE.smoke, f, seed + k * 0.37, kind, tier, 0.8 + k * 0.25);
          if (k === 0) rot(1); // the heat column
        });
      }
    } else if (seed < 0.34) push(FLAME_TYPE.smoke, f, seed * 3.1, kind, 1, 0.9); // a thin wavy thread over a third of the lamps (medium up)
    if (f.embers === false) continue;
    if (lamp) push(FLAME_TYPE.ember, f, seed * 7.31, kind, 2);
    else {
      BRAZIER_PARTS.embers.forEach((tier, k) => push(FLAME_TYPE.ember, f, seed * 13.7 + k * 0.0731, kind, tier));
      // the after-sparks share their ember's seed (so its path), f2.y = 1 or 2 picks which drop
      BRAZIER_PARTS.after.forEach((tier, k) => {
        push(FLAME_TYPE.ember, f, seed * 13.7 + (k >> 1) * 0.0731, kind, tier);
        rot(1 + (k & 1));
      });
      BRAZIER_PARTS.sparks.forEach((tier, k) => push(FLAME_TYPE.spark, f, seed * 3.3 + k * 0.211, kind, tier));
    }
  }
  rows.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const arr = new Float32Array(Math.max(1, rows.length) * STRIDE);
  rows.forEach((v, n) => writeInstance(arr, n, v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9], v[10], v[11], v[12], v[13]));
  return { arr, count: rows.length, counts };
}

/**
 * The flames of a room as ONE mesh (one draw call): list as flameInstances. opts: { shared (materials.shared), tier: () => 'low'|'medium'|'high' }.
 * The mesh owns its geometry and material (both freed when the geometry is disposed, as the arena's disposeGroup does).
 */
export function buildFlameField(list, { shared = null, tier = () => 'medium', name = 'flames' } = {}) {
  if (!list.length) return null;
  const { arr, count } = flameInstances(list);
  const { geo, ib } = makeGeometry(count);
  ib.array.set(arr);
  ib.needsUpdate = true;
  geo.instanceCount = count;
  const material = createFlameMaterial(shared);
  geo.addEventListener('dispose', () => material.dispose());
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.name = name;
  mesh.userData.dynamic = true; // they move: never projected into a painted plate
  mesh.userData.flames = list.map((f) => [f.x, f.y, f.z, f.s]);
  mesh.onBeforeRender = () => {
    material.uniforms.uTier.value = TIER_INDEX[tier()] ?? 1;
  };
  return mesh;
}

/**
 * A per-frame flame layer (the combat effects: Agni's burning ground, the fireball): begin(), flame(...) / halo(...) / embers(...) for
 * this frame, end(). createFlameLayer({ cap, tier }) -> { mesh, begin, flame, halo, embers, end, setTime(t), count, dispose }.
 */
export function createFlameLayer({ cap = 64, tier = () => 'medium', shared = null } = {}) {
  const { geo, arr, ib } = makeGeometry(cap);
  ib.setUsage(THREE.DynamicDrawUsage);
  const material = createFlameMaterial(shared);
  material.uniforms.uBias.value = 0.3;
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.name = 'ew-fire-fx';
  mesh.visible = false;
  let n = 0;
  let warm = 0;
  return {
    mesh,
    material,
    setTime(t) {
      material.uniforms.uTime.value = t;
    },
    begin() {
      n = 0;
    },
    /** One flame this frame: base (x, y, z), size (height ~2 x size), seed, kind, screen turn (0 = tip up), speed, alpha, tone. */
    flame(x, y, z, size, seed = 0, kind = FLAME_KIND.agni, rot = 0, speed = 1, alpha = 1, tone = 0) {
      if (n >= cap) return -1;
      n = writeInstance(arr, n, x, y, z, size, seed, kind, FLAME_TYPE.flame, 0, tone, rot, speed, alpha);
      return n - 1;
    },
    /** The soft glow round a flame (add it before the flame). */
    halo(x, y, z, size, seed = 0, kind = FLAME_KIND.agni, alpha = 1, tone = 0) {
      if (n >= cap) return -1;
      n = writeInstance(arr, n, x, y, z, size, seed, kind, FLAME_TYPE.halo, 0, tone, 0, 1, alpha);
      return n - 1;
    },
    /** `k` looping embers and `sparks` sparks round a flame (GPU-driven: they follow the instance wherever it is drawn). */
    embers(x, y, z, size, seed = 0, k = 4, sparks = 1, kind = FLAME_KIND.agni, tone = 0) {
      for (let i = 0; i < k && n < cap; i++) n = writeInstance(arr, n, x, y, z, size, (seed * 13.7 + i * 0.0731) % 1, kind, FLAME_TYPE.ember, i < 2 ? 0 : 1, tone, 0, 1.2, 1);
      for (let i = 0; i < sparks && n < cap; i++) n = writeInstance(arr, n, x, y, z, size, (seed * 3.3 + i * 0.211) % 1, kind, FLAME_TYPE.spark, 1, tone, 0, 1, 1);
    },
    end() {
      material.uniforms.uTier.value = TIER_INDEX[tier()] ?? 1;
      geo.instanceCount = n;
      // drawn empty for the first frames: the program compiles at load, not on the first fire
      mesh.visible = n > 0 || warm < 12;
      warm++;
      if (n) {
        ib.clearUpdateRanges();
        ib.addUpdateRange(0, n * STRIDE);
        ib.needsUpdate = true;
      }
    },
    count: () => n,
    dispose() {
      mesh.removeFromParent();
      geo.dispose();
      material.dispose();
    },
  };
}
