# Eternal Wars: architecture and contracts

An isometric action roguelite (three.js): Amarendra Baahubali, murdered in Mahishmati, fights up through the realms of the afterlife,
chamber by chamber, choosing blessings from Devas and Asuras; every death returns him to the hall of Yama. A SOLO game of the Jalebi Games
hub (`/play/eternal-wars`, manifest `manifest.js`, route `src/pages/SoloGame.jsx`, docs/ADDING_A_GAME.md section 9).
Design document: https://claude.ai/artifact/RMnK2GKdKi7LombRrN2RNn . Concept art: `assets-source/eternal-wars/concepts/*.png` (LOOK at them).

**Read this before touching anything. Six agents work in parallel: edit only the files you own. A file you do not own that you need changed:
do not edit it; put the exact request in your final report.** You may create new files inside your own area.

## Conventions (get these wrong and things are mirrored or invisible)
- Units: metres, seconds. Arena centred on (0, 0), y is up. **The view is a fixed ORTHOGRAPHIC isometric one, turned 45 degrees**
  (`game/config.js` VIEW_YAW / VIEW_PITCH, "Camera" below): the camera sits toward **+x +z** looking down 30 degrees, so the far corner of a
  room (-x -z) is at the TOP of the screen, the near corner (+x +z) at the bottom, +x runs right-and-down the screen and -z right-and-up.
  Screen right on the floor is `VIEW_RIGHT` (0.707, -0.707), screen up is `VIEW_FWD` (-0.707, -0.707). Walls facing -x / -z are the FAR walls
  (tall, the doors are on them), walls facing +x / +z the NEAR ones (kept low) (`render/arena/geometry.js` sideOf).
- Movement input is screen-relative: W walks up the screen (VIEW_FWD), D right (VIEW_RIGHT); `actions.moveX/moveZ` arrive already in WORLD space.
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
ctx.view                      the renderer (WORLD agent): createView(...)  { scene, camera (THREE.OrthographicCamera: no .aspect), aspect, rig, renderer, quality,
                              render(alpha, dt), resize(w,h), setChamber(chamber), screenToGround(sx, sy) -> {x,z}, worldToScreen(x, y, z) -> {x, y, visible},
                              cinematic(spec|null), dispose() }
ctx.feel                      the presentation time-scale (sim/timescale.js): hit-stop dips and slow motion, see "Feel" below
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
`ctx.input.actions` is refreshed once per fixed step and handed to `sim.step(dt, actions)`. Every direction is SCREEN-relative on the way in
(keys, sticks, the touch stick: up = the top of the screen) and WORLD space on the way out: `screenToWorldDir(sx, sz)` (game/config.js) turns
it by VIEW_YAW, so W = VIEW_FWD, D = VIEW_RIGHT, W+D = world -z. The mouse aims at the ground point under the cursor (`view.screenToGround`,
a ray through the orthographic camera onto y = 0).
```
{ moveX, moveZ        -1..1 world space (already normalised so the diagonal is not faster)
  aimX, aimZ          unit vector, world space: right stick (turned like the move) > the ground under the mouse relative to the player > the move direction > (0,0)
  aiming              true when the aim comes from the mouse or the right stick
  strike, dash, cast, interact, pause     true for exactly ONE step after a press (the sim buffers combat presses itself, per kind)
  specialPress        true for ONE step after the special's press (a click shorter than a step still fires it)
  special             true while held (a hold powers the slam up);  specialReleased  true for one step on release
}
```
**The controls (the reference roguelite's layout) are ONE table, `BINDINGS` in game/input.js** (keys by KeyboardEvent.code with a short
`glyph` and an `alt`, the mouse button, the pad button with its Xbox / PlayStation names): the key, mouse and pad maps are built from it,
and the UI draws its glyphs and its controls list from it.
Keys: WASD / arrows move; **LMB** (or J) strike; **RMB** (or L) special; **Shift or Space** dash; **Q** (or K) cast; E interact; Esc / P pause.
Gamepad: left stick move, right stick aim, X/Square strike, Y/Triangle special, A/Cross dash, RT cast, B/Circle interact, Start pause.
Touch (UI agent draws the controls): `ctx.input.setTouchStick(x, z)`, `ctx.input.press(name)` / `ctx.input.release(name)` for strike/dash/cast/special/interact/pause.
`ctx.input.held(name)` is there for UI menus. While `state.menu` is set the actions are all neutral. A click on the canvas, or on a HUD
layer over it, is the game's; a click on a UI control (button, link, input, `[role=button]`, `[data-ew-ui]`) is not. A click also aims.

