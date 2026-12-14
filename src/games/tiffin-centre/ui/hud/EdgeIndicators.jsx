// Arrow chips at the screen edges for customers you are not looking at (left, right, or behind you). Each shows the TOKEN number and
// the dishes still wanted, coloured by urgency like the patience ring (green / amber / red), and flashes while a paying customer is
// about to walk off. Tap one to turn your head to that customer. Positions come from the shared per-frame projection.
import { useRef } from 'react';
import DishIcon from './DishIcon.jsx';
import HudIcon from './HudIcon.jsx';
import { useFrame } from './hooks.js';
import { activeCustomers, chitUrgency, needsOf, tokenOf } from './hudLogic.js';
import { CHIP_H, CHIP_W, layoutEdgeChips } from './offscreen.js';
import { BOUNDS_EVERY_MS } from './projector.js';

const SIDE_WORD = { left: 'on your left', right: 'on your right', behind: 'behind you' };

/** The free rectangle between the HUD panels, in the HUD's own coordinates (edge chips and head bubbles must not sit on the banner, the dock, the chit rail, the chalk board or the tutorial's coach bar). */
export function freeBounds(root, w, h) {
  const out = { top: 0, bottom: h, left: 0, right: w };
  if (!root) return out;
  const box = root.getBoundingClientRect();
  const rect = (sel) => {
    const el = root.querySelector(sel);
    const r = el?.getBoundingClientRect();
    return r && r.height > 0 && r.width > 0 ? { top: r.top - box.top, bottom: r.bottom - box.top, left: r.left - box.left, right: r.right - box.left, width: r.width } : null;
  };
  const top = rect('.tc-hud-top');
  if (top) out.top = Math.max(out.top, top.bottom);
  const board = rect('.tc-hud-board'); // phone portrait: the chalk board is a full-width band under the banner
  if (board && board.width >= w * 0.6) out.top = Math.max(out.top, board.bottom);
  const coop = rect('.tc-hud-coop'); // online, phone portrait: the team bar is a full-width band under the banner
  if (coop && coop.width >= w * 0.6) out.top = Math.max(out.top, coop.bottom);
  const bottom = rect('.tc-hud-bottom');
  if (bottom) out.bottom = Math.min(out.bottom, bottom.top);
  if (board && board.width < w * 0.6 && board.left > w * 0.5) out.right = Math.min(out.right, board.left); // wide / landscape: the chalk board is a column on the right
  const rail = rect('.tc-hud-railbox'); // a bottom strip of chits (phones) takes room; a side rail takes a column
  if (rail && rail.width >= w * 0.6) out.bottom = Math.min(out.bottom, rail.top);
  else if (rail && rail.left < w * 0.5) out.left = Math.max(out.left, rail.right);
  // the subtitle bar (an empty one is display: none, so it measures zero and is skipped) sits at the foot of the scene: bubbles stay above it
  const subs = rect('.tc-hud-subs');
  if (subs && subs.top > out.top) out.bottom = Math.min(out.bottom, subs.top);
  // the tutorial's coach bar (ui/menus: a sibling layer of the HUD) hangs at the top of the middle: bubbles and arrows stay below it
  const cr = root.parentElement?.querySelector?.('.tc-menu-coachbar')?.getBoundingClientRect?.();
  if (cr && cr.height > 0 && cr.top - box.top < h / 2) out.top = Math.max(out.top, cr.bottom - box.top + 4);
  if (out.bottom - out.top < CHIP_H * 2) {
    out.top = 0;
    out.bottom = h;
  }
  return out;
}

export default function EdgeIndicators({ scene, state, projector, rootRef, getCookX, spotXOf, onLook, reduced }) {
  const els = useRef(new Map());
  const items = useRef([]).current; // reused every frame (each chip keeps its own item object): the frame allocates nothing while everybody is in view
  const register = (id, el) => {
    if (el) els.current.set(id, { el, last: '', side: null, tone: 'ok', flash: null, tx: null, ty: null });
    else els.current.delete(id);
  };
  useFrame((t, frac, st) => {
    if (!projector || !scene?.project || !st) return;
    const map = projector.frame(t, scene, st.customers, { cookX: getCookX?.() ?? 0, spotXOf });
    const w = projector.size.w || (typeof window !== 'undefined' ? window.innerWidth : 0);
    const h = projector.size.h || (typeof window !== 'undefined' ? window.innerHeight : 0);
    // the free rectangle is measured once per 400 ms for both layers (projector.bounds: shared with the head bubbles, read before their writes)
    const b = projector.bounds(t, freeBounds, rootRef?.current, w, h, BOUNDS_EVERY_MS);
    items.length = 0;
    for (const [id, rec] of els.current) {
      const hit = map.get(id);
      if (hit && !hit.on && hit.edge) {
        const it = rec.item || (rec.item = { id, side: 'right', x: 0, y: 0 });
        it.side = hit.edge.side;
        it.x = hit.edge.x;
        it.y = hit.edge.y;
        items.push(it);
      } else if (rec.last !== 'off') {
        rec.last = 'off';
        rec.el.dataset.hidden = '1';
      }
    }
    if (!items.length) return; // everybody in view: no chip to place
    for (const it of layoutEdgeChips(items, b)) {
      const rec = els.current.get(it.id);
      if (!rec) continue;
      const c = (st.customers || []).find((x) => x.id === it.id);
      const u = c ? chitUrgency(c, st, frac) : { tone: 'ok', flash: false };
      // each attribute and the transform are written only when they change: an attribute write is a style invalidation of the chip even when the value is
      // the same, and a chip that slides along the edge as the head turns changes its position alone (floor-cpu)
      const tx = Math.round(it.x - CHIP_W / 2);
      const ty = Math.round(it.y - CHIP_H / 2);
      const flash = u.flash && !reduced ? '1' : '0';
      if (rec.last !== 'on') {
        rec.last = 'on';
        rec.el.dataset.hidden = '0';
      }
      if (rec.side !== it.side) rec.el.dataset.side = rec.side = it.side;
      if (rec.tone !== u.tone) rec.el.dataset.tone = rec.tone = u.tone;
      if (rec.flash !== flash) rec.el.dataset.flash = rec.flash = flash;
      if (rec.tx !== tx || rec.ty !== ty) {
        rec.tx = tx;
        rec.ty = ty;
        rec.el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
      }
    }
  });
  const list = activeCustomers(state);
  return (
    <div className="tc-hud-edges" aria-hidden="true">
      {list.map((c) => (
        <button key={c.id} type="button" tabIndex={-1} ref={(el) => register(c.id, el)} className="tc-hud-edge" data-hidden="1" data-tone="ok" onClick={() => onLook(c.id)}>
          <HudIcon name="chevR" size={18} className="tc-hud-edge-arrow" />
          <span className="tc-hud-edge-token">
            <small>TOKEN</small>
            <b>{tokenOf(c)}</b>
          </span>
          <span className="tc-hud-edge-dishes">
            {needsOf(c).slice(0, 2).map((d, i) => (
              <DishIcon key={i} dish={d} size={18} />
            ))}
          </span>
        </button>
      ))}
    </div>
  );
}

export const edgeLabel = (c, side) => `Token ${tokenOf(c)} is ${SIDE_WORD[side] || 'out of view'}`;
