# Crowd: real people on the street (stream `crowd`, branch `people/crowd`)

The street's pedestrians were a box torso and two swinging box legs on two straight lines at a constant speed. They are now
**motion-captured Microsoft Rocketbox people** (the `assets` stream's lo avatars and core clips) drawn as **vertex-animation textures
(VAT)**: every person on the street is ONE instance of ONE `BatchedMesh` (one multi-draw call for the whole crowd, one shader program),
animated entirely on the GPU, walking at a speed that keeps their feet planted, stopping at shops and carts, chatting in pairs, waiting at
the kerb and crossing at the zebra when the traffic leaves a gap, with umbrellas in their hands in the rain.

## Numbers (dev laptop, integrated AMD Radeon, Chrome / ANGLE D3D11, production builds; raw rows in `docs/people/crowd/numbers.json`)

What the crowd itself costs (the solid part):

| | before (box walkers) | after (VAT crowd) | how |
|---|---|---|---|
| draw calls of the pedestrians, main pass / shadow pass | 0 / 0 (sub-draws of the traffic batch) | **1 / 0** (`street/street-crowd`, one multi-draw for everyone) | `tf-who.probe.js`, tutorial, medium: 150 -> 151 calls, 122 -> 123 drawn objects |
| shader programs | - | **+1** (112 -> 113 at the reveal, level 1, medium; 115 -> 116 in the tutorial) | `tf-census.mjs --strict` (exit 0), `scene.debug.reveal` |
| programs created after the reveal | 0 | **0** | same, 45 s of level 1; every SwiftShader dev run too |
| main-thread ms a frame, street section (crowd sim + instance writes + umbrellas + shadows) | - | **0.13-0.16 ms** medium; 0.64-0.71 ms at 4x CPU throttle on lite | `scene.debug.profile`; in-page on / off: 0.16 vs 0.08 ms |
| download (background, after the street is built) | 0 | medium 2.65 MB in 2.0 s (6 lo avatars + m / f core); lite 2.0 MB | `crowd.stats` |
| bake (main thread, sliced) | 0 | medium 775 frames, **484 ms CPU in total, <= 3 ms a frame**, ready ~8 s after the reveal; lite 72 frames, 75-100 ms, ready 2-5 s after the street is built | `crowd.stats` (bakeMs, readyAt) |
| VAT texture / atlas | 0 | medium 21 MB (RGBA32F) + 2048 x 512 atlas; lite 2 MB + 512 x 128 | `crowd.stats` |
| largest single main-thread step of the loader | - | ~6 ms (a core library's JSON), 3-7 ms (an avatar's rig + clip binding) | node timing of the same code (`parse-time2`) |

The crowd's frame cost, measured in ONE page with the crowd drawn and simulated ("on") against hidden with its update skipped ("off"),
alternating 8 rounds of 6 s, render scale pinned to 1, the tutorial (no bot, no customers: the calmest page this shared laptop allows;
`docs/people/crowd/tools/crowd-cost.probe.js`, rows in `crowd-cost.json`). Medians of the rounds; one round to the next moves by +-5 ms:

| tier | people in view | frame ms on / off | GPU ms on / off (timer queries) | street CPU ms on / off |
|---|---|---|---|---|
| medium | 19 | 32.78 / 31.17 (**+1.6**) | 24.91 / 22.22 (**+2.7**) | 0.2 / 0.12 |
| lite | 7 | 14.19 / 15.11 (no difference beyond the noise) | 11.94 / 10.75 (+1.2) | 0.18 / 0.1 |

So: about 1.5 ms of frame and 1-3 ms of GPU on medium for ~20 lit, fully animated people in view (the box walkers it replaces were 6 on
medium), nothing measurable on lite; 0.08 ms of main thread. An earlier in-page run in level 1 (before the crowd was drawn after the opaque
scene without alphaTest) gave +2.7 ms frame / +2.3 ms GPU for 9 people.

The whole branch against the base, on perf-floor's harness (`scripts/perf/lowspec.mjs`, level 9 Sunset Rush at rush pace, the bot playing,
rain, Auto graphics): this branch also carries the merged traffic, perf-floor and assets work, so these rows are the game as it will ship,
not the crowd alone.

