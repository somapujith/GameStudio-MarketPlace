# Tiffin Centre: real people, smooth hands, lively street

**Owner's request (2026-12-14):** the characters look home-made ("like Claude made"). Give them proper avatars, proper optimisation,
make the game feel lively; the first-person hands and the movement are stuttery and laggy. Smooth, more playable, believable
behaviour, better movement, "everything real". Use the game-dev skills installed in `.agents/skills/` (read the SKILL.md files named
in your brief; they target three.js r187, which is what this repo pins).

## What is wrong today (diagnosed)

- **People are procedural mannequins**: ~70 small meshes per person (`models/person.js`, `bodies.js`, `limbs.js`), limbs rewritten on
  the CPU every frame and copied into packed dynamic buffers (`models/pack.js`). Expensive on the CPU and it still looks home-made.
- **Customers do not walk**: `scene/sync.js` slides them along an eased lerp (1.5 s in, 2.2 s out) while `gait()` bobs the whole body
  with `abs(sin)`: a hopping mannequin, feet sliding. Leaving is a hop / a stomp then a slide.
- **Hands snap**: `models/viewmodel.js` blends only idle <-> action (`actW`); when one action segment hands over to the next (pour ->
  spread -> flip) the target jumps and the hand teleports. The head-turn sway is driven by the per-FRAME look delta (`setLookDelta`,
  then `*= 0.5` per frame): frame-rate dependent and jittery when frame times vary.

## The plan

Real, MIT-licensed, motion-captured humans: **Microsoft Rocketbox** (`github.com/microsoft/Microsoft-Rocketbox`, MIT, 115 rigged
avatars, ~7.3k triangles each, one shared 80-bone `Bip01` skeleton with face bones, 2 materials (body, head), and ~400 mocap clips).
GPU skinning replaces the CPU limb rewrite. One shared skeleton means every clip plays on every avatar.

