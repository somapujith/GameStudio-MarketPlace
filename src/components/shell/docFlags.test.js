// The <html> flags that replace root-anchored `:has()` rules (docFlags.js): counted holds, the strips test (the JS form of
// `.cj-strips:has(> :not(.hub-noticeslot), > .hub-noticeslot:not(:empty))`), the strips ref callback with its observer, and
// the hook's layout effect. Node env (no DOM): a tiny fake element stands in for <html> and the strips slot.
import { afterEach, describe, expect, it, vi } from 'vitest';

const effects = [];
vi.mock('react', async (orig) => ({ ...(await orig()), useLayoutEffect: (fn, deps) => effects.push({ fn, deps }) }));

const { DOC_FLAGS, holdDocFlag, isEmptyNode, stripsFlagRef, stripsShowing, useDocFlag } = await import('./docFlags.js');

/** classList over a Set, plus a write counter (a class write on <html> is what restyles). */
function fakeRoot() {
  const set = new Set();
  const root = {
    writes: 0,
    classList: {
      contains: (c) => set.has(c),
      add: (c) => {
        root.writes++;
        set.add(c);
      },
      remove: (c) => {
        root.writes++;
        set.delete(c);
      },
    },
    has: (c) => set.has(c),
  };
  return root;
}

/** Minimal DOM nodes: elements (nodeType 1) with classes and children, text nodes (3), comments (8). */
function el(cls = '', ...kids) {
  const e = { nodeType: 1, classList: { contains: (c) => cls.split(/\s+/).includes(c) }, kids: [] };
  kids.forEach((k) => append(e, k));
  return e;
}
const text = (data) => ({ nodeType: 3, data });
const comment = (data) => ({ nodeType: 8, data });
function relink(e) {
  const all = e.kids;
  const els = all.filter((k) => k.nodeType === 1);
  all.forEach((k, i) => (k.nextSibling = all[i + 1] || null));
  els.forEach((k, i) => (k.nextElementSibling = els[i + 1] || null));
  Object.assign(e, { firstChild: all[0] || null, firstElementChild: els[0] || null });
}
function append(parent, kid) {
  parent.kids.push(kid);
  relink(parent);
  return kid;
}
function remove(parent, kid) {
  parent.kids = parent.kids.filter((k) => k !== kid);
  relink(parent);
}

/** A MutationObserver stand-in: `fire()` runs the callback the way a real mutation record would. */
function fakeObserver() {
  const made = [];
  class Obs {
    constructor(cb) {
      this.cb = cb;
      this.target = null;
      this.opts = null;
      this.live = false;
      made.push(this);
    }
    observe(target, opts) {
      Object.assign(this, { target, opts, live: true });
    }
    disconnect() {
      this.live = false;
    }
    fire() {
      if (this.live) this.cb([], this);
    }
  }
  return { Obs, made };
}

afterEach(() => {
  effects.length = 0;
});

describe('holdDocFlag', () => {
  it('adds the class on the first hold and removes it after the last release', () => {
    const root = fakeRoot();
    const a = holdDocFlag('has-hub-app', root);
    expect(root.has('has-hub-app')).toBe(true);
    const b = holdDocFlag('has-hub-app', root);
    a();
    expect(root.has('has-hub-app')).toBe(true); // b still holds it (a remount that overlaps the old owner's cleanup)
    b();
    expect(root.has('has-hub-app')).toBe(false);
  });

  it('writes <html> only when the flag actually turns on or off', () => {
    const root = fakeRoot();
    const rel = [holdDocFlag('x', root), holdDocFlag('x', root), holdDocFlag('x', root)];
    expect(root.writes).toBe(1);
    rel.forEach((r) => r());
    expect(root.writes).toBe(2);
  });

  it('a release function is single-use: calling it twice cannot drop another holder', () => {
    const root = fakeRoot();
    const a = holdDocFlag('has-adm', root);
    const b = holdDocFlag('has-adm', root);
    a();
    a();
    expect(root.has('has-adm')).toBe(true);
    b();
    expect(root.has('has-adm')).toBe(false);
  });

  it('flags are independent', () => {
    const root = fakeRoot();
    const lb = holdDocFlag(DOC_FLAGS.leaderboard, root);
    const hub = holdDocFlag(DOC_FLAGS.hubApp, root);
    lb();
    expect(root.has(DOC_FLAGS.leaderboard)).toBe(false);
    expect(root.has(DOC_FLAGS.hubApp)).toBe(true);
    hub();
  });

  it('does nothing without a root (server render, node)', () => {
    const release = holdDocFlag('has-hub-app', null);
    expect(typeof release).toBe('function');
    expect(() => release()).not.toThrow();
  });

  it('the flag names are the ones the stylesheets read', () => {
    expect(DOC_FLAGS).toEqual({
      hubApp: 'has-hub-app',
      admin: 'has-adm',
      leaderboard: 'has-cj-lb',
      profile: 'has-cj-pro',
      shop: 'has-cj-shop',
      strips: 'has-cj-strips',
      install: 'has-cj-ov-install',
    });
  });
});

