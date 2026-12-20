# Eternal Wars: architecture and contracts

An isometric action roguelite (three.js): Amarendra Baahubali, murdered in Mahishmati, fights up through the realms of the afterlife,
chamber by chamber, choosing blessings from Devas and Asuras; every death returns him to the hall of Yama. A SOLO game of the Jalebi Games
hub (`/play/eternal-wars`, manifest `manifest.js`, route `src/pages/SoloGame.jsx`, docs/ADDING_A_GAME.md section 9).
Design document: https://claude.ai/artifact/RMnK2GKdKi7LombRrN2RNn . Concept art: `assets-source/eternal-wars/concepts/*.png` (LOOK at them).

**Read this before touching anything. Six agents work in parallel: edit only the files you own. A file you do not own that you need changed:
do not edit it; put the exact request in your final report.** You may create new files inside your own area.

## Conventions (get these wrong and things are mirrored or invisible)
- Units: metres, seconds. Arena centred on (0, 0). **+x is screen-right, +z is screen-DOWN (toward the camera), y is up.**
  The camera looks from +z, high, toward -z (no 45-degree yaw): the far wall of a chamber is at the top of the screen, doors are on it.
- Movement input W = -z (up the screen), S = +z, A = -x, D = +x.
- A facing is a unit vector `(fx, fz)`. Models are built facing **+z**; `object.rotation.y = Math.atan2(fx, fz)` turns them to face `(fx, fz)`
  (helper `rotYFor(fx, fz)` in `game/config.js`).
- Simulation runs at a FIXED 60 steps a second (`STEP = 1/60`), rendering as often as the display allows and interpolating:
  every simulated entity keeps `px, pz` = its position at the START of the last step; render draws `lerp(px, x, alpha)`.
- Stack: React 19 + Vite, plain JS/JSX (no TypeScript), `three@0.187.0` (`import * as THREE from 'three'`, addons `'three/addons/...'`).
- **Hub CSP: `script-src 'self'`, `connect-src 'self'`, `img-src 'self' data: blob:`, `media-src 'self' blob: data:`: no CDN, no inline script, no eval,
  no external fonts or audio.** Game images live in `public/art/eternal-wars/`, audio in `public/audio/eternal-wars/` (or Web Audio synthesis).
- Fonts: `Bricolage Grotesque Variable`, `Plus Jakarta Sans Variable` (already bundled by the hub).
- `sim/` and `run/` are PURE: no three, no DOM, no React, no `Math.random` (use the injected rng), no `Date.now` (use the sim clock).
  They are unit-tested with vitest next to the code (`*.test.js`).
- Tests run from the **PowerShell** tool, NOT Git Bash (vitest fails in Git Bash on this machine):
  `Set-Location <your worktree>; npx vitest run src/games/eternal-wars`.
- 30 fps floor on ANY PC (hard requirement): every visual feature needs a cheaper path on the low tiers (`ctx.quality.tier`).

## Map of the code and who owns what
```
manifest.js, EternalWarsGame.jsx, NoWebgl.jsx, ARCHITECTURE.md        -- lead
game/   Game.js config.js input.js events.js rng.js snapshot.js debug.js -- lead (the core: loop, ctx, wiring)
sim/    everything                                                     -- COMBAT agent (player, enemies, bosses, combat, projectiles, zones)
run/    everything                                                     -- RUN agent (run flow, chambers, doors, rewards, blessings, hall, meta, saving)
render/ view.js materials.js camera.js quality.js arena/ sky/ lights   -- WORLD agent (renderer, painted look, arenas, camera, governor)
render/actors/  render/vfx/                                            -- ACTORS agent (characters + animation, effects, pickups, orbs)
ui/     everything (+ src/components/art/hub/EternalWarsArt.jsx, public/art/eternal-wars/) -- UI agent
audio/  everything (+ public/audio/eternal-wars/)                      -- AUDIO agent
```
`worker/games/solo.js` (the run API limits) and the manifest are the lead's: ask in your report.

