// Ambient life behind the Eternal Wars menus (UI motion): embers, ash, dust, giver-coloured sparks and faint drifting souls on ONE
// canvas (kit/Ambient.jsx draws it). This file is the pure part: presets, spawning and stepping (kit/kit.test.js).
// Painted, not glowing: every particle is a flat shape with hard edges (no blur, no additive light), in the realm's palette.
// Units: px of the canvas (CSS px), seconds. Counts scale with the graphics tier; reduced motion shows none.
import { rand32 } from './ink.js';

/** Particle kinds: how they are born, move and look. */
export const KINDS = Object.freeze({
  // hot motes rising from below, swaying, cooling gold -> vermilion -> maroon, winking out
  ember: { life: [2.2, 4.2], size: [1.6, 3.4], vy: [-70, -30], vx: [-10, 10], sway: [10, 28], from: 'bottom' },
  // grey-violet flakes falling and tumbling
  ash: { life: [5, 9], size: [2.2, 4.6], vy: [12, 30], vx: [-14, 8], sway: [8, 20], from: 'top' },
  // dust specks hanging in the light, barely moving
  mote: { life: [4, 8], size: [1, 2.2], vy: [-8, 4], vx: [-6, 6], sway: [3, 8], from: 'any' },
  // a giver's sparks: quick, jittery, short-lived, in the giver's colour
  spark: { life: [0.5, 1.2], size: [1.4, 2.6], vy: [-60, -10], vx: [-40, 40], sway: [0, 4], from: 'any' },
  // bubbles (Varuna): rise straight, wobble
  bubble: { life: [2.5, 4.5], size: [2.4, 5], vy: [-46, -20], vx: [-4, 4], sway: [4, 10], from: 'bottom' },
  // smoke curls (Vishasura): slow, large, very faint
  curl: { life: [3.5, 6], size: [10, 22], vy: [-22, -8], vx: [-8, 8], sway: [10, 24], from: 'bottom' },
  // a departed soul: a pale hooded wisp drifting across far behind the panels, bobbing, fading in and out
  soul: { life: [9, 15], size: [46, 80], vy: [-5, 2], vx: [10, 22], sway: [6, 14], from: 'side' },
});

/** Colours per kind / tone (hard flat paint). */
export const TONES = Object.freeze({
  fire: ['#fff1c4', '#ffc65a', '#f08a2c', '#c8432a', '#6e1a22'],
  gold: ['#fff3cf', '#f3d48a', '#d6a54e', '#9e6d2e', '#5c3b17'],
  lightning: ['#ffffff', '#e4f2ff', '#a9d2ff', '#6b9cf0', '#3b4fa8'],
  water: ['#e9fffb', '#9ef0e2', '#2ed3c2', '#1b8f9a', '#0f4b5e'],
  venom: ['#f2dcff', '#cf9bff', '#a64dff', '#6b2aa8', '#341257'],
  moon: ['#ffffff', '#e8eeff', '#cfe3ff', '#8fa2d6', '#4a557f'],
  ash: ['#d9d0de', '#a99fb4', '#7a7088', '#4d455a', '#2a2433'],
  soul: ['#eef0ff', '#c9cdf4', '#9aa3e0', '#6a6fb0', '#3b3a6e'],
});

/** Screen presets: [kind, count, tone, size scale = 1]. Giver tones replace `tone` (the offer / dialogue of a giver). */
export const PRESETS = Object.freeze({
  title: [
    ['ember', 30, 'fire'],
    ['ash', 8, 'ash'],
    ['soul', 3, 'soul'],
  ],
  dialogue: [
    ['spark', 12, 'tone', 1.8], // the speaker's own particles: GIVER_TONE[giver].spark in its tone, big enough to read by the portrait
    ['mote', 8, 'tone', 2.2],
    ['ember', 5, 'fire'],
    ['soul', 3, 'soul'],
  ],
  offer: [
    ['spark', 14, 'tone'],
    ['mote', 12, 'tone'],
    ['soul', 1, 'soul'],
  ],
  dead: [
    ['ash', 22, 'ash'],
    ['ember', 6, 'fire'],
    ['soul', 4, 'soul'],
  ],
  end: [
    ['mote', 18, 'gold'],
    ['ember', 8, 'fire'],
    ['soul', 2, 'soul'],
  ],
  menu: [
    ['mote', 12, 'gold'],
    ['ember', 6, 'fire'],
  ],
});

