# Iron Warrior

Iron Warrior is Jalebi Games' powered-armor flight game. Choose a supplied suit in a 3D suit bay, compare its figures with the previous one, pick a mission, then deploy into the city.

- Game details: `/games/iron-warrior`
- Play: `/play/iron-warrior`
- Modes: free flight, city patrol, invasion defense and gate run.
- Armor: 13 supplied GLBs, including Mark I, III, IV, V, VII, XVIII, XXIV, XLII, Hulkbuster, Bleeding Edge, two alternate models and the authored flying-pose model.

## Run and build

Use `npm ci`, then `npm run dev`. The development and production build commands prepare the engine automatically. `npm run build` creates the complete site in `dist/`; `npm run build:iron-warrior` rebuilds only the embedded game. The generated HTML, CSS, JavaScript and notices are ignored and rebuilt from source.

The prepared GLBs, thumbnails and per-model credits under `public/iron-warrior/` are included in the repository. Normal builds do not need the original downloads or Sketchfab access. To prepare replacements from the originals, put the files named in `src/games/iron-warrior/suit-catalog.json` into `assets-source/iron-man/incoming/` and run `npm run assets:iron-warrior -- --force`. Preparation uses quantized geometry and WebP textures without geometric simplification; each delivered asset is under the static host's 25 MiB file limit. Original downloads are preserved.

`node scripts/iron-warrior/dev/thumbs.mjs [indexes]` renders the suit portraits (`public/iron-warrior/thumbnails/<id>.webp`) from the fitted models with one camera and light. Run it after changing a suit, its fit or its neutral pose; it needs local Chrome.

`node scripts/iron-warrior/dev/road-flicker.mjs [outDir] [--level=2]` measures how much the street and the building edges crawl while the camera moves (debug build). Road paint, kerbs and paving joints are computed in `aegis/src/street.js`, not painted into a texture.

`node scripts/iron-warrior/build.mjs --debug` enables the upstream local debugging interface. Standard builds disable it. On a debug build, `node scripts/iron-warrior/dev/smoke.mjs` plays all four modes with bots in about a minute and fails on a console error, a NaN position or a mode that does not end. `node scripts/iron-warrior/dev/play.mjs scripts/iron-warrior/dev/flight-poses.mjs outDir 960x540` (`SUITS=3,10`, `STATES=cruise,halt`) flies the real game and draws every flight state from the player's view, behind, the side and the front. The Vitest suite makes a standard build, so build again with `--debug` after running it.

`node scripts/iron-warrior/dev/hidden-start.mjs [case ...]` (debug build) opens the game through its React wrapper in a background tab, in a frame without a size, squeezed in the armory, in flight and while paused, and with a boot that hangs. It fails on a false error, a GL error or a wrong picture size.

## Controls

Hold **W + Shift** on the tower's landing pad to launch. Use WASD and the mouse to steer, Shift to boost, Space to lift, C to descend/land (or to walk instead of jog on foot), and F to toggle flight. Left mouse fires palm pulses, right mouse fires twin beams, and **2** launches a shoulder salvo. **Escape** pauses and resumes; **Armory** in the pause panel returns to suit selection. **H** opens the complete flight manual. In the suit bay, drag turns the suit, wheel or pinch zooms, left/right arrows change suit, up/down arrows change mission, a click on a background suit selects it, **G** hides the interface and **Enter** deploys. Controller and touch input use the retained engine controls. Phones use Jalebi's landscape orientation gate.

## Music

The record at the bottom right (`iron-music.js`, `iron-music.css`) plays in the armory and in flight. Click the disc to play or pause. Keys: `\` play or pause, `[` previous, `]` next. Controller: hold View and press Y, LB or RB. Music starts after the first click or key press, stops while the tab is hidden, drops in the pause menu, ducks under explosions and beams, and follows the game's mute key and master volume.

- **Original score**: `public/iron-warrior/music/tracks.json` lists the bundled songs. They were composed for this game and synthesised by `python scripts/iron-warrior/music/render.py` (numpy, scipy and ffmpeg; no samples). To add a licensed recording, put the file in that folder and add one entry to `tracks` with `id`, `title`, `artist`, `file`, `seconds` and `license`. `label` is optional.
- **Your songs**: files a player adds are kept in their browser's IndexedDB and are never uploaded.
- **Spotify**: entries in `spotify` hold a track id only. Nothing is requested until a player picks one; then Spotify's own embedded player loads and streams it (a preview for listeners who are not signed in there). Only the game page's CSP allows `frame-src https://open.spotify.com`. On Cloudflare the page is served at `/iron-warrior/`, so `public/_headers` has a rule for that path as well as for `index.html`.

