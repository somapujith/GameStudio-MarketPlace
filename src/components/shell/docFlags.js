// Classes on <html> that stand in for `:has()` rules anchored on html / body / :root / .hub-app.
//
// Why: a `:has()` whose subject (or anchor) is html, body, :root or `.hub-app` (which wraps every hub page) makes Chrome mark
// every element it walked while checking the argument; after that, ANY node inserted or removed anywhere in the document
// (a React commit, a HUD counter's new text node) re-matches html / body / .hub-app against their whole subtree on the next
// style recalc: 9 to 38 ms per recalc on a 4x throttled CPU in a Tiffin Centre shift (docs/people/cpu-floor.md). The
// component that owns the state sets a class on <html> instead, and the stylesheet reads the class:
//
//   html:has(.hub-app)                        ->  html.has-hub-app          (AppShell, the lobby shells, SuspendedScreen)
//   :root...:not(:has(.adm, .adm-page))       ->  :root...:not(.has-adm)    (the admin console frames)
//   .hub-app:has(.cj-lb) .hub-main            ->  .has-cj-lb .hub-app .hub-main  (Leaderboard; .cj-pro Profile, .cj-shop Shop)
//   :root[data-route='hub']:has(.cj-ov-install)  ->  :root[data-route='hub'].has-cj-ov-install  (InstallPrompt)
//   .hub-app:has(.cj-strips > :not(.hub-noticeslot), .cj-strips > .hub-noticeslot:not(:empty)) .cj-pagehead
//                                             ->  .has-cj-strips .hub-app .cj-pagehead  (AppShell watches its strips slot)
//
// The flags are set in a layout effect (or a ref callback), so they land in the same commit as the element they describe:
// the first painted frame already has them, exactly like the `:has()` rule did. Holds are counted, so two owners of one
// flag (React StrictMode's double mount, a route change that mounts the new shell before the old one's cleanup) never
// clear each other's flag.
import { useLayoutEffect } from 'react';

export const DOC_FLAGS = Object.freeze({
  hubApp: 'has-hub-app',
  admin: 'has-adm',
  leaderboard: 'has-cj-lb',
  profile: 'has-cj-pro',
  shop: 'has-cj-shop',
  strips: 'has-cj-strips',
  install: 'has-cj-ov-install',
});

const holds = new WeakMap(); // root element -> Map(flag -> count)

function docRoot() {
  return typeof document !== 'undefined' && document.documentElement ? document.documentElement : null;
}

/**
 * Holds `name` on `root` (default <html>) until the returned release function runs. The class is present while at least one
 * hold is out. Releasing twice is a no-op. Without a DOM (server render, node tests without a root) it does nothing.
 */
export function holdDocFlag(name, root = docRoot()) {
  if (!root || !name) return () => {};
  let counts = holds.get(root);
  if (!counts) holds.set(root, (counts = new Map()));
  const n = (counts.get(name) || 0) + 1;
  counts.set(name, n);
  if (n === 1 && !root.classList.contains(name)) root.classList.add(name);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    const left = (counts.get(name) || 1) - 1;
    if (left > 0) counts.set(name, left);
    else {
      counts.delete(name);
      root.classList.remove(name);
    }
  };
}

/** `<html class="name">` while the calling component is mounted and `on` is true. */
export function useDocFlag(name, on = true) {
  useLayoutEffect(() => (on ? holdDocFlag(name) : undefined), [name, on]);
}

/** Chrome's `:empty`: no element child and no text node with any characters (comments do not count). */
export function isEmptyNode(el) {
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1) return false;
    if (n.nodeType === 3 && n.data.length > 0) return false;
  }
  return true;
}

/**
 * True when the strips slot shows something: the JS form of
 * `.cj-strips:has(> :not(.hub-noticeslot), > .hub-noticeslot:not(:empty))` (shell.css keeps that local rule for the slot's
 * own padding): any element child that is not the notice slot, or a notice slot that is not empty.
 */
export function stripsShowing(el) {
  if (!el) return false;
  for (let c = el.firstElementChild; c; c = c.nextElementSibling) {
    if (!c.classList.contains('hub-noticeslot')) return true;
    if (!isEmptyNode(c)) return true;
  }
  return false;
}

/**
 * Ref callback for the strips slot (`<div className="cj-strips" ref={stripsFlagRef}>`): holds `has-cj-strips` on <html>
 * while `stripsShowing(el)`. A MutationObserver on the slot alone (its own subtree: a few nodes) re-checks after a strip
 * mounts, unmounts or a notice slot fills or empties; its callback runs before the next frame, like the `:has()` rule's
 * restyle did. Stable identity (module function), so React attaches it once per element; React 19 runs the returned
 * cleanup when the element goes away.
 */
export function stripsFlagRef(el, { root = docRoot(), Observer = typeof MutationObserver === 'function' ? MutationObserver : null } = {}) {
  if (!el || !root) return undefined;
  let release = null;
  const sync = () => {
    const on = stripsShowing(el);
    if (on && !release) release = holdDocFlag(DOC_FLAGS.strips, root);
    else if (!on && release) {
      release();
      release = null;
    }
  };
  sync();
  const mo = Observer ? new Observer(sync) : null;
  mo?.observe(el, { childList: true, subtree: true, characterData: true });
  return () => {
    mo?.disconnect();
    if (release) release();
    release = null;
  };
}
