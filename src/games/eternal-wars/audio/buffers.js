// Eternal Wars audio (AUDIO agent): sample generators for the short sounds that are cheaper as a cached buffer than as live synthesis
// (bells, the gong, metal clang, tabla / mridangam / war-drum strokes, the tanpura pluck, noise, the reverb impulse).
// PURE: each returns Float32Array(s) from a seeded `rand`; engine.js copies them into AudioBuffers once, at first use or warm-up.
// Unit-tested in buffers.test.js. Rendered at SR (24 kHz: plenty for game sound bodies, half the cost); the IR uses the context rate.

export const SR = 24000;
const TAU = Math.PI * 2;

/** Scale so the loudest sample is `peak`, and fade the last few ms to silence (no click at the end). */
export function normalize(data, peak = 0.9, sr = SR) {
  let m = 0;
  for (let i = 0; i < data.length; i++) m = Math.max(m, Math.abs(data[i]));
  const k = m > 0 ? peak / m : 0;
  const fade = Math.min(data.length, Math.round(sr * 0.006));
  for (let i = 0; i < data.length; i++) {
    const tail = data.length - 1 - i;
    data[i] *= k * (tail < fade ? tail / fade : 1);
  }
  return data;
}

/**
 * Modal synthesis: a sum of exponentially decaying sines. partials: [{ r (ratio to f0), a (amplitude), tau (s), bloom? (s, a slow
 * swell of that partial), beat? (Hz of a slow beating) }]. strike: amount of a short noise click at the attack.
 */
export function modal(sr, dur, f0, partials, { rand, strike = 0, strikeTau = 0.003, strikeLp = 0.5, attack = 0.0015 } = {}) {
  const n = Math.max(1, Math.ceil(sr * dur));
  const out = new Float32Array(n);
  for (const p of partials) {
    const f = f0 * p.r;
    if (f >= sr * 0.45) continue;
    const w = (TAU * f) / sr;
    const k = Math.exp(-1 / (p.tau * sr));
    const ph = rand ? rand() * TAU : 0;
    // a damped resonator: y[i] = a1*y[i-1] - a2*y[i-2] is exactly A k^i sin(w i + ph), with no Math.sin per sample
    const a1 = 2 * k * Math.cos(w);
    const a2 = k * k;
    let y2 = p.a * Math.sin(ph - w) / k;
    let y1 = p.a * Math.sin(ph);
    // the slow beating, cos(bw i), by the same recurrence
    const bw = p.beat ? (TAU * p.beat) / sr : 0;
    const c1k = 2 * Math.cos(bw);
    let c2 = Math.cos(-bw);
    let c1 = 1;
    const bloomK = p.bloom ? Math.exp(-1 / (p.bloom * sr)) : 0;
    let bloom = 1;
    for (let i = 0; i < n; i++) {
      let v = y1;
      if (bw) {
        v *= 0.7 + 0.3 * c1;
        const c = c1k * c1 - c2;
        c2 = c1;
        c1 = c;
      }
      if (bloomK) {
        v *= 1 - bloom;
        bloom *= bloomK;
      }
      out[i] += v;
      const y = a1 * y1 - a2 * y2;
      y2 = y1;
      y1 = y;
    }
  }
  if (strike > 0 && rand) {
    const len = Math.min(n, Math.ceil(sr * strikeTau * 8));
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp += strikeLp * ((rand() * 2 - 1) - lp);
      out[i] += strike * lp * Math.exp(-i / (strikeTau * sr));
    }
  }
  const at = Math.max(1, Math.round(sr * attack));
  for (let i = 0; i < Math.min(at, n); i++) out[i] *= i / at;
  return normalize(out, 0.9, sr);
}

