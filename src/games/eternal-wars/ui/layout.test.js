import { describe, expect, it, vi } from 'vitest';
import { isCompact, nextFocus, uiScale, wrapIndex } from './layout.js';
import { applySettings, DEFAULTS, loadSettings, sanitizeSettings } from './settings.js';
import { createDialogueControl, NEXT_LOCK_MS } from './dialogue.js';
import { realmCard, reduceTransition, transitionLook } from './transition.js';

describe('uiScale', () => {
  it('follows the viewport height', () => {
    expect(uiScale(1280, 720)).toBe(1);
    expect(uiScale(1920, 1080)).toBe(1.5);
    expect(uiScale(2560, 1440)).toBe(2);
    expect(uiScale(3840, 2160)).toBe(3); // 4K: the same layout, three times the pixels
    expect(uiScale(844, 390)).toBe(0.66); // a phone in landscape: the floor
    expect(uiScale(1366, 600)).toBe(0.83);
  });
  it('is limited by a narrow window', () => {
    expect(uiScale(800, 1080)).toBe(0.8);
  });
  it('defaults to 1 for junk', () => {
    expect(uiScale(0, 0)).toBe(1);
    expect(uiScale('x', 'y')).toBe(1);
  });
  it('knows a compact (phone) screen', () => {
    expect(isCompact(844, 390)).toBe(true);
    expect(isCompact(1280, 720)).toBe(false);
  });
});

describe('nextFocus (spatial menu navigation)', () => {
  // three cards in a row, a button under the middle one
  const rects = [
    { x: 0, y: 0, w: 100, h: 200 },
    { x: 120, y: 0, w: 100, h: 200 },
    { x: 240, y: 0, w: 100, h: 200 },
    { x: 140, y: 260, w: 60, h: 30 },
  ];
  it('moves left and right along the row', () => {
    expect(nextFocus(rects, 0, 'right')).toBe(1);
    expect(nextFocus(rects, 1, 'right')).toBe(2);
    expect(nextFocus(rects, 1, 'left')).toBe(0);
  });
  it('goes down to the nearest item and stays put at an edge', () => {
    expect(nextFocus(rects, 0, 'down')).toBe(3);
    expect(nextFocus(rects, 2, 'right')).toBe(2);
    expect(nextFocus(rects, 3, 'up')).toBe(1);
  });
  it('starts at the first item when nothing is focused', () => {
    expect(nextFocus(rects, -1, 'down')).toBe(0);
    expect(nextFocus([], 0, 'down')).toBe(-1);
  });
  it('wraps a linear index', () => {
    expect(wrapIndex(2, 1, 3)).toBe(0);
    expect(wrapIndex(0, -1, 3)).toBe(2);
    expect(wrapIndex(0, 1, 0)).toBe(-1);
  });
});

describe('settings', () => {
  it('sanitizes anything into a full settings object', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULTS);
    expect(sanitizeSettings({ quality: 'ultra', volume: 4, music: -1, sfx: '0.5', reducedMotion: 'yes' })).toEqual({
      quality: 'medium',
      volume: 1,
      music: 0,
      sfx: 0.5,
      reducedMotion: false,
      hints: 'auto',
    });
  });
  it('loads the saved settings over the live quality and motion preference', () => {
    const ctx = { quality: { tier: 'low', reducedMotion: true }, save: { get: () => ({ music: 0.2 }) } };
    expect(loadSettings(ctx)).toMatchObject({ quality: 'low', reducedMotion: true, music: 0.2, volume: DEFAULTS.volume });
  });
  it('saves, applies the quality and motion, and announces them', () => {
    const store = {};
    const ctx = {
      quality: { tier: 'medium', reducedMotion: false },
      save: { get: (k, d) => store[k] ?? d, set: (k, v) => (store[k] = v) },
      view: { setQuality: vi.fn() },
      emit: vi.fn(),
    };
    const next = applySettings(ctx, { quality: 'high', reducedMotion: true, sfx: 0.3 });
    expect(next).toMatchObject({ quality: 'high', reducedMotion: true, sfx: 0.3 });
    expect(store.settings).toEqual(next);
    expect(ctx.view.setQuality).toHaveBeenCalledWith('high');
    expect(ctx.quality.reducedMotion).toBe(true);
    expect(ctx.emit).toHaveBeenCalledWith('settings', next);
  });
  it('never throws without a view or a save', () => {
    expect(() => applySettings({}, { volume: 0.1 })).not.toThrow();
    expect(() => applySettings(null, null)).not.toThrow();
  });
});

