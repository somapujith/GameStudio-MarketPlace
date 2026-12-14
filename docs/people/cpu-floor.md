# cpu-floor: Tiffin Centre's main thread on a slow CPU

Stream `cpu-floor`, branch `people/cpu-floor`. Owner requirement (PLAN.md "HARD REQUIREMENT"): never below 30 fps on any PC, even a low-spec laptop.
On a slow CPU the frame is limited by main-thread work, not the GPU. This stream owns the HUD (`ui/hud/**`), the audio (`audio/**`), the lighting /
sky / weather / effects / highlight / picking / tracker / ops-view files of `scene/`, and may optimise pure engine code in `shared/tiffin-centre/**`.

## Results

### Final: baseline vs this branch, one lock hold (`lite` 4x / 6x, `low` 4x; level 12, busy; real iGPU; after = commit a25f83f)

The two `lite` runs ran under comparable machine load (the untouched `render` section read 23.4 ms and 21.4 ms a frame at 4x; three.js 29 and 27 ms of JS):

| tier, CPU | build | fps | mean / p95 / max ms | frames > 33 / > 50 / > 100 | main thread per frame (thread ms, unthrottled): task / script / **style** / layout | V8 ms per frame at the rate: **HUD / React** / audio / three.js / GC | frames > 50 ms (worst) |
|---|---|---|---|---|---|---|---|
| lite 4x | before | 10.9 | 91.7 / 146.1 / 276.9 | 110 / 110 / 25 of 110 | 22.2 / 8.9 / **10.0** / 0.52 | **6.1 / 4.0** / 0.67 / 29.1 / 0.18 | 110 (278) |
| lite 4x | **after** | **21.6** | **46.4 / 73.8** / 254.9 | 188 / 59 / **4** of 216 | **11.2** / 7.4 / **1.6** / 0.19 | **1.8 / 1.4** / 0.38 / 27.0 / 0.06 | 32 (211) |
| lite 6x | before | 4.8 | 207.0 / 273.2 / 311.4 | 49 / 49 / 49 of 49 | 33.3 / 13.1 / **14.4** / 1.06 | **30.1 / 17.6** / 2.5 / 61.0 / 0.55 | 49 (268) |
| lite 6x | **after** | **10.6** | **94.3 / 144.2** / 211.8 | 107 / 107 / 32 of 107 | **15.1** / 9.2 / **2.7** / 0.32 | **9.2 / 5.9** / 1.4 / 48.2 / 1.37 | 108 (135) |
| low 4x | before | 12.3 | 81.2 / 135.1 / 210.0 | 124 / 124 / 15 of 124 | 19.6 / 8.5 / **8.2** / 0.49 | **5.9 / 4.2** / 0.49 / 29.4 / 0.22 | 124 (200) |
| low 4x | **after** | **19.2** | **52.1 / 76.1** / 139.6 | 193 / 84 / **4** of 193 | **12.6** / 8.3 / **2.2** / 0.18 | **2.6 / 1.7** / 0.40 / 29.2 / 0.38 | 53 (114) |

* **This stream's share of a 4x `lite` frame went from about 51 ms to about 10 ms**: HUD + React + audio JavaScript 10.8 -> 3.6 ms, style recalculation
  ~40 -> ~6 ms (thread time x4). The frame halved (91.7 -> 46.4 ms, 2x the fps at 4x and 6x, p95 halved, frames over 100 ms 25 -> 4).
* **Not at 33 ms yet**: of the remaining 36 ms of JavaScript at 4x, **27 ms (75 %) is three.js rendering** and ~4 ms the people (`sync`); see the hotspots.
* React per session tick at 4x: 33.9 -> 25.6 ms (this pair; 59 -> 27 in the earlier pair); the HUD frame bus 5.2 -> 1.4 ms per frame.
* Allocation (sampling heap profiler, everything allocated, 4x): **517 -> 401 kB per frame**; HUD 48.9 -> 16.7, React 30.1 -> 6.9, audio 2.3 -> 1.6 kB.
  GC 0.18 -> 0.06 ms per frame at 4x (at 6x 0.55 -> 1.37: one major GC landed in the window).