/** A drum: a sine whose pitch falls from f0*(1+bend) to f0 (time constant bendTau), with membrane overtones and a noise strike. */
export function drum(sr, dur, f0, { rand, bend = 0.2, bendTau = 0.05, tau = 0.3, modes = [[1, 1]], strike = 0.5, strikeTau = 0.006, strikeLp = 0.3 } = {}) {
  const n = Math.max(1, Math.ceil(sr * dur));
  const out = new Float32Array(n);
  const M = modes.length;
  const phases = new Float64Array(M);
  const envs = new Float64Array(M);
  const ks = new Float64Array(M); // per-sample decay of each mode (exp by recurrence, not per sample)
  for (let m = 0; m < M; m++) {
    envs[m] = modes[m][1];
    ks[m] = Math.exp(-1 / (tau * (modes[m][2] || 1) * sr));
  }
  const bendK = Math.exp(-1 / (bendTau * sr));
  let bendE = bend;
  const w0 = (TAU * f0) / sr;
  for (let i = 0; i < n; i++) {
    const w = w0 * (1 + bendE);
    bendE *= bendK;
    let v = 0;
    for (let m = 0; m < M; m++) {
      phases[m] += w * modes[m][0];
      v += envs[m] * Math.sin(phases[m]);
      envs[m] *= ks[m];
    }
    out[i] = v;
  }
  if (strike > 0 && rand) {
    const len = Math.min(n, Math.ceil(sr * strikeTau * 8));
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp += strikeLp * ((rand() * 2 - 1) - lp);
      out[i] += strike * lp * Math.exp(-i / (strikeTau * sr));
    }
  }
  return normalize(out, 0.9, sr);
}

/** A short burst of filtered noise (dead slaps, closed strokes). lp: one-pole smoothing 0..1 (1 = bright), hp: remove the lows. */
export function burst(sr, dur, { rand, tau = 0.015, lp = 0.5, hp = false, tone = 0, toneF = 0, toneTau = 0.02 } = {}) {
  const n = Math.max(1, Math.ceil(sr * dur));
  const out = new Float32Array(n);
  let l = 0;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    l += lp * ((rand() * 2 - 1) - l);
    let v = hp ? l - prev : l;
    prev = l;
    v *= Math.exp(-t / tau);
    if (tone) v += tone * Math.sin(TAU * toneF * t) * Math.exp(-t / toneTau);
    out[i] = v;
  }
  return normalize(out, 0.9, sr);
}

/**
 * A tanpura pluck: Karplus-Strong string with a jawari-like buzz (a cubic term that blooms after the pluck, as the bridge does).
 * Returns { data, f0 } with the string's exact pitch (sr / delay length), so playbackRate can retune it to any Sa.
 */
export function tanpura(sr, dur, f0, { rand } = {}) {
  const N = Math.max(2, Math.round(sr / f0));
  const n = Math.ceil(sr * dur);
  const line = new Float32Array(N);
  let lp = 0;
  for (let i = 0; i < N; i++) {
    lp += 0.6 * ((rand() * 2 - 1) - lp);
    line[i] = lp;
  }
  // pluck position comb: remove the 1/7th harmonic family for a warmer tone
  const q = Math.max(1, Math.round(N / 7));
  const init = Float32Array.from(line);
  for (let i = 0; i < N; i++) line[i] = init[i] - 0.6 * init[(i + q) % N];
  const out = new Float32Array(n);
  let p = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const y = line[p];
    const nx = line[(p + 1) % N];
    line[p] = 0.9992 * (0.5 * (y + nx) * 0.98 + y * 0.02);
    p = (p + 1) % N;
    const buzz = 0.9 * (1 - Math.exp(-t / 0.25)) * Math.exp(-t / 1.6);
    out[i] = (y + buzz * y * y * y * 6) * Math.exp(-t / 2.2);
  }
  return { data: normalize(out, 0.9, sr), f0: sr / N };
}

/** Looping white noise. */
export function whiteNoise(sr, dur, { rand }) {
  const n = Math.ceil(sr * dur);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rand() * 2 - 1;
  return out;
}

/** Looping brown (red) noise: a leaky integral of white noise, deep rumble for fire, stone and thunder. */
export function brownNoise(sr, dur, { rand }) {
  const n = Math.ceil(sr * dur);
  const out = new Float32Array(n);
  let b = 0;
  for (let i = 0; i < n; i++) {
    b = (b + 0.02 * (rand() * 2 - 1)) * 0.998;
    out[i] = b;
  }
  // remove the DC drift so the loop point does not thump
  let mean = 0;
  for (let i = 0; i < n; i++) mean += out[i];
  mean /= n;
  for (let i = 0; i < n; i++) out[i] -= mean;
  const fade = Math.round(sr * 0.01);
  for (let i = 0; i < fade; i++) {
    out[i] *= i / fade;
    out[n - 1 - i] *= i / fade;
  }
  return normalize(out, 0.9, sr);
}

