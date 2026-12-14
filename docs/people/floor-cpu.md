# floor-cpu: Tiffin Centre's main thread on a 4x-throttled CPU (machine B)

Stream `floor-cpu`, branch `people/floor-cpu` (cut from `people/integration` 017b3dc). The owner's hard requirement (docs/people/PLAN.md): never under
30 fps on any PC. Machine B (the laptop's real iGPU with the page's CPU throttled 4x through `Emulation.setCPUThrottlingRate`) is main-thread bound on
the floor tier; this stream cut the main thread's work per frame. FLOOR-HITCH (`people/floor-hitch`) owns the >100 ms frames of machine A and the
people / session / audio code.

**Verdict.** Machine B on `min` / Auto now passes the MEAN (34-39 fps against 8-27 for the base under the same load) and, in one run, the
no-frame-over-100-ms rule; it still fails p95 (48-58 ms against the 33.3 ms bar). With a counter that never empties the main thread does 19-28 % less
work per frame (thread time 14.1 -> 10.8 ms on average). Machine A passes (86.5 fps, p95 20 ms, no frame over 100 ms; the base failed on 11). The biggest
single cost on the floor tier was the DOM HUD (as much main thread as the whole 3D frame), then the world-matrix walk over hidden nodes, then the
draw calls; what is left is mostly the people (their skinned draws and bones: ~7 ms of render and ~4.5 ms of `sync` per frame at 4x with six
customers), in FLOOR-HITCH's files: details and numbers in "What still blocks the floor" and "Hotspots in other streams' files".

## Results

### The floor harness, before vs after (`lowspec.mjs`, level 9 Rush, the bot, rain, 60 s from 10 s after the reveal, production builds)

Base = 017b3dc (port 5872), after = this branch (port 5871), each configuration interleaved base, base, after, after in one bench-lock hold per build
(`--hold`), the same afternoon. **The laptop was loaded by the other streams' builds, tests and benchmarks** (49 % CPU outside these runs): the
coordinator's quiet-machine base B run read 31.0 fps; here the same build read 12.1 and 26.3 fps a few minutes apart. Read each after row against the
base rows next to it.

| run | M | tier asked | fps | mean ms | p50 | p95 | p99 | max ms | >33 | >50 | >100 | start -> end tier@scale | calls | late programs | verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| fc-base-B-auto | B | auto | 12.1 | 82.61 | 63.6 | 187.4 | 446.7 | 2483.6 | 621 | 440 | 138 | min@0.5 -> min@0.5 | 188 | 1 | FAIL |
| fc-base-B-auto | B | auto | 26.3 | 37.97 | 26.7 | 79.5 | 174.8 | 896.7 | 600 | 278 | 54 | min@0.5 -> min@0.5 | 218 | 1 | FAIL |
| fc-after-B-auto | B | auto | 34 | 29.43 | 27.3 | 51.5 | 67.9 | 106.5 | 670 | 129 | 2 | min@0.5 -> min@0.5 | 149 | 1 | FAIL |
| fc-after-B-auto | B | auto | 35.5 | 28.16 | 20.6 | 58.1 | 98 | 884.3 | 583 | 195 | 20 | min@0.5 -> min@0.5 | 127 | 1 | FAIL |
| fc-base-B-min | B | min | 7.8 | 127.43 | 69 | 352.7 | 462.1 | 681.9 | 432 | 360 | 193 | min@1 -> min@0.5 | 212 | 1 | FAIL |
| fc-base-B-min | B | min | 26.9 | 37.18 | 32.9 | 65.3 | 91.9 | 182.8 | 788 | 292 | 7 | min@1 -> min@1 | 195 | 1 | FAIL |
| fc-after-B-min | B | min | 37.3 | 26.81 | 24.4 | 48 | 66 | 128.5 | 565 | 89 | 4 | min@1 -> min@0.6 | 157 | 1 | FAIL |
| fc-after-B-min | B | min | 38.8 | 25.79 | 22.4 | 49.5 | 65.8 | 96.6 | 592 | 112 | 0 | min@1 -> min@0.85 | 124 | 1 | FAIL |
| fc-base-B-lite | B | lite | 20.6 | 48.43 | 47.8 | 74.8 | 99.1 | 135.9 | 1023 | 552 | 9 | lite@1 -> lite@1 | 178 | 1 | FAIL |
| fc-base-B-lite | B | lite | 24.8 | 40.40 | 37.8 | 73.1 | 92.7 | 128.9 | 825 | 441 | 10 | lite@1 -> lite@0.7 | 193 | 1 | FAIL |
| fc-after-B-lite | B | lite | 38.9 | 25.70 | 16.2 | 75.2 | 165.3 | 283.3 | 366 | 223 | 80 | lite@1 -> lite@0.85 | 126 | 1 | FAIL |
| fc-after-B-lite | B | lite | 34.5 | 28.95 | 27.2 | 51.1 | 64 | 124.6 | 856 | 118 | 1 | lite@1 -> lite@0.75 | 127 | 1 | FAIL |
| fc-base-A-auto | A | auto | 73.1 | 13.68 | 11.9 | 25.8 | 38.3 | 387.1 | 82 | 16 | 11 | low@1 -> lite@1 | 190 | 1 | FAIL |
| fc-after-A-auto | A | auto | 86.5 | 11.55 | 11.2 | 20 | 30.1 | 46.3 | 28 | 0 | 0 | lite@1 -> lite@1 | 151 | 1 | PASS |

