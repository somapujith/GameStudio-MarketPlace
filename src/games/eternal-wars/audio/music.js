// Eternal Wars audio (AUDIO agent): the procedural music. Three themes in Indian classical colours:
//   title     Bhairav: a gong, the tanpura and a composed bansuri phrase (then sparse improvisation)
//   hall      Yaman: calm and ceremonial, tanpura Sa-Pa drone, a slow bansuri line, temple bell accents
//   paataala  Todi: dark and low; synthesized tabla / mridangam enter with combat and grow denser with every enemy alive
// Each theme has its own output gain: themes crossfade on a change of scene; calm <-> combat is a smoothed intensity (0..1) that
// raises the drums and quickens the flute. Notes are scheduled ahead on the AudioContext clock (scheduler.js), once per frame.
import { approach, densityLevel } from './mixer.js';
import { createStepClock, dueSteps } from './scheduler.js';
import { RAGAS, TALAS, freqOf, makePhrase, nearestOctave, prng, semiOf, strokesAt } from './theory.js';

export const AHEAD = 0.3; // seconds of notes scheduled ahead
export const FADE_IN = 2.2;
export const FADE_OUT = 2.6;

/** The title theme's opening bansuri phrase (Bhairav): [swara, octave, length in steps, glide]. */
export const TITLE_MOTIF = Object.freeze([
  ['S', 0, 2, false], ['r', 0, 2, true], ['G', 0, 3, false], ['m', 0, 1, false], ['P', 0, 4, false], ['d', 0, 3, true],
  ['P', 0, 1, false], ['m', 0, 2, false], ['G', 0, 2, false], ['r', 0, 2, true], ['S', 0, 6, true],
]);

export const THEMES = Object.freeze({
  title: { raga: 'bhairav', sa: 138.59, bpm: 54, sub: 2, unit: 1, pluckEvery: 2, density: [0.1, 0.1], rest: [6, 12], range: [-5, 12],
    bellEvery: 32, bellChance: 0.7, bell: 'templeBell', tala: null, level: 0.6, motif: TITLE_MOTIF, intro: 'gong', breath: 0.1 },
  hall: { raga: 'yaman', sa: 146.83, bpm: 60, sub: 2, unit: 1, pluckEvery: 2, density: [0.15, 0.15], rest: [6, 14], range: [-5, 14],
    bellEvery: 32, bellChance: 0.6, bell: 'templeBell', tala: null, level: 0.85, motif: null, intro: 'templeBell', breath: 0.1 },
  paataala: { raga: 'todi', sa: 110, bpm: 100, sub: 4, unit: 2, pluckEvery: 8, density: [0.15, 0.8], rest: [6, 14], range: [-5, 12],
    bellEvery: 128, bellChance: 0.4, bell: 'gong', tala: 'keherwa', level: 0.6, motif: null, intro: null, breath: 0.16 },
});

/** Stroke gains for the tabla / mridangam. */
const STROKE_GAIN = { ge: 0.75, ke: 0.35, na: 0.42, tin: 0.38, te: 0.28, thom: 0.85 };
const BAYAN = new Set(['ge', 'ke', 'thom']);
/** The tanpura cycle (semitones from Sa): Pa below, Sa, Sa, low Sa. */
export const TANPURA_CYCLE = Object.freeze([-5, 0, 0, -12]);

/** A bansuri-like voice: persistent nodes (triangle + an octave sine, breath noise, delayed vibrato), re-pitched for each note. */
function createFlute(e, out, tier, breathAmt) {
  const ac = e.ac;
  const t0 = ac.currentTime;
  const osc = ac.createOscillator();
  osc.type = 'triangle';
  const lp = e.filter('lowpass', 2400, 0.6);
  const amp = e.gain(0);
  osc.connect(lp);
  let osc2 = null;
  if (tier !== 'low') {
    osc2 = ac.createOscillator();
    osc2.type = 'sine';
    const g2 = e.gain(0.22);
    osc2.connect(g2);
    g2.connect(lp);
  }
  lp.connect(amp);
  amp.connect(out);
  const vib = ac.createOscillator();
  vib.frequency.value = 5.2;
  const vibAmt = e.gain(0);
  vib.connect(vibAmt);
  vibAmt.connect(osc.detune);
  if (osc2) vibAmt.connect(osc2.detune);
  // breath: looping noise through a band around the note
  const nb = e.buffer?.('noise');
  let breath = null;
  let breathBp = null;
  if (nb) {
    breath = ac.createBufferSource();
    breath.buffer = nb.buffer;
    breath.loop = true;
    breathBp = e.filter('bandpass', 900, 1.2);
    const bAmp = e.gain(0);
    breath.connect(breathBp);
    breathBp.connect(bAmp);
    bAmp.connect(out);
    breath.bAmp = bAmp;
  }
  const nodes = [osc, osc2, vib, breath].filter(Boolean);
  for (const n of nodes) n.start(t0);
  let sounding = false;
  const peak = 0.32;
  return {
    note(t, f, dur, glide, andolan) {
      const freqs = [[osc, f], [osc2, f * 2]];
      for (const [o, fr] of freqs) {
        if (!o) continue;
        if (glide && sounding) o.frequency.setTargetAtTime(fr, t, 0.07);
        else o.frequency.setValueAtTime(fr, t);
      }
      breathBp?.frequency.setTargetAtTime(f * 1.6, t, 0.05);
      if (!sounding) {
        amp.gain.setTargetAtTime(peak, t, 0.09);
        breath?.bAmp.gain.setTargetAtTime(breathAmt, t, 0.06);
      } else if (!glide) {
        amp.gain.setTargetAtTime(peak * 0.4, t, 0.012); // a soft tongue between notes
        amp.gain.setTargetAtTime(peak, t + 0.04, 0.04);
      }
      // vibrato grows after the note settles; an andolan is a slow, wide sway
      vibAmt.gain.setTargetAtTime(0, t, 0.04);
      vibAmt.gain.setTargetAtTime(andolan ? 30 : 12, t + Math.min(0.35, dur * 0.5), 0.25);
      vib.frequency.setTargetAtTime(andolan ? 1.6 : 5.2, t, 0.1);
      sounding = true;
    },
    release(t) {
      amp.gain.setTargetAtTime(0, t, 0.28);
      breath?.bAmp.gain.setTargetAtTime(0, t, 0.2);
      sounding = false;
    },
    stop(t) {
      for (const n of nodes) {
        try {
          n.stop(t);
        } catch {
          /* stopped */
        }
      }
    },
  };
}

