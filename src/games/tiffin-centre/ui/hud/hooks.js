// React glue for the HUD: the shared live-state box + frame bus (context), a per-frame hook, the money count-up and the action runner hook.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createActionRunner } from './actionRunner.js';
import { createFrameBus } from './frameBus.js';
import { easeCount, refineAction, tickFrac } from './hudLogic.js';

/** What the per-frame callbacks read: the latest state/tickAt/status (written by HudLayer on every render) and the tick fraction. */
export function createLive() {
  const live = {
    state: null,
    tickAt: 0,
    status: 'loading',
    meId: null,
    _t: -1,
    _v: 0,
    set(state, tickAt, status, meId) {
      if (live.state !== state) live._v = 0; // a fresh tick restarts the interpolation
      live.state = state;
      live.tickAt = tickAt;
      live.status = status;
      live.meId = meId;
    },
    /** Fraction of the current tick elapsed at `now` (memoised per frame; frozen while paused). */
    frac(now) {
      if (now === live._t) return live._v;
      live._t = now;
      live._v = tickFrac(now, live.tickAt, live.status, live._v);
      return live._v;
    },
  };
  return live;
}

export const HudContext = createContext(null);

/**
 * A callback with a stable identity that always runs the latest `fn` (the "latest ref" pattern). Memoised HUD items (chits, slots, chips) receive their
 * handlers through it, so skipping a re-render never leaves them holding a stale closure.
 */
export function useEvent(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args) => ref.current?.(...args), []);
}

/**
 * Do two HUD view models hold the same DATA? Plain objects / arrays compared by value (to `depth` levels), functions ignored (they are stable `useEvent`
 * handlers or refs registered by id), everything else by identity. The comparator of the memoised HUD items: their models are rebuilt on every session
 * notification (a new object each time) but mostly hold the same values.
 */
export function sameData(a, b, depth = 4) {
  if (a === b) return true;
  if (typeof a === 'function' && typeof b === 'function') return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || depth <= 0) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (a instanceof Set || b instanceof Set || a instanceof Map || b instanceof Map) return false; // (sets / maps: identity only)
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !sameData(a[k], b[k], depth - 1)) return false;
  return true;
}

/** Run `cb(now, frac, state)` every animation frame through the shared bus. `cb` may change between renders. */
export function useFrame(cb) {
  const ctx = useContext(HudContext);
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    if (!ctx) return undefined;
    return ctx.bus.add((t) => ref.current(t, ctx.live.frac(t), ctx.live.state));
  }, [ctx]);
}

/** The HUD's frame bus and live box. `minIntervalMs()` (optional, read every frame) rate-limits the bus (the tier's hudHz: hudRate.js). */
export function useHudBus(minIntervalMs = null) {
  const rate = useRef(minIntervalMs);
  rate.current = minIntervalMs;
  return useMemo(() => ({ bus: createFrameBus({ minIntervalMs: () => (rate.current ? rate.current() : 0) }), live: createLive() }), []);
}

/** A rupee counter that eases toward `target` (snaps with `instant`, i.e. reduced motion). */
export function useCountUp(target, instant = false) {
  const [shown, setShown] = useState(target);
  const cur = useRef(target);
  useEffect(() => {
    if (instant || !Number.isFinite(target)) {
      cur.current = target;
      setShown(target);
      return undefined;
    }
    let raf = 0;
    let last = performance.now();
    const step = (t) => {
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      cur.current = easeCount(cur.current, target, dt);
      setShown(Math.round(cur.current));
      if (cur.current !== target) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, instant]);
  return shown;
}

/**
 * The action runner of one session: `request(action)` walks the local avatar to where the work is done, then dispatches it.
 * Returns { runner, snap ({ pending, walking, working }), request, walkTo, nudge, cancel }. A rAF loop runs only while a job is live.
 * Options: selectedHandRef (ref to the selected hand index), onRefused(action), onDrop(action), onArrive({at, action}).
 */
export function useActionRunner(session, scene, { selectedHandRef, onRefused, onDrop, onArrive } = {}) {
  const cb = useRef({});
  cb.current = { onRefused, onDrop, onArrive };
  const kickRef = useRef(() => {});
  const runner = useMemo(
    () =>
      createActionRunner({
        now: () => performance.now(),
        getState: () => session?.state ?? null,
        meId: session?.meId,
        // A second walk used to wait up to 1 s here, in solo too: the walk felt laggy. Solo has no rate limit at all; online, the room
        // session's own limiter (session/roomCore.js createActionLimiter) already coalesces `move` and spaces it 150 ms apart within budget.
        minMoveMs: session?.mode === 'online' ? 150 : 0,
        dispatch: (a) => (session?.dispatch ? session.dispatch(a) !== false : false),
        refine: (a, s) => refineAction(a, s, session?.meId, selectedHandRef?.current ?? 0),
        onArrive: (info) => {
          cb.current.onArrive?.(info);
          session?.tutorial?.notifyArrive?.(info);
        },
        onDrop: (a) => cb.current.onDrop?.(a),
        onRefused: (a) => cb.current.onRefused?.(a),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session],
  );
  const [snap, setSnap] = useState(() => runner.snapshot());
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      raf = 0;
      runner.update();
      if (runner.busy()) raf = requestAnimationFrame(loop);
    };
    const kick = () => {
      if (!raf && typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(loop);
    };
    kickRef.current = kick;
    const offRunner = runner.subscribe((s) => {
      setSnap(s);
      kick();
    });
    const offSession = session?.subscribe?.(() => {
      runner.update();
      if (runner.busy()) kick();
    });
    runner.update();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      offRunner();
      offSession?.();
    };
  }, [runner, session]);
  const wrap = useCallback(
    (fn) =>
      (...args) => {
        const r = fn(...args);
        kickRef.current();
        return r;
      },
    [],
  );
  return useMemo(
    () => ({
      runner,
      snap,
      request: wrap((a) => runner.request(a)),
      walkTo: wrap((to) => runner.walkTo(to)),
      nudge: wrap((d) => runner.nudge(d)),
      cancel: wrap(() => runner.cancel()),
    }),
    [runner, snap, wrap],
  );
}
