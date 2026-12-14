# Perf harness for the 3D games

Measures Autowala and Tiffin Centre on the machine's **real GPU** (headless Chrome with ANGLE/D3D11, vsync and the frame cap off), so a
frame time is the true cost of a frame. On a hybrid laptop Chrome often picks the *integrated* GPU (the dev laptop: AMD Radeon Graphics, not the
RTX 3060), which is exactly the weak machine the games must run well on. Software rendering (`--soft`) is only for layout / screenshot checks.

```powershell
# 1. a production build in a scratch folder, served on its own port
npx vite build --outDir $env:TEMP\perf-dist --emptyOutDir
npx vite preview --outDir $env:TEMP\perf-dist --port 5701 --strictPort --host 127.0.0.1     # leave running

# 2. measure (from the repo root; one JSON line per run, appended to $PERF_OUT or <tmp>/jalebi-perf.jsonl)
node scripts/perf/bench.mjs --game autowala --base http://127.0.0.1:5701 --tier medium --label aw-medium
node scripts/perf/bench.mjs --game tiffin   --base http://127.0.0.1:5701 --tier high   --label tf-high --profile --shot out.jpg
```

Flags: `--tier low|medium|high` (Tiffin also `lite`; default = the game's own auto pick), `--w --h --dpr` (default 1536x864 @ 1.25, a typical Windows
laptop), `--warm` seconds before measuring (shader compiles and first uploads), `--seconds` measured, `--profile` (V8 CPU profile, heaviest self-time
functions), `--shot file.jpg`, `--soft`, `--label`, `--port` (Chrome debug port: use a different one per person), `--no-lock`.

