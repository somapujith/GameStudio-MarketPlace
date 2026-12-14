import { describe, expect, it, vi } from 'vitest';
import { disposeAll } from './teardown.js';

describe('disposeAll (the scene teardown)', () => {
  it('a step that throws does not skip the ones after it: the context release still runs', () => {
    const order = [];
    const log = vi.fn();
    const errors = disposeAll(
      [
        ['sync', () => order.push('sync')],
        ['street', () => {
          order.push('street');
          throw new TypeError("Cannot read properties of null (reading 'dispose')"); // the crowd's double dispose (three r187 BatchedMesh)
        }],
        ['stall', () => order.push('stall')],
        ['gfx', () => order.push('gfx')],
        ['context', () => order.push('context')],
      ],
      { log },
    );
    expect(order).toEqual(['sync', 'street', 'stall', 'gfx', 'context']);
    expect(errors.map((e) => e.name)).toEqual(['street']);
    expect(errors[0].error).toBeInstanceOf(TypeError);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toBe('street');
  });

  it('logs with console.error by default, and a throwing logger cannot stop it either', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ran = [];
    disposeAll([['a', () => { throw new Error('x'); }], ['b', () => ran.push('b')]]);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    disposeAll([['a', () => { throw new Error('x'); }], ['b', () => ran.push('b2')]], { log: () => { throw new Error('logger'); } });
    expect(ran).toEqual(['b', 'b2']);
  });
});