The record player's **Song list** includes a **Provided recordings** section containing the two user-provided local MP3s: Back In Black and If You Want Blood (You've Got It). Their files are shipped unchanged under `public/iron-warrior/music/` and listed in the `provided` array of `tracks.json`. They retain their original copyright and are distinct from the original score and player-imported files. They play through the existing master audio bus, with track selection, previous/next, play/pause, seeking and music volume. Playback starts after a user gesture, stops in hidden tabs and the orientation gate, drops in volume during pause, and stops when the embedded game is destroyed. Original source MP3 files remain untouched in the workspace.

The website uses a generated promotional cover for portrait cards and a clean in-game workshop capture as its wide backdrop. Its six-image gallery distinguishes promotional art from actual armory, tower, flight and combat captures. The cover prompt and generation details are recorded in `docs/IRON_WARRIOR_ART.md`.

## Implementation and provenance

`src/games/iron-warrior/` registers the solo game, metadata and iframe lifecycle. The same-origin embedded document isolates the engine's input, audio, workers and rendering; leaving the game destroys that browsing context. Orientation messages validate their origin and source before pausing/resuming. Runtime scripts and styles are external so the game operates under Jalebi's existing script policy; GLB textures use image elements instead of broadening `connect-src` for blob fetches.

`vendor/iron-warrior/aegis/UPSTREAM.md` identifies the source revision and modifications. AEGIS by Mnilax provides the original city, flight, combat, destruction, input and audio systems. Its attribution license permits modifications and commercial use with preserved notices and visible clickable attribution in Credits. Iron Warrior branding is used throughout the player interface; attribution remains in Credits, the original flight manual's Credits, and distributed notices. The supplied model authors, sources, licenses and modifications are listed in `public/iron-warrior/suit-credits.json` and the in-game Credits panel.

`boot.js` downloads `runtime.js` with byte progress and then reports each start-up stage; the React wrapper draws the same closed bay door until the first `iron-warrior:boot` message, so loading reads as one screen. `iron-warrior:ready` is the engine's last start-up message, sent once the armory has been drawn. `bootWatch.js` shows "stopped responding" after 90 s without progress. It does not count time while the tab is hidden, the frame has no size or the orientation gate covers it, because `img.decode()` and animation frames wait in a hidden tab. Sizes come from `room.js`, which keeps the last real window size, so no render target is ever empty. `iron-bay.js` holds the bay's merged geometry and baked lamp light, `iron-hangar.js` its layout, camera, floor mirror and suit changes, `iron-ui.js` the interface. Background bays hold only suits under 1 MB, are placed from the measured panels, and power down when the chosen suit would cover them.

The `mark-4-studio` suit goes through `scripts/iron-warrior/resmooth.mjs` after compression. Its supplied normals ran across hard plate edges and broke the glossy reflections into spikes; the script rebuilds them and drops unused vertex data.

The suit bay follows the supplied hall-of-armor reference. The city is the AEGIS environment, not a measured reconstruction of movie Manhattan. The home tower is the supplied "Avengers Tower 001" model by Leo.Leung (CC BY 4.0), converted by `scripts/iron-warrior/tower.py` into `vendor/iron-warrior/aegis/models/tower.bin`; it is solid and takes scorch marks but does not collapse. Community GLBs are fitted to the retained articulated rig using region-based skin weights; the authored flight-pose model keeps its original pose. Fine finger animation and film-accurate suit assembly are not provided by these assets. Suit statistics are game balance values.

The man inside the suit (`public/iron-warrior/pilot.glb`) is the supplied "Tony Stark" model by Nathang30, **CC BY-NC-SA 4.0: non-commercial use only**. The download is one still figure; `node scripts/iron-warrior/person.mjs tony_stark.glb` (needs Blender) gives it a skeleton, combs the back of the hair and shrinks it. `iron-hero.js` fits it like a suit and `strip36.js` shows it plate by plate.

## Verification

Run `npx vitest run src/games/iron-warrior src/games/registry.test.js src/pages/GameDetail.tutorial.test.js src/platform/paths.test.js src/platform/game/OrientationGate.render.test.js src/platform/game/orientation.test.js src/platform/game/platformGame.test.js worker/security.test.js`. Integration checks build the ignored runtime before inspecting the generated page, so they also work in a clean checkout.

Browser verification covers all 13 selections, tower launch, flight, palm firing, shoulder salvo, four mode launches, returning to the armory, Credits, desktop and landscape layouts. Production-header checks use Wrangler's built assets rather than relying only on Vite. Screenshots from local verification are kept in the ignored `output/playwright/` directory.
