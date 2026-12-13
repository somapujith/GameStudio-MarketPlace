// Pre-rendered percussion strokes for the scheduled loops (the festival dhol of opsAudio.js, the evening tabla of ambience.js).
//
// Synthesised live, every stroke builds an oscillator or two, a noise source, a filter, gains and panners on the main thread (5 to 9 Web Audio nodes) and
// the loops play several strokes a second for minutes. A stroke bank renders each kind a few times through an OfflineAudioContext with the SAME recipe
// (the rendering runs off the main thread; the noise of every take starts somewhere else, like the live strokes), then every stroke is one
// AudioBufferSource (plus one GainNode when the loop's level is not 1) on the same schedule.
//
//   const bank = createStrokeBank({ ctx, offline, kinds: ['dum', 'ta'], takes: 3, seconds: 0.42, render: (synth, kind) => dhol(synth, 0, kind, V, -0.25) });
//   bank.ask();                         // renders one more take (call it from the scheduler tick: one small graph per tick, never one hitch)
//   bank.play(kind, t, dest, gain)      // true when a rendered take was scheduled, false when none is ready (synthesise that stroke live)
//
// `offline(channels, length, rate)` makes an OfflineAudioContext (null / missing: nothing is ever rendered and every stroke stays live). `rng` picks a take.
import { createSynth } from '@/lib/soundscape/synth.js';

export const defaultOffline = () => {
  const OAC = typeof globalThis !== 'undefined' ? globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext : null;
  return OAC ? (channels, length, rate) => new OAC(channels, length, rate) : null;
};

export function createStrokeBank({ ctx, offline = null, kinds = [], takes = 3, seconds = 0.4, render, rng = Math.random }) {
  const bank = {}; // kind -> [AudioBuffer]
  let asked = 0;
  let disposed = false;
  const total = kinds.length * takes;
  return {
    /** Renders the next take (one per call). */
    ask() {
      if (!offline || disposed || asked >= total) return;
      const kind = kinds[asked % kinds.length];
      asked++;
      try {
        const rate = ctx.sampleRate || 44100;
        const oc = offline(2, Math.ceil(seconds * rate), rate);
        if (!oc) return;
        render(createSynth(oc, oc.destination, { sources: 0, loud: 0, end: 0, onIdle: null }), kind);
        Promise.resolve(oc.startRendering())
          .then((buf) => {
            if (!disposed && buf) (bank[kind] ||= []).push(buf);
          })
          .catch(() => {});
      } catch {
        /* no offline rendering here: the strokes stay live */
      }
    },
    /** One stroke from its rendered takes, at `gain` (1: straight into `dest`). False when no take of that kind is ready. */
    play(kind, t, dest, gain = 1) {
      const list = bank[kind];
      if (!list || !list.length) return false;
      const src = ctx.createBufferSource();
      src.buffer = list[Math.floor(rng() * list.length) % list.length];
      let g = null;
      if (gain !== 1) {
        g = ctx.createGain();
        g.gain.value = gain;
        g.connect(dest);
        src.connect(g);
      } else src.connect(dest);
      src.onended = () => {
        try {
          src.disconnect();
          g?.disconnect();
        } catch {
          /* already gone */
        }
      };
      src.start(t);
      src.stop(t + (src.buffer.duration || seconds)); // (a buffer source ends with its buffer anyway; said so the nodes are always freed)
      return true;
    },
    /** How many takes are ready, by kind. */
    ready: () => Object.fromEntries(kinds.map((k) => [k, bank[k]?.length || 0])),
    dispose() {
      disposed = true;
    },
  };
}
