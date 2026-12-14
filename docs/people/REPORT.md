# Tiffin Centre: real people, smooth hands, a living street, and a 30 fps floor

*Shipped 2026-12-14. The plan and contracts are in [PLAN.md](PLAN.md); every stream's own report is in this folder.*

## What was asked
- Proper avatars instead of the home-made procedural people, and proper optimisation of the characters.
- A livelier game, and smooth first-person hands and movement instead of stuttery and laggy ones: "everything real".
- **Never below 30 fps on any PC, even a low-spec laptop**, with the settings to match.

## What changed for the player

**Real people**
- All customers are now motion-captured humans: the six customer kinds and the family's child. So are the tiffin delivery rider, the GHMC inspector and the other players' cooks in co-op.
- They come from Microsoft Rocketbox (MIT licence, credited in [assets.md](assets.md) and `public/models/tiffin/LICENSE-rocketbox.txt`).
- There are 20 Hyderabad-street avatars:
  - kurta and skullcap uncle, abaya and hijab, white dupatta;
  - auto drivers in khaki, office workers, students, kids.
  - 12 of them had their skin and hair recoloured, and each recolour was checked by eye.
- 46 mocap clips, with a version for each sex.
- Every person comes in a full version and a light phone version: 2,500 triangles, 512 px textures.

**Behaviour**
- Customers walk in with the walk timed to their ground speed, so their feet do not slide. Gone are the old eased slide and the whole-body hop.
- They glance at the menu and greet the cook.
- While waiting they use their phones, read the newspaper, fidget, and grow visibly impatient as their patience drains.
- They eat from the plate (hand to mouth), drink chai from the glass and hold out the note to pay.
- They nod at a good plate and frown at a burnt one. Happy customers wave goodbye; angry ones shake their heads and storm off.
- Events change what they do: in rain they put up umbrellas, at cricket they cheer, at festivals they clap or dance, in a power cut they look up.
- A family's parent and child react to each other, and neighbours chat.
- Under the hood: a utility-AI "brain" with hysteresis and cooldowns, so nobody flip-flops and nobody fidgets in sync. See [brain.md](brain.md) and [runtime.md](runtime.md).

**First-person hands** ([hands.md](hands.md))
- Root causes:
  - the hand teleported between action segments;
  - the sway followed the per-frame look delta, so it depended on frame rate;
  - tools popped in and out;
  - the head swung back too hard;
  - online, the hands waited for the server's round trip.
- Fixes:
  - critically damped transitions;
  - sway driven by angular velocity;
  - tools that grow into and out of the palm;
  - a head spring with caps on speed and acceleration;
  - online actions and walks predicted on tap.
- Real skinned hands, textured, are 25-35% cheaper than the old ones.
- Peak wrist speed fell from 40-57 m/s (teleports) to about 3 m/s (a human reach). Tool pops fell from 360 a run to 0. The sway is identical at 30 and 144 fps.
- A second walk is no longer held back up to 1 s by the HUD.

**Street** ([crowd.md](crowd.md), [traffic.md](traffic.md))
- **Pedestrians:** real people drawn in one batch from vertex-animation textures.
  - Their feet stay planted. They stop at the shops, walk in chatting pairs and hold umbrellas in the rain.
  - They wait at the kerb and cross at the zebra in gaps in the traffic.
- **Traffic:** follows the car ahead the way real drivers do (IDM), and changes lanes with indicators. Two-wheelers filter between cars, and the bus pulls over at its stop.
  - Vehicles brake and squat, scooters lean, wheels spin at the right speed, brake lights work.
  - There are recognisable Bajaj autos, scooters, motorbikes and a TSRTC bus, all in the same two draw calls as before.

**Settings** (Tiffin settings menu)
- Graphics: Auto / Minimum / Lite / Low / Medium / High. "Auto keeps at least 30 fps."
- Frame cap: Unlimited / 60 / 30. "30 saves battery."
- **Show FPS**: a small counter so anyone can check the frame rate.

## The 30 fps floor ([perf-floor.md](perf-floor.md), [gov-fix.md](gov-fix.md), [floor-cpu.md](floor-cpu.md), [floor-hitch.md](floor-hitch.md), [cpu-floor.md](cpu-floor.md))
- **New `min` tier:** a plainer picture and the cheapest settings on every knob.
- **New floor rule in the shared governor** (opt-in; Autowala keeps its old behaviour):
  - it reacts within about a second;
  - it never oscillates;
  - it knows about vsync and frame caps (tested at 50, 59.94, 60, 75, 100, 120 and 144 Hz).
