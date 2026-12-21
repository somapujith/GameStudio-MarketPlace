import { describe, expect, it, vi } from 'vitest';
import { isCompact, nextFocus, uiScale, wrapIndex } from './layout.js';
import { applySettings, DEFAULTS, loadSettings, sanitizeSettings } from './settings.js';
import {
  NAME_LEAD_MS,
  NEXT_LOCK_MS,
  OPEN_BOX_MS,
  breathOf,
  createDialogueControl,
  dropLine,
  dropPor,
  initStage,
  isDivine,
  lineBeats,
  nextStage,
  raySpecs,
  starPolygon,
} from './dialogue.js';
import { BEAT } from './kit/motion.js';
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
    return { ctx, ctl: createDialogueControl(ctx) };
  };
  it('accepts a press BEAT.minAdvance after the box starts to land, never before', () => {
    const { ctx, ctl } = make();
    ctl.startLine('a', 0, { delay: 60 });
    expect(ctl.readyAt).toBe(60 + BEAT.minAdvance);
    expect(ctl.advance(100)).toBe('early');
    expect(ctl.advance(60 + BEAT.minAdvance - 1)).toBe('early');
    expect(ctx.dialogue.next).not.toHaveBeenCalled();
    expect(ctl.advance(60 + BEAT.minAdvance)).toBe('next');
    expect(ctx.dialogue.next).toHaveBeenCalledTimes(1);
    expect(ctx.emit).toHaveBeenCalledWith('ui:sound', { id: 'tick', el: 'dialogue-next' });
  });
  it('ignores a double press while the next line arrives', () => {
    const { ctx, ctl } = make();
    ctl.startLine('a', 0);
    expect(ctl.advance(1000)).toBe('next');
    expect(ctl.advance(1000 + NEXT_LOCK_MS / 2)).toBe('locked');
    expect(ctx.dialogue.next).toHaveBeenCalledTimes(1);
    expect(ctl.startLine('b', 1100)).toBe(true); // a new line unlocks the controller, after its own minAdvance
    expect(ctl.startLine('b', 1150)).toBe(false); // the same line again changes nothing
    expect(ctl.advance(1101)).toBe('early');
    expect(ctl.advance(1100 + BEAT.minAdvance)).toBe('next');
    expect(ctx.dialogue.next).toHaveBeenCalledTimes(2);
  });
  it('Skip ends the conversation, quietly when the caller already played a sound', () => {
    const { ctx, ctl } = make();
    ctl.startLine('a', 0);
    expect(ctl.skip()).toBe('skip');
    expect(ctx.dialogue.skip).toHaveBeenCalledTimes(1);
    expect(ctx.emit).toHaveBeenCalledWith('ui:sound', { id: 'back', el: 'dialogue-skip' });
    ctx.emit.mockClear();
    ctl.skip({ sound: false });
    expect(ctx.dialogue.skip).toHaveBeenCalledTimes(2);
    expect(ctx.emit).not.toHaveBeenCalled();
  });
  it('closes the menu when the run has no dialogue system yet', () => {
    const { ctx, ctl } = make(false);
    ctl.startLine('a', 0);
    expect(ctl.advance(BEAT.minAdvance)).toBe('next');
    ctl.skip();
    expect(ctx.closeMenu).toHaveBeenCalledTimes(2);
  });
});

