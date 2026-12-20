// Eternal Wars audio (AUDIO agent): the Web Audio graph and the small synthesis toolkit every cue uses.
//
//   cue voices -> [pan] -> sfx bus -> sfx duck --------------------------\
//   ui voices  ---------> ui bus (sfx level, never ducked) ------------> master -> compressor -> speakers
//   music themes -------> music bus -> music duck -----------------------/
//   sfx duck + music duck -> sends -> convolver (stone hall / cavern) -> verb return -> master      (not on the low tier)
//
// The AudioContext is created only on unlock() (a user gesture), so the browser never logs an autoplay warning. Buffers from
// buffers.js are rendered lazily and warmed up a little per frame. Every sound effect goes through the voice pool (voices.js).
import { BUFFERS, SR } from './buffers.js';
import { busGains, voiceCapFor } from './mixer.js';
import { prng } from './theory.js';
import { createThrottle, createVoicePool } from './voices.js';
import { THROTTLE } from './sfxMap.js';

/** Buffers the music needs before it starts (warmed first, one per frame, so the first notes cost no frame spike). */
export const MUSIC_BUFFERS = Object.freeze(['noise', 'tanpura', 'gong', 'templeBell']);
/** Buffers warmed in this order after the unlock: the music's, then the reverb, then what combat needs first. */
export const WARM_ORDER = Object.freeze([...MUSIC_BUFFERS, 'impulse', 'thud', 'brown', 'clang', 'bellSmall', 'na', 'ge', 'tin', 'te', 'ke', 'thom', 'crackle', 'nagara']);

/** Linear resampling by a factor k (out length = in length * k). */
export function resample(d, k) {
  const n = Math.max(1, Math.round(d.length * k));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / k;
    const j = Math.floor(x);
    const f = x - j;
    out[i] = (d[j] || 0) * (1 - f) + (d[j + 1] || 0) * f;
  }
  return out;
}

/** Reverb send per realm (the hall of Yama is a vast stone hall; Paataala a cavern). */
const VERB = { hall: { music: 0.32, sfx: 0.2, ret: 0.5 }, paataala: { music: 0.38, sfx: 0.24, ret: 0.55 }, default: { music: 0.3, sfx: 0.18, ret: 0.5 } };

