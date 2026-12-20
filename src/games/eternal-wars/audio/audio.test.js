import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEvents } from '../game/events.js';
import { FakeAudioContext } from './fakeAudioContext.js';
import { installAudio } from './index.js';
import { CUES } from './synth.js';

function setup({ tier = 'medium', settings = null, AC = FakeAudioContext } = {}) {
  const events = createEvents();
  const frames = [];
  const store = { settings };
  const ctx = {
    seed: 7,
    emit: (t, d) => events.emit(t, d),
    on: (t, fn) => events.on(t, fn),
    state: { paused: false, menu: null, chamber: { realm: 'hall' } },
    quality: { tier, reducedMotion: false },
    save: { get: (k, fb = null) => store[k] ?? fb, set: (k, v) => (store[k] = v) },
    sim: { state: { player: { x: 0, z: 0, hp: 100, maxHp: 100, action: 'idle', charge: 0 }, enemies: [] } },
    run: { state: { phase: 'title' } },
    addFrame(fn) {
      frames.push(fn);
      return () => frames.splice(frames.indexOf(fn), 1);
    },
  };
  const audio = installAudio(ctx, { AudioContextClass: AC });
  const ac = () => FakeAudioContext.instances[FakeAudioContext.instances.length - 1];
  const frame = (dt = 1 / 30) => {
    ac()?.advance(dt);
    for (const f of [...frames]) f(dt, 1);
  };
  const run = (seconds, dt = 1 / 30) => {
    for (let t = 0; t < seconds; t += dt) frame(dt);
  };
  return { ctx, audio, frame, run, ac, store, frames };
}

let errors;
beforeEach(() => {
  FakeAudioContext.instances.length = 0;
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  errors.mockRestore();
});

