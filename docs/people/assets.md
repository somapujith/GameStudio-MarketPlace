# People assets (stream `assets`, branch `people/assets`)

Real, motion-captured humans for Tiffin Centre, built from **Microsoft Rocketbox** (avatars and animations by Microsoft,
<https://github.com/microsoft/Microsoft-Rocketbox>, **MIT licence**, reproduced with a provenance note in
`public/models/tiffin/LICENSE-rocketbox.txt`). Credits: Microsoft Rocketbox avatar library (Microsoft Research, 2020), MIT.
Everything under `public/models/tiffin/` is rebuilt from the Rocketbox sources by `scripts/people/` (Blender 5.3 + Python 3.11
with numpy / PIL + Node); no file there is hand-edited.

Status: **milestone 1 and milestone 2 done** - 20 avatars (17 adults, 3 children) hi + lo, `hands.glb`, the full clip vocabulary
of the contract (25 `core` + 21 `extra`, both sexes), manifest, licence, contract checker, browser QA with screenshots.

## Files and budgets

| what | bytes | budget |
|---|---:|---:|
| 20 avatars hi (`people/<id>.glb`) | 360,816 - 642,764 each, 9,720,176 total | 700,000 each |
| 20 avatars lo (`people/<id>.lo.glb`) | 143,632 - 177,784 each, 3,081,848 total | 300,000 each |
| `anims/m-core.glb`, `f-core.glb`, `m-extra.glb`, `f-extra.glb` | 891,208 + 833,984 + 754,464 + 783,596 = 3,263,252 | 4,000,000 |
| `hands.glb` | 107,712 | (none set; checker uses 400,000) |
| `people/manifest.json`, `LICENSE-rocketbox.txt` | | |

Session downloads if the runtime loads EVERY avatar: `high` = 20 hi + both core libraries + hands = **11.56 MB** (budget 12 MB;
adding the extra libraries, 1.54 MB, needs a subset of the hi avatars, e.g. 16 of 20); `lite` = 20 lo + core + hands =
**4.92 MB** (budget 5 MB).