/** A giver's particle tone and the kind of its sparks. */
export const GIVER_TONE = Object.freeze({
  indra: { tone: 'lightning', spark: 'spark' },
  agni: { tone: 'fire', spark: 'ember' },
  varuna: { tone: 'water', spark: 'bubble' },
  vishasura: { tone: 'venom', spark: 'curl' },
  mayasura: { tone: 'gold', spark: 'ember' },
  soma: { tone: 'moon', spark: 'mote' },
  yama: { tone: 'fire', spark: 'ember' },
  chitragupta: { tone: 'gold', spark: 'mote' },
  prince: { tone: 'fire', spark: 'ember' },
});

export const TIER_SCALE = Object.freeze({ low: 0.5, medium: 1, high: 1.3 });

/** The particle groups of a screen: [{ kind, n, tone, scale }], counts scaled by tier (at least 1 of a kind that has any). */
export function groupsFor(preset, { tier = 'medium', giver = null, reduced = false } = {}) {
  if (reduced) return [];
  const list = PRESETS[preset] || PRESETS.menu;
  const g = giver ? GIVER_TONE[giver] : null;
  const scale = TIER_SCALE[tier] ?? 1;
  return list.map(([kind, n, tone, size]) => {
    const t = tone === 'tone' ? g?.tone || 'gold' : tone;
    const k = kind === 'spark' && g ? g.spark : kind;
    return { kind: k, n: n > 0 ? Math.max(1, Math.round(n * (kind === 'soul' ? Math.min(1, scale) : scale))) : 0, tone: t, scale: size ?? 1 };
  });
}

const lerp = (a, b, t) => a + (b - a) * t;
const pick = (r, [a, b]) => lerp(a, b, r());

/** A new particle of `kind` in a w x h field; `fresh` starts it part-way through its life (so the screen opens already alive); `scale` sizes it. */
export function spawn(kind, tone, w, h, r, fresh = false, scale = 1) {
  const K = KINDS[kind] || KINDS.mote;
  const life = pick(r, K.life);
  const p = {
    kind,
    tone,
    life,
    age: fresh ? r() * life : 0,
    size: pick(r, K.size) * scale,
    scale,
    vx: pick(r, K.vx),
    vy: pick(r, K.vy),
    sway: pick(r, K.sway),
    phase: r() * Math.PI * 2,
    spin: (r() - 0.5) * 4,
    x: r() * w,
    y: r() * h,
    dir: 1,
  };
  if (K.from === 'bottom') p.y = fresh ? r() * h : h + 10 + r() * 30;
  else if (K.from === 'top') p.y = fresh ? r() * h : -10 - r() * 30;
  else if (K.from === 'side') {
    p.dir = r() < 0.5 ? 1 : -1;
    p.vx *= p.dir;
    p.x = fresh ? r() * w : p.dir > 0 ? -p.size * 2 : w + p.size * 2;
    p.y = h * (0.18 + r() * 0.55);
  }
  return p;
}

/** Advance a particle by dt seconds; returns false when it is gone (respawn it). */
export function step(p, dt, w, h) {
  p.age += dt;
  if (p.age >= p.life) return false;
  const t = p.age;
  p.x += (p.vx + Math.cos(t * 1.7 + p.phase) * p.sway) * dt;
  p.y += p.vy * dt;
  if (p.kind === 'spark') {
    // jitter: sparks zig-zag
    p.x += Math.sin(t * 31 + p.phase) * 0.6;
  }
  const m = p.kind === 'soul' ? p.size * 3 : 40;
  return p.x > -m && p.x < w + m && p.y > -m && p.y < h + m;
}

/** 0..1 visibility over a life: quick in, long hold, out. Souls breathe in and out slowly. */
export function fadeOf(p) {
  const u = p.age / p.life;
  if (p.kind === 'soul') return Math.min(1, u / 0.25, (1 - u) / 0.3) * (0.75 + 0.25 * Math.sin(p.age * 1.3 + p.phase));
  if (p.kind === 'ember' || p.kind === 'spark') return Math.min(1, u / 0.08, (1 - u) / 0.35);
  return Math.min(1, u / 0.2, (1 - u) / 0.3);
}

/** A field: the particles of the groups, half of them born part-way through their life. */
export function createField(groups, w, h, seed = 7) {
  const r = rand32(seed);
  const parts = [];
  for (const g of groups) for (let i = 0; i < g.n; i++) parts.push(spawn(g.kind, g.tone, w, h, r, true, g.scale ?? 1));
  return { parts, r, w, h };
}

export function stepField(f, dt) {
  const { parts, r, w, h } = f;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!step(p, dt, w, h)) parts[i] = spawn(p.kind, p.tone, w, h, r, false, p.scale);
  }
}