* Style trace (3 s at 6x): recalcs 27 -> 31 (more frames), **thread time 158 -> 84 ms, 5.9 -> 2.7 ms per recalc**.
* Long frames: at 4x every frame is one task, so "frames over 50 ms" counts frames; the HUD frame bus's forced style / layout fell from 241 ms in 17 long
  frames to 139 ms in 6 (what is left is the one-time size read of a bubble that has just mounted, and the deferred panel measure: both now only resolve
  what React committed since the last frame, work the frame's own rendering would do anyway, so it is moved, not added). No long task of this stream's
  own (the React commit task at a tick is 25.6 ms at 4x, the audio scheduler tick 0.2-0.65 ms per frame of a 250 ms timer).
* The sky's environment refresh (`--probe cpu-floor-env.probe.js`, 6x): +20 to +70 ms on the one frame that refreshes (113 / 101 / 152 / 103 ms against
  95 / 95 / 80 / 68 ms plain frames); on `lite` that is 3 frames a level-12 shift (`envInterval` 6 h), none on shorter levels.


### Earlier interleaved runs (base, after, after in one lock hold; `lite`, level 12, busy; the "after" build here is commit 187f4a0: fixes 1-9 and 11, not yet 10 and 12)

At **1x with the game loop capped at 20 fps** both builds draw exactly 20 frames a second, so the main thread's CPU time per second compares directly (the
HUD's own frame bus still runs at the browser's rAF rate: ~31 times a second in the baseline, ~98 in the after build, i.e. the after build does 3x more
HUD frames and still costs less):

| main thread, thread ms per second (unthrottled CPU) | base | after (run 1) | after (run 2) |
|---|---|---|---|
| all tasks | 703 | **423** (-40 %) | 514 (-27 %) |
| style recalculation | 346 | **106** (-69 %) | 149 (-57 %) |
| script | 236 | 182 | 195 |
| layout | 16.8 | 3.4 | 4.8 |
| per rAF frame: task / style | 22.3 / 11.0 ms | 4.3 / 1.1 ms | 5.3 / 1.5 ms |

At **4x** (uncapped; both runs were heavily contended: `render` read 110 ms a frame in both, against ~20 ms in quiet runs, so wall-clock fps here is not a
result): main-thread thread time per frame **55.7 ms -> 31.0 / 18.6 ms**, style **22.9 -> 5.6 / 3.4 ms**.

Per session tick at 4x (V8 profile, inclusive): **React 59 ms -> 27 ms** (render 25 -> 22, **commit 30.5 -> 4.6**); the frame bus's forced style / layout in
long animation frames 688 ms in 32 frames (base) -> 973 ms in 13 frames still there after fixes 1-9 (the 400 ms panel measure) -> fix 10 removed the read.


## How it was measured

New harness `scripts/perf/cpu-floor.mjs` (takes the machine-wide bench lock like the other scripts):

