import { describe, expect, it, vi } from 'vitest';
import BAL from '../data/balance.json';
import { createRng } from '../game/rng.js';
import { installRun } from './index.js';
import { DEATH_BEAT } from './flow.js';

const STEP = 1 / 60;

function memSave(init = {}) {
  const data = { ...init };
  return { data, get: (k, f = null) => (k in data ? JSON.parse(JSON.stringify(data[k])) : f), set: (k, v) => ((data[k] = JSON.parse(JSON.stringify(v))), true) };
}

function fakeSim() {
  let n = 1;
  const state = {
    time: 0,
    hitstop: 0,
    player: { id: 'player', x: 0, z: 0, px: 0, pz: 0, fx: 0, fz: -1, hp: 100, maxHp: 100, alive: true, action: 'idle' },
    enemies: [],
    cleared: true,
  };
  const calls = { spawn: [], mods: [], player: [], load: [] };
  return {
    state,
    calls,
    loadChamber(ch) {
      calls.load.push(ch.id);
      state.enemies = [];
      Object.assign(state.player, { x: ch.entry.x, z: ch.entry.z, px: ch.entry.x, pz: ch.entry.z });
    },
    spawnWave(list) {
      calls.spawn.push(list);
      for (const s of list) state.enemies.push({ id: `e${n++}`, kind: s.kind, x: s.x, z: s.z, alive: true, statuses: {} });
    },
    setMods(m) {
      calls.mods.push(m);
    },
    setPlayer(o) {
      calls.player.push(o);
      if (o.maxHp != null) state.player.maxHp = o.maxHp;
      if (o.hp != null) state.player.hp = Math.min(o.hp, state.player.maxHp);
    },
    debug: {
      killAll() {
        for (const e of state.enemies) e.alive = false;
      },
    },
  };
}

function fakeCtx({ seed = 1, save = memSave(), api = null } = {}) {
  const byType = new Map();
  const events = [];
  const ctx = {
    rng: createRng(seed),
    state: { paused: false, menu: null, prompt: null, chamber: null, timeScale: 1 },
    events,
    emit(type, data = {}) {
      events.push([type, data]);
      for (const fn of [...(byType.get(type) || [])]) fn(data);
    },
    on(type, fn) {
      if (!byType.has(type)) byType.set(type, new Set());
      byType.get(type).add(fn);
      return () => byType.get(type).delete(fn);
    },
    save,
    api: api || { soloStart: vi.fn(async () => ({ token: 'tok', seed: 9 })), soloFinish: vi.fn(async () => ({ ok: true })) },
    input: { actions: { interact: false } },
    sim: fakeSim(),
    view: { cinematic: vi.fn() },
    transitions: [],
    transition(kind, between) {
      ctx.transitions.push(kind);
      between?.();
      return Promise.resolve();
    },
    loadChamber(ch) {
      ctx.state.chamber = ch;
      ctx.sim.loadChamber(ch);
      ctx.emit('chamber', { chamber: ch });
    },
    openMenu(name) {
      ctx.state.menu = name;
      ctx.emit('menu', { name });
    },
    closeMenu() {
      ctx.state.menu = null;
      ctx.emit('menu', { name: null });
    },
    setPrompt(id, text, key = 'E') {
      if (text == null) {
        if (ctx.state.prompt?.id === id) ctx.state.prompt = null;
        return;
      }
      ctx.state.prompt = { id, text, key };
    },
    toast: vi.fn(),
    systems: [],
    snaps: [],
    addSystem(s) {
      ctx.systems.push(s);
    },
    addSnapshot(fn) {
      ctx.snaps.push(fn);
    },
  };
  return ctx;
}

const flush = () => new Promise((r) => setTimeout(r, 0));
function tick(ctx, seconds = STEP) {
  const n = Math.max(1, Math.round(seconds / STEP));
  for (let i = 0; i < n; i++) {
    for (const s of ctx.systems) s.update(STEP, ctx, !ctx.state.paused && !ctx.state.menu);
    ctx.input.actions.interact = false;
  }
}
function moveTo(ctx, x, z) {
  Object.assign(ctx.sim.state.player, { x, z, px: x, pz: z });
}
async function pressAt(ctx, x, z) {
  moveTo(ctx, x, z);
  tick(ctx, 0.4); // clear any interact cooldown
  ctx.input.actions.interact = true;
  tick(ctx);
  await flush();
}
const snap = (ctx) => Object.assign({}, ...ctx.snaps.map((f) => f()));
const station = (ctx, id) => ctx.state.chamber.stations.find((s) => s.id === id);

