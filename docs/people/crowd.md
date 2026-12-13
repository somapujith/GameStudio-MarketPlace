# Crowd: real people on the street (stream `crowd`, branch `people/crowd`)

The street's pedestrians were a box torso and two swinging box legs on two straight lines at a constant speed. They are now
**motion-captured Microsoft Rocketbox people** (the `assets` stream's lo avatars and core clips) drawn as **vertex-animation textures
(VAT)**: every person on the street is ONE instance of ONE `BatchedMesh` (one multi-draw call for the whole crowd, one shader program),
animated entirely on the GPU, walking at a speed that keeps their feet planted, stopping at shops and carts, chatting in pairs, waiting at
the kerb and crossing at the zebra when the traffic leaves a gap, with umbrellas in their hands in the rain.

__NUMBERS__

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
* **No load time.** Nothing waits for the people: the manifest, three lo avatars (150-170 KB each) and the two core libraries (330 KB
  each) download in the background; the GLBs are read with `crowd-glb.js` (a JSON.parse plus typed-array views, no GLTFLoader scene
  graph); the frames are skinned in slices of at most `crowdBakeMs` a frame (3 ms on medium) inside `street.update`; the atlas images
  decode off the main thread (`createImageBitmap`); the VAT texture is uploaded clip by clip in row ranges (no 10-20 MB upload in one
  frame). Until the crowd is ready (and for good when a file is missing or unreadable) the old box walkers walk.
* **Feet planted.** Locomotion clips are in place; the clip's ground speed (`manifest.clips.walk.bySex[sex].speed`, the take's
  root travel) gives the stride: the cycle advances `v / (speed * dur * scale)` a second for a person walking at `v` m/s with height
  scale `scale`. People always move the way they face (steering only turns them; a sideways lane change would skate the feet).
* **Variety.** 3 avatars today (all m1 has), 4 / 6 on medium / high when the full set ships; height +-4 %; cruise 0.95-1.45 m/s
  (children 1.2-1.5, elders 0.85-1.05, +25 % in the rain); every 5th person walks with a friend (side by side, `walk_talk`: legs from
  the walk, arms and head from `talk`); people stop at the panipuri cart, the vegetable cart, the kiranas, the medical shops, the sweet
  shop and the mobile shop (idle, talk, look around), and leave; a few cross the road at the zebra; who comes back round the end of the
  street is somebody else (the avatar of a BatchedMesh instance changes with `setGeometryIdAt`).
* **Synthesised clips.** A clip can be baked from two: the base's whole body and a layer's masked bones (Rocketbox `Bip01` names):
  `walk_talk` (upper body from `talk`, a 2-cycle loop with the layer cross-faded into itself over the last 40 % so the loop closes),
  `walk_umbrella` (right arm held still at the moment of `umbrella`, or of `drink` until the extra library ships, when the hand is in
  front of the chest). Long takes (idles, talk: 5-36 s) are baked as 4-5 s loops cross-faded into themselves.
* **Umbrellas** are the street's existing instanced umbrellas, now held: the bake records the right hand's position for every frame,
  the stick's foot follows it (people standing under the shop awnings keep theirs closed).

## Files

| file | what |
|---|---|
| `src/games/tiffin-centre/people/crowd.js` | the crowd: tier knobs, loading, sliced bake, instance writing, `handOf` / `solesOf` (proof helpers) |
| `people/crowd-glb.js` | a small GLB reader (accessors, skinned mesh, images, clips); no DOM, no three |
| `people/crowd-bake.js` | rig, clip binding by bone name (root motion removed, pelvis scaled by `avatar.hip / rig.hip[sex]`), layered poses, CPU skinning, soles and stride measurement |
| `people/crowd-vat.js` | texture layout, octahedral normal packing, frame pairs, speed -> playback, the GLSL |
| `people/crowd-render.js` | the material (+ placeholder), the BatchedMesh, avatar geometry with atlas UVs, the atlas, instance matrices |
| `people/crowd-sim.js` | behaviour (pure, seeded, allocation-free per frame) |
| `scene/street-crossing.js` | `clearAhead(vehicles, x, z0, z1, seconds)`: the traffic interface the crowd uses |
| `scene/street.js` | creates the crowd, mirrors the vehicles for `clearAhead`, hides the box walkers once the crowd is ready, blob shadows and umbrellas for the crowd |
| `*.test.js` next to each | 63 tests (below) |

__KNOBS__

__TRAFFIC__

__PROOF__

__TESTS__

__OPEN__

## Skills used

`three-best-practices` (draw-call budget, BatchedMesh, instancing, `onBeforeCompile` chunk injection, no per-frame allocation, dispose),
`performance-optimization` (measure first, budgets, before / after on the same machine, CPU throttling), `threejs-gltf-loading`
(GLB structure, sanitised names, why not GLTFLoader + mixers for 20+ people), `shader-programming` (vertex-stage texture fetch,
octahedral normals, blends without branches on per-pixel values), `game-ai` (perceive -> decide -> path -> steer -> animate,
hysteresis, stuck guards, separation by axis instead of all-pairs forces).
