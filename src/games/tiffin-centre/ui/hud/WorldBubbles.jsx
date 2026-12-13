// Bubbles over customers' heads, positioned from scene.project() once per frame (transform only):
//   the ORDER bubble: TOKEN number + the dishes they still need (or the rupee note when they hold money out), tap to work on them;
//   the SPEECH bubble above it: what they just said (native script, with the English gloss under it when the subtitle mode says so),
//   coloured by mood: angry red, happy warm, impatient amber. At most three are shown; off-screen customers get none (their arrow chip
//   at the screen edge stands in for them).
import { useRef } from 'react';
import { freeBounds } from './EdgeIndicators.jsx';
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
  const els = useRef(new Map());
  const register = (id, el) => {
    if (el) els.current.set(id, { el, last: '', x: 0, y: 0, w: 0, h: 0, say: '', box: { w: 0, h: 0 }, at: { x: 0, y: 0 } });
    else els.current.delete(id);
  };
  useFrame((t, _frac, st) => {
    if (!projector || !scene?.project) return;
    const map = projector.frame(t, scene, st?.customers, { cookX: getCookX?.() ?? 0, spotXOf });
    // bubbles never paint over a HUD panel: they are held inside the free scene rectangle (re-measured a few times a second, shared with the edge arrows)
    const w = projector.size.w || (typeof window !== 'undefined' ? window.innerWidth : 0);
    const h = projector.size.h || (typeof window !== 'undefined' ? window.innerHeight : 0);
    const b = projector.bounds(t, freeBounds, rootRef?.current, w, h); // (no root: freeBounds is the whole view)
    const remeasure = b.at === t;
    // every layout READ of the frame first (the anchors' sizes), then every WRITE (their transforms): a read after a write forces a style + layout pass
    for (const rec of els.current.values()) {
      // a speech bubble appearing or going makes the anchor taller: measure again then (a stale height let the bubble slide behind the top bar)
      const sayNow = rec.el.dataset.say || '0';
      if (remeasure || !rec.w || rec.say !== sayNow) {
        rec.w = rec.el.offsetWidth || 0;
        rec.h = rec.el.offsetHeight || 0;
        rec.say = sayNow;
      }
    }
    for (const [id, rec] of els.current) {
      const hit = map.get(id);
      const ok = !!hit && hit.on;
      rec.box.w = rec.w;
      rec.box.h = rec.h;
      if (!ok) {
        if (rec.last !== 'off') {
          rec.last = 'off';
          rec.el.dataset.hidden = '1';
        }
        continue;
      }
      const at = clampBubble(hit.p, rec.box, b, 4, rec.at);
      // the transform depends on the rounded tip only: nothing is written (or allocated) while it stays on the same pixel
      const x = Math.round(at.x);
      const y = Math.round(at.y);
      if (rec.last === 'on' && x === rec.x && y === rec.y) continue;
      rec.last = 'on';
      rec.x = x;
      rec.y = y;
      rec.el.dataset.hidden = '0';
      rec.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`;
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
          <div key={c.id} ref={(el) => register(c.id, el)} className="tc-hud-anchor" data-hidden="1" data-say={s ? '1' : '0'}>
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
