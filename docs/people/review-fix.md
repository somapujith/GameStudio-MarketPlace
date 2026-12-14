# Review fixes before the Tiffin Centre people update goes live (stream `review-fix`, branch `people/review-fix`)

Cut from `people/integration` at `017b3dc`. Every finding of the three reviews was read in the code first; each fix is its own commit with its own
tests, and each new behavioural test was run against the old code to confirm it failed there. Full suite at the end: **514 files, 8596 passed, 1 skipped**
(`$env:CI=1; npx vitest run`). One earlier full run had a single failure in `worker/room.test.js` (a timing test: "a FULL decision timer ... never the 1.5 s pace").
It passed twice when run on its own and in the final full run. `worker/` is untouched on this branch, so it is load-related flakiness, not caused by this work.

## Findings

| # | severity | finding | status | commit | tests |
|---|---|---|---|---|---|
| 0 | CRITICAL | quitting after the street crowd is ready throws (double `BatchedMesh.dispose()`) -> full-screen crash screen, rest of the teardown skipped | **fixed** | `5dced4f` | `crowd.test.js` (a real crowd from the shipped GLBs reaches ready, disposes twice), `teardown.test.js` |
| 1 | HIGH | the real hands render untextured under the production CSP | **fixed** | `c1593ca` | `hands-real.test.js` (fetch refuses `blob:` like the browser); browser before/after |
| 2 | HIGH | the loading screen can wait forever for the people download; quit does not abort; late library never disposed | **fixed** | `b855357`, `87d9b14`, `f47da36`, `d3f3212` | `load-deadline.test.js`, `library.load.test.js`; browser stall / slow / quit |
| 3 | MEDIUM | busy wait in the customer build queue; failed avatar re-fetched | **fixed** | `9c9f899` | `sync.people.test.js`, `library.load.test.js` |
| 4 | MEDIUM-LOW | customers cannot be tapped while they walk in | **fixed** | `c4ff32d` | `sync.people.test.js` |
| 5 | LOW-MEDIUM | a leaving customer overlaps the next one at the same spot | **fixed** | `47190d1` | `sync.people.test.js` (0.02 / 0.04 m apart before, > 0.6 m now) |
| 6 | LOW | name-tag texture leak in `cook.js` | **fixed** | `dc7ef2c` | `actor.test.js` |
| 7, 8 | LOW | `?tcpeoplebase=` takes `//host/`; `?tccrowdbase=` any URL | **fixed** | `f779d37` | `manifest.test.js`, `crowd.test.js` |
| 9 | NOTE | street / crowd / traffic built once at the start tier, never rebuilt on a tier switch | **documented, left as is** | - | - |
| 10 | MEDIUM | the real hands' fingers bend more after every rebuild on the cached asset | **fixed** | `79c0a29` | `hands-real.test.js` |
| 11 | LOW | online prediction: a refusal clears every prediction; a refused move walks on for 3 s; move dedupe never reset | **fixed** | `fdaac67`, `3b91867` | `sync.predict.test.js`, `roomCore.predict.test.js`, `actionRunner.test.js` |

### 0. Quit after the crowd is ready: crash screen (CRITICAL)
`people/crowd.js` freed its placeholder `BatchedMesh` in `finish()` and again in `dispose()`. In three r187, `BatchedMesh.dispose()` sets its matrices texture
to null, so the second call threw `TypeError: Cannot read properties of null (reading 'dispose')`. The error went up through `street.dispose()` and
`scene.dispose()` into the React effect cleanup, which showed the full-screen ErrorBoundary and skipped the audio, the context release and the caches.
- (a) `crowd.js`: the placeholder is freed exactly once (`placeholderAlive`); `dispose()` is idempotent.
- (b) `TiffinGameImpl.jsx`: the effect cleanup catches a teardown error (logged), and the audio dispose and ref clearing run in `finally`. I chose catch +
  log over the suggested bare `try/finally` so that one bad dispose can never show the crash screen on Quit.