Read the numbers like this:
- `fps` / `meanMs` / `p95` / `p99`: uncapped throughput. 60 fps needs `meanMs` <= 16.7 and `p99` <= ~25. On the integrated GPU anything under 30 fps is a bad experience.
- `hitches50` / `hitchMs`: frames over 50 ms. These (shader compiles, GC, texture uploads, geometry builds) are the stutter players feel even at a good average.
- `bootLongTasks`: main-thread stalls in the first seconds after the game starts.
- `calls` / `tris` / `programs`: draw calls, triangles, compiled shader programs (the last render's counters; Tiffin counts a whole frame).
- `--profile`: where the CPU goes. `(program)` is time not in JS (driver / GPU wait).

Tiffin Centre experiments (tf-int): `tf-probe.mjs` runs ONE experiment script inside a live page (`--js file.js`; the body of an async function with `scene`, `gfx`, `args`, `h` in
scope; `h.measure`, `h.gpu` (whole-frame GPU timer queries), `h.passes` (per post pass), `h.cpu` (per section of the frame), `h.info`), so an A/B is several measurements in ONE page load
(same GPU clocks, same machine load) instead of two benchmark runs a minute apart. `tf-qa.mjs` takes identical-camera shots at several hours and in the rain for before / after proofs.
Both take the bench lock like `bench.mjs`; to run several jobs under one lock hold, take `lock.mjs` once and give each job its own `--port` (a Chrome that is still closing holds the previous one).

`lock.mjs` is a machine-wide mutex: every run takes it, so two benchmarks never share the GPU. `cdp.mjs` is the small DevTools client the scripts use
(it also launches Chrome from `CHROME_PATH` or the usual install folders, and only ever kills the Chrome it started).

## Autowala actors (customers, the player's auto)
`aw-actors.mjs` counts the draw calls of the people and the player's auto, split into camera pass (`v`) and shadow pass (`s`) per scene object, and
holds the quality tier from the very first frame (the renderer's frame-time sampler otherwise drops a busy machine to `low`, which has no shadow pass):

```powershell
node scripts/perf/aw-actors.mjs --base http://127.0.0.1:5724 --port 9771 --cmd suite --compact --out suite.json   # customers + auto default / customised / canopy + frame time
node scripts/perf/aw-actors.mjs --base http://127.0.0.1:5724 --port 9771 --cmd shots --dir shots --label before   # fixed-look customers, auto finishes, workshop
node scripts/perf/aw-actors.mjs --soft --no-lock --w 960 --h 540 --dpr 1 --cmd actors --near cam ...             # draw calls are the same on SwiftShader: no GPU lock needed
```

## Autowala GPU side (aw-probe.mjs)
`aw-probe.mjs` starts Autowala like `bench.mjs` (and takes the same lock) but holds the tier (`gfx.autoTier = false`; `--keep-sampler` for the game's own behaviour) and has one command per question:

```powershell
node scripts/perf/aw-probe.mjs --base http://127.0.0.1:5720 --port 9760 --tier medium --cmd suite --poi charminar --hour 19 --profile --compact   # bench + draws + gpu + tour in one lock hold
node scripts/perf/aw-probe.mjs --base ... --cmd bench     # frame times, long tasks, gfx.cost, CPU profile, screenshot (--shot)
node scripts/perf/aw-probe.mjs --base ... --cmd gpu       # GPU ms per pass from timer queries: frame / scene (incl. shadow) / shadow / post
node scripts/perf/aw-probe.mjs --base ... --cmd draws     # draw calls and triangles per scene object, camera vs shadow pass, material / program switches
node scripts/perf/aw-probe.mjs --base ... --cmd glcalls   # GL calls per frame by kind (where the CPU of gfx.render goes)
node scripts/perf/aw-probe.mjs --base ... --cmd programs  # every shader program: users, light counts, decoded flags (--full for JSON)
node scripts/perf/aw-probe.mjs --base ... --cmd tour      # teleports to every landmark at several hours / in rain: frames > 50 ms, new programs / textures
node scripts/perf/aw-probe.mjs --base ... --cmd exp       # one-page matrix: scale 0.5, shadows off / 1024, no bloom / FXAA, MSAA, lights 0 / 2, no traffic
node scripts/perf/aw-probe.mjs --base ... --cmd shots --label before --dir out   # fixed cameras (day / dusk / night / rain), HUD hidden
node scripts/perf/aw-probe.mjs --base ... --cmd boot      # long tasks and slow frames right after the game starts
```
`--tune '{\"medium\":{\"chunk\":1024}}'` overrides tier settings before the page loads (`tier()` in render/renderer.js); `--scale`, `--lights` set `gfx.setScale` / the lamp light count; `--poi --hour --weather` pin the player and the clock.
Draw-call counts do not depend on the GPU: `--soft --no-lock` (SwiftShader) gives exact `draws` / `glcalls` / `programs` and screenshots without queueing for the GPU. Frame times only mean something on the real GPU, and on a machine other people are using they wobble by +-30%: compare back to back.

## Several runs in one lock hold, and interleaved A/B (aw-int)
The bench lock is a queue shared by every stream: six separate `bench.mjs` runs can wait an hour, the same six in one hold take five minutes. `matrix.mjs` takes the lock once and runs any of the scripts above (they all take `--no-lock`) one after another; keep a hold under ~8 minutes (the lock is treated as abandoned after 10):

```powershell
node scripts/perf/matrix.mjs --script bench.mjs --common "--game autowala" --runs "--base http://127.0.0.1:5861 --label before | --base http://127.0.0.1:5863 --label after | --base http://127.0.0.1:5863 --tier low --label after-low"
```

The machine's speed drifts by 20-40 % over a minute, so two settings are only comparable when measured round-robin in the same page. `aw-ab.mjs` does that for one build: every variant is a snippet of JS run in the game page, applied for a few seconds per round, several rounds, and the median per variant is printed with the frame time, the CPU time of `gfx.render` and the GPU time of the frame (the game's own timer query):

```powershell
node scripts/perf/aw-ab.mjs --base http://127.0.0.1:5863 --port 9912 --tier medium --poi charminar --hour 19.2 --rounds 4 --variants "base|scale.7=gfx.setScale(0.7)|bloom0|shadow50|noshadow|lights0"
```
Presets (see `PRESETS` in the script): `base`, `scale.8/.6/.5`, `bloom0/bloom2`, `shadow50/shadow100/shadow1024/noshadow`, `lights0/1/2`, `notraffic`, `timeroff`. `--soft --no-lock` checks the harness on SwiftShader (the numbers then mean nothing).

`bench.mjs` / `aw-hitch.mjs` print the shared governor's state for Autowala (tier and scale at the end, its decisions, the calibration's units and per-tier estimates when it ran, and the game's own hitch counter `perf.report().hitches`: frames over 33 / 50 / 100 ms since 3 s after START).

## "No program is compiled in play" and picture A/B (aw-final)
`aw-warm.mjs` runs a fixed life cycle in ONE page (noon, a dusk sweep, night, dawn, a second dusk, rain by day and night, the workshop by day / night / rain, optionally a teleport tour) and lists every shader program built after the loading bar: phase, pass (shadow / camera), what it is, the object that triggered it (`--triggers`), the length of the frame that built it. `--strict` exits 1 when any was built. `--soft --no-lock` gives the same list on SwiftShader (give the game's background warm-up time: `--warm 20`).

```powershell
node scripts/perf/aw-warm.mjs --base http://127.0.0.1:5881 --port 9961 --soft --no-lock --warm 20 --triggers --strict
```

`aw-shots.mjs` takes fixed-camera pictures (HUD hidden, `--pause` stops the city so a diff is the variant and not traffic) of several VARIANTS of the same page and diffs them against the first (mean absolute error, share of pixels over 2 / 8 / 24 levels, the worst pixel; `--diffs` writes an amplified diff PNG you can look at). `--list` prints the scenes (day / sunset / dusk / night / rain, the garage showroom from fixed cameras). `--compose "a.jpg|b.jpg" --out pair.jpg` puts two pictures side by side (q72). Two builds are compared by running it once per build with a `--label`.

```powershell
node scripts/perf/aw-shots.mjs --base http://127.0.0.1:5881 --port 9965 --soft --no-lock --pause --diffs --scenes charminar-day,night-paradise --variants "base|nobloom=window.__autowala.gfx.post.setLevels(0)" --reset "window.__autowala.gfx.post.setLevels(4)"
```
`aw-ab.mjs` presets added: `bloom3`, `bloomon` (force the bloom back on by day), `shadow33`.
`aw-probe.mjs --cmd boot --menu-wait 2` lingers 2 s on the start screen before pressing START (a player does; the game's background work gets that time): the first seconds of play are sensitive to it. `--cmd boot` prints the frames over 40 ms among the first 400 after START; compare builds interleaved (`matrix.mjs`) and sum them.


## Touch layouts and the Autowala HUD cost (ui-touch)
`ui-touch.mjs` measures the HUD of either game on touch tablets / phones: every visible HUD box by `getBoundingClientRect`, the pairs that overlap, boxes off-screen, clipped text (Tiffin), and a screenshot per size. Software GL by default (layout only):

```powershell
node scripts/perf/ui-touch.mjs --game autowala --worst [--fare] --base http://127.0.0.1:5871 --port 9940 --sizes 842x618,1024x768,1366x1024 --shots docs/perf/ui-touch --name aw
node scripts/perf/ui-touch.mjs --game tiffin   --worst --level 5 --base http://127.0.0.1:5871 --port 9943 --sizes 842x618,1024x768   # no --level: the tutorial with its coach card
```
`aw-hud.mjs` is the HUD A/B for Autowala on the real GPU (takes the bench lock): the car keeps changing speed, and variants run round-robin in ONE page session: `hud`, `nohud` (everything over the canvas hidden), `frozen` (HUD visible but no snapshots reach it), `name=<css selector>` (that part hidden), `name~<css rules>` (extra CSS). Per variant: frame time (mean / p50 / p95 / p99, frames over 33 / 50 ms), long animation frames, and main-thread ms per second from `Performance.getMetrics` (task, script, layout, style recalc and their counts), plus the CPU of the GPU process and the renderer (`SystemInfo.getProcessInfo`). `--cmd profile` is a V8 profile per script file with the HUD on / hidden.
```powershell
node scripts/perf/aw-hud.mjs --base http://127.0.0.1:5871 --port 9944 --tier low --cmd ab --rounds 5 --seconds 5 --variants "hud|frozen|nohud"
```

## Tiffin Centre programs, draws and hitches (tf-prog2)
All of these are `tf-probe.mjs --js <file>` bodies unless noted (they run inside the live page: `scene`, `gfx`, `args`, `h` in scope; `--level 1` plays a practice shift):
`tf-draws.probe.js` (draw calls of a frame with customers, per customer), `tf-who.probe.js` (EVERY drawn object and its material, from an `onBeforeRender` counter: what the draw calls are), `tf-hitch.probe.js` (a minute of play at a fixed render scale: every frame over 33 ms with its cause: a new program, geometry, texture or customer; long tasks; programs created after the reveal), `tf-events.probe.js` (forces rain / power cut / cricket / festival / inspector on, one after the other: frames, programs, geometries per event), `tf-cpu.probe.js` (main-thread ms per section + GPU median at a fixed scale), `tf-nodes.probe.js`, `tf-dead.probe.js`, `tf-progsize.probe.js` (programs by fragment-shader size and owner).
`tf-census.mjs --strict` exits 1 when any shader program is created after the reveal (`scene.debug.reveal` is the game's own counter). `tf-people-qa.mjs` photographs the same people unpacked and packed (needs a Vite dev server as `--base`); `tf-build-times.mjs` times every stage of a customer build in the browser (dev server too).

## The 30 fps floor (perf-floor, `lowspec.mjs`)
`lowspec.mjs` is the pass / fail harness of the owner's hard requirement (docs/people/PLAN.md, "HARD REQUIREMENT"; report: docs/people/perf-floor.md). It plays a BUSY
shift (every practice level unlocked through the v0 progress format, level 9 at Rush hour pace, the engine's bot playing, the next arrival pulled forward
whenever a counter spot is free, rain forced on) on four machines and times the game's RENDERED frames (gfx.render is wrapped: a capped or held frame is not a
1 ms rAF tick) from 10 s after the reveal for 60 s. Pass = mean >= 30 fps, p95 <= 33.3 ms, no frame over 100 ms.

| machine | what | how |
|---|---|---|
| A | the real GPU (the dev laptop's integrated AMD Radeon), 1536x864 @ 1.25 | GPU flags |
| B | A + the page's CPU 4x slower (an old dual-core laptop) | `Emulation.setCPUThrottlingRate` 4 |
| C | SwiftShader 1366x768 @ 1 + CPU 2x (the weakest GPUs) | `--soft` flags |
| D | the real GPU at 2560x1440 @ 1 (pixel bound) | GPU flags |

```powershell
node scripts/perf/lowspec.mjs --game tiffin --base http://127.0.0.1:5815 --machine A,B,C,D --label after --out docs/people/perf-floor/lowspec.jsonl
node scripts/perf/lowspec.mjs --game autowala --base http://127.0.0.1:5815 --machine all --label aw          # rain, 19:00, full throttle from the Charminar
node scripts/perf/lowspec.mjs --game tiffin --machine B --tier min --ab variants.json --rounds 3 --leg 5        # interleaved A/B in one busy page
node scripts/perf/lowspec.mjs --game tiffin --machine A --tier min --pics docs/people/perf-floor --hours 13,19.5 --scales 1,0.5 --no-rain
```
Options: `--tier` (a fixed tier through the Graphics pref; default Auto), `--cap 30|60` (the player's frame cap), `--level`, `--pace`, `--no-rain`, `--no-bot`,
`--settle` / `--seconds`, `--profile` (V8 CPU profile in the window), `--ab file.json` (each variant `{ name, on, off }` of page JS; per leg the frame stats and
the main thread's ms per second by kind: task, script, style, layout), `--pics dir`, `--shot dir`, `--nohud` (what-if: the HUD hidden), `--showfps`,
`--inject file.js` (page JS run right after the recorder; `tf-floor-hitch.probe.js` is the long-frame attributor, see below), `--trace` (a filtered Chrome trace
merged into each long frame; `--trace-out f.json` keeps it). The bench
lock is taken per machine (a run is 2 to 5 minutes; C loads for ~100 s); `--hold` takes it once for all the machines asked for (A,B,D fit in one 8 minute
hold). Ports: vite preview 5815, Chrome debug 9815-9818 (two alternate per invocation). `lowspec-table.mjs file.jsonl [label ...]` prints the markdown table.

### Why a frame was long (floor-hitch, docs/people/floor-hitch.md)
```powershell
node scripts/perf/lowspec.mjs --game tiffin --base http://127.0.0.1:5881 --machine A,B --hold --port 9881 --label x --inject scripts/perf/tf-floor-hitch.probe.js [--trace] --out runs.jsonl
node scripts/perf/lowspec-hitch.mjs runs.jsonl x A [--over 50] [--list 100]     # the frames over 50 ms grouped by cause; every frame over 100 ms with its anatomy
```
The attributor records every rendered frame without allocating: the render before it, the gap after it (other tasks: the HUD's frame bus, React, style,
timers, GC), the update sections (`scene.debug.profile`) and the parts of `sync.update` (`sync.profile`), GL uploads / links / blocking calls, `renderer.info`
deltas, the tier and scale, customers, the tick, LoAF scripts (map their `file:position` with a `vite build --sourcemap` copy of the same code), long tasks,
storage writes, speech, audio decodes, `scene.setState` / `session.dispatch` calls; every program created after the reveal is named with the objects drawing
with it. Probes for one question each (`tf-probe.mjs --js`): `tf-scale-step.probe.js` (what one render-scale step costs), `tf-scale-cost.probe.js` (steady
frame / GPU ms per fixed scale), `tf-upscale-check.probe.js` (the direct tiers' upscale path: GL errors, sizes, `--shot`), `tf-spawn.probe.js` (a real
customer's spawn / first update / dispose).