/** Crackle: sparse tiny bursts at random times (fire, lightning), loopable. rate = bursts per second. */
export function crackle(sr, dur, { rand, rate = 45 }) {
  const n = Math.ceil(sr * dur);
  const out = new Float32Array(n);
  let t = 0;
  while (true) {
    t += -Math.log(1 - rand() * 0.999) / rate;
    const i0 = Math.floor(t * sr);
    if (i0 >= n) break;
    const amp = rand() ** 2 * (rand() < 0.15 ? 1 : 0.45);
    const tau = sr * (0.0008 + rand() * 0.003);
    const len = Math.min(n - i0, Math.ceil(tau * 6));
    let prev = 0;
    for (let i = 0; i < len; i++) {
      const w = rand() * 2 - 1;
      out[i0 + i] += amp * (w - prev * 0.6) * Math.exp(-i / tau);
      prev = w;
    }
  }
  return normalize(out, 0.9, sr);
}

/**
 * A stereo reverb impulse response at the context rate: a short pre-delay, a few early reflections, then decorrelated noise decaying
 * over `rt60` seconds and darkening as it fades (stone hall / cavern). Returns [left, right].
 */
export function impulse(sr, seconds, { rand, rt60 = 2.4, predelay = 0.012, dark = 0.6 } = {}) {
  const n = Math.max(1, Math.ceil(sr * seconds));
  const pre = Math.round(sr * predelay);
  const chans = [new Float32Array(n), new Float32Array(n)];
  const k = 6.9 / rt60; // ln(1000): -60 dB at rt60
  const decay = Math.exp(-k / sr);
  const dSmooth = dark / (seconds * sr);
  for (const ch of chans) {
    let l = 0;
    let env = 1;
    let smooth = 0.9; // brighter early, darker late
    for (let i = pre; i < n; i++) {
      l += smooth * ((rand() * 2 - 1) - l);
      ch[i] = l * env;
      env *= decay;
      smooth = Math.max(0.04, smooth - dSmooth);
    }
    for (let e = 0; e < 6; e++) {
      const i = pre + Math.floor(rand() * sr * 0.08);
      if (i < n) ch[i] += (rand() < 0.5 ? -1 : 1) * (0.5 - e * 0.06);
    }
    normalize(ch, 0.5, sr);
  }
  return chans;
}

/**
 * Every cached buffer: name -> make(sr, rand) -> { data: Float32Array | [L, R], f0? }. The engine builds them lazily (and warms them
 * up a few per frame after the audio unlocks). rate: Hz to render at (default SR; the low, dark sounds need less), or 'context' = the\n * AudioContext's own rate (the convolver needs it).
 */
