// Eternal Wars audio (AUDIO agent): the sound-effect recipes. Each cue is { dur(args) (s the voice lives), gain?, play(e, v, t, args) }:
// `e` is the engine toolkit (engine.js), `v` the voice ({ out, track }), `t` the start time on the AudioContext clock.
// Everything is synthesized (oscillators, filtered noise, cached bells / drums from buffers.js): no audio files, CSP-safe.

/** Exponential ramp of an AudioParam from a to b over [t, t+d] (a and b must be > 0). */
function sweep(param, a, b, t, d) {
  param.setValueAtTime(a, t);
  param.exponentialRampToValueAtTime(b, t + d);
}

/** Filtered noise through an envelope into the voice. */
function noiseHit(e, v, t, { dur, type = 'bandpass', f = 1000, f2 = 0, Q = 1, attack = 0.005, peak = 0.5, hold = 0, tau = 0.05, kind = 'noise' }) {
  const n = e.noise(v, t, dur, kind);
  const flt = e.filter(type, f, Q);
  if (f2) sweep(flt.frequency, f, f2, t, dur * 0.9);
  e.chain(n, flt, e.env(t, attack, peak, hold, tau), v.out);
  return flt;
}

/** A pitched tone (optionally swept) through an envelope into the voice (optionally through a filter). */
function tone(e, v, t, { type = 'sine', f, f2 = 0, d = 0.2, attack = 0.005, peak = 0.3, hold = 0, tau = 0.05, lp = 0 }) {
  const o = e.osc(v, type, f, t, d + tau * 5);
  if (f2) sweep(o.frequency, f, f2, t, d);
  e.chain(o, lp ? e.filter('lowpass', lp, 0.8) : null, e.env(t, attack, peak, hold, tau), v.out);
  return o;
}

/** The extra layer an element adds to an impact (fire crackle, lightning zap, water splash, shadow hiss). */
function elementLayer(e, v, t, element, amt = 1) {
  if (element === 'fire') noiseHit(e, v, t, { dur: 0.35, kind: 'crackle', type: 'highpass', f: 1200, peak: 0.5 * amt, attack: 0.01, hold: 0.08, tau: 0.08 });
  else if (element === 'lightning') {
    noiseHit(e, v, t, { dur: 0.25, kind: 'crackle', type: 'highpass', f: 900, peak: 0.55 * amt, attack: 0.002, hold: 0.05, tau: 0.04 });
    tone(e, v, t, { type: 'sawtooth', f: 1900, f2: 260, d: 0.12, peak: 0.12 * amt, tau: 0.03, lp: 3200 });
  } else if (element === 'water') noiseHit(e, v, t, { dur: 0.3, f: 1300, f2: 320, Q: 1.6, peak: 0.45 * amt, attack: 0.01, tau: 0.07 });
  else if (element === 'shadow') noiseHit(e, v, t, { dur: 0.4, type: 'highpass', f: 3800, peak: 0.25 * amt, attack: 0.06, hold: 0.04, tau: 0.08 });
}

/** Decibels -> a gain multiplier (cue trims, balanced by an offline render of every cue). */
const dB = (x) => 10 ** (x / 20);

const SPEAKER = {
  yama: { f: 98, form: 520, steps: [1, 0.89, 1] },
  vishasura: { f: 78, form: 380, steps: [1, 1.06, 0.94], hiss: true },
  chitragupta: { f: 196, form: 950, steps: [1, 1.12, 1.06], page: true },
  prince: { f: 131, form: 680, steps: [1, 1.12, 0.94] },
};