### Combat feel: the numbers (COMBAT; sim/tuning.js PLAYER, sim/player.js)
Matched to the reference isometric roguelite's data (its frames at 60 fps; its distances x 0.012 m per unit: its 1920-unit screen = our
23.1 m), then pushed where that makes the hands faster:
```
                     reference                                   ours
run                  540 u/s = 6.5 m/s, rotation 216000 deg/s    6.5 m/s, velocity meets the keys in ONE step, facing snaps
visual turn          cosmetic 1340 deg/s (180 deg in 134 ms)     120 rad/s = 6900 deg/s (180 deg in 26 ms); actions snap at once
strike 1 / 2 / 3     wind-up 4 / 10 / 18 frames                  4 / 8 / 15 frames (the blade crosses the front on that frame)
  next swing from    fire + 11 / 14 / 25 frames (15/24/43 total) 14 / 21 / 38 frames (combo 1.22 s; reference 1.37 s)
  no-dash commit     5 / 3 / 12 frames after the hit             3 / 3 / 8 frames
  combo window       0.425 / 0.35 s after the hit                0.45 / 0.45 s
  moving             S1 walk at 35%, S2/S3 held, S3 lunge 600u/s S1 drift 35%, S2/S3 held, S3 lunges 1.2 m; moving frees a swing at its chain point
  damage             20 / 25 / 30                                12 / 14 / 28 (calibrated: tuning.js CALIBRATION)
  hit shape          arc 165 deg x 3.1 m; S3 rect 2.9 x 1.7 m     arc 149 deg x 2.0 m; S3 rect 2.1 x 1.4 m (= the Khadga's visible reach)
  auto-lock          100 u / 90 deg; S3 400 u / 135 deg           3.4 m / +-45 deg (mouse +-30); S3 5 m / +-66 deg (mouse +-35)
dash                 0.21 s, 300-400 u (3.6-4.8 m), ease-out     0.2 s, 4.2 m, speed falling to 20% (fast out), fires on the press step
  invulnerable       0.24 s                                       0.24 s
  charges            1 (+1 from the first mirror upgrade)         2 (+1 from the "second dash" blessing), the clip refills together
  recharge           0.74 s full clip                             0.55 s after the last dash ends; chains from 7 frames; late WASD re-aims (3 frames)
  after the dash     speed x0.65 for 15 frames                    none (the run takes over at full speed)
dash-strike          instant, 400 u/s lunge, 0.45 s window        2-frame slash + 0.7 m lunge, from 7 frames into the dash to 0.25 s after; combo goes on at 2
special              0.3 s charge then fire, 0.5 s cooldown       tap: slam at 0.25 s; hold: +0.35 s power-up (auto-release); 0.5 s cooldown
cast                 13-frame wind-up, rooted                     thrown on the press frame, dash-cancelable at once, moving frees it after 0.15 s
input buffer         trigger lock                                 dash 0.15 s, strike 0.25 s, special / cast 0.2 s; the newest press wins
```
Measured in a real browser with real key / mouse events (`node scripts/ew/feel-probe.mjs --port <vite> --cdp <port> --gpu`): see the
probe's report. Hero swing poses: render/actors/pose.js HERO_SWING maps the sim's swing clock to the clips so the blade crosses the front
on the active frame; render/actors/hero-reach.test.js checks the blade's reach and sweep against each hit shape.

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
sim.step(dt, actions)             one fixed step (always a fixed STEP: the sim never freezes; hit-stop / slow motion only change how OFTEN it is stepped, see "Feel")
sim.hold(actions)                 a real step that runs no sim step (inside a time-scale dip): the presses are noted into the sim's buffer, nothing moves
sim.setMods(mods)                 the run's modifiers (blessings + hall upgrades), see below
sim.setPlayer({ hp, maxHp, gemMax })   carry health between chambers
sim.state = {
  time, hitstop (always 0 now: kept for old readers), shake (0..1, decays; the camera's only shake source),
  player: { id:'player', x, z, px, pz, fx, fz, r, hp, maxHp, gems, gemMax, gemT (0..1 refill progress), alive,
            action: 'idle'|'run'|'strike'|'dash'|'cast'|'special'|'hurt'|'dead', combo (1..3 while striking), actionT (s in action), charge (0..1),
            actionDur (s: the current swing / dash / cast / flinch), hitAt (s: the swing's active frame), dashStrike (the swing is the dash-strike),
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
`zone {id, kind, x, z, r}`, `projectile {id, kind, x, z}`, `heal {amount, hp}`, `chain {from:{x,z}, to:[{x,z}], element}`,
`impact {weight, source, x, z, fx, fz, hits, kills}` (one per landed ACTION; weight 'light'|'heavy'|'veryHeavy'|'block'|'hurt'),
`last-kill {id, kind, x, z, boss, iframes}` (the final foe of the final wave, just before `cleared`; the prince is invulnerable for `iframes` s).

### Feel: time-scale, impacts, the last kill (COMBAT feel agent: sim/timescale.js, render/vfx/feel.js)
- **No sim freeze.** `ctx.feel = createTimeScale({ step })` turns real time into whole fixed sim steps through an accumulator: Game.js calls
  `n = ctx.feel.advance(dt, ctx.state.timeScale)` per real step and runs `sim.step` n times (0 or 1), `sim.hold(actions)` when n is 0; the
  render alpha is `ctx.feel.alpha(realAlpha)`. Same inputs per sim step -> the same fight, whatever the time-scale did on screen.
  `ctx.feel.trigger('light'|'heavy'|'veryHeavy'|'block'|'hurt'|'lastKill'|'defiance', { reduced })` starts an envelope (TIMESCALE in
  sim/timescale.js; the smallest running one wins; reduced motion halves the depth); `ctx.feel.scale` is the current time-scale (actors and
  vfx animate on it), `ctx.feel.reset()` drops everything (new chamber).
- `impact {weight}` -> vfx/feel.js dips the time-scale by weight, rumbles the pad; audio layers the impact sound by weight.
- `last-kill` -> after a 0.15 s beat time eases to 0.35 for 0.6 s and back; vfx/feel.js emits `feel:lastkill {phase:'start', x, z}` then
  `feel:lastkill {phase:'end'}` (the UI hides the combat HUD between them, the music draws back) and `camera:punch`; audio plays the big kill.
- `camera:punch {zoom, in, hold, out}` -> the camera rig's zoom accent (`rig.punch`): eases to `zoom` x the room zoom over `in` s, holds
  `hold` s, eases back over `out` s (last kill 1.1 / .08 / .45 / .4; death defiance 1.03 / .045 / 0 / .25). Skipped with reduced motion.
- `ui:sound {id}` -> the UI's menus ask the audio for a cue: id 'hover'|'confirm'|'back'|'open'|'close'|'tick'|'error'|'reward'.
- `player-revive` / `death-defiance` (when the run has a second life) -> a near-freeze and a small punch.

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
`src/games/autowala/render/renderer.js` and `game/Game.js` do), the camera (`camera.js`, "Camera" below: the fixed orthographic isometric view
following the player with a little look-ahead toward the aim, shake from `sim.state.shake` only, `camera:punch` zoom accents, respects
`ctx.quality.reducedMotion`), the painted materials (`materials.js`),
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

## Camera (`render/camera.js` + `render/view.js`; numbers from the reference isometric roguelites)
**A fixed ORTHOGRAPHIC isometric view; the angle NEVER changes** (gameplay, cinematics, transitions all only pan and zoom).
- Angle: looks down `VIEW_PITCH` = 30 degrees from the horizontal (a floor circle reads as a 2:1 ellipse: sin 30 = 0.5), turned `VIEW_YAW` =
  45 degrees about the vertical, sitting toward +x +z (the floor grid reads as 2:1 diamonds; walls and pillars keep their height: a 1 m post
  is cos 30 of a floor metre on screen). `CAM.dist` = 60 m from the look point (orthographic: only clipping and the distance haze care;
  view.js moves the palette's haze bands out by CAM.dist - 24). Clip planes CAM.near 1 / CAM.far 220.
- Framing: zoom 1 shows `CAM.baseWidth` = 23.1 m of floor across a 16:9 screen; rooms use `chamber.zoom` if set, else 0.85 for combat
  (about 27 m across: ~4.2 s of the prince running) and 0.8 for the hall. The prince (~1.8 m) is about a tenth of the screen height. Wider
  screens see more width, narrower ones a little more height; a portrait phone still sees at least 13 m across (`viewHalf(aspect)`).
- View space: u = screen right, v = screen up, both measured on the floor (`toView`, `fromView`, `basis`). The room clamp works on the
  floor's view-space bounds (`viewBoundsOf(chamber.floor)`, a diamond's bounding box): the view shows at most 4.5 m beyond the room toward
  the bottom, 6 m to the sides and 10 m up the screen (the far walls and gates rise there); a room smaller than the view holds still on that axis.
- Follow: the look point chases the prince with ~0.15 s exponential damping (frame-rate independent) plus a lean of up to 1.2 m toward a
  live aim (half that along the move without one), smoothed on its own (0.3 s). **Keep-in-view beats the room clamp**: his feet never sit
  lower than 60 % of the half-height below the centre (the HUD band), higher than 72 % above it, or beyond 80 % of the half-width.
- Shake: `sim.state.shake` (0..1) only, LINEAR, level 1 = 9 px per axis at 1080p, along the screen axes (the view never turns); off with
  reduced motion. `camera:punch` -> `rig.punch(zoom, in, hold, out)` multiplies the zoom.
- Cinematic: `ctx.view.cinematic({ target: {x, z} | 'npc:<id>' | 'player', zoom = 1.35 (x the room zoom), letterbox = true })` pans onto the
  speaker (the look point lifts 0.9 m to the chest) and zooms in over 1.3 s; `ctx.view.cinematic(null)` eases back over 0.8 s.
- Mouse: `view.screenToGround(sx, sy)` casts the orthographic ray (parallel to the view) onto y = 0; `view.worldToScreen(x, y, z)` is its
  inverse for HUD anchors. The canvas aspect is `view.aspect` (the orthographic camera has none).
- Backdrop (`render/sky/`): built in a group turned by VIEW_YAW (in it -z is straight up the screen); the painted backdrop
  (`public/art/eternal-wars/backdrops/{hall,paataala}.webp`) is a screen-facing plane far up the screen and low, drawn as a sky layer right
  after the depths (no depth test, faded edges) and drifting at half the camera's pan, so its upper part shows above the far walls.

## Transitions (lead adds `ctx.transition` to Game.js)
`await ctx.transition(kind)` with kind 'descent' (hall -> Paataala), 'rebirth' (death -> hall), 'chamber' (door -> next chamber), 'slice-end'.
It emits `transition {kind, phase: 'out', duration}`, waits, the caller loads the next chamber, then emits `transition {kind, phase: 'in', duration}`.
UI draws the full-screen painted fade / ink wipe. WORLD (`render/transitions.js`, pure) PANS and ZOOMS the camera (pitch / yaw / dist never
change; zooms are multiples of the room zoom) and fades the scene exposure:
descent out: a push toward the hall's gate (x1.9) into the dark; descent in: starts 10 m up the screen from the entry, pulled out (x0.6), and
settles onto it while the realm card shows (a crane-down read); rebirth out: x1.25 on the fallen prince; rebirth / slice-end in: settles out
of a close look at the pool (x1.35); chamber out: x1.15 toward the door; chamber in: x1.15 settling to the game view; slice-end out: x0.7.
With reduced motion the camera holds still and only the light fades.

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
