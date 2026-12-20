// The run flow (RUN agent): one ctx.addSystem that drives everything between fights. It sequences the pure run (run.js)
// against the sim (waves, health, mods), ctx.transition, the menus, the "Press E" prompts and the dialogue.
// Only the ctx api of ARCHITECTURE.md is used; every sim / view call is optional so a missing part never stops the flow.
import BAL from '../data/balance.json';
import { makeDoorReward, rewardLabel, takePrompt } from './rewards.js';

export const PROMPT_ID = 'run';
export const DEATH_BEAT = 1.5; // seconds between player-dead and the summary
const REWARD_R = 1.9;
const DOOR_R = 2.2;
const STATION_PAD = 1.4;
const HALL_TEXT = {
  throne: 'Speak with Yama',
  desk: 'Speak with Chitragupta',
  rack: "Mayasura's forge",
  gate: 'Descend to Paataala',
  wheel: 'The Wheel of Karma',
};
const SPEAKER_STATION = { yama: 'throne', chitragupta: 'desk', vishasura: 'vishasura' };

export function doorPrompt(door) {
  if (door.reward?.type === 'sealed') return 'Approach the sealed gate';
  return `Enter: ${rewardLabel(door.reward)}${door.reward?.elite ? ' (elite, double reward)' : ''}`;
}