describe('the dialogue stage', () => {
  const line = (speaker, i, src = `/art/eternal-wars/portraits/${speaker}.webp`) => ({
    key: `c|${i}|${speaker}`,
    speaker,
    side: speaker === 'prince' ? 'right' : 'left',
    src,
    text: `line ${i}`,
  });
  it('opens with the box and the portrait, a divine speaker marked as such', () => {
    const s = initStage(line('yama', 0));
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toMatchObject({ delay: OPEN_BOX_MS, out: false, text: 'line 0' });
    expect(s.pors).toEqual([expect.objectContaining({ speaker: 'yama', divine: true, delay: 0, out: false })]);
    expect(initStage(line('prince', 0)).pors[0].divine).toBe(false);
    expect(isDivine('Indra')).toBe(true);
    expect(isDivine('chitragupta')).toBe(false);
  });
  it('rebuilds the box for each line of the same speaker and keeps the portrait', () => {
    const a = initStage(line('yama', 0));
    expect(nextStage(a, line('yama', 0))).toBe(a);
    const b = nextStage(a, line('yama', 1));
    expect(b.lines.map((l) => [l.text, l.out])).toEqual([
      ['line 0', true],
      ['line 1', false],
    ]);
    expect(b.lines[1].delay).toBe(BEAT.bubbleOut);
    expect(b.pors).toBe(a.pors);
  });
  it('swaps the portraits on a new speaker: the old one leaves, the new one and its box arrive speakerGap later', () => {
    const a = nextStage(initStage(line('yama', 0)), line('yama', 1));
    const b = nextStage(a, line('prince', 2));
    expect(b.pors.map((p) => [p.speaker, p.out, p.delay])).toEqual([
      ['yama', true, 0],
      ['prince', false, BEAT.speakerGap],
    ]);
    expect(b.lines.at(-1).delay).toBe(BEAT.speakerGap);
    expect(b.lines.filter((l) => l.out)).toHaveLength(2); // at most two leaving boxes
    const c = dropPor(dropLine(b, b.lines[0].id), b.pors[0].id);
    expect(c.lines).toHaveLength(2);
    expect(c.pors.map((p) => p.speaker)).toEqual(['prince']);
    expect(dropLine(c, c.lines.at(-1).id)).toBe(c); // the live line is never dropped
  });
  it('waits for the first line (the run opens the menu a snapshot before it publishes the line): no empty box, then the opening', () => {
    const empty = initStage(null);
    expect(empty).toMatchObject({ key: null, lines: [], pors: [] });
    expect(nextStage(empty, null)).toBe(empty);
    const s = nextStage(empty, line('vishasura', 0));
    expect(s.lines).toEqual([expect.objectContaining({ delay: OPEN_BOX_MS, out: false })]);
    expect(s.pors).toEqual([expect.objectContaining({ speaker: 'vishasura', delay: 0 })]);
    expect(nextStage(s, null)).toBe(s); // the menu closing: the last line stays on stage while it leaves
  });
  it('a speaker without art: the box alone, no portrait', () => {
    const b = nextStage(initStage(line('yama', 0)), line('gatekeeper', 1, null));
    expect(b.pors.map((p) => p.out)).toEqual([true]);
    expect(b.lines.at(-1).delay).toBe(BEAT.speakerGap);
  });
  it('lines beats: blot, box, name tab, the end of the reveal', () => {
    expect(lineBeats(60)).toEqual({ blot: 60 - BEAT.inkLead, box: 60, name: 60 + NAME_LEAD_MS, end: 60 + BEAT.bubbleIn });
    expect(lineBeats(0).blot).toBe(0);
  });
  it('rays: a new shard every 200-250 ms, each living 3-4 s at its own angle', () => {
    const r = raySpecs(16, 5);
    expect(r).toHaveLength(16);
    expect(raySpecs(16, 5)).toEqual(r);
    for (let i = 1; i < r.length; i++) {
      const gap = r[i].at - r[i - 1].at;
      expect(gap).toBeGreaterThanOrEqual(199);
      expect(gap).toBeLessThanOrEqual(251);
    }
    for (const x of r) {
      expect(x.life).toBeGreaterThanOrEqual(3000);
      expect(x.life).toBeLessThanOrEqual(4000);
      expect(x.a).toBeGreaterThanOrEqual(0);
      expect(x.a).toBeLessThanOrEqual(360);
    }
    expect(new Set(r.map((x) => x.a)).size).toBeGreaterThan(12);
    expect(starPolygon(12, 3)).toMatch(/^polygon\((\d+(\.\d)?% \d+(\.\d)?%, ){23}\d+(\.\d)?% \d+(\.\d)?%\)$/);
  });
  it('breathing: 3-5 s, started part-way, so no two portraits breathe together', () => {
    const a = breathOf(1);
    const b = breathOf(2);
    for (const x of [a, b]) {
      expect(x.ms).toBeGreaterThanOrEqual(3000);
      expect(x.ms).toBeLessThanOrEqual(5000);
      expect(x.delay).toBeLessThanOrEqual(0);
    }
    expect(a.ms === b.ms && a.delay === b.delay).toBe(false);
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