/** A soft sustained Sa + Pa bed under the tanpura (medium / high tiers); its filter opens with combat intensity. */
function createPad(e, out, sa) {
  const ac = e.ac;
  const t0 = ac.currentTime;
  const lp = e.filter('lowpass', 450, 0.7);
  const g = e.gain(0.05);
  lp.connect(g);
  g.connect(out);
  const oscs = [sa / 2, (sa / 2) * 1.4983, sa / 2 + 0.4].map((f) => {
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.connect(lp);
    o.start(t0);
    return o;
  });
  return {
    bright(x, t) {
      lp.frequency.setTargetAtTime(450 + 900 * x, t, 0.5);
    },
    stop(t) {
      for (const o of oscs) {
        try {
          o.stop(t);
        } catch {
          /* stopped */
        }
      }
    },
  };
}

/** One playing theme. schedule(now, intensity, tier) queues its due steps; fadeOut(now) then dispose(). */
export function createTheme(e, name, def, { rand, tier = 'medium', bus }) {
  const ac = e.ac;
  const now = ac.currentTime;
  const out = e.gain(0);
  out.gain.setValueAtTime(0, now);
  out.gain.linearRampToValueAtTime(def.level, now + FADE_IN);
  out.connect(bus);
  const raga = RAGAS[def.raga];
  const tala = def.tala ? TALAS[def.tala] : null;
  const clock = createStepClock({ bpm: def.bpm, sub: def.sub, start: now + 0.08 });
  const flute = createFlute(e, out, tier, def.breath);
  const pad = tier !== 'low' ? createPad(e, out, def.sa) : null;
  const perc = e.gain(0);
  perc.connect(out);
  const fluteSa = def.sa * 2;
  const dayanRate = nearestOctave(def.sa, 290) / 290;
  const bayanRate = nearestOctave(def.sa, 82) / 82;
  const tanF0 = () => e.f0Of('tanpura') || 110;
  const stats = { steps: 0, notes: 0, strokes: 0, plucks: 0, bells: 0 };
  let queue = def.motif ? def.motif.map(([sw, oct, len, glide]) => ({ swara: sw, semi: semiOf(sw, oct), len, glide, andolan: raga.andolan.includes(sw) })) : [];
  let nextNote = 2 + Math.floor(rand() * 3);
  let resting = !def.motif; // the first phrase starts right away (the title's composed motif is already queued)
  let lastSemi = 0;
  let intensity = 0;
  let endAt = Infinity;
  let level = 0;

  function play(name, t, rate, gainV) {
    const s = e.buf(null, name, t, rate);
    if (!s) return;
    const g = e.gain(gainV);
    s.connect(g);
    g.connect(name === 'tanpura' || name === 'templeBell' || name === 'gong' ? out : perc);
  }

  function step(i, t) {
    stats.steps++;
    if (i === 0 && def.intro) play(def.intro, t, def.intro === 'gong' ? 1 : (def.sa * 2) / 440, def.intro === 'gong' ? 0.55 : 0.3);
    // the tanpura: Pa, Sa, Sa, low Sa, round and round
    if (i % def.pluckEvery === 0) {
      const k = (i / def.pluckEvery) % TANPURA_CYCLE.length;
      play('tanpura', t + (rand() - 0.5) * 0.01, freqOf(def.sa, TANPURA_CYCLE[k]) / tanF0(), 0.34 + rand() * 0.06);
      stats.plucks++;
    }
    // bells (temple bell in the hall, a deep distant gong in Paataala when it is calm)
    if (i > 0 && i % def.bellEvery === 0 && rand() < def.bellChance && (def.bell !== 'gong' || intensity < 0.2)) {
      play(def.bell, t, def.bell === 'gong' ? 0.6 : (def.sa * 2) / 440, def.bell === 'gong' ? 0.16 : 0.16);
      stats.bells++;
    }
    // the bansuri line: composed motif first (title), then generated phrases, a breath (rest) after each
    if (i >= nextNote) {
      if (!queue.length && !resting) {
        const [r0, r1] = def.rest;
        flute.release(t);
        resting = true;
        nextNote = i + Math.max(2, Math.round((r0 + rand() * (r1 - r0)) * (1 - 0.6 * intensity)));
      } else {
        if (!queue.length) {
          const density = def.density[0] + (def.density[1] - def.density[0]) * intensity;
          queue = makePhrase(rand, raga, { low: def.range[0], high: def.range[1], start: lastSemi, density });
        }
        resting = false;
        const n = queue.shift();
        if (n) {
          flute.note(t, freqOf(fluteSa, n.semi), n.len * def.unit * clock.dur, n.glide, n.andolan);
          lastSemi = n.semi;
          nextNote = i + n.len * def.unit;
          stats.notes++;
        } else {
          resting = true;
          nextNote = i + 4;
        }
      }
    }
    // the drums, by combat intensity
    if (tala) {
      const lv = densityLevel(intensity, tier === 'low' ? 2 : 3);
      const strokes = strokesAt(tala, i, def.sub, lv);
      const sam = i % (tala.beats * def.sub) === 0;
      for (const s of strokes) {
        const th = t + (rand() - 0.5) * 0.008;
        play(s, th, BAYAN.has(s) ? bayanRate : dayanRate, STROKE_GAIN[s] * (0.85 + rand() * 0.3) * (sam ? 1.25 : 1));
        stats.strokes++;
      }
    }
  }

  return {
    name,
    out,
    stats,
    clock,
    get endAt() {
      return endAt;
    },
    get intensity() {
      return intensity;
    },
    schedule(nowT, x, tierNow) {
      intensity = x;
      if (tierNow) tier = tierNow;
      const lvl = tala ? (x > 0.05 ? 0.9 : 0) : 0;
      if (lvl !== level) {
        perc.gain.setTargetAtTime(lvl, nowT, lvl > level ? 0.4 : 1.2);
        level = lvl;
      }
      pad?.bright(x, nowT);
      for (const s of dueSteps(clock, nowT, AHEAD)) step(s.index, s.time);
    },
    fadeOut(nowT, dur = FADE_OUT) {
      if (endAt !== Infinity) return;
      out.gain.cancelScheduledValues(nowT);
      out.gain.setValueAtTime(out.gain.value, nowT);
      out.gain.linearRampToValueAtTime(0, nowT + dur);
      flute.release(nowT + dur * 0.5);
      endAt = nowT + dur;
    },
    dispose(nowT) {
      flute.stop(nowT + 0.05);
      pad?.stop(nowT + 0.05);
      try {
        out.gain.cancelScheduledValues(nowT);
        out.gain.setTargetAtTime(0, nowT, 0.02);
      } catch {
        /* closed */
      }
      setTimeout(() => {
        try {
          out.disconnect();
        } catch {
          /* gone */
        }
      }, 300);
    },
  };
}