- (c) `scene/teardown.js` `disposeAll(steps)`: `scene.dispose()` runs every step even when one throws (each failure is `console.error`ed), so the renderer
  and `forceContextLoss()` always run.
- (d) tests: a real crowd built from the shipped GLBs (canvas and `createImageBitmap` stubbed) reaches `ready` and disposes twice without throwing; this
  failed with the exact TypeError before. A crowd disposed while loading; `disposeAll` keeps going after a throwing step.
- Same-pattern sweep: the street's two BatchedMeshes and the traffic are disposed once per `street.dispose()`, and that runs once (the scene's `disposed`
  guard; the build's undo list runs only when the build did not finish). `library.dispose()` empties its maps, `person` / `actor` / `cook` are guarded,
  and Texture / Material / Skeleton dispose are safe to call twice. The hands asset is never disposed (it is cached for the session). The crowd was the
  only double path.
- Browser (production build): playing until the crowd is ready and then quitting gives no exception, no crash screen, and a lost context. A build with only
  the OLD `crowd.js` swapped in still throws the TypeError in the browser, but the new teardown catches and logs it, with no crash screen and the context
  still lost (`logs/quit-ready.json`; the old-crowd output is quoted under "Browser checks").

### 1. Untextured real hands (HIGH)
`models/hands-real.js` used a stock `GLTFLoader().loadAsync()`. GLTFLoader decodes embedded WebP textures by fetching a `blob:` URL, which
`connect-src 'self' ...` refuses, and GLTFLoader swallows the error. The people library's CSP-safe plugin (`createImageBitmap(Blob)`) now lives in
`people/blob-images.js` (`library.js` imports and re-exports it), so the hands use it without pulling the people runtime into their chunk. The hands loader
registers it, fetches the bytes itself and uses `parseAsync`. The CSP was not loosened.
- Test: `preloadRealHands` over `hands.glb` with a fetch that rejects `blob:` (as the browser does): the colour and normal maps come from
  `createImageBitmap(Blob)`, and the only request is the GLB itself. It fails without the plugin.
- Browser, production build, production CSP set on the document through CDP (`fetch(blob:)` was confirmed refused): hands colour map 1024x336 and normal
  map 512x168, both `ImageBitmap`, on low and medium. The old loader under the same CSP gave `map: null, normalMap: null`, and the hands drew plain white
  ([`review-fix/hands-before-after.jpg`](review-fix/hands-before-after.jpg)).

### 2. The loading screen and the people download (HIGH)
- **Deadline**: `PEOPLE_DEADLINE_MS = 10 s` after the stall and the street are built (the `people` step), plus a bounded **grace** of up to 6 s while the
  download is at least 60 % in and still moving (bytes in the last 1.5 s, or all in and parsing): 16 s at most. Why: the download starts with the build,
  so on broadband it is in before the stall is (the normal runs waited only 0.2-0.3 s). A phone on 4G gets the lo set in 3-6 s. 10 s more after a
  5-15 s build is the most a player should look at "Calling the regulars...". A connection that cannot bring 3.3 MB in that time would also stutter
  through the rest of the session. The grace exists because a 4 Mbit/s run (150 ms latency, the crowd downloading alongside) had 73 % of the bytes in
  at 10 s. With the grace that run got its real people. A stalled request makes no progress and still gives up at 10 s.
- **Timeout -> procedural for the whole session**: the build gives up, the fetches are aborted, and a library that still arrives is disposed, never used
  (`scene/load-deadline.js` `startLoad` / `waitLoad`). The hands get the same deadline (at least 1.5 s from their wait). An aborted hands load caches
  nothing, so that session uses the procedural hands and the next one retries.
- **AbortController**: `loadPeople({ signal })` cuts every fetch (`lib.dispose()` cuts the lazy ones) and frees what it loaded when aborted.
  `preloadRealHands(url, { signal })` does the same. A browser check also showed the street crowd's stalled requests outliving a quit, so the crowd now
  aborts its downloads in `dispose()` (`f47da36`).