describe('installAudio', () => {
  it('makes no AudioContext and no sound until unlocked', () => {
    const { ctx, audio } = setup();
    ctx.emit('swing', { combo: 1 });
    expect(FakeAudioContext.instances.length).toBe(0);
    expect(ctx.audio.state().unlocked).toBe(false);
    expect(ctx.audio.unlock()).toBe(true);
    expect(FakeAudioContext.instances.length).toBe(1);
    expect(ctx.audio.state().context).toBe('running');
    ctx.emit('swing', { combo: 1 });
    expect(ctx.audio.state().cues.swing).toBe(1);
    audio.dispose();
  });

  it('plays every cue, with every variant, within the browser rules (no throw, no console error)', () => {
    const { ctx, audio, frame } = setup({ tier: 'high' });
    ctx.audio.unlock();
    const variants = {
      swing: [{ combo: 1, pitch: 1 }, { combo: 3, heavy: true, pitch: 1.42 }],
      hit: ['physical', 'fire', 'lightning', 'water', 'shadow'].map((element) => ({ element, heavy: element === 'fire', crit: element === 'water' })),
      hitPlayer: [{ element: 'physical' }, { element: 'shadow', heavy: true }],
      kill: [{}, { boss: true }],
      dash: [{}, { kind: 'fire' }, { kind: 'water' }, { kind: 'shadow' }],
      cast: ['bolt', 'lightning', 'fire', 'wave', 'shadow'].map((kind) => ({ kind })),
      slam: [{ charge: 0 }, { charge: 1 }],
      hurt: [{ low: false }, { low: true }],
      zone: ['fire', 'water', 'shadow', 'venom', 'lightning', 'quake'].map((kind) => ({ kind })),
      blessing: ['indra', 'agni', 'varuna', 'vishasura', 'other'].map((giver) => ({ giver })),
      pickup: [{ kind: 'gems' }, { kind: 'lotus' }],
      blip: ['yama', 'vishasura', 'chitragupta', 'prince'].map((speaker) => ({ speaker })),
      descent: [{ dur: 1.6 }],
      rebirth: [{ dur: 1.2 }],
      whoosh: [{ dur: 0.45 }],
      gong: [{}, { rate: 1.3 }],
      impact: [{ weight: 'light' }, { weight: 'heavy' }, { weight: 'veryHeavy' }],
      lastKill: [{}, { boss: true }],
    };
    for (const name of Object.keys(CUES)) {
      for (const args of variants[name] || [{}]) {
        expect(ctx.audio.play(name, args), `${name} ${JSON.stringify(args)}`).toBe(true);
        frame(0.25);
      }
    }
    expect(errors).not.toHaveBeenCalled();
    expect(Object.keys(ctx.audio.state().cues).sort()).toEqual(Object.keys(CUES).sort());
    audio.dispose();
  });

  it('a storm of a dozen heavy hits in one step stays within the voice cap', () => {
    const { ctx, audio, frame, ac } = setup({ tier: 'low' });
    ctx.audio.unlock();
    frame();
    const before = ac().sources.length;
    for (let i = 0; i < 12; i++) {
      ctx.emit('hit', { target: 'enemy', id: `e${i}`, x: i - 6, z: 0, heavy: true, element: 'fire' });
      ctx.emit('kill', { id: `e${i}`, x: i - 6, z: 0 });
      ctx.emit('spawn', { id: `n${i}`, x: 0, z: 0 });
      ctx.emit('telegraph', { id: `n${i}`, x: 0, z: 0 });
    }
    const s = ctx.audio.state();
    expect(s.voices).toBeLessThanOrEqual(s.maxVoices);
    expect(s.maxVoices).toBe(10);
    expect(s.throttled.hit).toBeGreaterThan(0);
    expect(s.cues.hit).toBe(3);
    expect(s.cues.tick).toBe(1);
    // a bounded amount of new sources, not 48 events' worth
    expect(ac().sources.length - before).toBeLessThan(40);
    audio.dispose();
  });

  it('mixer levels come from the save, then live settings events', () => {
    const { ctx, audio, store } = setup({ settings: { volume: 1, music: 0.5, sfx: 1 } });
    ctx.audio.unlock();
    let s = ctx.audio.state();
    expect(s.levels.master).toBeCloseTo(1, 6);
    expect(s.levels.music).toBeCloseTo(0.25, 6);
    ctx.emit('settings', { music: 0 });
    expect(ctx.audio.state().levels.music).toBe(0);
    expect(ctx.audio.state().levels.sfx).toBeCloseTo(1, 6);
    store.settings = { volume: 0.5, music: 1, sfx: 0.2 };
    ctx.emit('settings', {}); // no payload: re-read the save
    s = ctx.audio.state();
    expect(s.levels.master).toBeCloseTo(0.25, 6);
    expect(s.levels.sfx).toBeCloseTo(0.04, 6);
    ctx.emit('settings', { settings: { volume: 0 } });
    expect(ctx.audio.state().levels.master).toBe(0);
    audio.dispose();
  });

  it('defaults to 0.8 / 0.6 / 0.9 with nothing saved', () => {
    const { ctx, audio } = setup();
    ctx.audio.unlock();
    expect(ctx.audio.state().settings).toMatchObject({ volume: 0.8, music: 0.6, sfx: 0.9 });
    audio.dispose();
  });

  it('ducks under the pause and dialogue menus (dialogue: music down, not off)', () => {
    const { ctx, audio, frame } = setup();
    ctx.audio.unlock();
    frame();
    expect(ctx.audio.state().duck).toEqual({ music: 1, sfx: 1 });
    ctx.state.menu = 'dialogue';
    ctx.emit('menu', { name: 'dialogue' });
    const d = ctx.audio.state().duck;
    expect(d.music).toBeGreaterThan(0);
    expect(d.music).toBeLessThan(1);
    ctx.state.menu = 'pause';
    frame();
    expect(ctx.audio.state().duck.music).toBeLessThan(d.music);
    ctx.state.menu = null;
    frame();
    expect(ctx.audio.state().duck).toEqual({ music: 1, sfx: 1 });
    audio.dispose();
  });

  it('player death sinks the music until the next chamber loads', () => {
    const { ctx, audio, frame } = setup();
    ctx.audio.unlock();
    ctx.emit('player-dead', { x: 0, z: 0 });
    frame();
    expect(ctx.audio.state().duck.music).toBeLessThanOrEqual(0.3);
    expect(ctx.audio.state().cues.gong).toBe(1);
    ctx.emit('chamber', { chamber: { realm: 'hall' } });
    frame();
    expect(ctx.audio.state().duck.music).toBe(1);
    audio.dispose();
  });

  it('music: title -> hall -> Paataala, crossfading, the drums following the enemies alive', () => {
    const { ctx, audio, run } = setup({ tier: 'high' });
    ctx.audio.unlock();
    run(3);
    let m = ctx.audio.state().music;
    expect(m.theme).toBe('title');
    expect(m.stats.plucks).toBeGreaterThan(2);
    expect(m.stats.notes).toBeGreaterThan(0);

    ctx.run.state.phase = 'hall';
    run(0.5);
    m = ctx.audio.state().music;
    expect(m.theme).toBe('hall');
    expect(m.leaving).toEqual(['title']);
    run(4);
    m = ctx.audio.state().music;
    expect(m.leaving).toEqual([]);
    expect(m.stats.strokes).toBe(0); // no tabla in the hall

    ctx.run.state.phase = 'chamber';
    ctx.state.chamber = { realm: 'paataala' };
    ctx.emit('chamber', { chamber: ctx.state.chamber });
    run(3);
    m = ctx.audio.state().music;
    expect(m.theme).toBe('paataala');
    expect(m.intensity).toBe(0);
    expect(m.stats.strokes).toBe(0); // calm: no drums yet

    ctx.sim.state.enemies = Array.from({ length: 6 }, (_, i) => ({ id: `e${i}`, alive: true }));
    run(4);
    m = ctx.audio.state().music;
    expect(m.intensity).toBeGreaterThan(0.9);
    const strokes = m.stats.strokes;
    expect(strokes).toBeGreaterThan(8);

    for (const e of ctx.sim.state.enemies) e.alive = false;
    run(1);
    expect(ctx.audio.state().music.intensity).toBeLessThan(0.9);
    run(20);
    m = ctx.audio.state().music;
    expect(m.intensity).toBe(0);
    expect(m.stats.skipped).toBe(0);
    expect(errors).not.toHaveBeenCalled();
    audio.dispose();
  });

  it('more enemies alive -> more drum strokes per second', () => {
    const rate = (n) => {
      FakeAudioContext.instances.length = 0;
      const { ctx, audio, run } = setup({ tier: 'high' });
      ctx.audio.unlock();
      ctx.run.state.phase = 'chamber';
      ctx.state.chamber = { realm: 'paataala' };
      ctx.sim.state.enemies = Array.from({ length: n }, (_, i) => ({ id: `e${i}`, alive: true }));
      run(8); // settle
      const a = ctx.audio.state().music.stats.strokes;
      run(12);
      const b = ctx.audio.state().music.stats.strokes;
      audio.dispose();
      return (b - a) / 12;
    };
    const r1 = rate(1);
    const r3 = rate(3);
    const r6 = rate(6);
    expect(r1).toBeGreaterThan(0);
    expect(r3).toBeGreaterThan(r1);
    expect(r6).toBeGreaterThan(r3);
  });

  it('the low tier: fewer voices, no reverb, drums capped', () => {
    const { ctx, audio, run } = setup({ tier: 'low' });
    ctx.audio.unlock();
    run(1);
    let s = ctx.audio.state();
    expect(s.maxVoices).toBe(10);
    expect(s.reverb).toBe(false);
    ctx.quality.tier = 'high';
    run(1);
    s = ctx.audio.state();
    expect(s.maxVoices).toBe(26);
    expect(s.reverb).toBe(true);
    audio.dispose();
  });

  it('warms every buffer within a few frames, a little each frame', () => {
    const { ctx, audio, frame } = setup();
    ctx.audio.unlock();
    frame();
    const first = ctx.audio.state().buffers;
    expect(ctx.audio.state().music.theme).toBe(null); // the music waits for its buffers
    for (let i = 0; i < 40; i++) frame();
    expect(ctx.audio.state().buffers).toBeGreaterThan(first);
    expect(ctx.audio.state().buffers).toBe(17);
    expect(ctx.audio.state().music.theme).toBe('title');
    audio.dispose();
  });

  it('renders the buffers in a worker when one exists (nothing rendered on the main thread)', async () => {
    const { BUFFERS, SR } = await import('./buffers.js');
    const { prng } = await import('./theory.js');
    class FakeWorker {
      constructor(url, opts) {
        this.url = String(url);
        this.opts = opts;
        FakeWorker.last = this;
      }
      postMessage(msg) {
        this.msg = msg;
        setTimeout(() => {
          for (const name of msg.names) {
            const spec = BUFFERS[name];
            const sr = spec.rate === 'context' ? msg.contextRate : spec.rate || SR;
            const m = spec.make(sr, prng(1));
            this.onmessage?.({ data: { name, sr, f0: m.f0 || 0, chans: Array.isArray(m.data) ? m.data : [m.data] } });
          }
        }, 0);
      }
      terminate() {
        this.terminated = true;
      }
    }
    globalThis.Worker = FakeWorker;
    try {
      const { ctx, audio, frame } = setup();
      ctx.audio.unlock();
      expect(FakeWorker.last.url).toMatch(/bufferWorker\.js/);
      expect(FakeWorker.last.opts).toEqual({ type: 'module' });
      expect(FakeWorker.last.msg.names.slice(0, 4)).toEqual(['noise', 'tanpura', 'gong', 'templeBell']); // the music's first
      expect(FakeWorker.last.msg.contextRate).toBe(48000);
      frame();
      expect(ctx.audio.state().worker).toBe('on');
      expect(ctx.audio.state().buffers).toBe(0); // the main thread renders nothing meanwhile
      await new Promise((r) => setTimeout(r, 20));
      frame();
      const s = ctx.audio.state();
      expect(s.worker).toBe('done');
      expect(s.buffers).toBe(17);
      expect(s.reverb).toBe(true);
      expect(FakeWorker.last.terminated).toBe(true);
      expect(s.music.theme).toBe('title');
      audio.dispose();
    } finally {
      delete globalThis.Worker;
    }
  });

  it('falls back to rendering on the main thread when the worker fails', () => {
    class BrokenWorker {
      constructor() {
        BrokenWorker.last = this;
      }
      postMessage() {}
      terminate() {}
    }
    globalThis.Worker = BrokenWorker;
    try {
      const { ctx, audio, frame } = setup();
      ctx.audio.unlock();
      BrokenWorker.last.onerror({ preventDefault() {} });
      for (let i = 0; i < 40; i++) frame();
      expect(ctx.audio.state().worker).toBe('failed');
      expect(ctx.audio.state().buffers).toBe(17);
      audio.dispose();
    } finally {
      delete globalThis.Worker;
    }
  });

  it('resamples the buffers for a browser that rejects low buffer rates (old Safari)', () => {
    class PickyAudioContext extends FakeAudioContext {
      createBuffer(ch, len, sr) {
        if (sr < 22050) throw new Error('NotSupportedError');
        return super.createBuffer(ch, len, sr);
      }
    }
    const { ctx, audio, frame } = setup({ AC: PickyAudioContext });
    ctx.audio.unlock();
    for (let i = 0; i < 40; i++) frame();
    expect(ctx.audio.state().buffers).toBe(17);
    expect(ctx.audio.play('gong')).toBe(true);
    expect(errors).not.toHaveBeenCalled();
    audio.dispose();
  });

  it('linear resampling keeps the shape and scales the length', async () => {
    const { resample } = await import('./engine.js');
    const out = resample(Float32Array.from([0, 1, 2, 3]), 2);
    expect(out.length).toBe(8);
    expect(Array.from(out.slice(0, 6))).toEqual([0, 0.5, 1, 1.5, 2, 2.5]);
    expect(resample(Float32Array.from([1, 1, 1, 1]), 0.5).length).toBe(2);
  });

  it('the special charge hums while held and stops on release', () => {
    const { ctx, audio, frame, ac } = setup();
    ctx.audio.unlock();
    for (let i = 0; i < 30; i++) frame(); // the buffers warm and the music starts
    const oscs = () => ac().sources.filter((s) => s.kind === 'oscillator' && s.stoppedAt === null).length;
    const base = oscs();
    ctx.sim.state.player.action = 'special';
    ctx.sim.state.player.charge = 0.3;
    frame();
    expect(oscs()).toBe(base + 2);
    ctx.sim.state.player.charge = 0.9;
    frame();
    expect(oscs()).toBe(base + 2); // one hum, re-pitched
    ctx.emit('special', { charge: 0.9 });
    frame();
    expect(oscs()).toBe(base);
    expect(ctx.audio.state().cues.slam).toBe(1);
    ctx.sim.state.player.action = 'idle';
    frame();
    expect(oscs()).toBe(base); // the charge is still up but it was spent
    ctx.sim.state.player.charge = 0;
    frame();
    ctx.sim.state.player.charge = 0.5; // a sim that only raises `charge` while held (no 'special' action) also hums
    frame();
    expect(oscs()).toBe(base + 2);
    ctx.state.menu = 'pause';
    frame();
    expect(oscs()).toBe(base); // silent under a menu
    audio.dispose();
  });

  it('dispose closes the context and stops listening', () => {
    const { ctx, audio, frames, ac } = setup();
    ctx.audio.unlock();
    const a = ac();
    audio.dispose();
    expect(a.state).toBe('closed');
    expect(frames.length).toBe(0);
    expect(ctx.audio).toBe(null);
    const n = a.sources.length;
    ctx.emit('swing', { combo: 1 });
    expect(a.sources.length).toBe(n);
  });
});
