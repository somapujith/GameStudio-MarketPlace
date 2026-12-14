# Hands stream: smooth, responsive first-person hands and head

Branch `people/hands` (worktree `A:\Coding\Projects\GameHub-wt\people-hands`). Owner's complaint: "the hands and the movement is stuttery and
laggy ... make it smooth and more playable". Skills used: `game-feel` (anticipation / follow-through, overshoot curves, "ease everything that
moves", accessibility of motion), `camera-systems` (frame-rate independent smoothing with `1 - exp(-rate dt)` or a critically damped spring,
the 30 vs 144 fps check, no velocity jumps), `input-systems` (direct response to the player's input, smoothing only to filter jitter),
`three-best-practices` (`render-delta-time`, no allocation in the loop).

## Phase 1: what was wrong (root causes, in the code before this branch, commit `d37fc69`)

| # | where | what | effect |
|---|---|---|---|
| 1 | `models/viewmodel.js:375` | the pose is `lerp(idle, target, actW)`; `actW` only blends idle <-> action | when the action KIND changes inside a sequence (oil -> pour -> spread, flip -> take ...) the target jumps and the hand teleports |
| 2 | `models/viewmodel.js:471` | when `kind` becomes null the target IS the idle pose, so `lerp(idle, idle, actW)` | the hand snaps back to rest at the end of every sequence: the slow `actW` fade back was never visible |
| 3 | `models/viewmodel.js:438` | `kind = null` after `ACTION_MS` (auto timer) | same snap |
| 4 | `models/viewmodel.js:125`, `:135` | the steamer switches the right hand from a free hand to a spatula grip at u = 0.55, the kadai from a pinch to the jhara at u = 0.3 | teleports inside one action (22 m/s and 67 m/s) |
| 5 | `models/viewmodel.js:64-176` vs `scene/interp.js` `SEQ` | the action curves were written for 650 ms but the sequences play them in 0.22-0.4 s segments | frantic motion: the pour hit 8.8 m/s, the oil wipe made 2.2 loops in 0.22 s, the flip's spatula tip 9.2 m/s, the serve's return 5.6 m/s |
| 6 | `models/viewmodel.js:444-446` | sway target = per-FRAME look delta x 4, then `lastDyaw *= 0.5` per frame | frame-rate dependent: the sway at 30 fps was 3.5x the sway at 144 fps (0.0625 vs 0.0178 rad), jittery when frame times vary |
| 7 | `models/viewmodel.js:492`, `:505`, `:414` | tool shown at `actW > 0.35`, carried dishes shown / hidden by a boolean, a dish leaving the hands disposed at once | tools and plates pop in and out (356-360 pops in one run of every sequence) |
| 8 | `scene/rig.js:188-198` | the turn round to the back counter is a speed-capped controller (5.6 rad/s), but once the head is back inside `LAYOUT.view.yawMax` the exponential `stepLook` takes over and asks for 9 x 1.45 = 13 rad/s | a lurch when the head comes back from the prep counter (acceleration spikes 158 rad/s^2 at 30 fps, 993 at 144) |
| 9 | `scene/rig.js:185` | free look (the player's drag) went through the same `LOOK_RATE = 9` damping as the automatic head turns | the head followed a drag with a 110 ms time constant (19 % of a drag after one 144 fps frame), on top of the HUD's own inertia |
| 10 | `scene/camera.js:146` | the walking bob was `-abs(sin(phase))` | a cusp (velocity reversal in one frame) at the top of every step, ~3 times a second while walking |
| 11 | `scene/sync.js:993`, `session/roomCore.js:228` | online, the local cook's hands start only when the server's echo of the action arrives (the session had already computed the events locally to validate the action) | the hands lag one round trip behind the tap |

## What changed

### `models/viewmodel.js` (rewritten motion, same meshes and API)
- **Desired pose + offset (inertialization).** Each frame the action (or the rest pose) gives a DESIRED wrist position / orientation. The hand
  shows desired + an offset. Whenever the desired pose jumps (a new action, the next segment of a sequence, the end of a sequence, a grip
  change inside an action, a phase that runs backwards) the offset takes the jump: the output keeps its pose AND its velocity, and a critically
  damped spring (closed form, exact for any dt) brings the offset to zero in ~0.15 s. Between jumps the offset is zero, so the action's contact
  poses land exactly where and when the action puts them. The jump is measured from the new action's u = 0 pose (so the action's own motion
  since its start adds on, the same at 30 and 144 fps); a big jump is slowed so the jump alone never sweeps the wrist faster than 2.4 m/s
  (start) / 1.7 m/s (next segment) / 1.5 m/s (back to rest) or turns it faster than 15 rad/s.
- **Rest grace.** At the end of a sequence the hands hold the last pose for 60 ms before going back to rest (the exact moment inside the
  frame), so a sequence that follows at once flows on instead of dipping towards rest.
- **Actions retimed** for the durations the sequences really use (the wrist stays near 2.2 m/s on its own), consecutive segments of a
  sequence line up (oil -> pour -> spread over the tawa, flip -> take, fill -> take ...), the steamer holds its spatula all the way, the
  kadai's pinch -> jhara change is absorbed like any jump. **Anticipation / follow-through**: the pour dips before it lifts, the flip pushes
  in before the lift, lays the dosa down with a small settle and rolls back, the serve pulls back before the slide and overshoots a touch.
- **Sway from angular velocity**: target = 0.047 s x the head's angular velocity (rad/s), through an underdamped spring (zeta 0.6: lag, a
  small overshoot when the head stops), clamped. Same result at 30, 144 fps and random frame times.
