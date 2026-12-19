// STAND-IN (lead) until the RUN agent replaces this whole folder. Implements the ARCHITECTURE.md run contract minimally:
// title -> hall -> (walk to the far edge or press Begin) -> a Paataala chamber with one wave -> doors -> the next chamber.
export function octagon(w = 24, d = 18, cut = 4) {
  const x = w / 2;
  const z = d / 2;
  return [
    { x: -x + cut, z: -z }, { x: x - cut, z: -z }, { x, z: -z + cut }, { x, z: z - cut },
    { x: x - cut, z }, { x: -x + cut, z }, { x: -x, z: z - cut }, { x: -x, z: -z + cut },
  ];
}

export function hallChamber() {
  return {
    id: 'hall', seed: 1, realm: 'hall', kind: 'hall', floor: octagon(30, 22, 5), obstacles: [], hazards: [],
    entry: { x: 0, z: 6 }, exits: [{ id: 'gate', x: 0, z: -11, fx: 0, fz: -1 }],
    stations: [{ id: 'pool', x: 0, z: 6, r: 1.6 }, { id: 'throne', x: 0, z: -8, r: 2 }, { id: 'mirror', x: 9, z: -2, r: 1.2 }],
    waves: [], boss: null, decor: { variant: 0 },
  };
}

export function combatChamber(rng, realm = 'paataala', depth = 1) {
  const n = 3 + Math.min(4, depth);
  const wave = Array.from({ length: n }, () => ({ kind: rng.pick(['spear', 'brute', 'dancer']), x: rng.range(-8, 8), z: rng.range(-6, 2) }));
  return {
    id: `${realm}-${depth}`, seed: rng.int(1, 1e9), realm, kind: 'combat', floor: octagon(), entry: { x: 0, z: 7 },
    obstacles: [{ id: 'p1', kind: 'pillar', x: -5, z: -1, r: 0.8, h: 3 }, { id: 'p2', kind: 'pillar', x: 5, z: 1, r: 0.8, h: 3 }],
    hazards: [{ id: 'g1', kind: 'gold', x0: -12, z0: -2, x1: -10.5, z1: 2, dps: 10, slow: 0 }],
    exits: [{ id: 'a', x: -4, z: -9, fx: 0, fz: -1 }, { id: 'b', x: 4, z: -9, fx: 0, fz: -1 }],
    stations: [], waves: [wave], boss: null, decor: { variant: depth % 3 },
  };
}

export function createRun({ rng, emit = () => {} } = {}) {
  const run = {
    state: { phase: 'title', realm: 'hall', realmIndex: 0, depth: 0, doors: [], reward: null, offer: null, blessings: [], runGems: 0, kills: 0, startedAt: 0, chambers: 0 },
    meta: { gems: 0, upgrades: { health: 0, dash: 0, gem: 0, damage: 0 }, records: { runs: 0, deaths: 0, victories: 0, bestDepth: 0, bestTime: 0, kills: 0 } },
    next: null,
    begin() {
      Object.assign(run.state, { phase: 'chamber', realm: 'paataala', depth: 1, doors: [], blessings: [], runGems: 0, kills: 0, chambers: 0 });
      run.next = combatChamber(rng, 'paataala', 1);
      emit('run:begin', {});
    },
    enterDoor(exitId) {
      run.state.depth += 1;
      run.state.phase = 'chamber';
      run.state.doors = [];
      run.next = combatChamber(rng, run.state.realm, run.state.depth);
      emit('run:door', { exitId });
    },
    choose() {},
    takeReward() {},
    buyUpgrade: () => false,
    mods: () => ({ effects: [] }),
    toHall() {
      run.state.phase = 'hall';
      run.next = hallChamber();
    },
  };
  return run;
}

export function installRun(ctx) {
  const run = createRun({ rng: ctx.rng.fork('run'), emit: ctx.emit });
  ctx.run = run;
  run.state.phase = 'title';
  ctx.loadChamber(hallChamber());
  let spawned = false;
  const sys = {
    update(dt, c, running) {
      if (run.next) {
        const ch = run.next;
        run.next = null;
        ctx.loadChamber(ch);
        spawned = false;
        if (ch.kind === 'hall') run.state.phase = 'hall';
      }
      if (!running) return;
      const ch = ctx.state.chamber;
      const p = ctx.sim.state.player;
      if (run.state.phase === 'title') return;
      if (ch?.kind === 'hall') {
        if (run.state.phase !== 'hall') run.state.phase = 'hall';
        const near = p.z < -7;
        ctx.setPrompt('begin', near ? 'Enter Paataala' : null);
        if (near && ctx.input.actions.interact) run.begin();
        return;
      }
      if (!spawned && ch?.waves?.length) {
        ctx.sim.spawnWave(ch.waves[0]);
        spawned = true;
      }
      if (ctx.sim.state.cleared && run.state.phase === 'chamber') {
        run.state.phase = 'cleared';
        run.state.doors = ch.exits.map((e) => ({ exitId: e.id, reward: { kind: 'gems' } }));
        emit('run:doors', { doors: run.state.doors });
      }
      if (run.state.phase === 'cleared') {
        const door = ch.exits.find((e) => Math.hypot(e.x - p.x, e.z - p.z) < 1.6);
        ctx.setPrompt('door', door ? 'Go through the door' : null);
        if (door && ctx.input.actions.interact) run.enterDoor(door.id);
      }
    },
    dispose() {},
  };
  function emit(type, data) {
    ctx.emit(type, data);
  }
  ctx.addSystem(sys);
  ctx.addSnapshot(() => ({ phase: run.state.phase, realm: run.state.realm, depth: run.state.depth, runGems: run.state.runGems, doors: run.state.doors, offer: run.state.offer, meta: run.meta, blessings: run.state.blessings }));
  return { dispose() {} };
}