| run | M | fps | p50 | p95 | p99 | max ms | >33 | >50 | >100 | start -> end tier@scale | first 10 s fps / p95 | load s | calls | late programs | verdict |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| perf-floor `tf-after3` (no crowd, for reference) | A | 37.5 | 10.7 | 81.4 | 376 | 768.7 | 339 | 218 | 87 | low@1 -> min@0.75 | 14.7 / 238.9 | - | 188 | 1 | FAIL |
| perf-floor `tf-after2` (no crowd, for reference) | B | 21.1 | 23.9 | 116.6 | 162.8 | 226.1 | 475 | 416 | 162 | min@0.5 -> min@0.5 | 15.8 / 118.4 | - | 172 | 1 | FAIL |
| **this branch** `crowd-A` | A | 45.2 | 12 | 84.9 | 182 | 443.2 | 331 | 235 | 113 | lite@1 -> min@0.6 | 30.9 / 139.4 | 12.1 | 173 | 1 | FAIL |
| **this branch** `crowd-B` | B | 20.4 | 26.9 | 120.4 | 144.2 | 202.4 | 490 | 407 | 157 | min@0.5 -> min@0.5 | 14 / 119.6 | 15.4 | 173 | 1 | FAIL |

Tiffin does not meet the 30 fps floor on machines A and B in a busy rush shift, with or without the crowd: this branch's rows sit inside
the spread of perf-floor's own runs without the crowd (its A runs ranged from 37.5 to 69.3 fps between two runs of the same build). The one
late program shows in perf-floor's runs too. Machines C and D were not run for this branch (the bench lock queue: each hold waited 20-40
minutes behind the other streams). Rows: `docs/people/crowd/lowspec.jsonl`.


## How it works

```
manifest.json --+                         crowd-glb.js        crowd-bake.js                     crowd-vat.js / crowd-render.js
avatar .lo.glb -+--> fetch (after the --> read the GLB  -->  pose the skeleton from the   -->  RGBA32F texture: one texel per vertex per
m/f-core.glb  --+    reveal, background)   (JSON + views)     library clip, skin the lo mesh    frame (x, y, z, octahedral normal); uploaded
                                                              on the CPU, a few ms a frame      clip by clip (row ranges)
                                                                                                      |
crowd-sim.js (pure): where everyone is, what they do, which clip and which phase  --> crowd.js --> instance texture (2 texels a person:
                                                                                                    frame A0/A1/blend, frame B0/B1/blend, cross-fade)
                                                                                                --> BatchedMesh matrices (x, z, yaw, height)
MeshStandardMaterial + 3 replaced vertex chunks (VAT_PARS, VAT_BEGIN_NORMAL, VAT_BEGIN): the vertex reads its two (or four, while a
cross-fade runs) baked positions + normals with texelFetch, blends them, and the rest is three.js's own standard lighting.
```

* **No program after the reveal.** The material is created with the street and drawn on a one-triangle placeholder mesh before the
  reveal (first render; the medium / high preload draws it too). The real mesh made after the bake uses the same material, same
  attributes, same defines: three.js reuses the linked program. `scene.debug.reveal` and `tf-census --strict` confirm it (below).
* **No load time.** Nothing waits for the people: the manifest, the lo avatars (6 on medium, 145-190 KB each) and the core libraries
  (~0.85 MB a sex) download in the background; the GLBs are read with `crowd-glb.js` (a JSON.parse plus typed-array views, no GLTFLoader
  scene graph), one file / one avatar a task, and only the clips the crowd uses are read (a library holds 25+); the frames are skinned in slices of at most `crowdBakeMs` a frame (3 ms on medium) inside `street.update`; the atlas images
  decode off the main thread (`createImageBitmap`); the VAT texture is uploaded clip by clip in row ranges (no 10-20 MB upload in one
  frame). Until the crowd is ready (and for good when a file is missing or unreadable) the old box walkers walk.
* **Feet planted.** Locomotion clips are in place; the clip's ground speed (`manifest.clips.walk.bySex[sex].speed`, the take's
  root travel) gives the stride: the cycle advances `v / (speed * dur * scale)` a second for a person walking at `v` m/s with height
  scale `scale`. People always move the way they face (steering only turns them; a sideways lane change would skate the feet).
