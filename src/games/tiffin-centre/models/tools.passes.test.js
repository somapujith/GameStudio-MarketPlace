// three.js draws a transparent double-sided material in two passes by flipping `material.side` with `needsUpdate = true` (WebGLRenderer
// renderObject): its version is bumped and its program re-resolved on every draw, every frame. No tool the cook's hands (or the stations) hold
// may do that: such a material must be single pass (forceSinglePass) or not double-sided.
import { afterAll, describe, expect, it } from 'vitest';
import { DoubleSide } from 'three';
import { buildViewmodel } from './viewmodel.js';
import { buildTool, TOOL_IDS } from './tools.js';
import { disposeModelCache } from './util.js';

afterAll(() => disposeModelCache());

const twoPass = (root) => {
  const bad = [];
  root.traverse((o) => {
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) if (m.transparent && m.side === DoubleSide && !m.forceSinglePass) bad.push(`${o.parent?.name || ''}/${o.name || o.type}:${m.name || m.type}`);
  });
  return bad;
};

describe('tool materials draw in one pass', () => {
  it('every tool, with its default options and the glass full of chai', () => {
    for (const id of TOOL_IDS) {
      const t = buildTool(id, id === 'steel-glass' ? { fill: 0.8, drink: 'chai' } : undefined);
      expect(twoPass(t.group), id).toEqual([]);
      t.dispose?.();
    }
  });
  it('the first-person hands with every tool warmed', () => {
    const vm = buildViewmodel();
    vm.warmTools();
    expect(twoPass(vm.group)).toEqual([]);
    vm.dispose();
  });
});