- **The start tier comes from a probe**, so a weak laptop starts low instead of as a slideshow.
- **The biggest savings:**
  - GPU-skinned people replace CPU-rewritten meshes: 4 draws a customer instead of 8-20, and 0.65 ms of people CPU instead of 2.3 ms.
  - The HUD had been as costly as the whole 3D frame on a slow CPU; it was cut down.
  - Matrices are updated only for what is visible.
  - A resolution step no longer resizes the canvas: it used to freeze the picture for 180-740 ms.
  - No shader program is compiled during play.

### Measured: busy shift (level 9, rush, rain, bot), 60 s from 10 s after the reveal, quiet laptop, production builds
`node scripts/perf/lowspec.mjs` on the dev laptop's integrated AMD GPU. Pass = mean ≥ 30 fps, p95 ≤ 33.3 ms, no frame over 100 ms.

| machine | build | fps | p95 | frames > 100 ms | worst frame | verdict |
|---|---|---|---|---|---|---|
| A: integrated GPU, 1536x864 | before (main) | 75.7 | 20.2 ms | 2 | **4,462 ms** (shaders compiled mid-shift on a tier switch) | fail |
| | **after** | **114.8** | **14.8 ms** | **0** | **41 ms** | **PASS** |
| B: the same with the CPU 4x slower (an old dual-core laptop) | before (main) | 19.1 | 113 ms | 123 | 298 ms | fail |
| | **after** | **47.9** | **38.1 ms** | **0** | **84 ms** | mean and the 100 ms rule pass; p95 is 4.8 ms over |

Strict shader census: 112 programs at the reveal, **0 after it**.

Real-browser runs with vsync on (60 and 75 Hz emulated in the page, plus the laptop's real 144 Hz screen):
- no floor breach and no forced tier change;
- a 30 cap on 75 Hz holds 37.5 fps, where the old rule slid all the way to `min`.

## Found by independent review before the deploy, all fixed ([review-fix.md](review-fix.md), [gov-fix.md](gov-fix.md))
Three cold reviewers read the whole change. What they caught, which no test had:
- **Critical:** quitting after the street crowd was ready crashed to the error screen. The cause was a double dispose. Teardown now runs every step even if one fails.
- **High:** the real hands rendered white in production, because the site's security policy blocked their texture path.
- **High:** the loading screen could wait forever on a slow or stalled people download. It now gives up after 10 s (16 s if the download is moving), falls back to the procedural people, and quitting cancels everything.
- **High:** the floor rule counted vsync-rounded 33.3 ms frames, and capped frames on 75 or 100 Hz displays, as failures. It would have pushed healthy PCs down tier after tier, with frozen-picture switches and 7-day bans.
- **Smaller:**
  - a slow-CPU start was stuck at half resolution;
  - lost tier promotions;
  - old settings were not migrated;
  - fingers curled further after each rebuild;
  - customers could not be tapped while walking in;
  - a leaving customer overlapped the next one;
  - glitches in online prediction;
  - a small texture leak;
  - debug URL parameters were restricted to the same site.

## Still open (honest)
- **Machine B p95** is 38 ms against 33.3. The mean is 48 fps and no frame exceeds 100 ms. What is left is the cost per person with 5-6 customers at the counter, on the main thread at 4x.
- **Software rendering** (a PC with no working GPU driver, emulated with SwiftShader) is far below 30 fps even on `min` at half resolution. This needs a real GPU; the picture-cost levers are exhausted.
- **Not tried:** real phones, Safari, Firefox, real 60/75 Hz panels, a real old laptop, and machine D (1440p) on the final build. The earlier perf-floor build managed 30.5 fps there.
- **Looks:**
  - a session uses the 10 avatars it preloads (not all 20);
  - the nod, headshake and point are stand-in takes;
  - the angry farewell is slowish;
  - vehicle riders are still simple figures;
  - the traffic's horn events are not wired to audio (the ambience plays its own horns).
- **Mid-session tier switches** do not rebuild the street or the crowd.
- **Repository size:** git history grew by some tens of MB from the asset rebuilds.

## Where things are
- **Code:**
  - people: `src/games/tiffin-centre/people/`
  - hands: `models/viewmodel.js`, `models/hands-real.js`
  - street: `scene/street.js`, `scene/traffic*.js`, `people/crowd*.js`
  - governor: `src/platform/gfx/`
  - tiers: `scene/quality.js`
- **Assets:** `public/models/tiffin/` (built by `scripts/people/`, checked by `node scripts/people/check.mjs`).
- **Perf harness:** `scripts/perf/`; `lowspec.mjs` runs the floor test, `vsync-floor.mjs` the vsync check.
- **Pictures:** `docs/people/final/` (min at scale 1 and 0.5, medium at 13:00 and 19:30) and each stream's folder.