describe('the dialogue controller', () => {
  const make = (withDialogue = true) => {
    const ctx = { emit: vi.fn(), closeMenu: vi.fn(), dialogue: withDialogue ? { next: vi.fn(), skip: vi.fn() } : undefined };
    return { ctx, ctl: createDialogueControl(ctx, { cps: 10 }) };
  };
  it('types a line out over time', () => {
    const { ctl } = make();
    ctl.startLine('a', 'Rise, prince.', 0);
    expect(ctl.count(0)).toBe(0);
    expect(ctl.count(500)).toBe(5);
    expect(ctl.done).toBe(false);
    expect(ctl.count(5000)).toBe(13);
    expect(ctl.done).toBe(true);
  });
  it('Next first completes the line, then asks for the next one', () => {
    const { ctx, ctl } = make();
    ctl.startLine('a', 'Rise, prince.', 0);
    expect(ctl.advance(100)).toBe('reveal');
    expect(ctl.count(100)).toBe(13);
    expect(ctx.dialogue.next).not.toHaveBeenCalled();
    expect(ctl.advance(200)).toBe('next');
    expect(ctx.dialogue.next).toHaveBeenCalledTimes(1);
  });
  it('ignores a double press while the next line arrives', () => {
    const { ctx, ctl } = make();
    ctl.startLine('a', 'Hi', 0, true);
    expect(ctl.advance(1000)).toBe('next');
    expect(ctl.advance(1000 + NEXT_LOCK_MS / 2)).toBe('locked');
    expect(ctx.dialogue.next).toHaveBeenCalledTimes(1);
    ctl.startLine('b', 'Again', 1100, true); // a new line unlocks at once
    expect(ctl.advance(1101)).toBe('next');
    expect(ctx.dialogue.next).toHaveBeenCalledTimes(2);
  });
  it('Skip ends the conversation', () => {
    const { ctx, ctl } = make();
    ctl.startLine('a', 'A long speech', 0);
    expect(ctl.skip()).toBe('skip');
    expect(ctx.dialogue.skip).toHaveBeenCalledTimes(1);
    expect(ctx.emit).toHaveBeenCalledWith('ui:sound', { id: 'back', el: 'dialogue-skip' });
  });
  it('closes the menu when the run has no dialogue system yet', () => {
    const { ctx, ctl } = make(false);
    ctl.startLine('a', '', 0);
    expect(ctl.advance(0)).toBe('next');
    ctl.skip();
    expect(ctx.closeMenu).toHaveBeenCalledTimes(2);
  });
});

describe('transitions', () => {
  it('wipes for the descent and rebirth, fades otherwise and with reduced motion', () => {
    expect(transitionLook('descent')).toMatchObject({ variant: 'wipe', dir: 'ltr' });
    expect(transitionLook('rebirth')).toMatchObject({ variant: 'wipe', dir: 'rtl', tone: 'crimson' });
    expect(transitionLook('chamber').variant).toBe('fade');
    expect(transitionLook('descent', true).variant).toBe('fade');
  });
  it('shows the realm card on the descent only', () => {
    expect(realmCard('descent', 'paataala')).toEqual({ title: 'Paataala', sub: 'the ruins of Tripura' });
    expect(realmCard('descent', undefined).title).toBe('Paataala');
    expect(realmCard('chamber', 'paataala')).toBeNull();
  });
  it('reduces the out / in / done events', () => {
    let s = reduceTransition(null, { type: 'transition', kind: 'descent', phase: 'out', duration: 1.6 });
    expect(s).toEqual({ kind: 'descent', phase: 'out', duration: 1.6, n: 1 });
    s = reduceTransition(s, { type: 'transition', kind: 'descent', phase: 'in', duration: 1.2 });
    expect(s).toEqual({ kind: 'descent', phase: 'in', duration: 1.2, n: 1 });
    expect(reduceTransition(s, { type: 'done' })).toBeNull();
    s = reduceTransition(s, { type: 'transition', kind: 'chamber', phase: 'out', duration: -1 });
    expect(s).toMatchObject({ n: 2, duration: 0.6 });
    expect(reduceTransition(s, { type: 'other' })).toBe(s);
  });
});
