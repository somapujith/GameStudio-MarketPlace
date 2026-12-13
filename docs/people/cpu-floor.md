# cpu-floor: Tiffin Centre's main thread on a slow CPU

Stream `cpu-floor`, branch `people/cpu-floor`. Owner requirement (PLAN.md "HARD REQUIREMENT"): never below 30 fps on any PC, even a low-spec laptop.
On a slow CPU the frame is limited by main-thread work, not the GPU. This stream owns the HUD (`ui/hud/**`), the audio (`audio/**`), the lighting /
sky / weather / effects / highlight / picking / tracker / ops-view files of `scene/`, and may optimise pure engine code in `shared/tiffin-centre/**`.

<!-- RESULTS -->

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
