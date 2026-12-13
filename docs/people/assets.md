# People assets (stream `assets`, branch `people/assets`)

Real, motion-captured humans for Tiffin Centre, built from **Microsoft Rocketbox** (avatars and animations by Microsoft,
<https://github.com/microsoft/Microsoft-Rocketbox>, **MIT licence**, reproduced in `public/models/tiffin/LICENSE-rocketbox.txt`).
Everything under `public/models/tiffin/` is rebuilt from the Rocketbox sources by `scripts/people/` (Blender 5.3 + Python).

Status: **milestone 1** (3 avatars hi + lo, the M1 clips in `m-core` / `f-core`, manifest, licence, checker, browser QA).

## Files (milestone 1)

| file | bytes | budget | notes |
|---|---:|---:|---|
| `people/uncle-kurta.glb` / `.lo.glb` | 472,852 / 169,220 | 700 k / 300 k | 7,292 / 2,500 tris |
| `people/abaya-hijab.glb` / `.lo.glb` | 375,168 / 149,080 | 700 k / 300 k | 6,460 / 2,500 tris, hi has the alpha-tested lashes primitive |
| `people/student-cap.glb` / `.lo.glb` | 497,992 / 169,876 | 700 k / 300 k | 7,084 / 2,500 tris |
| `anims/m-core.glb` + `anims/f-core.glb` | 343,564 + 330,692 | 4 MB (all four libs) | 11 clips each |
| `people/manifest.json`, `LICENSE-rocketbox.txt` | | | |

## How to use them (runtime notes)

- **Names**: three.js `GLTFLoader` sanitises node names, so the bone `Bip01 Head` is `Bip01_Head` in three.js
  (`PropertyBinding.sanitizeNodeName`). Tracks in the libraries bind by these sanitised names, which match across files.
- **Avatar file**: root node `Bip01` (identity) -> 80 bones from `Bip01 Pelvis` + one SkinnedMesh `body` with 2 primitives
  (body, head) or 3 (+ an alpha-tested `*_opacity` primitive, MASK 0.5, double-sided: lashes / fringe; hi only, dropped in lo:
  `manifest.avatars[].alpha.{hi,lo}`). Metres, Y up, faces +Z, feet at y = 0. Textures are WebP (`EXT_texture_webp`, required).
  Materials: metalness 0, roughness 0.7; hi = colour 1024 + normal 512, lo = colour 512, no normal map. Opaque primitives are
  single-sided.
- **Libraries**: bones only; every clip drives all 52 body bones (quaternion) + `Bip01 Pelvis` translation; no scale, no face
  bones, so the face bones are free for blink / speech / look-at. Pelvis translation is ABSOLUTE in metres (the hip height of
  the library's reference skeleton is `manifest.rig.hip[sex]`, m 0.895, f 0.919). For an avatar whose `hip` differs (children,
  later), scale `Bip01_Pelvis.position` by `avatar.hip / rig.hip[sex]` after `mixer.update`.
- **Locomotion** is in place; `manifest.clips.<name>.speed` (m/s, from Rocketbox's `MotionExtractionHelper`) is for the male
  take; the per-sex values are in `clips.<name>.bySex.{m,f}` (`walk`: m 1.01 m/s, f 1.21 m/s). Use the avatar's sex.
- **Turns** (`turn_l90`, `turn_r90`) rotate the body in place by `clips.<name>.turn` degrees (+ = left, about +Y) over the
  clip; the runtime rotates the group by that much when the clip ends (or counter-rotates while it plays).
- **Loops** end exactly on their first pose (last key == first key); `bySex.<s>.window` records which seconds of the Rocketbox
  take were used.

### Manifest additions to the contract schema

`avatars[].alpha`, `clips.<n>.bySex` (per-sex `dur`, `speed`, `turn`, `window`, `srcDur`), `clips.<n>.fps`, `clips.<n>.turn`
and `rig` (`root`, `pelvis`, `hip` per sex). The contract fields (`dur`, `speed`) are kept as scalars = the male values.

## Clips (milestone 1)

| clip | m take | f take | loop | m dur / f dur (s) | how |
|---|---|---|---|---|---|
| idle | m_idle_neutral_01 | f_idle_neutral_01 | yes | 5.07 / 7.37 | loop window + cross-fade, 24 fps |
| wait | m_idle_waiting_01 | f_idle_waiting_01 | yes | 5.90 / 5.10 | loop window (from 47 s takes), 24 fps |
| look_around | m_idle_look_around_01 | f_idle_look_around_01 | no | 4.63 / 4.47 | whole take, 24 fps |
| walk | m_walk_neutral_01 | f_walk_neutral_01 | yes | 1.20 / 1.20 | in-place cycle; speed m 1.012, f 1.214 m/s |
| talk | m_gestic_talk_neutral_01 | f_gestic_talk_neutral_01 | yes | 7.43 / 8.80 | loop window from 36 s / 27 s takes |
| nod | m_gestic_listen_accept_01 | f_gestic_listen_accept_01 | no | 3.70 / 2.03 | whole |
| wave | m_wave_01 | f_wave_01 | no | 2.83 / 5.53 | whole |
| drink | m_drink_drinking | f_drink_drinking | no | 3.20 / 6.87 | one sip cut from 35 s / 12 s takes |
| work_table | m_work_table | f_work_table | yes | 6.63 / 5.60 | loop window + cross-fade |
| turn_l90 | m_turn_left_90 | f_turn_left_90 | no | 2.33 / 2.33 | turn +90 deg |
| turn_r90 | m_turn_right_90 | f_turn_right_90 | no | 2.17 / 2.33 | turn -90 deg |

## Pipeline (`scripts/people/`)

```
python -I scripts/people/build.py --cache <scratch>/assets-cache --stage <scratch>/people-stage --avatars m1 --clips m1 --libs core
node scripts/people/check.mjs
# browser QA (vite from this worktree, PowerShell):  npx vite --port 5811 --strictPort ; node scripts/people/qa-browser.mjs
```

- `catalog.json`: avatars (id, Rocketbox name, roles, looks, recolour) and the clip vocabulary (logical name -> take per sex,
  library, loop, fps).
- `fetch.py`: downloads the Rocketbox FBX / TGA / clip FBX files into a scratch cache (never into the repo).
- `blender_avatar.py`: FBX -> normalised untextured GLB: bakes the import transform (0.01 scale, -90 deg turn, the Bip01
  offset) into armature + mesh, keeps the 80 bone names, drops vertex colours; lo = Decimate collapse to 2,500 tris with face
  and hand vertices weighted to collapse last.
- `avatar_post.py`: textures per tier (PIL, Lanczos, WebP), contract material, attribute filter, buffer repack (`glb.py`).
- `blender_anims.py`: per clip and frame, reads the world matrices of the 52 body bones from the clip armature, subtracts the
  `MotionExtractionHelper` ground translation (in place), and writes the bone rotations in WORLD space onto the reference rig
  (Male_Adult_15 / Female_Adult_10, normalised) - independent of the clip file's rest pose. Exported with one NLA track per clip.
- `post_anims.py`: channel filter, loop window search (pose + velocity match over the take, 4-10 s, then a 1 s cross-fade into
  the take's own pre-roll so the loop seam keeps the motion), one-shot cut (start and end calm and alike, most action inside),
  resampling (24 fps idles, 30 fps rest), greedy key reduction against slerp (0.09-0.46 deg per bone), int16 quaternions.
- `check.mjs`: the contract checker (identity root, metres, +Z facing from rest-pose node TRS, feet at y = 0, the 80 bone
  names, no animations in avatars, library channel rules, manifest clips present per library and sex, sizes vs budgets,
  texture sizes per tier, manifest bytes / tris match the files).
- `qa-browser.mjs`: three.js 0.187 in headless Chrome: GLTFLoader + `SkeletonUtils.clone` + one AnimationMixer per avatar
  playing the library clips; checks skinned bounds (no exploded vertices), feet on the ground, facing, textures, unbound
  tracks; screenshots.

Not wired into vitest: `vite.config.js` collects only `shared/`, `worker/` and `src/` tests, so a test under `scripts/` would
not run; `node scripts/people/check.mjs` exits 1 on any failure.

## Verification (milestone 1)

- `node scripts/people/check.mjs`: all contract checks passed (6 avatar files, 2 libraries, 674,256 B of 4 MB).
- `node scripts/people/qa-browser.mjs` (hi and lo): passed; 0 unbound tracks, textures on, skinned heights 1.68-1.99 m during
  the clips, lowest point within 1 cm of y = 0, faces +Z. Screenshots: `assets/m1-walk-hi.jpg` (walk, front + side),
  `assets/m1-clips-hi.jpg` (wave, drink, work_table, turn_l90, talk, nod), `assets/m1-lo-faces.jpg` (lo tier),
  reports `assets/m1-qa-hi.json`, `assets/m1-qa-lo.json`.

Skills used: `threejs-gltf-loading` (SkeletonUtils.clone per person, one mixer each, `Box3.setFromObject(obj, true)` for
skinned bounds, the runtime probe), `create-game-assets` (licence record next to the files, provenance per asset in the
manifest, contact sheets at real scale), `threejs-materials-lighting` (colour maps sRGB via glTF, data maps linear, metalness 0).
