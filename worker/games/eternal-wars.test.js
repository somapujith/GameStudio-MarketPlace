import { describe, it, expect } from 'vitest';
import adapter from './eternal-wars.js';
import { GAME_ADAPTERS, getAdapter, missingFromAdapter } from './index.js';

describe('eternal-wars adapter (placeholder)', () => {
  it('has the full required interface, so going live is one line in GAME_ADAPTERS', () => {
    expect(missingFromAdapter(adapter)).toEqual([]);
    expect(adapter.id).toBe('eternal-wars');
  });

  it('is NOT registered while the game is coming soon: no room can be created for it', () => {
    expect(Object.hasOwn(GAME_ADAPTERS, 'eternal-wars')).toBe(false);
    expect(getAdapter('eternal-wars')).toBeNull();
  });

  it('accepts no settings and redacts nothing', () => {
    expect(adapter.validateSettings({ anything: 1 })).toEqual({ ok: true, settings: {} });
    const s = adapter.createGame({ players: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], settings: {}, seed: 1 });
    expect(adapter.redact(s, 'a')).toBe(s);
    expect(adapter.deadlines(s)).toEqual([]);
    expect(adapter.idleAction(s, 'a')).toBeNull();
  });
});