- **Wrist lag**: the hand trails its own velocity (0.035 rad per m/s, max 0.08 rad) through an underdamped spring, so it follows through on
  a stop; zero at rest and at contacts. **Fingers** settle one after another (index first, little finger last: critically damped springs at
  27 / 23 / 20 / 17 per second, thumb 24). **Breathing** idle: an asymmetric 4.3 s breath on the rig's height / depth / pitch, plus a slow
  wander of each resting hand from three incommensurate sines per axis (no single sine on every axis). The **gamchha** swings as a
  pendulum pushed by the left wrist's velocity.
- **Tools grow in the palm** (0.1 s) and shrink away (0.08 s) where they were instead of popping; **carried dishes** shrink / grow, a dish
  that changes is swapped after the old one shrank, a dish that is served stays on the plate until the serve lets go (u = 0.68).
- **CPU**: the forearm tubes are rebuilt (and re-packed) only when the wrist moved more than 0.25 mm (well under a pixel), the finger
  mesh is touched only when a curl changes by 0.01; no allocation per frame (the per-arm key is a number, not a string).
- `probe()` for tests and tools; `actionTargets()` and the springs are exported for tests.

### `scene/camera.js`, `scene/rig.js` (the head)
- `stepHead()`: one critically damped spring (exact in dt) for the automatic head turn, its speed capped at `TURN_SPEED` (5.6 rad/s) and its
  change of speed at `TURN_ACCEL` (34 rad/s^2). A glance at the work, a pinned point and the swing round to the back counter are the same
  motion now: no hand-over, no velocity jump.
- Free look is its own part, following the drag at 30/s (63 % of a drag within 33 ms at 30 AND at 144 fps; the old one: 26 % at 30 fps, 31 %
  after 42 ms at 144), then clamped to `LAYOUT.view` together with the automatic part.
- Walking bob `cos(2 phase)`: no cusp; the side sway and roll peak over the standing foot.

### Online: predicted hands (`scene/vm.js` + small changes outside this stream's files)
- `createHandPredictor()` (scene/vm.js): remembers the predicted events of the local cook; the server's echo of one is consumed (not
  replayed), a refusal lets go; forgotten after 2.5 s; no allocation per frame.
- `session/roomCore.js` (`onPredict`): `dispatch()` already runs the engine locally to validate the action; once the action is sent it hands
  those events to `onPredict` listeners; a server refusal (`setError`) calls them with `{ refused: true }`.
- `TiffinGameImpl.jsx`: `session.onPredict` -> `scene.predictEvents`. `scene/index.js`: passes it on. `scene/sync.js`: `predictEvents`
  starts the local cook's sequence at once (hands + the station's beat, VISUAL only, the game state still comes from the server) and
  `handleEvents` skips `actions.start` for the echo; a refusal cancels the hands, which glide back to rest. Solo is unchanged (its events
  already arrive on the frame of the tap).
- **The walk too** (found while doing the above): online the eye followed the server's echo of `move` a round trip late, while the HUD's
  runner walked at once and dispatched the work on ITS arrival, so the predicted hands were held back by `onActionFrame`'s "walking" rule
  until the eye caught up. A sent `move` now calls `onPredict({ move: to })` and `sync.js` points the local walker there at once; the
  prediction holds until the server's `at` agrees or 3 s pass, then the cook follows the server again.