* **Variety.** The crowd picks its avatars from the manifest's pedestrians (m2: 20 avatars): both sexes, an elder from 3 avatars up,
  a child from 4 up (medium 6, high 8, low 4, lite 2; two friends never share an avatar; elders stay a few); height +-4 %; cruise 0.95-1.45 m/s (children 1.2-1.5, elders 0.85-1.05,
  +25 % in the rain); `walk_fast` above 1.3x the walk's own speed (back to `walk` below 1.15x); a child's stride is scaled by its hip
  height (`avatar.hip / rig.hip[sex]`: a kid's walk covers 79 % of the ground); every 5th person walks with a friend (side by side,
  `walk_talk`); schoolkids (in pairs too) come round the end of the street at 7:30-9:20 and 15:00-16:40; people stop at the panipuri
  cart, the vegetable cart, the kiranas, the medical shops, the sweet shop and the mobile shop (idle, talk, look around, wait), and
  leave; a few cross the road at the zebra; who comes back round the end of the street is somebody else (the avatar of a BatchedMesh
  instance changes with `setGeometryIdAt`); at night the street thins out (density by hour, from the first frame).
* **Synthesised clips.** A clip can be baked from two: the base's whole body and a layer's masked bones (Rocketbox `Bip01` names):
  `walk_talk` (upper body from `talk`, a 2-cycle loop with the layer cross-faded into itself over the last 40 % so the loop closes),
  `walk_umbrella` (one arm held still from another take: see Umbrellas). Long takes (idles, talk: 5-36 s) are baked as 4-5 s loops cross-faded into themselves.
* **Umbrellas** are the street's existing instanced umbrellas, now held: `walk_umbrella` takes the LEFT arm of Rocketbox's
  `umbrella` take (that is the hand it holds it in; extra library, high), or, without the extra library, `phone_text`'s right arm held
  at the moment its hand is in front of the chest at ~64 % of the body's height; the bake records that hand's position for every
  frame and the stick's foot follows it. People standing under the shop awnings keep theirs closed.

## Files