export function createFlow(ctx, run, dialogue) {
  const timers = [];
  const offs = [];
  let busy = false; // a transition or a scripted sequence is running
  let waveIdx = 0;
  let spawnPending = false;
  let deadT = -1;
  let cooldown = 0;
  let token = null;
  let runNo = 0;
  let disposed = false;

  const sim = () => ctx.sim || null;
  const player = () => ctx.sim?.state?.player || null;
  const baseHp = () => BAL.combat.player.health;
  const later = (seconds, fn) => timers.push({ t: seconds, fn });
  const clearPrompt = () => {
    if (ctx.state?.prompt?.id === PROMPT_ID) ctx.setPrompt(PROMPT_ID, null);
  };
  const safe = (fn) => {
    try {
      return fn();
    } catch (err) {
      console.error('[eternal-wars] run flow step failed', err);
      return undefined;
    }
  };

  /**
   * Run ctx.transition(kind, between) and call `after` the moment it ends: synchronously on the core's 'transition:done'
   * (inside the same fixed step, so debug.step(n) fast-forwards straight through), else when its promise settles.
   * Returns a promise that resolves after `after` ran.
   */
  function transition(kind, between, after = null) {
    return new Promise((resolve) => {
      let done = false;
      let off = null;
      const finish = () => {
        if (done) return;
        done = true;
        off?.();
        safe(() => after?.());
        resolve(true);
      };
      if (typeof ctx.transition !== 'function') {
        safe(between);
        finish();
        return;
      }
      off = ctx.on?.('transition:done', (ev) => {
        if (!ev || ev.kind === kind) finish();
      });
      Promise.resolve(ctx.transition(kind, () => safe(between))).then(finish, finish);
    });
  }

  /** Play a conversation and call `then` the moment it ends (synchronously on 'dialogue:end'); at once when nothing plays. */
  function playThen(key, then) {
    dialogue.play(key);
    if (!dialogue.playing) {
      then();
      return;
    }
    const off = ctx.on('dialogue:end', () => {
      off();
      then();
    });
  }

  /** Load a chamber and set the prince up in it: mods, health (carried, or full), no leftover timers. */
  function loadInto(ch, { hp = null, maxHp = null, full = false } = {}) {
    timers.length = 0;
    waveIdx = 0;
    spawnPending = false;
    deadT = -1;
    ctx.loadChamber(ch);
    const s = sim();
    if (!s) return;
    s.setMods?.(run.mods());
    const p = player();
    const mh = maxHp || p?.maxHp || baseHp();
    s.setPlayer?.({ hp: full ? mh : hp ?? p?.hp ?? mh, maxHp: mh });
    if (p && full && p.alive === false) {
      // rebirth: the sim contract has no revive call; a full-health setPlayer plus these fields bring the prince back
      p.alive = true;
      p.action = 'idle';
      p.hp = mh;
    }
  }

  function playDialogue(key, opts) {
    return dialogue.play(key, opts);
  }

  function report(summary) {
    const t = token;
    token = null;
    runNo += 1;
    if (!t?.token || !summary || summary.time < 20 || typeof ctx.api?.soloFinish !== 'function') return;
    const body = {
      token: t.token,
      earned: Math.max(0, Math.round(summary.score)),
      seconds: Math.round(summary.time),
      distance: Math.round(Math.min(summary.distance, summary.time * 24)),
      quests: summary.chambers,
      fares: summary.kills,
      style: (run.state.realmIndex || 0) + 1,
    };
    Promise.resolve()
      .then(() => ctx.api.soloFinish(body))
      .then((res) => res?.ok && ctx.emit('run:saved', { result: res }))
      .catch(() => {});
  }

  // ---------------------------------------------------------------- actions (also ctx.run.*)
  function descend() {
    if (busy || run.state.phase !== 'hall') return Promise.resolve(false);
    busy = true;
    clearPrompt();
    const ch = run.startRun();
    dialogue.setRuns?.(run.meta.records.runs);
    const mine = ++runNo;
    token = null;
    Promise.resolve()
      .then(() => ctx.api?.soloStart?.())
      .then((t) => {
        if (mine === runNo && t?.token) token = t;
      })
      .catch(() => {});
    return transition(
      'descent',
      () => loadInto(ch, { full: true }),
      () => {
        run.clearChamber(); // the arrival has no enemies: its shrine is there at once
        ctx.emit('run:realm', { realm: run.state.realm, name: run.realmName });
        busy = false;
        later(0.7, () => playDialogue('vishasura-arrival'));
      },
    );
  }

  function toHall() {
    if (busy) return Promise.resolve(false);
    const st = run.state;
    if (st.phase === 'title') {
      run.toHallState();
      if (ctx.state.chamber?.kind !== 'hall') loadInto(run.hall, { full: true });
      else sim()?.setMods?.(run.mods());
      ctx.emit('run:hall', { from: 'title' });
      later(0.9, () => playDialogue('hall-arrival'));
      return Promise.resolve(true);
    }
    if (st.phase === 'hall') return Promise.resolve(false);
    if (st.inRun) {
      // leaving a run from the pause menu: banked like a death, without the death screen
      const summary = run.finish('abandon');
      dialogue.setFlags?.({ lastDied: false, yamaFresh: true });
      report(summary);
      ctx.emit('run:end', { summary });
    }
    deadT = -1;
    if (ctx.state.menu) ctx.closeMenu();
    busy = true;
    clearPrompt();
    return transition(
      'rebirth',
      () => {
        run.toHallState();
        loadInto(run.hall, { full: true });
      },
      () => {
        const pool = run.hall.stations.find((s) => s.id === 'pool') || run.hall.entry;
        ctx.emit('run:rise', { x: pool.x, z: pool.z });
        busy = false;
        later(0.9, () => playDialogue('yama-post'));
      },
    );
  }

  function openDoors() {
    const p = player();
    run.openDoors({ hpFrac: p && p.maxHp ? p.hp / p.maxHp : 1 });
  }

  function takeReward() {
    if (busy || run.state.phase !== 'cleared') return false;
    const p = player();
    const res = run.collectReward({ hp: p?.hp ?? baseHp(), maxHp: p?.maxHp ?? baseHp() });
    if (!res) return false;
    if (res.kind === 'offer') {
      clearPrompt();
      ctx.openMenu('offer');
      return true;
    }
    if (res.kind === 'heal') {
      sim()?.setPlayer?.({ hp: res.hp });
      ctx.emit('heal', { amount: res.amount, hp: res.hp, x: p?.x ?? 0, z: p?.z ?? 0, source: 'lotus' });
      ctx.toast(`The lotus heals ${res.amount}`, { tone: 'good' });
    } else if (res.type === 'punya' && res.amount) ctx.toast(`+${res.amount} Punya`, { tone: 'gold' });
    else if (res.type === 'gold' && res.amount) ctx.toast(`+${res.amount} gold`, { tone: 'gold' });
    else if (res.type === 'ashtadhatu' && res.amount) ctx.toast(`+${res.amount} Ashtadhatu`, { tone: 'gold' });
    openDoors();
    return true;
  }

  function choose(id) {
    if (run.state.phase !== 'offer') return false;
    const card = run.chooseCard(id);
    if (!card) return false;
    if (ctx.state.menu === 'offer') ctx.closeMenu();
    sim()?.setMods?.(run.mods());
    cooldown = 0.3;
    openDoors();
    return true;
  }

  function enterDoor(exitId) {
    if (busy || run.state.phase !== 'cleared') return Promise.resolve(false);
    const door = run.state.doors.find((d) => d.exitId === exitId);
    if (!door) return Promise.resolve(false);
    if (door.reward?.type === 'sealed') return sliceEnd();
    const p = player();
    const hp = p?.hp ?? null;
    const maxHp = p?.maxHp ?? null;
    const ch = run.nextChamber(exitId);
    if (!ch) return Promise.resolve(false);
    busy = true;
    clearPrompt();
    return transition(
      'chamber',
      () => loadInto(ch, { hp, maxHp }),
      () => {
        busy = false;
      },
    );
  }

  /** The end of slice 1 at the sealed gate: Vishasura's line, then 'slice-end' back to the hall with Punya / Ashtadhatu banked. */
  function sliceEnd() {
    if (busy) return Promise.resolve(false);
    busy = true;
    clearPrompt();
    run.state.phase = 'end';
    return new Promise((resolve) => {
      playThen('slice-end', () => {
        const summary = run.finish('slice-end');
        dialogue.setFlags?.({ sawGatekeeper: true, lastDied: false, yamaFresh: true });
        report(summary);
        transition(
          'slice-end',
          () => {
            run.toHallState();
            loadInto(run.hall, { full: true });
          },
          () => {
            ctx.emit('run:end', { summary });
            ctx.toast(`Back in the hall. Punya kept: ${summary?.punya ?? 0}`, { tone: 'gold', ms: 3600 });
            busy = false;
            later(1.0, () => playDialogue('yama-post'));
          },
        ).then(resolve);
      });
    });
  }

  function onPlayerDead() {
    if (!run.state.inRun || deadT >= 0 || run.state.phase === 'dead') return;
    deadT = DEATH_BEAT;
    clearPrompt();
  }

  function doDeath() {
    deadT = -1;
    if (!run.state.inRun) return;
    const summary = run.finish('dead');
    run.state.phase = 'dead';
    dialogue.setFlags?.({ died: true, lastDied: true, yamaFresh: true });
    report(summary);
    ctx.emit('run:dead', { summary });
    ctx.openMenu('dead');
  }

  function station(id) {
    ctx.emit('hall:station', { id });
    if (id === 'throne') playDialogue('yama');
    else if (id === 'desk') playDialogue('chitragupta');
    else if (id === 'rack') ctx.openMenu('rack');
    else if (id === 'gate') descend();
    else if (id === 'wheel') ctx.toast('The Wheel of Karma awakens soon', { tone: 'info' });
  }

  // ---------------------------------------------------------------- per step
  function stepWaves() {
    const ch = run.chamber;
    const s = sim();
    if (!s || !ch) return;
    const enemies = s.state?.enemies || [];
    for (let i = 0; i < enemies.length; i++) if (enemies[i].alive) return;
    if (spawnPending) return;
    const waves = ch.waves || [];
    if (waveIdx < waves.length) {
      spawnPending = true;
      const i = waveIdx;
      later(i === 0 ? 0.6 : 0.9, () => {
        spawnPending = false;
        if (run.chamber !== ch || run.state.phase !== 'chamber' || waveIdx > i) return;
        waveIdx = i + 1;
        s.spawnWave?.(waves[i]);
        ctx.emit('run:wave', { index: i, total: waves.length });
      });
      return;
    }
    if (run.clearChamber() && !run.state.reward) openDoors();
  }

  function interactables(p) {
    const out = [];
    const st = run.state;
    const ch = ctx.state.chamber || run.chamber;
    const d = (x, z) => Math.hypot(p.x - x, p.z - z);
    if (st.phase === 'hall') {
      for (const s of ch?.stations || []) {
        if (!HALL_TEXT[s.id]) continue;
        const dd = d(s.x, s.z);
        if (dd <= s.r + STATION_PAD) out.push({ d: dd, text: HALL_TEXT[s.id], act: () => station(s.id) });
      }
      return out;
    }
    if (st.phase !== 'cleared') return out;
    for (const s of ch?.stations || []) {
      if (s.id !== 'vishasura') continue;
      const dd = d(s.x, s.z);
      if (dd <= s.r + STATION_PAD) out.push({ d: dd, text: 'Speak with Vishasura', act: () => playDialogue('vishasura') });
    }
    const r = st.reward;
    if (r && !r.taken) {
      const dd = d(r.x, r.z);
      if (dd <= REWARD_R) out.push({ d: dd, text: takePrompt(r), act: takeReward });
    }
    for (const door of st.doors) {
      const e = ch?.exits?.find((x) => x.id === door.exitId);
      if (!e) continue;
      const dd = d(e.x, e.z);
      if (dd <= DOOR_R) out.push({ d: dd, text: doorPrompt(door), act: () => enterDoor(door.exitId) });
    }
    return out;
  }

  function interact(p) {
    let best = null;
    for (const o of interactables(p)) if (!best || o.d < best.d) best = o;
    if (!best) {
      clearPrompt();
      return;
    }
    ctx.setPrompt(PROMPT_ID, best.text);
    if (ctx.input?.actions?.interact && cooldown <= 0) {
      cooldown = 0.3;
      clearPrompt();
      best.act();
    }
  }

  const system = {
    update(dt, c, running) {
      if (disposed) return;
      if (!running) {
        clearPrompt();
        return;
      }
      if (cooldown > 0) cooldown -= dt;
      for (let i = 0; i < timers.length; ) {
        const tm = timers[i];
        tm.t -= dt;
        if (tm.t <= 0) {
          timers.splice(i, 1);
          safe(tm.fn);
        } else i++;
      }
      const p = player();
      if (run.state.inRun && p) run.tick(dt, Math.min(1, Math.hypot(p.x - (p.px ?? p.x), p.z - (p.pz ?? p.z))));
      if (deadT >= 0) {
        deadT -= dt;
        clearPrompt();
        if (deadT < 0) doDeath();
        return;
      }
      if (busy || ctx.state.menu || !p) {
        clearPrompt();
        return;
      }
      // a choice or the death screen closed without an answer: show it again (the run cannot go on without one)
      if (run.state.phase === 'offer' && run.state.offer) return ctx.openMenu('offer');
      if (run.state.phase === 'dead') return ctx.openMenu('dead');
      if (run.state.phase === 'chamber') stepWaves();
      interact(p);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const off of offs) off?.();
      offs.length = 0;
      timers.length = 0;
    },
  };

  offs.push(ctx.on('player-dead', onPlayerDead));
  offs.push(ctx.on('kill', () => run.addKill()));
  offs.push(
    ctx.on('menu', (ev) => {
      if (ev?.name == null) cooldown = Math.max(cooldown, 0.25); // a press that closed a menu must not re-open a station
    }),
  );
  offs.push(
    ctx.on('menu:back', (ev) => {
      if (ev?.name === 'dialogue') dialogue.skip();
      else if (ev?.name === 'rack' && ctx.state.menu === 'rack') ctx.closeMenu();
    }),
  );

  // ---------------------------------------------------------------- debug (window.__eternalwars.ctx.run.debug, and core debug.goto / give)
  const debug = {
    /** goto('hall') | goto('paataala', 0) the arrival | goto('paataala', 1..3) a combat chamber (no transition). */
    goto(realm = 'paataala', depth = 1) {
      dialogue.skip();
      if (ctx.state.menu) ctx.closeMenu();
      busy = false;
      if (realm === 'hall') {
        if (run.state.inRun) run.finish('abandon');
        run.toHallState();
        loadInto(run.hall, { full: true });
        return run.state;
      }
      if (depth <= 0) {
        if (run.state.inRun) run.finish('abandon');
        run.toHallState();
        const ch = run.startRun();
        loadInto(ch, { full: true });
        run.clearChamber();
        return run.state;
      }
      const fresh = !run.state.inRun;
      const ch = run.jumpTo(depth);
      loadInto(ch, { full: fresh });
      return run.state;
    },
    give(id) {
      if (!run.giveBlessing(id)) return false;
      sim()?.setMods?.(run.mods());
      return true;
    },
    /** Kill the prince (the real death path: the beat, the summary, the 'dead' menu). */
    die() {
      const p = player();
      if (p) Object.assign(p, { hp: 0, alive: false, action: 'dead' });
      ctx.emit('player-dead', { x: p?.x ?? 0, z: p?.z ?? 0 });
    },
    /** Clear the chamber now: every enemy dead, no waves left. */
    clear() {
      sim()?.debug?.killAll?.();
      for (const e of sim()?.state?.enemies || []) e.alive = false;
      waveIdx = run.chamber?.waves?.length || 0;
      spawnPending = false;
    },
    /** Put a reward at the prince's feet: reward('blessing', 'agni') | reward('lotus') | reward('soma') | reward('forge'). */
    reward(type = 'blessing', giver = 'indra') {
      const p = player();
      if (!run.state.inRun) return false;
      const r = makeDoorReward(type, { giver });
      run.state.phase = 'cleared';
      run.state.reward = { ...r, x: p?.x ?? 0, z: p?.z ?? 0, taken: false, amount: type === 'lotus' ? 0.3 : type === 'soma' ? 1 : 10 };
      return true;
    },
    /** Open a blessing offer from a giver right now. */
    offer(giver = 'indra') {
      if (!debug.reward('blessing', giver)) return false;
      return takeReward();
    },
    dialogue: (key) => playDialogue(key, { force: true }),
    sliceEnd,
    state: () => run.state,
  };

  return {
    system,
    debug,
    descend,
    toHall,
    takeReward,
    choose,
    enterDoor,
    sliceEnd,
    wave: () => ({ index: waveIdx, total: run.chamber?.waves?.length || 0 }),
    get busy() {
      return busy;
    },
  };
}
