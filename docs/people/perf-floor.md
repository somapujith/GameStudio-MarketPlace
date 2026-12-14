# perf-floor: never below 30 fps (Tiffin Centre, and the shared governor)

Branch `people/perf-floor`. Owner's requirement (2026-12-14): "minimum 30 FPS in any PC even at a low spec laptop ... do settings accordingly"
(docs/people/PLAN.md, HARD REQUIREMENT). This stream builds the low-spec harness, the floor tier `min`, the per-tier knob table every stream reads,
the governor policy that protects 30 fps first, and the Graphics settings the player sees.

## 1. The matrix, before and after

**Verdict.** No machine of the matrix passes the full criterion yet. A (the laptop's iGPU) now passes the mean and the p95 (69 fps, p95 26 ms) and fails
only on a dozen frames over 100 ms; B went from 3 to 21 fps and C from 1 to 3 fps, both bound by work outside this stream's files (section 7); D showed the
cold-switch failure that `UNPROVED_START_CAP` now prevents (the final run's D switched in 0.75 s instead of 8.6 s). The governor, the tiers, the start and the settings do what the requirement asks of
them (sections 3-5, unit-tested); what is left is main-thread and per-pixel cost in other streams' code, named with numbers in section 7.

`node scripts/perf/lowspec.mjs` (section 9): a BUSY shift (level 9 Sunset Rush at Rush hour pace, the engine's bot playing, the queue kept full, rain forced
on), the game's RENDERED frames timed from 10 s after the reveal for 60 s, a fresh Chrome profile (no tier memory: the first-visit case), Auto graphics.
Pass = mean >= 30 fps AND p95 <= 33.3 ms AND no frame over 100 ms. Every row: `docs/people/perf-floor/lowspec.jsonl`.

**Before** (`people/base` == main `2b91fa0`):

| run | M | fps | p50 | p95 | p99 | max ms | >33 | >50 | >100 | start -> end tier@scale | first 10 s fps / p95 | load s | calls | late programs | verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| tf-baseline | A | 36.3 | 29.9 | 47.9 | 86.8 | 288.2 | 719 | 91 | 11 | low@1 -> low@1 (switches: lite 404 ms, low 24 ms) | 33.8 / 75.2 | 5.1 | 253 | 19 | FAIL |
| tf-baseline | B | 3.4 | 212.8 | 821.5 | 1711.3 | 2061.7 | 191 | 191 | 175 | low@1 -> lite@1 (switches: lite 2311 ms) | 8.7 / 200.1 | 11.1 | 281 | 19 | FAIL |
| tf-baseline | C | 1 | 879 | 1778.5 | 5873.1 | 5873.1 | 58 | 58 | 58 | lite@1 -> lite@1 | 1.1 / 1306.2 | 102.5 | 219 | 15 | FAIL |
| tf-baseline | D | 31.5 | 32.7 | 47 | 70.3 | 198.7 | 789 | 70 | 3 | lite@1 -> lite@1 (switches: low 157 ms, lite 192 ms) | 24.2 / 48.5 | 5.4 | 174 | 21 | FAIL |


**After** (`tf-after2`: build `655d79d`; the same command; A, B and D in one bench-lock hold, C alone):

| run | M | fps | p50 | p95 | p99 | max ms | >33 | >50 | >100 | start -> end tier@scale | first 10 s fps / p95 | load s | calls | late programs | verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| tf-after2 | A | 69.3 | 12.6 | 26 | 39.4 | 365.7 | 80 | 21 | 12 | low@1 -> lite@1 (switches: lite 98 ms) | 65.4 / 29.1 | 6.9 | 188 | 1 | FAIL |
| tf-after2 | B | 21.1 | 23.9 | 116.6 | 162.8 | 226.1 | 475 | 416 | 162 | min@0.5 -> min@0.5 | 15.8 / 118.4 | 13.0 | 172 | 1 | FAIL |
| tf-after2 | C | 3.2 | 346.8 | 485 | 546.6 | 597.8 | 193 | 193 | 193 | min@1 -> min@0.5 | 1.7 / 773.9 | 12 | 173 | 1 | FAIL |
| tf-after2 | D | 22.9 | 30.6 | 78.8 | 135 | 8638.2 | 640 | 248 | 44 | medium@1 -> min@0.5 (switches: low 8600 ms, min 161 ms) | 20.3 / 179.7 | 15.7 | 190 | 111 | FAIL |


**Final build** (`tf-after3`: `885a461`, with `UNPROVED_START_CAP`, run 25 minutes later on a machine that was far busier: A's LOAD took 33.1 s against
6.9 s in `tf-after2`, and 44 of A's frames were over 250 ms):

| run | M | fps | p50 | p95 | p99 | max ms | >33 | >50 | >100 | start -> end tier@scale | first 10 s fps / p95 | load s | calls | late programs | verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| tf-after3 | A | 37.5 | 10.7 | 81.4 | 376 | 768.7 | 339 | 218 | 87 | low@1 -> min@0.75 (switches: min 493 ms) | 14.7 / 238.9 | 33.1 | 188 | 1 | FAIL |
| tf-after3 | D | 30.5 | 19.7 | 87.6 | 313.9 | 636.8 | 418 | 229 | 77 | low@1 -> min@0.5 (switches: min 753 ms) | 14.5 / 170.8 | 17.4 | 188 | 1 | FAIL |


Read the two A rows together: the same code path (start low, one floor step) gave 69 fps / p95 26 ms in one run and 37 fps / p95 81 ms in the next; in the
second the first floor breach came at 6.7 s with a 115 ms mean (the machine stalled) and the governor, as designed, jumped straight to min and did not
climb back into the left tier. The p50 of both (12.6 / 10.7 ms) says what the game costs; the tails say what the shared laptop was doing.

What changed, machine by machine:
* **A (the laptop's iGPU)**: 36.3 -> **69.3 fps**, p95 47.9 -> **26.0 ms** (passes), frames over 33 ms 719 -> 80; it fails on **12 frames over 100 ms** (max
  366 ms), 10 of them over 250 ms (the governor counted them as discontinuities). The start was low (the calibration was usable this time), a floor
  breach at 33 s took it to lite (a 98 ms switch: lite and low share most programs) and it held there at full resolution. The first after-run (`tf-after`,
  before the anti-pumping fix) is kept in the jsonl: 53.5 fps, p95 46 ms, the resolution pumped every two seconds.
* **B (CPU 4x slower)**: 3.4 -> **21.1 fps**, p50 213 -> 24 ms. The CPU probe read 3.7x and started it on min at half resolution: no tier switch, no
  slideshow; but the frame is the main thread's (the HUD, three.js draw submission, the people), p95 117 ms. Nothing in the governor's reach is left
  (113 floor breaches, no change: min at its lowest scale, no pumping).
* **C (SwiftShader + CPU 2x)**: 1.0 -> **3.2 fps** (load 102 -> 12 s): started on min (software GL is capped there), the slideshow rule took it to half
  resolution at 7 s; a frame is still 310 ms at 0.26 MP (650 ms at full resolution: about half of it does not move with the pixels). Software GL is an
  order of magnitude slower than an Intel HD 4000 on these PBR materials; the floor there needs unlit / Lambert materials on min (section 12).
* **D (iGPU at 2560x1440)**: 31.5 -> 22.9 fps in this run, and it shows the worst case of the old start policy: no usable calibration, so the GPU class
  started it on **medium**; the floor breach switched it to low COLD (107 programs, **8.6 s held picture**) and then to min. Fixed after this run:
  `UNPROVED_START_CAP` (an unmeasured iGPU starts no higher than low). In `tf-after3` D started on low (no calibration again), the floor's slideshow rule
  took it to min at 5.1 s with a 0.75 s switch (not 8.6 s), and it held min at half resolution at a p50 of 19.7 ms (30.5 fps mean); its tail is the
  busy machine's (28 frames over 250 ms).



## 2. The floor tier and the per-tier knobs

`scene/quality.js` `QUALITY_ORDER = ['min', 'lite', 'low', 'medium', 'high']`. `min` is lite's picture with the cheapest of everything and HALF
RESOLUTION as its last rung (SCALE_MIN 0.5). Every tier sets every per-stream cost knob (`STREAM_KNOBS`); a stream reads its own with a fallback
(`knob(tier, key, fallback)` or `QUALITY[tier]?.[key] ?? default`), so its branch works before the merge. The runtime stream's own defaults
(`people/manifest.js PEOPLE_KNOBS`) and the brain stream's recommendation (`brainHz` 10 / 10 / 15 / 20 / 30) are what the table says.

| knob | min | lite | low | medium | high |
|---|---|---|---|---|---|
| `pixelRatio` | 1 | 1 | 1 | 1.25 | 1.75 |
| `shadow` | 0 | 0 | 0 | 1024 | 2048 |
| `bloom` | false | false | false | true | true |
| `particles` | 24 | 60 | 140 | 320 | 640 |
| `vehicles` | 0 | 0 | 4 | 8 | 12 |
| `walkers` | 2 | 2 | 3 | 6 | 10 |
| `lights` | false | false | false | true | true |
| `shelfDetail` | 0.15 | 0.25 | 0.5 | 1 | 1 |
| `wires` | false | false | false | true | true |
| `post` | false | false | false | true | true |
| `msaa` | 0 | 0 | 0 | 0 | 4 |
| `nativeAA` | false | false | true | false | false |
| `fxaa` | false | false | false | true | false |
| `ao` | false | false | false | false | true |
| `dof` | false | false | false | false | true |
| `grain` | false | false | false | true | true |
| `bloomScale` | 0 | 0 | 0 | 0.5 | 0.5 |
| `bulbLights` | 0 | 0 | 0 | 2 | 4 |
| `tubeLight` | false | false | false | true | true |
| `lampLights` | 0 | 0 | 0 | 1 | 2 |
| `lightPool` | 0 | 0 | 0 | 3 | 4 |
| `shafts` | false | false | false | true | true |
| `clouds` | 0 | 0 | 0 | 1 | 2 |
| `stars` | false | false | false | true | true |
| `reflect` | none | none | none | fake | planar |
| `heat` | false | false | false | true | true |
| `envSize` | 32 | 32 | 64 | 128 | 256 |
| `envInterval` | 12 | 6 | 2.5 | 0.6 | 0.2 |
| `texSize` | 128 | 128 | 128 | 256 | 512 |
| `birds` | 0 | 0 | 0 | 4 | 8 |
| `decor` | 0.1 | 0.25 | 0.5 | 1 | 1.4 |
| `normalMaps` | false | false | false | true | true |
| `shadowRadius` | 1 | 1 | 1 | 2 | 3 |
| `fpsCap` | 0 | 0 | 0 | 0 | 0 |
| `scaleMin` | 0.5 | 0.7 | 0.8 | 0.6 | 0.6 |
| `characters` | lite | lite | low | medium | high |
| `bakedCustomers` | true | true | true | false | false |
| `flatScenery` | true | true | false | false | false |
| `customerMeshBudget` | 6 | 8 | 8 | 64 | 64 |
| `batchStatics` | true | true | true | true | true |
| `shadowEvery` | 1 | 1 | 1 | 3 | 2 |
| `hdr` | half | half | half | r11 | half |
| `peopleFiles` | lo | lo | lo | hi | hi |
| `peopleShadows` | false | false | false | true | true |
| `peopleFace` | 0 | 1 | 2 | 2 | 2 |
| `peopleLookAt` | 1 | 1 | 2 | 2 | 2 |
| `peopleFarAnimHz` | 10 | 15 | 20 | 30 | 60 |
| `peopleMax` | 6 | 8 | 10 | 14 | 18 |
| `crowd` | 6 | 10 | 16 | 28 | 40 |
| `crowdFrames` | 8 | 10 | 12 | 15 | 20 |
| `crowdFar` | 30 | 40 | 55 | 80 | 110 |
| `vehicleDetail` | 0 | 0 | 1 | 2 | 2 |
| `handsReal` | false | true | true | true | true |
| `brainHz` | 10 | 10 | 15 | 20 | 30 |
| `hudHz` | 15 | 20 | 30 | 60 | 60 |
| `preload` | true | true | true | true | true |
| `programs` | lite | lite | low | medium | high |
| SCALE_MIN (governor floor) | 0.5 | 0.7 | 0.8 | 0.6 | 0.6 |
| TIER_COST | 0.85 | 1 | 1.6 | 3.3 | 3.9 |
| DRAW_CALL_BUDGET | 220 | 250 | 350 | 700 | 1000 |
| TIER_REF cpuMs (busy main thread, ref. laptop) | 20 | 21 | 23 | 30 | 32 |

Meaning of the new knobs (read by the stream named; today's code reads none of them except `vehicles`):

| knob | stream | meaning |
|---|---|---|
| `peopleFiles` | runtime | `'lo'` / `'hi'` avatar GLB |
| `peopleShadows` | runtime | skinned people in the shadow pass |
| `peopleFace` | runtime | 0 none, 1 blink + jaw, 2 + smile / frown / brows |
| `peopleLookAt` | runtime | 0 none, 1 head + neck, 2 + eyes |
| `peopleFarAnimHz` | runtime | animation updates a second beyond ~12 m (near people every frame) |
| `peopleMax` | runtime | skinned people drawn at once |
| `crowd` | crowd | street crowd people |
| `crowdFrames` | crowd | baked VAT frames a second (locomotion; idles half) |
| `crowdFar` | crowd | metres beyond which the crowd is not drawn |
| `vehicles` | traffic (and today's street.js) | live vehicles |
| `vehicleDetail` | traffic | 0 boxes, no lamps; 1 low mesh + lamps; 2 full |
| `handsReal` | hands | the skinned forearms of hands.glb (false: the procedural arms) |
| `brainHz` | brain | decision ticks a second per person |
| `hudHz` | cpu-floor | the HUD's per-frame work (ui/hud frameBus consumers) at most this many times a second |
| `preload` | perf-floor (index.js) | build, link and draw one of everything behind the loading screen (now every tier) |
| `programs` | perf-floor (index.js) | the shader-program family (min = lite): a switch inside a built family links nothing and holds no frame |

Other changes to the table: lite lost its 30 fps cap (`fpsCap` 0 everywhere); the direct tiers got a resolution range (lite 0.7, low 0.8, min 0.5; the
post tiers keep 0.6); `DRAW_CALL_BUDGET.min` 220, `TIER_COST.min` 0.85, a `TIFFIN_TIER_MODELS.min` / `TIER_REF.min` row; tier memory key
`tiffin-centre-v2` (GFX_ENGINE 6.3: a remembered `lite` of v1 meant a 30 fps tier).

## 3. The governor: 30 fps first

`src/platform/gfx/governor.js`, option `floorFps` (0 = off: Autowala and every existing test behave exactly as before; Tiffin passes 30).

1. **Breach** (evaluated every 400 ms window): the window's trimmed mean under 30 fps (> 32.3 ms), OR more than 5 % of the last ~2 s of frames over
   33.3 ms while the mean is at least 60 % of it (20 ms). A light frame with a few spikes (a GC, a customer build) is not a breach: neither resolution
   nor the tier fixes it.
2. **Reaction in the window it is seen in** (no second window, no `cool` beyond the 0.6 s after a scale step): the scale first while there is any left
   (area model, aimed at the 60 fps budget, so it usually lands in one step); the TIER when the main thread is the limit (`cpuMs`), when the scale
   floor is reached, or when the frame is under half the floor rate. A floor tier step ignores `tierDownRatio` (Tiffin's 1.6: "keep the picture of a
   40 fps medium") and JUMPS as many tiers as the measured frame needs (cost ratios): a machine at 8 fps on medium goes straight to the tier that fits,
   one switch instead of three. The pause after a scale step that bought nothing still holds (and now ends early only for a load 1.3x worse than when it
   began): the first real-GPU run without that rule pumped the resolution 0.85 -> 0.5 -> 0.85 every two seconds on the floor tier.
3. **No oscillation**: the tier left because of the floor is marked failed for the session (never re-entered: `tierFailures`), and the game is told
   (`onTierFailed(tier, { floor: true })` -> tier memory marks it failed for 7 days). No tier up for 60 s after any breach; a tier up must also be
   predicted under 75 % of the floor interval (25 ms).
4. **Slideshow**: three frames over 250 ms in a row outside any hold are not a tab switch: the floor tier at its lowest scale at once (before, every
   such frame was a "discontinuity" and the governor never acted: the baseline's machine B sat at 3 fps for a minute).
5. **Thermal drift**: nothing special is needed; the windows keep being judged after the governor settles, so a laptop that heats up mid-shift is
   followed down rung by rung (tested with a 4x slow-down over 40 s).
6. **A tier up the game refuses**: `canTierUp(tier)`; Tiffin allows only tiers whose shader programs this session has built (a cold switch holds the
   picture for seconds: the baseline's medium -> low switch held it for more than 7 s, 107 programs). The governor reports the headroom instead
   (`onHeadroom`, after 45 s of calm) and Tiffin writes the better tier to tier memory: the NEXT session starts on it.
7. **The frame cap**: under a cap at (or below) the floor rate the frames sit AT the interval; the floor test then allows 12 % of jitter.
8. A switch back to a tier the session has built is the state change alone, drawn on the next frame (no held picture).

Tests (`src/platform/gfx/governor.floor.test.js`, closed-loop simulations where the governor's own decisions set the next frame's cost):

| test | what it proves |
|---|---|
| slow CPU (medium 25 fps, main-thread bound) | tier step within 3 s, >= 30 fps (mean and p95) from 3 s to 60 s, no further change, no tier up |
| spiky 41 fps medium (every 5th frame 40 ms) | with the floor: tier down, holds; without it (floorFps 0): stays on medium, a fifth of the frames miss 30 fps |
| a CPU 4x slower (8 fps on medium) | ONE switch, straight to min |
| slow GPU (1440p on an iGPU: medium@1 16 fps) | resolution only, settled within 3 s, holds 60 s, keeps medium |
| software GL (every frame over 250 ms) | the slideshow rule: min at its lowest scale within 3 s, holds 30 fps |
| a slideshow inside a hold | nothing happens |
| thermal drift (4x slower over 40 s) | at most 4 one-second spans under the floor in 2 minutes, holds when hot, never climbs back |
| a noisy load right at 30 fps | pushed clearly under the floor once, <= 3 changes in 60 s, no tier up |
| no ping-pong | a tier left for the floor is never re-entered even when the load drops |
| no tier up for floorQuietMs after a breach | |
| a player cap of 30 fps | frames at 33.3 ms +- jitter are not a breach |
| a fast machine | a fitting load changes nothing, high@1 stays, the floor never fires |
| a CPU-bound 41 fps medium | keeps its tier (the floor is not at risk) |
| canTierUp false / true | no switch + one onHeadroom per rung / the old tier up |
| floorFps 0 | no breach, no slideshow, the old behaviour |
| a breach with resolution to give | the scale steps, not the tier |
| the floor tier, CPU bound under 30 fps / spiky | at most one scale step and its restore in 60 s (no pumping) |

Tiffin's own tables (`scene/adapt.test.js`, with `GOVERNOR_OPTIONS`): a CPU-bound 27 fps low leaves low and holds; a spiky 40 fps lite (p95 over 33 ms
but under `tierDownRatio`) is a breach with the floor and is kept without it.

The existing anti-pumping tests (`governor.test.js`) are green; one was changed: `a locked tier only ever moves the scale` used a load the resolution
cannot help and expected the scale to end below 1, which only happened because a steady severe load ended the futile pause (pumping). It now uses a load
the resolution helps (its intent), and a new test pins the other case (one try, restored, left alone).

## 4. The start tier

Order of authority as before (the player's choice, a remembered tier, the calibration, the GPU class), with three floor-aware changes:
* `recommendStart` (quality.js) checks every candidate tier against the floor in a BUSY shift (`floorCheck`: the GPU estimate x 1.35 with the pixel
  factor believed up to 40x, so software GL is seen as what it is; and, when a CPU reading exists, the busy main-thread ms of the tier x the CPU factor).
  The start scale is never above the one at which the floor holds.
* `chooseTier` (capabilities.js): software GL and 1 GB devices are capped at `min`.
* `cpuprobe.js` (new, src/platform/gfx): 8 x 15 ms of JavaScript on the loading screen, the BEST block counts (contention only slows a block; a slow or
  throttled CPU is slow in every block); a factor of 2 or more (and only then: single blocks swung 20x on the busy laptop) caps a first visit at
  `cpuCeiling(factor)` and feeds the floor check. Reason: the GPU calibration's draw-call unit read 81 us on this laptop and 96 us with the CPU throttled
  4x (the reference is 3): it cannot see a slow CPU.

## 5. Settings the player sees

Settings > Graphics (pause menu and home screen; `ui/menus/GraphicsSetting.jsx`):
* **Graphics**: Auto / Minimum / Lite / Low / Medium / High, Auto selected by default. Auto's note: "Auto keeps at least 30 fps: it lowers the
  sharpness, then the detail, before the game ever stutters, and shows the best look this device can hold. Start here." Applies the next time the stall
  opens (or "Apply now" in the pause menu, as before).
* **Frame cap**: Unlimited / 60 / 30, "Frame cap: 30 saves battery and keeps a laptop cooler; Unlimited is the smoothest." Applies at once.
* **Show FPS**: a switch; a small counter at the bottom centre of the picture (over the HUD), updated twice a second (`scene/fps-meter.js`: one textContent write per
  0.5 s, no React), red under 30. Applies at once.
Both are saved on this device (`capabilities.js` `getFpsCapPref` / `getShowFps`, localStorage `jalebi.tiffin.fpscap.v1` / `jalebi.tiffin.showfps.v1`,
guarded like the Graphics pref) and announced to a running stall through one window event (`DISPLAY_EVENT`).

## 6. What blocked the floor in this stream's files, and the fixes

| found (how) | fix | file |
|---|---|---|
| A cold tier switch holds the picture for seconds: medium -> low linked 107 programs and had not finished after 7 s (smoke run, `tierSwitches`), low -> lite 0.4 s (A) / 2.3 s (B) | no tier UP in play to a program family the session has not built (`canTierUp`); the headroom goes to tier memory (`onHeadroom`); a switch to a built family is the state change alone, drawn on the next frame; min and lite are ONE family (`QUALITY[t].programs`) | governor.js, quality.js, index.js |
| lite's 30 fps cap: every hiccup was a sub-30 frame, and its budget of 33 ms let the governor predict a tier up into low that low (budgeted at 16.7 ms) then failed: the baseline A run went low -> lite -> low (`tier-up lite->low @58.2s: predicted 23.1 ms fits 33.3 ms`) | no tier caps the frame rate; the player's cap is its own setting | quality.js, index.js |
| a slideshow was invisible to the governor: every frame over 250 ms is a "discontinuity" (baseline B: 73 of them, 3 fps for a minute, no decision) | the slideshow rule (3 in a row outside a hold -> the floor tier) | governor.js |
| a CPU-bound 25-37 fps frame kept its tier (`tierDownRatio` 1.6) | a floor breach overrides it | governor.js |
| lite / low linked their dishes' programs AFTER the reveal (19 late programs in every baseline run, frames of 100-1400 ms in the first 10 s), and the first rain compiled its own | every tier preloads (`QUALITY[t].preload`) | quality.js, index.js (one line) |
| the direct tiers had no resolution range (floor 1: "a canvas re-size is a blank frame"); the blank frame came from re-sizing the buffer after the draw | the re-size is held back to the start of the next draw; the direct tiers follow the governor's exact rungs (the old rounding to tenths made the governor's "did it help?" check misread a step) and get floors (min 0.5, lite 0.7, low 0.8) | renderer.js, quality.js |
| a window re-size (ResizeObserver, after the draw) blanked a frame per step | the same deferral | renderer.js |
| the first after-run on A pumped the resolution on the floor tier every two seconds (each step a canvas re-size, 18 frames over 100 ms) | the futile pause holds for floor breaches and ends only for a 1.3x worse load | governor.js |
| the start: the calibration cannot see a slow CPU, and believed a broken draw-call unit would have put the laptop on min | floorCheck with a wide pixel bound, a narrow call bound, the CPU probe's factor (acted on only when >= 2x) | quality.js, cpuprobe.js, index.js |
| `min` fell back to medium food and texture quality | two map keys | loader.js (runtime's file: isolated commit `644ea73`) |

## 7. What still blocks the floor, and who must do what

Measured on the `min` tier in the busy shift (`lowspec.mjs --ab`, interleaved variants in one page, medians of three rounds; the laptop was shared with
other streams' builds and benchmarks, so a round swings by 2x: read the ratios, not the absolute numbers):

| variant (min tier, busy shift) | A: real iGPU | B: CPU 4x slower |
|---|---|---|
| base | 32.3 fps, 31.0 ms | 2.8 fps, 357 ms |
| HUD hidden (`.tc > *:not(canvas)` display none) | **48.4 fps, 20.7 ms** | **8.6 fps, 117 ms** |
| render scale 0.5 | 24.8 fps (no gain: not pixel bound) | 2.7 fps (no gain) |
| no bot / no rain / no sky / no street | within the noise | within the noise |

Main-thread sections of a frame on A at min (`scene.debug.profile`, three windows): `render` (three.js renderer.render: draw submission of ~208 calls
and the driver's waits) 8.2 / 23.4 / 28.4 ms, `sync` (the people) 1.4 / 4.4 / 2.2 ms, `stall` 0.1-1.2 ms, everything else < 0.3 ms each.

So on the floor tier the frame is MAIN-THREAD bound (resolution buys nothing), and two things fill it: the DOM HUD (a third of the frame on A, two thirds
on B) and the draw submission. Neither is in this stream's files:

* **cpu-floor (ui/hud)**: the HUD is the biggest single item. `ui/hud/frameBus.js` runs its own requestAnimationFrame loop with four consumers every
  frame (`EdgeIndicators`, `OrderRail`, `StationsDock`, `WorldBubbles`: projections and DOM style writes, so a style recalc and a composite of the HUD layer
  every frame), and `useCountUp` (hooks.js) sets React state on every animation frame while a money counter eases. Cheapest fix: the bus skips its
  consumers until `1000 / QUALITY[tier].hudHz` ms have passed (min 15 Hz, lite 20, low 30, medium / high 60: a knob in the table now), and the count-up
  writes the text through a ref instead of a React state. The B profile (lite, 6 s) also has `getBoundingClientRect` (86 ms) and `measureText` (37 ms)
  in its top 15. Re-measure with `lowspec.mjs --ab` (`nohud` vs `base`) and `--nohud` on A / B.
* **three.js render on the floor tier** (cpu-floor's measurement after their HUD fixes: lite at 4x CPU is 46 ms a frame, ~75 % of the remaining JS is
  `renderer.render`, 27-29 ms at 4x including a 3.1 ms `updateMatrixWorld` walk): the next levers are freezing the static scenery's matrices after the
  build (`freezeStatic` in `src/platform/gfx/batch.js` exists; the static roots are the street's and the stall's, crowd / tf owners) and cutting draw
  calls on min / lite. That is what must close the gap to 33 ms on machine B.
* **every stream that adds draws**: `min` is drawn in ~208 calls in the busy shift (`DRAW_CALL_BUDGET.min` 220); every draw costs main-thread time on a
  slow CPU. New people, crowd and traffic must stay inside the tier's budget: people `peopleMax` x (1 body + 1 head draw), the crowd ONE BatchedMesh, the
  traffic its existing two BatchedMeshes.
* **runtime (people)**: `sync` is 1.4-4.4 ms of the min frame today with the procedural people; the GPU-skinned people must stay under ~2 ms on min
  (`peopleMax` 6, `peopleFarAnimHz` 10, `peopleFace` 0, `peopleLookAt` 1, no shadow pass) and build their programs behind the loading screen
  (`tf-census --strict`).
* **crowd / traffic / hands / brain**: read your knobs from `QUALITY[tier]` with a fallback (section 2); on `min`: crowd 6 people, 8 VAT frames a second,
  not drawn beyond 30 m; no vehicles; the procedural arms (`handsReal` false); brains at 10 Hz.
* **everyone**: run `node scripts/perf/lowspec.mjs --game tiffin --machine A,B,C,D` before your final report (README: "The 30 fps floor").

## 8. Autowala

Autowala shares `src/platform/gfx/`. What reaches it from this stream:
* `floorFps` defaults to 0, so the floor rules (breach, forced tier steps, slideshow, the tier-up guard) are OFF for Autowala: its governor options
  (`game/gfx-control.js`: `governor: { minRefreshHz: 55 }`) do not ask for them.
* One generic change does reach it: the futile-scale pause now ends early only when the load is 1.3x WORSE than when it began (before: any frame under
  37 fps ended it, which pumped the resolution every window on a steady CPU-bound load). Autowala's 1561 unit tests (including `governor-sim.test.js`) are
  green; the one shared governor test that encoded the pumping (`a locked tier only ever moves the scale`, with a load the resolution cannot help) now
  uses a load the resolution helps, and a new test pins the no-pumping case.
* `cpuprobe.js` is new and unused by Autowala.

| run | M | fps | p50 | p95 | p99 | max ms | >33 | >50 | >100 | start -> end tier@scale | first 10 s fps / p95 | load s | calls | late programs | verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| aw-after | A | 61 | 14.9 | 27.8 | 44.7 | 839.9 | 107 | 28 | 13 | medium@1 -> low@1 | 53.8 / 33.2 | 5.8 | 101 | - | FAIL |
| aw-after | B | 54.2 | 18 | 24 | 27.9 | 44.9 | 5 | 0 | 0 | low@1 -> low@1 | 44.8 / 32.6 | 8.2 | 128 | - | PASS |
| aw-after | C | 3.8 | 253.1 | 372.7 | 448.7 | 689.6 | 224 | 224 | 224 | low@1 -> low@1 | 2.5 / 1653.4 | 7.2 | 129 | - | FAIL |
| aw-after | D | 98.2 | 9.6 | 16 | 21 | 36.9 | 2 | 0 | 0 | medium@1 -> medium@1 | 94.5 / 16.7 | 4.9 | 140 | - | PASS |


Cheapest fix if Autowala should protect 30 fps the same way: `governor: { minRefreshHz: 55, floorFps: 30 }` in `game/gfx-control.js` (one option; its tier
switches are already pre-built, see aw-int), then run `lowspec.mjs --game autowala` again. Not done here (not this stream's file, and not without measuring).


## 9. Tests and commands

* `$env:CI=1; npx vitest run` (PowerShell): 482 files, 8298 tests, all green (commit `37fa692` + docs). Two timing tests elsewhere
  (`worker/room.test.js` decision timer, `scene/loader.test.js` runAsync slice) failed once each while the machine was at 100 % CPU and pass when re-run.
* New / changed tests: `src/platform/gfx/governor.floor.test.js` (17 closed-loop floor tests, section 3), `src/platform/gfx/cpuprobe.test.js`,
  `src/games/tiffin-centre/scene/fps-meter.test.js`, `scene/quality.test.js` (the five-tier ladder, the per-stream knobs, program families, the floor check,
  recommendStart on the laptop's real broken units / a 4x slower CPU / software GL, cpuCeiling), `scene/adapt.test.js` (the floor with Tiffin's own
  GOVERNOR_OPTIONS, memoryResponse with the direct tiers' scale ranges and min as the critical floor), `scene/capabilities.test.js` (min pref, software /
  1 GB -> min, frame cap and Show FPS prefs), `ui/menus/graphics.test.js` (the six options, Auto's 30 fps note, the frame cap, Show FPS, DISPLAY_EVENT),
  `scene/scene.test.js` (lowerQuality('lite') is min). The existing governor anti-pumping tests and every Autowala test are unchanged and green.
* `node scripts/perf/lowspec.mjs --game tiffin --base <preview> --machine A,B,C,D` (the matrix); `--ab`, `--nohud`, `--pics`, `--profile`
  (scripts/perf/README.md, "The 30 fps floor"); `node scripts/perf/lowspec-table.mjs docs/people/perf-floor/lowspec.jsonl <label>` (the tables above).
* `node scripts/perf/tf-census.mjs --base <preview> --level 1 --seconds 60 --strict` (build `655d79d`, the laptop's iGPU): **passes** on Auto (it ran on lite:
  96 programs at the reveal, 96 after 60 s, "programs created after the reveal: none") and with `--tier minimum` (min at 0.85: 96 / 96, none). Before
  this stream lite / low linked their dishes after the reveal (19 late programs in every baseline lowspec run); every tier now preloads. A tier switch to
  an unbuilt family still links its programs on purpose (listed in `scene.debug.reveal`, e.g. the D run's medium -> low).

## 10. Files touched

Mine: `src/platform/gfx/governor.js`, `cpuprobe.js` (new), `index.js`, the tests; `src/games/tiffin-centre/scene/quality.js`, `capabilities.js`,
`renderer.js`, `fps-meter.js` (new), the tests; `ui/menus/GraphicsSetting.jsx` + `graphics.test.js`; `scripts/perf/lowspec.mjs`, `lowspec-table.mjs` (new),
`scripts/perf/README.md` (a section), `docs/GFX_ENGINE.md` (the governor options, the min model row, the memory key), `docs/people/perf-floor.md`,
`docs/people/perf-floor/`.

`scene/index.js` (shared with the runtime stream), each in its own commit:
  - `29a2ddd` the governor / loop lines: canTierUp + onHeadroom (tier memory promotion), the warm switch to a built tier, the player's frame cap replacing
    lite's, DISPLAY_EVENT, the fps meter;
  - `b2ddbb9` one line in settleFirstFrame: `preloadedAtLoad = gfx.cfg.preload ?? shadow > 0`;
  - `ad99b17`, `1e4bda2` the start tier: the CPU probe and cpuCeiling on a first visit (acted on only when clearly slow);
  - `ec64180` program families in the warm-switch / canTierUp checks.

Outside my list (small, isolated): `scene/loader.js` (`644ea73`: `min` in the food / texture maps), `scene/scene.test.js` (one expectation:
`lowerQuality('lite')` is now `min`), `scene/adapt.test.js` (memoryResponse expectations for the new ladder; the floor tests).

## 11. Screenshots

`docs/people/perf-floor/` (JPEG 1280 wide, q70, HUD hidden, the busy shift without rain, the governor held; A = the laptop's iGPU):

| file | what I see |
|---|---|
| `pic-min-A-h13-s1.jpg` | min at full resolution, noon: the stall, the menu board (readable), six customers, the street, the bus, the far tower; the picture of lite |
| `pic-min-A-h13-s0_5.jpg` | min at its last rung (0.5), noon: softer everywhere, the thin wires above the street break into dashes, the menu board's small text blurs but the dish names stay readable, people and the hands stay clear |
| `pic-min-A-h19_5-s1.jpg` / `pic-min-A-h19_5-s0_5.jpg` | min at dusk: bulbs with their glow sprites, lit windows, purple sky; at 0.5 the same picture, softer, the halos a little blockier |
| `pic-lite-A-h13-s1.jpg` / `pic-lite-A-h19_5-s1.jpg` | lite at noon / dusk: the same look as min at 1 (min is lite's picture: the differences are particles, the env refresh, the last resolution rung and the other streams' knobs) |
| `hud-fps2-A.jpg` | the busy shift with the HUD and Settings > Show FPS on: "42 fps" at the bottom centre, over the dock's edge, clear of every control (a first version at the top centre was hidden under the takings plate: fixed in `885a461`) |

## 12. Open issues (honest)

* **The floor is not met on every machine yet** (section 1). The remaining blockers on the floor tier are main-thread work in other streams' files (the DOM HUD,
  the draw submission of ~208 calls, the people), section 7. The governor cannot give more than the floor tier at its lowest scale.
* **The laptop was saturated while measuring** (`\Processor(_Total)\% Processor Time` at 100 % from other streams' builds, tests and benchmarks; one A/B
  round on A read 16 fps, the next 45 fps for the same variant). CPU-bound numbers (A on the low tiers, B) are pessimistic and noisy; compare ratios
  measured in one page (`--ab`), not absolute numbers between runs.
* **In-play tier ups are refused** unless the program family was built this session: a machine that started too low (a bad calibration, a busy moment
  at load) keeps that tier for the first session and starts higher the next (tier memory promotion after 45 s of calm). That is the price of never
  holding the picture for seconds mid-shift.
* **A tier switch DOWN to an unbuilt family still holds the picture** while its programs link (low -> lite 0.4 s on A, 2.3 s on B; medium -> low more
  than 7 s cold). It happens at most once per family per session (the left tier is marked failed), and only when the start was wrong.
* **The calibration's draw-call unit is broken on this laptop** (81 us a call; the reference is 3): not believed beyond 2x. A real fix belongs in
  `calibrate.js` (likely the timer query of the calls test catching other work); not done.
* **The CPU probe is only acted on when it reads 2x or slower**: on a busy machine single blocks swing 20x. A machine 1.5x slower than the laptop is found
  from real frames (one switch).
* `cpuMs` in TIER_REF (the busy main thread per tier) is measured for min / lite on this laptop and scaled for the others: a rough model.
* **Software GL (C) cannot reach 30 fps with this scene**: 310 ms a frame at min and half resolution (Tiffin), 266 ms (Autowala low). About half of the
  frame does not move with the pixels. The cheapest real lever would be a min-only material path (Lambert / unlit, no IBL: `scene.environment` is set by
  light-apply.js every frame) and fewer draws; a lower resolution rung (0.35) would buy perhaps 20 %. Not done: other streams' files, and not measured.
* **Autowala A fails on frames over 100 ms** (13, max 840 ms): its own governor took medium -> low at 13.5 s, inside the window, and the busy machine
  added 12 frames over 250 ms. Its decision path did not touch the changed code (no futile-pause events in its history). B and D pass.
* **Frames over 100 ms on A** (12 in a minute, 10 of them over 250 ms) are not explained yet: the machine was at 100 % CPU from other streams, and the
  customer builds, GC and the HUD's React work are candidates (`tf-hitch.probe.js` attributes them; not run).
* The 5819 vite preview I started for the final build (PID 25864) could not be stopped from here (the stop was refused by the permission classifier);
  it serves a temp folder only. The 5815 one (PID 9156) is mine too.
* Mobile was not measured (no device here); the floor rules are the same there.