export const BUFFERS = Object.freeze({
  noise: { make: (sr, rand) => ({ data: whiteNoise(sr, 2, { rand }) }) },
  brown: { rate: 12000, make: (sr, rand) => ({ data: brownNoise(sr, 3, { rand }) }) },
  crackle: { make: (sr, rand) => ({ data: crackle(sr, 1.5, { rand }) }) },
  thud: {
    rate: 16000,
    make: (sr, rand) => ({ data: drum(sr, 0.5, 48, { rand, bend: 1.8, bendTau: 0.035, tau: 0.13, modes: [[1, 1], [2.1, 0.25, 0.5]], strike: 0.7, strikeTau: 0.004, strikeLp: 0.25 }) }),
  },
  clang: {
    make: (sr, rand) => ({
      data: modal(sr, 1.0, 560, [
        { r: 1, a: 1, tau: 0.5 }, { r: 1.58, a: 0.8, tau: 0.35 }, { r: 2.24, a: 0.6, tau: 0.28 }, { r: 2.92, a: 0.5, tau: 0.2 },
        { r: 3.73, a: 0.4, tau: 0.15 }, { r: 4.61, a: 0.3, tau: 0.1 }, { r: 5.83, a: 0.2, tau: 0.08 },
      ], { rand, strike: 0.9, strikeTau: 0.002, strikeLp: 0.8 }),
    }),
  },
  bellSmall: {
    make: (sr, rand) => ({
      data: modal(sr, 1.6, 880, [
        { r: 1, a: 1, tau: 0.9, beat: 2.1 }, { r: 2.76, a: 0.5, tau: 0.45 }, { r: 5.4, a: 0.25, tau: 0.22 }, { r: 8.93, a: 0.12, tau: 0.12 },
      ], { rand, strike: 0.15, strikeTau: 0.002, strikeLp: 0.9 }),
      f0: 880,
    }),
  },
  templeBell: {
    rate: 16000,
    make: (sr, rand) => ({
      data: modal(sr, 4.2, 440, [
        { r: 0.5, a: 0.35, tau: 3.5, beat: 1.3 }, { r: 1, a: 1, tau: 2.6, beat: 0.8 }, { r: 1.19, a: 0.55, tau: 2.0 }, { r: 1.5, a: 0.3, tau: 1.6 },
        { r: 2.0, a: 0.45, tau: 1.2 }, { r: 2.52, a: 0.2, tau: 0.8 }, { r: 2.98, a: 0.15, tau: 0.6 }, { r: 4.2, a: 0.08, tau: 0.35 },
      ], { rand, strike: 0.3, strikeTau: 0.002, strikeLp: 0.7 }),
      f0: 440,
    }),
  },
  gong: {
    rate: 16000,
    make: (sr, rand) => ({
      data: modal(sr, 6, 92, [
        { r: 1, a: 1, tau: 4.5, beat: 0.7 }, { r: 1.47, a: 0.7, tau: 3.8 }, { r: 1.98, a: 0.55, tau: 3.2 }, { r: 2.44, a: 0.5, tau: 2.8, bloom: 0.25 },
        { r: 2.93, a: 0.4, tau: 2.3, bloom: 0.3 }, { r: 3.55, a: 0.32, tau: 1.9, bloom: 0.35 }, { r: 4.21, a: 0.25, tau: 1.5, bloom: 0.4 },
        { r: 5.06, a: 0.18, tau: 1.1, bloom: 0.4 }, { r: 6.1, a: 0.12, tau: 0.8, bloom: 0.45 },
      ], { rand, strike: 0.6, strikeTau: 0.006, strikeLp: 0.2, attack: 0.004 }),
      f0: 92,
    }),
  },
  nagara: {
    rate: 16000,
    make: (sr, rand) => ({
      data: drum(sr, 1.4, 58, { rand, bend: 0.22, bendTau: 0.05, tau: 0.5, modes: [[1, 1], [1.59, 0.5, 0.6], [2.14, 0.35, 0.5], [2.3, 0.3, 0.45], [2.65, 0.25, 0.4], [2.92, 0.2, 0.35]], strike: 0.9, strikeTau: 0.008, strikeLp: 0.35 }),
    }),
  },
  // tabla (dayan tuned near 290 Hz, retuned by playbackRate to the theme's Sa) and mridangam
  na: {
    make: (sr, rand) => ({
      data: modal(sr, 0.6, 290, [{ r: 1, a: 1, tau: 0.32 }, { r: 2, a: 0.55, tau: 0.2 }, { r: 3, a: 0.35, tau: 0.13 }, { r: 4, a: 0.2, tau: 0.09 }, { r: 5.02, a: 0.1, tau: 0.06 }], { rand, strike: 0.35, strikeTau: 0.0015, strikeLp: 0.9 }),
      f0: 290,
    }),
  },
  tin: {
    make: (sr, rand) => ({ data: modal(sr, 0.7, 290, [{ r: 1, a: 1, tau: 0.45 }, { r: 2, a: 0.3, tau: 0.2 }, { r: 3, a: 0.12, tau: 0.1 }], { rand, strike: 0.1, strikeTau: 0.002, strikeLp: 0.6 }), f0: 290 }),
  },
  te: { make: (sr, rand) => ({ data: burst(sr, 0.08, { rand, tau: 0.012, lp: 0.7, hp: true, tone: 0.3, toneF: 870, toneTau: 0.012 }) }) },
  ke: { make: (sr, rand) => ({ data: burst(sr, 0.12, { rand, tau: 0.025, lp: 0.08, tone: 0.6, toneF: 110, toneTau: 0.03 }) }) },
  ge: { rate: 16000, make: (sr, rand) => ({ data: drum(sr, 0.9, 82, { rand, bend: 0.12, bendTau: 0.06, tau: 0.38, modes: [[1, 1], [2, 0.18, 0.6]], strike: 0.25, strikeTau: 0.004, strikeLp: 0.2 }) }) },
  thom: { rate: 16000, make: (sr, rand) => ({ data: drum(sr, 0.7, 62, { rand, bend: 0.3, bendTau: 0.03, tau: 0.3, modes: [[1, 1], [1.5, 0.2, 0.5]], strike: 0.5, strikeTau: 0.005, strikeLp: 0.25 }) }) },
  tanpura: { make: (sr, rand) => tanpura(sr, 4, 110, { rand }) },
  impulse: { rate: 'context', make: (sr, rand) => ({ data: impulse(sr, 2.2, { rand, rt60: 2.4 }) }) },
});