lo tier (what `min` / `lite` / `low` use on weak laptops, owner's 30 fps floor): 2,500 triangles, one 512 px colour map per
primitive (body + head), no normal map, no alpha-tested primitive (hair cards / lashes dropped), so 2 draw calls and ~0.5 MB of
GPU texture memory per avatar (2 x 512^2 RGBA + mips).

## Avatars

`*` in the contact sheets = recoloured. Roles cover the customer kinds `office`, `student`, `family` (both sexes) + `family-kid`,
`uncle`, `autowala`, `techie`, plus `rider`, `inspector`, `cook`, `pedestrian`.

| id | Rocketbox | sex / age | roles | looks | recolour | height m | hip m | hi tris / bytes | lo tris / bytes |
|---|---|---|---|---|---|---:|---:|---:|---:|
| `uncle-kurta` | Male_Adult_15 | m / adult | uncle, pedestrian | white kurta, skullcap, beard | original | 1.819 | 0.895 | 7292 / 447,288 | 2500 / 160,492 |
| `abaya-hijab` | Female_Adult_10 | f / adult | family, pedestrian | black abaya and hijab | original | 1.737 | 0.923 | 6460 / 360,816 | 2500 / 147,452 |
| `student-cap` | Male_Adult_17 | m / adult | student, pedestrian | blue and white track jacket, cap, short beard | original | 1.812 | 0.895 | 7084 / 469,712 | 2500 / 160,868 |
| `aunty-dupatta` | Female_Adult_06 | f / adult | family, uncle, pedestrian | olive kurta, white dupatta over the head | original | 1.736 | 0.923 | 6992 / 420,408 | 2500 / 145,872 |
| `techie-jacket` | Male_Adult_04 | m / adult | techie, student, pedestrian | black jacket over a cyan tee, curly hair, stubble | original | 1.869 | 0.895 | 8684 / 642,764 | 2500 / 158,432 |
| `office-suit-f` | Business_Female_01 | f / adult | office, techie | black trouser suit, white shirt | original | 1.74 | 0.923 | 8966 / 601,484 | 2500 / 156,872 |
| `office-suit-m` | Business_Male_02 | m / adult | office | navy suit, white shirt, tie | skin light-brown, brown irises | 1.823 | 0.895 | 7448 / 466,724 | 2500 / 148,808 |
| `rider` | Delivery_Male_01 | m / adult | rider, pedestrian | red check shirt, beanie, full beard | skin brown, brown irises | 1.816 | 0.895 | 6800 / 538,316 | 2500 / 177,784 |
| `woman-dress` | Female_Adult_11 | f / adult | family, pedestrian | brown dress with a belt, hair tied back | skin wheat, brown irises | 1.736 | 0.923 | 8896 / 621,516 | 2500 / 160,316 |
| `inspector` | Business_Male_06 | m / adult | inspector, office | pressed white formal shirt, dark trousers | skin light-brown, hair black, brown irises | 1.81 | 0.895 | 6950 / 372,784 | 2500 / 143,632 |
| `autowala-elder` | Male_Adult_14 | m / elder | autowala | khaki uniform shirt (+ its own khaki trousers), balding, older | skin dark-brown, hair grey-black, brown irises, shirt khaki | 1.796 | 0.895 | 6842 / 407,108 | 2499 / 150,936 |
| `autowala-young` | Male_Adult_08 | m / adult | autowala, pedestrian | khaki uniform shirt, jeans, short hair | skin brown, hair black, brown irises, shirt khaki | 1.826 | 0.895 | 7364 / 485,876 | 2500 / 145,740 |
| `cook-tee` | Male_Adult_16 | m / adult | cook, pedestrian | short-sleeved blue print tee, jeans | skin brown, hair black, brown irises | 1.809 | 0.895 | 7064 / 421,804 | 2500 / 153,716 |
| `dad-henley` | Male_Adult_06 | m / adult | family, pedestrian | red henley, dark jeans | skin wheat, hair black, brown irises | 1.831 | 0.895 | 7456 / 551,360 | 2500 / 149,056 |
| `elder-vest` | Male_Adult_05 | m / elder | uncle, pedestrian | khaki vest over a green shirt, grey beard | skin brown, brown irises | 1.812 | 0.895 | 7836 / 594,824 | 2500 / 161,860 |
| `student-tee-f` | Female_Adult_17 | f / adult | student, techie | green tee, light jeans, hair tied back | skin light-brown, hair black, brown irises | 1.751 | 0.923 | 8516 / 557,512 | 2500 / 155,176 |
| `cook-tee-f` | Female_Adult_08 | f / adult | cook, student, pedestrian | short-sleeved grey print tee, jeans | skin wheat, hair black, brown irises | 1.735 | 0.923 | 8276 / 555,928 | 2500 / 153,676 |
| `kid-boy` | Male_Child_02 | m / child | family-kid | orange number tee, shorts | original | 1.426 | 0.707 | 7310 / 424,960 | 2500 / 150,728 |
| `kid-girl` | Female_Child_02 | f / child | family-kid | green salwar kameez, maroon dupatta | original | 1.438 | 0.757 | 6870 / 389,916 | 2500 / 153,064 |
| `kid-boy-tee` | Male_Child_01 | m / child | family-kid | blue print tee, jeans | skin brown, hair black, brown irises | 1.433 | 0.707 | 6660 / 389,076 | 2500 / 147,368 |

Picked from all 115 Rocketbox avatars (contact sheets of every candidate were reviewed): the South Asian / Hyderabadi-looking
ones kept their own skin (Male_Adult_15, Female_Adult_10, Male_Adult_17, Female_Adult_06, Female_Child_02; Male_Adult_04,
Business_Female_01, Male_Child_02 keep their darker South-Indian-plausible skin), the rest were recoloured and every recolour was
rendered and looked at (`assets/avatars-hi-heads-lineup.jpg`). Rejected on the way: Male_Adult_01 (shorts), Female_Adult_12 and
Female_Adult_15 (bare legs), Female_Adult_16 (Afghan chadri), the keffiyeh avatars, Business_Male_05 (replaced by a recoloured
office man). The `hands.glb` source is Male_Adult_16 (`cook-tee`): same skin recolour as that avatar.

### Recolouring (`scripts/people/recolour.py`)

Offline, on the 2048 px source textures, in CIE Lab: classes (hair, one cloth per spec, skin) with reference patches picked on
the texture compete for every pixel (nearest reference wins, soft 4-unit margin, closeness tolerance, optional UV rectangles), and
each class is shifted to a target tone keeping its own shading detail (`L' = Lt + (L - Lr) * kL`, chroma scaled by `kc`). So blond
hair next to fair skin splits by redness, dark hair from skin by lightness, and buttons, jeans and shoes stay untouched. Skin
targets are calibrated on the original South Asian Rocketbox faces (Lab ~44-51 / 15 / 25): `light-brown` 58, `wheat` 54, `brown`
48, `dark-brown` 42. Hair cards (alpha textures) get the same hair shift. Irises: Rocketbox heads carry the eyeball at the same UV
spot; the pupil is found (darkest point near the sclera's centroid) and the iris disc is shifted to brown. Khaki for the auto
drivers' shirts: Lab (60, 2, 24). Specs live in `catalog.json` (`avatars[].recolour`).

## Clips

Every clip of the contract vocabulary, both sexes. Seconds = the shipped duration; the window = which seconds of the Rocketbox
take were used. Speeds are measured from Rocketbox's `MotionExtractionHelper` (ground travel / time).

| clip | lib | loop | m take | m s (window in take) | f take | f s (window in take) | speed m / f (m/s) | turn |
|---|---|---|---|---|---|---|---|---|
| `idle` | core | yes | m_idle_neutral_01 | 5.07 (6.3-11.4 of 11.7) | f_idle_neutral_01 | 7.37 (6.8-14.2 of 15.5) |  |  |
| `idle2` | core | yes | m_idle_neutral_02 | 9.70 (1.0-10.7 of 15.5) | f_idle_neutral_02 | 8.30 (2.5-10.8 of 11.2) |  |  |
| `wait` | core | yes | m_idle_waiting_01 | 5.90 (1.5-7.4 of 47.0) | f_idle_waiting_01 | 5.10 (3.0-8.1 of 47.5) |  |  |
| `look_around` | core | no | m_idle_look_around_01 | 4.63 (whole) | f_idle_look_around_01 | 4.47 (whole) |  |  |
| `impatient` | core | yes | m_idle_nervous_01 | 8.53 (19.5-28.0 of 30.9) | f_idle_nervous_01 | 4.00 (12.6-16.6 of 46.2) |  |  |
| `angry_idle` | core | yes | m_idle_angry_01 | 4.33 (21.5-25.8 of 28.3) | f_idle_angry_01 | 4.10 (9.2-13.3 of 23.8) |  |  |
| `walk` | core | yes | m_walk_neutral_01 | 1.20 (cycle) | f_walk_neutral_01 | 1.20 (cycle) | 1.01 / 1.21 |  |
| `walk_slow` | core | yes | m_walk_slow_01 | 1.47 (cycle) | f_walk_slow_01 | 1.50 (cycle) | 0.82 / 0.89 |  |
| `walk_fast` | core | yes | m_walk_fast_01 | 1.07 (cycle) | f_walk_fast_01 | 1.03 (cycle) | 1.50 / 1.53 |  |
| `turn_l90` | core | no | m_turn_left_90 | 2.33 (whole) | f_turn_left_90 | 2.33 (whole) |  | +90 |
| `turn_r90` | core | no | m_turn_right_90 | 2.17 (whole) | f_turn_right_90 | 2.33 (whole) |  | -90 |
| `turn_180` | core | no | m_turn_left_180 | 2.43 (whole) | f_turn_left_180 | 1.87 (whole) |  | +180 |
| `talk` | core | yes | m_gestic_talk_neutral_01 | 7.43 (10.9-18.4 of 35.6) | f_gestic_talk_neutral_01 | 8.80 (10.2-19.0 of 27.3) |  |  |
| `listen` | core | yes | m_gestic_listen_neutral_01 | 7.60 (12.0-19.6 of 32.5) | f_gestic_listen_neutral_01 | 5.50 (4.1-9.6 of 21.4) |  |  |
| `nod` | core | no | m_gestic_listen_accept_01 | 3.70 (whole) | f_gestic_listen_accept_01 | 2.03 (whole) |  |  |
| `headshake` | core | no | m_gestic_listen_deny_01 | 3.00 (whole) | f_gestic_listen_deny_01 | 3.17 (whole) |  |  |
| `wave` | core | no | m_wave_01 | 2.83 (whole) | f_wave_01 | 5.53 (whole) |  |  |
| `cheer` | core | no | m_cheer_01 | 6.60 (1.2-7.8 of 24.6) | f_cheer_01 | 9.33 (2.1-11.4 of 15.3) |  |  |
| `clap` | core | no | m_claphands_01 | 7.00 (whole) | f_claphands_01 | 3.27 (6.4-9.7 of 15.9) |  |  |
| `laugh` | core | no | m_gestic_laugh_low | 10.00 (0.5-10.5 of 11.2) | f_gestic_laugh_low | 5.13 (2.2-7.3 of 12.0) |  |  |
| `drink` | core | no | m_drink_drinking | 3.20 (20.0-23.2 of 35.0) | f_drink_drinking | 6.87 (1.6-8.5 of 11.9) |  |  |
| `phone_text` | core | yes | m_cell_phone_textmessage | 7.17 (6.0-13.2 of 34.5) | f_cell_phone_textmessage | 9.57 (4.1-13.7 of 20.5) |  |  |
| `work_table` | core | yes | m_work_table | 6.63 (3.2-9.8 of 11.3) | f_work_table | 5.60 (4.3-9.9 of 28.3) |  |  |
| `work_mid` | core | yes | m_work_mid | 4.00 (6.7-10.7 of 11.6) | f_work_mid | 4.70 (11.8-16.5 of 22.5) |  |  |
| `point` | core | no | m_gestic_presentation_right_01 | 3.10 (19.9-23.0 of 25.1) | f_gestic_presentation_right_01 | 8.20 (0.7-8.9 of 14.2) |  |  |
| `run` | extra | yes | m_run_neutral_01 | 0.73 (cycle) | f_run_neutral_01 | 0.77 (cycle) | 2.88 / 2.77 |  |
| `shake_leg` | extra | yes | m_idle_shake_leg_01 | 4.47 (whole) | f_idle_shake_leg_01 | 6.67 (whole) |  |  |
| `scratch_head` | extra | no | m_idle_scratch_head_01 | 4.97 (whole) | f_idle_scratch_head_01 | 4.00 (whole) |  |  |
| `touch_face` | extra | no | m_idle_touch_face_01 | 5.97 (whole) | f_idle_touch_face_01 | 5.57 (whole) |  |  |
| `yawn` | extra | no | m_idle_yawn_01 | 9.23 (whole) | f_idle_yawn_01 | 6.47 (whole) |  |  |
| `stretch` | extra | no | m_idle_stretch_arms_01 | 6.63 (whole) | f_idle_stretch_arms_01 | 7.30 (whole) |  |  |
| `cough` | extra | no | m_idle_cough_01 | 3.67 (whole) | f_idle_cough_01 | 3.67 (whole) |  |  |
| `dust` | extra | no | m_idle_dust_01 | 5.50 (whole) | f_idle_dust_01 | 4.80 (whole) |  |  |
| `phone_talk` | extra | yes | m_cell_phone_talk_01 | 9.90 (19.1-29.0 of 31.9) | f_cell_phone_talk_01 | 7.13 (29.8-36.9 of 41.2) |  |  |
| `drink_idle` | extra | yes | m_drink_idle | 6.10 (2.0-8.1 of 31.4) | f_drink_idle | 5.50 (21.5-27.0 of 29.7) |  |  |
| `newspaper` | extra | yes | m_newspaper_hand_idle | 7.90 (2.5-10.4 of 31.4) | f_newspaper_hand_idle | 8.70 (21.1-29.8 of 34.6) |  |  |
| `umbrella` | extra | yes | m_umbrella_idle_01 | 5.03 (30.5-35.5 of 42.1) | f_umbrella_idle_01 | 6.90 (6.9-13.8 of 32.7) |  |  |
| `bag` | extra | yes | m_hold_bag_idle | 5.17 (19.9-25.1 of 35.4) | f_hold_bag_idle_01 | 4.97 (8.9-13.8 of 25.5) |  |  |
| `documents_check` | extra | yes | m_documents_check | 4.00 (1.7-5.7 of 16.1) | f_documents_check | 10.00 (1.7-11.7 of 12.1) |  |  |
| `documents_note` | extra | yes | m_documents_note | 8.93 (1.0-9.9 of 10.1) | f_documents_note | 8.67 (whole) |  |  |
| `talk_excited` | extra | yes | m_gestic_talk_excited_01 | 6.20 (8.0-14.2 of 26.5) | f_gestic_talk_excited_01 | 7.27 (5.5-12.7 of 29.0) |  |  |
| `talk_angry` | extra | yes | m_gestic_talk_angry_01 | 8.10 (30.3-38.4 of 39.3) | f_gestic_talk_angry_01 | 9.87 (18.7-28.6 of 32.8) |  |  |
| `shrug` | extra | no | m_gestic_shrug_01 | 1.83 (whole) | f_gestic_shrug_01 | 1.83 (whole) |  |  |
| `thoughtful` | extra | no | m_gestic_thoughtful_01 | 3.00 (3.5-6.5 of 13.5) | f_gestic_thoughtful_01 | 9.43 (whole) |  |  |
| `dance` | extra | yes | m_dancing_neutral | 8.97 (2.8-11.8 of 21.5) | f_dancing_neutral | 6.47 (7.2-13.7 of 25.0) |  |  |
| `crouch` | extra | yes | m_crouch_idle | 6.87 (whole) | f_crouch_idle | 9.93 (whole) |  |  |

fps: 24 for the idle-type clips (`idle`, `idle2`, `wait`, `look_around`, `impatient`, `angry_idle`, `listen`, `phone_text`,
the extra idles), 30 for gestures and locomotion (`manifest.clips.<name>.fps`). Locomotion takes come from Rocketbox's
`motextr_xy` folder, turns from `motextr_xyz`, the rest from `motextr_static` (first folder that has the take).

## How to use them (runtime notes)

- **Names**: three.js `GLTFLoader` sanitises node names, so the bone `Bip01 Head` is `Bip01_Head` in three.js
  (`PropertyBinding.sanitizeNodeName`). Library tracks bind by these sanitised names, which match across files.
- **Avatar file**: root node `Bip01` (identity) -> 80 bones from `Bip01 Pelvis` + one SkinnedMesh `body`: 2 primitives (body,
  head) or, in hi only, 3 (+ an alpha-tested `*_opacity` primitive: hair cards / lashes / the dupatta fringe, MASK 0.5,
  double-sided; `manifest.avatars[].alpha.{hi,lo}` says which). Metres, Y up, faces +Z, feet at y = 0. Textures WebP
  (`EXT_texture_webp`, required), colour maps sRGB. Materials: metalness 0, roughness 0.7, colour (+ normal in hi); opaque
  primitives single-sided. So one material program per tier (`MeshStandardMaterial` with map + normalMap in hi, map only in lo)
  + the alpha-test variant in hi (11 avatars have the alpha primitive) + the skinned shadow program.
- **Children** (and any avatar whose hip differs from the library rig): Rocketbox has no child animations; the adult libraries
  play on the children (`Bip02` rigs renamed to `Bip01`). Pelvis translation in the libraries is absolute (metres), so after
  `mixer.update` scale it: `pelvis.position.multiplyScalar(avatar.hip / manifest.rig.hip[sex])` (rig.hip m 0.895, f 0.919;
  kids 0.707 / 0.757). `qa-browser.mjs` does exactly this and the kids' feet stay on the ground in every clip (lowest point within
  1-2 cm of y = 0).
- **Locomotion** is in place; per-sex speed in `clips.<name>.bySex.{m,f}.speed` (`timeScale = speed / clipSpeed`). The contract
  scalar `clips.<name>.speed` / `dur` are the male values.
- **Turns** (`turn_l90`, `turn_r90`, `turn_180`) rotate the body in place by `clips.<name>.turn` degrees (+ = left, about +Y) over
  the clip; rotate the group by that much when the clip ends (or counter-rotate while it plays).
- **Loops** end exactly on their first pose (last key == first key, checked); one-shots start and end calm (Rocketbox gestures
  begin and end on the same base pose; cut ones were cut at matching calm poses), so cross-fades of >= 0.25 s are seamless.
- **Face bones** are never animated by the libraries (no channels): blink, speech, smile and look-at on `Bip01_MJaw`,
  `Bip01_L/REyeBlinkTop`, `Bip01_L/RMouthCorner`, eyebrows, `Bip01_L/REye` are free for the runtime. The jaw deforms cleanly in
  hi and lo (`assets/avatars-lo-heads-jaw-lineup.jpg`, rotateZ 0.2 rad).
- **hands.glb** (stream hands): root `Bip01` (identity) -> two root bones `Bip01 L UpperArm` and `Bip01 R UpperArm` at their rest
  positions (metres, Male_Adult_16's skeleton) -> Forearm -> Hand -> 15 fingers each (36 joints); one SkinnedMesh `hands`
  (2,078 tris, forearms cut at the elbow, a wristwatch on the left wrist), colour 1024 x 336 + normal 512 x 168 cropped to the arm
  islands, skin recoloured `brown` like `cook-tee`. Library clips play on it directly for everything below the upper arm; to place
  it like a full body, copy an avatar's `Bip01_L/R_UpperArm` world transform onto the two roots (see `qa-browser.mjs` hands mode).

### Manifest additions to the contract schema

`licence`, `avatars[].alpha`, `clips.<n>.bySex.{m,f}` (`dur`, `speed`, `turn`, `window`, `srcDur`), `clips.<n>.fps`,
`clips.<n>.turn`, `rig` (`root`, `pelvis`, `bones`, `facing`, `units`, `hip` per sex, a note). The contract fields are kept.

### Quality knobs for perf-floor (send to `scene/quality.js`)

The assets stream adds no runtime code; what the files allow per tier: `peopleFiles: 'lo'` for `min` / `lite` / `low` (2.5k tris,
2 draw calls, no normal maps, no alpha program, ~150 kB each), `'hi'` for `medium` / `high`. `peopleFace` off can skip the face
bones' runtime work (the files need nothing); `peopleFarAnimHz` is safe because every clip drives every body bone each key.

## Pipeline (`scripts/people/`)

```
python -I scripts/people/fetch.py --cache <scratch>/assets-cache --avatars all --clips all       # sources (~1.4 GB, never in git)
python -I scripts/people/build.py --cache <scratch>/assets-cache --stage <scratch>/people-stage --avatars all --clips all
node scripts/people/check.mjs                                                                     # the contract
# browser QA (PowerShell; vite from THIS worktree):  npx vite --port 5811 --strictPort
node scripts/people/qa-browser.mjs --mode rows|lineup|strip|hands [--tier hi|lo] [--ids a,b]
python -I scripts/people/tables.py                                                                # the tables of this doc
```

A full rebuild takes ~2 min for the avatars and ~10 min for the four libraries (Blender, 4-6 jobs in parallel).

- `catalog.json`: avatars (id, Rocketbox name, roles, looks, recolour spec) and the clip vocabulary (logical name -> take per sex,
  library, loop, fps).
- `fetch.py`: downloads the Rocketbox FBX / TGA / clip FBX files into a scratch cache (GitHub contents API via `gh` + raw files).
- `blender_avatar.py`: FBX -> normalised untextured GLB: bakes the import transform (0.01 scale, -90 deg turn, the Bip01 offset)
  into armature + mesh, keeps the 80 bone names (children `Bip02` -> `Bip01`), drops vertex colours; lo = Decimate (collapse) to
  2,500 tris with mouth vertices protected most (0.9), face and hand vertices next (0.7), the hi normals transferred onto the
  decimated body (head keeps its own); `--hands` cuts the forearms + hands at the elbow, prunes bones, crops the UVs.
- `avatar_post.py`: per tier: recolour (cached), crop (hands), UV-gutter fill (push-pull from a rasterised UV coverage mask, so mip
  levels never pull the black gutter into hems), Lanczos resize, WebP; contract material; attribute filter; buffer repack
  (`glb.py`, a small numpy GLB reader / writer).
- `blender_anims.py`: per clip and frame, reads the world matrices of the 52 body bones from the clip armature, subtracts the
  `MotionExtractionHelper` ground translation (in place), and keys the bone rotations in WORLD space onto the reference rig
  (Male_Adult_15 / Female_Adult_10, normalised; independent of the clip file's rest pose); the Biped root `Bip01` (the armature
  object, which carries travel and heading) is folded into `Bip01 Pelvis`. One NLA track per clip, exported fully sampled.
- `post_anims.py`: channel filter (52 body-bone rotations + pelvis translation), loop window search over the whole take (pose +
  velocity match, 4-10 s), closing with a 1 s cross-fade into the take's own pre-roll (or an error spread for whole takes),
  one-shot cut for takes > 10 s (calm, matching ends, most action inside), resampling, greedy key reduction against slerp
  (0.09-0.46 deg per bone, 1 mm pelvis), int16 normalised quaternions, shared time accessors.
- `recolour.py`: see above. `check.mjs`: the contract checker. `qa-browser.mjs`: three.js 0.187 in headless Chrome.
  `tables.py`: the tables above.

## Verification

- `node scripts/people/check.mjs` -> **all contract checks passed**: 40 avatar files (identity root, metres 1.0-2.0 m adults /
  0.9-1.65 m children, faces +Z from the rest-pose node TRS (`Bip01 MNose` z > `Bip01 Head` z), feet within 3 cm of y = 0, the 80
  `Bip01` joint names, no animations, only POSITION / NORMAL / TEXCOORD_0 / JOINTS_0 / WEIGHTS_0, WebP / JPEG, colour <= 1024 /
  512 px, normal <= 512 px and none in lo, metalness 0, no extra channels, manifest bytes / tris / height / hip match the files,
  budgets), 4 libraries (bones only, every manifest clip present per sex, no scale tracks, no face / Nub bones, translation only
  on the pelvis and in metres, every body bone driven, every channel spans the clip, clips <= 10 s, loops closed), `hands.glb`
  (identity root, the arm / hand / finger joints only, no animations), library total <= 4 MB. The loop test was checked to fail
  on clips cut from mid-take (cheer, laugh, drink, point flagged when treated as loops).
- `node scripts/people/qa-browser.mjs` (three.js 0.187 in headless Chrome on the real GPU; GLTFLoader + `SkeletonUtils.clone` +
  one AnimationMixer per avatar, clips from the separate library files): **passed** for hi and lo on all 20 avatars over walk,
  idle, talk, wave, crouch, run, dance, turn_180: 0 unbound tracks (binding by bone name works), all textures on, skinned bounds
  sane (heights 0.9-2.0 m, no exploded vertices), lowest point within -4.2 / +1.8 cm of y = 0 (the abaya hem in `crouch`), faces +Z.
- Screenshots in `docs/people/assets/`: `avatars-hi-lineup.jpg` and `avatars-lo-lineup.jpg` (every avatar, front + 3/4),
  `avatars-hi-heads-lineup.jpg`, `avatars-lo-heads-jaw-lineup.jpg` (face bones driven on lo), `clips-core-{m,f}-strip-*.jpg` and
  `clips-extra-{m,f}-strip-*.jpg` (every clip on `uncle-kurta`, `student-tee-f`, `autowala-young`, `abaya-hijab`),
  `hands-hands.jpg` (hands posed by `phone_text`, first-person / front / with the body), `lo-hands-strip-cook-tee.jpg` (lo
  fingers and wrists deform: clap, phone_text, wave, drink), `m1-*.jpg` (milestone 1 proof).
- Not wired into vitest: `vite.config.js` `test.include` collects only `shared/`, `worker/` and `src/` tests, and those paths
  belong to other streams; `node scripts/people/check.mjs` exits 1 on any failure (the coordinator can add it to CI or ask the
  runtime stream to call `checkAll()` from a test under `src/games/tiffin-centre/people/`).

## Deviations from the contract, and what is still open

- **hi triangle counts** run 6,460-8,966 (the contract says ~7.3k): avatars with hair cards carry ~1-1.7k extra alpha triangles;
  still <= 0.65 MB.
- **Pelvis translation is absolute** (glTF / three.js tracks cannot be relative): avatars whose hip differs from the library rig
  (the children) need the runtime scale above. Adults are within 4 mm of their library rig (m 0.895 = 0.895, f 0.923 vs 0.919).
- **Turn clips keep the body rotation** (+90 / -90 / +180 deg measured); the runtime turns the group at the end.
- **No dedicated Rocketbox clips** for nod, headshake and point: `nod` = `*_gestic_listen_accept_01`, `headshake` =
  `*_gestic_listen_deny_01` (listening nods / denials), `point` = `*_gestic_presentation_right_01` (an open-hand presenting
  gesture toward one side, not an index-finger point).
- **Weaker loop matches**: m `work_table` (mean bone difference 0.24 rad at the seam) and m `work_mid` (0.36), f `dance` (0.19)
  are closed with the 1 s cross-fade into the take's pre-roll: a gentle blend, not a pop. If it shows in game, swap the take in
  `catalog.json`.
- **Normal maps** kept as authored (green up): Rocketbox ships for Unity (same +Y convention as glTF), and flipped / unflipped /
  no-normal renders under raking light are indistinguishable at 512 px.
- **Specular maps** are not used (roughness 0.7 everywhere, as the contract allows); they are not even downloaded.
- **Looks**: `woman-dress` wears a knee-length dress with boots (less typical on the street; few Rocketbox women wear Indian
  clothes); `techie-jacket` has big curly hair cards that look a little noisy close up; `office-suit-m` keeps an East Asian face
  (recoloured light brown; Hyderabad has a north-east Indian community, but swap it if it reads wrong); the cook's hands wear a
  wristwatch (left wrist).
- **lo**: hair cards and lashes are dropped, so lo hair is the painted scalp only (fine at lo distances); a jaw opening beyond
  ~0.3 rad stretches the lo upper lip slightly.
- **Children** use adult motion (scaled by hip): proportions are right, but the motion is an adult's; there is no child mocap in
  Rocketbox.
- **Download budget**: all 20 hi + core + hands = 11.56 MB fits `high` (12 MB); adding the extra libraries needs a hi subset.

Skills used: `threejs-gltf-loading` (SkeletonUtils.clone per person and one mixer each, decoder-free plain GLB, the runtime probe
pattern with `Box3.setFromObject(obj, true)` for skinned bounds, exporter hygiene: applied transforms, identity root, metres,
named clips), `create-game-assets` (licence + provenance next to the files and in the manifest, contact sheets at real scale,
technical gates before approval, colour bleed into the texture gutter against mip halos), `threejs-materials-lighting` (colour maps
sRGB via glTF, data maps linear, metalness 0 / roughness for skin and cloth).
