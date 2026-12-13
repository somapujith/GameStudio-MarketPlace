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

## Phase 2: the real hands (`public/models/tiffin/hands.glb`, merged from `people/assets` at 73f2b71)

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
  the real hands cost less main-thread time than the procedural ones, one 2 078-triangle skinned draw and a 126 KB download; `min` keeps
  the procedural hands only to skip the download and one more program on the weakest devices).

RESULTS_PLACEHOLDER
