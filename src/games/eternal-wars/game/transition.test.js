import { describe, expect, it, vi } from 'vitest';

vi.mock('@/platform/gfx', () => ({ createLoop: () => ({ start() {}, dispose() {}, setMaxFps() {} }) }));
vi.mock('@/lib/api.js', () => ({ api: { post: async () => ({}) } }));
vi.mock('../render/view.js', () => ({ createView: () => ({ render() {}, resize() {}, setChamber() {}, dispose() {} }) }));
vi.mock('../audio/index.js', () => ({ installAudio: () => ({ dispose() {} }) }));

const { createGame } = await import('./Game.js');

describe('ctx.transition', () => {
  it('emits out, runs the middle step, emits in, then resolves, all in sim time', async () => {
    const game = createGame({ canvas: null, seed: 3 });
    const seen = [];
    game.on((type, d) => type.startsWith('transition') && seen.push(`${type}:${d.phase || d.kind}`));
    let middle = false;
    const done = game.ctx.transition('chamber', () => (middle = true));
    expect(game.ctx.state.paused).toBe(true);
    game.advance(0.5);
    expect(middle).toBe(true);
    game.advance(0.5);
    await done;
    expect(game.ctx.state.paused).toBe(false);
    expect(seen).toEqual(['transition:out', 'transition:in', 'transition:done:chamber']);
    game.dispose();
  });
});

describe('ctx.transition queueing', () => {
  it('runs a second transition after the first instead of overwriting it', async () => {
    const game = createGame({ canvas: null, seed: 4 });
    const order = [];
    const a = game.ctx.transition('chamber', () => order.push('a'));
    const b = game.ctx.transition('chamber', () => order.push('b'));
    game.advance(1.0);
    await a;
    game.advance(1.0);
    await b;
    expect(order).toEqual(['a', 'b']);
    game.dispose();
  });
});