## The game context (`ctx`), built in `game/Game.js`
```
ctx.STEP                      1/60
ctx.rng                       createRng(seed): () -> [0,1)   (sim and run get their own forks: ctx.rng.fork('sim'))
ctx.emit(type, data)          the event bus (sync).  game.on(fn) / ctx.on(type, fn) -> unsubscribe
ctx.input                     actions (below)
ctx.sim                       the combat simulation (COMBAT agent): createSim(...)
ctx.run                       the run / hall / meta state machine (RUN agent): createRun(...)
ctx.view                      the renderer (WORLD agent): createView(...)  { scene, camera, renderer, quality, render(alpha, dt), resize(w,h), setChamber(chamber), screenToGround(sx, sy) -> {x,z}, dispose() }
ctx.quality                   { tier: 'low'|'medium'|'high', reducedMotion: bool }   (WORLD agent keeps it current)
ctx.state                     { paused: bool, menu: string|null, prompt: {id,text,key}|null, timeScale: 1, chamber: chamber|null }
ctx.loadChamber(chamber)      lead: sim.loadChamber(chamber) + view.setChamber(chamber) + state.chamber = chamber + emit('chamber', {chamber})
ctx.openMenu(name)/closeMenu()  sets state.menu (the sim is paused while a menu is open) + emit('menu', {name})
ctx.setPrompt(id, text|null, key='E')   one "Press E to ..." hint at a time; setPrompt(id, null) clears it if it is still id's
ctx.toast(text, {tone:'info'|'good'|'bad'|'gold', ms})   emit('toast', ...)
ctx.addSystem({ update(dt, ctx), dispose(ctx) })   per fixed step, after sim.step (the run flow is one)
ctx.addFrame(fn(dt, alpha))   per rendered frame (audio, UI-free visuals)
ctx.addSnapshot(() => ({...}))  merge keys into the UI snapshot (~10 Hz)
ctx.save                      { get(key, fallback), set(key, value) }  localStorage under 'jalebi.ew.<key>.v1', never throws
ctx.api                       { soloStart() -> {token, seed}|null, soloFinish(body) -> result|null }  (POST /api/solo/eternal-wars/*, never throws)
```
Install order in `Game.js`: sim, view, run (`installRun(ctx)` adds the flow system), audio (`installAudio(ctx)`). A failing install is logged and skipped.
Each install exports `installX(ctx)` returning `{ dispose() }` and cleans up everything it made.

## Input: actions, not keys (`game/input.js`, lead)
`ctx.input.actions` is refreshed once per fixed step and handed to `sim.step(dt, actions)`:
```
{ moveX, moveZ        -1..1 (already normalised so the diagonal is not faster)
  aimX, aimZ          unit vector, world space: mouse position on the ground relative to the player; else the move direction; else null (0,0)
  aiming              true when the aim comes from the mouse or the right stick
  strike, dash, cast, interact, pause     true for exactly ONE step after a press (buffered for 120 ms if the sim is in hitstop or busy)
  special             true while held (charge);  specialReleased  true for one step on release
}
```
Keys: WASD / arrows move; LMB or J strike; Space dash; RMB or K cast; Shift or L special (hold); E interact; Esc / P pause.
Gamepad: left stick move, right stick aim, X/Square strike, A/Cross dash, RT cast, Y/Triangle special, B/Circle interact, Start pause.
Touch (UI agent draws the controls): `ctx.input.setTouchStick(x, z)`, `ctx.input.press(name)` / `ctx.input.release(name)` for strike/dash/cast/special/interact/pause.
`ctx.input.held(name)` is there for UI menus. While `state.menu` is set the actions are all neutral.

## Chamber data (RUN agent makes it; WORLD agent draws it; COMBAT agent collides with it)
```
chamber = {
  id, seed,
  realm: 'hall'|'paataala'|'mahatala'|'svarga',
  kind: 'hall'|'combat'|'elite'|'reward'|'boss',
  floor: [{x,z}, ...]              convex polygon, points in order around its edge (winding not significant), the walkable area. ~ 24 x 18 m for combat, bigger for bosses
  obstacles: [{ id, kind: 'pillar'|'statue'|'rubble'|'shrine'|'brazier'|'lily', x, z, r, h }]   solid circles
  hazards:   [{ id, kind: 'gold'|'deepwater'|'shallow'|'edge'|'venom', x0, z0, x1, z1, dps, slow }]  axis-aligned rects on the floor (slow: 0..1 speed loss)
  entry:     { x, z }               where the player appears (near the bottom edge, +z)
  exits:     [{ id, x, z, fx, fz }] door positions on the far wall (-z); 1..3 of them; closed until the chamber is cleared
  stations:  [{ id: 'pool'|'throne'|'desk'|'mirror'|'rack'|'court', x, z, r }]  hall only
  waves:     [[{ kind, x, z }], ...]  enemy kinds: 'spear'|'brute'|'dancer'|'naga'|'archer' ... and bosses 'gatekeeper'|'nagaQueen'|'indra'
  boss:      null | 'gatekeeper'|'nagaQueen'|'indra'
  decor:     { variant: int, ... }  free-form hints for the WORLD agent (which set dressing to use)
}
```

