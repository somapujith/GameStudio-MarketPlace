# gov-fix: the frame-rate governor's defects, fixed before Tiffin Centre's big update

Branch `people/gov-fix` (cut from `people/integration` `017b3dc`). An independent review of the new 30 fps floor governor (perf-floor) found defects that
would have made it act against the owner's hard requirement ("never below 30 fps on any PC", docs/people/PLAN.md): healthy machines dropped tiers COLD
(a held picture each time) and banned them for 7 days, a capped frame rate sank the resolution, a slow CPU started blurry every session, a promotion for
the next session was lost. This stream verified each finding by reading and by simulation, fixed it, and tested it closed-loop on simulated display timing
and on the real GPU with vsync on.

## 1. Findings

| # | finding | verdict | commit |
|---|---|---|---|
| 1 | HIGH: a frame cap at the floor rate (Settings 30, battery / data-saver hints) on 48 / 50 / 72 / 75 / 100 Hz displays breaches by itself | **fixed** | `73d3337` (+ test `0645c68`) |
| 2 | HIGH: uncapped on a 60 Hz vsync display, two-interval frames (33.33 ms read 33.4; 33.37 on 59.94 Hz) count as under 30 fps | **fixed** | `73d3337` |
| 3 | MEDIUM-HIGH: a slow CPU-probe reading starts `min` at scale 0.5 every session, never climbs, never remembered | **fixed** | `d44e7a9`, `47f9288` (index.js) |
| 5 | MEDIUM: the "next session starts higher" promotion is overwritten by a later stable report | **fixed** | `6496bcd` |
| 6 | MEDIUM-LOW: the v2 memory key drops every remembered tier; a Lite player silently loses the 30 cap | **fixed** | `2a0d094`, `0102a62` (index.js) |
| 8 | LOW: the `futileM * 1.3` rule reaches Autowala (floorFps 0) | **fixed** (gated) | `a530498` |
| 9 | LOW (latent): calibration ranks `min` after `high` | **fixed** | `ce915d3` |
| 10 | LOW: `discontinuity()` opens no hold, three long frames after a tab resume = slideshow + ban | **fixed** | `f02c283` |
| 11 | LOW: an aborted load leaves the DISPLAY_EVENT / MEMORY_EVENT listeners and the fps label behind | **fixed** | `ff6a097` |
| new | found by the vsync real-browser check: a floor breach in the first seconds after the reveal (the load's own last work) banned the START tier for 7 days | **fixed** | `6099951` |
| new | found by the vsync real-browser check: two hitches among the ~15 frames of a slow-frame record restarted by a scale step read as "13 % over" and dropped a 59 fps tier cold | **fixed** | `e561152` |
| new | found while testing finding 2: the 60 fps target's own tier step (`tierDownRatio`, Tiffin) judged ONE 400 ms window, which on a vsync display reads 1.0-1.8 for a 45 fps machine | **fixed** | `73d3337` |

(Findings 4 and 7 were not in this stream's brief.) Docs: `docs/GFX_ENGINE.md` sections 3, 6.3, 7 (`0eb2ec6`, `b5b8def`, part of `6099951`).

### 1. A frame cap at the floor rate (HIGH) — fixed

Verified: `loop.js` can only draw on vsync edges; at 75 Hz a 30 cap alternates 40 / 26.7 ms (mean 33.3), and the floor allowed 1.12 x 33.3 = 37.3 ms, so
half the frames were "over" in every window. The old code, driven through the real loop on a simulated 75 Hz display with a healthy machine (10-19.5 ms of
work), marked medium, low and lite failed (3 forced cold drops, 3 seven-day bans) within a minute; the same at 48, 50 and 100 Hz; a player-LOCKED medium sank
to its scale floor 0.6 with ~128 breaches a minute.

Fix, in three parts:
* **The loop paces on whole refresh intervals** (`loop.js paceFor`). The loop now measures the refresh interval from EVERY rAF tick (also the ones the cap
  skips: the governor only sees rendered frames), with `vsyncHzFrom` (the shortest cluster of tick intervals, averaged and snapped; a known rate is kept
  while the ticks carry no information, e.g. every tick renders). When the governor protects a floor (`governor.floorMs > 0`) and the alternating pace would
  put frames over it, the cap is paced at k intervals, k = the most that fit the cap's interval: **the rate is at least the cap** (75 Hz: every 2nd vsync,
  37.5 fps, every frame 26.7 ms; 50 Hz: every vsync; 100 Hz: every 3rd, 33.3 fps; 144 Hz: every 4th, 36 fps). Why not the largest rate under the cap (75 Hz:
  25 fps)? That is under the floor on every such display; the floor is the owner's hard requirement, the cap's exact rate is a battery preference. A 60 cap
  keeps the exact average (its longer frames are two intervals of a >= 60 Hz display, never under 30 fps), and without a floor (Autowala) nothing changes.
* **The governor judges capped frames on the display's timing**: the loop passes the interval (`gov.vsync(ms)`, through Tiffin's feed); under a cap at the
  floor rate with no interval known (the loop could not pace) only the mean is judged (a 400 ms window within 6 %, the ~2 s mean within 0.5 %). The 1.12 slack
  is gone: the floor is 1000/30, or the cap's own interval when a cap below 30 is in force.
