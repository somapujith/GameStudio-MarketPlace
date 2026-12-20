# Eternal Wars character rigs: animator guide

Each character has an editable rig file and a game export:

- `assets-source/eternal-wars/characters/rigs/<kind>.blend`
- `assets-source/eternal-wars/characters/rigs/export/<kind>.glb`

The kinds are prince, spear, brute, dancer, vishasura, yama and chitragupta. The scripts that build and export them are in `scripts/ew/rig/`.

## What is in a `<kind>.blend`

| Collection | Object | What it is |
|---|---|---|
| Character | `<kind>` | The mesh at the web budget (15k to 24k tris). It has one material, `<kind>-paint`. The base colour image is in the node named **BaseColor**; swap that image to retexture (same UVs). |
| Control rig | `<kind>_rig` | A Rigify rig: IK/FK arms and legs with snapping, foot roll, a torso, hips, chest and FK spine, neck and head, shoulders, finger masters (rotate or scale to curl), `weapon.L` and `weapon.R` (each with a parent switch: hand, root, torso, ...), FK hair and cloth chains. **Animate these.** |
| Game skeleton (driven, exported) | `skeleton` | The deform skeleton, hidden. Each bone copies a rig bone, so do not key it. |
| Metarig (reference) | `metarig` | The fitted metarig, hidden. Leave it alone; rebuild with `build.mjs` instead. |

When you open a file, allow its scripts to run: click "Allow Execution", or tick Preferences > Save & Load > Auto Run Python Scripts. Without that, Rigify's panel (rig_ui.py) does not load. The panel is in the sidebar's Item tab. It has the IK/FK sliders, the FK to IK and IK to FK snap buttons, the parent switches and the layer buttons.

Every game clip is already an action on the control rig: idle, run, dash, strike1, strike2, strike3, special, cast, hurt, death, rise and talk. Enemies also have windup, attack, recover and block. The clips play in FK, with IK_FK keyed to 1. Their IK controls are baked too, so you can switch a limb to IK and snap it without losing the pose. The clips are dense, with one key per frame. Before editing one, thin it with Graph Editor > Key > Decimate, or animate on a new NLA layer over it.

## Make a new action and get it into the game

1. In the Action Editor, with `<kind>_rig` selected in Pose Mode, click **New** and name the action. The name becomes the clip name in the game. Names starting with `_` are treated as work in progress and are not exported.
2. Key the controls at 60 fps from frame 1. For a loop, make the last frame equal to the first.
3. Save the file.
4. Export: `node scripts/ew/rig/export.mjs <kind>`. It writes `rigs/export/<kind>.glb` with every action, baked onto the game skeleton.
5. To try an action under a clip name the game already plays: `node scripts/ew/rig/export.mjs --out <dir> --map taunt=special --skip special prince`. Then start the proof server below with `EW_RIG_MODELS=<dir>` and open the gallery (`?debug`, `__eternalwars.debug.actors.gallery()`).

`bl_taunt.py` shows how an action is blocked from the controls in code: the prince's 90-frame **taunt**, which is in `prince.blend`.

## The game skeleton

There are 53 bones (51 for chitragupta, who has a short hair bone). Up to 52 of them deform, with at most 4 influences per vertex. The 19 names of `render/actors/rig.js` keep their roles, so `glb.js` and `held.js` work unchanged:

- **The original 19:** root, hips, spine, chest, head, uArmL/R, fArmL/R, handL/R, thighL/R, shinL/R, tail0-2 and hair.
- **New:** spine1, neck, clavL/R, uArmL/R_twist, fArmL/R_twist, footL/R, toeL/R, thumb0-2, index0-2 and fingers0-2 on each hand (fingers is middle, ring and pinky merged), weapon_L/R, and hair1-2.

How some of them behave:

- **Twist bones:** the forearm's twist bone takes half the hand's twist, and the upper arm's twist bone takes back half the arm's twist.
- **Weapon bones:** `weapon_R` and `weapon_L` sit at the glb.js hand socket, 7 cm down the hand. Their +Y runs along the weapon toward the tip. Vishasura's spear and Yama's mace and noose are rigid on them.
- **Root scale:** the root's scale is the squash and stretch channel. The export writes it on the game root separately from the rest of the pose.

## Rebuild or re-export

```
node scripts/ew/rig/build.mjs  --src <copy of the pod's /workspace/final{,2}> [--clips ew-clips.json] [--renders <dir>] [kind ...]
node scripts/ew/rig/export.mjs [kind ...]
```

A rebuild works like this:

- **Joint fitting:** `fit.py` refits the joints from the mesh.
- **Rig and weights:** the build regenerates Rigify and computes heat weights on a voxel proxy. It retries proxy settings if the heat solve fails, and removes stray arm weights.
- **Clips:** it re-bakes the clips of the current `pose.js`.
- **Retarget check:** it checks the retarget. Every clip has come back at 0.0 degrees and under 0.1 mm.
- **Your actions:** actions you added to an existing file are carried over, because control names never change.

The export picks up `assets-source/eternal-wars/characters/painted/<kind>-color.png` when it exists. Otherwise it uses the generated texture, with the treatment set in `kinds.json`.

`bl_render.py <kind>.blend <dir>` renders proof sheets: the skeleton, the controls, the weights, extreme poses and the clips. `bl_fitview.py` draws the fitted joints for debugging.
