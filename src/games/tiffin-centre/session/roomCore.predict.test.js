// Online, the room session tells the scene what a dispatch implies at once (the local check already computed it), so the cook's own hands do
// not wait a round trip for the server's echo; a refusal from the server lets them go. Visual only: the game state still comes from the server.
import { describe, expect, it, vi } from 'vitest';
import { createGame } from '@shared/tiffin-centre/index.js';
import { createRoomSessionCore } from './roomCore.js';

const ME = '42';
const newState = () => createGame({ players: [{ id: ME, name: 'Asha' }, { id: '7', name: 'Ravi' }], settings: { level: 1, pace: 'normal' }, seed: 3 });
const room = { code: 'ABC234', status: 'playing', players: [{ id: ME, name: 'Asha', connected: true }] };

function setup() {
  const sent = [];
  const core = createRoomSessionCore({ meId: ME, send: (msg) => (sent.push(msg), true), leave: vi.fn(), now: () => 0, setTimer: () => 1, clearTimer: () => {} });
  core.setConnection('open');
  core.setRoom(room);
  core.handleState({ state: newState(), events: [], seq: 1, fresh: true });
  return { core, sent };
}

describe('room session: predicted events for the scene', () => {
  it('a dispatch the local check accepts hands its events to onPredict, before anything comes back', () => {
    const { core, sent } = setup();
    const seen = [];
    const off = core.session.onPredict((p) => seen.push(p));
    expect(core.session.dispatch({ type: 'cook', station: 'tawa1', slot: 0, dish: 'dosa' })).toBe(true);
    expect(sent).toHaveLength(1);
    expect(seen).toHaveLength(1);
    const ev = seen[0].events.find((e) => e.type === 'cook-start');
    expect(ev).toMatchObject({ type: 'cook-start', station: 'tawa1', slot: 0, by: ME });
    off();
    core.session.dispatch({ type: 'cook', station: 'tawa1', slot: 1, dish: 'dosa' });
    expect(seen).toHaveLength(1);
  });

  it('predicts nothing for a refused or coalesced action, a walk for a move; a server refusal says refused', () => {
    const { core } = setup();
    const seen = [];
    core.session.onPredict((p) => seen.push(p));
    expect(core.session.dispatch({ type: 'take', station: 'tawa1', slot: 0 })).toBe(false); // nothing there: the local check refuses
    expect(core.session.dispatch({ type: 'emote', e: 'wave' })).toBe(true); // coalesced, not a walk: nothing to predict
    expect(seen).toHaveLength(0);
    core.session.dispatch({ type: 'move', to: 'chai1' }); // a walk: the cook walks there at once
    core.session.dispatch({ type: 'move' });
    expect(seen.splice(0)).toEqual([{ move: 'chai1' }, { move: null }]);
    core.setError('Already there.'); // a quiet error is not a refusal of an action
    expect(seen).toHaveLength(0);
    core.setError('Someone else took it.');
    expect(seen).toEqual([{ refused: true }]);
    // a bad listener does not break the dispatch
    core.session.onPredict(() => {
      throw new Error('boom');
    });
    expect(core.session.dispatch({ type: 'cook', station: 'tawa1', slot: 0, dish: 'dosa' })).toBe(true);
    expect(core.session.onPredict(null)()).toBeUndefined();
  });
});

describe('room session: a walk back to the same place is never dropped', () => {
  function clocked() {
    const sent = [];
    const clock = { t: 0 };
    const core = createRoomSessionCore({ meId: ME, send: (msg) => (sent.push(msg), true), leave: vi.fn(), now: () => clock.t, setTimer: () => 1, clearTimer: () => {} });
    core.setConnection('open');
    core.setRoom(room);
    const s0 = newState();
    s0.players[ME].at = 'tawa1';
    core.handleState({ state: s0, events: [], seq: 1, fresh: true });
    let seq = 1;
    const serverAt = (at) => {
      const s = structuredClone(core.session.state);
      s.players[ME].at = at;
      clock.t += 1000;
      core.handleState({ state: s, events: [], seq: ++seq });
    };
    const moves = () => sent.filter((m) => (m.action || m).type === 'move').map((m) => (m.action || m).to);
    return { core, sent, clock, serverAt, moves };
  }

  it('after the server cleared `at` (resign / reconnect), a move to where we were is sent again', () => {
    const { core, serverAt, moves } = clocked();
    core.session.dispatch({ type: 'move', to: 'chai1' });
    expect(moves()).toEqual(['chai1']);
    serverAt('chai1'); // the echo
    serverAt(null); // a reconnect / resign clears it
    core.session.dispatch({ type: 'move', to: 'chai1' });
    expect(moves()).toEqual(['chai1', 'chai1']);
  });

  it('after the server refused a walk, the same walk again is sent', () => {
    const { core, clock, moves } = clocked();
    core.session.dispatch({ type: 'move', to: 'chai1' });
    core.setError('You cannot go there.');
    clock.t += 1000;
    core.session.dispatch({ type: 'move', to: 'chai1' });
    expect(moves()).toEqual(['chai1', 'chai1']);
  });

  it('still drops a real duplicate (the server has us where we asked)', () => {
    const { core, serverAt, clock, moves } = clocked();
    core.session.dispatch({ type: 'move', to: 'chai1' });
    serverAt('chai1');
    clock.t += 1000;
    core.session.dispatch({ type: 'move', to: 'chai1' });
    expect(moves()).toEqual(['chai1']);
  });
});