export function createEngine({ tier = 'medium', seed = 1, cues = {}, AudioContextClass = null, useWorker = true } = {}) {
  const rand = prng(seed ^ 0xa0d10);
  const clockMs = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  const buffers = new Map(); // name -> { buffer, f0 }
  const pool = createVoicePool(voiceCapFor(tier));
  const throttle = createThrottle(THROTTLE);
  const counts = {}; // cue -> times played
  let ac = null;
  let g = null; // the graph's nodes
  let curTier = tier;
  let verbOn = false;
  let levels = { master: 0.64, music: 0.36, sfx: 0.81 };
  let duck = { music: 1, sfx: 1 };
  let realm = 'hall';
  let meterBuf = null;
  let closed = false;

  function ensure() {
    if (ac) return true;
    if (closed) return false;
    const AC = AudioContextClass || (typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null);
    if (!AC) return false;
    try {
      ac = new AC({ latencyHint: 'interactive' });
    } catch {
      return false;
    }
    build();
    startWorker();
    return true;
  }

  function build() {
    const gn = (v, to) => {
      const n = ac.createGain();
      n.gain.value = v;
      if (to) n.connect(to);
      return n;
    };
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    comp.connect(ac.destination);
    const master = gn(levels.master, comp);
    const musicDuck = gn(duck.music, master);
    const sfxDuck = gn(duck.sfx, master);
    const music = gn(levels.music, musicDuck);
    const sfx = gn(levels.sfx, sfxDuck);
    const ui = gn(levels.sfx, master);
    const verbRet = gn(VERB.hall.ret, master);
    const musicSend = gn(VERB.hall.music);
    const sfxSend = gn(VERB.hall.sfx);
    musicDuck.connect(musicSend);
    sfxDuck.connect(sfxSend);
    const analyser = ac.createAnalyser();
    analyser.fftSize = 1024;
    master.connect(analyser);
    g = { comp, master, music, musicDuck, sfx, sfxDuck, ui, verbRet, musicSend, sfxSend, analyser, convolver: null };
  }

  // ------------------------------------------------------------ buffers: rendered in a worker (off the main thread), else here
  let worker = null;
  let workerState = 'off'; // 'off' (none / not started) | 'on' (rendering) | 'done' | 'failed'
  let workerStart = 0;

  function addBuffer(name, chans, sr, f0) {
    let buf;
    try {
      buf = ac.createBuffer(chans.length, chans[0].length, sr);
    } catch {
      // an older browser that only takes rates near its own (old Safari: 22.05-96 kHz): resample to the context rate
      const k = ac.sampleRate / sr;
      chans = chans.map((d) => resample(d, k));
      sr = ac.sampleRate;
      buf = ac.createBuffer(chans.length, chans[0].length, sr);
    }
    chans.forEach((d, i) => (buf.copyToChannel ? buf.copyToChannel(d, i) : buf.getChannelData(i).set(d)));
    const entry = { buffer: buf, f0: f0 || 0 };
    buffers.set(name, entry);
    return entry;
  }

  function stopWorker(state) {
    workerState = state;
    try {
      worker?.terminate();
    } catch {
      /* gone */
    }
    worker = null;
  }

  function startWorker() {
    if (!useWorker || typeof Worker === 'undefined') return;
    const pending = new Set(WARM_ORDER.filter((n) => !buffers.has(n)));
    try {
      worker = new Worker(new URL('./bufferWorker.js', import.meta.url), { type: 'module' });
    } catch {
      stopWorker('failed');
      return;
    }
    workerState = 'on';
    workerStart = clockMs();
    worker.onmessage = (ev) => {
      const { name, sr, f0, chans, error } = ev.data || {};
      pending.delete(name);
      if (!error && ac && chans?.length && !buffers.has(name)) {
        try {
          addBuffer(name, chans, sr, f0);
        } catch {
          /* closed context: ignore */
        }
      }
      if (!pending.size) stopWorker('done');
      syncVerb();
    };
    worker.onerror = (ev) => {
      ev?.preventDefault?.();
      stopWorker('failed'); // the main-thread warm-up takes over
    };
    worker.postMessage({ names: [...pending], contextRate: ac.sampleRate, seed: (seed ^ 0x77) >>> 0 });
  }

  /** Reverb on (medium / high) or off (low tier): the sends are disconnected so the convolver idles. */
  function syncVerb() {
    if (!g) return;
    const want = curTier !== 'low';
    if (want === verbOn) return;
    if (want) {
      if (!g.convolver) {
        const ir = buffers.get('impulse') || (workerState === 'on' ? null : buffer('impulse')); // the worker delivers it soon
        if (!ir) return;
        g.convolver = ac.createConvolver();
        g.convolver.normalize = true;
        g.convolver.buffer = ir.buffer;
        g.convolver.connect(g.verbRet);
      }
      g.musicSend.connect(g.convolver);
      g.sfxSend.connect(g.convolver);
    } else {
      try {
        g.musicSend.disconnect();
        g.sfxSend.disconnect();
      } catch {
        /* not connected */
      }
    }
    verbOn = want;
  }

  /** A cached AudioBuffer (rendered on first use): { buffer, f0 } or null. */
  function buffer(name) {
    const have = buffers.get(name);
    if (have) return have;
    const spec = BUFFERS[name];
    if (!spec || !ac) return null;
    const sr = spec.rate === 'context' ? ac.sampleRate : spec.rate || SR;
    const made = spec.make(sr, rand);
    return addBuffer(name, Array.isArray(made.data) ? made.data : [made.data], sr, made.f0);
  }

  let warmMaxMs = 0;

  /**
   * Called once per frame. While the worker renders, nothing to do here (a watchdog falls back after 6 s); without a worker, render
   * missing buffers on the main thread for up to `budgetMs` (always at least one).
   */
  function warm(budgetMs = 2) {
    if (!ac) return 0;
    if (workerState === 'on') {
      if (clockMs() - workerStart > 6000) stopWorker('failed');
      else return 0;
    }
    const t0 = clockMs();
    let made = 0;
    for (const name of WARM_ORDER) {
      if (buffers.has(name)) continue;
      if (name === 'impulse' && curTier === 'low') continue;
      buffer(name);
      made++;
      if (typeof performance === 'undefined' || clockMs() - t0 >= budgetMs) break;
    }
    if (made) {
      warmMaxMs = Math.max(warmMaxMs, clockMs() - t0);
      syncVerb();
    }
    return made;
  }

  const ramp = (param, v, tau = 0.08) => {
    if (!ac) return;
    try {
      param.setTargetAtTime(v, ac.currentTime, tau);
    } catch {
      param.value = v;
    }
  };

  // ------------------------------------------------------------ the synthesis toolkit (cues use these through `e`)
  const e = {
    rand,
    get ac() {
      return ac;
    },
    get tier() {
      return curTier;
    },
    get musicIn() {
      return g?.music;
    },
    get sfxIn() {
      return g?.sfx;
    },
    now: () => (ac ? ac.currentTime : 0),
    gain(v = 1) {
      const n = ac.createGain();
      n.gain.value = v;
      return n;
    },
    filter(type, f, Q = 1) {
      const n = ac.createBiquadFilter();
      n.type = type;
      n.frequency.value = f;
      n.Q.value = Q;
      return n;
    },
    /** A gain with an attack / hold / exponential-decay envelope starting at t. */
    env(t, attack, peak, hold, tau) {
      const n = ac.createGain();
      const p = n.gain;
      p.setValueAtTime(0, t);
      p.linearRampToValueAtTime(peak, t + Math.max(0.0005, attack));
      if (hold > 0) p.setValueAtTime(peak, t + attack + hold);
      p.setTargetAtTime(0, t + attack + hold, Math.max(0.002, tau));
      return n;
    },
    /** An oscillator running t .. t+dur, owned by the voice (stopped with it). */
    osc(v, type, f, t, dur) {
      const o = ac.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      o.start(t);
      o.stop(t + dur);
      v?.track(o);
      return o;
    },
    /** A looping noise source ('noise' white, 'brown', 'crackle') from a random point, t .. t+dur. */
    noise(v, t, dur, kind = 'noise', rate = 1) {
      const b = buffer(kind) || buffer('noise');
      const s = ac.createBufferSource();
      s.buffer = b.buffer;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start(t, rand() * b.buffer.duration * 0.9);
      s.stop(t + dur);
      v?.track(s);
      return s;
    },
    /** A cached buffer played once at `rate` from t (null if it cannot be made). */
    buf(v, name, t, rate = 1) {
      const b = buffer(name);
      if (!b) return null;
      const s = ac.createBufferSource();
      s.buffer = b.buffer;
      s.playbackRate.value = rate;
      s.start(t);
      v?.track(s);
      return s;
    },
    /** f0 of a pitched buffer (tanpura, bells), to retune it with playbackRate. */
    f0Of: (name) => buffer(name)?.f0 || 0,
    /** The cached { buffer, f0 } (rendered now if missing). */
    buffer: (name) => buffer(name),
    /** Connect nodes in a row; returns the last. Null entries are skipped (a buffer that could not be made). */
    chain(...nodes) {
      const list = nodes.filter(Boolean);
      for (let i = 0; i < list.length - 1; i++) list[i].connect(list[i + 1]);
      return list[list.length - 1];
    },
    /** A one-shot played from a cached buffer straight into the voice: buffer -> gain -> out. */
    hitBuf(v, name, t, rate = 1, gainV = 1) {
      const s = e.buf(v, name, t, rate);
      if (!s) return null;
      const n = e.gain(gainV);
      s.connect(n);
      n.connect(v.out);
      return s;
    },
  };

  /** Make a voice: an output gain (+ pan) on a bus, registered in the pool. Null when the pool refuses it. */
  function voice({ bus = 'sfx', priority = 1, dur = 0.5, gain = 1, pan = 0 }) {
    const t = ac.currentTime + 0.005;
    const sources = [];
    const out = ac.createGain();
    out.gain.value = gain;
    let tail = out;
    if (pan && ac.createStereoPanner) {
      const p = ac.createStereoPanner();
      p.pan.value = pan;
      out.connect(p);
      tail = p;
    }
    const stop = (now) => {
      try {
        out.gain.cancelScheduledValues(now);
        out.gain.setTargetAtTime(0, now, 0.012);
      } catch {
        /* gone */
      }
      for (const s of sources) {
        try {
          s.stop(now + 0.06);
        } catch {
          /* already stopped */
        }
      }
    };
    const id = pool.acquire({ priority, now: t, dur, stop });
    if (!id) return null;
    tail.connect(bus === 'ui' ? g.ui : g.sfx);
    return { id, t, out, track: (s) => sources.push(s) };
  }

  /** Play a cue spec from sfxMap.cueFor (or the debug hook). Returns true when it sounded. */
  function play(spec) {
    if (!ac || !g || !spec) return false;
    const c = cues[spec.cue];
    if (!c) return false;
    if (!throttle.allow(spec.key || spec.cue, ac.currentTime)) return false;
    const args = spec.args || {};
    const dur = typeof c.dur === 'function' ? c.dur(args, e) : c.dur;
    const v = voice({ bus: spec.bus, priority: spec.priority, dur, gain: (spec.gain ?? 1) * (c.gain ?? 1), pan: spec.pan || 0 });
    if (!v) return false;
    try {
      c.play(e, v, v.t, args);
    } catch (err) {
      pool.release(v.id);
      console.error(`[eternal-wars] audio cue "${spec.cue}" failed`, err);
      return false;
    }
    counts[spec.cue] = (counts[spec.cue] || 0) + 1;
    return true;
  }

  return {
    e,
    pool,
    throttle,
    ensure,
    play,
    warm,
    buffer,
    /** Are all these buffers rendered already? */
    has: (names) => names.every((n) => buffers.has(n)),
    get ready() {
      return !!g;
    },
    get ac() {
      return ac;
    },
    running: () => !!ac && ac.state === 'running',
    now: () => (ac ? ac.currentTime : 0),
    setTier(t) {
      if (!t || t === curTier) return;
      curTier = t;
      pool.max = voiceCapFor(t);
      syncVerb();
    },
    setLevels(settings) {
      levels = busGains(settings);
      if (!g) return;
      ramp(g.master.gain, levels.master);
      ramp(g.music.gain, levels.music);
      ramp(g.sfx.gain, levels.sfx);
      ramp(g.ui.gain, levels.sfx);
    },
    setDuck(d) {
      if (!d || (d.music === duck.music && d.sfx === duck.sfx)) return;
      duck = { music: d.music, sfx: d.sfx };
      if (!g) return;
      ramp(g.musicDuck.gain, duck.music, 0.25);
      ramp(g.sfxDuck.gain, duck.sfx, 0.12);
    },
    setRealm(r) {
      realm = r || 'hall';
      if (!g) return;
      const v = VERB[realm] || VERB.default;
      ramp(g.musicSend.gain, v.music, 0.5);
      ramp(g.sfxSend.gain, v.sfx, 0.5);
      ramp(g.verbRet.gain, v.ret, 0.5);
    },
    suspend() {
      if (ac && ac.state === 'running') ac.suspend().catch(() => {});
    },
    resume() {
      if (ac && ac.state !== 'running' && ac.state !== 'closed') ac.resume().catch(() => {});
    },
    /** Peak level on the master over the last ~20 ms (0..1), for the debug hook. */
    meter() {
      if (!g) return 0;
      meterBuf = meterBuf || new Float32Array(g.analyser.fftSize);
      g.analyser.getFloatTimeDomainData(meterBuf);
      let m = 0;
      for (let i = 0; i < meterBuf.length; i++) m = Math.max(m, Math.abs(meterBuf[i]));
      return m;
    },
    stats() {
      const now = ac ? ac.currentTime : 0;
      return {
        context: ac ? ac.state : 'none',
        sampleRate: ac ? ac.sampleRate : 0,
        tier: curTier,
        levels: { ...levels },
        duck: { ...duck },
        realm,
        reverb: verbOn,
        voices: pool.active(now),
        maxVoices: pool.max,
        played: pool.stats.played,
        stolen: pool.stats.stolen,
        rejected: pool.stats.rejected,
        throttled: { ...throttle.dropped },
        cues: { ...counts },
        buffers: buffers.size,
        worker: workerState,
        warmMaxMs: Math.round(warmMaxMs * 10) / 10,
      };
    },
    close() {
      closed = true;
      if (worker) stopWorker('off');
      pool.clear(ac ? ac.currentTime : 0);
      if (ac && ac.state !== 'closed') ac.close().catch(() => {});
      ac = null;
      g = null;
      buffers.clear();
    },
  };
}
