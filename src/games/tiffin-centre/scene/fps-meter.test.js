import { describe, expect, it } from 'vitest';
import { createFpsMeter, fpsText } from './fps-meter.js';

const fakeDoc = () => ({
  createElement: () => {
    const el = { style: {}, textContent: '', attrs: {}, removed: false, setAttribute(k, v) { this.attrs[k] = v; }, remove() { this.removed = true; } };
    return el;
  },
});
const fakeParent = () => ({ kids: [], appendChild(el) { this.kids.push(el); } });

describe('the Show FPS counter', () => {
  it('fpsText rounds and never divides by zero', () => {
    expect(fpsText(30, 500)).toBe('60 fps');
    expect(fpsText(14, 500)).toBe('28 fps');
    expect(fpsText(5, 0)).toBe('0 fps');
  });
  it('is off by default, costs nothing while off, and updates its label twice a second while on', () => {
    let t = 0;
    const parent = fakeParent();
    const m = createFpsMeter(parent, { doc: fakeDoc(), now: () => t });
    expect(m.on).toBe(false);
    m.frame(); // no label: nothing happens
    expect(parent.kids).toEqual([]);
    expect(m.set(true)).toBe(true);
    expect(parent.kids.length).toBe(1);
    const el = parent.kids[0];
    expect(el.style.cssText).toMatch(/pointer-events:none/);
    expect(el.attrs['aria-hidden']).toBe('true');
    // 45 frames over 1 s: the label changes at 0.5 s and at 1 s, not on every frame
    let writes = 0;
    let last = el.textContent;
    for (let i = 1; i <= 45; i++) {
      t = (i * 1000) / 45;
      m.frame();
      if (el.textContent !== last) {
        writes++;
        last = el.textContent;
      }
    }
    expect(writes).toBeLessThanOrEqual(2);
    expect(el.textContent).toBe('45 fps');
    expect(el.style.color).toBe('#fff');
  });
  it('turns red under 30 fps, and set(false) removes the label', () => {
    let t = 0;
    const parent = fakeParent();
    const m = createFpsMeter(parent, { doc: fakeDoc(), now: () => t });
    m.set(true);
    for (let i = 1; i <= 12; i++) {
      t = i * 50;
      m.frame();
    }
    expect(m.text).toBe('20 fps');
    expect(parent.kids[0].style.color).not.toBe('#fff');
    expect(m.set(false)).toBe(false);
    expect(parent.kids[0].removed).toBe(true);
    expect(m.on).toBe(false);
  });
  it('without a document or a parent it is a harmless no-op', () => {
    const m = createFpsMeter(null, { doc: null });
    expect(m.set(true)).toBe(false);
    expect(() => m.frame()).not.toThrow();
    expect(() => m.dispose()).not.toThrow();
  });
});