| machine / tier | fps (mean of runs) | p95 ms | frames > 100 ms | draw calls (end of window) | verdict |
|---|---|---|---|---|---|
| B Auto (starts and stays on min@0.5) | 12.1, 26.3 -> **34.0, 35.5** | 187, 80 -> **52, 58** | 138, 54 -> **2, 20** | 188, 218 -> **149, 127** | mean now passes; p95 fails |
| B min (explicit) | 7.8, 26.9 -> **37.3, 38.8** | 353, 65 -> **48, 50** | 193, 7 -> **4, 0** | 212, 195 -> **157, 124** | mean passes, one run has no frame > 100 ms; p95 fails |
| B lite (explicit) | 20.6, 24.8 -> **38.9, 34.5** | 75, 73 -> **75, 51** | 9, 10 -> **80, 1** | 178, 193 -> **126, 127** | mean passes; the first after run had an outside stall (80 slow frames with an emptier counter, 4 governor hitches); p95 fails |
| A Auto | 73.1 -> **86.5** | 25.8 -> **20.0** | 11 -> **0** (max 387 -> 46 ms) | 190 -> 151 | **after PASSES** (base failed on frames > 100 ms) |

The one program created after the reveal ("late programs" 1) is the same in every base and after run (perf-floor's runs show it too); the strict census
of the after build on min is clean (below).

### Main-thread time with a counter that never empties (`cpu-floor.mjs`, level 12, six customers all the time, rain, the bot, min@0.5, 4x)

Thread time is the main thread's own CPU time per frame (unthrottled, `Performance.getMetrics` in `threadTicks`); rows in `docs/people/floor-cpu/cpu-pairs.jsonl`.
Pair 1 is void (its base run overlapped my own full test run: 58 ms of thread time a frame, so thread time is not immune to a saturated CPU either; its
after run never started: a Chrome port still closing).

| pair | build | task / script / style / layout ms per frame (thread) | fps at 4x | mean / p95 ms | frames > 100 ms | render / sync ms per frame (wall, 4x) | long tasks |
|---|---|---|---|---|---|---|---|
| 2 | base | **14.33** / 9.27 / 2.30 / 0.31 | 16.9 | 59.3 / 94.2 | 9 | 25.0 / 6.0 | 220 |
| 2 | after | **10.32** / 7.44 / 0.70 / 0.24 | 23.4 | 42.8 / 65.6 | 0 | 19.3 / 4.7 | 47 |
| 3 | base | **13.86** / 8.47 / 2.44 / 0.30 | 17.5 | 57.3 / 88.6 | 7 | 23.3 / 4.9 | 197 |
| 3 | after | **11.20** / 8.14 / 0.68 / 0.29 | 20.4 | 49.0 / 74.2 | 10 (one 416 ms task) | 22.4 / 5.6 | 56 |

So: **-19 to -28 % of the main thread's work per frame** in the busiest steady state, style recalculation a third of what it was, long tasks a quarter.

### Per second of the harness's window (`docs/people/floor-cpu/timeline-base-B.txt`, `timeline-after-B.txt`, machine B Auto, min@0.5)

| | base | after |
|---|---|---|
| a second with 5-6 customers: mean frame | 45-62 ms (render 21-27, sync 4.7-7.6) | 32-48 ms (render 16-24, sync 3.7-6.2) |
| a second with an empty counter | 18-26 ms | 14-20 ms |
| long-animation-frame script time per second, busy | 50-385 ms (game loop) + 13-65 ms (React) | 0-221 ms + 0-39 ms |


## How it was measured

* **Where the time goes, per second of a busy window** (`scripts/perf/fc/timeline.js`, a `lowspec.mjs --ab` body): rendered frames, the scene's own
  sections, long-animation-frame scripts, customers and draw calls, one line per second. It showed what a single mean hides: on `min@0.5` at 4x a frame
  is ~20 ms with an empty counter and 50-60 ms with six customers, the first ~30 s after the reveal carry the people's lazy loading (37-62 ms of main
  thread per frame), and the harness's level 9 runs out of customers ~48 s after the reveal (the refill pulls every arrival forward), so the last ~20 s of
  its 60 s window are an empty street.
