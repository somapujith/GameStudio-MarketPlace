// Eternal Wars rules: EMPTY PLACEHOLDER. Pure JS, no DOM, no Worker APIs (docs/ADDING_A_GAME.md section 1).
// The real engine replaces these functions: createGame, applyAction, the auto-play move chooser and result.
// Until then a game can be created but nothing can be played: every action is refused and the game never ends.
// The server adapter (worker/games/eternal-wars.js) is NOT registered while the game is coming soon, so no room can run this.
import { GAME_ID, GAME_NAME, MIN_PLAYERS, MAX_PLAYERS } from './catalog.js';

export { GAME_ID, GAME_NAME, MIN_PLAYERS, MAX_PLAYERS };

export const NOT_READY = 'Eternal Wars is not playable yet.';

/** The settings a new table starts with (none yet). */
export const DEFAULT_SETTINGS = Object.freeze({});

/** A new game for `players` ([{ id, name }]). JSON-serialisable. */
export function createGame({ players = [], settings = DEFAULT_SETTINGS, seed = 0 } = {}) {
  return {
    game: GAME_ID,
    players: players.map((p) => ({ id: String(p.id), name: String(p.name ?? '') })),
    settings: { ...settings },
    seed: Number(seed) || 0,
    over: false,
  };
}

/** Every action is refused for now: the same state comes back with an error. */
export function applyAction(state) {
  return { state, events: [], error: NOT_READY };
}

/** Whose decision the game waits for (nobody's yet). */
export function turnPlayerId() {
  return null;
}

/** No move to auto-play for an idle player yet. */
export function chooseMove() {
  return null;
}

export function isOver(state) {
  return !!state?.over;
}

/** Standings in seat order, everyone level on 0 (placeholder). */
export function result(state) {
  const players = state?.players || [];
  return {
    winnerId: null,
    reason: 'placeholder',
    standings: players.map((p) => ({ id: p.id, rank: 1, score: 0 })),
  };
}