- **extra not blocking**: its bytes download alongside but never hold the promise. If they are in when the avatars are, they are parsed behind the screen
  as before. Otherwise they are parsed after the reveal, once `loadRest()` asks, one file per idle moment (`requestIdleCallback`). That parse is one long
  task per file on a slow CPU, but it only happens when the network was too slow to finish behind the screen.
- **Real progress**: `onProgress` is driven by bytes as the bodies stream in (core clips + preloaded avatars, monotone), shown as
  `0.72 + 0.06 x progress` on the loading bar.
- **`runAsync` honours abort while awaiting** (`settleOrAbort`, polled every 100 ms); the people wait itself yields 100 ms sleeps.
- **The context on a quit while loading**: the aborted build's undo freed every GPU resource but left the context until GC. `loseContextOnAbort()` now
  force-loses it on a real quit (`unmounting.current`), but not on a rebuild that reuses the canvas (`87d9b14`).
- Tests (fake timers / fake fetch over the shipped files): in time -> adopted with real progress; timeout -> null at the deadline, fetch aborted, late
  arrival disposed; a stalled request; a failure; abort -> nothing leaks; the grace (moving past 60 % -> arrives; stuck or below 60 % -> gives up at the
  deadline; trickling forever -> given up at deadline + grace); runAsync quits while awaiting a promise that never settles; extra stalled -> the library
  still resolves, dispose cuts it; extra parsed later only when asked; abort mid-download -> AbortError, every fetch cut; byte progress is monotone and
  reaches 1.

