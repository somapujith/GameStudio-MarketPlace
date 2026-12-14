// Bubbles over customers' heads, positioned from scene.project() once per frame (transform only):
//   the ORDER bubble: TOKEN number + the dishes they still need (or the rupee note when they hold money out), tap to work on them;
//   the SPEECH bubble above it: what they just said (native script, with the English gloss under it when the subtitle mode says so),
//   coloured by mood: angry red, happy warm, impatient amber. At most three are shown; off-screen customers get none (their arrow chip
//   at the screen edge stands in for them).
import { useEffect, useRef } from 'react';
import { freeBounds } from './EdgeIndicators.jsx';
import { BOUNDS_EVERY_MS } from './projector.js';
import { clampBubble } from './offscreen.js';
import { formatINR } from '@shared/format.js';
import DishIcon from './DishIcon.jsx';
import HudIcon from './HudIcon.jsx';
import { subtitleLines, moodTone } from './dialogue.js';
import { useFrame } from './hooks.js';
import { activeCustomers, customerTarget, needsOf, tokenOf } from './hudLogic.js';

// `subId` is the id of the utterance the subtitle bar is showing right now: its world bubble is not drawn (the same line twice, one of them
// half behind a panel, was noise). The order bubble under it stays.
export default function WorldBubbles({ scene, state, onTarget, projector, getCookX, spotXOf, speech = [], bubbleIds = null, subs = 'both', rootRef = null, subId = null }) {
  // One record per bubble for its whole life (stable ref callbacks per id: a re-render does not re-register it). Its size comes from a ResizeObserver
  // (delivered after layout, before paint: a speech line appearing re-places the bubble in the same frame), so the frame bus never reads layout. It used to
  // read offsetWidth / offsetHeight in the frame (every 400 ms and whenever the speech changed): a forced style + layout of whatever React had committed.
  const kit = useRef(null);
  if (!kit.current) {
    const els = new Map(); // customer id -> record
    const byEl = new Map(); // element -> record
    const refs = new Map(); // customer id -> stable ref callback
    const k = { els, b: null, ro: null };
    const place = (rec, b) => {
      const at = clampBubble(rec.hp, rec.box, b, 4, rec.at);
      // the transform depends on the rounded tip only: nothing is written (or allocated) while it stays on the same pixel
      const x = Math.round(at.x);
      const y = Math.round(at.y);
      if (rec.last === 'on' && x === rec.x && y === rec.y) return;
      if (rec.last !== 'on') rec.el.dataset.hidden = '0'; // (an attribute write is a style invalidation even with the same value: only when it is shown)
      rec.last = 'on';
      rec.x = x;
      rec.y = y;
      rec.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
    };
    const sized = (rec, w, h) => {
      rec.w = w;
      rec.h = h;
      rec.box.w = w;
      rec.box.h = h;
    };
    k.ro =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver((entries) => {
            for (const e of entries) {
              const rec = byEl.get(e.target);
              if (!rec) continue;
              const bs = e.borderBoxSize && e.borderBoxSize[0];
              const w = Math.round(bs ? bs.inlineSize : e.target.offsetWidth || 0);
              const h = Math.round(bs ? bs.blockSize : e.target.offsetHeight || 0);
              if (w === rec.w && h === rec.h) continue;
              sized(rec, w, h);
              // a visible bubble that changed size is held clear of the panels before this frame paints; a bubble that just mounted (never placed: `last` '')
              // is placed by its first observation (after its first layout, before that frame paints), so the frame bus never reads its size (see useFrame)
              if (rec.last !== 'off' && rec.hp && k.b) place(rec, k.b);
            }
          })
        : null;
    const register = (id, el) => {
      const old = els.get(id);
      if (el) {
        if (old && old.el === el) return;
        if (old) {
          k.ro?.unobserve(old.el);
          byEl.delete(old.el);
        }
        const rec = { el, last: '', x: 0, y: 0, w: 0, h: 0, box: { w: 0, h: 0 }, at: { x: 0, y: 0 }, hp: null, say: '' };
        els.set(id, rec);
        byEl.set(el, rec);
        k.ro?.observe(el);
      } else if (old) {
        k.ro?.unobserve(old.el);
        byEl.delete(old.el);
        els.delete(id);
        refs.delete(id);
      }
    };
    k.refFor = (id) => {
      let f = refs.get(id);
      if (!f) {
        f = (el) => register(id, el);
        refs.set(id, f);
      }
      return f;
    };
    k.place = place;
    k.sized = sized;
    kit.current = k;
  }
  useEffect(() => {
    // (re)observe on mount: a development StrictMode remount must not leave the observer disconnected
    const k = kit.current;
    for (const rec of k.els.values()) k.ro?.observe(rec.el);
    return () => k.ro?.disconnect();
  }, []);
  useFrame((t, _frac, st) => {
    if (!projector || !scene?.project) return;
    const k = kit.current;
    const map = projector.frame(t, scene, st?.customers, { cookX: getCookX?.() ?? 0, spotXOf });
    // bubbles never paint over a HUD panel: they are held inside the free scene rectangle (re-measured a few times a second, after a frame, shared with the
    // edge arrows: projector.bounds)
    const w = projector.size.w || (typeof window !== 'undefined' ? window.innerWidth : 0);
    const h = projector.size.h || (typeof window !== 'undefined' ? window.innerHeight : 0);
    const b = projector.bounds(t, freeBounds, rootRef?.current, w, h, BOUNDS_EVERY_MS); // (no root: freeBounds is the whole view)
    k.b = b;
    // A bubble that has never been measured (it mounted since the last frame) waits for its ResizeObserver's first observation, which places it after its
    // first layout and before that frame paints: reading its size here forced a synchronous style + layout of everything React had committed (10-25 ms
    // a new customer at 4x CPU, docs/people/floor-cpu.md). Without a ResizeObserver (a very old browser) the size is read here, as it always was.
    if (!k.ro) {
      for (const rec of k.els.values()) {
        const say = rec.el.dataset.say || '0';
        if (!rec.w || say !== (rec.say ?? '')) {
          rec.say = say;
          k.sized(rec, rec.el.offsetWidth || 0, rec.el.offsetHeight || 0);
        }
      }
    }
    for (const [id, rec] of k.els) {
      const hit = map.get(id);
      if (!hit || !hit.on) {
        if (rec.last !== 'off') {
          rec.last = 'off';
          rec.el.dataset.hidden = '1';
        }
        continue;
      }
      rec.hp = hit.p;
      if (!rec.w) {
        if (rec.last === 'off') rec.last = ''; // (back in view before it was ever measured: its first observation places it)
        continue;
      }
      k.place(rec, b);
    }
  });
  const list = activeCustomers(state).filter((c) => c.st === 'waiting' || c.st === 'paying');
  const say = new Map(speech.filter((s) => (!bubbleIds || bubbleIds.has(s.u.id)) && (subId === null || s.u.id !== subId)).map((s) => [s.u.customer, s]));
  return (
    <div className="tc-hud-bubbles" aria-hidden="true">
      {list.map((c) => {
        const needs = needsOf(c).slice(0, 3);
        const s = say.get(c.id);
        return (
          <div key={c.id} ref={kit.current.refFor(c.id)} className="tc-hud-anchor" data-hidden="1" data-say={s ? '1' : '0'}>
            {s && (
              <div className="tc-hud-say" data-tone={moodTone(s.u.mood)} data-leaving={s.leaving ? '1' : '0'} lang={s.u.lang === 'dk' ? 'hi' : s.u.lang}>
                {subtitleLines(s.u, subs).map((l) => (
                  <span key={l.kind} className={`tc-hud-say-${l.kind}`}>{l.text}</span>
                ))}
              </div>
            )}
            <button type="button" tabIndex={-1} className={`tc-hud-bubble${c.st === 'paying' ? ' is-pay' : ''}`} onClick={() => onTarget(customerTarget(c.id))}>
              <span className="tc-hud-bubble-token">
                <small>TOKEN</small>
                <b>{tokenOf(c)}</b>
              </span>
              <span className="tc-hud-bubble-what">
                {c.st === 'paying' ? (
                  <>
                    <HudIcon name="rupee" size={16} />
                    <b>{formatINR(c.total)}</b>
                  </>
                ) : (
                  needs.map((d, i) => <DishIcon key={i} dish={d} size={28} />)
                )}
              </span>
            </button>
          </div>
        );
      })}
    </div>
  );
}
