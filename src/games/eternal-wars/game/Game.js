// Eternal Wars core (lead): builds the game context, installs every part, runs the fixed-step loop and publishes the UI snapshot.
// The game never touches React: the screen (EternalWarsGame.jsx) renders from the snapshot (~10 Hz) and game.on(...) events.
// Contracts: ARCHITECTURE.md. Each part is installed defensively: a part that throws is logged and skipped, the rest still runs.
import { createLoop } from '@/platform/gfx';
import { api as http } from '@/lib/api.js';
import { GAME_ID, REALMS, SNAPSHOT_HZ, STEP } from './config.js';
import { createEvents } from './events.js';
import { createInput } from './input.js';
import { createRng } from './rng.js';
import { installDebug } from './debug.js';
import { createSim } from '../sim/index.js';
import { createTimeScale } from '../sim/timescale.js';
import { createView } from '../render/view.js';
import { installRun } from '../run/index.js';
import { installAudio } from '../audio/index.js';

/** localStorage helpers that never throw (private mode, quota, a blocked storage). */
export function createSave(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const key = (k) => `jalebi.ew.${k}.v1`;
  return {
    get(k, fallback = null) {
      try {
        const raw = storage?.getItem(key(k));
        return raw == null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    set(k, value) {
      try {
        storage?.setItem(key(k), JSON.stringify(value));
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** The solo run API (docs/ADDING_A_GAME.md section 9). Never throws: null when offline / signed out / refused. */
export function createRunApi(post = (path, body) => http.post(path, body)) {
  const path = (verb) => `/api/solo/${GAME_ID}/${verb}`;
  return {
    async soloStart() {
      try {
        const r = await post(path('start'), {});
        return r?.ok ? { token: r.token, seed: r.seed } : null;
      } catch {
        return null;
      }
    },
    async soloFinish(body) {
      try {
        return await post(path('finish'), body);
      } catch {
        return null;
      }
    },
  };
}

export function createGame({ canvas, seed = (Date.now() >>> 0) ^ 0x5eed, onSnapshot = null, debug = false } = {}) {
  const events = createEvents();
  const systems = [];
  const frames = [];
  const snapshotters = [];
  const disposers = [];
  const rng = createRng(seed);
  const queuedTransitions = [];

  const ctx = {
    STEP,
    seed,
    rng,
    emit: (type, data) => events.emit(type, data),
    on: (type, fn) => events.on(type, fn),
    state: { paused: false, menu: null, prompt: null, timeScale: 1, chamber: null, transition: null },
    quality: { tier: 'medium', reducedMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches === true },
    save: createSave(),
    api: createRunApi(),
    input: createInput({ canvas }),
    sim: null,
    view: null,
    run: null,
    // the presentation time-scale (sim/timescale.js): hit-stop dips and slow motion; ctx.feel.trigger('heavy') etc. (vfx/feel.js)
    feel: createTimeScale({ step: STEP }),
    systems,
    addSystem(sys) {
      systems.push(sys);
      return sys;
    },
    addFrame(fn) {
      frames.push(fn);
      return () => frames.splice(frames.indexOf(fn) >>> 0, 1);
    },
    addSnapshot(fn) {
      snapshotters.push(fn);
    },
    loadChamber(chamber) {
      ctx.state.chamber = chamber;
      ctx.sim?.loadChamber(chamber);
      try {
        ctx.view?.setChamber(chamber);
      } catch (err) {
        console.error('[eternal-wars] view.setChamber failed', err);
      }
      ctx.emit('chamber', { chamber });
    },
    openMenu(name) {
      const was = ctx.state.menu;
      ctx.state.menu = name;
      ctx.emit('menu', { name, was });
      publish(true);
    },
    closeMenu() {
      const was = ctx.state.menu;
      ctx.state.menu = null;
      ctx.emit('menu', { name: null, was });
      publish(true);
    },
    setPrompt(id, text, key = 'E') {
      if (text == null) {
        if (ctx.state.prompt?.id === id) ctx.state.prompt = null;
        return;
      }
      if (ctx.state.prompt?.id === id && ctx.state.prompt.text === text && ctx.state.prompt.key === key) return;
      ctx.state.prompt = { id, text, key };
    },
    toast(text, { tone = 'info', ms = 2600 } = {}) {
      ctx.emit('toast', { text, tone, ms });
    },
    /**
     * A scene transition (ARCHITECTURE.md "Transitions"): emits `transition {kind, phase:'out', duration}`, waits for it (in sim time, so
     * debug.step fast-forwards it), runs `between()` (load the next chamber there), then emits phase 'in' and waits again. The sim is held
     * meanwhile. kind: 'descent' | 'rebirth' | 'chamber' | 'slice-end'.
     */
    transition(kind, between = null) {
      const durations = { descent: [1.6, 1.2], rebirth: [1.2, 1.4], chamber: [0.45, 0.45], 'slice-end': [1.2, 1.0] };
      const [outS, inS] = durations[kind] || [0.6, 0.6];
      if (ctx.state.transition) {
        // one at a time: a transition asked for during another starts when the running one has finished
        return new Promise((resolve) => queuedTransitions.push(() => ctx.transition(kind, between).then(resolve)));
      }
      return new Promise((resolve) => {
        ctx.state.transition = { kind, phase: 'out', left: outS, inS, between, resolve };
        ctx.state.paused = true;
        ctx.emit('transition', { kind, phase: 'out', duration: outS });
      });
    },
  };

  // advance a running transition in fixed steps (works with debug.step and pauses with the tab)
  function stepTransition(dt) {
    const t = ctx.state.transition;
    if (!t) return;
    t.left -= dt;
    if (t.left > 0) return;
    if (t.phase === 'out') {
      try {
        t.between?.();
      } catch (err) {
        console.error('[eternal-wars] transition step failed', err);
      }
      t.phase = 'in';
      t.left = t.inS;
      ctx.emit('transition', { kind: t.kind, phase: 'in', duration: t.inS });
      return;
    }
    ctx.state.transition = null;
    ctx.state.paused = false;
    ctx.emit('transition:done', { kind: t.kind });
    t.resolve();
    const next = queuedTransitions.shift();
    if (next) next();
  }

  const install = (name, fn) => {
    try {
      const out = fn();
      if (out?.dispose) disposers.push(() => out.dispose());
      return out;
    } catch (err) {
      console.error(`[eternal-wars] install ${name} failed`, err);
      return null;
    }
  };

  ctx.sim = install('sim', () => createSim({ rng: rng.fork('sim'), emit: ctx.emit }));
  ctx.view = install('view', () => createView({ canvas, ctx }));
  install('run', () => installRun(ctx));
  install('audio', () => installAudio(ctx));

  // ---------------------------------------------------------------- the loop
  let lastSnap = 0;
  let clock = 0;
  let fps = 0;
  let fpsAcc = 0;
  let fpsN = 0;

  function step(dt) {
    stepTransition(dt);
    const actions = ctx.input.sample(ctx, dt);
    if (actions.pause) {
      if (ctx.state.menu === 'pause') ctx.closeMenu();
      else if (!ctx.state.menu) ctx.openMenu('pause');
      else ctx.emit('menu:back', { name: ctx.state.menu }); // the UI decides what Esc does in its menus
    }
    const running = !ctx.state.paused && !ctx.state.menu;
    if (running && ctx.sim) {
      try {
        // the sim always takes a fixed step; slow motion runs fewer of them (0 or 1 per real step) and frame() interpolates
        const n = ctx.feel.advance(dt, ctx.state.timeScale);
        if (n === 0) ctx.sim.hold?.(actions);
        for (let i = 0; i < n; i++) ctx.sim.step(dt, actions);
      } catch (err) {
        console.error('[eternal-wars] sim.step failed', err);
      }
    }
    for (const s of systems) {
      try {
        s.update?.(dt, ctx, running);
      } catch (err) {
        console.error('[eternal-wars] system update failed', err);
      }
    }
    clock += dt;
  }

  function frame(realAlpha, dt) {
    const alpha = ctx.feel.alpha(realAlpha); // how far the (possibly slowed) sim clock is into its next step
    try {
      ctx.view?.render(alpha, dt);
    } catch (err) {
      console.error('[eternal-wars] render failed', err);
    }
    for (const fn of frames) {
      try {
        fn(dt, alpha);
      } catch (err) {
        console.error('[eternal-wars] frame hook failed', err);
      }
    }
    fpsAcc += dt;
    fpsN++;
    if (fpsAcc >= 0.5) {
      fps = Math.round(fpsN / fpsAcc);
      fpsAcc = 0;
      fpsN = 0;
    }
    publish(false);
  }

  function snapshot() {
    const p = ctx.sim?.state?.player;
    const boss = ctx.sim?.state?.enemies?.find((e) => e.boss && e.alive);
    const snap = {
      paused: ctx.state.paused,
      menu: ctx.state.menu,
      prompt: ctx.state.prompt,
      quality: ctx.quality.tier,
      fps,
      time: clock,
      hp: p ? Math.ceil(p.hp) : 0,
      maxHp: p ? p.maxHp : 0,
      gems: p ? p.gems : 0,
      gemMax: p ? p.gemMax : 0,
      gemT: p ? p.gemT : 0,
      boss: boss ? { name: boss.name || boss.kind, kind: boss.kind, hp: Math.ceil(boss.hp), maxHp: boss.maxHp, phase: boss.phase || 1 } : null,
      enemiesLeft: ctx.sim?.state?.enemies?.filter((e) => e.alive && e.kind !== 'dummy').length || 0,
      realmName: REALMS[ctx.state.chamber?.realm]?.name || '',
    };
    for (const fn of snapshotters) {
      try {
        Object.assign(snap, fn());
      } catch (err) {
        console.error('[eternal-wars] snapshot provider failed', err);
      }
    }
    return snap;
  }

  function publish(force) {
    if (!onSnapshot) return;
    const now = performance.now();
    if (!force && now - lastSnap < 1000 / SNAPSHOT_HZ) return;
    lastSnap = now;
    onSnapshot(snapshot());
  }

  const loop = createLoop({
    update: step,
    render: frame,
    fixedStep: STEP,
    maxDelta: 0.25,
    governor: ctx.view?.governor || null,
    gpuTimer: ctx.view?.gpuTimer || null,
    info: ctx.view?.renderer?.info || null,
    onResize: () => ctx.view?.resize(innerWidth, innerHeight),
    onVisibility: (hidden) => {
      if (hidden && !ctx.state.menu) ctx.openMenu('pause');
    },
  });
  ctx.loop = loop;

  const game = {
    ctx,
    on: (fn) => events.on(fn),
    snapshot,
    start() {
      ctx.view?.resize(innerWidth, innerHeight);
      loop.start();
      ctx.emit('start', {});
    },
    /** Run n seconds of fixed steps synchronously (debug and tests; also renders once). */
    advance(seconds) {
      const n = Math.max(1, Math.round(seconds / STEP));
      for (let i = 0; i < n; i++) step(STEP);
      frame(1, STEP);
    },
    dispose() {
      loop.dispose();
      for (const s of systems) s.dispose?.(ctx);
      for (const d of disposers.reverse()) {
        try {
          d();
        } catch (err) {
          console.error('[eternal-wars] dispose failed', err);
        }
      }
      ctx.input.dispose();
      events.clear();
      if (typeof window !== 'undefined' && window.__eternalwars?.game === game) delete window.__eternalwars;
    },
  };

  if (debug) installDebug(game);
  return game;
}
