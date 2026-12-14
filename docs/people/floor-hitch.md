# floor-hitch: no frame over 100 ms after the reveal

Stream `floor-hitch`, branch `people/floor-hitch` (cut from `people/integration` 017b3dc). Owner's hard requirement (docs/people/PLAN.md): never under
30 fps on any PC, which includes **no frame over 100 ms in play**. This stream attributed every long frame of the busy shift on machines A (the
laptop's integrated AMD Radeon, 1536x864 @ 1.25, Auto) and B (A + the page's CPU throttled 4x) and fixed the causes in its files.

## 1. Verdict

**Machine A: the frames over 100 ms had two causes in this stream's files and both are gone.** Every render-scale step on the direct tiers (min /
lite / low) froze one frame for 180-742 ms (11 of the 12 frames over 100 ms of an attributed base minute; 24 of 24 steps in `tf-scale-step`), and one
shader program (the floating "+₹" label's) was linked at the first payment (a 209-329 ms frame and a ~120 ms first draw). After the fixes a scale
step costs one ordinary frame (worst 35 ms over 24 steps) and no program is created after the reveal. In both attributed minutes on A after the
fixes (`after2-attrib`, `final-attrib`) **no frame was over 100 ms** (max 77 / 60 ms; 4 / 1 over 50 ms; 0 programs after the reveal; both pass the
whole criterion); and so did the **fixed** build, with the copy in place (`fixed-attrib`: 71.0 fps, p95 25.1 ms, max 98.5 ms, 0 over 100 ms, 8 over 50 ms (render waits), 0 programs after the reveal, 8 scale steps and a lite -> min step, none of them a long frame). The plain (unattributed) after-runs on A still counted 9 and 12 frames over 100 ms (base 13 and 17;
`fh-final-1` was plainly disturbed: p95 46.8 ms, 357 frames over 33 ms, two other streams' Chromes and a SwiftShader run beside it). Those runs
carry no attribution, so what their long frames were is NOT known; that is the honest gap in the proof on A (section 7).

**Machine B: not at zero, and not changed by this stream.** Its frames over 100 ms (7-30 a minute in every build: base 7, final 8, fixed 10 in the
attributed minutes) are main-thread composites at 4x where the HUD (frame bus, a ResizeObserver forced layout, React, style: 50-120 ms) is the
largest part (the dominant cause of all 10 in `fixed-attrib` B); this stream's parts are the people update (4-8 ms) and a spawn (4-11 ms). Named with
numbers and fixes for their owners in section 5; the people / crowd items the coordinator relayed from FLOOR-CPU are analysed in section 7.

`lowspec.mjs` (level 9 Rush, the bot, rain, 60 s from 10 s after the reveal, Auto; pass = mean >= 30 fps AND p95 <= 33.3 ms AND no frame over
100 ms). Base = `people/integration` 017b3dc; after = `fh-dist2` (fixes 3.1 + 3.2); final = `89b9eb7` (3.1-3.4); fixed = `77dd982` (the same + the
copy target's sized format, 3.1). The fixed build passes `tf-census --strict` at levels 1 and 9 (0 programs after the reveal), and its upscale
pass costs 0.1-0.6 ms of GPU below scale 1 on A (measured, section 3.1).

**A bug of this stream's, found and fixed during the proof:** in the `after` and `final` builds the upscale copy target had no storage (three r187
maps RGB + unsigned byte to an unsized format that `texStorage2D` refuses), so every copy failed and a direct tier BELOW SCALE 1 drew a black
picture (`tf-upscale-check.probe.js` caught it: GL error 1281 every frame and a black screenshot). Fixed in `77dd982` (an explicit `RGB8`; a unit test
pins it; checked on SwiftShader: no GL error, the full picture at 0.7). The rows of those builds still did the same work per frame except the copy
of the scaled rectangle, so their frame-time attribution stands; the `fixed` rows are the ones that count for the picture and the cost.

**Attributed runs** (`--inject tf-floor-hitch.probe.js`; slim rows with every long frame's anatomy in `docs/people/floor-hitch/attributed.jsonl`,
`node scripts/perf/lowspec-hitch.mjs docs/people/floor-hitch/attributed.jsonl <label> <machine>`; `after1` = 3.1 only):

| run | M | fps | p50 | p95 | p99 | max ms | >33 | >50 | >100 | start -> end tier@scale | first 10 s fps / p95 | load s | calls | late programs | verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base-attrib | A | 96.2 | 9.2 | 18.2 | 28 | 226 | 20 | 2 | 2 | low@1 -> low@1 | 93.7 / 22.3 | 7.0 | 179 | 1 | FAIL |
| base-attrib2 | A | 85.5 | 10.4 | 21.1 | 37.8 | 448.5 | 67 | 19 | 12 | lite@1 -> lite@1 | 77.2 / 28.2 | 7.6 | 167 | 1 | FAIL |
| base-attrib2 | B | 29.8 | 26.5 | 66.4 | 86 | 128 | 618 | 351 | 7 | min@0.5 -> min@0.5 | 23.4 / 77.8 | 14.9 | 170 | 1 | FAIL |
| after1-attrib | A | 70.3 | 13 | 28.4 | 44.1 | 100.1 | 120 | 26 | 1 | lite@1 -> min@0.6 (switches: min (warm)) | 64.4 / 29.2 | 7.8 | 170 | 1 | FAIL |
| after1-attrib | B | 21.3 | 46.5 | 74.1 | 104.3 | 169.6 | 949 | 531 | 16 | min@0.5 -> min@0.5 | 26.7 / 66.7 | 15.0 | 209 | 1 | FAIL |
| after2-attrib | A | 78.6 | 12 | 22 | 34.1 | 77.2 | 50 | 4 | **0** | lite@1 -> lite@1 | 69.1 / 29.4 | 8.1 | 162 | **0** | **PASS** |
| after2-attrib | B | 17.4 | 51.1 | 85.9 | 463.2 | 1050.7 | 749 | 539 | 30 | min@0.5 -> min@0.5 | 20.5 / 90.9 | 15.4 | 187 | 0 | FAIL |
| final-attrib | A | 75.4 | 12.9 | 21.8 | 32.5 | 60.3 | 42 | 1 | **0** | low@0.95 -> low@1 | 63.1 / 32.1 | 7.9 | 179 | **0** | **PASS** |
| final-attrib | B | 29 | 29.9 | 64.9 | 79.9 | 124 | 728 | 352 | 8 | min@0.5 -> min@0.5 | 22.8 / 73.7 | 14.4 | 172 | 0 | FAIL |
| **fixed-attrib** | A | 71 | 13 | 25.1 | 36.4 | 98.5 | 74 | 8 | **0** | lite@1 -> min@1 (switches: min (warm)) | 62.3 / 33.8 | 9.6 | 172 | **0** | **PASS** |
| **fixed-attrib** | B | 26.8 | 30.8 | 70 | 90.9 | 130.8 | 744 | 432 | 10 | min@0.5 -> min@0.5 | 23 / 73.1 | 14.9 | 195 | 0 | FAIL (all 10: the HUD and other tasks between frames) |

**Plain proof runs** (`--machine A,B --hold`, base and after interleaved; `docs/people/floor-hitch/lowspec.jsonl`; the laptop was shared with other
streams' benchmarks and SwiftShader runs throughout, section 7):

| run | M | fps | p50 | p95 | p99 | max ms | >33 | >50 | >100 | start -> end tier@scale | first 10 s fps / p95 | load s | calls | late programs | verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| fh-base-1 | A | 61.3 | 13.9 | 27 | 53.2 | 484.7 | 102 | 40 | 17 | low@0.95 -> min@0.5 (switches: lite 75 ms, min (warm)) | 40.3 / 49.2 | 10.0 | 185 | 1 | FAIL |
| fh-base-1 | B | 16 | 49.3 | 121 | 190 | 1269.2 | 817 | 474 | 115 | min@0.5 -> min@0.5 | 9.4 / 486 | 30.8 | 172 | 1 | FAIL |
| fh-after-1 | A | 68.5 | 12.3 | 25.8 | 43.1 | 353.3 | 95 | 34 | 9 | lite@1 -> min@0.95 (switches: min (warm)) | 58.2 / 40 | 8.4 | 171 | 0 | FAIL |
| fh-after-1 | B | 27.2 | 28.2 | 74.6 | 109.8 | 364.8 | 654 | 381 | 27 | min@1 -> min@0.5 | 13.2 / 136.2 | 44.5 | 171 | 0 | FAIL |
| fh-base-2 | A | 74.9 | 10.8 | 24.3 | 41.7 | 506.3 | 91 | 30 | 13 | lite@1 -> min@1 (switches: min (warm)) | 44.8 / 58.4 | 8.8 | 169 | 1 | FAIL |
| fh-base-2 | B | 26.9 | 27.4 | 80.9 | 113.1 | 207.2 | 648 | 421 | 28 | min@1 -> min@1 | 18.7 / 95.8 | 18.9 | 168 | 1 | FAIL |
| fh-final-1 | A | 52.1 | 14.3 | 46.8 | 82.6 | 151.2 | 357 | 135 | 12 | lite@0.85 -> min@0.5 (switches: min (warm)) | 53.9 / 44.5 | 10.2 | 189 | 0 | FAIL |
| fh-final-1 | B | 9.2 | 49.7 | 372.4 | 1073.3 | 2027.3 | 488 | 268 | 120 | low@1 -> min@0.5 (switches: min 639 ms) | 9.3 / 256.6 | 31.1 | 222 | 0 | FAIL |

## 2. What made the long frames (attribution)

### How

`lowspec.mjs` gained two options (README "The 30 fps floor"):

* `--inject scripts/perf/tf-floor-hitch.probe.js`: an in-page attributor installed at the reveal. For EVERY rendered frame, in typed arrays (no
  allocation per frame): when the render call started and ended (so an interval between two renders splits into the render before it, the **gap**
  after it: the rest of the rAF callback and every other task, and this frame's **update**), the main-thread ms of each update section
  (`scene.debug.profile`, read every frame) and of each part of `sync.update` (`sync.profile`, new), the GL calls that upload, link, re-size or block
  (texImage / texSubImage / texStorage, bufferData, link / compile / program queries, renderbuffer storage, readPixels / getError / getParameter /
  queries: ms per kind inside and outside the render, every single call over 4 ms with its size), `renderer.info` deltas (programs, geometries,
  textures), the tier and the render scale, live customers, the session tick, the crowd's state, long animation frames (LoAF: the scripts inside
  every frame over 50 ms with their source position) and long tasks, `localStorage` writes, `speechSynthesis.speak`, `decodeAudioData`,
  `scene.setState` and `session.dispatch` calls over 2 ms, and the JS heap. Every program created after the install is named with the objects that
  draw with it.
* `--trace`: a filtered Chrome trace (main-thread and GPU-process tasks over 3 ms, every GC over 0.3 ms) merged into each long frame.
* `scripts/perf/lowspec-hitch.mjs file.jsonl label [machine]` classifies the attributed frames by their dominant cause and lists each with its
  anatomy; LoAF source positions were mapped to source files with a source-mapped build of the same code (`vite build --sourcemap`).
* `tf-scale-step.probe.js` (one render-scale step's cost), `tf-scale-cost.probe.js` (steady frame and GPU time per fixed scale),
  `tf-upscale-check.probe.js` (the new upscale path: GL errors, sizes, a picture), `tf-spawn.probe.js` (a customer's spawn / dispose cost).

### Machine A (the base build = `people/integration` 017b3dc)

| cause | before | after |
|---|---|---|
| **render-scale step on a direct tier (min / lite / low)**: `gfx.setScale` re-sized the canvas's drawing buffer (deferred to the start of the next render), and THAT render took 180-449 ms, every step (the GPU process re-allocating the canvas's buffers; no JS, no GL call of ours over 4 ms: the main thread waited inside the first draw). The governor steps the scale 6-14 times a minute in the busy shift on A (it aims at 60 fps; Tiffin's `downRatio` 1.04) | `base-attrib2`: **11 of the 12 frames over 100 ms** (180-449 ms); the brief's quiet integration run: 12 scale changes, 13 frames over 100 ms, 9 "discontinuities" (frames over 250 ms). `tf-scale-step` on `lite`, level 1: **24 of 24 steps (two runs) cost one 210-742 ms frame** | **0**: the canvas is never re-sized (section 3.1). `after1-attrib`: 14 steps, the worst frame next to one 76 ms; `after2-attrib`: 6 steps, none over 50 ms. `fixed-attrib`: 8 steps, none a long frame. `tf-scale-step`: worst frame after a step 35 ms (median 11.9 ms); on the fixed build 10.7 ms (median 8.5) |
| **one shader program linked in play**: the fx floating label ("+₹40", "No pay!"): its `SpriteMaterial` gets a `map` only when the first label shows (the first payment, 8-12 s into play): another program than the map-less one the load drew. `getProgramParameter` (the link) 209-293 ms, then the first draw of it ~116-122 ms one second later (ANGLE / D3D11 builds the executable on first use) | 1 program after the reveal in every run; frames of 226-329 ms + 122 ms | **0 programs after the reveal** (`after2`, `final`, `fixed` attributed runs; `tf-census --strict`): the variant is linked and drawn behind the loading screen (section 3.2) |
| render (draw submission waiting on the GPU / driver) | 1-7 frames of 50-88 ms, one of 122 ms (the first draw above) | 1-8 frames of 49-99 ms a minute (render waits; the worst, 98.5 ms in `fixed-attrib`) |
| GC, autosave (`localStorage`), speech, audio decoding, the session tick | none over 50 ms in any A run (no storage write, speak or decode over 2 ms; no GC over 0.3 ms in a long frame) | same |

Reproduce (a production build served on 5881):
`node scripts/perf/lowspec.mjs --game tiffin --base http://127.0.0.1:5881 --machine A --port 9881 --label x --inject scripts/perf/tf-floor-hitch.probe.js --out runs.jsonl`
then `node scripts/perf/lowspec-hitch.mjs runs.jsonl x A` (the classes and every frame over 100 ms); one scale step alone:
`node scripts/perf/tf-probe.mjs --base http://127.0.0.1:5881 --port 9883 --tier lite --level 1 --warm 12 --js scripts/perf/tf-scale-step.probe.js`.

Candidates from the brief that the attribution ruled out on A (none of them in any frame over 50 ms of the attributed runs): the crowd's VAT bake and
row-range uploads (the crowd was `ready` before the window opened in every run; no texture upload over 4 ms but the bone textures below), avatar texture
uploads (none after the reveal: the library uploads behind the loading screen), the first draw of a newly spawned person (one bone texture, `texSubImage2D`
20 x 20: 0.1 ms, occasionally 4-14 ms when the GPU process is already behind: a symptom of a GPU-bound frame, not a cause), GC (no GC event over 0.3 ms
inside an A long frame), the once-per-second tick (ticks land in ordinary frames), `localStorage` (the autosave writes 5 KB in under 2 ms), speech and
audio decoding (no call over 2 ms), rain / events (forced on from the reveal; their programs are the load's).

**The first seconds after the reveal (outside lowspec's window, inside the governor's 3 s load hold).** Every A run has a few frames over 100 ms
there (2-4; max 193-292 ms in the attributed runs, before and after). In the base run's trace (`--trace`, which happened to cover the first 11 s)
each of them coincides with work in Chrome's GPU process: at +0.7 s a 219 ms animation frame (the game's rAF callback, waiting) while the GPU
process's main thread ran a 183 ms task and its thread pool a 177 ms `DawnPlatformImpl::RunWorkerTask`; at +1.6, +1.7, +2.1 and +2.9 s frames of
86-133 ms over GPU-process tasks of 55-101 ms and Dawn worker tasks of 31-89 ms. Dawn worker tasks are the compositor (Skia Graphite on Dawn / D3D11)
compiling its own pipelines: most likely the first draws of layers it has not drawn before, i.e. the DOM HUD appearing when the loading screen goes
(a correlation from the trace; the in-page attribution of those seconds was not recorded in that run). The fixed build's run did record it
(`attribFirst`): 3 frames over 100 ms, 235 / 140 / 212 ms at +1.0 / +1.6 / +2.8 s, each one long render call with no program, upload or update
work of the game's behind it (a 20 ms blocked `bufferSubData` of 336 bytes in one): the same signature, the GPU process busy elsewhere. Suggested (HUD / loading screen owner): mount
the HUD (its panels, chips, bubbles, the effects they use) under the loading screen's opaque layer for the last second of the load, so the
compositor's pipelines exist at the reveal.

### Machine B (CPU 4x slower: `min` at half resolution from the start; every number below is at 4x)

B's frames over 100 ms are main-thread composites: the scene's own rAF callback (render 20-36 ms + update 5-10 ms) PLUS, in the same animation
frame, the HUD and the page's other tasks (the "gap": 55-125 ms in the frames over 100 ms against 10-22 ms on average). By dominant cause
(`lowspec-hitch.mjs --over 100`): `base-attrib2` 6 of 7 "other tasks between frames" (1 GC); `after1-attrib` 14 of 16 (2 mixed); `after2-attrib` 20
of 30 (7 mixed, 2 render, 1 scene update; its 32-41 s stretch was a machine-wide slowdown: every part of the frame 4-5x slower at once).

| part of a B frame over 100 ms | ms at 4x | whose file | measured how |
|---|---|---|---|
| HUD frame bus (`ui/hud/frameBus.js:17 loop`, a second rAF callback; `hudHz` 15 on min) | 17-52 | floor-cpu (`ui/hud/**`) | LoAF scripts (`c@TiffinGameImpl:44340`, source-mapped) |
| HUD `ResizeObserver` (`ui/hud/HudLayer.jsx:736 measure`: `getBoundingClientRect`, a forced layout) | 53-65 | floor-cpu | LoAF (`n@TiffinGameImpl:110672`) |
| HUD projector `setTimeout` (`ui/hud/projector.js:41 run`) | 5-164 | floor-cpu | LoAF (`l@TiffinGameImpl:96737`) |
| React render + commit of the HUD after a session notification (`MessagePort` task of React's scheduler) | 5-100 | floor-cpu (the HUD components); the notification comes from `session/useSession.js` | LoAF (`S@vendor-react`) |
| style recalculation / layout / paint of the HUD layer | 8-28 + 3-7 | floor-cpu | trace (`UpdateLayoutTree`, `Layout`, `Paint`) |
| the harness's bot (`lowspec.mjs` setInterval: `chooseAutoAction` + `session.dispatch`) | 8-73 | harness (a player's click costs the dispatch part: 5-22 ms, `session.dispatch` timed) | LoAF `TimerHandler:setInterval` |
| first-person hands (`vm.update`, the `cooks+hands` part of `sync.update`) on an action start (`prep`, `take`) | 15-44 | hands stream (`models/viewmodel.js`, `scene/vm.js`) | `sync.profile` per frame |
| `sync.update` people (brain, mixer, IK, face of 6-8 people) | 4-8 every frame | runtime / this stream (`people/**`) | `sync.profile` |
| a customer's build step (`stepBuilds` -> `createActor`) | 4-11 | this stream | `sync.profile` `builds` |
| a station slot changing what it shows (`updateStations` -> the stall's `setSlot` building the food model) | up to 27 | stall / models (`models/stations.js`) | `sync.profile` `stations` |
| GC (MajorGC "finalize incremental marking") | 20-22, two a minute | everyone (allocation) | trace |

A real customer's cost on A at 1x (`tf-spawn.probe.js`, 21 spawns in the live page): `createActor` median **2.0 ms** (1.6-6.3; a family, two
people, 3.6-6.1), the first update 0.3 ms (3.7 the first time a clip is bound), `dispose` 0.3 ms. On the test rig (37 bones) the person (the
skeleton clone and its rest data) is 0.6 of the actor's 0.83 ms; the brain 0.06. At 4x that is the 4-11 ms `builds` spike of B's spawn frames: one
build-queue step cannot be sliced (a family spawns both people in it). Next step (not done: the review-fix stream is changing that queue): a small
pool of pre-built people per loaded avatar, made behind the loading screen, so a spawn takes one and resets it.

## 3. Fixes (this stream's files)

### 3.1 A render-scale step never re-sizes the canvas (`scene/renderer.js`)

The direct tiers (min / lite / low, no post pipeline) used to express the render scale as the canvas's pixel ratio: `setScale` -> `build()` ->
`renderer.setPixelRatio` / `setSize` at the start of the next render. On the dev laptop's iGPU (Chrome / ANGLE D3D11) the render after a re-size
held the main thread for 180-742 ms, every time. Now every tier keeps its canvas at the tier's full size for the whole session:

* at scale 1 a direct tier draws straight to the canvas, as before;
* below 1 it draws the scene into the bottom-left `subW x subH` pixels of the canvas (a viewport), copies only that rectangle into one RGB texture
  the size of the drawing buffer (`copyTexSubImage2D`), and stretches it over the whole canvas with one triangle (`createUpscaler`: a
  `RawShaderMaterial`, bilinear, no depth test; the copied pixels are already tone-mapped and display-encoded, so the raw shader passes them through);
* the quad's program is linked with the scene's at creation (`rawCompile`), and the first render of a direct tier goes through the path once (the
  copy target is made and the quad drawn behind the loading screen; the picture is the same);
* point sprites and the steam shader follow the picture scale on every tier (`viewScale` = scale), as the post tiers already did: a halo keeps its
  size on screen; `pixelRatio` (picture pixels per css pixel) is unchanged for every caller.

One step, measured (`tf-scale-step.probe.js`: `lite` pinned, level 1, the governor held, the scale alternated 1 <-> 0.85 every 1.5 s, 12 steps a
run, base and after interleaved in one lock hold):

| run | the 4 frames after a step: worst, median of the 12 steps | worst of the 12 |
|---|---|---|
| base 1 | 717 ms | 742 ms |
| after 1 | 11.9 ms | 35 ms |
| base 2 | 699 ms | 738 ms |
| after 2 | 9.6 ms | 17.5 ms |
| **fixed** (`77dd982`, the copy in place) | 8.5 ms | 10.7 ms |

(base / after interleaved in one lock hold; the fixed run alone, later. The frames between steps of this probe follow what the level-1 customers
do, so the steady cost per scale is a separate question, below.)

Cost: at scale 1 nothing (the same draw as before); below 1 one copy of the scaled rectangle and one full-canvas textured triangle. Measured with
`tf-scale-cost.probe.js` (the real iGPU, level 1, the tier held, the governor held; per scale 4 s of uncapped rAF frames and the median GPU time of
the whole frame from timer queries; two passes, the second in reverse order) on the base build (5882) and the fixed build (5884), one lock hold
for lite + min and a second hold re-running min (fixed, base, fixed). Rows: `docs/people/floor-hitch/scale-cost.jsonl`.

| tier, scale | base: frame ms / GPU ms | fixed: frame ms / GPU ms | upscale pass |
|---|---|---|---|
| lite, 1 | 4.85-4.92 / 4.15-4.16 | 4.67-5.11 / 3.75-3.89 | none (same path) |
| lite, 0.7 | 3.08-3.24 / 2.93-2.95 | 3.73-3.87 / 3.01-3.03 | GPU +0.1 ms |
| lite, 0.5 | 3.11-3.18 / 0.98-1.00 | 2.95-3.00 / 2.33-2.37 | GPU +1.4 ms (the base's 1.0 is far below every other 0.5 reading: 1.9-2.65) |
| min, 1 | 5.25-5.97 / 3.64-4.64 (2 runs) | 4.88-5.64 / 4.35-4.54 (run 3); 5.6-8.3 / 4.6-7.4 (runs 1, 2) | none (same path) |
| min, 0.7 | 3.44-4.00 / 2.88-3.10 | 3.44-3.71 / 3.30-3.50 (run 3) | GPU +0.3-0.5 ms |
| min, 0.5 | 2.55-3.61 / 1.90-2.45 | 2.68-2.86 / 2.59-2.65 (run 3) | GPU +0.2-0.6 ms |

So the pass costs 0.1-0.6 ms of GPU at 0.5-0.7 (one lite reading 1.4 ms), the frame times are inside the run-to-run noise (the same fixed build
read 4.6 and 7.2 ms of GPU at scale 1 in two passes of one run: its first two min runs drifted, which is why min was run again), and a step
down still pays on this machine: from 1 to 0.7 the fixed build saves 0.8-1.1 ms of GPU net of the pass (the base 1.2-1.3), from 1 to 0.5 1.5-1.8
(the base 2-3). That matches the model from the laptop's calibration (0.27-0.55 ns a pixel of fill: quad ~0.4-0.7 ms, copy 0.1-0.2 ms). The
frame times hardly follow the GPU here (the uncapped frame is mostly CPU at these sizes).
On the main thread that is one extra `renderer.render` of a one-mesh scene and one `copyTexSubImage2D` call (no per-frame allocation).

The multisampled canvas of `low` (`nativeAA`): a copy from an antialiased default framebuffer is valid in WebGL (the implementation resolves it
before the read; the GLES 3 rule against multisampled read framebuffers applies to the page's own framebuffers). Checked on a bare WebGL2 page in
Chrome (SwiftShader, `antialias: true`, 4 samples): `copyTexSubImage2D` into an RGB8 texture raised no error and copied the cleared colour exactly
(51, 153, 230). Picture check in the game (`tf-upscale-check.probe.js`, the real iGPU, level 1, 13:00, HUD hidden; `docs/people/floor-hitch/upscale-*.jpg`):
the first check (on `fh-dist2`) found the bug above: at scale 1 the pictures were right and free of GL errors on `lite` and `low` (4 samples), at
0.7 every frame raised GL error 1281 (`INVALID_VALUE`, the copy into a target without storage) and the picture was black. With `77dd982`:
no GL error in 30 frames and no console error at either scale on `lite` and on `low` (4 samples); the copy target is the drawing buffer's 1536 x 864;
the pictures at 0.7 (`upscale-lite-s0_7.jpg`, `upscale-low-s0_7.jpg`) are the whole view, a little softer than at 1 (`upscale-*-s1.jpg`): the
thin overhead wires break into dashes, the menu board's dish names stay readable (customers and traffic move between the shots).

### 3.2 The floating label's program is built behind the loading screen (`scene/sync.js`)

`preload()` / `preloadDishes()` show one label ("₹") parked 60 m below the street before the load's compile and warm frame, so the label variant of
the fx sprites' program (`SpriteMaterial` with a `map`) is linked, primed and drawn with everything else. The root cause is in `scene/fx.js` (not
this stream's file): the eight label sprites are made with `map: null`; giving them a 1x1 placeholder map would make the one program they ever use
the one the load builds (suggested to its owner, section 5).

### 3.3 Every customer's chai glass is one build (`people/props.js`)

`makeProp('glass')` built a steel-glass tool (five lathe geometries) for every chai customer: 1.3-1.9 ms warm in node, 5-14 ms cold, about 4x that
on B, plus five geometry uploads on its first draw. The glass is built once (the load's `warmPeople` builds it) and every customer holds a clone
sharing its geometry and materials (node, after the change: the first glass 15.8 ms (the shared build, done by the load), every later one median
0.125 ms, max 0.22 ms, and no upload); freed with the model cache. (`props.test.js`.) Its effect in the game
was not isolated (a chai customer's spawn frame on B loses those few ms).

### 3.4 A same-family tier switch leaves the materials alone (`scene/renderer.js setQuality`)

Every tier switch marked every material of the scene `needsUpdate`, so the next frame re-evaluated every material's program parameters and cache key
(no compile when the family is built, but hundreds of `getParameters` / key strings in one frame: the floor's usual step, lite -> min, did that
mid-shift in every A row of `lowspec.jsonl`). The forced update is now done only when the renderer-level state a lit program's key carries changes:
the shadow map (on / off, type: three does not watch it), plus tone mapping and the output colour space (three watches those itself; kept to stay on
the safe side); a changed light set is still noticed by three through the lights' state version. min <-> lite change none of them.

### 3.5 Tooling in the game (off in play)

`sync.profile` (`start()` / `stop()`): the main-thread ms of each part of `sync.update` (builds, lib, stations, ops, people, remove,
cooks+hands), one null check per part when off. `gfx.upscaler` exposes the upscaler (its program, its copy target's size) to the probes.

## 4. Proof

**No program after the reveal.** `node scripts/perf/tf-census.mjs --seconds 60 --strict` (the real iGPU, Auto):

| build | level | tier | programs at the reveal | created in the next 60 s | strict |
|---|---|---|---|---|---|
| after (`fh-dist2`: 3.1 + 3.2) | 1 | min@0.5 | 108 (incl. `tc-upscale`) | 0 | pass |
| after (`fh-dist2`) | 9 | lite@1 | 108 | 0 | pass |
| base (017b3dc) | 9 | min@0.85 | 106 | 0 | pass |
| **fixed** (`77dd982`) | 1 | lite@1 | 105 (incl. `tc-upscale`) | 0 | pass |
| **fixed** (`77dd982`) | 9 | lite@1 | 108 | 0 | pass |

tf-census plays without a bot, so nobody pays in its minute and the label never shows: the base passes it too. The busy lowspec shift (the bot
serves, customers pay) is what exposes the label: `lateProgramsAfterReveal` is 1 in every base row of `lowspec.jsonl` (the `SpriteMaterial` named
by the attributor) and 0 in every after / final row.

Tests: `$env:CI=1; npx vitest run` (PowerShell) at `a4c4c76` (after the RGB8 fix): **512 files, 8562 tests passed, 1 skipped** (also at `3d42dcc`). New: `scene/upscale.test.js` (the
upscaler: only the sub-rect is copied, the quad covers the canvas and never samples outside the copied texels, one RGB copy target per buffer size
and again after a context restore, a raw GLSL3 program, a finite bounding sphere), `people/props.test.js` (every prop builds; every glass shares one
build and one glass put down frees nothing; the shared glass goes with the model cache).

## 5. Causes outside this stream's files (cause, ms, how to reproduce, suggested fix)

* **Governor (GOV-FIX stream, `src/platform/gfx/governor.js`, with Tiffin's `GOVERNOR_OPTIONS` in `scene/quality.js`)**: in the busy shift on A the
  governor chases the 60 fps budget with `downRatio` 1.04 and re-tries the higher rungs every ~3.5 s (`after1-attrib`: 14 scale steps in a minute,
  0.5 <-> 0.95; the "forgive" rule clears the failed rungs whenever the window's mean falls under 0.75 x the failed reference, which a noisy busy
  shift does constantly). Before 3.1 each step was a 180-742 ms freeze on the direct tiers; after it a step costs nothing on any tier, but the
  picture's sharpness still changes every few seconds. Repro: `node scripts/perf/lowspec.mjs --game tiffin --machine A --inject
  scripts/perf/tf-floor-hitch.probe.js` then `lowspec-hitch.mjs`; the row's `history`. Suggested: when the floor is not at risk (frames well under
  33 ms), back off scale-ups exponentially per rung and do not let the forgive rule reset a rung that failed in the last ~30 s; or aim at the
  floor's interval instead of 60 fps on the direct tiers when the scale has already pumped twice.
* **The HUD (floor-cpu, `ui/hud/**`)**, the dominant cause of B's frames over 100 ms (table in section 2): `HudLayer.jsx:736 measure` reads
  `getBoundingClientRect` in a `ResizeObserver` callback (53-65 ms at 4x: a forced layout of what React just committed); `frameBus.js` loop 17-52 ms
  per run at 15 Hz; `projector.js:41 run` up to 164 ms in a disturbed minute; React commits 5-100 ms per notification. Repro: `lowspec.mjs --machine B
  --inject scripts/perf/tf-floor-hitch.probe.js` (the LoAF lines of each frame over 100 ms). Suggested: measure in the frame bus's own read phase
  (or from the ResizeObserver entry's `contentRect`, no `getBoundingClientRect`), and run the bus's consumers in alternate frames (half of them per
  frame) so a 15 Hz bus never puts all of its work into one animation frame.
* **First-person hands (hands stream, `models/viewmodel.js`, `scene/vm.js`)**: `vm.update` 15-44 ms at 4x in the frame an action starts (`prep`,
  `take`). Repro: the same B run, `sync.profile` part `cooks+hands`. Suggested: build / attach the action's tool on the warm-up (as `warmTools`) and
  spread the first frame's work.
* **The stall's station props (`models/stations.js` `setSlot`, called from `sync.updateStations`)**: up to 27 ms at 4x when a slot starts showing a
  new food model. Suggested: cache the slot food per (dish, state) like the plated dishes.
* **The first seconds after the reveal (the HUD / loading screen: `TiffinGameImpl.jsx`, `ui/hud/**`)**: 2-4 frames of 86-292 ms on A in the first
  3 s, each over a GPU-process task of the compositor compiling pipelines (Dawn worker tasks 31-177 ms; section 2). Repro: `lowspec.mjs --machine A
  --inject scripts/perf/tf-floor-hitch.probe.js --trace --trace-out t.json` and the trace's `DawnPlatformImpl::RunWorkerTask` events in the first
  3 s. Suggested: draw the HUD under the loading screen's opaque layer during the last second of the load.
* **`scene/fx.js`** (no current owner): the floating labels' sprites are created with `map: null`; a 1x1 placeholder map would make the label program
  the load's (3.2 works around it from `sync.preload`).
* **The start tier on a loaded machine (GOV-FIX / floor-cpu: `scene/index.js` start, `cpuprobe.js`)**: in `fh-final-1` B (CPU 4x, the laptop at
  60-70 % from other streams' SwiftShader runs) the CPU probe read 1.99x (its threshold is 2x) and the calibration did not run, so B started on `low`
  at scale 1 instead of `min` at 0.5; the floor switched it to min at 3.7 s (a 639 ms switch: low -> min is another program family) and the slideshow
  rule halved the scale at 9 s, both before the measured window (whose 9 fps is the machine's load: the page took 31 s to load). Repro: B on a busy
  machine; the row's `describe` / `cpu` / `tierSwitches`. Suggested: a probe reading within ~10 % of the threshold could count as slow.
* **The harness**: `lowspec.mjs`'s bot (`chooseAutoAction` + `dispatch` every 400 ms) costs 8-73 ms at 4x in B's long frames; the decision part
  is harness-only (a player's click costs the dispatch: 5-22 ms). And the bench lock (`scripts/perf/lock.mjs`) is a `mkdir` race with a 1-2 s
  random backoff: a script that chains runs re-takes it within milliseconds of releasing it, so its series runs back to back while every other waiter
  keeps losing (this stream's runs waited 40+ minutes behind another stream's series of B runs). Suggested: a ticket queue (one file per waiter,
  served oldest first) instead of the race.

## 6. Files touched

`src/games/tiffin-centre/scene/renderer.js` (the upscaler, `setScale`, `setQuality`'s same-family skip; + `upscale.test.js`), `scene/sync.js`
(label warm-up, `sync.profile`), `people/props.js` (+ `props.test.js`), `scripts/perf/lowspec.mjs` (`--inject`, `--trace`, `attribFirst`, late
programs named), `scripts/perf/README.md` (a section), new `scripts/perf/tf-floor-hitch.probe.js`, `lowspec-hitch.mjs`, `tf-scale-step.probe.js`,
`tf-scale-cost.probe.js`, `tf-upscale-check.probe.js`, `tf-spawn.probe.js`, this report and `docs/people/floor-hitch/` (`lowspec.jsonl`, `attributed.jsonl`, `scale-cost.jsonl`, pictures). Not touched: the governor (`src/platform/gfx/**`, now GOV-FIX's), floor-cpu's files, `scene/fx.js`, `models/**`; the
functions the review-fix stream is changing (`library.js` `loadPeople` / `request` / `loadAvatar`, `sync.js` `realSteps` / `buildProxies`, `loader.js`
`runAsync`, `cook.js` dispose).

## 7. Open (honest)

* **On A, zero frames over 100 ms is shown in the attributed minutes only.** The plain proof runs of the fixed builds (`fh-after-1`, `fh-final-1`)
  still counted 9 and 12 frames over 100 ms, measured beside other streams' GPU and SwiftShader runs and without attribution; what those frames
  were is not known. More attributed minutes in a quiet hour would settle it.
* **The first seconds after the reveal** still have 2-4 frames over 100 ms on A: the compositor compiling its own pipelines for the HUD's first
  draws (section 2); not this stream's files.
* **Machine B still has frames over 100 ms.** They are main-thread composites at 4x: the scene's own frame (render 20-36 ms + update 5-10 ms) plus the
  HUD's work in the same animation frame (section 2 and 5). This stream's share of such a frame is the `sync` update (people 4-8 ms, a spawn 4-11 ms);
  the HUD's frame bus, its ResizeObserver measure, React and style are 50-120 ms of it. B cannot reach zero without the HUD changes in section 5.
* **B's numbers move with the machine's load.** Ten or more agents share this laptop; B's base run read 16 fps with 115 frames over 100 ms in one
  hold and 29.8 fps with 7 in another an hour earlier. During `fh-final-1` two other streams' Chrome instances ran at the same time as mine (debug
  ports 9874, SwiftShader without the lock, as the README allows for software runs, and 9900), the machine at 60-70 % CPU. Compare rows measured back
  to back, and the attribution's causes, not single runs.
* **The upscale path costs GPU time below scale 1** (one copy of the scaled rectangle + one full-canvas textured triangle): 0.1-0.6 ms on A's iGPU
  (section 3.1, measured). On a pixel-bound machine (D: 2560 x 1440) or software GL (C) that pass costs more (it scales with the canvas's pixels,
  not the scaled ones); machines C and D were not run by this stream (the brief's proof is A and B).
* **B's people cost (FLOOR-CPU's measurement at 4x on min, 5-6 customers: ~7 ms of render, ~4.5 ms of update, ~1.9 ms of animation and ~25 kB a
  frame of allocation inside three's `AnimationAction._update`; the crowd's asset loading in the first ~30 s: 37-62 ms of main thread a frame in
  their A/B) was looked at, not changed, in this stream:**
  - faded-out actions are already stopped (`person.js update`: only the blend's 1-3 clips run per person, the base at weight 0 at most), so
    "fewer active actions" has nothing left to cut; the allocation inside `_update` is three's own interpolant / accumulate path (no fades of the
    mixer are used: the weights are set directly), most likely boxed numbers in an unoptimised hot loop at 4x;
  - skipping the skeleton update for people not animated in a frame only helps people who are neither updated nor moving that frame (off screen,
    standing); the customers at the counter are updated every frame (near people are never thinned, rightly: the owner's complaint was stutter),
    and a walker beyond 12 m moves every frame while its pose updates at 10 Hz, so its bones must still follow the holder: no measurable gain on B;
  - the crowd's loading is the real B item: on min it downloads two lo avatars and both core clip libraries, parses each library's ~450 KB JSON in
    one task (5-30 ms at 1x: 20-120 ms at 4x), builds rigs (3-7 ms each at 1x) and bakes in 1.5 ms slices that overshoot by one frame's skinning at 4x.
    The fix that removes it: let the crowd bake from the people library's already-parsed core clips (`loadPeople` parses the same files behind the
    loading screen) instead of downloading and parsing them again, or move `crowd-glb` + `crowd-bake` (DOM-free) into a module Worker (a same-origin
    file: the CSP allows it; a blob: worker it would refuse). Not done: a refactor of the bake's clip binding that could not be made and proved in
    this session; the REVIEW-FIX stream's move of the `extra` library to idle time after the reveal is compatible with either.
* **The governor still pumps the scale on A** (6-15 steps a minute): free now, but the picture's sharpness changes every few seconds (GOV-FIX).
* **A bench lock left behind by this stream at 08:32:42.** Stopping a run script of mine (to keep it from starting a superseded run) broke the
  standard output of the `matrix.mjs` it had started, which then exited without releasing the lock; removing the stale lock by hand was refused, so
  it cleared itself after `lock.mjs`'s 10 minutes (08:42:42), holding every stream's GPU runs back for that long. Lesson (and a suggestion for
  `lock.mjs` / `matrix.mjs`): release the lock on `SIGTERM` / an `EPIPE`, and stop a chain only between its runs.
* **The same-family tier switch fix (3.4) is not measured on its own** (it is in the final build's runs); its cost before was never isolated as a
  long frame.
* **`scene/fx.js`'s label sprites** keep `map: null` until the first label (3.2 works around it from the load; the root fix belongs to fx.js's owner).
* The hands' `vm.update` spikes (15-44 ms at 4x on an action start), the stall's `setSlot` food builds (up to 27 ms at 4x) and GC (two 20-22 ms major
  GCs a minute at 4x) are other streams' (section 5).
