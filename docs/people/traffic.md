# Traffic stream: a Hyderabad road that moves like one

Branch `people/traffic` (worktree `GameHub-wt/people-traffic`), cut from `people/base`. Owner's ask: lively, real movement everywhere, with the hard
floor of 30 fps on any PC. Before this stream the traffic was blocky shapes looping at constant speeds, 17 cm above the road, every instance tinted
whole (so the riders' faces took the scooter's colour).

Skills read and used: `game-ai` (layers: the model decides, the driver renders; hysteresis and a minimum time in state for lane changes: no
flip-flop; stuck guards: a stalled lane change gives up after 2.5 s), `physics-tuning` (fixed 30 Hz step with an accumulator, interpolated
rendering, a frame-rate probe as a test: 30 / 144 / ragged fps give identical traffic), `game-feel` (springs with a little overshoot for the
suspension, lean and bumps, nothing that never returns to rest, restraint: a horn budget), `three-best-practices` (`geometry-batched-mesh`,
`draw-call-optimization`, `render-avoid-allocations`: no allocation per vehicle per frame, `geometry-lod`), `performance-optimization`
(measure on the real GPU, before / after, a CPU throttled 4x).

## 1. What changed (files)

| file | what |
|---|---|
| `scene/traffic-sim.js` (new, pure JS) | the model: car following, lane changes, the bus stop, people and the cow as obstacles, suspension / lean / wheels / bumps, lamps, sound events, the crowd queries |
| `scene/traffic.js` (new) | binds the model to instances in the street's two existing BatchedMeshes; tier knobs; the public API |
| `scene/street-vehicles.js` (rewritten) | the shapes at three detail levels, seated riders, `tintMask()`; the old API (`auto()`, `bike()`, `car()`, `bus()`, `bicycle()`, walker parts) still works |
| `scene/traffic-sim.test.js`, `scene/traffic.test.js`, `scene/street-vehicles.test.js` | 14 + 8 + 6 tests |
| `scripts/perf/tf-traffic.mjs` (new) | street / traffic CPU per frame on the real GPU, at normal speed and with `Emulation.setCPUThrottlingRate` |
| `scripts/perf/tf-traffic-bench.mjs` (new) | the same per-call cost in node (V8), per tier, against the old loop |
| `scripts/perf/tf-traffic-studio.html` + `.mjs` (new) | the garage: every shape drawn the way the street draws them, screenshotted |
| `scene/street.js` (crowd stream's file, two isolated commits `fae151d`, `6b31fa0`) | see section 7 |

`models/street-vehicles.js` (the detailed street props: the delivery rider's scooter, the catalogue's auto / motorbike) is unchanged: the moving
traffic never used it.

## 2. The model (`traffic-sim.js`)

Two carriageways, left-hand traffic (near side drives -x, far side +x), each a continuous lateral band (a Hyderabad road is not used in lanes):
a vehicle's leader is the nearest thing ahead whose lateral extent overlaps its own plus a passing clearance (0.25 m between four-wheelers,
0.18 m when a two-wheeler is involved), so scooters ride beside a car, filter between lanes, and queue behind a bus that takes a lane and a half.

- **Longitudinal: the ACC model** (Treiber & Kesting: the IDM blended with the constant-acceleration heuristic, so a vehicle that cuts in a little
  close but is not slower makes the driver ease off instead of braking at -9 m/s^2), capped at the free-road acceleration, the free term never
  braking harder than b above v0. Ballistic integration (never backwards).
- **Lateral: MOBIL-style lane changes.** Incentive = acceleration gained + politeness x what the new follower loses + a keep-left bias for
  four-wheelers (and a pothole penalty for two-wheelers and autos: they dodge the potholes); safety = the new follower never brakes harder than
  b_safe and the gaps stay above 0.6 s0. Decisions every 0.45-0.95 s per driver, a 1.5-6 s cooldown after a change. Cars, autos and buses that
  indicate (85 / 45 / 100 % of drivers; 25 % of two-wheelers) put the indicator on 0.6-1.3 s before moving. The move is a quintic path whose
  lateral speed is limited to 0.3 x the forward speed (no crabbing at a standstill), held while anything is beside it, given up after 2.5 s
  (it then stays where it is). Two-wheelers and autos weave a few centimetres (cosmetic: decisions use the position without the weave).
