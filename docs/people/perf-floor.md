# perf-floor: never below 30 fps (Tiffin Centre, and the shared governor)

Branch `people/perf-floor`. Owner's requirement (2026-12-14): "minimum 30 FPS in any PC even at a low spec laptop ... do settings accordingly"
(docs/people/PLAN.md, HARD REQUIREMENT). This stream builds the low-spec harness, the floor tier `min`, the per-tier knob table every stream reads,
the governor policy that protects 30 fps first, and the Graphics settings the player sees.

RESULTS_PLACEHOLDER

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
| `preload` | true | true | true | true | true |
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
| `preload` | perf-floor (index.js) | build, link and draw one of everything behind the loading screen (now every tier) |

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
   40 fps medium") and the futile-scale pause, and JUMPS as many tiers as the measured frame needs (cost ratios): a machine at 8 fps on medium goes
   straight to the tier that fits, one switch instead of three.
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

The existing anti-pumping tests (`governor.test.js`, 46 tests) are unchanged and green.

## 4. The start tier

Order of authority as before (the player's choice, a remembered tier, the calibration, the GPU class), with three floor-aware changes:
* `recommendStart` (quality.js) checks every candidate tier against the floor in a BUSY shift (`floorCheck`: the GPU estimate x 1.35 with the pixel
  factor believed up to 40x, so software GL is seen as what it is; and, when a CPU reading exists, the busy main-thread ms of the tier x the CPU factor).
  The start scale is never above the one at which the floor holds.
* `chooseTier` (capabilities.js): software GL and 1 GB devices are capped at `min`.
* `cpuprobe.js` (new, src/platform/gfx): 5 x 25 ms of JavaScript on the loading screen; a first visit on a slow main thread starts no higher than
  `cpuCeiling(factor)`. Reason: the GPU calibration's draw-call unit read 81 us on this laptop and 96 us with the CPU throttled 4x (the reference is 3):
  it cannot see a slow CPU.

## 5. Settings the player sees

Settings > Graphics (pause menu and home screen; `ui/menus/GraphicsSetting.jsx`):
* **Graphics**: Auto / Minimum / Lite / Low / Medium / High, Auto selected by default. Auto's note: "Auto keeps at least 30 fps: it lowers the
  sharpness, then the detail, before the game ever stutters, and shows the best look this device can hold. Start here." Applies the next time the stall
  opens (or "Apply now" in the pause menu, as before).
* **Frame cap**: Unlimited / 60 / 30, "Frame cap: 30 saves battery and keeps a laptop cooler; Unlimited is the smoothest." Applies at once.
* **Show FPS**: a switch; a small counter at the top centre of the picture, updated twice a second (`scene/fps-meter.js`: one textContent write per
  0.5 s, no React), red under 30. Applies at once.
Both are saved on this device (`capabilities.js` `getFpsCapPref` / `getShowFps`, localStorage `jalebi.tiffin.fpscap.v1` / `jalebi.tiffin.showfps.v1`,
guarded like the Graphics pref) and announced to a running stall through one window event (`DISPLAY_EVENT`).