## The simulation (`sim/`, COMBAT agent)
```
createSim({ rng, emit }) -> sim
sim.loadChamber(chamber)          clears everything, builds colliders from floor/obstacles/hazards, places the player at chamber.entry
sim.spawnWave(list)               [{kind, x, z}] -> enemies (with a short spawn-in during which they cannot act or be hurt)
sim.step(dt, actions)             one fixed step. Does nothing while sim.state.hitstop > 0 except count it down.
sim.setMods(mods)                 the run's modifiers (blessings + hall upgrades), see below
sim.setPlayer({ hp, maxHp, gemMax })   carry health between chambers
sim.state = {
  time, hitstop (s), shake (0..1, decays),
  player: { id:'player', x, z, px, pz, fx, fz, r, hp, maxHp, gems, gemMax, gemT (0..1 refill progress), alive,
            action: 'idle'|'run'|'strike'|'dash'|'cast'|'special'|'hurt'|'dead', combo (1..3 while striking), actionT (s in action), charge (0..1),
            iframes (s), hurtFlash (0..1), speed (m/s now) },
  enemies: [{ id, kind, x, z, px, pz, fx, fz, r, hp, maxHp, alive, dying (0..1 death animation progress, removed at 1), spawn (0..1),
              action: 'idle'|'move'|'windup'|'attack'|'recover'|'stagger'|'block'|'dead', actionT,
              telegraph: null | { shape: 'circle'|'line'|'cone', x, z, r, len, w, fx, fz, t (0..1 until it lands) },
              statuses: { burn, slow, weaken, shock } (seconds left), hurtFlash (0..1), boss: bool, phase (bosses: 1..3) }],
  projectiles: [{ id, kind, owner: 'player'|'enemy', x, z, px, pz, vx, vz, r, life }],
  zones: [{ id, kind: 'fire'|'water'|'shadow'|'lightning'|'venom'|'quake', owner, x, z, r, t (s alive), life (s) }],
  cleared: bool                   all waves spawned and every enemy dead
}
```
Events the sim emits (the vfx, audio and UI react to these; payloads include positions so nobody has to look things up):
`swing {combo, x, z, fx, fz, heavy}`, `hit {target:'enemy'|'player', id, kind, x, z, amount, element, heavy, crit, blocked}`, `kill {id, kind, x, z, boss}`,
`dash {x, z, fx, fz}`, `cast {kind, x, z, fx, fz}`, `special {x, z, fx, fz, charge}`, `player-hurt {amount, hp}`, `player-dead {x, z}`,
`spawn {id, kind, x, z}`, `telegraph {id, kind, shape, x, z}`, `boss-phase {id, kind, phase}`, `wave {index, count}`, `cleared {}`,
`zone {id, kind, x, z, r}`, `projectile {id, kind, x, z}`, `heal {amount, hp}`, `chain {from:{x,z}, to:[{x,z}], element}`.

### Modifiers and blessing effects (RUN agent defines blessings, COMBAT agent runs the hooks)
```
mods = {
  damageMul, strikeSpeedMul, moveSpeedMul, dashDistMul, dashCharges (1|2), damageTakenMul, gemRegenMul, castDamageMul, specialDamageMul,
  castKind: 'bolt'|'lightning'|'fire'|'wave'|'shadow',      what the divine cast throws
  dashKind: null|'fire'|'shadow'|'water',                   what the dash leaves behind
  effects: [{ id, on: 'hit'|'heavy'|'dash'|'cast'|'kill'|'hurt'|'tick'|'clear', fn(api, ev) }]
}
api (built by the sim, given to every effect):
  api.damageCircle(x, z, r, amount, element)      api.chain(fromEnemyId, jumps, range, amount, element)
  api.status(enemyId, 'burn'|'slow'|'weaken'|'shock', seconds, power)      api.zone(kind, x, z, r, seconds, dps, element)
  api.heal(amount)        api.knockback(enemyId, fromX, fromZ, force)      api.nearest(x, z, n, range) -> [enemy]
  api.player() -> player  api.enemy(id) -> enemy|null   api.rng() -> [0,1)   api.emit(type, data)
ev = the event payload that triggered it (for 'hit': the hit; 'tick': { dt }).
```
Elements: `'physical'|'lightning'|'fire'|'water'|'shadow'`.