async function intoHall(ctx) {
  installRun(ctx);
  await ctx.run.toHall();
  tick(ctx, 1);
  if (ctx.state.menu === 'dialogue') ctx.dialogue.skip();
}

async function descend(ctx) {
  const gate = station(ctx, 'gate');
  await pressAt(ctx, gate.x, gate.z + 0.5);
  tick(ctx, 1);
  if (ctx.state.menu === 'dialogue') ctx.dialogue.skip();
}

async function takeRewardAndChoose(ctx) {
  const r = ctx.run.state.reward;
  await pressAt(ctx, r.x, r.z);
  if (ctx.state.menu === 'offer') {
    expect(ctx.run.choose(ctx.run.state.offer[0].id)).toBe(true);
  }
}

async function clearChamber(ctx) {
  for (let i = 0; i < 20 && ctx.run.state.phase === 'chamber'; i++) {
    tick(ctx, 1);
    for (const e of ctx.sim.state.enemies) e.alive = false;
  }
  tick(ctx, 0.1);
}

describe('run flow (fake sim, fake transition)', () => {
  it('title -> hall: the first time Yama greets the prince, skippable', async () => {
    const ctx = fakeCtx();
    installRun(ctx);
    expect(snap(ctx).phase).toBe('title');
    expect(ctx.state.chamber.kind).toBe('hall');
    await ctx.run.toHall();
    expect(ctx.run.state.phase).toBe('hall');
    tick(ctx, 1);
    expect(ctx.state.menu).toBe('dialogue');
    expect(snap(ctx).dialogue).toMatchObject({ id: 'yama-first', speaker: 'yama', index: 0 });
    expect(ctx.view.cinematic).toHaveBeenCalled();
    ctx.dialogue.skip();
    expect(ctx.state.menu).toBeNull();
    expect(ctx.view.cinematic).toHaveBeenLastCalledWith(null);
    // not again on a second visit from the title
    const ctx2 = fakeCtx({ save: ctx.save });
    installRun(ctx2);
    await ctx2.run.toHall();
    tick(ctx2, 1.5);
    expect(ctx2.state.menu).toBeNull();
  });

  it('hall stations: prompts, Yama, Chitragupta, the rack, the wheel', async () => {
    const ctx = fakeCtx();
    await intoHall(ctx);
    const throne = station(ctx, 'throne');
    moveTo(ctx, throne.x, throne.z + throne.r + 0.5);
    tick(ctx);
    expect(ctx.state.prompt).toEqual({ id: 'run', text: 'Speak with Yama', key: 'E' });
    await pressAt(ctx, throne.x, throne.z + throne.r + 0.5);
    expect(ctx.state.menu).toBe('dialogue');
    expect(ctx.dialogue.current.speaker).toBe('yama');
    ctx.dialogue.skip();
    const desk = station(ctx, 'desk');
    await pressAt(ctx, desk.x, desk.z + desk.r + 0.4);
    expect(ctx.dialogue.current.id).toBe('chitra-first');
    ctx.emit('menu:back', { name: 'dialogue' }); // Esc skips
    expect(ctx.state.menu).toBeNull();
    const rack = station(ctx, 'rack');
    await pressAt(ctx, rack.x + rack.r + 0.4, rack.z);
    expect(ctx.state.menu).toBe('rack');
    expect(snap(ctx).forge.weapons).toHaveLength(6);
    expect(ctx.run.unlock('gada').ok).toBe(false); // a new run has no Ashtadhatu: forging the gada is refused for its cost
    expect(ctx.run.unlock('gada').reason).toBe('cost');
    expect(ctx.run.equip('khadga').ok).toBe(true);
    ctx.emit('menu:back', { name: 'rack' });
    expect(ctx.state.menu).toBeNull();
    const wheel = station(ctx, 'wheel');
    await pressAt(ctx, wheel.x - wheel.r - 0.4, wheel.z);
    expect(ctx.toast).toHaveBeenLastCalledWith('The Wheel of Karma awakens soon', expect.anything());
    const stationEvents = ctx.events.filter((e) => e[0] === 'hall:station').map((e) => e[1].id);
    expect(stationEvents).toEqual(['throne', 'desk', 'rack', 'wheel']);
  });

  it('plays the whole slice: descent, Vishasura, the first shrine, 3 chambers, the sealed gate, back to the hall', async () => {
    const ctx = fakeCtx({ seed: 7 });
    await intoHall(ctx);
    const gate = station(ctx, 'gate');
    moveTo(ctx, gate.x, gate.z + 0.5);
    tick(ctx);
    expect(ctx.state.prompt.text).toBe('Descend to Paataala');
    await pressAt(ctx, gate.x, gate.z + 0.5);
    expect(ctx.transitions).toEqual(['descent']);
    expect(ctx.api.soloStart).toHaveBeenCalledTimes(1);
    // the arrival: no enemies, Vishasura, the shrine
    expect(ctx.state.chamber.kind).toBe('reward');
    expect(ctx.run.state).toMatchObject({ phase: 'cleared', realm: 'paataala', depth: 0, inRun: true });
    expect(ctx.run.state.reward).toMatchObject({ type: 'blessing', taken: false });
    expect(ctx.run.state.doors).toEqual([]);
    tick(ctx, 1);
    expect(ctx.dialogue.current?.id).toBe('vish-intro');
    ctx.dialogue.skip();
    // the doors stay shut until the shrine is used
    const ex = ctx.state.chamber.exits[0];
    moveTo(ctx, ex.x, ex.z + 0.6);
    tick(ctx);
    expect(ctx.state.prompt).toBeNull();
    const r = ctx.run.state.reward;
    moveTo(ctx, r.x, r.z);
    tick(ctx, 0.4);
    expect(ctx.state.prompt.text).toMatch(/^Accept .+'s blessing$/);
    await pressAt(ctx, r.x, r.z);
    expect(ctx.state.menu).toBe('offer');
    const s1 = snap(ctx);
    expect(s1.offerKind).toBe('blessing');
    expect(s1.offer).toHaveLength(3);
    expect(ctx.run.choose('not-a-card')).toBe(false);
    expect(ctx.run.choose(s1.offer[0].id)).toBe(true);
    expect(ctx.state.menu).toBeNull();
    expect(ctx.run.state.blessings).toHaveLength(1);
    expect(ctx.sim.calls.mods.at(-1).effects.length + Object.keys(ctx.sim.calls.mods.at(-1)).length).toBeGreaterThan(0);
    expect(ctx.run.state.doors.length).toBe(ctx.state.chamber.exits.length);

    for (let depth = 1; depth <= 3; depth++) {
      const door = ctx.run.state.doors[0];
      const exit = ctx.state.chamber.exits.find((e) => e.id === door.exitId);
      moveTo(ctx, exit.x, exit.z + 0.6);
      tick(ctx, 0.4);
      expect(ctx.state.prompt.text).toMatch(/^Enter: /);
      await pressAt(ctx, exit.x, exit.z + 0.6);
      expect(ctx.transitions.at(-1)).toBe('chamber');
      expect(ctx.run.state).toMatchObject({ phase: 'chamber', depth });
      expect(['combat', 'elite']).toContain(ctx.state.chamber.kind);
      expect(ctx.state.chamber.reward).toMatchObject({ type: door.reward.type });
      const spawnedBefore = ctx.sim.calls.spawn.length;
      await clearChamber(ctx);
      expect(ctx.sim.calls.spawn.length - spawnedBefore).toBe(ctx.state.chamber.waves.length);
      expect(ctx.run.state.phase).toBe('cleared');
      expect(ctx.run.state.chambers).toBe(depth);
      expect(ctx.run.state.reward).toMatchObject({ type: door.reward.type, taken: false });
      await takeRewardAndChoose(ctx);
      expect(ctx.run.state.reward.taken).toBe(true);
      if (depth < 3) expect(ctx.run.state.doors.every((d) => d.reward.type !== 'sealed')).toBe(true);
    }
    // the sealed gate
    expect(ctx.run.state.doors).toEqual([{ exitId: 'gate', reward: { kind: 'sealed', type: 'sealed', elite: false } }]);
    const sealed = ctx.state.chamber.exits[0];
    expect(sealed.sealed).toBe(true);
    moveTo(ctx, sealed.x, sealed.z + 0.6);
    tick(ctx, 0.4);
    expect(ctx.state.prompt.text).toBe('Approach the sealed gate');
    const punyaBefore = ctx.run.meta.punya;
    const runPunya = Math.round(ctx.run.state.punya);
    expect(runPunya).toBeGreaterThanOrEqual(3);
    await pressAt(ctx, sealed.x, sealed.z + 0.6);
    expect(ctx.run.state.phase).toBe('end');
    expect(ctx.dialogue.current.id).toBe('slice-end');
    expect(ctx.dialogue.current.speaker).toBe('vishasura');
    ctx.dialogue.skip();
    await flush();
    expect(ctx.transitions.at(-1)).toBe('slice-end');
    expect(ctx.run.state.phase).toBe('hall');
    expect(ctx.state.chamber.kind).toBe('hall');
    expect(ctx.run.meta.punya).toBe(punyaBefore + runPunya);
    expect(ctx.save.data.meta.punya).toBe(ctx.run.meta.punya);
    const s = snap(ctx);
    expect(s.summary).toMatchObject({ reason: 'slice-end', chambers: 3, punya: runPunya });
    expect(s.punya).toBe(ctx.run.meta.punya);
    expect(s.runPunya).toBe(0);
    expect(s.gold).toBe(0);
    expect(ctx.events.some((e) => e[0] === 'run:end' && e[1].summary.reason === 'slice-end')).toBe(true);
    expect(ctx.dialogue.story.flags.sawGatekeeper).toBe(true);
    expect(ctx.sim.state.player.hp).toBe(ctx.sim.state.player.maxHp);
    // Yama remarks on the gate
    tick(ctx, 1.2);
    expect(ctx.dialogue.current?.id).toBe('yama-post-gate');
    ctx.dialogue.skip();
  });

  it('death: player-dead -> a beat -> summary and the dead menu -> toHall -> rebirth at the pool', async () => {
    const ctx = fakeCtx({ seed: 3 });
    await intoHall(ctx);
    await descend(ctx);
    ctx.run.debug.goto('paataala', 1);
    tick(ctx, 1);
    expect(ctx.sim.state.enemies.length).toBeGreaterThan(0);
    for (const e of ctx.sim.state.enemies.slice(0, 2)) {
      e.alive = false;
      ctx.emit('kill', { id: e.id, kind: e.kind, x: e.x, z: e.z, boss: false });
    }
    ctx.sim.state.player.hp = 0;
    ctx.sim.state.player.alive = false;
    ctx.emit('player-dead', { x: 0, z: 0 });
    tick(ctx, DEATH_BEAT - 0.2);
    expect(ctx.state.menu).toBeNull();
    expect(ctx.run.state.phase).toBe('chamber');
    tick(ctx, 0.3);
    expect(ctx.run.state.phase).toBe('dead');
    expect(ctx.state.menu).toBe('dead');
    const s = snap(ctx);
    expect(s.summary).toMatchObject({ reason: 'dead', kills: 2, depth: 1 });
    expect(ctx.run.meta.records.deaths).toBe(1);
    expect(ctx.events.some((e) => e[0] === 'run:dead')).toBe(true);
    // the UI answers with toHall
    await ctx.run.toHall();
    expect(ctx.transitions.at(-1)).toBe('rebirth');
    expect(ctx.state.menu).toBeNull();
    expect(ctx.run.state.phase).toBe('hall');
    const pool = station(ctx, 'pool');
    expect([ctx.sim.state.player.x, ctx.sim.state.player.z]).toEqual([pool.x, pool.z]);
    expect(ctx.sim.state.player.alive).toBe(true);
    expect(ctx.sim.state.player.hp).toBe(BAL.combat.player.health);
    expect(ctx.events.some((e) => e[0] === 'run:rise')).toBe(true);
    tick(ctx, 1);
    expect(ctx.dialogue.current?.id).toBe('yama-post-1');
  });

  it('a closed death screen or offer comes back (the run cannot go on without an answer)', async () => {
    const ctx = fakeCtx({ seed: 4 });
    await intoHall(ctx);
    await descend(ctx);
    ctx.run.debug.offer('agni');
    expect(ctx.state.menu).toBe('offer');
    ctx.closeMenu();
    tick(ctx, 0.1);
    expect(ctx.state.menu).toBe('offer');
    ctx.run.choose(ctx.run.state.offer[0].id);
    expect(ctx.state.menu).toBeNull();
  });

  it('lotus, Punya and gold rewards apply at once and then open the doors', async () => {
    const ctx = fakeCtx({ seed: 5 });
    await intoHall(ctx);
    await descend(ctx);
    ctx.run.debug.goto('paataala', 1);
    await clearChamber(ctx);
    const goldAfterClear = ctx.run.state.gold;
    expect(goldAfterClear).toBeGreaterThan(0);
    expect(ctx.run.state.punya).toBe(BAL.economy.punya.per_chamber[0]);
    // swap the placed reward for a lotus and take it while hurt
    ctx.sim.state.player.hp = 40;
    ctx.run.state.reward = { kind: 'lotus', type: 'lotus', elite: false, x: 0, z: -1.5, taken: false, amount: BAL.economy.lotus_heal };
    await pressAt(ctx, 0, -1.5);
    expect(ctx.sim.state.player.hp).toBe(40 + Math.round(100 * BAL.economy.lotus_heal));
    expect(ctx.events.some((e) => e[0] === 'heal')).toBe(true);
    expect(ctx.run.state.doors.length).toBe(ctx.state.chamber.exits.length);
    // the debug reward helper: gold at the prince's feet
    ctx.run.debug.reward('gold');
    ctx.input.actions.interact = true;
    tick(ctx, 0.5);
    ctx.input.actions.interact = true;
    tick(ctx);
    expect(ctx.run.state.gold).toBe(goldAfterClear + 10);
  });

  it('reports the run to the solo API with whole numbers, only past 20 seconds', async () => {
    const ctx = fakeCtx({ seed: 6 });
    await intoHall(ctx);
    await descend(ctx);
    await flush();
    ctx.run.debug.goto('paataala', 1);
    tick(ctx, 25);
    ctx.run.debug.die();
    tick(ctx, DEATH_BEAT + 0.1);
    await flush();
    expect(ctx.api.soloFinish).toHaveBeenCalledTimes(1);
    const body = ctx.api.soloFinish.mock.calls[0][0];
    expect(body.token).toBe('tok');
    for (const k of ['earned', 'seconds', 'distance', 'quests', 'fares', 'style']) expect(Number.isInteger(body[k])).toBe(true);
    expect(body.seconds).toBeGreaterThanOrEqual(25);
    expect(body.style).toBe(1);
    // a short run is not reported
    const ctx2 = fakeCtx({ seed: 6 });
    await intoHall(ctx2);
    await descend(ctx2);
    await flush();
    ctx2.run.debug.die();
    tick(ctx2, DEATH_BEAT + 0.1);
    await flush();
    expect(ctx2.api.soloFinish).not.toHaveBeenCalled();
  });

  it('elite doors double the chamber budget weight and the blessing rarity rolls', async () => {
    const ctx = fakeCtx({ seed: 8 });
    await intoHall(ctx);
    await descend(ctx);
    ctx.run.state.phase = 'cleared';
    ctx.run.state.doors = [{ exitId: ctx.state.chamber.exits[0].id, reward: { kind: 'gold', type: 'gold', elite: true } }];
    await ctx.run.enterDoor(ctx.run.state.doors[0].exitId);
    expect(ctx.state.chamber.kind).toBe('elite');
    expect(snap(ctx).elite).toBe(true);
    await clearChamber(ctx);
    const r = ctx.run.state.reward;
    expect(r.amount).toBeGreaterThanOrEqual(Math.round(BAL.economy.gold.door[0] * 0.8 * BAL.run.elite.reward_multiplier));
  });

  it('snapshot carries every run key and the debug hooks work', async () => {
    const ctx = fakeCtx({ seed: 9 });
    await intoHall(ctx);
    const s = snap(ctx);
    for (const k of ['phase', 'realm', 'realmName', 'depth', 'gold', 'runGems', 'punya', 'ashtadhatu', 'blessings', 'offer', 'offerKind', 'reward', 'doors', 'summary', 'kills', 'time', 'forge', 'dialogue', 'meta', 'wave']) {
      expect(k in s).toBe(true);
    }
    expect(s.realmName).toBe('Hall of Yama');
    ctx.run.debug.goto('paataala', 2);
    expect(ctx.run.state).toMatchObject({ phase: 'chamber', depth: 2, inRun: true });
    expect(ctx.run.debug.give('agni-dash')).toBe(true);
    expect(ctx.sim.calls.mods.at(-1).dashKind).toBe('fire');
    expect(ctx.run.debug.give('nope')).toBe(false);
    ctx.run.debug.clear();
    tick(ctx, 0.2);
    expect(ctx.run.state.phase).toBe('cleared');
    ctx.run.debug.goto('hall');
    expect(ctx.run.state.phase).toBe('hall');
    expect(snap(ctx).realmName).toBe('Hall of Yama');
  });
});

describe('run flow inside the real game core (createGame + ctx.transition)', () => {
  it('descends through the gate with the lead transition and the stand-in sim', async () => {
    vi.resetModules();
    vi.doMock('@/platform/gfx', () => ({ createLoop: () => ({ start() {}, dispose() {}, setMaxFps() {} }) }));
    vi.doMock('@/lib/api.js', () => ({ api: { post: async () => ({}) } }));
    vi.doMock('../render/view.js', () => ({ createView: () => ({ render() {}, resize() {}, setChamber() {}, dispose() {} }) }));
    vi.doMock('../audio/index.js', () => ({ installAudio: () => ({ dispose() {} }) }));
    const { createGame } = await import('../game/Game.js');
    const game = createGame({ canvas: null, seed: 12 });
    const { ctx } = game;
    ctx.save = memSave();
    expect(ctx.run.state.phase).toBe('title');
    await ctx.run.toHall();
    game.advance(1.2);
    ctx.dialogue.skip();
    const gate = ctx.state.chamber.stations.find((s) => s.id === 'gate');
    Object.assign(ctx.sim.state.player, { x: gate.x, z: gate.z + 0.5, px: gate.x, pz: gate.z + 0.5 });
    game.advance(0.5);
    expect(ctx.state.prompt?.text).toBe('Descend to Paataala');
    ctx.input.press('interact');
    game.advance(STEP);
    expect(ctx.state.transition?.kind).toBe('descent');
    game.advance(3); // one synchronous call: the flow must carry on inside it (debug.step and screenshots rely on it)
    expect(ctx.state.transition).toBeNull();
    expect(ctx.state.chamber.kind).toBe('reward');
    expect(ctx.run.state.phase).toBe('cleared');
    // the shrine, a door and the first wave, all inside synchronous advances
    ctx.dialogue.skip();
    ctx.run.takeReward();
    ctx.run.choose(ctx.run.state.offer[0].id);
    ctx.run.enterDoor(ctx.run.state.doors[0].exitId);
    game.advance(2);
    expect(ctx.run.state).toMatchObject({ phase: 'chamber', depth: 1 });
    expect(ctx.sim.state.enemies.length).toBeGreaterThan(0);
    ctx.run.debug.die();
    game.advance(2);
    expect(ctx.state.menu).toBe('dead');
    ctx.run.toHall();
    game.advance(3);
    expect(ctx.run.state.phase).toBe('hall');
    expect(ctx.state.chamber.kind).toBe('hall');
    expect(ctx.sim.state.player.alive).toBe(true);
    await flush();
    game.dispose();
  });
});
