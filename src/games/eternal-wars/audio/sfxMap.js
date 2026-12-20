// Eternal Wars audio (AUDIO agent): which sound each game event makes. cueFor(type, data, env) -> a cue or null:
//   { cue: the synth recipe (synth.js CUES), key: the throttle key, priority 1..6, gain, pan -0.6..0.6, bus: 'sfx'|'ui', args }
// PURE: unit-tested in sfxMap.test.js. env = { px, pz } (the player's position, for pan and distance) and { hpFrac } (0..1).
import { distanceGain, panFor } from './mixer.js';

/** Rate limits per throttle key: at most `burst` sounds per `window` seconds (createThrottle rules). */
export const THROTTLE = Object.freeze({
  swing: { window: 0.05, burst: 2 },
  hit: { window: 0.06, burst: 3 },
  hitPlayer: { window: 0.1, burst: 1 },
  clang: { window: 0.06, burst: 2 },
  kill: { window: 0.08, burst: 3 },
  dash: { window: 0.08, burst: 1 },
  cast: { window: 0.06, burst: 2 },
  special: { window: 0.15, burst: 1 },
  hurt: { window: 0.2, burst: 1 },
  telegraph: { window: 0.1, burst: 1 },
  spawn: { window: 0.15, burst: 2 },
  heal: { window: 0.15, burst: 1 },
  'ui:hover': { window: 0.045, burst: 1 },
  'ui:click': { window: 0.05, burst: 1 },
  'ui:open': { window: 0.08, burst: 1 },
  'ui:confirm': { window: 0.06, burst: 1 },
  'ui:back': { window: 0.06, burst: 1 },
  'ui:close': { window: 0.08, burst: 1 },
  'ui:tick': { window: 0.035, burst: 1 },
  'ui:error': { window: 0.2, burst: 1 },
  'ui:reward': { window: 0.25, burst: 1 },
  impact: { window: 0.05, burst: 2 },
  lastKill: { window: 1, burst: 1 },
  blip: { window: 0.08, burst: 1 },
  zap: { window: 0.08, burst: 2 },
  whizz: { window: 0.08, burst: 2 },
  zone: { window: 0.15, burst: 2 },
  pickup: { window: 0.1, burst: 1 },
  boonFall: { window: 0.3, burst: 1 },
  wave: { window: 0.3, burst: 1 },
  gong: { window: 0.5, burst: 1 },
  transition: { window: 0.2, burst: 1 },
  'transition-in': { window: 0.2, burst: 1 },
});

export const CAST_KINDS = Object.freeze(['bolt', 'lightning', 'fire', 'wave', 'shadow']);
export const GIVERS = Object.freeze(['indra', 'agni', 'varuna', 'vishasura']);
export const SPEAKERS = Object.freeze(['yama', 'vishasura', 'chitragupta', 'prince']);
const ELEMENTS = ['physical', 'lightning', 'fire', 'water', 'shadow'];

/** The swing whoosh's pitch for a combo step: rising 1 -> 2 -> 3 (hit 3 is also the heavy one). */
export const swingPitch = (combo) => [1, 1, 1.2, 1.42][Math.max(1, Math.min(3, combo | 0 || 1))];

/** `ui:sound {id}` (the UI agent's menus) -> the cue. */
export const UI_SOUNDS = Object.freeze({
  hover: 'uiHover', confirm: 'uiConfirm', back: 'uiBack', open: 'uiOpen', close: 'uiClose', tick: 'uiTick', error: 'uiError', reward: 'uiReward',
});
const UI_PRIORITY = { hover: 1, tick: 1, confirm: 4, back: 3, open: 3, close: 3, error: 4, reward: 5 };

const castKind = (k) => (k === 'water' ? 'wave' : CAST_KINDS.includes(k) ? k : 'bolt');

function spatial(data, env) {
  const x = Number(data?.x);
  const z = Number(data?.z);
  const px = env?.px;
  const pz = env?.pz;
  return { pan: panFor(x, px), gain: distanceGain(x, z, px, pz) };
}