Streams (each in its own git worktree under `A:\Coding\Projects\GameHub-wt\`, branch `people/<stream>`, cut from `people/base`):

| stream | branch | owns (only edit these) | needs |
|---|---|---|---|
| assets | `people/assets` | `scripts/people/**`, `public/models/tiffin/**`, `docs/people/assets.md`, `docs/people/assets/**` | - |
| runtime | `people/runtime` | `src/games/tiffin-centre/people/**` (except brain*), `scene/sync.js`, `scene/loader.js`, `scene/index.js`, `models/index.js`, `models/characters-index.js`, `models/inspector.js`, `docs/people/runtime.md` | assets (milestone 1), brain |
| brain | `people/brain` | `src/games/tiffin-centre/people/brain*.js`, `people/locomotion*.js`, `docs/people/brain.md` | - |
| hands | `people/hands` | `models/viewmodel.js`, `models/toolhost.js`, `scene/vm.js`, `scene/rig.js`, `scene/camera.js`, `docs/people/hands.md` | assets (hands.glb) for phase 2 |
| crowd | `people/crowd` (wave 2) | `scene/street.js`, `scene/street-*.js`, new `people/crowd*.js`, `docs/people/crowd.md` | assets |

Shared files that are NOT yours: leave them alone and tell the coordinator what you need.

## Asset contract (stream `assets` produces, everyone consumes)

All under `public/models/tiffin/` (served at `/models/tiffin/...`). Licence text of Rocketbox ships next to the files
(`public/models/tiffin/LICENSE-rocketbox.txt`) and is credited in `docs/people/assets.md`.

- `people/manifest.json`
  ```json
  { "version": 1, "source": "Microsoft Rocketbox (MIT)",
    "avatars": [ { "id": "uncle-kurta", "src": "Male_Adult_15", "sex": "m", "age": "adult|elder|child", "height": 1.78, "hip": 0.95,
                   "roles": ["uncle", "pedestrian"], "looks": "white kurta, skullcap, beard", "skin": "recoloured|original",
                   "files": { "hi": "people/uncle-kurta.glb", "lo": "people/uncle-kurta.lo.glb" }, "tris": { "hi": 7292, "lo": 3000 }, "bytes": { "hi": 0, "lo": 0 } } ],
    "clips": { "walk": { "lib": "core", "loop": true, "dur": 1.2, "speed": 1.01, "src": { "m": "m_walk_neutral_01", "f": "f_walk_neutral_01" } } },
    "libs": { "core": { "m": "anims/m-core.glb", "f": "anims/f-core.glb" }, "extra": { "m": "anims/m-extra.glb", "f": "anims/f-extra.glb" } },
    "hands": "hands.glb" }
  ```
- **Avatar GLB** (`people/<id>.glb` hi, `people/<id>.lo.glb` lo): one SkinnedMesh (body + head primitives, an alpha-tested primitive only
  if the avatar has hair cards / lashes), the Rocketbox `Bip01 *` bone names unchanged (80 bones incl. face bones: `Bip01 MJaw`,
  `Bip01 L/REyeBlinkTop`, `Bip01 L/RMouthCorner`, `Bip01 L/ROuterEyebrow` ...). **No animations inside.** Root transform identity:
  metres, Y up, the person FACES +Z, feet on y = 0 (the 0.01 cm scale and the -90 degree turn of the FBX import are baked).
  No vertex colours. hi: colour maps 1024 px (body and head), normal maps 512; lo: colour 512, no normal maps, decimated to ~3k tris.
  WebP or JPEG. metalness 0, roughness ~0.7 (or derived from the specular map), no other channels.
- **Animation libraries** (`anims/{m,f}-{core,extra}.glb`): the same skeleton (bones only), animations named by the LOGICAL clip name
  below. Channels: quaternion rotations of body bones only (no face bones, no `*Nub` bones, no scale tracks); translation only on
  `Bip01 Pelvis`, in metres in the normalised rig space. 30 fps for locomotion and gestures, 20-24 fps for idles; long clips trimmed to a
  clean loop of <= 10 s. Locomotion clips are IN PLACE (the Rocketbox `motextr_xy` versions) with their ground speed (m/s) measured from
  the `MotionExtractionHelper` and written to `manifest.clips.<name>.speed`.
- **Hands** (`hands.glb`): both forearms and hands of a short-sleeved avatar (skin recoloured to a warm South Asian brown), skinned to the
  `Bip01 L/R UpperArm, Forearm, Hand, Finger*` bones, rest pose, metres, root identity, no animations.
- Budgets: avatar hi <= 0.7 MB, lo <= 0.3 MB; all four animation libraries together <= 4 MB; download for a `high` session <= 12 MB,
  `lite` <= 5 MB.
- People must read as a **Hyderabad street** crowd: prefer the avatars that already look South Asian / Hyderabadi (kurta + skullcap
  `Male_Adult_15`, abaya + hijab `Female_Adult_10`, white dupatta `Female_Adult_06`, salwar + dupatta `Female_Child_02`, `Male_Adult_17`,
  `Male_Adult_04`, `Business_Female_01`, `Female_Adult_11`, `Delivery_Male_01`, `Male_Child_02` ...); recolour skin (and hair to black /
  grey) for the others, offline, with a skin mask; never ship a recolour you have not looked at.

### Logical clip vocabulary

`core` (loaded with the game): `idle`, `idle2`, `wait`, `look_around`, `impatient`, `angry_idle`, `walk`, `walk_slow`, `walk_fast`,
`turn_l90`, `turn_r90`, `turn_180`, `talk`, `listen`, `nod`, `headshake`, `wave`, `cheer`, `clap`, `laugh`, `drink`, `phone_text`,
`work_table`, `work_mid`, `point`.
`extra` (lazy, after the reveal): `run`, `shake_leg`, `scratch_head`, `touch_face`, `yawn`, `stretch`, `cough`, `dust`, `phone_talk`,
`drink_idle`, `newspaper`, `umbrella`, `bag`, `documents_check`, `documents_note`, `talk_excited`, `talk_angry`, `shrug`, `thoughtful`,
`dance`, `crouch`.
(Each maps to `m_<rocketbox name>` / `f_<rocketbox name>`; the asset stream picks the best take and records it in `manifest.clips`.)

## Runtime contract (stream `runtime`)

`src/games/tiffin-centre/people/` (three.js; node-safe where possible for vitest):

- `loadPeople({ tier, base = '/models/tiffin/' }) -> Promise<PeopleLib>`: manifest + core libraries; extra libraries and avatar files on
  demand, cached; ONE `GLTFLoader`. `lib.spawn(avatarId | { role, seed }, opts) -> Person`.
- `Person` is a superset of the old customer / avatar API so `scene/sync.js` changes stay small:
  `{ group, height, setMood, setPatience, setExpression, setSpeaking, lookAt, update(dt, t), dispose, triangles }` plus
  `play(intent)` (see brain), `setMotion({ speed, turn })`, `hold(side, object3D | null)` (a prop in the hand bone), `bone(name)`.
- `SkeletonUtils.clone` per person, one `AnimationMixer` per person, shared clips, cross-fades >= 0.25 s (never a pop), locomotion clip
  `timeScale = speed / clip.speed` (no foot sliding), head / eyes look-at on bones AFTER the mixer with limits and damping, blink /
  speech / smile / frown on the face bones.
- One material program for every avatar (same material class and defines; only textures differ) + its skinned shadow program, compiled
  while the loading screen is up: `scripts/perf/tf-census.mjs --strict` must still pass (no program after the reveal).
- The old procedural people stay as the fallback when the files fail to load (offline, a 404), never mixed into the same crowd.

## Brain contract (stream `brain`, pure JS, no three, fully unit-tested)

`createBrain({ role, kind, seed, sex, age, traits }) -> brain`; `brain.update(dt, ctx) -> intent` (the same object every call, no
allocation per frame):
- `ctx = { phase: 'arrive'|'wait'|'eat'|'pay'|'leave'|'idle'|'walk'|'work', mood, patience 0..1, served, quality, speaking,
  events: { rain, power, cricket, festival } (0..1), companions: [...], cook: { x, z }, self: { x, z, yaw }, t }`
- `intent = { base: clip (looping), gesture: clip|null (one-shot, then back to base), gestureId (changes when a new one starts),
  fade: s, speed: m/s (locomotion), gaze: 'cook'|'plate'|'menu'|'street'|'friend'|'phone'|'down'|null, gazeX/Y/Z (world, optional),
  face: { smile, frown, brow, talk }, props: { right: 'phone'|'glass'|'umbrella'|'note'|'bag'|'paper'|'clipboard'|null, left: ... } }`
- Utility-scored idle selection with hysteresis and cooldowns (no flip-flop, no two customers doing the same fidget in sync), mood /
  patience escalation (calm -> looks at phone / around -> shifts weight, sighs -> impatient -> angry), reactions to being served, to the
  quality, to events (rain: umbrella or hurry; cricket: cheer; festival: clap / dance; power cut: look up), social (family parent <->
  child, neighbours chatting), greeting the cook on arrival, a wave goodbye when happy, a headshake when angry.
- `locomotion.js`: a path between two points with a human speed profile (accelerate ~1 m/s^2, cruise 0.9-1.4 m/s per person and
  age, decelerate into the spot), turns in place for > 60 degrees (`turn_*` clips) and gentle arcs otherwise; `sample(t) -> { x, z,
  yaw, speed, turning }`. Arrival takes as long as the walk takes (the HUD does not wait for it).

## Rules for every stream

- Work ONLY in your worktree, with absolute paths (`Set-Location` into it in PowerShell). Never touch `A:\Coding\Projects\GameHub`
  (shared checkout: other sessions) except to read.
- Commit early and every 30-40 minutes on your branch (small commits, clear messages, the `Co-Authored-By: Claude Opus 5.5
  <noreply@anthropic.com>` trailer). Never push, never merge into main: the coordinator merges.
- Never wait for the user. If a tool call or an edit is refused, switch method or skip it and write it down; do not stop.
- Do NOT download or run npm packages that are not already in `node_modules` (no `npx <new package>`). Tools available: Blender 5.3
  (`C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`, `-b --factory-startup --python`), Python 3.11 with numpy and PIL
  (run with `-I`), Node 24, the repo's `node_modules` (three 0.187, vite, vitest, sharp). Downloads from `raw.githubusercontent.com`
  / `gh api` for Rocketbox are fine; keep raw downloads in your own scratch folder, not in the repo.
- vitest and vite: run them from PowerShell (`npx vitest run <files>`), never from Git Bash (every test fails there with
  "reading 'config'"). Full suite: `$env:CI=1; npx vitest run`.
- Never kill processes by name (other sessions run vite / Chrome / wrangler). Stop only what you started, by id.
- Ports: each stream has its own (vite, Chrome debug): assets 5811 / 9811, runtime 5813 / 9813, hands 5812 / 9812, crowd 5814 / 9814,
  brain none. The perf harness (`scripts/perf/`) takes a machine-wide lock for GPU measurements; follow its README.
- Proof, not claims: screenshots (`docs/people/<stream>/`), numbers from the perf harness on the real GPU, tests. Write your report
  in `docs/people/<stream>.md`: what changed, how it was measured, what is still open (honestly).

## HARD REQUIREMENT (owner, 2026-12-14): never below 30 fps on any PC, even a low-spec laptop

"I want minimum 30 FPS in any PC even at a low spec laptop ... do settings accordingly." Every stream's work is judged against this.

- **Pass criterion** (perf-floor stream builds the harness, every stream uses it before its final report): after the game has settled
  (<= 10 s after the reveal) and over 60 s of a BUSY shift (a full queue of customers, the street running, rain on), mean fps >= 30
  AND p95 frame time <= 33.3 ms AND no frame over 100 ms, on each of these machines:
  - **A** this laptop's real integrated GPU (AMD Radeon, Chrome/ANGLE D3D11), 1536x864 @ 1.25, Auto graphics;
  - **B** the same + CPU throttled 4x through the DevTools protocol (`Emulation.setCPUThrottlingRate`): an old dual-core laptop;
  - **C** SwiftShader software GL (`--soft`), 1366x768 @ 1, + CPU throttling 2x: the weakest GPUs (Intel HD 4000 class);
  - **D** the real iGPU at 2560x1440 @ 1: a pixel-bound case.
  On a fast machine Auto still aims for 60 fps and the best picture it can hold; on a slow one it gives up picture before frames.
- **The governor protects 30 fps first**: a new floor tier `min` below `lite` (perf-floor owns the definition), dynamic resolution
  down to the floor of the tier, and per-tier BUDGETS for everything that costs per frame. The `lite` 30 fps frame cap goes away (a
  cap at exactly 30 turns every hiccup into a sub-30 frame); a player may still choose a 30 / 60 / unlimited frame cap in Settings.
- **Every stream exposes its cost knobs per tier** in the quality table (`scene/quality.js` `QUALITY`, owned by perf-floor; send the
  knob names and defaults to the coordinator in your report, read them with a fallback default so your branch works before the merge):
  people (`peopleFiles: 'lo'|'hi'`, `peopleShadows`, `peopleFace`, `peopleLookAt`, `peopleFarAnimHz` (animation rate beyond ~12 m;
  near people always every frame), `peopleMax` visible skinned people), crowd (`crowd` count, `crowdFrames`, `crowdFar`), traffic
  (`vehicles`, `vehicleDetail`), hands (`handsReal`), brain (`brainHz`).
- New streams: `perf-floor` (governor, tiers, settings, the low-spec harness), `cpu-floor` (main-thread cost on a throttled CPU: HUD,
  audio, lighting, events, effects), `traffic` (believable traffic movement and vehicles).

| stream | branch | owns |
|---|---|---|
| perf-floor | `people/perf-floor` | `src/platform/gfx/**`, `scene/quality.js`, `capabilities.js`, `adapt.js`, `renderer.js`, `post.js`, `gfx-tweaks.js`, `settings.js`, the Graphics part of `ui/menus/**`, new `scripts/perf/lowspec*.mjs`, the governor / loop lines of `scene/index.js` (isolated commits), `docs/people/perf-floor.md` |
| cpu-floor | `people/cpu-floor` | `ui/hud/**`, `audio/**`, `scene/lighting.js`, `light-*.js`, `weather.js`, `sky.js`, `events-fx.js`, `fx.js`, `highlight.js`, `picking.js`, `tracker.js`, `ops-view.js`, `docs/people/cpu-floor.md` |
| traffic | `people/traffic` | `scene/street-vehicles.js`, `models/street-vehicles.js` (+ tests), `docs/people/traffic.md` (carved out of the crowd stream) |