* **Real GPU** (the laptop's integrated AMD Radeon, Chrome / ANGLE D3D11, headless), 1536x864 @ 1.25, **CPU throttled through the DevTools protocol**
  (`Emulation.setCPUThrottlingRate`, 4x = an old dual-core laptop, 6x = worse), production code built with `--minify false --sourcemap` (readable
  profiles; the same code as the minified build).
* **A busy shift**: practice level 12 (six stations, six spots, the whole operations layer, the clock running 06:00 -> 24:00), **rain and the festival
  forced on through the engine state** (`state.events`, so the scene, the audio and the HUD all see them), the **queue kept full** (the next scheduled
  arrival is pulled forward when a spot is free), the engine's **bot acting** every 1.5 s (cook, serve, collect, tend, prep: toasts, pops, dialogue,
  people arriving and leaving), the **HUD visible** and the **audio unlocked** (as a player's first tap does; Chrome runs muted). The governor is held
  (no tier / scale change while measuring) and the tier's frame cap lifted (`--cap` sets one on purpose, see below).
* Per CPU rate: rAF frame times; `scene.debug.profile` sections; `Performance.getMetrics` per frame and per second in **thread time** (the main thread's
  own CPU time, unthrottled, not counting the time it waits for a busy machine); long tasks and **long animation frames** (LoAF, the scripts inside each
  frame over 50 ms, with forced style / layout); a **V8 CPU profile mapped through the source maps** to source files (node's own `module.SourceMap`),
  so self time is reported by area (hud, audio, scene:<file>, people / models, engine, session, three, react) and library hot spots by their game-code
  caller (`--callers`); an **allocation window** (sampling heap profiler keeping objects already collected by GC: all allocation, per frame, by area and
  function); a **DevTools trace with style-invalidation tracking** (`--trace`): every style recalc / layout, how many elements, whether script forced it,
  and what invalidated what, with the script that did it.
* `scripts/perf/cpu-floor-hud.mjs`: the HUD parity proof. It captures a busy level-12 shift's own autosave (the session writes it on pause), reloads
  exactly that state through "Continue" (paused), hides the 3D canvas and the pause card, and screenshots the HUD over a flat background; `--diff`
  compares two shots pixel by pixel (sharp).

**The machine.** Ten or more agents share this laptop's CPU and GPU. Identical builds read 1.4 fps and 11.9 fps in back-to-back runs, and sections this
stream never touched (`sync`, `render`) swung 20x with them. So: every comparison is **interleaved** (base, after, base, after in one lock hold,
`scripts/perf/matrix.mjs`), the headline metric is **thread time** (CPU work of the main thread, insensitive to waiting), and at 1x the two builds are
capped at the same frame rate (`--cap 20`) so that "per frame" means the same thing for both. Wall-clock fps at 4x is reported, with that caveat.

## What was wrong (baseline, measured)

`lite`, level 12, busy, 4x CPU, the baseline build (`base-lite`, the cleanest baseline run): **181 ms per frame (5.5 fps), p95 406 ms, 51 of 67 frames over
100 ms**. Main thread per frame in thread time (unthrottled CPU): task 32.2 ms, of which script 12.8, **style recalculation 14.6** (2.2 recalcs a frame),
layout 1.2. V8 profile at 4x: three.js 48.8 ms/frame, **HUD 15.0, React 14.0**, GC 3.8, the people (models/*) ~8, audio ~1.5 (+2.4 of Web Audio node
creation in the shared synth). Allocation 507 kB per frame. Long animation frames: the HUD frame bus spent 926 ms in 32 frames, **688 ms of it in
forced style / layout**; `getBoundingClientRect <- freeBounds` was the HUD's top self time.

The style-invalidation trace (`--trace`, 5 s at 4x) said why: **53 style recalcs took 2.0 s, 40 % of the main thread, for only ~130 elements each**. Every
`el.textContent = x` in the frame bus (the chit's patience seconds, the slot's cooking seconds) REPLACES the element's text node, and the app shell's
stylesheets have `:has()` rules whose subject is html / body / `.hub-app` (`src/styles/cine.css` `html:has(.hub-app), body:has(.hub-app)`,
`cine/overlays.css` `:root:is(...):not(:has(.adm, .adm-page))`, `cine/shell.css` / `profile.css` `.hub-app:has(.cj-strips > :not(.hub-noticeslot),
.cj-strips > .hub-noticeslot:not(:empty))` ...). Any node inserted anywhere marks html and body "affected by :has()", and the next recalc re-matches those
arguments against the whole document: ~38 ms per recalc at 4x, up to 20 times a second from two counters. On top of that the chit's ring fill `--p` was
written on the chit itself (a custom property inherits: the whole chit subtree restyled every frame), and the shift bar ran an endless width transition.

## What changed (all in this stream's files)

| # | fix | file(s) | why it costs less |
|---|---|---|---|
| 1 | counters update their text node in place (`domWrite.setText`) | `ui/hud/domWrite.js`, `OrderRail.jsx`, `StationsDock.jsx` | no node inserted, so no `:has()` re-match of html / body; an empty text node is still `:empty` in Chrome (checked), so `.tc-hud-slot-secs:empty { display: none }` is unchanged |
| 2 | the ring fill `--p` is written on the coin and the rupee note that draw it, not on the chit | `OrderRail.jsx` | one small element restyled per chit per frame instead of the chit's ~40 |
| 3 | the shift bar's inline `transitionDuration: '1s'` (no property, so `all`) removed | `TopBar.jsx` | it turned hud.css's deliberate "no transition" (its test checks the rule) into an endless width transition: one layout per frame for the whole shift. The bar now steps once a tick (a pixel or two) and shows the current tick (as reduced motion already did) |
| 4 | the money count-up writes its own text node (`CountUp`) | `TopBar.jsx` | the old hook set React state every frame of the ease (about a second after every payment) and re-rendered the whole top bar each frame |
| 5 | one shared measurement of the free rectangle per 400 ms (`projector.bounds`), every bubble size read before any transform is written | `projector.js`, `WorldBubbles.jsx`, `EdgeIndicators.jsx` | the bubbles and the edge arrows each measured on their own timer, after the other had written: two forced layouts per window instead of one, plus read-after-write inside the bubble loop |
| 6 | no allocation per frame in the frame bus, the projector, the bubbles, the edge arrows (when everybody is in view), the rain drips, the cricket crowd | `frameBus.js`, `projector.js`, `offscreen.js`, `WorldBubbles.jsx`, `EdgeIndicators.jsx`, `scene/weather.js`, `scene/events-fx.js` | reused records / `out` parameters instead of arrays, objects and key strings every frame |
| 7 | a particle pool with nothing alive is hidden and uploads nothing | `scene/fx.js` | it re-sent 8 buffers and drew 2 clouds of size-0 points every frame; a spawn wakes the pool (and its buffers) before the next draw, wherever in the frame it happens |
| 8 | `DishIcon` / `HudIcon` memoised; the chits, the dock slots and the chalk board chips are memoised items compared by value (`sameData`) with stable `useEvent` handlers | `DishIcon.jsx`, `HudIcon.jsx`, `hooks.js`, `OrderRail.jsx`, `StationsDock.jsx`, `Availability.jsx` | every session notification re-rendered the whole HUD: 59 ms of React per tick at 4x in the baseline, one synchronous task (render 25, commit 30.5); 27 ms after (render 22, commit 4.6). Unchanged items are skipped; a changed one re-renders and re-registers with the frame bus exactly as before |
| 9 | the festival drum plays pre-rendered strokes | `audio/opsAudio.js` | every stroke built an oscillator, a noise source, a filter, gains and panners (~35 Web Audio nodes a second, created on the main thread). Each stroke kind is rendered `FEST_TAKES` times through an `OfflineAudioContext` with the same recipe, level and pan (one take per scheduler tick, never one hitch), then every stroke is one `AudioBufferSource` on the same grid and lookahead. Live synthesis until the takes are in, and wherever there is no `OfflineAudioContext` |
| 10 | the HUD frame bus never reads layout: the free rectangle is measured in a task queued after the frame (clean layout, same 400 ms period), bubble sizes come from a `ResizeObserver` | `projector.js`, `WorldBubbles.jsx` | after fixes 1-9 the one remaining forced layout (the 400 ms measure) still cost 973 ms in 13 long frames at 4x: a layout read in the frame resolves whatever React committed since the last frame, html / body `:has()` included |
| 11 | the evening tabla plays pre-rendered strokes too (one shared stroke bank) | `audio/strokes.js`, `audio/ambience.js` | ~2.8 strokes a second of 5 to 9 live nodes each in every evening / night shift. Rendered at full level, each stroke plays through one gain at the hour's level (the only difference from a live stroke is where the 2-3 ms exponential attack starts and where the tail ends, both below -60 dB) |
| 12 | `QuickBar` and `HandsTray` memoised (stable handlers) | `QuickBar.jsx`, `HandsTray.jsx`, `HudLayer.jsx` | same pattern as 8 |

Not changed, on purpose: the lighting snapshot and its applier (`lighting.js`, `light-apply.js`: 0.2 to 0.5 ms a frame at 4x, allocation-free; throttling it
would step the fog and sky in a rain fade), `highlight.js` (0.005 ms), `picking.js` (already proxy-based, hover throttled to one pick per frame in the HUD),
`tracker.js`, `ops-view.js` (pure, per state change), the rain drips and the sporadic ambience one-shots (random pitch per drop: a pre-render would change the
sound), the stars / gas / stock bar width transitions (they run only for 0.4 s after a change).

## Cost knobs for the quality table (for perf-floor's `scene/quality.js`)

This stream's per-frame costs are now small enough that they need no tier knob of their own; the existing ones that touch its files:

* `particles` (fx.js pool sizes): already per tier. Idle pools cost nothing now, so the knob only matters while something steams or sparks.
* `envInterval` / `envSize` (sky.js, the sky's image-based light): three r187's PMREM renders at least 256 px whatever `envSize` asks (`MIN_SIZE = 256` in
  `PMREMGenerator`), so `lite`'s `envSize: 32` and `low`'s 64 change nothing. A refresh costs one frame +20 to +70 ms at 6x (results above); on a `min` tier, `envInterval: 24` (one environment for the whole shift: the hour's light still changes through the sun, the
  hemisphere, the fog and the sky colours) removes it.
* `hudHz` (perf-floor's table, on its branch): **consumed** now. The HUD's frame bus runs at most `hudHz` times a second (`ui/hud/hudRate.js` reads
  `QUALITY[scene.getQuality()].hudHz`, every frame, so a tier change applies at once; absent or 0 = every frame, which is what this branch does until the
  merge). Note for the values: below the game's frame rate the head bubbles and edge arrows move in steps while the head turns (a 15 Hz bus trails the 3D
  heads by up to 67 ms). After the fixes here the whole bus is 1.4 ms per frame at 4x (results above), so 30 on `lite` / `low` and 15 only on `min`
  keeps most of the gain without the stepping.
* No knob is needed for the audio (the scheduled loops are pre-rendered).

## Proof that nothing changed for the player

* **HUD**: `docs/people/cpu-floor/hud-before.jpg` and `hud-after.jpg` are the same saved busy state (level 12, tick 35, four waiting customers, rain and the
  festival, a burnt idly) rendered by the baseline and the final build (`cpu-floor-hud.mjs`). Identical content; pixel diff 0.12 % against one baseline shot
  and 0.50 % against another, while two shots of the BASELINE differ by 0.38 % from each other (the pulsing "Hurry!" outline and a 1-2 px rail position move
  between runs). The same check at 1280x720 (0.08 %: the pulsing outline, and the shift bar's end one pixel shorter: it now shows the current tick instead
  of one tick ahead, fix 3) and on a landscape phone, 844x390 @ 2 (`hud-before-phone.jpg` / `hud-after-phone.jpg`, 0.004 %). (The "999999965s" on the
  event chips is the harness forcing the events with an endless `until`.)
* **Shaders**: `tf-census.mjs --strict` (level 12, `lite`, SwiftShader): the final build and the baseline both create the same 6 programs after the reveal
  (the first dosa / masala / fried dishes the bot cooks), so nothing in this stream adds one; the particle pools stay drawable for the loader's warm-up. On
  `low` (40 s): 0 programs after the reveal for both builds; draw calls 161 (final) against 166 (base): the idle particle pools no longer draw.
* **Tests**: `$env:CI=1; npx vitest run` from PowerShell: **481 files, 8271 tests, all pass**. New: `ui/hud/cpuFloor.test.js` (in-place text, the value
  comparison, the deferred panel measure, the `out` parameters, the frame bus's snapshot and `hudHz` rate), `audio/strokes.test.js` (the stroke bank), the
  pre-rendered drum test in `opsAudio.test.js`, the tabla test in `ambience.test.js`. A slice of my own edit removed `TV_FORMANTS` once; the cricket test
  caught it before the commit.

## Skills used

`performance-optimization` (the loop: a number, the one bottleneck, fix, measure again; per-subsystem budgets; GC / pooling), `game-ui-ux` (an event-driven
HUD: React re-renders on change only, per-frame values written straight to the DOM), `audio-design` (sample pools against the machine-gun repeat: several
rendered takes per stroke, one picked at random), `three-best-practices` (render loop: no allocation per frame, no uploads of unchanged buffers, hide what
draws nothing; `object-pooling`: the particle pools sleep instead of drawing dead points, the projector / bubble / edge-chip records are pooled per
customer; raycasting: picking was already proxy-based and throttled).

## Hotspots for other streams (not edited here)

Measured on the patched build, `lite`, level 12, busy, 4x CPU (V8 profile; ms per frame at 4x; shares of the main thread's JavaScript are steadier than
the absolute numbers on this machine):

| owner | where | cost at 4x | what to do |
|---|---|---|---|
| perf-floor (renderer) + everyone who adds draws | `scene/renderer.js` `render` -> three.js | **27-29 ms/frame, 75 % of the JS left after this stream's fixes** (self: `updateMatrixWorld` 3.1-4.5, `setProgram` 1.4, `renderBufferDirect` 1.2, `projectObject` 1.0, `refreshUniformsCommon` 0.9, uniform uploads) | fewer draws on the floor tiers (perf-floor's draw budget), `matrixAutoUpdate = false` / `matrixWorldAutoUpdate = false` on static scenery so `updateMatrixWorld` stops walking it every frame (3.1 ms of the render is that walk) |
| runtime / hands / stall batcher | materials whose `version` moves every frame (`scripts/perf/cpu-floor-mat.probe.js`): **9.6 a frame**: the customers' `MeshBasicMaterial`s (`customer-*`, about one per customer per frame), the regular's star, a `merged` `MeshPhysicalMaterial`, the cook's `tool-steel-glass` | `getParameters` 0.5-1.6 ms/frame + `getProgramCacheKey`, and 48 kB/frame of allocation (the largest single allocator) | find what sets `needsUpdate = true` (or toggles `alphaTest` / `transmission` / `clearcoat` across 0) per frame on those materials; a version bump makes three.js rebuild the program parameters on every draw |
| runtime (people) | `scene/sync.js` `update` -> `models/baked.js` `api.update` / `rebake`, `customers.js`, `limbs.js`, `person.js`, `bodies.js` | 3.7-8.7 ms/frame (8-15 % of the JS), plus `limbs.update` 40 kB/frame of allocation | the GPU-skinned people replace this |
| runtime | `scene/index.js` `project()` calls `camera.updateMatrixWorld()` on every call (the HUD projects each customer once a frame) | 0.35-0.42 ms/frame | `camera.updateWorldMatrix(true, false)` (the camera, not its viewmodel subtree), or once per frame |
| app shell (Android session: `src/styles/**`) | `:has()` rules whose subject is html / body / `.hub-app`: `cine.css` `html:has(.hub-app), body:has(.hub-app)`; `cine/overlays.css` `:root:is([data-route=...]):not(:has(.adm, .adm-page)) ...`; `cine/shell.css`, `cine/profile.css` `.hub-app:has(.cj-strips > :not(.hub-noticeslot), .cj-strips > .hub-noticeslot:not(:empty))`; `.hub-app:has(.cj-lb / .cj-pro / .cj-shop)` | every DOM insertion or removal anywhere (each React commit of any game) re-matches html / body against the whole document: 9 to 38 ms per style recalc at 4x | set a class on html / body from JS when the hub shell mounts (`html.has-hub-app`) instead of `html:has(.hub-app)`, and scope the route rules to `[data-route]` without a descendant `:has()` on `:root` |
| dish models / preload (tf-gpu's food shaders, runtime's `sync.preload`) | `tf-census --strict`, level 12, `lite`: 6 programs created mid-shift (`dosa-DOSA_SHEET`, `dosa-DOSA_OBJ`, `food-masala`, `food-fried`, two `onBeforeCompile` variants) the first time the bot cooks them; same in the baseline | one 25-120 ms frame each | build one of each dish variant of the level behind the loading screen (the preload covers fewer variants than level 12 cooks) |
| not assigned in PLAN.md | `scene/art-signs.js` `label()` (the floating "+₹NN" labels my fx draws): a 256x96 canvas painted (`measureText`, stroke, fill) for every new amount | 0.1-1.8 ms/frame averaged, one paint per new label | pre-paint the common amounts, or draw the label with a single text atlas |

## Open issues (honest)

* **The 33 ms frame at 4x on `lite` is not reached by this stream alone.** After these fixes the frame at 4x is 46 ms; its JavaScript is 75 % three.js
  rendering (draw calls of the people, the stall and the street, uniform uploads, matrix updates) and ~11 % the procedural people; the HUD is 5 % and
  React 4 %. See "Hotspots for other streams" and the results table: the floor needs the people / render work of the runtime, crowd, traffic and
  perf-floor streams too.
* **Wall-clock numbers on this machine are unreliable.** Identical builds varied 2x to 8x between runs a minute apart (10+ agents share the CPU and GPU);
  thread time and the interleaved comparisons are what this report trusts. A quiet-machine run of `cpu-floor.mjs` (one command, takes the lock) would give
  clean absolute fps.
* **React still re-renders the HUD's containers on every session notification** (the top bar, the stall status, the bubbles' list, the dock's stations):
  ~27 ms per tick at 4x after the fixes, down from 59. The next step would be splitting the state the HUD reads per component (selectors) instead of passing
  the whole engine state down.
* **The app shell's `:has()` rules** (not this stream's files) still make every React commit that inserts or removes a node re-match html / body against the
  whole document. The HUD no longer does it every frame, but each commit still pays it once.
* Not measured: a phone (touch + a mobile GPU), Safari's style engine (different `:has()` invalidation), a real old laptop. The throttled Chrome is an
  approximation of a slow CPU (Chrome slows the main thread only; the GPU process and the compositor run at full speed).
