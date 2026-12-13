// One requestAnimationFrame loop shared by every per-frame HUD piece (patience rings, cooking bars, world bubbles, the walker).
// Components add a callback; the loop runs only while somebody listens. Callbacks write to refs / style, never to React state.
// A frame allocates nothing: the callbacks are kept in an array that is rebuilt only when one is added or removed (a callback removed during a frame,
// or added by one, takes effect from the next frame, exactly as iterating a copy of the set did).
// `minIntervalMs()` (optional, read every frame): the bus runs its callbacks at most once per that many ms (the tier's `hudHz`, see hudRate.js); a frame
// sooner than 3/4 of it is skipped whole, so a display a little faster than the rate never halves it. 0 / absent: every frame.
export function createFrameBus({
  raf = (fn) => requestAnimationFrame(fn),
  caf = (id) => cancelAnimationFrame(id),
  now = () => performance.now(),
  minIntervalMs = null,
} = {}) {
  const subs = new Set();
  let list = [];
  let id = 0;
  let last = -Infinity;
  const loop = () => {
    id = 0;
    const t = now();
    const gap = minIntervalMs ? minIntervalMs() : 0;
    if (!(gap > 0) || t - last >= gap * 0.75) {
      last = t;
      const fns = list; // a snapshot: add / remove replace `list`, they never mutate this one
      for (let i = 0; i < fns.length; i++) fns[i](t);
    }
    if (subs.size) id = raf(loop);
  };
  return {
    add(fn) {
      subs.add(fn);
      list = [...subs];
      if (!id) id = raf(loop);
      return () => {
        if (!subs.delete(fn)) return;
        list = [...subs];
        if (!subs.size && id) {
          caf(id);
          id = 0;
        }
      };
    },
    size: () => subs.size,
  };
}
