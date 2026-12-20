// Eternal Wars audio (AUDIO agent): installAudio(ctx) -> { dispose() }. Everything is synthesized with Web Audio (CSP-safe, no files).
//
//   - unlocks on the first user gesture (or at once if the page already had one), suspends while the tab is hidden
//   - mixer: master / music / sfx from ctx.save 'settings' ({ volume, music, sfx }), live on `settings` events; ducks under menus
//   - sound effects: every sim / run / dialogue / transition / ui event (sfxMap.js -> synth.js), panned by x, voice-limited per tier;
//     impacts layer by weight (`impact`), the last kill has its sting (`last-kill`), menus speak through `ui:sound {id}`
//   - the music draws back during the last kill's slow motion (`feel:lastkill` start .. end)
//   - music: title / hall / Paataala themes (music.js), crossfaded on scene changes, drums following the enemies alive
// Debug: window.__eternalwars.debug.audio = { state(), unlock(), play(cue, args), cues() }   (also ctx.audio, see ARCHITECTURE)
import { MUSIC_BUFFERS, createEngine } from './engine.js';
import { duckFor, hasSettings, musicScene, normalizeSettings } from './mixer.js';
import { createMusic } from './music.js';
import { EVENT_TYPES, cueFor } from './sfxMap.js';
import { CUES } from './synth.js';

const GESTURES = ['pointerdown', 'keydown', 'touchstart', 'mousedown'];

/** The rising hum while the special is held: one persistent voice, pitch and brightness following the charge. */
function createChargeTone(engine) {
  let n = null;
  function release() {
    if (!n) return;
    const t = engine.now();
    try {
      n.g.gain.cancelScheduledValues(t);
      n.g.gain.setTargetAtTime(0, t, 0.03);
      n.o.stop(t + 0.25);
      n.o2.stop(t + 0.25);
    } catch {
      /* closed */
    }
    n = null;
  }
  return {
    update(active, charge) {
      if (!engine.ready) return;
      if (!active) return release();
      const e = engine.e;
      const t = e.now();
      if (!n) {
        const o = e.ac.createOscillator();
        o.type = 'sawtooth';
        const o2 = e.ac.createOscillator();
        o2.type = 'sine';
        const lp = e.filter('lowpass', 300, 2);
        const g = e.gain(0);
        o.connect(lp);
        o2.connect(lp);
        lp.connect(g);
        g.connect(e.sfxIn);
        o.start(t);
        o2.start(t);
        n = { o, o2, lp, g };
      }
      const c = Math.max(0, Math.min(1, Number(charge) || 0));
      const f = 70 + 260 * c ** 1.3;
      n.o.frequency.setTargetAtTime(f, t, 0.05);
      n.o2.frequency.setTargetAtTime(f * 2.005, t, 0.05);
      n.lp.frequency.setTargetAtTime(300 + 2500 * c, t, 0.05);
      n.g.gain.setTargetAtTime(0.04 + 0.12 * c, t, 0.05);
    },
    release,
  };
}