| file | what |
|---|---|
| `src/games/tiffin-centre/people/crowd.js` | the crowd: tier knobs, loading, sliced bake, instance writing, `handOf` / `solesOf` (proof helpers) |
| `people/crowd-glb.js` | a small GLB reader (accessors, skinned mesh, images, clips); no DOM, no three |
| `people/crowd-bake.js` | rig, clip binding by bone name (root motion removed, pelvis scaled by `avatar.hip / rig.hip[sex]`), layered poses, CPU skinning, soles and stride measurement |
| `people/crowd-vat.js` | texture layout, octahedral normal packing, frame pairs, speed -> playback, the GLSL |
| `people/crowd-render.js` | the material (+ placeholder), the BatchedMesh, avatar geometry with atlas UVs, the atlas, instance matrices |
| `people/crowd-sim.js` | behaviour (pure, seeded, allocation-free per frame) |
| `scene/street.js` | creates the crowd with the traffic module (`people/traffic`'s `createTraffic`), hands the traffic the people on the road every frame (`traffic.setCrossers`), hides the box walkers once the crowd is ready, blob shadows and umbrellas for the crowd |
| `*.test.js` next to each | 51 tests (below) |

## Cost knobs per tier (for `scene/quality.js`, owned by `perf-floor`)

`crowdKnobs(QUALITY[tier])` reads these keys when the tier table has them, else the defaults below (`CROWD_DEFAULTS` in `crowd.js`,
picked by the tier's `characters` name; set `crowdTier` to borrow another tier's row). **perf-floor's table (merged) sets `crowd` /
`crowdFrames` / `crowdFar`**: min 6 / 8 / 30, lite 10 / 10 / 40, low 16 / 12 / 55, medium 28 / 15 / 80, high 40 / 20 / 110; `min`
names `characters: 'lite'`, so it takes the lite row for the other keys (2 avatars, 36 frames each). The table below is the module's
own fallback.

| key | meaning | min | lite | low | medium | high |
|---|---|---|---|---|---|---|
| `crowd` | VAT pedestrians; **0 = the old box walkers, nothing downloaded or baked** | **0** | 6 | 12 | 24 | 34 |
| `crowdFrames` | baked frames a second for locomotion (idles ~40 % of it, >= 7) | 10 | 12 | 15 | 20 | 24 |
| `crowdFar` | metres beyond which a person is not drawn (nor their blob shadow and umbrella); the nearest-frame LOD (1 texture fetch a vertex instead of 2-4, no cross-fade) starts at `crowdLodFar`, default `crowdFar / 4` | 30 | 40 | 55 | 80 | 110 |
| `crowdAvatars` | different avatars baked | 0 | 2 | 4 | 6 | 8 |
| `crowdTex` | atlas tile (px) per avatar texture (the atlas is at most 2048 px wide) | 128 | 128 | 256 | 256 | 512 |
| `crowdFrameBudget` | most baked frames per avatar (a child: 60 %); VAT memory = avatars x frames x vertices x 16 B | 0 | 36 | 90 | 150 | 180 |
| `crowdBakeMs` | main-thread ms a frame the bake may use while it runs | 1.5 | 1.5 | 2.5 | 3 | 4 |
| `crowdExtra` | also download the extra animation library (~0.8 MB a sex: the real umbrella arm, the newspaper) | no | no | no | no | yes |

VAT memory with the final avatars (1,584-1,783 vertices each): lite ~2 MB, low ~9 MB, medium **21 MB measured** (6 avatars, 775 frames,
10,149 vertices), high ~37 MB. Download: medium 2.65 MB measured (6 lo avatars + the two core libraries; the runtime stream's customers
load the same core libraries, so the browser cache serves one of the two). On `min` (and whenever `crowd` is 0) the crowd module builds
nothing at all: no material, no download, no bake. If `min` reuses another tier's `characters` name, give it `crowd: 0` explicitly.

## The traffic (the `traffic` stream's module, merged)

* **Gaps**: a walker asks `traffic.clearAhead(x, z0, z1, seconds)` at the kerb for the near half of the road (kerb -> centre line,
  `seconds` = the time to walk it + 1.2 s) and again at the centre line for the far half; it gives up after 35 s and walks on.
* **Yielding**: `street.update` calls `traffic.setCrossers(list)` every frame with the people on the road (`{ x, z, vz, r: 0.45 }`,
  pooled objects, one array; null while the crowd is not ready); the traffic slows or stops for them (its model, `docs/people/traffic.md`).
* **Riders**: the traffic module still draws its own seated riders. `seatMatrix(i, 'rider' | 'pillion' | 'passenger', out)` and
  `createTraffic({ riders: false })` exist for VAT riders; not done (no seated take in the library: a seated frame would have to be
  synthesised, see open issues).

## Proof (files in `docs/people/crowd/`)

| file | what it shows |
|---|---|
| `before-{day9,day13,dusk19_5,rain13}.jpg` / `after-...jpg` | `tf-qa.mjs`, medium, the tutorial's camera, HUD hidden, scale 1, same hours (the people and the traffic move by themselves, so who is where differs) |
| `planted-feet-strip.jpg` | a walker (student-cap) on the near footpath, the crowd stepped by exactly 0.1 s, a fixed side camera; a red / blue line where the left / right sole stands while it is on the ground (centroid within 3.5 cm of the floor). The line stays on the foot while the body walks on: 0.3-2.3 cm of slip during stance per 13.4 cm the body moves (the take's own mocap slip is ~1 cm; offline check below) |
| `planted-feet.json` | the numbers of that strip, per step and foot: how far the sole moved, its height; the avatars' baked clips and speeds |
| `rain-near.jpg` | rain at 11:00 from the road (SwiftShader, final build): people walking with umbrellas in their right hands (the stick's foot on the baked hand; `phone_text`'s arm, no extra library on medium) |
| `near-evening.jpg` | 17:30 from the road: the near footpath in front of the stall |

Offline check of the walk itself (node, the same bake code, `stride-check`): with the body moving at the manifest's speed, the planted
foot's centroid of uncle-kurta stays within +-0.5 cm (left) and drifts 3 cm over a 0.6 s stance (right); student-cap within +-0.5 cm and
3 cm. My stance-contact measurement (`measureStride`) reads 0.957 m/s for student-cap against the manifest's 1.012, and 1.012 keeps the
foot better planted, so the manifest speed is used and the measurement is only a fallback and a cross-check (it agrees within 0.3 % for
uncle-kurta and abaya-hijab).

Far LOD: beyond `crowdFar` a person snaps to the nearest baked frame: the same measurement there gives 2-5 cm per step, about a pixel
at 20 m.


## Tests

`npx vitest run src/games/tiffin-centre/people` (PowerShell, `$env:CI=1`): 47 tests in 4 files (+ the street / scene tests that already existed, unchanged and green). Full suite at the branch head (after the traffic, perf-floor and assets merges): **488 files, 8,371 tests, all green** (`$env:CI=1; npx vitest run`, PowerShell). Two earlier full runs under heavy machine load each had one different time-dependent test elsewhere time out (`scene/webgl2.probe.test.js`, `worker/solo.test.js`); both pass alone and passed here. My commits change nothing outside `people/crowd*`, `scene/street*` and `docs/people` (the rest of the branch diff is the merged `people/assets`, `people/traffic` and `people/perf-floor`).

* `crowd-vat.test.js`: octahedral normals round-trip within 0.1 degree and pack to exact float32 integers; the frame layout (blocks,
  clip runs, texels, the shader's index formula); frame pairs (loop wrap, one-shot clamp, far-LOD snapping); speed -> playback
  (a planted foot covers exactly the ground the body covers for 0.9-1.5 m/s); gait choice with hysteresis.
* `crowd-bake.test.js` (a synthetic two-bone skinned GLB written by `writeGlb`): the reader (accessors, skin, images, clips, refusals);
  the bind pose skins back onto the mesh; a 90 degree bone turn moves the right vertex and normal; root motion is removed and reported
  as speed and direction; a shorter avatar's root travel is scaled; layer masks; Rocketbox mask names; soles and the planted-foot speed
  on a synthetic gait; foot sides by joint.
* `crowd-sim.test.js`: lanes clear of every footpath obstacle and smooth; clip fallbacks; density by hour; determinism; 80 s of 20
  people: always on a footpath or the zebra, finite, under 2 m/s, every step taken the way the person faces; the walk phase advances
  by exactly metres / (stride x scale); spots taken one person each and left again; pairs stay together; nobody steps onto the road
  while `clearAhead` says no, and crossers reach the other side; umbrellas open and close with the rain; a one-shot plays once; a night
  street starts thin.
* `crowd.test.js`: knobs per tier (from the real `QUALITY` table), explicit keys win, cheaper going down, nothing built in node or on
  `min`; avatar choice; clip plans within the frame budget; loop periods.
* (`scene/street-crossing.js` and its 5 tests were the stand-in `clearAhead` until the traffic module was merged; removed.)
  past it, round the wrap of the loop, switched off.


## What is still open (honestly)

* **The 30 fps floor is not met on machines A and B in a busy rush shift**, with or without the crowd (perf-floor's own runs fail the same
  way); the crowd adds ~1.5 ms of frame / 1-3 ms of GPU on medium with ~20 people in view and nothing measurable on lite. If the floor needs
  it, `crowd` in the quality table is the knob (perf-floor's table gives medium 28 people; 16-20 would halve the GPU share). Machines C and
  D were not run for this branch (the lock queue).
* **The traffic stream's own riders** are still its seated block people: VAT riders would use `seatMatrix()` + `riders: false` and a
  synthesised seated frame (no seated take in the library).
* **Turns in place** use no `turn_*` clip: a person arriving at a spot turns while slowing, the last few degrees on the spot (a small foot
  slide there).
* **Cross-fades blend vertex positions**, not bone rotations: fine over 0.35 s between similar poses (walk <-> walk_fast, walk ->
  idle); an arm in the middle of a fade between very different poses can look a little short for a few frames.
* **VAT memory**: RGBA32F, 16 bytes per vertex per frame (~12 MB medium with 3-4 avatars, ~26 MB high). Half-float positions + 8-bit
  normals would save 25-50 %. GPU memory is not frame time on the integrated GPU, but it is memory a weak laptop shares with the CPU.
* **The bake runs on the main thread** in slices (`crowdBakeMs`); `crowd-glb.js` and `crowd-bake.js` are DOM-free and could move into a
  Worker (the texture data is a transferable Float32Array) to take even the slices off the main thread.
* **No shadow-map shadows** for the crowd (the street's blob shadows, as the box walkers had; the crowd mesh is not a shadow caster, so it
  adds no shadow-pass draw and no depth program).
* **Customers and the crowd do not avoid each other** (customers come from the near footpath to their spots at z = -2.5; the crowd's near
  lanes are z = -4.8 .. -5.95, so they rarely meet, but a customer walking in can pass through a walker).
* Children have no school uniform or bags (the Rocketbox kids as they are); the uncle's newspaper and the real umbrella arm need the
  extra library (high only, `crowdExtra`).


## Skills used

`three-best-practices` (draw-call budget, BatchedMesh, instancing, `onBeforeCompile` chunk injection, no per-frame allocation, dispose),
`performance-optimization` (measure first, budgets, before / after on the same machine, CPU throttling), `threejs-gltf-loading`
(GLB structure, sanitised names, why not GLTFLoader + mixers for 20+ people), `shader-programming` (vertex-stage texture fetch,
octahedral normals, blends without branches on per-pixel values), `game-ai` (perceive -> decide -> path -> steer -> animate,
hysteresis, stuck guards, separation by axis instead of all-pairs forces).