* **Interleaved A/B in one busy page, in THREAD time** (`scripts/perf/cpu-floor.mjs --ab variants.json --rounds N --leg S`, new): each variant is page
  JS switched on and off round-robin; per leg the main thread's own CPU time per frame (task / script / style / layout, `Performance.getMetrics` in
  `threadTicks`: unthrottled and blind to the other agents loading the laptop) and the live customers. `--endless` (new) keeps the counter full for the
  whole run (copies of real schedule entries once the shift's own run out), `--scale` holds the render scale (0.5: where B's Auto run sits), level 12
  (six spots, a long shift). Wall-clock fps of identical builds swung 6-56 fps between rounds on this shared laptop; thread time did not.
* **What a frame consists of**: `cpu-floor.mjs --profile` (V8 profile mapped to source files: a `--sourcemap --minify false` build), `--trace` (style
  invalidations, each recalc's element count, and now every event of the renderer main thread by name: paint, layerize, pre-paint, commit ...).
* **Census probes** (`scripts/perf/fc/`): `census.js` (scene nodes per group: what `updateMatrixWorld` walks), `who.js` (every draw of a frame by owner
  and material), `statics.probe.js` (every drawn mesh of the stall and the street with its material and map kind), `variants.mjs` (the A/B sets).
* **Pass / fail**: `scripts/perf/lowspec.mjs` (perf-floor's harness, unchanged): level 9 Rush, the bot, rain, 60 s from 10 s after the reveal,
  production builds (`npx vite build`), base = 017b3dc on port 5872, after = this branch on 5871, every row in `docs/people/floor-cpu/lowspec.jsonl`.

## What was wrong (base 017b3dc, `min@0.5`, 4x CPU, busy shift)

* **The DOM HUD was as expensive as the whole 3D frame.** Interleaved A/B, level 12, 5-6 customers every leg: the HUD visible 15.2 ms of main thread per
  frame (thread time), hidden 8.4 ms (17.3 -> 30 fps at 4x). Its cost was style recalculation (2.4-2.8 ms a frame: ~1 recalc a frame, 1.4-1.8 ms
  each), ~3 ms of paint / layerize / commit, and ~1 ms of script. The style trace named the writers: the order coins' and the dock slots' ring fill
  `--p` written every HUD frame at 1/1000 precision (the slot's on the slot button: a custom property inherits, so each write restyled the dish icon's
  whole SVG subtree), the bubbles' transforms, width transitions on the star / gas / stock / prep bars (a layout per frame for 0.4-1 s after every
  change), a forced layout when a new customer's bubble mounted (111 ms in 5 long frames), and the free-rectangle measure in a timer every 400 ms (a
  forced style + layout of whatever React had committed: 12 ms at 4x each). Turning every HUD animation off changed nothing measurable.
