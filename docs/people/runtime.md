# People runtime (stream `runtime`, branch `people/runtime`)

Real, motion-captured Microsoft Rocketbox people in Tiffin Centre: every customer (all six kinds and the family's child), the tiffin
delivery rider, the GHMC inspector and the other players' cooks are GPU-skinned avatars that play shared mocap clips, walk paths at a
human speed with the walk clip matched to the ground speed, step up to the counter to eat and pay, gesture, talk, blink and look at the
cook. The procedural people stay as the fallback when the files cannot be had (offline, a 404): the two are never mixed.


## Architecture

`src/games/tiffin-centre/people/`

| file | what |
|---|---|
| `library.js` | `loadPeople({ tier, cfg, base })`: ONE `GLTFLoader`, the manifest, the core clip libraries, the avatars (preloaded within a byte budget, the rest after the reveal one file at a time), texture uploads spread one per frame (`lib.tick()`), the canonical material (one program for every avatar), `lib.spawn(id or { role, seed })`, `lib.pick`, `lib.loadRest()`. CSP-safe embedded textures (createImageBitmap on the Blob, not fetch() of a blob: URL), meshopt decoder only when a file asks for it. |
| `person.js` | `createPerson(lib, entry)`: `SkeletonUtils.clone` (one skeleton for both primitives), one `AnimationMixer`, weight cross-fades (`blend.js`), speed-matched locomotion, one-shot gestures, arm IK, head / neck / eye look-at, face on bones (blink, jaw, smile / frown, brows), props in the hand grips. API: `group, height, triangles, play(intent), setBase, gesture, setMotion, lookAt, setFace, setSpeaking, hold, grip, reach, mouth, bone, update(dt, t, full), dispose`. |
| `actor.js` | `createActor(lib, { kind, seed, role })`: a customer / rider / inspector made of real people (the family adds its child) with the OLD customer API (`setMood, setPatience, setExpression, setSpeaking, lookAt, update, dispose, triangles, group, kind`) plus `setPhase, setPlaces, pose, setServed, setFlags, setPoints, setNeighbours, cheer, verdict, carry, holding`; driven by `people/brain.js`; the one-draw patience ring, the glowing note, the angry steam, props, the eating and paying IK. |
| `cook.js` | phase B: `createCook(lib, { color, name })` with the `buildAvatar` API (`setPose` with the same POSES, `setHands, setFacing, setLane, setExpression, lookAt, update, dispose`): apron in the player's colour on the pelvis / spine bones, name tag, work clips, tools in the hand bone, carried dishes. |
| `intents.js` | a stand-in brain with the brain contract's interface (the inspector, tests; `people/brain.js` drives everybody else). |
| `props.js`, `ring.js` | what people hold (glass, note, phone, umbrella, parcel, rider's bag, clipboard, paper) from the game's own models; the patience ring as one ShaderMaterial draw. |
| `clips.js`, `blend.js`, `ik.js`, `walkpath.js`, `manifest.js`, `bones.js` | pure, unit-tested parts: clip binding by bone name, pelvis scale, cross-fade rules, two-bone IK, walk paths, manifest + tier knobs. |

## The brain

`people/brain.js` (brain stream, merged at `9e0d271`) drives every customer, the family's child and the rider through `actor.js`, exactly
as `docs/people/brain.md` "How the runtime should call it" says: one fixed-shape ctx per person, `self` / `spot` / `exit` / `companions`
at spawn, `neighbours` rebuilt only when somebody arrives or leaves (`sync.js rebuildNeighbours`), per frame `phase`, `patience`,
`served`, `quality`, `got`, `outcome`, `regular`, `parcel`, `speaking` (ms of the line left), `events` (the smoothed world levels the
lighting reads), `cook.x/z`, `extra`, `t`, `verdict`, `cheer` (a cook's combo). The brain owns x / z / yaw of visitors: the actor exposes
it as `actor.pose` and sync puts the holder there after the actor's update (no frame of lag). `setClipDurations(manifest.clips)` runs once
per library; `brainHz` per tier comes from the people knobs (high 30, medium 20, low 15, lite 10, min 10).

Intent -> Person: `base` (cross-fade `fade`), `gesture` once per `gestureId` (never while walking), `speed` -> the walk clip and its
timeScale = speed / the clip's own ground speed (per sex, from the manifest; floor 0.35, ceiling 1.6), turn clips (`turn_l90` /
`turn_r90`) timed to `turnDur` with the clip's own body turn cancelled on the avatar root (the path turns the body; the clip makes the
feet step; a turn without a clip in the library, e.g. `turn_180` in m1, steps on the walk clip), `face`, gaze (`gazeX/Y/Z`, or the
symbol resolved by the actor), `props` (names -> `props.js`; the rider's `bag` is his red delivery bag), `arm` (eat: the right hand
plate -> mouth by `arm.t`, two-bone IK blended over the clip; pay: the note held out over the counter by `arm.t`).

`intents.js` is a small stand-in with the same interface; it is still used for the inspector (one person for every visit, moved by
sync's own walk path) and by tests.

## What changed outside `people/`

- `scene/sync.js` (people only): `createSync({ ..., people })`; with a library EVERY person at the counter is real (customers incl. the
  family's child, the rider, the inspector, the other players' cooks), else every one is procedural, never mixed. Customers spawn through
  the existing sliced-build queue (one generator step: wait for the avatar to be on the GPU, then a clone + a mixer, well under 1 ms);
  they stand 0.4 m nearer the counter than the procedural ones (`STEP_IN`: the plate is within an arm's reach); the eased slide and the
  `gait()` hop are not used for them; they are removed when the brain says it is done (or 30 s after leaving at the latest). Kept: the
  per-person culling (`personDrawn` incl. the shadow reach), the plates, the parcel (now in the left hand), the regular's star, the
  torches, the picking proxies. Real people are animated EVERY frame while they or their shadow can be seen, at the tier's
  `peopleFarAnimHz` beyond 12 m, 4 times a second off screen (look-at, IK and face only when in view). `warmPeople()` (one of every
  loaded avatar, an actor, a cook and every prop) for the loading screen's compile and first draw. `peopleLib`, `peopleStats`,
  `peopleDebug` for tooling. A chai / coffee is drunk from a glass in the hand (the one on the counter is hidden meanwhile).
- `scene/index.js` (people loading only): `loadPeople()` starts right after the tier is known and downloads / parses while the stall and
  the street are built; the textures are uploaded behind the loading screen (`uploadAll`); the library goes to `createSync`; the parked
  procedural customers (for the compile) are replaced by `sync.warmPeople()` when the library loaded; `?tcpeople=0` forces the
  procedural people, `?tcpeoplebase=/dir/` loads the files from another folder (tooling); `scene.debug.people`; the library is disposed
  with the scene.
- `models/inspector.js`: `clipboard()` and `deliveryBag()` exported (the real people hold them).
- `scene/loader.js`: unchanged (the warm-up machinery already covered what was needed).

## Fallback

`loadPeople` rejects when the manifest or a core library is missing (offline, a 404, no fetch) or no avatar loads: `scene/index.js` logs one
warning and passes `people = null`, and the whole session uses the procedural people (as before this work). An avatar that fails later
(a lazy load) is skipped: spawning picks another loaded avatar of the same age. The synchronous build (`createTiffinScene`, tests and
tooling) never loads the files and keeps the procedural people. `?tcpeople=0` forces the fallback for A/B.

## Tier knobs (read from `QUALITY[tier]` with these defaults; `scene/quality.js` belongs to perf-floor)

| knob | min | lite | low | medium | high | what |
|---|---|---|---|---|---|---|
| `peopleFiles` | lo | lo | lo | hi | hi | lo: 2.5 k tris, colour 512, no normal map; hi: 7.3 k tris, colour 1024 + normal 512 |
| `peopleShadows` | false | false | false | true | true | skinned shadow casters (only where the tier has a shadow map anyway) |
| `peopleFace` | 0 | 1 | 2 | 2 | 2 | 0 none, 1 blinks + jaw, 2 + smile / frown / brows |
| `peopleLookAt` | 1 | 1 | 2 | 2 | 2 | 0 none, 1 head + neck, 2 + eyes |
| `peopleFarAnimHz` | 10 | 15 | 20 | 30 | 60 | animation rate beyond 12 m (nearer people: every frame, always) |
| `peopleMax` | 6 | 8 | 10 | 14 | 18 | visible skinned people (read by the crowd stream for pedestrians; the people at the counter are gameplay and are never culled by it) |
| `brainHz` | 10 | 10 | 15 | 20 | 30 | the brain's decision rate (docs/people/brain.md) |

## Phase B: the other players' cooks

`people/cook.js` replaces `buildAvatar` for the other players when the library loaded (`sync.ensureModel`), with the same API, so
`updateAvatar` / `startWork` / the POSES are unchanged: an avatar picked by the player's name and colour, an apron in the player's colour
(a waist panel on `Bip01 Pelvis` and a bib on `Bip01 Spine2`, placed from the bind pose's body surface), the player's name tag, the tool of
the work pose in the hand grip (`work-tawa` ladle, `work-chai` glass + kettle ...; the far-LOD tools of `models/toolhost.js`), carried
dishes upright in both hands (arms by IK), walking between stations on the walk clip, and the brain's `cook` role for the idles between
jobs, the work clip per station (`work_table` / `work_mid`), the cheer and the gaze. Not verified in a real co-op session (the harness
plays solo): checked on the synthetic rig (tests) and in the staged proof strip `strip-cook.jpg`.

## Loading, caching and the CSP

- One `GLTFLoader` for every file; the manifest and the core libraries first, then the avatars the loading screen holds (one per role a
  shift can bring: office, student, family, the child, uncle, autowala, techie, the rider, the inspector, a cook: 10 of the 20), all
  fetched and parsed WHILE the stall and the street are built. Parse cost (wall time
  of `parseAsync`, textures decoded off the main thread by `createImageBitmap`): 16-34 ms a library, 75-110 ms an avatar (lab, dev build).
  Textures are uploaded behind the loading screen (`uploadAll`). 5 s into play `loadRest()` brings the `extra` clip libraries (the brain
  then uses them: `ctx.extra`) and, up to 10 resident avatars, any others (one file at a time, one texture upload a frame, never spawned
  before that: `isReady`). GPU memory is the reason for the cap: a hi avatar is ~13 MB of textures with mipmaps, a lo one ~3 MB.
- Download (the full set: 20 avatars, 46 clips): a `medium` / `high` session loads 5.15 MB of avatars (10 hi) + 1.73 MB of core clips +
  31 KB of manifest behind the loading screen and 1.54 MB of extra clips after the reveal = **8.4 MB** (budget 12 MB); `lite` / `low`
  1.54 MB (10 lo) + 1.73 + 1.54 = **4.8 MB** (budget 5 MB). JavaScript: +67 KB gzipped (the runtime and the brain +38 KB in `tiffin-scene`,
  GLTFLoader + SkeletonUtils +29 KB in `tiffin-three`); the procedural people stay in the bundle as the fallback.
- **CSP** (`public/_headers`: `connect-src 'self'`, `script-src 'self'`): GLTFLoader's default path for embedded textures is
  `fetch(blob:...)`, which `connect-src 'self'` refuses (untextured people in production). The loader decodes embedded images with
  `createImageBitmap(Blob)` instead (a GLTFLoader plugin around `parser.loadImageSource`). The meshopt decoder needs WebAssembly
  (`'wasm-unsafe-eval'` is not in `script-src`): it is imported only when a file uses meshopt (m1 does not); if the assets ever do,
  the CSP needs `'wasm-unsafe-eval'` or the files must stay uncompressed.
- **Caching**: `public/sw.js` only caches the offline page (it does not intercept asset requests), and `public/_headers` has no rule for
  `/models/*`, so the GLBs are revalidated on every load (an ETag round trip each, no re-download). Suggested (owner of `public/`):
  `/models/tiffin/*  Cache-Control: public, max-age=604800` (or content-hashed file names + `immutable`).

## Open issues (honest list)

- **Assets**: merged the full set (`b8fd241`: 20 avatars incl. three children, the rider, the inspector, two cooks; 46 clips core + extra).
  `nod` / `headshake` / `point` are stand-in takes (assets.md). The runtime still falls back by name for any clip a library lacks
  (`person.js FALLBACK`), so a future library change cannot break a person. The resident cap (10) means a session sees at most 10 of the
  20 avatars.
- **The face** (blink, jaw, mouth corners, brows) was tuned on `Male_Adult_15` (the same rig as every Rocketbox avatar); the smile is
  subtle at counter distance (the corners move ~8 mm).
- **Customers stand 0.4 m nearer the counter** than the brain's default spot (`STEP_IN`), so the eating IK reaches the plate; the brain's
  own routes are unchanged.
- **The inspector** keeps the stand-in brain and sync's own walk paths (one person for all his visits; the brain's visitor life cycle
  ends at the exit). He nods / frowns at the verdict and carries the clipboard.
- **Phase B** is not verified in a real co-op session (solo harness).
- **Draw calls per person**: 2 (body + head), 3 for an avatar with an alpha-tested lashes / fringe primitive (abaya-hijab hi), + the patience
  ring (1, while waiting / paying; mostly hidden behind the counter in first person, as before) + what is in the hands (1-5).

## Tests

`src/games/tiffin-centre/people/*.test.js` (runtime: 11 files): clip binding by bone name and the channel rules (`clips.test.js`), pelvis
scale for shorter avatars, cross-fade rules (weights always sum to 1, never shorter than 0.25 s, interrupted fades continue) and the
walk-clip choice / time scale (`blend.test.js`), the two-bone IK and world-space bone rotation (`ik.test.js`), the walk path
(`walkpath.test.js`), the manifest, role names and tier knobs (`manifest.test.js`), the GLB peek and the canonical material
(`library.test.js`), Person on a synthetic Bip01 rig: clips, speed-matched walking, gestures, `play(intent)`, IK reach and release,
look-at limits, face bones, props, turn-clip cancellation, dispose (`person.test.js`), the actor and the cook: the old API, the family's
child, the ring, the note and the reach, eating plate <-> mouth, the parcel, the rider's and the inspector's things, any brain, phase B
cook (`actor.test.js`), and the stand-in brain (`intents.test.js`). The brain stream's own suites (`brain*.test.js`, `locomotion.test.js`)
come with the merge. Full suite: `$env:CI=1; npx vitest run` from PowerShell.

## Skills used

`threejs-gltf-loading` (one GLTFLoader, decoders only when a file needs them, `SkeletonUtils.clone` per person with one mixer each,
shared clips, cross-fades, bounds of skinned meshes), `three-best-practices` (no allocation per frame in the people's update, shared
materials / one program, dispose, `frustumCulled` off on skinned meshes with the scene's own culling, the animation-system rule on
weights), `threejs-materials-lighting` (sRGB colour maps / linear data maps, metalness 0, the people under the scene's own lights and
environment), `performance-optimization` (measure first on the real GPU and under CPU throttling, interleaved A/B, find the one
bottleneck: the procedural people's CPU cost), `game-feel` (gestures that read: the wave goodbye, the nod when served, the stomp and
steam when angry, eased cross-fades, nothing pops).

## Measurements (real iGPU: AMD Radeon, Chrome / ANGLE D3D11, 1536x864 @ 1.25, production builds)

How: `docs/people/runtime/scripts/` (`ppl.mjs` = `tf-probe.mjs` + `--throttle` (CDP `Emulation.setCPUThrottlingRate`) + `--rain`;
`busy.probe.js` waits for >= 3 customers at the counter in practice level 1, then measures 20 s of rAF frames, the per-section main-thread
profile and the people's own cost; `runseq.mjs` runs a list under ONE bench-lock hold). **base** = the game before this work
(`people/base` + the docs commits, procedural people), served on its own port; **final** = this branch at `e760277` (the full asset set,
the brain); every A/B pair ran back to back in the same lock hold. The machine was shared with the other streams all along (CPU 70-80 %
busy at times): absolute numbers move by 20-40 % between minutes, so read the pairs, not single rows.

### Results

| | base (procedural people) | final (real people) | how |
|---|---|---|---|
| shader programs after the reveal, `medium`, level 1, 60 s | 0 (112 at the reveal) | **0** (117 at the reveal: + the people program, its alpha-tested variant, the ring, their depth variants) | `tf-census.mjs --strict` (passes) |
| main-pass draw calls, 3 customers in view | 158 (204 with the shadow pass) | **128 (155)** | `tf-draws.probe.js` |
| draws of ONE customer, main / shadow pass | 8-20 / 7-15 | **4 / 3** (a family: 5 / 5) | same |
| busy shift, `medium`, rain, 3 customers, 2 interleaved pairs: fps | 39.9 / 68.8 | **70.6 / 57.9** | `busy.probe.js` |
| same: p95 frame (ms) / frames over 100 ms | 53.1 / 33.1; 10 / 0 | **32.9 / 33.0; 0 / 0** | same |
| same: `sync` section (ms of main thread a frame: all the people, plates, events) | 2.30 / 1.17 | **0.63 / 0.67** | `scene.debug.profile` |
| people's own cost per person-update (brain, mixer, IK, look-at, face, props) | - | **0.079 / 0.094 ms** (mixer 0.038, look-at 0.010, face 0.010, IK 0.003) | `sync.peopleStats` |
| **CPU 4x, `lite` pinned (governor held), rain, the same final build with the procedural people (`?tcpeople=0`) vs the real ones** | 16.8 fps, p95 183 ms, 29 frames > 100 ms; sync 3.0 ms, render 19.0 ms | **35.4 fps, p95 50 ms, 0 frames > 100 ms; sync 1.8 ms, render 12.4 ms** | `busy.probe.js --throttle 4 --args {"hold":1}` |
| people's own cost at CPU 4x (`lite` / `medium`) | - | 0.38 ms / 0.54 ms per person-update (mixer 0.19 / 0.24) | `sync.peopleStats` |
| CPU 4x, `medium` pinned, rain: base build vs final build (final also carries the hands stream's merge) | 23.3 fps, p95 60, 0 > 100 ms; sync 4.9 ms | 21.9 fps, p95 63, 6 > 100 ms; **sync 2.9 ms** | same; the frame at 4x is render- and HUD-bound (sync + render = 23 of ~45 ms), the 6 long frames were avatars fetched mid-shift: since then nothing loads after the reveal (`85983ad`) |
| Auto, rain (1x): procedural vs real people in the same final build | 36.8 fps, p95 100, 37 > 100 ms | 33.7 fps, p95 93, 30 > 100 ms | both runs had the governor switch medium -> low -> lite (105 programs compiled, 6-7 s): the long frames are the tier switches, not the people |
| earlier pair, CPU 4x, `medium`, intermediate build (`ab3`) | 10.0 fps, p95 303, 54 > 100 ms, sync 10.7 ms, render 36.6 ms | 26.6 fps, p95 52, 0 > 100 ms, sync 2.8 ms, render 17.5 ms | same harness (the machine was busier: the procedural people's dynamic buffers cost the most there) |
| shader programs after the reveal, `lite`, level 1, 45 s | (the dishes were warmed after the reveal on lite) | **0** (87 at the reveal: the dish programs are now linked behind the loading screen on lite / low too) | `tf-census --strict` |
| shader programs after the reveal, `medium`, at the merge head (people + hands) | - | **0** (118 at the reveal) | same |
| material `version` bumps a frame (`cpu-floor-mat.probe.js`), `lite` | 9.6 (cpu-floor's measure: the procedural customers among them) | **0** | `matver.probe.js` |
| production CSP (`public/_headers`) served through CDP | - | every avatar textured; `fetch(blob:)` refused (the path the loader avoids); one console error from the bundled meshopt decoder, removed in `a9a6bac` | `csp.mjs` |
| load (warm cache, medium) / download | 13-16 s / procedural only | 14-19 s under the same load (the files load in parallel with the stall build) / 8.4 MB hi, 4.8 MB lo | `ppl.mjs` loadMs; sizes from the manifest |
| a minute of level 1, `medium`, render scale 0.7 (`tf-hitch.probe.js`), same lock hold | 4020 frames, 147 over 33 ms, worst 41 ms, 0 over 50 ms after 3 s, 0 programs | **5605 frames, 5 over 33 ms, worst 35 ms**, 0 over 50 ms, 0 programs | `tf-hitch.probe.js` (a customer arrival: 16 ms base, 14 ms final) |
| feet while walking in (the staged walk-in, 318 samples of a toe within 6 cm of the ground) | the eased slide: the feet move at the body's speed | median 0.17 m/s at a body speed up to 1.29 m/s (planted; the 90th percentile 4 m/s is the swing foot skimming the ground at toe-off / heel-strike, which a 6 cm threshold also counts) | `qa-people.mjs` |

## Proof (`docs/people/runtime/`, JPEG; viewed)

| file | what it shows |
|---|---|
| `stall-h9.jpg`, `stall-h13.jpg`, `stall-h19_5.jpg`, `stall-rain13.jpg` | the cook's own view, level 1, at 09:00, 13:00, 19:30 and in the rain: the customers the game brings are Rocketbox people (a father with his son, an elder in a vest ...), each a different avatar, looking at the cook; the real hands of the hands stream in front |
| `after/after-*.jpg` | the same fixed cameras as `baseline/base-*.jpg` (tutorial, no customers): the stall and the street unchanged |
| `strip-walk.jpg` | a customer walking in from the street (the brain's route, the walk clip at the path's speed), slowing, turning to the counter, standing |
| `strip-eat.jpg` | eating at the counter: the right hand from the plate to the mouth and back (two-bone IK over the clip), eyes on the plate |
| `strip-pay.jpg` | paying: top row from the cook's side as the arm starts to come up (the brain ramps `arm.t`), bottom row from the side: the glowing note held out over the counter by the IK arm |
| `strip-happy.jpg` | a family leaving happy: the father waves goodbye, the son walks off first, the father turns and walks off along the street |
| `strip-angry.jpg` | an angry customer: hands on the hips, the frown, a turn away (the brain's angry farewell is slow: he has not walked off by 6.4 s) |
| `strip-family.jpg` | the family with the child, the rider and a student waiting at the counter, the patience rings on the ground |
| `strip-cook.jpg` | phase B: another player's cook (frames 2-3: carrying dishes, walking, the apron in the player's teal); frame 1's camera missed her |
| `inspector-walk.jpg`, `inspector-stand.jpg`, `inspector-fail.jpg` | the GHMC inspector's event forced on: his walk in, standing with the clipboard, the verdict (FINE) |