/** The music director: one current theme, the ones fading out, and the smoothed combat intensity. */
export function createMusic(engine, { seed = 1 } = {}) {
  const rand = prng(seed ^ 0x6d757369);
  const e = engine.e;
  let current = null;
  const leaving = [];
  let intensity = 0;
  let target = 0;

  return {
    /** scene: { theme, intensity } from mixer.musicScene. dt: frame seconds. */
    update(dt, scene, tier = 'medium') {
      if (!engine.ready || !e.ac) return;
      const now = e.now();
      const want = scene?.theme || null;
      if (want !== (current?.name || null)) {
        if (current) {
          current.fadeOut(now);
          leaving.push(current);
        }
        current = want && THEMES[want] ? createTheme(e, want, THEMES[want], { rand, tier, bus: e.musicIn }) : null;
        if (want !== 'paataala') intensity = 0;
      }
      target = scene?.intensity || 0;
      intensity = approach(intensity, target, Math.min(0.25, dt || 0), 1.0, 4.0);
      if (intensity < 0.01 && target === 0) intensity = 0;
      current?.schedule(now, intensity, tier);
      for (let i = leaving.length - 1; i >= 0; i--) {
        const th = leaving[i];
        if (now >= th.endAt || leaving.length > 2) {
          th.dispose(now);
          leaving.splice(i, 1);
        } else th.schedule(now, th.intensity, tier);
      }
    },
    state() {
      return {
        theme: current?.name || null,
        intensity: Math.round(intensity * 100) / 100,
        target,
        leaving: leaving.map((t) => t.name),
        stats: current ? { ...current.stats, skipped: current.clock.skipped } : null,
      };
    },
    stop() {
      const now = e.now();
      current?.dispose(now);
      for (const th of leaving) th.dispose(now);
      leaving.length = 0;
      current = null;
    },
  };
}