- **Bus**: pulls in towards the kerb with the left indicator, stops with its nose at the stop (far side x = 11, right across from the stall; near
  side x = -23), dwells 5-9 s (an air-brake `brake` event), indicates right 1.6-2.2 s, pulls out (often with a honk). No bus between 23:00 and 5:00.
- **Autos**: 30 % are empty and crawl along the kerb looking for a fare (62 % of their pace); 65 % of the others carry a passenger.
- **People and obstacles**: `setCrossers([{ x, z, vz?, r? }])` (the crowd: people on or stepping onto the road; where they will be in 1.5 s
  counts) and `setObstacles([{ x, z, r, len }])` (the street: the cow). Near a person within 2.2 m of its path a vehicle's desired speed follows a
  braking curve down to a passing pace (2.6 m/s + 1.6 m/s per metre of clearance); a person in its strip is a stationary leader; a vehicle held up
  by one may decide a lane change from a crawl and edge round it. Drivers honk at a person in the way as readily as at a slow vehicle.
- **Density by hour**: the old activeFrac curve (thin at night, peaks at 9:00 and 18:00) plus an early-morning dip. Vehicles enter and leave only
  at the ends of the road (x = +-52 m), never pop.
- **No overlap, guaranteed**: after every step a vehicle closer than 0.1 m to the one ahead would be put back and slowed (`stats.clamps`). In the
  tests (10 simulated minutes x 3 pool sizes x 3 seeds) and in sweeps up to 22 vehicles at the rush hour it never fires; the smallest gap seen is
  0.2-0.8 m.
- **Frame-rate independent and deterministic**: a fixed 1/30 s step with an accumulator (at most 8 steps a frame), seeded mulberry32. The renderer
  interpolates between the last two steps (`sim.pose(v, alpha)`).
- **What the renderer gets per vehicle**: x, z, yaw (the path tangent), **pitch** (a spring, w = 6-9 rad/s, zeta 0.42, on the measured
  acceleration: the nose dives on braking, squats on accelerating), **lean** (two-wheelers: atan(lateral acceleration / g), so a scooter leans into
  a lane change; four-wheelers roll a little out of it), **wheel angle** (distance / radius, exactly), a **bump** spring (potholes and manholes
  from the street's decals: a drop and a rebound per axle plus a pitch kick), **brake** (decelerating > 0.6 m/s^2, or held at a standstill, 0.4 s
  hold so it does not flicker), **indicator** blink (1.5 Hz).

Parameters (`TYPES`): metres, seconds, m/s.

| type | length x width | v0 (+-) | a | b | T | s0 | lane-change threshold / politeness | indicates | pitch / lean |
|---|---|---|---|---|---|---|---|---|---|
| auto | 2.65 x 1.30 | 8.3 (12 %) | 1.2 | 2.0 | 1.0 | 1.1 | 0.12 / 0.05 | 45 % | 0.011 rad per m/s^2, w 7 |
| scooter | 1.80 x 0.70 | 9.2 (15 %) | 1.8 | 2.6 | 0.8 | 0.9 | 0.08 / 0 | 25 % | 0.009, leans |
| motorbike | 2.00 x 0.74 | 10.4 (15 %) | 2.2 | 2.8 | 0.7 | 0.9 | 0.08 / 0 | 25 % | 0.009, leans |
| hatchback | 3.60 x 1.55 | 9.8 (10 %) | 1.6 | 2.4 | 1.2 | 1.6 | 0.20 / 0.25 | 85 % | 0.006, rolls 0.018 |
| bus | 11.0 x 2.50 | 7.8 (8 %) | 0.9 | 1.6 | 1.5 | 2.2 | keeps to the kerb lane | 100 % | 0.004, rolls 0.012 |
| bicycle | 1.75 x 0.60 | 4.2 (12 %) | 0.8 | 1.6 | 1.0 | 0.8 | 0.15 / 0.3 | never | 0.004, leans |

The fleet for a pool of n (`fleetFor`): a bus from 4 (two from 18), a bicycle from 9, the rest 28 % autos, 27 % cars, two-wheelers the remainder
(45 % of them motorbikes), interleaved so any prefix is a mix. Mean speed at noon ~23 km/h, at the 18:00 rush ~17-21 km/h (pool 16-20).

## 3. The queries for the crowd, and the sound events

`street.traffic` (returned by `createStreet`):

- `clearAhead(x, z0, z1, seconds = 4, margin = 1) -> boolean`: no vehicle reaches x (its nearest end within `margin` m) in the strip z0..z1 within
  `seconds`, counting that a vehicle may accelerate to its desired speed (a stopped one is still a hazard). Use it before stepping off the kerb.