## Tests (vitest, PowerShell)
- `models/viewmodel.motion.test.js` (+ `viewmodel.motion.harness.js`): the REAL viewmodel driven exactly like `scene/sync.js` drives it
  (action player, `setAction(null, 0)` when a sequence is done, `setHands` on the serve's first frame), every sequence `actionSeqFor` can
  return (checked against every event type x station x dish), from rest, while carrying, back to back and cut short, with random frame
  times of 6-50 ms (3 seeds):
  - no teleport: every frame's wrist displacement <= 3.5 m/s x dt, every tool tip <= 6 m/s x dt, no tool or dish pops;
    **v_max justification**: the quickest legitimate moves here (the reach to the customer's note, the plate slide, the flip's lift) are
    15-35 cm in 0.1-0.2 s; fast human reaching peaks at about 2-3.5 m/s at the wrist; the actions stay near 2.2 m/s on their own and a jump
    being absorbed adds at most 1.7-2.4 m/s for a moment. A tool's working end adds the wrist's turn (a 0.3 m spatula turning 10 rad/s:
    3 m/s). The old hands reached 30-56 m/s on a jump.
  - continuity across kind changes and sequence ends (`boundaryMax`), and the hands glide back to rest with no snap;
  - the same sequences at 30 and 144 fps follow the same path (within 2 cm, give or take the frame a segment lands in), one action driven by
    time agrees at the same instant within 1 cm;
  - the sway is the same at 30, 144 fps and random frames (within 10 % of its peak), lags the turn and overshoots a little;
  - the hand moves on the very frame an action starts; once the jump is absorbed the action is exact (offset < 1 cm at the pour's tip,
    < 0.5 cm mid-spread);
  - tools grow into the palm, the carried dish shrinks away.
- `scene/rig.motion.test.js`: the turn round to the back counter and back: speed <= 5.6 rad/s and acceleration <= 34 rad/s^2 at 30, 144
  fps and random frames, same path within 0.06 rad; a drag is followed within 0.1 s at both rates; `stepHead` is the exact critically
  damped spring; the bob has no cusp.
- `scene/sync.predict.test.js`: the real sync layer and viewmodel (stub stall): a predicted cook starts the hands on the first frame after
  the dispatch, the echo 250 ms later does not restart them, solo / unpredicted events play as before, a refusal glides back to rest with
  no frame over 3.5 m/s; the predictor's bookkeeping.
- `session/roomCore.predict.test.js`: `onPredict` gets the engine's events on dispatch, nothing for refused / coalesced actions, `{ refused }`
  on a server refusal, a bad listener does not break the dispatch.
- Existing `viewmodel.test.js`, `scene.test.js`, `ops.test.js` unchanged and green.

## Phase 2: the real hands (`public/models/tiffin/hands.glb`, merged from `people/assets`: 73f2b71, then the final b8fd241, 108 KB)

- `models/hands-real.js` (new): `preloadRealHands()` fetches the GLB once per session (GLTFLoader imported on demand, so it is not in the
  main chunk); `createRealHands()` poses the skinned arm from the pose the viewmodel ALREADY computes, so the real hands inherit every motion
  property of Phase 1 (inertialized transitions, sway, wrist lag, finger springs, prediction):
  - a two-bone IK with the Rocketbox bone lengths (x 1.12, "a little bigger than life", as before) and the viewmodel's elbow pole;
  - the hand bone on the viewmodel's hand frame (incl. the wrist lag): bone x/y/z = frame y/z/x on both sides (the bones point along +x,
    the fingers curl towards +y about +z, the right thumb is on +z, the left mirrored);
  - the forearm rolled with the hand (its z is the hand's, made perpendicular): the wrist bends but never twists (no candy-wrapper; the
    file has no twist bones), the upper arm rolled with the forearm (the elbow is cut and below the picture anyway);
  - each finger joint flexed about its own z from the finger springs (relative to the slight curl of the rest pose), the knuckles spread
    about y; the thumb flexes less;
  - GPU skinning only (no vertex is touched on the CPU; a test checks the position attribute never changes); `userData.noPack` keeps the
    skinned mesh out of the packed (CPU) arms; `frustumCulled = false` (its bounds are the bind pose's).
- `models/viewmodel.js`: when the asset is loaded it builds the real hands and shows them; the procedural hand and forearm skin are hidden
  (and that tube is not rebuilt any more), while the rolled sleeve and cuff (now around the real elbow), the steel kada, the red thread,
  the gamchha and the tools stay: the tools hang in the same hand frame the hand bone sits on. `setRealHands(on)` switches at run time; the
  procedural hands are the fallback when the file fails to load (offline, a 404) or the tier turns them off. Plates rest 1.6 cm higher on the
  thicker real palm and the real fingers stay flat under a tray (they poked through the plate in the first pictures).
- `scene/index.js` (runtime stream's file, isolated commit b48f5dc): the async build starts the fetch as soon as the tier is known and
  waits for it right before the first state builds the viewmodel and the shader warm-up runs, so the skinned program links behind the
  loading screen; a tier change calls `setRealHands(handsRealFor(...))`.
- **Knob `QUALITY[tier].handsReal`** (perf-floor owns `scene/quality.js`; read through `handsRealFor(cfg, tier)` with
  `HANDS_REAL_DEFAULT` as the fallback): recommended `min: false, lite: true, low: true, medium: true, high: true` (see the numbers below:
  the real hands cost less main-thread time than the procedural ones (-25 % in the game, -27 % in node), one 2 078-triangle skinned draw and a 108 KB download; `min` keeps
  the procedural hands only to skip the download and one more program on the weakest devices).

## Results (before = commit `d37fc69`, after = this branch)

### Hand motion, node harness (`viewmodel.motion.test.js`, `VM_METRICS`): every sequence, from rest / carrying / back to back / cut short, random frames of 6-50 ms, 3 seeds, ~1 600 frames each ([motion.json](hands/motion.json), [speed-harness.svg](hands/speed-harness.svg))

| | before | after |
|---|---|---|
| peak wrist speed (m/s) | 40.5 / 46.7 / 56.5 | 3.04 / 3.15 / 3.07 |
| frames over 3.5 m/s (a teleport) | 185 / 195 / 200 | 0 / 0 / 0 |
| peak at a kind change / sequence end (m/s) | 40.5-56.5 | 2.67-2.81 |
| peak wrist acceleration (m/s^2), p99 | 3 936-6 281, 712-810 | 92-113, 59-61 |
| tool tip peak (m/s), frames over 6 m/s | 13.7-27.6, 9-13 | 3.85-4.04, 0 |
| tools / dishes popping in or out in one frame | 356-360 | 0 |
| head-turn sway, peak at 144 fps (rad) | 0.0178 (0.0625 at 30 fps) | 0.035 (the same at any rate) |
| sway difference 30 vs 144 fps (rad) | 0.049 (3.5x) | 0.0003 |

### Head (`rig.motion.test.js`; the turn round to the back counter and back, free look)

| | before | after |
|---|---|---|
| peak head speed 30 / 144 fps (rad/s) | 10.9 / 12.5 (the hand-over jump) | 5.65 / 5.6 (capped) |
| peak head acceleration 30 / 144 fps (rad/s^2) | 158 / 993 | 34 / 34 |
| share of a drag applied after 33 ms | 26 % (30 fps), 27 % (144 fps) | 63 % at both |

### Viewmodel CPU (node, same process, old and new interleaved, 8 rounds of every sequence, 12 829 frames each)

| ms per `update` | before | after |
|---|---|---|
| median | 0.0994 | 0.0981 |
| trimmed mean (lowest 90 %) | 0.0928 | 0.0853 |
| idle frames, trimmed mean | 0.0916 | 0.0773 |
| action frames, trimmed mean | 0.0933 | 0.0889 |

After the last perf commit (`1721f04`), node, 16 interleaved rounds (24 062 frames each), ms per `update`, median / trimmed mean / p95:
old 0.0489 / 0.0487 / 0.0594; **procedural 0.0491 / 0.0428 / 0.0616; real hands 0.0357 / 0.0322 / 0.0424**.

**In the real game** (`tf-hands.mjs --cmd trace`, the real GPU, medium tier, 1280 x 720, the bench lock held; the three variants in ONE page,
interleaved; `performance.now()` around `vm.update`, which Chrome rounds to 0.1 ms, so the means over ~1 100-1 300 frames are the numbers):

| ms per frame in `vm.update` | old | new, procedural | new, real hands |
|---|---|---|---|
| CPU x1, run 1 (04:33, quiet machine, ~1 100-1 300 frames each): mean (p95) | 0.429 (0.6) | 0.351 (0.6) | 0.265 (0.4) |
| CPU x1, run 2 (05:31, after `aa4ff3b`, a LOADED machine: 25 % fewer frames, 20-57 ms spikes): median / mean (p95) | 0.3 / 0.420 (0.5) | 0.3 / 0.584 (1.2) | 0.2 / 0.517 (1.4) |
| CPU throttled x4 (`Emulation.setCPUThrottlingRate`): mean (p95) | 1.194 (1.5) | 1.114 (1.6) | 0.873 (1.2) |

The x4 row is from after `aa4ff3b` ([trace-cpu4.json](hands/trace-cpu4.json)). The first x4 run (before that commit: old 1.153, procedural 1.240,
real 0.985 ms) showed the procedural variant 8 % DEARER: with the real hands loaded but switched off, their 36 hidden bones were still walked by
`pack.update()`'s `updateMatrixWorld` every frame. They are now detached from the rig while off.

Run 2's medians agree with everything else, but its means and p95 are dominated by preemption spikes (the old viewmodel's max was 57 ms):
read the CPU verdict from run 1, the x4 row and the node A/B (same process, 24 062 frames each, median equal, trimmed mean -12 %, real hands
-34 %). Re-measuring x1 on a quiet machine with `tf-hands.mjs --cmd trace` is listed under open issues.

Wrist speed in the same real loop ([speed.svg](hands/speed.svg), [speed.md](hands/speed.md), [trace.json](hands/trace.json), from run 2): the old
hands peak at 11-16 m/s (run 1: 20-25 m/s; 14-21 frames over 3.5 m/s per round of cook + flip/take + serve + chai); the new ones at 2.55-2.64
m/s, the real hands at 2.93-3.01 (none over 3.5 in either run).

### Programs (`tf-census.mjs --strict`, medium, practice level 1, 45 s, SwiftShader: program counts do not depend on the GPU)
With the real hands loaded: 114 programs at the reveal, 0 created after it (`late: []`): the skinned program links behind the loading screen.
Again after the single-pass tool materials (`2f012d6`): 115 at the reveal (the glass's one-pass program, linked by the warm-up), 0 after it.

### Proof files (`docs/people/hands/`)
- `hands-cook.webp`, `hands-flip.webp`, `hands-serve.webp`: side by side, real time (one frame every 1/30 s): BEFORE | AFTER (procedural) | AFTER
  with the real hands; `*-slow.webp`: the same 4x slower; `strip-*.jpg`: every frame. Made by `scripts/perf/tf-hands.mjs --cmd strip` in ONE
  page of the real game (the old viewmodel swapped into the live sync layer: same scene, same events, only the hands differ), the loop stopped
  and stepped at exactly 1/30 s, the shift paused.
- `speed-harness.svg`, `motion.json`: the node harness; `speed.svg`, `speed.md`, `trace*.json`: the real game loop (below).

## How to reproduce
```powershell
# tests (PowerShell)
npx vitest run src/games/tiffin-centre/models/viewmodel.motion.test.js src/games/tiffin-centre/models/hands-real.test.js src/games/tiffin-centre/scene/rig.motion.test.js src/games/tiffin-centre/scene/sync.predict.test.js src/games/tiffin-centre/session/roomCore.predict.test.js
# the old viewmodel next to the new one (tf-hands' "before", and VM_BEFORE for the node report); not committed
git show d37fc69:src/games/tiffin-centre/models/viewmodel.js > src/games/tiffin-centre/models/viewmodel.before.js
$env:VM_METRICS="docs/people/hands/motion.json"; $env:VM_BEFORE="<abs path>/viewmodel.before.js"; npx vitest run src/games/tiffin-centre/models/viewmodel.motion.test.js
npx vite --port 5812 --strictPort --host 127.0.0.1
node scripts/perf/tf-hands.mjs --base http://127.0.0.1:5812 --port 9812 --cmd strip --soft --no-lock --tier low   # pictures: SwiftShader is fine
node scripts/perf/tf-hands.mjs --base http://127.0.0.1:5812 --port 9812 --cmd trace --tier medium [--throttle 4]    # timing: real GPU, bench lock
node scripts/perf/tf-hands.mjs --cmd plot
node scripts/perf/tf-census.mjs --base http://127.0.0.1:5812 --port 9812 --tier medium --level 1 --seconds 45 --soft --no-lock --strict
```

## Edits outside this stream's files (each in its own commit, for the coordinator)
- `9fee488` `scene/sync.js` (+21 / -1: `createHandPredictor`, `predictEvents`, the echo skip in `handleEvents`), `scene/index.js` (+2:
  `predictEvents` passed on), new `scene/sync.predict.test.js`.
- `58be50e` `session/roomCore.js` (+24: `onPredict`, predicted events on dispatch, `{ refused }` from `setError`), `TiffinGameImpl.jsx`
  (+9: `session.onPredict` -> `scene.predictEvents`), new `session/roomCore.predict.test.js`.
- `f3758a7` `scene/sync.js` (+12: the predicted walk in `advance`), `session/roomCore.js` (+2: `{ move }`), tests.
- `b48f5dc` `scene/index.js` (+5: preload `hands.glb` during the async build, `setRealHands` on a tier change).
- `2f012d6` `models/tools.js` (2 properties): the clear glass shell of the steel glass and the oil bottle were transparent + `DoubleSide`,
  which three.js draws in two passes by flipping `material.side` with `needsUpdate = true` (WebGLRenderer `renderObject`): the material's
  version was bumped and its program re-resolved twice per draw, every frame (the chai station's glasses always; the cook's hands during
  a chai pour / a tawa oil wipe). The cpu-floor stream measured the `tool-steel-glass` bumps. Now `forceSinglePass: true` (as `flame.js` and
  `stall.js` already do); new `models/tools.passes.test.js` guards every tool and the warmed first-person hands.
- `3066245` `scene/index.js`: a comment (the asset size).
- New files: `scripts/perf/tf-hands.mjs` (proof tool), `models/hands-real.js` (+ test), `models/viewmodel.motion.harness.js` (+ test),
  `scene/rig.motion.test.js`. Merge `d0e0976`: `people/assets` (hands.glb and the assets stream's files, unchanged).
- The runtime stream also edits `scene/sync.js`: the hands only need `predictEvents` + the one-line echo skip in `handleEvents` + the
  predicted walk in `advance`; the viewmodel API used by sync (`setAction`, `setHands`, `setLookDelta`, `update`) is unchanged.

## Open issues (honest)
- **The HUD runner coalesces walks to one `move` a second** (`ui/hud/actionRunner.js` `minMoveMs = 1000`, now cpu-floor's file), in solo
  too, where there is no rate limit: two quick taps (or keyboard nudges) send the second walk up to 1 s late, so the eye walks late while
  the HUD thinks the cook arrived, and work dispatched on the runner's arrival is held back by `onActionFrame`'s "walking" rule. Proposal:
  `minMoveMs` 0 for a local session (keep 1000 online), or let the scene's walker follow `runner.at()` for the local cook.
- The sequences in `scene/interp.js` `SEQ` give a tawa action 0.22-0.4 s (the whole of `WORK_MS` = 650 ms for oil + pour + spread). The
  actions were retimed to look deliberate at that pace, but a calmer pace (longer `WORK_MS`) would read better still; that is a game
  design decision (`shared/tiffin-centre/movement.js`).
- The first segment of a sequence from rest is reached in ~0.2 s (the jump is speed-capped), so its first half is partly "in transit"
  (offset ~7 cm halfway through a 0.22 s oil wipe); later segments land exactly (< 1 cm).
- 30 vs 144 fps: identical smoothing, but a segment boundary is seen on the frame it lands in, so at 30 fps a segment can start up to 33 ms
  later (< 2 cm of path difference for a frame or two).
- Real hands: the source avatar wears a wristwatch on the left wrist. **Kept** (a cheap watch on a street cook reads true, and the left wrist
  keeps its red thread next to it; the steel kada stays on the right wrist, so nothing covers it). The elbow end of the mesh is cut (it stays below the picture; the procedural sleeve and cuff cover it when it shows); the
  finger flexion gains, the 1.6 cm tray lift and the thumb are tuned by eye on the frame strips, not measured against reference poses;
  `--strict` census verified on medium only (lite / low keep their post-reveal warm-up flow by design, see `scene/index.js`).
- vm CPU at x1 should be re-measured on a quiet machine: the second x1 run was taken under heavy load (see Results); x4 and node agree that
  the procedural path is not slower and the real hands are 25-35 % cheaper.
- The station props (dosa, lid, kettle) play predicted beats online too; on a server refusal they lapse after 0.9 s (`stations.js`).

