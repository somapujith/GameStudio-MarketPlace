// One scene.project() pass per frame, shared by the head bubbles, the speech bubbles and the edge arrows. The first reader in a frame
// does the work (callbacks of one bus tick all get the same `t`), the rest read the cache.
import { customerTarget } from './hudLogic.js';
import { edgePlacement, fallbackSideFor, isOnScreen } from './offscreen.js';

/**
 * createProjector() -> { size: {w,h}, frame(t, scene, customers, { cookX, spotXOf }) -> Map, map, inView }
 * map: customer id -> { p: the raw projection, on: boolean, edge: { side, x, y } | null }.
 */
export function createProjector() {
  let lastT = Number.NaN;
  const map = new Map();
  const inView = new Set();
  const size = { w: 0, h: 0 };
  const pool = new Map(); // customer id -> reusable objects (see frame): a frame allocates nothing per customer
  const bounds = { top: 0, bottom: 0, left: 0, right: 0, at: -1e9 };
  let pending = false;
  const take = (b, t) => {
    bounds.top = b.top;
    bounds.bottom = b.bottom;
    bounds.left = b.left;
    bounds.right = b.right;
    bounds.at = t;
  };
  return {
    size,
    map,
    inView,
    /**
     * The free rectangle between the HUD panels, shared by the head bubbles and the edge arrows; `measure(root, w, h)` returns { top, bottom, left, right }.
     * Measured at most once per `every` ms and NEVER inside the frame (only the very first time, when there is nothing yet): a layout read in the frame bus
     * forced a synchronous style recalc + layout of whatever React had committed since the last frame (with the app shell's :has() rules, ~75 ms at 4x
     * CPU, measured). The new value is taken in a task queued from the frame, i.e. after the browser has rendered it, when layout is clean; readers keep
     * the previous value until then (one frame of a rectangle that is re-measured every 400 ms). `at` = when the last measure was asked for.
     */
    bounds(t, measure, root, w, h, every = 400) {
      if (!bounds.right) take(measure(root, w, h), t);
      else if (t - bounds.at > every && !pending) {
        bounds.at = t;
        pending = true;
        const run = () => {
          pending = false;
          take(measure(root, size.w || w, size.h || h), bounds.at);
        };
        if (typeof setTimeout === 'function') setTimeout(run, 0);
        else run();
      }
      return bounds;
    },
    frame(t, scene, customers, { cookX = 0, spotXOf = () => 0 } = {}) {
      if (t === lastT) return map;
      lastT = t;
      map.clear();
      inView.clear();
      const w = size.w || (typeof window !== 'undefined' ? window.innerWidth : 0);
      const h = size.h || (typeof window !== 'undefined' ? window.innerHeight : 0);
      if (!scene?.project) return map;
      for (const c of customers || []) {
        // one record per customer for the whole shift: the projection, the target asked for, the map entry and its edge placement are reused every frame
        let rec = pool.get(c.id);
        if (!rec) {
          rec = { out: { x: 0, y: 0, visible: false }, target: customerTarget(c.id), entry: { p: null, on: false, edge: null }, edge: { side: 'right', x: 0, y: 0 } };
          pool.set(c.id, rec);
        }
        let p = null;
        try {
          p = scene.project(rec.target, rec.out) || rec.out;
        } catch {
          p = null;
        }
        const on = !!w && isOnScreen(p, w, h);
        if (on) inView.add(c.id);
        const e = rec.entry;
        e.p = p;
        e.on = on;
        e.edge = on ? null : edgePlacement(p, w, h, fallbackSideFor(spotXOf(c), cookX), rec.edge);
        map.set(c.id, e);
      }
      return map;
    },
  };
}
