// Eternal Wars server adapter: EMPTY PLACEHOLDER with the full required interface (worker/games/index.js header).
//
// NOT REGISTERED: while Eternal Wars is a coming-soon teaser this adapter is deliberately left out of GAME_ADAPTERS in
// worker/games/index.js, so POST /api/rooms refuses the game ('unknown game') and no room can run the empty rules.
// To go live: write the rules in shared/eternal-wars/, fill this adapter in, add it to GAME_ADAPTERS, set the manifest's
// status to 'live' (src/games/eternal-wars/manifest.js) and keep the settings schema equal to validateSettings.
import { GAME_ID, GAME_NAME, MIN_PLAYERS, MAX_PLAYERS, DEFAULT_SETTINGS, createGame, applyAction, turnPlayerId, chooseMove, isOver, result } from '../../shared/eternal-wars/index.js';

export default {
  id: GAME_ID,
  name: GAME_NAME,
  minPlayers: MIN_PLAYERS,
  maxPlayers: MAX_PLAYERS,
  defaultSettings: DEFAULT_SETTINGS,

  /** No settings yet: anything sent is ignored, the defaults are used. */
  validateSettings() {
    return { ok: true, settings: { ...DEFAULT_SETTINGS } };
  },
  createGame,
  applyAction,
  turnPlayerId,
  /** No game timers yet. */
  deadlines() {
    return [];
  },
  idleAction(state, playerId) {
    return chooseMove(state, playerId);
  },
  isOver,
  result,
  /** Nothing is hidden yet. */
  redact(state) {
    return state;
  },
};
