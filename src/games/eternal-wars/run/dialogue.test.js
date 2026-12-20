import { describe, expect, it } from 'vitest';
import { DIALOGUE, SPEAKERS, createDialogue, eligible, fillText, loadStory, selectDialogue } from './dialogue.js';

const memSave = (init = {}) => {
  const data = { ...init };
  return { data, get: (k, f = null) => (k in data ? JSON.parse(JSON.stringify(data[k])) : f), set: (k, v) => ((data[k] = JSON.parse(JSON.stringify(v))), true) };
};
const story = (o = {}) => ({ seen: new Set(o.seen || []), flags: o.flags || {}, runs: o.runs || 0, plays: o.plays || {} });
const rec = (id, priority, o = {}) => ({ id, topics: ['t'], priority, lines: [{ speaker: 'yama', text: id }], ...o });

describe('dialogue selection', () => {
  it('picks the highest priority record whose requirements hold', () => {
    const recs = [rec('low', 1), rec('high', 5, { requires: { minRuns: 2 } }), rec('mid', 3)];
    expect(selectDialogue(recs, 't', story({ runs: 0 })).id).toBe('mid');
    expect(selectDialogue(recs, 't', story({ runs: 2 })).id).toBe('high');
    expect(selectDialogue(recs, 'high', story({ runs: 0 }))).toBeNull(); // by id, still only when eligible
    expect(selectDialogue(recs, 'nothing', story())).toBeNull();
  });

  it('playOnce records play once', () => {
    const recs = [rec('once', 5, { playOnce: true }), rec('always', 1)];
    expect(selectDialogue(recs, 't', story()).id).toBe('once');
    expect(selectDialogue(recs, 't', story({ seen: ['once'] })).id).toBe('always');
  });

  it('checks flags, run counts and what was seen', () => {
    const r = rec('r', 1, { requires: { flagsTrue: ['a'], flagsFalse: ['b'], minRuns: 1, maxRuns: 3, seen: ['x'], notSeen: ['y'] } });
    const ok = { flags: { a: true }, runs: 2, seen: ['x'] };
    expect(eligible(r, story(ok))).toBe(true);
    expect(eligible(r, story({ ...ok, flags: {} }))).toBe(false);
    expect(eligible(r, story({ ...ok, flags: { a: true, b: true } }))).toBe(false);
    expect(eligible(r, story({ ...ok, runs: 0 }))).toBe(false);
    expect(eligible(r, story({ ...ok, runs: 4 }))).toBe(false);
    expect(eligible(r, story({ ...ok, seen: [] }))).toBe(false);
    expect(eligible(r, story({ ...ok, seen: ['x', 'y'] }))).toBe(false);
  });

  it('equal priorities rotate: never played first, then the one played longest ago', () => {
    const recs = [rec('a', 1), rec('b', 1), rec('c', 1)];
    expect(selectDialogue(recs, 't', story()).id).toBe('a');
    expect(selectDialogue(recs, 't', story({ plays: { a: 1 } })).id).toBe('b');
    expect(selectDialogue(recs, 't', story({ plays: { a: 3, b: 1, c: 2 } })).id).toBe('b');
  });

  it('fills {vars} in lines', () => {
    expect(fillText('Runs: {runs}, kills {kills}, {nope}', { runs: 2, kills: 0 })).toBe('Runs: 2, kills 0, {nope}');
  });
});

