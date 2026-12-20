// Eternal Wars audio (AUDIO agent): renders the cached sample buffers (buffers.js) off the main thread, so warming them never costs a
// frame. Message in: { names: [...], contextRate, seed }. Messages out, one per buffer as soon as it is ready (the music's first):
// { name, sr, f0, chans: [Float32Array...] } with the arrays transferred. A same-origin module worker (hub CSP: worker-src 'self').
import { BUFFERS, SR } from './buffers.js';
import { prng } from './theory.js';

self.onmessage = (ev) => {
  const { names = [], contextRate = 48000, seed = 1 } = ev.data || {};
  const rand = prng(seed);
  for (const name of names) {
    const spec = BUFFERS[name];
    if (!spec) continue;
    try {
      const sr = spec.rate === 'context' ? contextRate : spec.rate || SR;
      const made = spec.make(sr, rand);
      const chans = Array.isArray(made.data) ? made.data : [made.data];
      self.postMessage({ name, sr, f0: made.f0 || 0, chans }, chans.map((c) => c.buffer));
    } catch (err) {
      self.postMessage({ name, error: String(err?.message || err) });
    }
  }
};