## The run (`run/`, RUN agent)
```
createRun({ rng, emit, save, api }) -> run            installRun(ctx) wires it: adds the flow system, prompts, snapshot keys, debug hooks
run.state = {
  phase: 'title'|'hall'|'chamber'|'cleared'|'offer'|'dead'|'victory',
  realm: 'hall'|'paataala'|'mahatala'|'svarga', realmIndex (0..2), depth (chamber number in the realm, 1-based),
  doors: [{ exitId, reward: { kind: 'lotus'|'deva'|'asura'|'gems'|'crown'|'boss'|'next-realm', giver?: 'indra'|'agni'|'varuna'|'vishasura' } }],
  reward: null | { kind, giver?, x, z, taken: bool }      the pickup in a cleared chamber (a lotus, a shrine with orbs, a pile of gems)
  offer: null | [{ id, giver, side: 'deva'|'asura', name, text, rarity }]   a blessing choice on screen
  blessings: [{ id, giver, side, name, text, level }], runGems, kills, startedAt (sim time), chambers (cleared so far),
}
run.meta = { gems (banked), upgrades: { health, dash, gem, damage }, records: { runs, deaths, victories, bestDepth, bestTime, kills } }
run.begin()                    hall -> first chamber of Paataala      run.choose(blessingId)     run.takeReward()     run.enterDoor(exitId)
run.buyUpgrade(key) -> bool    run.mods() -> mods for the sim         run.toHall()
```
The flow system (RUN agent, a `ctx.addSystem`) drives everything between fights: spawning waves (`sim.spawnWave`), noticing `sim.state.cleared`,
placing the reward, opening doors, the "Press E" prompts (reward, door, hall stations), `ctx.loadChamber(next)`, `sim.setMods(run.mods())`,
the player's death (`player-dead` -> a short beat -> phase 'dead' -> `ctx.openMenu('dead')` -> back to the hall), boss victory, saving.
Run events: `run:begin`, `run:offer {offer}`, `run:blessing {blessing}`, `run:reward {kind}`, `run:doors {doors}`, `run:door {exitId, reward}`,
`run:realm {realm}`, `run:dead {summary}`, `run:victory {summary}`, `hall:station {id}`, `meta {meta}`.

