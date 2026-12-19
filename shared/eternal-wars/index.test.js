import { describe, it, expect } from 'vitest';
import { GAME_ID, NOT_READY, createGame, applyAction, isOver, result, turnPlayerId, chooseMove } from './index.js';

describe('eternal-wars placeholder engine', () => {
  const players = [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Ravi' }];

  it('creates a JSON-serialisable game for the players', () => {
    const s = createGame({ players, seed: 7 });
    expect(s.game).toBe(GAME_ID);
    expect(s.players.map((p) => p.id)).toEqual(['a', 'b']);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
    expect(isOver(s)).toBe(false);
  });

  it('refuses every action and keeps the same state (nothing is playable yet)', () => {
    const s = createGame({ players });
    const r = applyAction(s, { type: 'anything', playerId: 'a' });
    expect(r.state).toBe(s);
    expect(r.error).toBe(NOT_READY);
    expect(r.events).toEqual([]);
    expect(turnPlayerId(s)).toBeNull();
    expect(chooseMove(s, 'a')).toBeNull();
  });

  it('reports a level result with every player', () => {
    const r = result(createGame({ players }));
    expect(r.winnerId).toBeNull();
    expect(r.standings).toEqual([{ id: 'a', rank: 1, score: 0 }, { id: 'b', rank: 1, score: 0 }]);
  });
});
