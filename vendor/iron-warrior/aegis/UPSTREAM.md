# Iron Warrior engine provenance

Based on [AEGIS by Mnilax](https://github.com/Mnilax/aegis), revision `25d61f1164977eeb1739b3f65f5efcb68875e3c7` (v0.36.0).

The `src/` modules and runtime `models/glb/` exports are vendored so the game can be built without a network request. Original Blender authoring files, deployment tooling, and generated standalone pages are not required by the Jalebi runtime.

Local modifications: supplied GLB armor loader and animation adapter; workshop armory with illuminated bays and robotic equipment; suit selection, mode selection, loading/error feedback and credits; external script/CSS build for Jalebi's CSP; same-origin lifecycle messages; new helmet display (`hud.js`, `hud-link.js`), pause and armor-offline screens (`menus.js`), and restyled settings, manual, statistics and touch controls; record player (`iron-music.js`) on the engine's master bus, with controller shortcuts; integration into Jalebi's solo game catalogue. Original flight, city, combat, destruction and controller systems are retained.

Keep `LICENSE`, `CREDITS.md`, the generated notices, and the visible in-game credit links with distributions.