describe('useDocFlag', () => {
  it('holds the flag in a layout effect (same commit as the element) and releases it on cleanup', () => {
    const root = fakeRoot();
    vi.stubGlobal('document', { documentElement: root });
    try {
      useDocFlag('has-cj-pro');
      expect(effects).toHaveLength(1);
      expect(effects[0].deps).toEqual(['has-cj-pro', true]);
      expect(root.has('has-cj-pro')).toBe(false); // nothing happens while rendering
      const cleanup = effects[0].fn();
      expect(root.has('has-cj-pro')).toBe(true);
      cleanup();
      expect(root.has('has-cj-pro')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('on = false holds nothing', () => {
    const root = fakeRoot();
    vi.stubGlobal('document', { documentElement: root });
    try {
      useDocFlag('has-cj-ov-install', false);
      expect(effects[0].deps).toEqual(['has-cj-ov-install', false]);
      expect(effects[0].fn()).toBeUndefined();
      expect(root.has('has-cj-ov-install')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('isEmptyNode (Chrome :empty)', () => {
  it('empty text nodes and comments are empty; any character or element is not', () => {
    expect(isEmptyNode(el('x'))).toBe(true);
    expect(isEmptyNode(el('x', text('')))).toBe(true);
    expect(isEmptyNode(el('x', comment('note')))).toBe(true);
    expect(isEmptyNode(el('x', text(' ')))).toBe(false); // whitespace is not :empty in Chrome
    expect(isEmptyNode(el('x', text('2')))).toBe(false);
    expect(isEmptyNode(el('x', el('y')))).toBe(false);
  });
});

describe('stripsShowing', () => {
  it('an empty notice slot alone shows nothing', () => {
    expect(stripsShowing(el('cj-strips', el('hub-noticeslot')))).toBe(false);
    expect(stripsShowing(el('cj-strips', el('hub-noticeslot', text(''))))).toBe(false);
    expect(stripsShowing(el('cj-strips'))).toBe(false);
    expect(stripsShowing(null)).toBe(false);
  });

  it('a filled notice slot, or any other strip, shows', () => {
    expect(stripsShowing(el('cj-strips', el('hub-noticeslot', el('hub-invite'))))).toBe(true);
    expect(stripsShowing(el('cj-strips', el('hub-noticeslot'), el('nt-announce')))).toBe(true);
    expect(stripsShowing(el('cj-strips', el('le-bar')))).toBe(true);
  });

  it('text directly in the strips slot is not a strip (the rule only looks at element children)', () => {
    expect(stripsShowing(el('cj-strips', text('stray'), el('hub-noticeslot')))).toBe(false);
  });
});

describe('stripsFlagRef', () => {
  it('holds has-cj-strips while a strip shows and follows the slot through its observer', () => {
    const root = fakeRoot();
    const { Obs, made } = fakeObserver();
    const notice = el('hub-noticeslot');
    const slot = el('cj-strips', notice);
    const cleanup = stripsFlagRef(slot, { root, Observer: Obs });
    expect(root.has('has-cj-strips')).toBe(false);
    expect(made).toHaveLength(1);
    expect(made[0].target).toBe(slot);
    expect(made[0].opts).toEqual({ childList: true, subtree: true, characterData: true });

    const bar = append(slot, el('nt-announce')); // an announcement mounts
    made[0].fire();
    expect(root.has('has-cj-strips')).toBe(true);

    append(notice, el('hub-invite')); // an invite fills the notice slot too
    made[0].fire();
    expect(root.has('has-cj-strips')).toBe(true);
    expect(root.writes).toBe(1); // still on: no second write

    remove(slot, bar);
    made[0].fire();
    expect(root.has('has-cj-strips')).toBe(true); // the invite still shows

    notice.kids = [];
    relink(notice);
    made[0].fire();
    expect(root.has('has-cj-strips')).toBe(false);

    append(slot, el('le-bar'));
    made[0].fire();
    expect(root.has('has-cj-strips')).toBe(true);
    cleanup();
    expect(root.has('has-cj-strips')).toBe(false);
    expect(made[0].live).toBe(false);
  });

  it('a slot that already shows a strip at mount sets the flag at once (first paint)', () => {
    const root = fakeRoot();
    const { Obs } = fakeObserver();
    const cleanup = stripsFlagRef(el('cj-strips', el('hub-noticeslot'), el('le-bar')), { root, Observer: Obs });
    expect(root.has('has-cj-strips')).toBe(true);
    cleanup();
    expect(root.has('has-cj-strips')).toBe(false);
  });

  it('two slots (an overlapping remount) share the flag through holds', () => {
    const root = fakeRoot();
    const { Obs } = fakeObserver();
    const a = stripsFlagRef(el('cj-strips', el('le-bar')), { root, Observer: Obs });
    const b = stripsFlagRef(el('cj-strips', el('le-bar')), { root, Observer: Obs });
    a();
    expect(root.has('has-cj-strips')).toBe(true);
    b();
    expect(root.has('has-cj-strips')).toBe(false);
  });

  it('no element or no root: nothing to do', () => {
    expect(stripsFlagRef(null, { root: fakeRoot() })).toBeUndefined();
    expect(stripsFlagRef(el('cj-strips'), { root: null })).toBeUndefined();
  });
});
