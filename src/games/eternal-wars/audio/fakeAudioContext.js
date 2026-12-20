// TEST HELPER (never imported by the game): a strict stand-in AudioContext for node tests. It enforces the rules a browser enforces
// (finite parameter values, exponential ramps to > 0, sources started once and stopped only after a start, connect to a real node)
// and counts nodes, sources and connections so tests can check voice limits and cleanup. currentTime is moved by hand: ac.advance(s).

class Param {
  constructor(ac, v = 0) {
    this.ac = ac;
    this.value = v;
    this.events = 0;
  }
  check(v, t) {
    if (!Number.isFinite(v)) throw new TypeError(`non-finite AudioParam value ${v}`);
    if (!Number.isFinite(t) || t < 0) throw new RangeError(`bad AudioParam time ${t}`);
    this.events++;
    this.ac.paramEvents++;
  }
  setValueAtTime(v, t) {
    this.check(v, t);
    this.value = v;
    return this;
  }
  linearRampToValueAtTime(v, t) {
    this.check(v, t);
    this.value = v;
    return this;
  }
  exponentialRampToValueAtTime(v, t) {
    this.check(v, t);
    if (!(v > 0) && !(v < 0)) throw new RangeError('exponential ramp to 0');
    this.value = v;
    return this;
  }
  setTargetAtTime(v, t, tau) {
    this.check(v, t);
    if (!Number.isFinite(tau) || tau < 0) throw new RangeError(`bad time constant ${tau}`);
    this.value = v;
    return this;
  }
  cancelScheduledValues(t) {
    if (!Number.isFinite(t)) throw new RangeError('bad cancel time');
    return this;
  }
}

class Node {
  constructor(ac, kind) {
    this.ac = ac;
    this.kind = kind;
    this.outs = new Set();
    ac.nodes++;
    ac.byKind[kind] = (ac.byKind[kind] || 0) + 1;
  }
  connect(n) {
    if (!n || !(n instanceof Node || n instanceof Param)) throw new TypeError(`${this.kind}.connect to a non-node`);
    if (n.ac && n.ac !== this.ac) throw new Error('InvalidAccessError: another context');
    this.outs.add(n);
    this.ac.connections++;
    return n;
  }
  disconnect() {
    this.outs.clear();
  }
}

class Source extends Node {
  constructor(ac, kind) {
    super(ac, kind);
    this.startedAt = null;
    this.stoppedAt = null;
  }
  start(t = 0, offset = 0) {
    if (this.startedAt !== null) throw new Error('InvalidStateError: start called twice');
    if (!Number.isFinite(t) || t < 0 || !Number.isFinite(offset) || offset < 0) throw new RangeError('bad start');
    this.startedAt = t;
    this.ac.sources.push(this);
  }
  stop(t = 0) {
    if (this.startedAt === null) throw new Error('InvalidStateError: stop before start');
    if (!Number.isFinite(t) || t < 0) throw new RangeError('bad stop');
    this.stoppedAt = t;
  }
}

export class FakeAudioContext {
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 48000;
    this.state = 'suspended';
    this.nodes = 0;
    this.connections = 0;
    this.paramEvents = 0;
    this.byKind = {};
    this.sources = [];
    this.destination = new Node(this, 'destination');
    FakeAudioContext.instances.push(this);
  }
  advance(s) {
    this.currentTime += s;
  }
  /** Sources started and not yet stopped (or stopped in the future) at the current time. */
  playing() {
    return this.sources.filter((s) => s.startedAt <= this.currentTime && (s.stoppedAt === null || s.stoppedAt > this.currentTime)).length;
  }
  createGain() {
    const n = new Node(this, 'gain');
    n.gain = new Param(this, 1);
    return n;
  }
  createBiquadFilter() {
    const n = new Node(this, 'biquad');
    n.type = 'lowpass';
    n.frequency = new Param(this, 350);
    n.Q = new Param(this, 1);
    return n;
  }
  createOscillator() {
    const n = new Source(this, 'oscillator');
    n.type = 'sine';
    n.frequency = new Param(this, 440);
    n.detune = new Param(this, 0);
    return n;
  }
  createBufferSource() {
    const n = new Source(this, 'bufferSource');
    n.buffer = null;
    n.loop = false;
    n.playbackRate = new Param(this, 1);
    const start = n.start.bind(n);
    n.start = (t, offset) => {
      if (!n.buffer) throw new Error('buffer source without a buffer');
      start(t, offset);
    };
    return n;
  }
  createBuffer(channels, length, sampleRate) {
    if (!(channels >= 1) || !(length >= 1) || !(sampleRate >= 3000)) throw new Error('NotSupportedError: createBuffer');
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      numberOfChannels: channels, length, sampleRate, duration: length / sampleRate,
      copyToChannel: (src, ch) => data[ch].set(src),
      getChannelData: (ch) => data[ch],
    };
  }
  createDynamicsCompressor() {
    const n = new Node(this, 'compressor');
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param(this, 0);
    return n;
  }
  createStereoPanner() {
    const n = new Node(this, 'panner');
    n.pan = new Param(this, 0);
    return n;
  }
  createDelay() {
    const n = new Node(this, 'delay');
    n.delayTime = new Param(this, 0);
    return n;
  }
  createConvolver() {
    const n = new Node(this, 'convolver');
    let buf = null;
    Object.defineProperty(n, 'buffer', {
      get: () => buf,
      set: (b) => {
        if (b && b.sampleRate !== this.sampleRate) throw new Error('NotSupportedError: convolver buffer rate must match the context');
        buf = b;
      },
    });
    n.normalize = true;
    return n;
  }
  createAnalyser() {
    const n = new Node(this, 'analyser');
    n.fftSize = 2048;
    n.getFloatTimeDomainData = (arr) => arr.fill(0);
    return n;
  }
  resume() {
    if (this.state !== 'closed') this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    if (this.state !== 'closed') this.state = 'suspended';
    return Promise.resolve();
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
}
FakeAudioContext.instances = [];
