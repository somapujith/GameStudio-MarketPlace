// Eternal Wars: EMPTY PLACEHOLDER plugin. Listed in the catalogue as a coming-soon teaser with placeholder copy and the
// generic coming-soon art; nothing is playable. Every piece of a real game exists so the work can start here:
//   rules           shared/eternal-wars/        (placeholder engine: every action refused)
//   online screen   ./OnlineGame.jsx            (shows the "coming soon" card; wired into `loaders` when the game goes live)
//   host settings   ./settings.js               (empty schema)
//   server adapter  worker/games/eternal-wars.js (NOT registered in GAME_ADAPTERS until the game goes live)
// To go live: fill those in, register the adapter, give the game its own cover / icon (src/components/art/hub/) and set status 'live'.
// Keep this file TINY: no engine, no pages (docs/ADDING_A_GAME.md sections 2 and 9).
import makeSoon from '../_soon/make.js';
import { GAME_ID, GAME_NAME, MIN_PLAYERS, MAX_PLAYERS } from '@shared/eternal-wars/catalog.js';
import { LOBBY_SETTINGS, SETTINGS_SCHEMA, settingsSummary } from './settings.js';

export default {
  ...makeSoon({
    id: GAME_ID,
    name: GAME_NAME,
    tagline: 'Coming soon', // placeholder (48 chars max)
    description: 'Eternal Wars is in the works. Details coming soon.', // placeholder
    category: 'board', // placeholder: board | card | arcade | social | word | sports (CATEGORIES in registry.js)
    players: { min: MIN_PLAYERS, max: MAX_PLAYERS }, // placeholder
    duration: 'TBD', // placeholder
    theme: { accent: '#9aa0b4', accent2: '#5d6378', bg: '#15161c' }, // placeholder
    features: [],
    tags: [],
    highlights: [],
  }),
  // howToPlay, stats and badges are left out on purpose: the game page hides a section whose field is missing, while an
  // empty `stats: []` would draw an empty leaderboard. Add them when the game has rules.
  settings: SETTINGS_SCHEMA,
  lobbySettings: LOBBY_SETTINGS,
  summarize: settingsSummary,
  // No `loaders` while the game is coming soon (a teaser must carry none: registry.test.js). When it goes live add:
  //   loaders: { onlineGame: () => import('./OnlineGame.jsx') },
};