## Rendering (`render/`, WORLD + ACTORS agents)
`createView({ canvas, ctx })` (WORLD) builds the renderer (through `@/platform/gfx`: governor, quality tiers, dynamic resolution, as
`src/games/autowala/render/renderer.js` and `game/Game.js` do), the camera (`camera.js`: follows the player with a little look-ahead toward the aim,
eases between chambers, shake from `sim.state.shake` and `hit` events, respects `ctx.quality.reducedMotion`), the painted materials (`materials.js`),
the arena of the current chamber (`arena/`: floor, walls, pillars, gates at `exits` with the reward emblem above each from `run.state.doors`, hazards,
set dressing per realm, the hall's stations), the backdrop/sky per realm and the lights.
It owns the actor and effect managers and calls them every frame:
```
render/actors/index.js (ACTORS)   createActors({ scene, materials, ctx }) -> { update(sim.state, alpha, dt), dispose() }
                                  one THREE.Group per entity id (player, enemies, bosses, the hall NPCs Yama + Chitragupta from chamber.stations),
                                  procedural animation from entity.action / actionT / combo / fx,fz / dying / spawn / hurtFlash
render/vfx/index.js   (ACTORS)    createVfx({ scene, materials, ctx }) -> { onEvent(type, data), update(sim.state, run.state, alpha, dt), dispose() }
                                  slash arcs, dash after-images, telegraphs (from enemy.telegraph), projectiles, zones, chain lightning, hit sparks,
                                  death embers, heal, the reward pickup and the blessing orbs (from run.state.reward / run.state.offer)
render/materials.js   (WORLD)     createMaterials({ quality }) -> { paint({ color, shade?, halftone?: 0..1, emissive?, rim? }) -> THREE.Material (cached by key),
                                  glow(color) -> additive material, line(color) -> line material, ground(realm) -> material, dispose() }
```
The painted look (WORLD agent, in the materials, NOT as heavy full-screen passes): stepped ("toon") light, a screen-space halftone dot pattern in
the shadow side, warm rim light, a palette per realm (Paataala indigo/teal + gem light + molten gold; Mahatala turquoise/jade + coral; Svarga
rose/peach/gold + lilac shadows; hall: black stone, brass, thousands of oil lamps, silver light). Base palette: #18152f #ff5367 #ffce94 #ffe998.

## UI (`ui/`, UI agent)
`EternalWarsGame.jsx` (lead) mounts `<UiRoot game={game} snap={snap} />` from `ui/index.jsx`. Components never import `Game.js`; they talk to the
game only through `game.ctx` (`ctx.run.begin()`, `ctx.run.choose(id)`, `ctx.openMenu(...)`, `ctx.input.setTouchStick`, ...) and `game.on(fn)`.
Per-frame data (the boss bar's smooth drain, a damage number) reads `game.ctx.sim.state` in the component's own requestAnimationFrame, not the snapshot.

### Snapshot (~10 Hz, React state `snap`)
Core keys (lead): `paused, menu, prompt {id,text,key}|null, quality, fps, phase` + whatever the systems add:
RUN: `phase, realm, realmName, depth, runGems, meta, blessings, offer, reward, doors, summary, kills, time`.
COMBAT (through the lead's snapshot reader): `hp, maxHp, gems, gemMax, gemT, boss: {name, hp, maxHp, phase}|null, enemiesLeft`.

## Debug hooks (`window.__eternalwars`, dev and `?debug` only)
`{ ctx, game, debug: { step(seconds), pause(), resume(), god(on), killAll(), goto(realm, depth), boss(kind), give(blessingId), teleport(x, z), ...yours } }`.
Add your own under `debug.<area>` from your install function. `step(seconds)` runs that many fixed steps synchronously (screenshots in a
headless browser run at a few fps: fast-forward with it).

## Testing and screenshots
- Dev server: from your worktree, `npx vite --port <your port> --strictPort` (PowerShell, background; STOP it when you finish: stop only the
  process you started, by its id). Game URL: `http://127.0.0.1:<port>/play/eternal-wars?debug`.
- Headless screenshots: `node scripts/ew/shot.mjs --port <vite port> --cdp <your cdp port> --out <dir> --steps '<json>'` (lead), steps:
  `[{ "name": "x", "eval": "js run in the page", "step": seconds, "wait": ms }]`. Software GL is slow: fast-forward with `debug.step`.
- Before you report: your unit tests pass (`npx vitest run src/games/eternal-wars`), `npx vite build` passes, the screenshots look right,
  the browser console shows no errors.

---
# SLICE 1: the first playable slice (build THIS now; everything above stays the long-term contract)

**Scope, in order:** title screen -> hall of Yama (the prince rises from the pool of rebirth; first time: Yama's intro, skippable;
Chitragupta at his desk) -> weapon rack (Mayasura's forge: all six weapons shown, the Khadga equipped, the other five LOCKED with their
Ashtadhatu price) -> the hall gate (portal) -> transition (a camera dive + painted fade) -> Paataala ARRIVAL area (first time: Vishasura's
intro, skippable; then the first blessing shrine) -> 3 combat chambers (spear thrower, shield brute, twin-blade dancer) with doors and rewards
-> after the 3rd clear, a sealed gate: Vishasura says the gatekeeper waits beyond, "until next time" -> back to the hall with what was earned.
Death at any point -> the pool of rebirth. **NO bosses, NO Mahabali stall, NO other realms in slice 1.** Only the Khadga is playable.

## Numbers: `src/games/eternal-wars/data/balance.json`
A copy of `docs/eternal-wars/balance/balance.json` (the design source, checked by `docs/eternal-wars/balance/simulate.py`, 19/19 targets).
Import it (`import BAL from '../data/balance.json'`) instead of hard-coding: reward weights, door counts, rarity odds, blessing card weights,
level formula, enemy points (x `hp_per_point` x realm factor = health), wave sizes, Punya/gold/Ashtadhatu amounts, forge prices.
Real-time combat numbers that the balance model abstracts (hit damage, telegraph times) live in `sim/tuning.js` and must land near the model:
an average player loses about `pressure[0]` (0.52) health per second of fighting in Paataala and a chamber lasts 25-55 s.

## Camera (WORLD agent)
Gameplay: perspective, vertical FOV 32 degrees, pitched 52 degrees down, about 24 m from the look point, no yaw (doors at the top of the screen);
follows the prince with ~0.15 s damping and leans up to 1.5 m toward the aim; clamped to the room. Shake on heavy hits (off with reduced motion).
Cinematic: `ctx.view.cinematic({ target: {x, z} | 'npc:<id>', zoom, letterbox: true })` pushes in slowly on a speaker; `ctx.view.cinematic(null)` returns.

## Transitions (lead adds `ctx.transition` to Game.js)
`await ctx.transition(kind)` with kind 'descent' (hall -> Paataala), 'rebirth' (death -> hall), 'chamber' (door -> next chamber), 'slice-end'.
It emits `transition {kind, phase: 'out', duration}`, waits, the caller loads the next chamber, then emits `transition {kind, phase: 'in', duration}`.
WORLD animates the camera for it (the dive through the gate for 'descent'); UI draws the full-screen painted fade / ink wipe.

## Dialogue (RUN agent owns the data + logic, UI draws it)
`run/dialogue.js`: records `{ id, priority, playOnce, requires: { flagsTrue: [], flagsFalse: [], minRuns, maxRuns, seen: [], notSeen: [] },
lines: [{ speaker: 'yama'|'vishasura'|'chitragupta'|'prince', text }] }`, chosen like this: the highest priority record whose requirements hold.
`ctx.dialogue = { play(idOrTopic) -> Promise, next(), skip(), current }`: opens `ctx.openMenu('dialogue')`; snapshot key
`dialogue { id, speaker, name, portrait, text, index, total }`. Skip ends the whole conversation at once. Events `dialogue:start|line|end`.
Saved in `ctx.save` ('story': seen ids, flags, runs). Write the slice's lines: Yama's first greeting + 6 short post-run lines, Chitragupta 4,
Vishasura's first-meeting intro (6-8 lines, explains the war and the blessings) + 4 short repeat lines + the slice-end line. Plain, mythic, short.

## The hall (RUN: logic and prompts; WORLD: the room; ACTORS: Yama, Chitragupta, the weapons on the rack)
Stations: `pool` (spawn), `throne` (Yama: talk), `desk` (Chitragupta: talk / records), `rack` (opens menu 'rack'), `gate` (portal: 'Descend to
Paataala'), `wheel` (shown, locked: "The Wheel of Karma awakens soon"). Snapshot `forge { weapons: [{ id, name, unlocked, equipped, price }],
ashtadhatu }`; `ctx.run.equip(id)`, `ctx.run.unlock(id)` (spends Ashtadhatu from the save). Slice: only the Khadga can be equipped.

## Characters: stand-ins now, real 3D later (ACTORS)
3D models will arrive as `public/models/eternal-wars/<kind>.glb` (prince, spear, brute, dancer, yama, chitragupta, vishasura) with clips named
`idle run dash strike1 strike2 strike3 special cast hurt death rise talk`. Until a file exists, draw the procedural stand-in. Load with
GLTFLoader when present (lazy, cached, one AnimationMixer per actor, clip chosen from the sim fields); fall back silently when absent.

## Art in slice 1
Concept art to match: `A:\Coding\Projects\GameHub\assets-source\eternal-wars\concepts\` 07 (chamber), 09 (hall), 02 (Paataala), 11.
Final character designs: `A:\Coding\Projects\GameHub\assets-source\eternal-wars\characters\final\` (sheet-*.png, portrait-*.png).
Painted backdrops come later from the lead as `public/art/eternal-wars/backdrops/{hall,paataala}.webp`: load them if present, else your own.