/** opts.AudioContextClass: a stand-in AudioContext (tests); default window.AudioContext. */
export function installAudio(ctx, opts = {}) {
  const hasWindow = typeof window !== 'undefined';
  const seed = ((Number(ctx.seed) >>> 0) ^ 0x5a17) >>> 0;
  const engine = createEngine({ tier: ctx.quality?.tier || 'medium', seed, cues: CUES, AudioContextClass: opts.AudioContextClass || null });
  const music = createMusic(engine, { seed });
  const charge = createChargeTone(engine);
  let settings = normalizeSettings(ctx.save?.get?.('settings', null));
  let unlocked = false;
  let disposed = false;
  let dead = false;
  let chargeSpent = false;
  let slow = false; // the last kill's slow motion is on
  const offs = [];

  const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

  function unlock() {
    if (disposed) return false;
    if (!engine.ensure()) return false;
    if (!unlocked) {
      unlocked = true;
      engine.setLevels(settings);
      engine.setRealm(ctx.state?.chamber?.realm);
      engine.setTier(ctx.quality?.tier);
    }
    if (!hidden()) engine.resume();
    return true;
  }

  function onGesture() {
    unlock();
    if (engine.running()) for (const g of GESTURES) window.removeEventListener(g, onGesture, true);
  }

  function onVisibility() {
    if (!unlocked) return;
    if (hidden()) engine.suspend();
    else engine.resume();
  }

  if (hasWindow) {
    for (const g of GESTURES) window.addEventListener(g, onGesture, { capture: true, passive: true });
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
    if (typeof navigator !== 'undefined' && navigator.userActivation?.hasBeenActive) unlock();
  }

  // ------------------------------------------------------------ events -> sounds
  const env = { px: 0, pz: 0, hpFrac: 1 };
  function onEvent(type, data) {
    if (type === 'player-dead') dead = true;
    if (type === 'special') {
      charge.release();
      chargeSpent = true;
    }
    if (!unlocked || !engine.ready) return;
    const p = ctx.sim?.state?.player;
    env.px = p?.x ?? 0;
    env.pz = p?.z ?? 0;
    env.hpFrac = p && p.maxHp > 0 ? p.hp / p.maxHp : 1;
    const spec = cueFor(type, data, env);
    if (spec) engine.play(spec);
  }
  for (const type of EVENT_TYPES) offs.push(ctx.on(type, (d) => onEvent(type, d)));

  offs.push(
    ctx.on('settings', (d) => {
      settings = hasSettings(d) ? normalizeSettings(d, settings) : normalizeSettings(ctx.save?.get?.('settings', null), settings);
      engine.setLevels(settings);
    }),
  );
  offs.push(ctx.on('menu', (d) => engine.setDuck(duckFor(d?.name ?? ctx.state?.menu, { dead, slow }))));
  offs.push(ctx.on('feel:lastkill', (d) => (slow = d?.phase === 'start')));
  offs.push(
    ctx.on('chamber', (d) => {
      dead = false;
      slow = false;
      engine.setRealm(d?.chamber?.realm ?? ctx.state?.chamber?.realm);
    }),
  );
  offs.push(ctx.on('run:begin', () => (dead = false)));

  // ------------------------------------------------------------ per frame: tier, warm-up, ducking, music, the special's charge
  let lastFrame = 0;
  let musicReady = false;
  const cost = { avgMs: 0, maxMs: 0 }; // main-thread time of the audio frame hook (the 30 fps floor budget)
  const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  function frame(dt) {
    attachDebug();
    if (!unlocked || !engine.ready || disposed) return;
    const t0 = nowMs();
    update(dt);
    const ms = nowMs() - t0;
    cost.avgMs += (ms - cost.avgMs) * 0.05;
    cost.maxMs = Math.max(cost.maxMs, ms);
  }
  function update(dt) {
    const tier = ctx.quality?.tier || 'medium';
    engine.setTier(tier);
    engine.warm(2);
    engine.setDuck(duckFor(ctx.state?.menu, { dead, slow }));
    const sim = ctx.sim?.state;
    let alive = 0;
    const list = sim?.enemies;
    if (list) for (let i = 0; i < list.length; i++) if (list[i].alive) alive++;
    // the music starts once its buffers are warm (a few frames after the unlock), so its first notes render nothing on the spot
    musicReady = musicReady || engine.has(MUSIC_BUFFERS);
    if (musicReady) music.update(dt, musicScene({ phase: ctx.run?.state?.phase, realm: ctx.state?.chamber?.realm, enemiesAlive: alive }), tier);
    // the special's charge: while the player is in the 'special' action or holds a charge; once it fires (`special`), silent until
    // both are back to rest
    const p = sim?.player;
    const holding = !!p && p.alive !== false && (p.action === 'special' || p.charge > 0.02);
    const charging = holding && !ctx.state?.menu && !ctx.state?.paused;
    if (!holding) chargeSpent = false;
    charge.update(charging && !chargeSpent, p?.charge);
    lastFrame = engine.now();
  }
  const removeFrame = ctx.addFrame?.(frame);

  // ------------------------------------------------------------ the debug hook / ctx.audio
  const api = {
    /** Mixer and music state (debug and tests). */
    state() {
      return {
        unlocked,
        settings: { ...settings },
        dead,
        lastFrame,
        frameMs: { avg: Math.round(cost.avgMs * 1000) / 1000, max: Math.round(cost.maxMs * 100) / 100 },
        ...engine.stats(),
        music: music.state(),
        meter: engine.meter(),
      };
    },
    unlock,
    /** Play a cue directly (debug): play('swing', { combo: 3, heavy: true }). */
    play(cue, args = {}) {
      return engine.play({ cue, key: `debug:${cue}`, priority: 6, gain: 1, pan: 0, bus: 'sfx', args });
    },
    cues: () => Object.keys(CUES),
  };
  ctx.audio = api;
  function attachDebug() {
    if (!hasWindow) return;
    const dbg = window.__eternalwars?.ctx === ctx ? window.__eternalwars.debug : null;
    if (dbg && dbg.audio !== api) dbg.audio = api;
  }
  attachDebug();

  return {
    dispose() {
      disposed = true;
      for (const off of offs) off?.();
      removeFrame?.();
      if (hasWindow) {
        for (const g of GESTURES) window.removeEventListener(g, onGesture, true);
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
        const dbg = window.__eternalwars?.debug;
        if (dbg?.audio === api) delete dbg.audio;
      }
      charge.release();
      music.stop();
      engine.close();
      if (ctx.audio === api) ctx.audio = null;
    },
  };
}