- `timeToArrival(x, z0, z1, margin = 1) -> seconds` (0: one is there now, Infinity: none coming).
- `setCrossers(list)`: the people on the road this frame (`{ x, z, vz?, r? }`; pass the same array every frame, or null). The traffic slows,
  stops, edges round, honks.
- `seatMatrix(i, 'rider' | 'pillion' | 'passenger', outMatrix4) -> boolean`: where a seated person goes on vehicle i, for a crowd stream that
  brings its own riders; `createTraffic({ riders: false })` leaves this module's riders out (the anchors stay).
- Sounds: `traffic.onSound(fn)` (or the `onSound` option of `createTraffic`); `fn({ type, kind, id, x, y, z, v, strength })`:
  `honk` (`count`: 1-3 beeps; blocked for a while, somebody cut in, a person in the way, overtaking, a bus pulling out; a street-wide budget of one
  every 3 s on average, three saved up), `brake` (deceleration past 3 m/s^2, strength = decel / 7; the bus at its stop: `air: true`), `rev`
  (pulling away from a standstill, a two-wheeler starting an overtake). Positions are world metres, y = 0.9. Measured over 10 minutes at pool 16:
  ~10 honks / 2 brakes / 2.5 revs a minute at noon, ~15 / 2.6 / 4 at the 18:00 rush (3.8 vehicles in view at noon, 5 at the rush). Nothing is wired to `audio/**` (another stream's): the audio
  layer attaches with `scene.debug.street.traffic.onSound(fn)` or the runtime passes it on.

## 4. The shapes (`street-vehicles.js`)

One merged, vertex-coloured, non-indexed geometry per vehicle type for the shared body material (MeshStandardMaterial, vertex colours) and one for
the shared lamp material (MeshBasicMaterial), split into **run** (head + tail lamps), **brake**, **indicator left / right** parts. Rounded panels come
from extruded side profiles (the auto's nose, the car's body and greenhouse, the bus' body with its wheel arches) and one-segment rounded boxes.

- **Auto-rickshaw** (Bajaj RE): curved nose narrowing to the round headlamp, arched canopy on pillars with rolled-up side curtains, open sides,
  the rear bench and backrest, the driver in khaki with his hands on the bar, the mechanical meter with its red "for hire" flag on the left, the
  spare wheel on the back, the yellow commercial plate. Two liveries: yellow body / black canopy and green body / yellow canopy (one in three),
  the second made by repainting the first's vertices (not built twice).
- **Scooter** (Activa class): leg shield, step-through floor, bulbous rear body, alloy wheels (5 arms that show the spin), mirrors.
- **Motorbike** (100 cc commuter): tank and side panels, engine with fins, exhaust along the right, raked fork, spoked wheels, chain guard.
- **Hatchback**: extruded body with real wheel arches, the greenhouse with tumblehome, the roof panel, A / B / C pillars, bumpers, grille, plates,
  mirrors, door lines, a high-mounted stop lamp.
- **City bus** (TSRTC red): red body (tinted) with a cream belt, a dark window band with red pillars, two doors on the kerb (left) side, the lit
  amber route board, mirrors on arms, interior light through the windows at night.
- **Bicycle**: the black roadster with a carrier and a brown saddle, spoked wheels.
- **Seated people**: a two-wheeler rider (helmet, shirt tinted), a woman riding pillion side-saddle (sari tinted, a bun, hand on the rider's
  shoulder; on 30 % of two-wheelers), the cyclist, the auto passenger. Riders and cyclists have a second pose with the left foot on the road,
  shown while the vehicle is stopped (it leans 5 degrees onto the foot). Seat anchors per type (`seats`).
- **Wheels** are separate instances from detail 1 up (axle along z, symmetric), turned by the model's wheel angle; at detail 0 they are baked into
  the body (static). The parked scooters on the footpath use the new scooter, leaning on its side stand, lamps off (a red reflector).

Triangles (body + its wheels; riders separately):

| detail | auto | scooter | motorbike | hatchback | bus | bicycle | rider |
|---|---|---|---|---|---|---|---|
| 0 (min, lite) | 1 308 | 460 | 776 | 616 | 872 | 652 | 504-576 |
| 1 (low, medium) | 4 200 | 1 758 | 2 190 | 3 078 | 4 144 | 1 812 | 1 080-1 140 |
| 2 (high) | 5 828 | 2 506 | 3 254 | 3 886 | 5 164 | 2 468 | 1 572-1 704 |

The old shapes: auto 2 084, scooter with rider 1 980, car 740, bus 2 616, bicycle 844. Lamps are 12-228 triangles a part. Building all the shapes of
one detail level takes 35 ms (detail 0) to 100-160 ms (detail 2) on this laptop, at load time (the old ones: ~90 ms).

`tintMask(material)`: the per-instance colour reaches only the parts painted white (uv.x = 1). The street's old patch replaced
`vColor.xyz *= instanceColor.xyz` in `onBeforeCompile`, which never matched (the chunk is still an `#include` there, and r187 writes
`vColor *= getBatchingColor(...)` for a BatchedMesh): every instance was tinted whole. The new patch replaces `#include <color_vertex>` with
r187's chunk, masked, for both the instanced and the batched paths (a test pins r187's chunk text). One program as before (cache key
`tc-tintmask2`).

## 5. Tier knobs

`trafficKnobs(QUALITY[tier])` reads `vehicles` (pool size, 4-32) and `vehicleDetail` (0-2) **when the table has `vehicleDetail`** (the two arrive
together); until then `vehicles` still holds the old per-kind formula's input (lite 0, low 4, medium 8, high 12), so the tier is recognised by its
`decor` and gets these defaults. Recommended values for `scene/quality.js` (perf-floor):

| tier | vehicles | vehicleDetail | body instances (bodies + wheels + riders) | lamp instances | body triangles if every instance were drawn |
|---|---|---|---|---|---|
| min | 8 | 0 | 16 | 32 | 10.8 k |
| lite | 10 | 0 | 21 | 37 | 13.9 k |
| low | 12 | 1 | 59 | 45 | 48.9 k |
| medium | 16 | 1 | 79 | 61 | 65.7 k |
| high | 20 | 2 | 99 | 77 | 113.6 k |

Instances off the road, riders not riding and lamps not lit are hidden (`setVisibleAt`: not in the multi-draw at all); the batch culls the rest
per instance against the frustum. About a third of the active vehicles are in view at a time (the road is 104 m long, the view of it ~25 m).

## 6. Measured (before = `people/base`, after = this branch; dev laptop, AMD Radeon iGPU, Chrome / ANGLE D3D11, production builds)

**Draw calls and programs** (medium, practice level 1, three customers in view, `tf-probe.mjs --js tf-draws.probe.js`; `tf-census.mjs --strict`):

| | before | after |
|---|---|---|
| main-pass draw calls / with the shadow pass | 154 / 192 | 153 / 191 (customers differ by a draw) |
| shader programs at the reveal / created after it (45 s on the GPU; 60 s on SwiftShader, final build) | 112 / 0 | 112 / 0 (`--strict` exit 0) |
| the street's body batch: instances owned / submitted in a frame | 34 / 12-17 | 110 / 29-43 (still 1 multi-draw call) |
| the street's lamp batch | 16 / 5-8 | 67 / 8-11 (1 call) |

The traffic still costs exactly the two multi-draw calls it had (both batches existed before); no new material, no new program (the body
material's program is replaced by the tint-masked one, same count).

**CPU per frame** (V8, `node scripts/perf/tf-traffic-bench.mjs`: the real `createTraffic` + `createInstanceBatch` objects, 4 200 frames at 60 fps,
median of 7 runs; the batch culling is three's `_updateDrawParameters`, what it runs in `onBeforeRender` every frame):

| tier default | traffic.update, quiet machine (2 runs) / loaded (1 run) | batch culling | instances drawn (body + lamp) |
|---|---|---|---|
| min (8, detail 0) | 9 / 8 us | 2 us | 3 + 3 |
| lite (10, detail 0) | 10-14 / 43 us | 1-3 us | 3 + 3 |
| low (12, detail 1) | 12-14 / 49 us | 3-6 us | 10 + 2 |
| medium (16, detail 1) | 14-16 / 45 us | 4-9 us | 26 + 11 |
| high (20, detail 2) | 17-19 / 68 us | 4-8 us | 36 + 16 |
| **old loop**, 9 / 14 vehicles | 1.6-2.1 / 2.2-2.5 us (loaded: 4 / 5) | 1-3 us | |

The model itself is ~7 us per 30 Hz step at 16 vehicles (profiled: integrate 29 %, the leader search 9 %), so ~4 us per 60 fps frame; the rest is
the ~15 matrix writes per vehicle (body, 2-4 wheels, riders, lamps). The traffic now costs ~8x the old constant-speed loop: with the CPU throttled
4x that is 0.06-0.2 ms of a 33 ms frame at medium (0.2-0.6 %). This laptop was shared with five other streams' builds and benchmarks all night:
absolute numbers move by 2-3x with the load, the ratios hold.

**In the page, with `Emulation.setCPUThrottlingRate`** (`scripts/perf/tf-traffic.mjs`: street.update and traffic.update wrapped and timed every frame,
plus a 600-call loop, before and after interleaved):

- **Real GPU** (the pairs ran after the report was first written; Chrome / ANGLE D3D11 on the iGPU, 1536x864 @ 1.25, practice level 1, 18:00,
  tier and scale held, 8-10 s per rate, one page per build, interleaved; one "before" medium run failed on a debug-port collision):

  | run | rate | fps (mean ms, p95) before | fps (mean ms, p95) after | street.update per frame before / after | traffic.update per frame after |
  |---|---|---|---|---|---|
  | medium | 1x | 32.9 (30.4, 56) | 32.1 / 30.1 (31.2 / 33.2, 59 / 66) | 0.07 ms / 0.22-0.25 ms | 0.17-0.18 ms |
  | medium | 4x | 22.5 (44.4, 65) | 17.7 / 14.6 (56.3 / 68.6, 118 / 156) | 0.21 ms / 0.81-0.83 ms | 0.48-0.59 ms |
  | lite | 1x | 264 (3.8, 17) | 189 (5.3, 28) | 0.10 ms / 0.61 ms | 0.49 ms |
  | lite | 4x | 25.8 (38.7, 153) | 11.4 (87.6, 395) | 0.21 ms / 0.90 ms | 0.79 ms |

  **Read with care, and re-run before merging.** One page per build and rate on a machine five streams were loading (the lite x4 after-run has a
  p95 of 395 ms and a 731 ms frame: stalls from outside). But the direction is consistent: the after build is slower in every pair, and the
  traffic's per-frame cost measured inside the page (0.17-0.8 ms) is 10-80x what the same page measures for the same call in a tight loop
  (6-95 us) and what node measures. Allocation is not it (~190 bytes a frame, `node --trace-gc`). Unexplained so far: an in-page CPU profile
  (`bench.mjs --profile` style) of `traffic.update` is the next step; candidates are polymorphic property access in the driver (lamp / lit /
  seat objects whose shape changes after creation) and the BatchedMesh texture uploads (the matrices texture is re-uploaded whole every frame
  because some instance moved: 110 + 67 instances, 21 x 21 and 17 x 17 RGBA32F = 7 KB + 4.6 KB a frame, plus the indirect texture). Whatever the
  cause, at medium x4 the traffic's own share is under 1 ms of a frame that was already over 33 ms before this branch; the frame-rate drop in
  the table is larger than that and is partly load.
- SwiftShader runs (no GPU, no lock), before / after interleaved, two pairs each: medium at 640x360 with 1x and 4x throttling, and the PLAN's
  machine C (lite, 1366x768 @ 1, CPU 2x): **both builds run at 1-3 fps** on this laptop's SwiftShader (frame time 0.4-0.9 s, raster-bound), the
  after build no slower than the before one within the noise (C: 1.6 / 1.4 fps before, 1.9 / 1.1 after). The traffic is invisible in those frame
  times; machine C needs perf-floor's `min` tier / resolution floor, not traffic changes.
- What the in-page timers do show: each street batch stays one multi-draw; per frame it submits 29-43 body + 8-11 lamp instances at medium (12-17
  + 5-8 before) and 9 + 4 at lite (5 + 5). Per-call times measured inside a throttled page are not trustworthy for a function this small: the
  throttler pauses the main thread in slices and a pause that lands inside a timed call is counted (one call read 1 s). The node numbers above are
  the cost; x4 throttling multiplies them by about 4.

**Screenshots** (`docs/people/traffic/`, JPEG, HUD hidden, medium, `tf-qa.mjs`; the traffic differs between two shots by nature):
`before-day9 / day13 / dusk19_5.jpg` against `after-*.jpg` (the after shots were taken on the build before the last model fixes, which change no
shape); the garage: `garage-three-d0 / d1 / d2.jpg` (every shape at each detail), `garage-a / b / c-d2.jpg` (close-ups), `garage-a-d2-stopped.jpg`
(riders with a foot down), `garage-three-d1-night.jpg` (lamps only).

**Tests**: `scene/traffic-sim.test.js` (14), `scene/traffic.test.js` (8), `scene/street-vehicles.test.js` (6) pass. Full suite (`$env:CI=1; npx
vitest run`, PowerShell): 480 of 481 files, 8 278 of 8 279 tests; the one failure, `worker/solo.test.js` (a timing check on the server API, not
touched here), passes alone (36 / 36): load on the machine.

## 7. Edits outside my files

`scene/street.js` (the crowd stream's), two small isolated commits:

1. `fae151d` (14 lines in, 45 out): imports `createTraffic` and `tintMask`; the movers block builds `traffic` and adds `traffic.parts` to the same two
   batches (`addKind`), then `traffic.bind(slotsOf)`; the update loop calls `traffic.update(dt, t)` and `traffic.shadows(setShadow, first)`;
   `setLight` calls `traffic.setLight(L, k2)` after setting the lamp material; `dispose` and the return value (`traffic`). The old per-kind
   counts, colours, lanes, loop, wrap and `dims` are gone; `STREET.lanes` is no longer read (still exported). The body material is
   `tintMask(std(...))` instead of the inline patch. Vehicles sit on the road (`y = RD`); they were placed at RD + 0.17.
2. `6b31fa0` (9 lines): the cow block hands the cow's place to `traffic.setObstacles` (null when it is gone), and the cow now walks the way the
   near-side traffic drives (30 -> -30, turned to face -x) instead of head-on into cars queued behind it.

`events-fx.js` (cpu-floor's) still has the old no-op tint patch on the cricket crowd (InstancedMesh): `tintMask()` would fix its faces too
(their skin is tinted by the shirt colour today). Not touched.

## 8. Open issues

- **The knobs need the table**: until perf-floor adds `vehicles` / `vehicleDetail` to `QUALITY` (values in section 5, and a `min` row), the branch
  uses the same values through `TRAFFIC_DEFAULTS` by recognising the tier from `decor`. A `min` tier with a `decor` of its own would get the `lite`
  defaults until then.
- **Nobody calls `setCrossers` yet**: the pedestrians in `street.js` keep to the footpaths (the crowd stream is replacing them). Until the crowd
  calls `setCrossers` / `clearAhead`, the visible yielding in the game is to the cow only. The zebra at x = -8 is not special to the model
  (people crossing anywhere are obstacles; the crowd decides where they cross).
- **Sounds are not heard yet**: the events are emitted, nothing in `audio/**` listens (another stream's); one line in the runtime or the audio
  layer: `street.traffic.onSound((e) => ...)`.
- **Riders are two fixed poses** (riding, foot down): no pedalling, no head turning, hands do not follow the steering. The crowd stream may supply
  real riders: `riders: false` and `seatMatrix()`.
- **No turns**: vehicles only run along the street; nothing turns into or out of the side lane at x = 4 (that needs a path and a junction rule).
- **Headlights light nothing**: the lamps glow (and bloom on medium / high at night) but throw no light on the road: no new light, material or pass was
  allowed. A pool of light under each headlamp would be a new transparent draw.
- **The parked scooters** use detail 2 on every tier (6 x 2 500 triangles, near the camera); `bike(false)` could take the tier's detail if the
  street passed it.
- **`events-fx.js`**: the cricket crowd keeps the old no-op tint patch (faces tinted by the shirt): `tintMask()` fixes it (cpu-floor's file).
- **The 30 fps floor harness** (perf-floor's `lowspec*.mjs`) did not exist on this branch: the CPU / frame numbers above are this stream's own runner
  on machines A and B (and a SwiftShader run like C), before against after, on a laptop shared with the other streams (frame rates move by 20-40 %
  between runs).
- **Possible frame-time regression on the real GPU, unexplained** (section 6): every real-GPU pair read slower after (medium 1x within noise,
  medium 4x 22.5 -> 15-18 fps, lite 1x 264 -> 189, lite 4x 25.8 -> 11.4 in single runs), and the in-page per-frame traffic cost (0.2-0.8 ms) is
  far above its tight-loop cost. Needs repeated interleaved runs and an in-page CPU profile before the merge; until then lowering `vehicles` /
  `vehicleDetail` on lite / min (e.g. 6 / 0) is the safe knob setting.
- **Load time**: building the shapes of one detail level takes 35-160 ms at load (the old shapes ~90 ms); the traffic model's 8 s warm-up adds
  ~5-10 ms.