* **No tier is marked failed in tier memory while a cap at or under the floor rate is in force** (`onTierFailed(..., { floor: true })` is not called; the
  session still never re-enters the tier it left, so there is no ping-pong).

### 2. Two-interval frames on a vsync display (HIGH) — fixed

Verified: `overFloor` counted `v > floorMs` with no tolerance, and the mean rule fired at 0.97 x the interval. The old code on a simulated 60 Hz and 59.94 Hz
display with a healthy 40-55 fps machine (a third of the frames miss one edge) dropped medium cold and banned it within the minute. The perf-floor tests ran
`vsync: false` and the real-GPU harness disables vsync (`cdp.mjs`), so nothing saw it.

Fix: a frame is over the floor only beyond `floorMs + floorTolMs`: at least 1 ms (rAF timestamp jitter), at most a quarter refresh interval, and never past
the middle of the gap to the first whole-interval frame that really is under 30 fps. Justification against the alternatives: `max(0.25 x R, 1 ms)` alone is
4.2 ms at 60 Hz (right: 33.33 is AT the floor, 50 is under) but 1.7 ms at 144 Hz, which hides five intervals (34.7 ms = 28.8 fps, a real miss); x1.05 hides
the same 144 Hz frame. Resulting lines: 60 Hz 37.5 ms, 75 Hz 36.7, 100 Hz 35.8, 120 Hz 35.4, 144 Hz 34.3, unknown 34.3. The mean breaches beyond 1.005 x
the interval (`m > floorMs` with room for a 59.94 Hz panel's 33.37 ms, which is 29.97 fps). The interval comes from the loop's measurement, else the
governor's own refresh detection (not under a cap).

Found while testing it: the 60 fps target's own tier step (`tierDownRatio` 1.6, Tiffin only) judged ONE 400 ms window, and one window of a 45 fps machine on
60 Hz reads anything from 1.0 to 1.8: it dropped medium -> low cold (no floor involved, but the same held picture). It now needs the ratio in two windows in
a row (`tierDownRatio` 0, Autowala, is unaffected).

### 3. A slow CPU starts blurry every session (MEDIUM-HIGH) — fixed

Verified: with `cpuFactor >= 2` no tier passes `floorCheck` (min's busy main thread is 20 ms x 2 = 40 ms), so `recommendStart` fell back to `min` at
`SCALE_MIN.min` 0.5. The frame is the main thread's: the scale never paid, the governor never saw headroom to climb, `onStable` (ratio <= 1.1) never fired,
nothing was remembered, and the next session probed and started blurry again.

Fix:
* `recommendStart`: when nothing holds the floor, `min` starts at the highest scale whose GPU side stays under the CPU side (or under the floor): a 2 / 3 / 4x
  slower CPU starts **min at 1**; slow pixels alone (software GL) keep the reduced scale as before; both slow: only as low as the pixels stop mattering.
* Governor (floor on only): a frame the main thread fills (85 %, or all of it but one refresh interval: a 40 ms main thread is a 50 ms frame on 60 Hz) with no
  tier step to take for it gets its resolution back rung by rung (**sharpen**), each rung verified by the next window and undone (with a pause) if it cost
  frame time. Simulated: min@0.5 CPU-bound climbs to 1 in ~14 s.
* Governor (floor on only): a rung held `stableSaveMs` with nothing left to change is reported through `onStable` even over budget (`settled: true`): the
  CPU-bound session is remembered and the next one starts there without a probe.
* `index.js` (one line, its own commit): no CPU probe while `document.hidden` (a background tab's main thread is deprioritised and reads slow).

### 5. The promotion is lost (MEDIUM) — fixed

Verified: `setScaleIndex` resets `stableSaved` but not `headroomFired`, so after `onHeadroom` wrote the better tier, a 60 fps scale dip and its way back
re-armed `onStable`, which wrote the lower tier over it 30 s later; `onHeadroom` never fired again on that rung.
Fix: `onStable` carries `info.promotion` (the rung above reported on this tier) and `createAdaptiveQuality` does not write memory below it. A floor breach on
the tier cancels the promotion (the tier above would not hold 30 fps either) and re-arms `onStable` so the current tier is written back; a tier change clears
it as before. In-play tier ups across program families stay refused (perf-floor's design: a cold switch holds the picture for seconds); the promotion is the
way a fast PC climbs, and now it sticks.

### 6. Migrations (MEDIUM-LOW) — fixed

* Tier memory: `migrateTierMemory` (gfx `tierMemory.js`, generic) copies the v1 entries whose tier kept its meaning (low / medium / high, with their failure
  marks) into the v2 key once, while v2 does not exist; a lite entry is decided afresh; v1 stays (an older build still reads it). `quality.js
  migrateGfxMemory` wraps it; `index.js` calls it before the first read (its own commit). A returning player keeps their tier, and a browser without timer
  queries no longer falls to `UNPROVED_START_CAP` needlessly.
* The Lite cap: `getFpsCapPref` gives a player whose stored Graphics choice is Lite and who has no frame cap yet the 30 cap, once (a marker key
  `jalebi.tiffin.fpscap.lite.v1`: Unlimited chosen later sticks, a Lite picked later adds nothing, an existing cap is never touched).

### 8. The futile pause reaches Autowala (LOW) — fixed

Gated on `floorFps > 0`. Not shown strictly better for Autowala (no measurement), so its behaviour is exactly the pre-floor one again: `governor.test.js` has
its original locked-tier expectation back (a steady severe load still ends the pause there); the no-pumping case runs under `floorFps: 30`.

### 9. Calibration ranks `min` after `high` (LOW) — fixed

`tierList` ranks `min, lite, low, medium, high` (ids outside the engine's ladder after, as before); the GPU-class cap uses the same rank. A keyed table with
`min` anywhere now recommends `high` on a fast GPU (before: `min`).

### 10. A tab resume / resize triggers the slideshow rule (LOW) — fixed

The external `discontinuity(ms)` (the loop on a tab shown again or a resize, index.js on a canvas re-allocation) opens a hold of its length and restarts the
slideshow count; a long frame that BEGAN inside a hold never counts. `frame()`'s own skip of a single long frame opens no hold (a real slideshow is still
seen). Test: three 300 ms frames after `discontinuity(500)` change nothing; a slideshow that goes on past the hold still goes to min.

### 11. An aborted load leaves listeners behind (LOW) — fixed

`undo` now removes the DISPLAY_EVENT listener, the MEMORY_EVENT listeners (window and document) and their timer, the fps label, the device-hint watcher and the
loop's visibility listener, each pushed right where it is added. Not fixed (outside this stream's lines): the `document.fonts` `loadingdone` listener of the
same build is also not in `undo` (it calls `stall.redrawText()` on a disposed stall after an aborted load).

## 2. Tests

All in `src/platform/gfx/*.test.js` and `src/games/tiffin-centre/scene/*.test.js`; each new test was run against the code before its fix and failed there.

* `governor.vsync.test.js` (new, 41 tests): the REAL loop and governor on a simulated display (rAF on vsync edges, +-0.4 ms timestamp jitter, a frame not
  done by the next edge presented on the one after), the governor's decisions setting the next frame's cost. At 50 / 59.94 / 60 / 75 / 100 / 120 / 144 Hz,
  capped at 30 and uncapped: a healthy 40-55 fps machine keeps its tier, no breach, nothing marked failed (60 s); a machine truly under 30 fps (42 ms of main
  thread on medium) takes a tier step within 3 s and then holds >= 30 fps, with no tier-memory failure under the cap. `paceFor` / pacing tables, a 75 Hz 30 cap
  at 26.7 ms, a locked medium under the cap at 48 / 50 / 75 / 100 Hz keeps full resolution, the over-the-floor line per refresh rate, a 59.94 Hz panel;
  which floor failures reach tier memory (a lasting breach at 20 s is written; the same under the 30 cap, or one at the start, is not).
* `governor.floor.test.js`: tab resume (finding 10), the promotion through a dip and its cancellation (5), sharpen + settled + no pumping + pixel-bound + floorFps 0
  (3), two hitches in a fresh record are not a breach while a spiky second is; the cap test now pins `floorMs` = 33.3 under a 30 cap and the cap's interval
  under a 24 cap; the no-pumping floor tests end sharp / allow the 60 fps target's two tries in the first 3 s and pin nothing after 5 s.
* `governor.test.js`: the original locked-tier expectation for floorFps 0 (8).
* `loop.test.js`: `vsyncHzFrom` at 48-240 Hz with jitter, a capped tick pattern, no answer without a cluster; a 30 cap at 75 Hz paced at 26.7 ms with a floor
  governor and the old alternating pace without one; a 60 cap keeps its average.
* `adaptive.test.js`: the promoted tier survives a dip and a stable spell of the lower tier in tier memory (5).
* `calibrate.test.js`: min ranked first (9). `tierMemory.test.js`: the migration (6). `capabilities.test.js`: the Lite cap migration (6).
  `quality.test.js`: a slow CPU starts min at 1, both-slow and software GL scales (3); the v1 -> v2 wrapper (6). `adapt.test.js`: the feed passes `vsync` /
  `floorMs` (1). `index.undo.test.js` (new, source level: the build needs WebGL): every window / document listener of the build has its removal in `undo` (11).
* Autowala's tests are unchanged and green.
* Full suite (`$env:CI=1; npx vitest run`, PowerShell) on the final commit: **512 files, 8618 tests passed, 1 skipped** (Autowala's included, unchanged).

## 3. Real browser, vsync ON

`node scripts/perf/vsync-floor.mjs` (new; README in its header): lowspec.mjs's busy shift (level 9 Sunset Rush, Rush hour pace, the engine's bot, the queue
kept full, rain forced on, a fresh profile, Auto graphics, machine A: the laptop's real iGPU at 1536x864 @ 1.25) WITHOUT `--disable-gpu-vsync
--disable-frame-rate-limit`, so frame times are quantised as a player sees them. A production build of this branch (`vite preview`, port 5895, Chrome debug
9895) and, for before / after pairs, a build of `017b3dc` (port 5896) interleaved in the same lock hold. Every run took the machine-wide bench lock; the
laptop was shared with three or four other streams' benchmarks and builds the whole time (the queue for the lock was up to 20 minutes), so absolute
fps swing between runs (A ran at 68 fps in one uncapped run and 40 in the next); read the governor's decisions and the pairs, not the fps.

Two lessons first:
* **Headless Chrome follows the panel** (144 Hz on this laptop: rAF every 6.94 ms), and `--frame-throttle-fps=60` does not change rAF. "60 Hz" was therefore
  EMULATED in the page (`--hz 60`): rAF callbacks are held to virtual vsync edges and get the edge (+-0.4 ms) as their timestamp, which reproduces Chrome's own
  behaviour of stamping a late frame with the vsync it belongs to (a 20 ms frame reads 16.7 / 33.3 ms alternately: exactly the mix of finding 2). The GPU still
  presents on the real 144 Hz panel. 75 Hz the same way; 144 Hz is the real panel.
* The harness's PASS needs p95 <= 33.4 ms: a 30 fps cap with +-0.4 ms timestamp jitter has a p95 of 33.9 ms by construction, so "FAIL" on the capped 60 Hz rows
  is that artefact, not slow frames (max 34.1 ms in the last one).

| run | Hz | cap | fps | p50 | p95 | max ms | >37.5 ms | >100 ms | start -> end | floor breaches | forced tier drops | loop pace | failed in memory | verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hz75-before | 75 (emulated) | 30 | 30 | 27.42 | 40.46 | 53.8 | 673 | 0 | low@1 -> min@0.5 | **88** | low->lite @8.1 s; lite->min @16.7 s | (none) | **low, lite** | FAIL |
| hz75-after | 75 (emulated) | 30 | 37.4 | 26.68 | 27.21 | 40.7 | 12 | 0 | low@1 -> low@1 | 1 | - | 2 (every 2nd vsync) | - | PASS |
| hz60-before | 60 (emulated) | none | 56.9 | 16.69 | 17.38 | 116.6 | 18 | 1 | lite@1 -> min@0.6 | 6 | lite->min @48.1 s (window mean 25 ms = 40 fps) | - | **lite** | FAIL (1 frame > 100) |
| hz60-after | 60 (emulated) | none | 58.8 | 16.68 | 17.26 | 116.8 | 5 | 1 | low@1 -> lite@1 | 2 | low->lite @6.6 s (the start, see below) | 0 | low | FAIL (1 frame > 100) |
| hz60-after2 | 60 (emulated) | none | 59.1 | 16.68 | 17.25 | 100 | 3 | 0 | low@1 -> lite@1 | 1 | low->lite @31.3 s (two hitches, see below) | 0 | low | PASS |
| hz60-before | 60 (emulated) | 30 | 30 | 33.34 | 33.88 | 50.2 | 4 | 0 | low@1 -> low@1 | 1 | - | - | - | (p95 artefact) |
| hz60-after | 60 (emulated) | 30 | 30 | 33.35 | 33.88 | 50.1 | 2 | 0 | low@1 -> low@1 | 3 | - | 2 | - | (p95 artefact) |
| hz60-after2 | 60 (emulated) | 30 | 30 | 33.34 | 33.87 | 34.1 | 0 | 0 | lite@1 -> lite@1 | 2 (first 10 s) | - | 2 | - | (p95 artefact) |
| after-vsync | 144 (panel) | none | 68.3 | 12.3 | 31.9 | 98.1 | 104 | 0 | low@1 -> min@0.95 | 50 | low->min @5.7 s (the start) | 0 | low | PASS |
| after-vsync | 144 (panel) | 30 | 35.3 | 27.8 | 31.3 | 175.9 | 42 | 1 | low@1 -> lite@1 | 10 | low->lite @51.6 s (real misses) | 4 (every 4th vsync) | - | FAIL (1 frame > 100: the cold switch) |
| hz144-after2 | 144 (panel) | none | 39.5 | 20.9 | 48.6 | 166.7 | 220 | 4 | low@1 -> min@0.6 | 66 | low->lite @11.6 s; lite->min @15.1 s | 0 | lite | FAIL (a busy machine) |
| **final build** (`e561152`: everything above) | | | | | | | | | | | | | | |
| hz60-after3a | 60 (emulated) | none | 59.3 | 16.68 | 17.24 | 66.4 | 3 | 0 | low@1 -> low@1 | **0** | - | 0 | - | PASS |
| hz60-after3b | 60 (emulated) | none | 59.9 | 16.68 | 17.22 | 33.5 | 0 | 0 | low@1 -> low@1 | **0** | - | 0 | - | PASS |
| hz60-after3 | 60 (emulated) | 30 | 30 | 33.35 | 33.88 | 66.7 | 2 | 0 | low@1 -> low@1 | 3 | - | 2 | - | (p95 artefact) |
| hz75-after3 | 75 (emulated) | 30 | 37.5 | 26.67 | 27.21 | 40 | 1 | 0 | low@1 -> low@1 | **0** | - | 2 | - | PASS |
| hz144-after3 | 144 (panel) | none | 76.4 | 13.9 | 20.9 | 62.6 | 8 | 0 | low@1 -> low@1 | **0** | - | 0 | - | PASS |
| hz144-after3 | 144 (panel) | 30 | 35.6 | 27.8 | 27.9 | 69.2 | 18 | 0 | lite@1 -> min@1 | 3 | lite->min @54.1 s (a real 41.7 ms window; a warm switch, one program family) | 4 | - | PASS |

**Verdict on the final build**: Auto in the busy shift with vsync on, uncapped at 60 Hz (twice) and 144 Hz and with the 30 cap at 60, 75 and 144 Hz: no false
breach storm (0 breaches in four of the six runs, 3 in the other two), no forced tier drop except one real 41.7 ms window on the capped 144 Hz panel (lite ->
min, a warm switch), no tier written failed into tier memory, and every run except the p95 artefact passes the floor criterion.

What they show:
* **Finding 1 on a real browser (75 Hz, the 30 cap)**: before, the cap alternated 40 / 26.7 ms frames (p95 40.5 ms, 673 frames over 37.5 ms), the governor saw
  88 breaches, dropped low -> lite -> min at half resolution and banned low and lite for 7 days. After, the loop measured 13.33 ms, paced every 2nd vsync:
  37.4 fps, p95 27.2 ms, one breach, no tier change, nothing written. On the real 144 Hz panel the cap is paced every 4th vsync (27.8 ms, 36 fps).
* **Finding 2 on a real browser (60 Hz, uncapped)**: before, a 40-57 fps lite was dropped cold to min at 48 s from a window whose mean was 25 ms (40 fps)
  with two-interval frames counted as under 30 fps, and lite was banned. After, no breach once the start had settled in either 60 Hz run (2 and 1 breaches in
  the whole runs).
* Two more causes of forced drops showed up in the after-runs, both REAL frames but transient, and both were fixed in this stream after these runs:
  - **the start**: every uncapped after-run on the first build breached in the first 5-12 s after the reveal (23-33 fps windows: the load's last work, the
    first customers, the first rain; perf-floor's runs show the same) and the drop wrote the start tier failed for 7 days. `6099951`: a floor drop within
    `floorSettleMs` (12 s of frames) still happens but writes nothing for the next sessions.
  - **two hitches**: hz60-after2's drop at 31.3 s (a 59 fps run) came from two 50 ms frames among the ~15 frames the slow-frame record held right after a
    scale step (13 % "over"). `e561152`: the share needs >= 1 s of frames and three over.
* The remaining breaches on the real 144 Hz panel are real misses on a saturated laptop (frames of five or more 6.94 ms intervals, 12 % of them in the last
  run); the governor acted on them as designed. They are the main-thread cost perf-floor's report attributes to the HUD and the draw submission, not the
  governor.

## 4. Files touched

`src/platform/gfx/`: `governor.js`, `loop.js`, `adaptive.js`, `calibrate.js`, `tierMemory.js`, `index.js` (one export), tests `governor.vsync.test.js` (new),
`governor.floor.test.js`, `governor.test.js`, `loop.test.js`, `adaptive.test.js`, `calibrate.test.js`, `tierMemory.test.js`.
`src/games/tiffin-centre/scene/`: `quality.js` (`recommendStart`'s fallback, `GFX_GAME_KEY_V1`, `GFX_MIGRATE_TIERS`, `migrateGfxMemory`; the QUALITY rows
untouched), `capabilities.js` (the Lite cap migration), `adapt.js` (the feed's `vsync` / `floorMs`), `index.js` (three isolated commits: `47f9288` the hidden
probe, `0102a62` the migration call + its import, `ff6a097` the undo lines), tests `quality.test.js`, `capabilities.test.js`, `adapt.test.js`,
`index.undo.test.js` (new). `scripts/perf/vsync-floor.mjs` (new, `9e15e8a`). Docs: `docs/GFX_ENGINE.md` (sections 3, 6.3, 7), this report,
`docs/people/gov-fix/vsync.jsonl` (every real-browser run, one JSON line each: frames, histogram, governor history, tier memory).

Not touched: `cpuCeiling` (it already returns `min` for any factor >= 1.5; the defect was the scale, not the tier), `GOVERNOR_OPTIONS`, the QUALITY table,
the loop / batching / people lines of `index.js`.

## 5. Open issues (honest)

* **No real 60 / 75 Hz panel was available**: this laptop's panel is 144 Hz and headless Chrome follows it; 60 and 75 Hz were emulated in the page (rAF
  timestamps on virtual vsync edges). That reproduces what the main thread and the governor see; the GPU still presents at 144 Hz, so GPU back-pressure at a
  real 60 Hz is not exercised. The 144 Hz rows are the real panel.
* **Real breaches remain on a saturated laptop** (the hz144-after2 row: 12 % of the frames five or more 6.94 ms intervals long). They are main-thread cost
  (perf-floor's report: the DOM HUD and the draw submission), not the governor; it acted on them as designed. Machines B / C / D of the matrix were not re-run
  with vsync on (the bench lock was contended by three or four streams; each hold waited up to 20 minutes).
* **Sharpen reads the loop's `cpuMs`** (the render callback). Main-thread work in OTHER rAF callbacks (the HUD's frameBus) is not in it, so a HUD-bound frame
  may not look main-thread-bound and keep a lowered scale; the start fix (a slow CPU starts at 1) covers the case the review found.
* `floorSettleMs` is a fixed 12 s of frames. A machine that is genuinely too slow for its start tier still drops in those seconds (the floor is protected); only
  the 7-day ban is skipped, so it may retry that tier in a later session only if it showed headroom (a promotion), not by itself.
* The harness's p95 <= 33.4 ms cannot be met by a 30 fps cap with timestamp jitter (33.9 ms by construction); the capped 60 Hz rows read FAIL for that alone.
* `scene/index.js`'s `document.fonts` `loadingdone` listener is also not in `undo` (outside this stream's lines): after an aborted load it calls
  `stall.redrawText()` on a disposed stall.
* Not touched: `GOVERNOR_OPTIONS` (`loadHoldMs` 3 s; the start-up breach is handled by `floorSettleMs` in the governor instead), the QUALITY rows.
