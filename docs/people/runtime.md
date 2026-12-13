# People runtime (stream `runtime`, branch `people/runtime`)

Real, motion-captured Microsoft Rocketbox people in Tiffin Centre: every customer (all six kinds and the family's child), the tiffin
delivery rider, the GHMC inspector and the other players' cooks are GPU-skinned avatars that play shared mocap clips, walk paths at a
human speed with the walk clip matched to the ground speed, step up to the counter to eat and pay, gesture, talk, blink and look at the
cook. The procedural people stay as the fallback when the files cannot be had (offline, a 404): the two are never mixed.

(This file is filled in as the work lands; the numbers are in "Measurements".)

## Architecture

`src/games/tiffin-centre/people/`

| file | what |
|---|---|
| `library.js` | `loadPeople({ tier, cfg, base })`: ONE `GLTFLoader`, the manifest, the core clip libraries, the avatars (preloaded within a byte budget, the rest after the reveal one file at a time), texture uploads spread one per frame (`lib.tick()`), the canonical material (one program for every avatar), `lib.spawn(id or { role, seed })`, `lib.pick`, `lib.loadRest()`. CSP-safe embedded textures (createImageBitmap on the Blob, not fetch() of a blob: URL), meshopt decoder only when a file asks for it. |
| `person.js` | `createPerson(lib, entry)`: `SkeletonUtils.clone` (one skeleton for both primitives), one `AnimationMixer`, weight cross-fades (`blend.js`), speed-matched locomotion, one-shot gestures, arm IK, head / neck / eye look-at, face on bones (blink, jaw, smile / frown, brows), props in the hand grips. API: `group, height, triangles, play(intent), setBase, gesture, setMotion, lookAt, setFace, setSpeaking, hold, grip, reach, mouth, bone, update(dt, t, full), dispose`. |
| `actor.js` | `createActor(lib, { kind, seed, role })`: a customer / rider / inspector made of real people (the family adds its child) with the OLD customer API (`setMood, setPatience, setExpression, setSpeaking, lookAt, update, dispose, triangles, group, kind`) plus `setPhase, setMotion, setServed, setPoints, setRingOffset, verdict, carry`; the one-draw patience ring, the glowing note, the angry steam, props, the eating and paying IK. |
| `cook.js` | phase B: `createCook(lib, { color, name })` with the `buildAvatar` API (`setPose` with the same POSES, `setHands, setFacing, setLane, setExpression, lookAt, update, dispose`): apron in the player's colour on the pelvis / spine bones, name tag, work clips, tools in the hand bone, carried dishes. |
| `intents.js` | a stand-in brain with the brain contract's interface (used until `people/brain.js` lands). |
| `props.js`, `ring.js` | what people hold (glass, note, phone, umbrella, parcel, rider's bag, clipboard, paper) from the game's own models; the patience ring as one ShaderMaterial draw. |
| `clips.js`, `blend.js`, `ik.js`, `walkpath.js`, `manifest.js`, `bones.js` | pure, unit-tested parts: clip binding by bone name, pelvis scale, cross-fade rules, two-bone IK, walk paths, manifest + tier knobs. |
