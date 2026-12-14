// The cpu-floor stream's HUD helpers (docs/people/cpu-floor.md): in-place text writes, value comparison for memoised items, the shared and deferred
// free-rectangle measure, the allocation-free `out` parameters and the frame bus's snapshot semantics.
import { describe, expect, it } from 'vitest';
import { RING_STEPS, ringValue, setText } from './domWrite.js';
import { sameData } from './hooks.js';
import { createProjector } from './projector.js';
import { clampBubble, edgePlacement } from './offscreen.js';
import { createFrameBus } from './frameBus.js';
import { dropY } from '../../scene/weather.js';

/** A minimal element: one optional text child (what the HUD counters are). */
function fakeEl(initial = null) {
  const el = {
    firstChild: null,
    replaced: 0,
    set textContent(v) {
      this.replaced++;
      this.firstChild = v === '' ? null : { nodeType: 3, data: String(v), nextSibling: null };
    },
    get textContent() {
      return this.firstChild ? this.firstChild.data : '';
    },
  };
  if (initial !== null) el.textContent = initial;
  el.replaced = 0;
  return el;
}

describe('setText: counters change their text node in place', () => {
  it('creates the text node once, then only changes its data (no node inserted: no :has() re-match of the page)', () => {
    const el = fakeEl();
    setText(el, '5');
    expect(el.textContent).toBe('5');
    expect(el.replaced).toBe(1);
    const node = el.firstChild;
    setText(el, '4');
    setText(el, '');
    setText(el, '12');
    expect(el.firstChild).toBe(node); // the same node all along
    expect(el.textContent).toBe('12');
    expect(el.replaced).toBe(1);
  });
  it('an empty string keeps an (empty) text node; nothing to do on an element that has none', () => {
    const el = fakeEl('3');
    setText(el, '');
    expect(el.firstChild && el.firstChild.data).toBe('');
    const bare = fakeEl();
    setText(bare, '');
    expect(bare.replaced).toBe(0);
    expect(() => setText(null, 'x')).not.toThrow();
  });
  it('falls back to textContent when the element has other children', () => {
    const el = fakeEl();
    el.firstChild = { nodeType: 1, nextSibling: null };
    setText(el, 'x');
    expect(el.replaced).toBe(1);
  });
});

describe('sameData: value comparison for memoised HUD items', () => {
  it('compares plain data by value and ignores functions', () => {
    const a = { t: { id: 3, chips: [{ dish: 'dosa', served: false }], badges: [] }, on: true, onTap: () => 1 };
    const b = { t: { id: 3, chips: [{ dish: 'dosa', served: false }], badges: [] }, on: true, onTap: () => 2 };
    expect(sameData(a, b)).toBe(true);
    expect(sameData(a, { ...b, on: false })).toBe(false);
    expect(sameData(a, { ...b, t: { ...b.t, chips: [{ dish: 'dosa', served: true }] } })).toBe(false);
    expect(sameData({ x: 1 }, { x: 1, y: undefined })).toBe(false); // a key more is a difference
    expect(sameData([1, 2], { 0: 1, 1: 2 })).toBe(false);
  });
  it('sets and maps by identity only; too deep is "different" (a re-render, never a stale one)', () => {
    const s = new Set(['a']);
    expect(sameData({ s }, { s })).toBe(true);
    expect(sameData({ s }, { s: new Set(['a']) })).toBe(false);
    expect(sameData({ a: { b: { c: { d: 1 } } } }, { a: { b: { c: { d: 1 } } } }, 2)).toBe(false);
  });
});

describe('projector.bounds: one measure for both layers, never inside a frame after the first', () => {
  it('measures at once the first time, then at most every 400 ms, in a task after the frame', async () => {
    const p = createProjector();
    let n = 0;
    const measure = () => {
      n++;
      return { top: n, bottom: 500, left: 0, right: 800 };
    };
    const b = p.bounds(1000, measure, null, 800, 600);
    expect(n).toBe(1);
    expect(b.top).toBe(1);
    p.bounds(1200, measure, null, 800, 600); // within the period: cached
    expect(n).toBe(1);
    const b2 = p.bounds(1500, measure, null, 800, 600); // due: asked for, not measured inside the frame
    expect(n).toBe(1);
    expect(b2.top).toBe(1);
    p.bounds(1516, measure, null, 800, 600); // the next frame before the task ran: no second request
    await new Promise((r) => setTimeout(r, 0));
    expect(n).toBe(2);
    expect(p.bounds(1530, measure, null, 800, 600).top).toBe(2);
  });
});