/** The cue for a game event, or null for events that make no sound. */
export function cueFor(type, data = {}, env = {}) {
  const d = data || {};
  const sp = () => spatial(d, env);
  const cue = (name, key, priority, gain = 1, args = {}, extra = {}) => ({ cue: name, key, priority, gain, pan: 0, bus: 'sfx', args, ...extra });
  switch (type) {
    case 'swing': {
      const combo = Math.max(1, Math.min(3, d.combo | 0 || 1));
      const heavy = !!d.heavy || combo === 3;
      return cue('swing', 'swing', 3, 0.9, { combo, heavy, pitch: swingPitch(combo) });
    }
    case 'hit': {
      const s = sp();
      const element = ELEMENTS.includes(d.element) ? d.element : 'physical';
      if (d.target === 'player') return cue('hitPlayer', 'hitPlayer', 5, 1, { heavy: !!d.heavy, element });
      if (d.blocked) return { ...cue('clang', 'clang', 4, s.gain, { heavy: !!d.heavy }), pan: s.pan };
      return { ...cue('hit', 'hit', d.heavy || d.crit ? 4 : 3, s.gain, { heavy: !!d.heavy, crit: !!d.crit, element }), pan: s.pan };
    }
    case 'kill': {
      const s = sp();
      return { ...cue('kill', 'kill', 4, s.gain, { boss: !!d.boss }), pan: s.pan };
    }
    case 'impact': {
      // the weight layer, once per landed action (blocks and hurts have their own sounds)
      const w = d.weight;
      if (w !== 'light' && w !== 'heavy' && w !== 'veryHeavy') return null;
      const s = sp();
      return { ...cue('impact', 'impact', w === 'veryHeavy' ? 5 : w === 'heavy' ? 4 : 2, (w === 'light' ? 0.8 : 1) * s.gain, { weight: w }), pan: s.pan };
    }
    case 'last-kill':
      return cue('lastKill', 'lastKill', 6, 1, { boss: !!d.boss });
    case 'dash':
      return cue('dash', 'dash', 3, 0.8, { kind: d.kind || null });
    case 'cast':
      return cue('cast', 'cast', 3, 0.9, { kind: castKind(d.kind) });
    case 'special': {
      const charge = Math.max(0, Math.min(1, Number(d.charge) || 0));
      return cue('slam', 'special', 5, 0.7 + 0.3 * charge, { charge });
    }
    case 'player-hurt':
      return cue('hurt', 'hurt', 4, 0.8, { low: Number.isFinite(env?.hpFrac) && env.hpFrac < 0.3 });
    case 'player-dead':
      return cue('gong', 'gong', 6, 1);
    case 'telegraph': {
      const s = sp();
      return { ...cue('tick', 'telegraph', 1, 0.8 * s.gain, { shape: d.shape || 'circle' }), pan: s.pan };
    }
    case 'spawn': {
      const s = sp();
      return { ...cue('spawn', 'spawn', 1, s.gain), pan: s.pan };
    }
    case 'heal':
      return cue('heal', 'heal', 4, 0.9);
    case 'chain':
      return cue('zap', 'zap', 2, 0.7, { element: d.element || 'lightning' });
    case 'projectile': {
      if (d.owner === 'player') return null; // the cast already sounded
      const s = sp();
      return { ...cue('whizz', 'whizz', 1, 0.7 * s.gain, { kind: d.kind || 'spear' }), pan: s.pan };
    }
    case 'zone': {
      if (d.owner === 'player') return null;
      const s = sp();
      return { ...cue('zone', 'zone', 1, 0.7 * s.gain, { kind: d.kind || 'fire' }), pan: s.pan };
    }
    case 'wave':
      return cue('nagara', 'wave', 3, 0.85, { index: d.index | 0 });
    case 'cleared':
      return cue('clearBell', 'clear', 4, 0.8);
    case 'boss-phase':
      return cue('gong', 'gong', 5, 0.7, { rate: 1.3 });
    case 'run:begin':
      return cue('conch', 'conch', 5, 0.75);
    case 'run:offer':
      return cue('templeBell', 'offer', 5, 0.9);
    case 'run:blessing': {
      const giver = d.blessing?.giver ?? d.giver;
      return cue('blessing', 'blessing', 5, 0.9, { giver: GIVERS.includes(giver) ? giver : 'other' });
    }
    case 'run:reward':
      return cue('pickup', 'pickup', 4, 0.8, { kind: d.kind || 'gems' });
    case 'run:reward-ready': {
      // a gift falls from the sky (render/vfx/boon.js): a falling shimmer, the landing, the giver's bell; plain rewards are quieter
      const r = d.reward || d;
      const giver = GIVERS.includes(r.giver) ? r.giver : null;
      const s = spatial(r, env);
      return { ...cue('boonFall', 'boonFall', 4, (giver ? 0.9 : 0.6) * Math.max(0.6, s.gain), { giver: giver || 'other', blessing: !!giver }), pan: s.pan };
    }
    case 'run:doors':
      return cue('grind', 'doors', 4, 0.85);
    case 'run:door':
      return cue('doorPass', 'door', 3, 0.8);
    case 'dialogue:line': {
      const speaker = d.speaker ?? d.line?.speaker;
      return cue('blip', 'blip', 3, 0.7, { speaker: SPEAKERS.includes(speaker) ? speaker : 'prince', index: d.index | 0 }, { bus: 'ui' });
    }
    case 'transition': {
      const kind = d.kind;
      const dur = Number(d.duration) > 0 ? Number(d.duration) : 1;
      if (d.phase === 'in') {
        if (kind === 'descent') return cue('cavernBoom', 'transition-in', 6, 0.9, { dur });
        if (kind === 'rebirth') return cue('rebirthIn', 'transition-in', 6, 0.7, { dur });
        return null;
      }
      if (kind === 'descent') return cue('descent', 'transition', 6, 1, { dur });
      if (kind === 'rebirth') return cue('rebirth', 'transition', 6, 0.9, { dur });
      if (kind === 'slice-end') return cue('sliceEnd', 'transition', 6, 0.9, { dur });
      return cue('whoosh', 'transition', 5, 0.8, { dur });
    }
    case 'ui:hover':
      return cue('uiHover', 'ui:hover', 1, 1, {}, { bus: 'ui' });
    case 'ui:click':
      return cue('uiClick', 'ui:click', 4, 1, {}, { bus: 'ui' });
    case 'ui:open':
      return cue('uiOpen', 'ui:open', 3, 1, {}, { bus: 'ui' });
    case 'ui:sound': {
      const id = UI_SOUNDS[d.id] ? d.id : null;
      if (!id) return null;
      return cue(UI_SOUNDS[id], `ui:${id}`, UI_PRIORITY[id] || 2, 1, {}, { bus: 'ui' });
    }
    default:
      return null;
  }
}

/** Every event type the audio listens to (installAudio subscribes to exactly these). */
export const EVENT_TYPES = Object.freeze([
  'swing', 'hit', 'kill', 'dash', 'cast', 'special', 'player-hurt', 'player-dead', 'telegraph', 'spawn', 'heal', 'chain', 'projectile',
  'zone', 'wave', 'cleared', 'boss-phase', 'run:begin', 'run:offer', 'run:blessing', 'run:reward', 'run:reward-ready', 'run:doors', 'run:door',
  'dialogue:line', 'transition', 'ui:hover', 'ui:click', 'ui:open', 'impact', 'last-kill', 'ui:sound',
]);
