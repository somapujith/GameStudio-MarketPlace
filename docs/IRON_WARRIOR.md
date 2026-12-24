# Iron Warrior

Iron Warrior is Jalebi Games' powered-armor flight game. Choose a supplied suit in a 3D workshop with illuminated display bays, a circular platform and moving service robots, then deploy into the city.

- Game details: `/games/iron-warrior`
- Play: `/play/iron-warrior`
- Modes: free flight, city patrol, invasion defense and gate run.
- Armor: 13 supplied GLBs, including Mark I, III, IV, V, VII, XVIII, XXIV, XLII, Hulkbuster, Bleeding Edge, two alternate models and the authored flying-pose model.

## Run and build

Use `npm ci`, then `npm run dev`. The development and production build commands prepare the engine automatically. `npm run build` creates the complete site in `dist/`; `npm run build:iron-warrior` rebuilds only the embedded game. The generated HTML, CSS, JavaScript and notices are ignored and rebuilt from source.

The prepared GLBs, thumbnails and per-model credits under `public/iron-warrior/` are included in the repository. Normal builds do not need the original downloads or Sketchfab access. To prepare replacements from the originals, put the files named in `src/games/iron-warrior/suit-catalog.json` into `assets-source/iron-man/incoming/` and run `npm run assets:iron-warrior -- --force`. Preparation uses quantized geometry and WebP textures without geometric simplification; each delivered asset is under the static host's 25 MiB file limit. Original downloads are preserved.

`node scripts/iron-warrior/build.mjs --debug` enables the upstream local debugging interface. Standard builds disable it.

## Controls

Hold **W + Shift** on the tower deck to launch. Use WASD and the mouse to steer, Shift to boost, Space to lift, C to descend/land, and F to toggle flight. Left mouse fires palm pulses, right mouse fires twin beams, and **2** launches a shoulder salvo. **Escape** pauses; **Main menu** returns to the armory. **H** opens the complete flight manual. Controller and touch input use the retained engine controls. Phones use Jalebi's landscape orientation gate.

The **Soundtrack** button opens the music player. The two user-provided local recordings are shipped unchanged under `public/iron-warrior/music/`: Back In Black and If You Want Blood (You've Got It). Playback starts only on a user gesture. Track selection, previous/next, play/pause and a separate music volume are supported; the main game sound switch also mutes music. Playback pauses with gameplay, hidden tabs and the orientation gate, and stops when the embedded game is destroyed. Original source MP3 files remain untouched in the workspace.

The website uses a generated promotional cover for portrait cards and a clean in-game workshop capture as its wide backdrop. Its six-image gallery distinguishes promotional art from actual armory, tower, flight and combat captures. The cover prompt and generation details are recorded in `docs/IRON_WARRIOR_ART.md`.

## Implementation and provenance

`src/games/iron-warrior/` registers the solo game, metadata and iframe lifecycle. The same-origin embedded document isolates the engine's input, audio, workers and rendering; leaving the game destroys that browsing context. Orientation messages validate their origin and source before pausing/resuming. Runtime scripts and styles are external so the game operates under Jalebi's existing script policy; GLB textures use image elements instead of broadening `connect-src` for blob fetches.

`vendor/iron-warrior/aegis/UPSTREAM.md` identifies the source revision and modifications. AEGIS by Mnilax provides the original city, flight, combat, destruction, input and audio systems. Its attribution license permits modifications and commercial use with preserved notices and visible clickable attribution in Credits. Iron Warrior branding is used throughout the player interface; attribution remains in Credits, the original flight manual's Credits, and distributed notices. The supplied model authors, sources, licenses and modifications are listed in `public/iron-warrior/suit-credits.json` and the in-game Credits panel.

The new workshop follows the supplied hall-of-armor reference. The city and tower are the AEGIS environment, not a measured reconstruction of movie Manhattan. Community GLBs are fitted to the retained articulated rig using region-based skin weights; the authored flight-pose model keeps its original pose. Fine finger animation and film-accurate suit assembly are not provided by these assets. Suit statistics are game balance values.

## Verification

Run `npx vitest run src/games/iron-warrior/integration.test.js src/games/registry.test.js src/pages/GameDetail.tutorial.test.js src/platform/paths.test.js src/platform/game/OrientationGate.render.test.js src/platform/game/orientation.test.js src/platform/game/platformGame.test.js worker/security.test.js`. Integration checks build the ignored runtime before inspecting the generated page, so they also work in a clean checkout.

Browser verification covers all 13 selections, tower launch, flight, palm firing, shoulder salvo, four mode launches, returning to the armory, Credits, desktop and landscape layouts. Production-header checks use Wrangler's built assets rather than relying only on Vite. Screenshots from local verification are kept in the ignored `output/playwright/` directory.