export const CUES = {
  // ---------------------------------------------------------------- combat
  swing: {
    dur: (a) => (a.heavy ? 0.45 : 0.32),
    play(e, v, t, a) {
      const p = a.pitch || 1;
      const d = a.heavy ? 0.3 : 0.2;
      const flt = noiseHit(e, v, t, { dur: d + 0.08, f: 600 * p, Q: a.heavy ? 1.1 : 1.8, attack: d * 0.35, peak: 1, tau: d * 0.3 });
      flt.frequency.setValueAtTime(600 * p, t);
      flt.frequency.exponentialRampToValueAtTime(2800 * p, t + d * 0.55);
      flt.frequency.exponentialRampToValueAtTime(1300 * p, t + d);
      if (a.heavy) tone(e, v, t, { f: 150, f2: 55, d, attack: 0.04, peak: 0.5, hold: 0.05, tau: 0.08 });
      else tone(e, v, t + d * 0.4, { f: 3300 * p, d: 0.05, attack: 0.004, peak: 0.06, tau: 0.05 });
    },
  },
  hit: {
    gain: dB(1.5),
    dur: (a) => (a.heavy ? 0.6 : 0.42),
    play(e, v, t, a) {
      e.hitBuf(v, 'thud', t, (a.heavy ? 0.78 : 1) * (0.94 + e.rand() * 0.12), a.heavy ? 1 : 0.75);
      noiseHit(e, v, t, { dur: 0.08, f: 1400, Q: 0.9, attack: 0.002, peak: a.heavy ? 0.5 : 0.35, tau: 0.018 });
      if (a.crit) e.hitBuf(v, 'bellSmall', t + 0.01, 1.8, 0.2);
      elementLayer(e, v, t, a.element, 0.8);
    },
  },
  impact: {
    // the WEIGHT of a landed blow, once per action on top of the per-foe hit: a dry tabla snap for light blows, the bayan's bass and a
    // crack for heavy ones, a sub drop under a pakhawaj boom and a short gong bloom for the very heavy (a full slam, a brute felled)
    dur: (a) => ({ light: 0.2, heavy: 0.7, veryHeavy: 1.5 })[a.weight] || 0.2,
    play(e, v, t, a) {
      if (a.weight === 'veryHeavy') {
        tone(e, v, t, { f: 72, f2: 27, d: 0.55, attack: 0.003, peak: 0.85, hold: 0.05, tau: 0.22 });
        e.hitBuf(v, 'thom', t, 0.82, 1);
        e.hitBuf(v, 'ge', t + 0.008, 0.74, 0.9);
        noiseHit(e, v, t, { dur: 0.45, type: 'lowpass', f: 2200, f2: 220, attack: 0.002, peak: 0.55, hold: 0.02, tau: 0.1 });
        e.hitBuf(v, 'gong', t + 0.02, 1.9, 0.16);
      } else if (a.weight === 'heavy') {
        e.hitBuf(v, 'ge', t, 0.92, 0.85);
        e.hitBuf(v, 'na', t + 0.004, 1.12, 0.32);
        noiseHit(e, v, t, { dur: 0.1, type: 'highpass', f: 2400, attack: 0.001, peak: 0.28, tau: 0.025 });
      } else {
        e.hitBuf(v, 'te', t, 1.05 + e.rand() * 0.12, 0.42);
      }
    },
  },
  lastKill: {
    // the last foe falls: a deep boom and a manjira wash as time slows, the gong blooming under it, and a rising breath as time returns
    gain: dB(1),
    dur: 3.4,
    play(e, v, t, a) {
      tone(e, v, t, { f: 64, f2: 29, d: 0.85, attack: 0.004, peak: 1, hold: 0.08, tau: 0.42 });
      e.hitBuf(v, 'thom', t, 0.7, 1);
      e.hitBuf(v, 'ge', t + 0.01, 0.62, 1);
      e.hitBuf(v, 'thud', t, 0.5, 0.9);
      noiseHit(e, v, t + 0.005, { dur: 1.3, type: 'highpass', f: 4400, attack: 0.002, peak: 0.3, hold: 0.04, tau: 0.38 });
      e.hitBuf(v, 'bellSmall', t + 0.015, 2.38, 0.22);
      e.hitBuf(v, 'gong', t + 0.03, a.boss ? 0.95 : 1.22, 0.5);
      const flt = noiseHit(e, v, t + 0.85, { dur: 0.6, f: 280, Q: 1.1, attack: 0.42, peak: 0.3, tau: 0.07 });
      flt.frequency.setValueAtTime(280, t + 0.85);
      flt.frequency.exponentialRampToValueAtTime(1900, t + 1.3);
    },
  },
  hitPlayer: {
    dur: 0.5,
    play(e, v, t, a) {
      e.hitBuf(v, 'thud', t, 0.62, 1);
      tone(e, v, t, { type: 'square', f: 95, f2: 50, d: 0.18, attack: 0.005, peak: 0.3, hold: 0.03, tau: 0.06, lp: 420 });
      noiseHit(e, v, t, { dur: 0.06, type: 'highpass', f: 2500, attack: 0.001, peak: 0.25, tau: 0.02 });
      elementLayer(e, v, t, a.element, 0.6);
    },
  },
  clang: {
    dur: 1.0,
    play(e, v, t, a) {
      e.hitBuf(v, 'clang', t, (a.heavy ? 0.85 : 1) * (0.95 + e.rand() * 0.13), 0.8);
      noiseHit(e, v, t, { dur: 0.05, type: 'highpass', f: 3000, attack: 0.0005, peak: 0.3, tau: 0.01 });
    },
  },
  kill: {
    dur: (a) => (a.boss ? 4 : 0.8),
    play(e, v, t, a) {
      e.hitBuf(v, 'thud', t, 0.7, 1);
      noiseHit(e, v, t + 0.03, { dur: 0.6, f: 2200, f2: 260, Q: 1.5, attack: 0.01, peak: 0.45, hold: 0.05, tau: 0.18 });
      tone(e, v, t, { f: 90, f2: 38, d: 0.4, attack: 0.005, peak: 0.4, hold: 0.02, tau: 0.12 });
      if (a.boss) e.hitBuf(v, 'gong', t + 0.05, 1.6, 0.6);
    },
  },
  dash: {
    dur: 0.4,
    play(e, v, t, a) {
      noiseHit(e, v, t, { dur: 0.25, f: 2600, f2: 500, Q: 1.2, attack: 0.015, peak: 0.7, hold: 0.02, tau: 0.06 });
      noiseHit(e, v, t, { dur: 0.3, kind: 'brown', type: 'lowpass', f: 500, attack: 0.02, peak: 0.4, tau: 0.08 });
      if (a.kind) elementLayer(e, v, t + 0.05, a.kind === 'water' ? 'water' : a.kind, 0.5);
    },
  },
  cast: {
    dur: (a) => ({ bolt: 0.45, lightning: 0.85, fire: 0.95, wave: 0.95, shadow: 0.85 })[a.kind] || 0.6,
    play(e, v, t, a) {
      switch (a.kind) {
        case 'lightning':
          noiseHit(e, v, t, { dur: 0.45, kind: 'crackle', type: 'highpass', f: 900, attack: 0.002, peak: 0.9, hold: 0.12, tau: 0.08 });
          tone(e, v, t, { type: 'sawtooth', f: 2200, f2: 180, d: 0.18, attack: 0.002, peak: 0.25, hold: 0.02, tau: 0.06, lp: 3000 });
          noiseHit(e, v, t + 0.02, { dur: 0.7, kind: 'brown', type: 'lowpass', f: 160, attack: 0.05, peak: 0.6, hold: 0.1, tau: 0.25 });
          break;
        case 'fire': {
          const flt = noiseHit(e, v, t, { dur: 0.9, kind: 'brown', type: 'lowpass', f: 300, Q: 0.8, attack: 0.08, peak: 0.9, hold: 0.15, tau: 0.2 });
          flt.frequency.setValueAtTime(300, t);
          flt.frequency.exponentialRampToValueAtTime(1600, t + 0.25);
          flt.frequency.exponentialRampToValueAtTime(600, t + 0.8);
          noiseHit(e, v, t, { dur: 0.7, kind: 'crackle', type: 'highpass', f: 1500, attack: 0.03, peak: 0.5, hold: 0.25, tau: 0.12 });
          break;
        }
        case 'wave': {
          const flt = noiseHit(e, v, t, { dur: 0.95, f: 250, Q: 1.4, attack: 0.12, peak: 0.8, hold: 0.1, tau: 0.18 });
          flt.frequency.setValueAtTime(250, t);
          flt.frequency.exponentialRampToValueAtTime(1300, t + 0.3);
          flt.frequency.exponentialRampToValueAtTime(350, t + 0.85);
          tone(e, v, t + 0.08, { f: 600, f2: 1100, d: 0.06, peak: 0.08, tau: 0.03 });
          tone(e, v, t + 0.2, { f: 700, f2: 1300, d: 0.06, peak: 0.07, tau: 0.03 });
          break;
        }
        case 'shadow':
          noiseHit(e, v, t, { dur: 0.8, type: 'highpass', f: 3200, attack: 0.15, peak: 0.3, hold: 0.05, tau: 0.15 });
          tone(e, v, t, { f: 110, d: 0.5, attack: 0.1, peak: 0.12, hold: 0.1, tau: 0.2 });
          tone(e, v, t, { f: 116.5, d: 0.5, attack: 0.1, peak: 0.12, hold: 0.1, tau: 0.2 });
          tone(e, v, t, { type: 'sawtooth', f: 55, d: 0.5, attack: 0.1, peak: 0.12, hold: 0.1, tau: 0.2, lp: 220 });
          break;
        default: // bolt: a bright divine spark
          tone(e, v, t, { f: 420, f2: 1300, d: 0.12, attack: 0.005, peak: 0.35, hold: 0.05, tau: 0.08 });
          tone(e, v, t, { type: 'triangle', f: 840, f2: 2600, d: 0.12, attack: 0.005, peak: 0.12, tau: 0.06 });
          noiseHit(e, v, t, { dur: 0.3, f: 3000, Q: 2, attack: 0.01, peak: 0.2, tau: 0.06 });
      }
    },
  },
  slam: {
    gain: dB(-2),
    dur: 1.3,
    play(e, v, t, a) {
      const c = Math.max(0.2, a.charge || 0);
      tone(e, v, t, { f: 85, f2: 32, d: 0.5, attack: 0.005, peak: 1, hold: 0.08, tau: 0.3 });
      noiseHit(e, v, t, { dur: 0.5, type: 'lowpass', f: 900, f2: 150, attack: 0.003, peak: 0.9, hold: 0.04, tau: 0.12 });
      noiseHit(e, v, t + 0.04, { dur: 0.9, kind: 'crackle', f: 1800, Q: 0.7, attack: 0.04, peak: 0.35 * c, hold: 0.15, tau: 0.2 });
      e.hitBuf(v, 'thud', t, 0.5, 0.8);
    },
  },
  hurt: {
    dur: (a) => (a.low ? 0.9 : 0.6),
    play(e, v, t, a) {
      const lp = e.filter('lowpass', 1200, 0.7);
      lp.connect(v.out);
      for (const f of [220, 233]) {
        const o = e.osc(v, 'triangle', f, t, 0.5);
        sweep(o.frequency, f, f * 0.89, t, 0.3);
        e.chain(o, e.env(t, 0.01, 0.18, 0.05, 0.12), lp);
      }
      if (a.low) {
        e.hitBuf(v, 'thud', t + 0.05, 0.45, 0.6);
        e.hitBuf(v, 'thud', t + 0.29, 0.45, 0.45);
      }
    },
  },
  gong: {
    gain: dB(-2),
    dur: 6,
    play(e, v, t, a) {
      e.hitBuf(v, 'gong', t, 0.92 * (a.rate || 1), 1);
      tone(e, v, t, { f: 46 * (a.rate || 1), d: 2, attack: 0.02, peak: 0.3, hold: 0.3, tau: 1.2 });
    },
  },
  tick: {
    dur: 0.16,
    play(e, v, t) {
      const o = e.osc(v, 'sine', 2100, t, 0.14);
      const g = e.gain(0);
      const p = g.gain;
      for (const s of [t, t + 0.07]) {
        p.setValueAtTime(0, s);
        p.linearRampToValueAtTime(0.12, s + 0.002);
        p.setTargetAtTime(0, s + 0.004, 0.006);
      }
      e.chain(o, g, v.out);
    },
  },
  spawn: {
    gain: dB(-8),
    dur: 0.6,
    play(e, v, t) {
      const n = e.noise(v, t, 0.5, 'brown');
      const flt = e.filter('lowpass', 120, 1.2);
      sweep(flt.frequency, 120, 1100, t, 0.4);
      const g = e.gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.7, t + 0.38);
      g.gain.setTargetAtTime(0, t + 0.38, 0.03);
      e.chain(n, flt, g, v.out);
      tone(e, v, t, { f: 48, f2: 75, d: 0.4, attack: 0.35, peak: 0.3, tau: 0.04 });
    },
  },
  heal: {
    gain: dB(-2),
    dur: 1.8,
    play(e, v, t) {
      e.hitBuf(v, 'bellSmall', t, 1, 0.6);
      e.hitBuf(v, 'bellSmall', t + 0.09, 1.335, 0.45);
      e.hitBuf(v, 'bellSmall', t + 0.18, 1.5, 0.35);
      noiseHit(e, v, t, { dur: 0.8, type: 'highpass', f: 6000, attack: 0.2, peak: 0.08, hold: 0.1, tau: 0.2 });
    },
  },
  zap: {
    gain: dB(12),
    dur: 0.35,
    play(e, v, t) {
      noiseHit(e, v, t, { dur: 0.2, kind: 'crackle', type: 'highpass', f: 1200, attack: 0.002, peak: 0.7, hold: 0.05, tau: 0.05 });
      tone(e, v, t, { type: 'sawtooth', f: 1500, f2: 260, d: 0.12, attack: 0.002, peak: 0.15, tau: 0.04, lp: 3500 });
    },
  },
  whizz: {
    gain: dB(6),
    dur: 0.3,
    play(e, v, t) {
      noiseHit(e, v, t, { dur: 0.25, f: 2400, f2: 900, Q: 3, attack: 0.03, peak: 0.45, hold: 0.05, tau: 0.06 });
    },
  },
  zone: {
    dur: 0.9,
    play(e, v, t, a) {
      switch (a.kind) {
        case 'water':
          noiseHit(e, v, t, { dur: 0.8, f: 400, f2: 1200, Q: 1.3, attack: 0.15, peak: 0.5, hold: 0.1, tau: 0.15 });
          break;
        case 'shadow':
        case 'venom':
          noiseHit(e, v, t, { dur: 0.8, type: a.kind === 'venom' ? 'bandpass' : 'highpass', f: a.kind === 'venom' ? 900 : 3500, Q: 4, attack: 0.15, peak: 0.35, hold: 0.15, tau: 0.15 });
          break;
        case 'lightning':
          noiseHit(e, v, t, { dur: 0.4, kind: 'crackle', type: 'highpass', f: 1000, attack: 0.005, peak: 0.6, hold: 0.1, tau: 0.08 });
          break;
        case 'quake':
          e.hitBuf(v, 'thud', t, 0.4, 0.9);
          noiseHit(e, v, t, { dur: 0.8, kind: 'brown', type: 'lowpass', f: 120, attack: 0.03, peak: 0.7, hold: 0.2, tau: 0.2 });
          break;
        default: // fire
          noiseHit(e, v, t, { dur: 0.8, kind: 'brown', type: 'lowpass', f: 300, f2: 900, attack: 0.1, peak: 0.6, hold: 0.1, tau: 0.25 });
      }
    },
  },
  nagara: {
    dur: 1.6,
    play(e, v, t) {
      e.hitBuf(v, 'nagara', t, 1, 0.9);
      e.hitBuf(v, 'nagara', t + 0.16, 1.05, 0.5);
    },
  },
  clearBell: {
    dur: 4.2,
    play(e, v, t) {
      e.hitBuf(v, 'templeBell', t, 1.335, 0.5);
      e.hitBuf(v, 'bellSmall', t + 0.12, 0.75, 0.35);
    },
  },

  // ---------------------------------------------------------------- the run
  conch: {
    // the shankha: a horn-like tone, two formants, a slow breath attack and a little vibrato, as the prince sets out
    dur: 2.8,
    play(e, v, t) {
      const f = 233;
      const mix = e.gain(1);
      const lfo = e.osc(v, 'sine', 5.2, t, 2.6);
      const depth = e.gain(2.5);
      lfo.connect(depth);
      for (const det of [0, 1.3]) {
        const o = e.osc(v, 'sawtooth', f * 0.94 + det, t, 2.6);
        o.frequency.linearRampToValueAtTime(f + det, t + 0.35);
        depth.connect(o.frequency);
        o.connect(mix);
      }
      const env = e.env(t, 0.35, 0.5, 1.2, 0.35);
      const f1 = e.filter('bandpass', 700, 2.5);
      const f2 = e.filter('bandpass', 1550, 4);
      const f2g = e.gain(0.6);
      mix.connect(f1);
      mix.connect(f2);
      f2.connect(f2g);
      f1.connect(env);
      f2g.connect(env);
      env.connect(v.out);
      noiseHit(e, v, t, { dur: 2.2, f: 1100, Q: 1, attack: 0.3, peak: 0.08, hold: 1.2, tau: 0.3 });
    },
  },
  templeBell: {
    gain: dB(-2),
    dur: 5.2,
    play(e, v, t) {
      e.hitBuf(v, 'templeBell', t, 1, 0.85);
      e.hitBuf(v, 'templeBell', t + 1.0, 1, 0.5);
    },
  },
  blessing: {
    dur: (a) => ({ indra: 3.2, agni: 2.4, varuna: 2.6, vishasura: 3.6 })[a.giver] || 4.4,
    play(e, v, t, a) {
      switch (a.giver) {
        case 'indra': {
          // thunder: a crack, a rolling rumble, and a bright rising Sa-Pa-Sa
          noiseHit(e, v, t, { dur: 0.3, type: 'highpass', f: 1200, attack: 0.002, peak: 0.8, hold: 0.02, tau: 0.06 });
          const n = e.noise(v, t, 3, 'brown');
          const lp = e.filter('lowpass', 180, 0.7);
          const g = e.gain(0);
          g.gain.setValueAtTime(0, t);
          let s = t;
          while (s < t + 2.3) {
            g.gain.linearRampToValueAtTime(0.25 + e.rand() * 0.55, s + 0.05);
            s += 0.12 + e.rand() * 0.25;
          }
          g.gain.setTargetAtTime(0, t + 2.4, 0.35);
          e.chain(n, lp, g, v.out);
          const o = e.osc(v, 'sawtooth', 220, t + 0.25, 1.2);
          o.frequency.setValueAtTime(330, t + 0.47);
          o.frequency.setValueAtTime(440, t + 0.69);
          const og = e.gain(0);
          for (const [k, at] of [[0, 0.25], [1, 0.47], [2, 0.69]]) {
            og.gain.setValueAtTime(0.02, t + at);
            og.gain.linearRampToValueAtTime(k === 2 ? 0.2 : 0.14, t + at + 0.03);
          }
          og.gain.setTargetAtTime(0, t + 0.85, 0.12);
          e.chain(o, e.filter('lowpass', 1800, 1), og, v.out);
          break;
        }
        case 'agni': {
          // fire: a roaring swell, crackle, and a plucked Sa-Ga-Pa
          const flt = noiseHit(e, v, t, { dur: 2, kind: 'brown', type: 'lowpass', f: 250, Q: 0.8, attack: 0.3, peak: 0.7, hold: 0.4, tau: 0.4 });
          flt.frequency.setValueAtTime(250, t);
          flt.frequency.exponentialRampToValueAtTime(1400, t + 0.5);
          flt.frequency.exponentialRampToValueAtTime(500, t + 1.6);
          noiseHit(e, v, t, { dur: 1.8, kind: 'crackle', type: 'highpass', f: 1500, attack: 0.1, peak: 0.55, hold: 0.8, tau: 0.3 });
          const f0 = e.f0Of('tanpura') || 110;
          [1, 1.26, 1.5].forEach((r, i) => e.hitBuf(v, 'tanpura', t + 0.1 + i * 0.2, (440 * r) / f0, 0.35));
          break;
        }
        case 'varuna': {
          // water chimes cascading down a pentatonic, over a soft surge
          [2, 1.68, 1.5, 1.335, 1.12, 1].forEach((r, i) => e.hitBuf(v, 'bellSmall', t + i * 0.11 + e.rand() * 0.03, r, 0.4 - i * 0.03));
          const flt = noiseHit(e, v, t, { dur: 1.6, f: 400, Q: 1.2, attack: 0.4, peak: 0.4, hold: 0.3, tau: 0.4 });
          flt.frequency.setValueAtTime(400, t);
          flt.frequency.exponentialRampToValueAtTime(1500, t + 0.6);
          flt.frequency.exponentialRampToValueAtTime(500, t + 1.5);
          break;
        }
        case 'vishasura': {
          // a low dissonant drone: Sa, komal Re and the tritone, swelling under a serpent's hiss
          const lp = e.filter('lowpass', 260, 2);
          const env = e.env(t, 1.0, 0.2, 0.8, 0.6);
          e.chain(lp, env, v.out);
          for (const [type, f] of [['sawtooth', 55], ['sawtooth', 58.27], ['triangle', 77.78]]) e.osc(v, type, f, t, 3.4).connect(lp);
          noiseHit(e, v, t, { dur: 2.8, type: 'highpass', f: 4000, attack: 0.8, peak: 0.08, hold: 0.5, tau: 0.5 });
          break;
        }
        default:
          e.hitBuf(v, 'templeBell', t, 1, 0.7);
      }
    },
  },
  pickup: {
    dur: 1.6,
    play(e, v, t, a) {
      if (a.kind === 'gems') [2, 2.52, 3].forEach((r, i) => e.hitBuf(v, 'bellSmall', t + i * 0.06, r, 0.35));
      else {
        e.hitBuf(v, 'bellSmall', t, 1, 0.4);
        e.hitBuf(v, 'bellSmall', t + 0.1, 1.5, 0.35);
        noiseHit(e, v, t, { dur: 0.7, type: 'highpass', f: 6000, attack: 0.15, peak: 0.07, hold: 0.1, tau: 0.2 });
      }
    },
  },
  boonFall: {
    // a gift falling from the sky (0.35 s) and landing: an airy shimmer sweeping down, the landing's soft thump and bloom, then the
    // giver's colour: Indra a bright crack, Agni a crackle, Varuna a wash, Vishasura a low hiss; a rising bell trio over it all
    gain: dB(-3),
    dur: 2.2,
    play(e, v, t, a) {
      const land = t + 0.35;
      noiseHit(e, v, t, { dur: 0.4, type: 'bandpass', f: 7000, f2: 1400, Q: 2.5, attack: 0.25, peak: 0.22, hold: 0.05, tau: 0.04 });
      tone(e, v, t, { type: 'sine', f: 2400, f2: 900, d: 0.35, attack: 0.2, peak: 0.05, hold: 0.1, tau: 0.05 });
      e.hitBuf(v, 'thud', land, 0.7, 0.55);
      noiseHit(e, v, land, { dur: 0.9, type: 'lowpass', f: 900, f2: 200, attack: 0.005, peak: 0.35, hold: 0.04, tau: 0.25, kind: 'brown' });
      if (a.giver === 'indra') noiseHit(e, v, land, { dur: 0.2, kind: 'crackle', type: 'highpass', f: 1600, peak: 0.35, attack: 0.002, hold: 0.02, tau: 0.05 });
      else if (a.giver === 'agni') noiseHit(e, v, land, { dur: 0.6, kind: 'crackle', type: 'highpass', f: 1100, peak: 0.3, attack: 0.02, hold: 0.15, tau: 0.15 });
      else if (a.giver === 'varuna') noiseHit(e, v, land, { dur: 0.7, f: 1500, f2: 400, Q: 1.4, peak: 0.28, attack: 0.02, hold: 0.1, tau: 0.15 });
      else if (a.giver === 'vishasura') noiseHit(e, v, land, { dur: 0.6, type: 'highpass', f: 3500, peak: 0.18, attack: 0.08, hold: 0.1, tau: 0.12 });
      const peak = a.blessing ? 0.3 : 0.18;
      [1, 1.26, 1.5, 2].forEach((r, i) => e.hitBuf(v, 'bellSmall', land + 0.03 + i * 0.07, r, peak - i * 0.04));
      if (a.blessing) e.hitBuf(v, 'templeBell', land + 0.02, 2, 0.18);
    },
  },
  grind: {
    // stone doors grinding open: brown noise with a jittery, scraping amplitude, a sub rumble, and the thunk when they stop
    gain: dB(-4),
    dur: 2.1,
    play(e, v, t) {
      const n = e.noise(v, t, 1.5, 'brown');
      const lp = e.filter('lowpass', 380, 0.8);
      const g = e.gain(0);
      g.gain.setValueAtTime(0, t);
      for (let s = 0.04; s < 1.3; s += 0.04) g.gain.linearRampToValueAtTime((0.35 + e.rand() * 0.65) * Math.min(1, s / 0.2), t + s);
      g.gain.setTargetAtTime(0, t + 1.3, 0.04);
      e.chain(n, lp, g, v.out);
      tone(e, v, t, { f: 41, d: 1.2, attack: 0.2, peak: 0.35, hold: 0.9, tau: 0.3 });
      e.hitBuf(v, 'thud', t + 1.35, 0.55, 0.8);
    },
  },
  doorPass: {
    gain: dB(-2),
    dur: 0.8,
    play(e, v, t) {
      const flt = noiseHit(e, v, t, { dur: 0.5, f: 400, Q: 1, attack: 0.1, peak: 0.6, hold: 0.05, tau: 0.12 });
      flt.frequency.setValueAtTime(400, t);
      flt.frequency.exponentialRampToValueAtTime(1400, t + 0.2);
      flt.frequency.exponentialRampToValueAtTime(300, t + 0.45);
      e.hitBuf(v, 'thud', t + 0.25, 0.6, 0.5);
    },
  },

  // ---------------------------------------------------------------- dialogue, transitions, UI
  blip: {
    // a soft "voice" per line: three murmured syllables at the speaker's pitch through a vowel formant (no speech)
    gain: dB(4),
    dur: 0.42,
    play(e, v, t, a) {
      const sp = SPEAKER[a.speaker] || SPEAKER.prince;
      const o = e.osc(v, 'sawtooth', sp.f, t, 0.4);
      const g = e.gain(0);
      sp.steps.forEach((r, i) => {
        const s = t + i * 0.1;
        o.frequency.setValueAtTime(sp.f * r * (0.98 + e.rand() * 0.04), s);
        g.gain.setValueAtTime(0, s);
        g.gain.linearRampToValueAtTime(0.22, s + 0.015);
        g.gain.setTargetAtTime(0, s + 0.05, 0.015);
      });
      e.chain(o, e.filter('bandpass', sp.form, 3), g, v.out);
      if (sp.page) noiseHit(e, v, t, { dur: 0.1, type: 'highpass', f: 2500, attack: 0.01, peak: 0.12, hold: 0.02, tau: 0.03 });
      if (sp.hiss) noiseHit(e, v, t, { dur: 0.35, type: 'highpass', f: 5000, attack: 0.03, peak: 0.06, hold: 0.15, tau: 0.06 });
    },
  },
  descent: {
    // a deep whoosh down through the gate, into a cavern echo
    gain: dB(-2),
    dur: (a) => (a.dur || 1.6) + 3,
    play(e, v, t, a) {
      const D = a.dur || 1.6;
      const n = e.noise(v, t, D + 0.5);
      const lp = e.filter('lowpass', 3000, 0.7);
      sweep(lp.frequency, 3000, 90, t, D);
      const g = e.gain(0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.9, t + D * 0.6);
      g.gain.setTargetAtTime(0, t + D, 0.25);
      e.chain(n, lp, g, v.out);
      tone(e, v, t, { f: 90, f2: 28, d: D + 0.3, attack: D * 0.5, peak: 0.6, hold: 0.1, tau: 0.4 });
      // the cavern echo: a filtered feedback delay (a cycle: disconnected after its tail so it can be collected)
      const ac = e.ac;
      const delay = ac.createDelay(1);
      delay.delayTime.value = 0.34;
      const fb = e.gain(0.5);
      const dl = e.filter('lowpass', 900, 0.7);
      const wet = e.gain(0.6);
      g.connect(delay);
      delay.connect(dl);
      dl.connect(fb);
      fb.connect(delay);
      dl.connect(wet);
      wet.connect(v.out);
      setTimeout(() => {
        try {
          fb.disconnect();
          delay.disconnect();
        } catch {
          /* gone */
        }
      }, (D + 3) * 1000);
    },
  },
  cavernBoom: {
    gain: dB(-2),
    dur: 4,
    play(e, v, t) {
      tone(e, v, t, { f: 60, f2: 30, d: 0.6, attack: 0.01, peak: 0.8, hold: 0.1, tau: 0.8 });
      noiseHit(e, v, t, { dur: 2.5, kind: 'brown', type: 'lowpass', f: 200, attack: 0.05, peak: 0.6, hold: 0.2, tau: 0.9 });
      e.hitBuf(v, 'nagara', t, 0.6, 0.5);
      e.hitBuf(v, 'gong', t + 0.05, 0.55, 0.25);
    },
  },
  rebirth: {
    // rising water shimmer: bell pings climbing a pentatonic over a brightening rush
    dur: (a) => (a.dur || 1.2) + 1.8,
    play(e, v, t, a) {
      const D = a.dur || 1.2;
      const rates = [0.75, 0.84, 1, 1.12, 1.26, 1.5, 1.68, 2, 2.24, 2.52];
      const step = e.tier === 'low' ? 2 : 1;
      for (let i = 0; i < rates.length; i += step) e.hitBuf(v, 'bellSmall', t + (i / rates.length) * D * 1.3 + e.rand() * 0.04, rates[i], 0.18 + 0.012 * i);
      const flt = noiseHit(e, v, t, { dur: D + 0.8, f: 800, Q: 1.1, attack: D * 0.8, peak: 0.25, hold: 0.1, tau: 0.3 });
      flt.frequency.setValueAtTime(800, t);
      flt.frequency.exponentialRampToValueAtTime(4000, t + D + 0.4);
      tone(e, v, t, { f: 110, d: D + 0.5, attack: D * 0.7, peak: 0.25, hold: 0.2, tau: 0.4 });
    },
  },
  rebirthIn: {
    dur: 3,
    play(e, v, t) {
      e.hitBuf(v, 'templeBell', t, 2, 0.35);
      noiseHit(e, v, t, { dur: 1.2, type: 'highpass', f: 5000, attack: 0.3, peak: 0.06, hold: 0.2, tau: 0.3 });
    },
  },
  sliceEnd: {
    dur: 5.5,
    play(e, v, t) {
      e.hitBuf(v, 'templeBell', t, 0.75, 0.6);
      e.hitBuf(v, 'gong', t + 0.1, 1.2, 0.3);
    },
  },
  whoosh: {
    dur: 0.75,
    play(e, v, t, a) {
      const D = Math.min(0.6, a.dur || 0.45);
      const flt = noiseHit(e, v, t, { dur: D + 0.2, f: 500, Q: 1.1, attack: D * 0.4, peak: 0.55, tau: 0.12 });
      flt.frequency.setValueAtTime(500, t);
      flt.frequency.exponentialRampToValueAtTime(1800, t + D * 0.5);
      flt.frequency.exponentialRampToValueAtTime(400, t + D + 0.1);
    },
  },
  uiHover: {
    dur: 0.08,
    play(e, v, t) {
      tone(e, v, t, { f: 1320 * (0.97 + e.rand() * 0.06), d: 0.02, attack: 0.002, peak: 0.18, tau: 0.012 });
    },
  },
  uiClick: {
    dur: 0.14,
    play(e, v, t) {
      tone(e, v, t, { f: 620, f2: 300, d: 0.05, attack: 0.001, peak: 0.5, tau: 0.025 });
      noiseHit(e, v, t, { dur: 0.02, type: 'highpass', f: 3000, attack: 0.0005, peak: 0.18, tau: 0.004 });
    },
  },
  uiConfirm: {
    // a bright tabla 'na' and the small bell a fifth up: yes
    dur: 0.6,
    play(e, v, t) {
      e.hitBuf(v, 'na', t, 1.5, 0.55);
      e.hitBuf(v, 'bellSmall', t + 0.03, 1.0, 0.12);
    },
  },
  uiBack: {
    // the open 'tin' a fourth down, with a short falling breath: back
    dur: 0.35,
    play(e, v, t) {
      e.hitBuf(v, 'tin', t, 1.12, 0.45);
      tone(e, v, t, { type: 'triangle', f: 560, f2: 380, d: 0.07, attack: 0.002, peak: 0.08, tau: 0.03 });
    },
  },
  uiClose: {
    dur: 0.7,
    play(e, v, t) {
      e.hitBuf(v, 'tin', t, 0.84, 0.4);
      e.hitBuf(v, 'bellSmall', t + 0.02, 0.5, 0.08);
    },
  },
  uiTick: {
    // a tiny wooden 'te' (a slider step, a list moving)
    dur: 0.08,
    play(e, v, t) {
      e.hitBuf(v, 'te', t, 1.45 + e.rand() * 0.08, 0.22);
    },
  },
  uiError: {
    // two muted 'ke' slaps and a low, dull buzz: not allowed
    dur: 0.32,
    play(e, v, t) {
      e.hitBuf(v, 'ke', t, 1, 0.6);
      e.hitBuf(v, 'ke', t + 0.09, 0.92, 0.5);
      tone(e, v, t, { type: 'square', f: 118, d: 0.12, attack: 0.004, peak: 0.07, hold: 0.04, tau: 0.04, lp: 600 });
    },
  },
  uiReward: {
    // Sa - Ga - Pa on the small bell over a 'na': something earned
    dur: 1.4,
    play(e, v, t) {
      e.hitBuf(v, 'na', t, 1.0, 0.35);
      [1, 1.26, 1.5].forEach((r, i) => e.hitBuf(v, 'bellSmall', t + 0.02 + i * 0.075, r, 0.2 - i * 0.03));
    },
  },
  uiOpen: {
    gain: dB(-2),
    dur: 1.2,
    play(e, v, t) {
      e.hitBuf(v, 'bellSmall', t, 0.75, 0.2);
      tone(e, v, t + 0.05, { f: 990, d: 0.03, attack: 0.01, peak: 0.06, hold: 0.02, tau: 0.1 });
    },
  },
};
