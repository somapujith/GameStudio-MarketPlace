import { describe, expect, it } from 'vitest';
import { bindingParts } from './Settings.jsx';

describe('settings bindings', () => {
  it('splits a binding into key plates and words', () => {
    expect(bindingParts('W A S D / arrows').map((p) => p.t)).toEqual(['W', 'A', 'S', 'D', 'arrows']);
    expect(bindingParts('Left click / J')).toEqual([
      { t: 'Left click', kind: 'text' },
      { t: 'J', kind: 'key' },
    ]);
    expect(bindingParts('Hold the special button')[0].kind).toBe('text');
    expect(bindingParts('')).toEqual([]);
  });
});