describe('the slice 1 lines', () => {
  const by = (id) => DIALOGUE.find((r) => r.id === id);
  it('has Yama first + 6 post-run lines, Chitragupta 4, Vishasura intro 6-8 + 4 repeats + the slice end', () => {
    expect(by('yama-first').lines.length).toBeGreaterThanOrEqual(4);
    expect(DIALOGUE.filter((r) => r.topics.includes('yama-post'))).toHaveLength(6);
    expect(DIALOGUE.filter((r) => r.topics.includes('chitragupta'))).toHaveLength(4);
    const intro = by('vish-intro');
    expect(intro.lines.length).toBeGreaterThanOrEqual(6);
    expect(intro.lines.length).toBeLessThanOrEqual(8);
    expect(DIALOGUE.filter((r) => r.id.startsWith('vish-again'))).toHaveLength(4);
    expect(by('slice-end').lines.some((l) => /gatekeeper/i.test(l.text))).toBe(true);
    for (const r of DIALOGUE) {
      for (const l of r.lines) {
        expect(Object.keys(SPEAKERS)).toContain(l.speaker);
        expect(l.text.length).toBeLessThan(90);
      }
    }
    expect(new Set(DIALOGUE.map((r) => r.id)).size).toBe(DIALOGUE.length);
  });

  it('the prince answers sometimes, and the intro explains the war and the blessings', () => {
    expect(DIALOGUE.filter((r) => r.lines.some((l) => l.speaker === 'prince')).length).toBeGreaterThanOrEqual(4);
    const text = by('vish-intro').lines.map((l) => l.text).join(' ');
    expect(text).toMatch(/Devas/);
    expect(text).toMatch(/blessing/);
    expect(text).toMatch(/side/);
  });

  it('chooses the right conversation along a player career', () => {
    const s = story();
    const pick = (topic) => selectDialogue(DIALOGUE, topic, s)?.id ?? null;
    const done = (id) => {
      s.seen.add(id);
      Object.assign(s.flags, DIALOGUE.find((r) => r.id === id).sets || {});
    };
    expect(pick('hall-arrival')).toBe('yama-first');
    done('yama-first');
    expect(pick('hall-arrival')).toBeNull();
    expect(pick('yama')).toBe('yama-idle');
    s.runs = 1;
    expect(pick('vishasura-arrival')).toBe('vish-intro');
    done('vish-intro');
    expect(pick('vishasura-arrival')).toMatch(/^vish-again/);
    // died on run 1
    Object.assign(s.flags, { died: true, lastDied: true, yamaFresh: true });
    expect(pick('yama-post')).toBe('yama-post-1');
    done('yama-post-1');
    expect(pick('yama-post')).toBeNull(); // one fresh line per return
    expect(pick('yama')).toBe('yama-idle');
    expect(pick('chitragupta')).toBe('chitra-first');
    done('chitra-first');
    expect(pick('chitragupta')).toBe('chitra-fall');
    // reached the sealed gate on run 2
    s.runs = 2;
    expect(pick('slice-end')).toBe('slice-end');
    done('slice-end');
    expect(s.flags.sawGatekeeper).toBe(true);
    Object.assign(s.flags, { lastDied: false, yamaFresh: true });
    expect(pick('yama-post')).toBe('yama-post-gate');
    done('yama-post-gate');
    s.flags.yamaFresh = true;
    expect(pick('yama-post')).toBe('yama-post-2');
    expect(pick('slice-end')).toBe('slice-end-again');
  });
});

describe('createDialogue (ctx.dialogue)', () => {
  function setup(extra = {}) {
    const events = [];
    const menu = { name: null };
    const save = memSave();
    const d = createDialogue({
      save,
      emit: (type, data) => events.push([type, data]),
      openMenu: (n) => (menu.name = n),
      closeMenu: () => (menu.name = null),
      menu: () => menu.name,
      runs: () => 3,
      vars: () => ({ runs: 3, kills: 7, bestDepth: 2 }),
      ...extra,
    });
    return { d, events, menu, save };
  }

  it('plays line by line, opens and closes the dialogue menu, saves what was seen', async () => {
    const { d, events, menu, save } = setup();
    const done = d.play('hall-arrival');
    expect(menu.name).toBe('dialogue');
    expect(d.current).toMatchObject({ id: 'yama-first', speaker: 'yama', name: 'Yama', portrait: 'yama', index: 0 });
    const total = d.current.total;
    for (let i = 1; i < total; i++) {
      d.next();
      expect(d.current.index).toBe(i);
    }
    d.next();
    expect(await done).toBe('yama-first');
    expect(d.current).toBeNull();
    expect(menu.name).toBeNull();
    expect(events.map((e) => e[0]).filter((t) => t !== 'dialogue:line')).toEqual(['dialogue:start', 'dialogue:end']);
    expect(events.filter((e) => e[0] === 'dialogue:line')).toHaveLength(total);
    expect(save.data.story.seen).toContain('yama-first');
    expect(save.data.story.flags.metYama).toBe(true);
    expect(loadStory(save).seen).toContain('yama-first');
  });

  it('skip ends the whole conversation at once and still counts it as seen', async () => {
    const { d, events, menu } = setup();
    const done = d.play('vish-intro');
    d.next();
    d.skip();
    expect(await done).toBe('vish-intro');
    expect(menu.name).toBeNull();
    expect(events.at(-1)).toEqual(['dialogue:end', { id: 'vish-intro', skipped: true }]);
    expect(d.seen('vish-intro')).toBe(true);
    expect(await d.play('vish-intro')).toBeNull(); // playOnce
  });

  it('fills the record line and refuses a second conversation while one plays', async () => {
    const { d } = setup();
    d.setFlags({});
    const first = d.play('chitra-records', { force: true });
    expect(d.current.text).toBe('Your record: 3 descents, 7 foes defeated, deepest chamber 2.');
    expect(await d.play('yama')).toBeNull();
    d.skip();
    await first;
  });

  it('reads a broken save safely', () => {
    expect(loadStory({ get: () => 'garbage' })).toEqual({ seen: [], flags: {}, runs: 0, plays: {}, n: 0 });
    expect(loadStory({ get: () => ({ seen: [1, 'a'], flags: null, runs: 'x' }) }).seen).toEqual(['a']);
  });
});