describe('allocation-free out parameters give the same answers', () => {
  it('clampBubble', () => {
    const bounds = { top: 50, bottom: 700, left: 10, right: 1200 };
    for (const pt of [{ x: 5, y: 5 }, { x: 600, y: 400 }, { x: 2000, y: 900 }]) {
      const out = { x: 0, y: 0 };
      const r = clampBubble(pt, { w: 120, h: 80 }, bounds, 4, out);
      expect(r).toBe(out);
      expect(r).toEqual(clampBubble(pt, { w: 120, h: 80 }, bounds));
    }
    expect(clampBubble({ x: 3, y: 4 }, { w: 1, h: 1 }, null, 4, { x: 0, y: 0 })).toEqual({ x: 3, y: 4 });
  });
  it('edgePlacement', () => {
    const out = { side: 'right', x: 0, y: 0 };
    const p = { x: -50, y: 300, visible: true };
    const r = edgePlacement(p, 800, 600, 'right', out);
    expect(r).toBe(out);
    expect({ ...r }).toEqual(edgePlacement(p, 800, 600, 'right'));
    expect(edgePlacement({ x: 100, y: 100, visible: true }, 800, 600, 'right', out)).toBe(null); // on screen
  });
  it('weather.dropY', () => {
    const out = { y: 0, landed: false };
    for (const tau of [0, 0.2, 0.9]) {
      const r = dropY(tau, 2.5, 0, 9.8, out);
      expect(r).toBe(out);
      expect({ ...r }).toEqual(dropY(tau, 2.5, 0));
    }
  });
});

describe('frame bus: a snapshot per frame without allocating', () => {
  it('a callback added during a frame runs from the next frame; one removed during a frame still runs in it', () => {
    const q = [];
    const bus = createFrameBus({ raf: (fn) => (q.push(fn), q.length), caf: () => {}, now: () => 0 });
    const seen = [];
    let offB = null;
    const offA = bus.add(() => {
      seen.push('a');
      if (!offB) offB = bus.add(() => seen.push('b'));
    });
    const offC = bus.add(() => {
      seen.push('c');
      offA();
    });
    q.shift()();
    expect(seen).toEqual(['a', 'c']); // b was added during the frame
    seen.length = 0;
    q.shift()();
    expect(seen).toEqual(['c', 'b']); // a removed itself last frame
    offB();
    offC();
    expect(bus.size()).toBe(0);
  });
});

describe('hudHz: the frame bus at most so many times a second', () => {
  it('runs every frame without a rate, and at the tier rate with one (3/4 tolerance: a slightly fast display never halves it)', async () => {
    const { hudIntervalMs } = await import('./hudRate.js');
    const q = [];
    let t = 0;
    let gap = 0;
    const bus = createFrameBus({ raf: (fn) => (q.push(fn), q.length), caf: () => {}, now: () => t, minIntervalMs: () => gap });
    let runs = 0;
    bus.add(() => runs++);
    const frames = (n, dt) => {
      for (let i = 0; i < n; i++) {
        t += dt;
        q.shift()();
      }
    };
    frames(60, 1000 / 60);
    expect(runs).toBe(60);
    runs = 0;
    gap = 1000 / 20; // hudHz 20 on a 60 Hz display: every third frame
    frames(60, 1000 / 60);
    expect(runs).toBe(20);
    runs = 0;
    gap = 1000 / 60; // hudHz 60 on a 61 Hz display: never halved
    frames(61, 1000 / 61);
    expect(runs).toBe(61);
    // the knob: read from the tier's row, absent or 0 = every frame, a scene without getQuality = every frame
    const table = { lite: { hudHz: 20 }, low: { hudHz: 0 }, medium: {} };
    expect(hudIntervalMs({ getQuality: () => 'lite' }, table)).toBe(50);
    expect(hudIntervalMs({ getQuality: () => 'low' }, table)).toBe(0);
    expect(hudIntervalMs({ getQuality: () => 'medium' }, table)).toBe(0);
    expect(hudIntervalMs(null, table)).toBe(0);
    expect(hudIntervalMs({ getQuality: () => { throw new Error('x'); } }, table)).toBe(0);
  });
});

describe('ringValue: a ring fill at the precision the ring can show (floor-cpu)', () => {
  it('rounds to 1/100 of a turn, clamps, and survives junk', () => {
    expect(RING_STEPS).toBe(100);
    expect(ringValue(0.4234)).toBe('0.42');
    expect(ringValue(0.4251)).toBe('0.43');
    expect(ringValue(1.2)).toBe('1.00');
    expect(ringValue(-0.1)).toBe('0.00');
    expect(ringValue(Number.NaN)).toBe('0.00');
  });
  it('a patience ring draining over 60 s at a 15 Hz HUD changes ~100 times, not 900', () => {
    let last = null;
    let writes = 0;
    for (let i = 0; i <= 900; i++) {
      const v = ringValue(1 - i / 900);
      if (v !== last) {
        writes++;
        last = v;
      }
    }
    expect(writes).toBe(101);
  });
});