### 3. Busy wait in the build queue (MEDIUM)
`realSteps` never waits now. Whoever is on the GPU (the same age: `lib.spawn`'s fallback) plays the customer at once, and the wanted avatar is fetched in
the background for the next customer, never one whose file failed. `loadAvatar` rejects a failed id at once, with no new fetch. Tests, with the real sync
layer and the synthetic people library: a customer whose avatar is not ready is built within 3 frames, where the old code waited up to 4 s; a failed
avatar is never requested again (the old code requested it once per customer) and the customers behind it are built.

### 4. Tap while walking in (MEDIUM-LOW)
A real customer in phase `in` is a pick target once within 1.5 m of the spot the brain stands them on. The HUD decides from the engine state (`waiting`), so
a tap there serves or collects as usual. Test: not tappable beyond 1.6 m, tappable inside 1.4 m before standing still, and tappable standing.

### 5. One spot, one person (LOW-MEDIUM)
A real newcomer built while someone leaving the same spot is still within 0.6 m of it is held off the street until the leaver has stepped off (8 s at most),
then walks in from the other side. The real leaver exits toward the side newcomers normally come from, so this also keeps their paths apart. Held models
are disposed if that customer leaves first, or when the scene goes. No brain change. Test: angry and happy leavers replaced at once at the same spot. Both are
in the picture together, they never come within 0.6 m (old code: 0.02 / 0.04 m), and the newcomer waits, then takes the spot.

### 6. Name-tag leak (LOW)
`cook.js` dispose frees `tagMat.map`: `nameTagTexture` makes one texture per call, and the procedural avatar's `disposeObject` already frees it. Test: map and
material each disposed once, and a second dispose adds nothing.

### 7, 8. Asset base overrides (LOW)
`people/manifest.js` `assetBaseParam()`: in production only a same-origin absolute path (`/dir/`; not `//`, no scheme, no backslash, encoded forms included).
A dev build takes any URL, because `crowd-strip.mjs` points at another stream's dev server. Used for both `?tcpeoplebase` and `?tccrowdbase`. Test: the
crowd's real first request under a stubbed `location` with DEV off went to `//evil.example/...` before.

### 9. Street / crowd / traffic not rebuilt on a tier switch (NOTE, left as is)
The street, its VAT crowd and the traffic are built once at the start tier. A session that drops from medium to min keeps the medium crowd count, its VAT
memory and its vehicle count. Not trivial to change safely (a rebuild mid-shift is a long task and a VAT re-bake), so it is left for the FLOOR streams to
decide.

### 10. Hands' rest pose compounding (MEDIUM)
The rest pose (quaternion and position of every bone) is captured once per asset (`bone.userData.tcRest`) and restored at each `createRealHands`. The bug
was worse than reported: the arm segment lengths were also read from the posed bones, and after an out-of-reach wrist `l2` grew from 0.30 to 1.37, so the
next build's arm IK was wrong. Test: two more builds on the same cached asset after a fist and an out-of-reach pose pose exactly like the first.

### 11. Online prediction (LOW)
- (a) The server processes actions in order and broadcasts an accepted action's state before it handles the next message. The client handles states
  synchronously, while errors arrive later through a React effect. So when a refusal arrives, every earlier accepted action has already been confirmed by
  its echo, and the refused action is the **oldest** prediction still waiting. `createHandPredictor.refuse()` drops only that one and returns its token,
  and sync cancels the hands only when they are that prediction's. Remaining ambiguity: a refused action with no hands prediction (a serve) while a later
  predicted action is in flight drops the later one, which is what the old code did in that case too. Exact matching would need an action id in the
  server's error message (a worker change, out of scope).
- (b) A refusal while a walk is still waiting (the server does not have the cook there) and is older than any pending hands prediction clears
  `meE.predT`: the cook heads back on the next frame instead of after 3 s.
- (c) `roomCore` limiter `forgetMove()`: called on a server `at` that is not the last move sent (resign / reconnect / correction) and on every refusal.
  The runner's `lastMoveTo` is reset when the server's `at` changes to something else (`ui/hud/actionRunner.js`, a 2-line change in its own commit,
  `3b91867`).
- Tests: refusing the older of two taps keeps the newer one's hands playing, and its echo does not replay them; a refused walk goes back on the next
  frame; a walk is not taken for the refused action when an older hands prediction waits; the session and the runner send a walk again after `at` was
  cleared or the walk was refused, and still drop a real duplicate.

## Browser checks (production build `npx vite build --outDir $env:TEMP\rf-dist`, `vite preview` on 5891, Chrome debug 9891+, real iGPU)
Probe: [`review-fix/scripts/rf.mjs`](review-fix/scripts/rf.mjs). Like `runtime/scripts/csp.mjs`, it serves the document with the production CSP from
`public/_headers` through CDP `Fetch`, and every run confirmed `fetch(blob:)` was refused. Result logs are in `review-fix/logs/`. The final build was used
for every row below except the "before" rows.

| check | result |
|---|---|
| (a) hands under the real CSP, `low` / `medium` | colour 1024x336 + normal 512x168 (`ImageBitmap`); all 10 avatars textured; real people on the counter ([`hands-csp-low.jpg`](review-fix/hands-csp-low.jpg), [`hands-csp-medium.jpg`](review-fix/hands-csp-medium.jpg)) |
| (a) before: only the old `hands-real.js` swapped in, same CSP | `map: null, normalMap: null`: white hands ([`hands-csp-low-BEFORE.jpg`](review-fix/hands-csp-low-BEFORE.jpg), [`hands-before-after.jpg`](review-fix/hands-before-after.jpg)) |
| (b) every people / clip file held forever (dead connection), `low` | wait 10.07 s with the bar flat at 0.72 (no bytes), then procedural people for the session; one warning `not in after 10 s`; started 16.4 s after "Open the stall" ([`stall-procedural-low.jpg`](review-fix/stall-procedural-low.jpg), `logs/stall-all.json`) |
| (b) manifest + clips arrive, every avatar file held, `medium` | wait 10.07 s (25 % of the bytes in: no grace), all 10 library avatar requests cancelled, procedural; started 22 s after the click (the medium build after the people step takes ~10 s anyway: 10.5 s in the normal run) (`logs/stall-glb.json`) |
| (b) 4 Mbit/s, 150 ms latency, `low` | bar moved through 101 values; real people in at 10.3 s (the grace), all textured; started 16.8 s after the click. Without the grace the same link reached 73 % at 10 s and fell back (`logs/slow-4mbit.json`) |
| normal load, `low` / `medium` | people already in at the people step (wait 0.2 / 0.3 s); start 8.6 / 14.7 s (`logs/csp-low.json`, `logs/csp-medium.json`) |
| (c) quit at "Calling the regulars..." (avatar files held), `medium` | all 16 held requests (10 library + 6 crowd) cancelled within 247 ms of the quit; WebGL context lost; canvas gone; no build step in the 14 s after (longer than the deadline); `window.__tiffin` absent. Re-entering starts a fresh build (procedural: still held) (`logs/quit.json`) |
| quit after the crowd is ready (#0), `medium` | crowd `ready`; no exception, no crash screen, context lost (`logs/quit-ready.json`) |
| same, only the old `crowd.js` swapped in | `[error] [tiffin] dispose: street failed TypeError: Cannot read properties of null (reading 'dispose')`, contained by `disposeAll`: no crash screen, context lost |

## Files touched (paths under `src/games/tiffin-centre/` unless noted)
`TiffinGameImpl.jsx` (effect cleanup; `loseContextOnAbort`), `scene/index.js` (the people / hands loading lines, `dispose()` through `disposeAll`, the abort
finally, `assetBaseParam`), `scene/loader.js` (`runAsync`, `settleOrAbort`), `scene/sync.js` (`realSteps`, `stepBuilds` + `held`, `makeCustomer` /
`arriveStart` `otherSide`, `buildProxies`, `predictEvents` / `handleEvents` `predPlay`, dispose), `scene/vm.js` (`createHandPredictor`), `people/library.js`
(`loadPeople`: signal, byte progress, extra off the critical path, `loadAvatar` failed / abort, dispose), `people/crowd.js` (placeholder once, idempotent
dispose, abort on dispose, `assetBaseParam`), `people/cook.js` (tag map), `people/manifest.js` (`assetBaseParam`), `models/hands-real.js` (blob images,
signal, rest pose), `session/roomCore.js` (`forgetMove`), `ui/hud/actionRunner.js` (`lastMoveTo` reset). New: `people/blob-images.js`, `scene/teardown.js`,
`scene/load-deadline.js`. Tests: `people/crowd.test.js`, `people/library.load.test.js` (new), `people/manifest.test.js`, `people/actor.test.js`,
`models/hands-real.test.js`, `scene/teardown.test.js` (new), `scene/load-deadline.test.js` (new), `scene/sync.people.test.js` (new),
`scene/sync.predict.test.js`, `session/roomCore.predict.test.js`, `ui/hud/actionRunner.test.js`. Docs: this file, `docs/people/review-fix/**`.

## Merge notes for the coordinator
- FLOOR-HITCH overlap: `people/library.js` (`loadPeople` body: signal, progress, extra; the plugin moved to `blob-images.js`), `people/crowd.js`
  (placeholder / dispose / fetcher / `ASSET_BASE`), `scene/sync.js` (the functions listed above), `scene/loader.js` (`runAsync` only), `session/roomCore.js`
  (limiter `forgetMove`, `setError`, `handleState`).
- FLOOR-CPU overlap: `scene/index.js` (the people / hands loading lines, `dispose()`, the build's `finally`; nothing in the loop or batching) and
  `ui/hud/actionRunner.js` (2 lines, own commit `3b91867`).
- No new quality knobs. New constants: `PEOPLE_DEADLINE_MS` / `PEOPLE_GRACE_MS` / `PEOPLE_GRACE_FROM` / `HANDS_GRACE_MS` (`scene/load-deadline.js`),
  `TAP_NEAR_M`, `HOLD_CLEAR_M`, `HOLD_MAX_S` (`scene/sync.js`).
- Not pushed, not merged.