* **Every session notification re-rendered the HUD in one synchronous task** (~25 ms at 4x, cpu-floor's measure), several a second in a busy shift.
* **three.js walked 3,143 scene nodes before every draw, ~1,500 of them hidden**: the parked warm-up people (`warm-people`: 1,114 nodes, 960 bones, all
  hidden; the parked procedural cook 85; sync's `warm-actors` 124), customers culled by hiding, event props that are off. The scene root's own
  `matrixAutoUpdate` forced every subtree to recompute, so even the batcher's merged statics (matrixAutoUpdate false) were re-multiplied every frame.
* **Draw calls on `min`** in the busy shift: 249. 92 of the 112 of a quiet frame are the stall and the street: 17 flat-merged groups split only by their
  roughness / metalness bins, ~18 shopfronts / upper storeys / hoardings / posters each with its own canvas texture, 10 rain ripple rings each with its
  own material, 12 procedural arm meshes (min kept the procedural hands). The served plates are ~52 (not this stream's files, below).

## What changed (each with its own measurement)

| # | change | files | measured |
|---|---|---|---|
| 1 | **The visible-only world-matrix walk.** From the first frame of play the renderer no longer walks the scene (`scene.matrixWorldAutoUpdate = false`); every draw through `gfx.render` first walks only what can be drawn (`updateVisibleWorld`: a hidden child is marked `matrixWorldNeedsUpdate` when its parent changed, so it is current the frame it is shown; a camera runs three's view-matrix logic, a SkinnedMesh its own bind logic). The scene's, the stall's and the street's roots never move: their matrices are final, so the merged statics under them stop being re-multiplied. `scene.debug.visibleWalk` toggles it (A/B). | `src/platform/gfx/batch.js` (+ test against three's own walk), `scene/index.js` | interleaved A/B, level 12, 5-6 customers, 10 legs: **13.5 vs 15.4 ms of main thread per frame** (script 8.2 vs 9.4), better in 9 of 10 pairs: ~-1.2 to -1.9 ms of thread time, ~5-7 ms of wall time at 4x |
| 2 | **HUD ring fills at the precision they show**: `--p` at 1/100 of a turn (~1 px of arc on a 28-44 px ring) instead of 1/1000: a draining patience coin restyles ~100 times a minute instead of on every HUD frame | `ui/hud/domWrite.js` (`ringValue`, tested), `OrderRail.jsx`, `StationsDock.jsx` | (with 3-7 below:) style 2.4-2.8 -> 0.76 ms a frame |
| 3 | **The dock slot's ring restyles alone**: the conic gradient moved onto the slot's existing (unused) `.tc-hud-slot-ring` element and `--p` is written there, not on the slot button (whose icon's SVG subtree inherited every write) | `StationsDock.jsx`, `hud.css` | the trace's #2 invalidation (199 a frame) becomes one childless element per write |
| 4 | **A new bubble never forces a layout**: it is placed by its ResizeObserver's first observation (after its first layout, before that frame paints) instead of reading `offsetWidth` in the frame bus | `WorldBubbles.jsx` | the frame bus's forced layout (111 ms in 5 long frames at 4x) is gone from the long-animation-frame list |
| 5 | **Fill bars ease on the compositor**: the star, gas, stock and prep-job bars are full-width bars scaled from the left (`transform: scaleX`, `transform-origin: 0 50%`) with the same easing, instead of a width transition (a style + layout per frame for 0.4-1 s after every change) | `TopBar.jsx`, `StallStatus.jsx`, `PrepSheet.jsx`, `hud.css` | the `Layout: tc-hud-stars-fill Style changed` invalidations (54 a frame) are gone |
| 6 | **The free rectangle is measured inside the HUD's ResizeObserver** (layout is clean there; the subtitle bar is observed too); the bubbles' and edge chips' periodic request drops from 400 ms (a forced style + layout in a timer task, 12 ms at 4x each) to a 2 s safety net | `projector.js` (`measureNow`, `BOUNDS_EVERY_MS`), `HudLayer.jsx`, `WorldBubbles.jsx`, `EdgeIndicators.jsx` | the projector's timer task with its forced layout (52 ms in 4 long frames) is gone from the list |
| 7 | **Edge chips and bubbles write only what changed** (an attribute write is a style invalidation even with the same value) | `EdgeIndicators.jsx`, `WorldBubbles.jsx` | small |
| 8 | **The HUD re-renders on session notifications as a React transition**: Hud subscribes itself and bumps inside `startTransition`, so React time-slices the render (yields every ~5 ms) instead of one synchronous task per notification; Hud is memoised (the game's own re-render on the same notification no longer re-renders it). The HUD may trail the session by a frame; input handlers still update at once | `ui/hud/Hud.jsx` | not measured on its own (after 1-7 the React scheduler's long animation frames were already down from 47 (409 ms) to 4 (24 ms) in a busy window); the proof runs below include it |
| 9 | **The flat tiers' flattened statics share the uber material** (`flatUber`): one draw per side instead of one per roughness / metalness bin; each source material's exact roughness / metalness per vertex (the flat colour as before) | `models/merge.js` (+ test), `scene/loader.js`, `scene/index.js` | stall 13 flat draws -> 2, street 4 -> 2 (SwiftShader census) |
| 10 | **The flat tiers draw the street's signs from two atlases**: shopfronts and upper storeys (with their night glow in an emissive atlas) one material, hoardings and blade-sign posters another; half resolution, re-composited when the web fonts repaint the signs | `scene/sign-atlas.js` (new, + test), `scene/street.js`, `scene/index.js` (the repaint hook) | ~18 draws and materials -> 2 |
| 11 | **The rain's ripple rings are one instanced draw** (additive blending: a ring's fade rides in its instance colour exactly as its own material opacity did) | `scene/weather.js` (+ test in `ops.test.js`) | 10 draws -> 1 while it rains (the harness plays in the rain) |
| 12 | **`min` shows the real hands** (`handsReal: true`): one skinned draw instead of the procedural arm's dozen, 0.87 vs 1.11 ms a frame at 4x (hands.md); min and lite are one program family | `scene/quality.js` (+ test) | 12 viewmodel arm draws -> 1 |

## The min / lite rows (scene/quality.js)

Changed: `min.handsReal` false -> **true** (row 12 above). Everything else stays as perf-floor / the streams set it, re-checked against the
measurements: `hudHz` 15 / 30 (after the HUD fixes a HUD frame is cheap enough that a lower rate would only make the bubbles step), `brainHz` 10 / 10,
`peopleFace` 0 / 1, `peopleLookAt` 1 / 1 (0.01 ms a person-update: not worth the stiffness), `crowd` 6 / 10 (one draw, 0.1-0.7 ms at 4x; the
"nocrowd" what-if moved nothing beyond the noise), `vehicles` 6 / 8 with `vehicleDetail` 0 (the traffic is two batched draws), `envInterval` 24 / 6.
The flat tiers' new behaviour rides on the existing `flatScenery` knob (rows 9 and 10), so min and lite stay one program family.

| knob | min | lite |
|---|---|---|
| pixelRatio / scaleMin | 1 / 0.5 | 1 / 0.7 |
| shadow, bloom, post, lights | off | off |
| particles | 24 | 60 |
| vehicles / vehicleDetail | 6 / 0 | 8 / 0 |
| shelfDetail / decor | 0.15 / 0.1 | 0.25 / 0.25 |
| envSize / envInterval | 32 / 24 | 32 / 6 |
| flatScenery (+ flatUber, sign atlases) | true | true |
| peopleFiles / peopleShadows / peopleFace / peopleLookAt | lo / false / 0 / 1 | lo / false / 1 / 1 |
| peopleFarAnimHz / peopleMax | 10 / 6 | 15 / 8 |
| crowd / crowdFrames / crowdFar | 6 / 8 / 30 | 10 / 10 / 40 |
| **handsReal** | **true** (was false) | true |
| brainHz / hudHz | 10 / 15 | 10 / 30 |
| programs | lite | lite |

## Hotspots in other streams' files (not edited here; measured on `min@0.5` at 4x, level 12, 5-6 customers)

| owner | where | cost | suggested fix |
|---|---|---|---|
| FLOOR-HITCH (people) | `scene/sync.js` `update` -> `people/actor.js` / `person.js` `update` -> three's `AnimationMixer.update` | **sync 4.6-5.6 ms a frame at 4x** with a full counter (`sync` was 0.6 ms with an empty one): mixer 1.9, `AnimationAction._update` 1.1 (and 25 kB a frame of allocation, the largest allocator after three's uniform uploads), `PropertyMixer.apply` / `slerpFlat` ~1 | the near people animate every frame; on the floor tiers a near rate of ~20 Hz (`peopleNearAnimHz`, the far one exists) would halve the mixer; find the per-frame allocation in `_update` (an interpolant result buffer?) |
| FLOOR-HITCH (people) | the first ~30 s after the reveal: `loadRest()` (extra clip libraries + avatars parsed on the main thread), customer spawns | in a cpu-floor A/B the first round's legs had **37-62 ms of main thread per frame** (150-250 ms frames at 4x); lowspec's window starts 10 s after the reveal, so this is inside it | parse the extra libraries / avatars in slices or a worker, or start them only after the counter's first customers are served |
| FLOOR-HITCH (people) | the visible people's bones: ~80 per person (160 per family) composed and multiplied every frame, then `Skeleton.update` (80 more multiplies) and a bone-texture upload per skeleton | ~1-2 ms a frame at 4x with 6 customers (the culled ones no longer cost anything: row 1) | for a person whose mixer did not run this frame (far rate, off-screen 4 Hz) skip the bone walk too (`group.matrixWorldAutoUpdate` / a skip flag), and skip `skeleton.update` |
| food models / FLOOR-HITCH (`sync.js dishClone`) | the served plates: ~52 draws with a full counter (one mesh per food material, MeshPhysicalMaterial at food detail 0 = flat colour on the floor tiers) | the "nodishes" what-if did not move the frame beyond the noise (+-2 ms of thread time), so a minor item | on the flat tiers bake a plate into one vertex-coloured mesh on the uber material (`models/merge.js` flatUber does exactly that for the scenery), keep the wisp |
| app / session | `TiffinGameImpl.jsx` re-renders on every notification (`useSession`); `session/localSession.js` autosave (`persist` on a debounce after actions) | small; the HUD no longer re-renders with the parent (row 8) | memoise the game root's other children (CoachMark, PauseMenu) the same way |
| `scene/art-signs.js` (unassigned) | `label()` paints a 256x96 canvas for every new "+Rs NN" amount | 0.1-1.8 ms a frame averaged (cpu-floor) | pre-paint the common amounts or one text atlas |

## Proof that the picture and the game are unchanged

* **Pictures** (`docs/people/floor-cpu/`, `lowspec.mjs --pics` on SwiftShader, `min`, HUD hidden, the same camera; people and traffic differ between
  runs by nature): `min-before-h13.jpg` / `min-after-h13.jpg` and `min-before-h19_5.jpg` / `min-after-h19_5.jpg`. The shopfronts' boards read the
  same through the atlas at noon (ANNAPURNA TIFFINS, SAI MEDICALS, HOT JALEBI BAKERY, GREEN PHARMA), no seams at the cell edges; at dusk the upper
  storeys' lit windows and the dimmed boards come through the emissive atlas the same; the stall's merged surfaces keep their colours (uber vs flat:
  only the roughness bin became the exact value); `min` now shows the real hands instead of the procedural arms (the one visible difference, on
  purpose: it is what lite shows).
* **Shader programs**: `tf-census.mjs --strict --tier minimum --level 1 --seconds 60` on the after build: 104 programs at the reveal, **0 after it**
  (exit 0): the uber material's flat-tier program, the instanced ripple program, the atlas materials and the real hands' skinned program all link
  behind the loading screen.
* **Draw calls** (`scripts/perf/fc/statics.probe.js`, SwiftShader, `min`, level 1, the same quiet frame): **112 -> 74** in total, the stall and the
  street 92 -> 59 (the batcher's uber folds 118 stall meshes into one draw; shopfronts + upper storeys 1 draw, hoardings + posters 1 draw).
* **Tests**: `$env:CI=1; npx vitest run` (PowerShell) on the final code: **511 files, 8,566 tests passed, 1 skipped**. New: `batch.test.js` (the visible walk against three's own walk: world
  matrices, view matrix, bind matrix; hidden subtrees skipped and current when shown; no cascade from a frozen root), `merge.test.js` (flatUber),
  `sign-atlas.test.js` (row packing, the uv flip, no DOM), `ops.test.js` (the instanced ripple rings), `cpuFloor.test.js` (`ringValue`),
  `quality.test.js` (min's hands).

## Files touched

Mine (the brief's list): `src/platform/gfx/batch.js` (+ test), `scene/index.js` (the walk in the loop, the batcher's `flatUber`, the repaint hook, a
debug toggle: none of the people / hands loading lines), `scene/street.js` (the sign atlases), `scene/quality.js` (`min.handsReal`, + test), `ui/hud/`
(`Hud.jsx`, `HudLayer.jsx`, `OrderRail.jsx`, `StationsDock.jsx`, `WorldBubbles.jsx`, `EdgeIndicators.jsx`, `TopBar.jsx`, `StallStatus.jsx`,
`PrepSheet.jsx`, `projector.js`, `domWrite.js`, `hud.css`, `cpuFloor.test.js`), new `scene/sign-atlas.js` (+ test).

Outside the list, small and isolated (no owner in this wave, none of FLOOR-HITCH's): `models/merge.js` (+ test: the `flatUber` option),
`scene/loader.js` (passes `flatUber` through `createBatcher`), `scene/weather.js` (+ `ops.test.js`: the instanced ripple rings).

Tooling: `scripts/perf/cpu-floor.mjs` (`--ab`, `--endless`, `--scale`, the trace's main-thread breakdown and per-recalc element counts),
`scripts/perf/fc/` (census, who-draws, statics, timeline, variants, what-if, table).

## What still blocks the floor on machine B (honest)

* **p95 is ~48-58 ms at 4x on min** (the mean passes: 34-39 fps; the spike rule passes in one min run). The per-second timeline says why: a second
  with an empty counter averages 14-20 ms frames, a second with 5-6 customers 32-48 ms; the customers alone add ~7 ms to `render` (their skinned draws,
  bone walks and uploads, the plates) and ~4.5 ms of `sync` at 4x. With a counter that never empties (the
  cpu-floor pairs: level 12, six customers all the time) the after build is 10.3 ms of main thread a frame (23 fps at 4x): to hold p95 at 33 ms at 4x
  the busy frame must be ~8 ms. What is left in that frame (V8 profile and trace of the after build): three.js `renderer.render` ~19 ms at 4x (the people's
  skinned draws and bone uploads, ~125-157 draws, uniform uploads), `sync` ~4.7 ms (the people: mixers, brains, IK: FLOOR-HITCH's files, above), the
  rendering pipeline of the DOM ~2.7 ms of thread time (style 0.7, paint, layerize, commit), React work spread over frames.
* **The first ~30 s after the reveal** carry the people's lazy loading (above): inside the harness's window.
* **Machine contention**: every 4x number on this laptop moves 2x with what the other streams run; a quiet-machine run of `lowspec.mjs --machine B`
  is the number to quote for the merge.
* Not attempted here: a canvas-drawn HUD for the per-frame parts (bubbles, rings, edge chips), or a min-only HUD with fewer live elements; the
  remaining HUD cost is now small next to the people's.

## Skills used

`performance-optimization` (a number first, then the one bottleneck: the timeline and the interleaved thread-time A/B found the HUD before the draw calls,
where the brief's list started), `three-best-practices` (`render-update-matrix-manual` taken further: walk only what can be drawn; `draw-call-optimization`:
batching by material, atlases, instancing; no allocation per frame in the new code), `game-ui-ux` (an event-driven HUD: per-frame values written to the DOM
only when they change, layout reads only where layout is clean, transitions on the compositor, React updates off the frame's critical path).
