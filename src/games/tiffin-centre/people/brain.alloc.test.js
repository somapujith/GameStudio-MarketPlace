// The cost of the brains, in its own file (a fresh worker: no garbage from the other tests in the heap while it measures).
import { Session } from 'node:inspector/promises';
import { PerformanceObserver } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { LAYOUT } from '../../../../shared/tiffin-centre/catalog.js';
import { createBrain } from './brain.js';
import { makeCtx } from './brain-scenario.js';

/** 12 people at the counter (what a busy frame holds), one ctx each from the same factory, neighbours wired as the runtime will. */
function crowd(hz = 20) {
  const roles = ['office', 'student', 'family', 'uncle', 'autowala', 'techie', 'family-kid', 'rider', 'inspector', 'cook', 'pedestrian', 'student'];
  const list = roles.map((role, i) => {
    const brain = createBrain({ role, seed: 100 + i, hz });
    const x = LAYOUT.spotX(i % 6) + (i >= 6 ? 0.3 : 0);
    const ctx = makeCtx();
    ctx.phase = role === 'cook' || role === 'pedestrian' ? 'idle' : 'wait';
    ctx.patience = 0.7;
    ctx.self.x = x;
    ctx.self.z = LAYOUT.spotZ;
    ctx.spot.x = x;
    ctx.spot.z = LAYOUT.spotZ;
    return { brain, ctx };
  });
  for (const a of list) for (const b of list) if (a !== b && Math.abs(a.ctx.spot.x - b.ctx.spot.x) < 1.5) a.ctx.neighbours.push(b.brain);
  const clock = { t: 0 }; // an object field, not a closure variable: a double in a closure slot is boxed on every write
  const run = (frames, dt = 1 / 60) => {
    for (let n = 0; n < frames; n++) {
      clock.t += dt;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        p.ctx.t = clock.t;
        p.brain.update(dt, p.ctx);
      }
    }
  };
  return { list, run };
}

describe('cost of the brains', () => {
  it('a busy counter of 12 people: no garbage collection in a million updates, ~1 byte per update (decisions only)', async () => {
    const { run } = crowd();
    run(30000); // warm up: every path optimised, everybody settled at the counter
    // what is allocated, attributed to the code that allocates it (the sampling profiler also counts objects already collected)
    const session = new Session();
    session.connect();
    await session.post('HeapProfiler.enable');
    await session.post('HeapProfiler.startSampling', { samplingInterval: 64, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    run(20000);
    const { profile } = await session.post('HeapProfiler.stopSampling');
    session.disconnect();
    let bytes = 0;
    (function walk(n) {
      if (n.selfSize && /people\/(brain|locomotion)|rng\.js/.test(n.callFrame.url || '')) bytes += n.selfSize;
      for (const c of n.children || []) walk(c);
    })(profile.head);
    const perUpdate = bytes / (20000 * 12);
    // and no collection at all over a million updates (~24 minutes of a 12-person counter at 60 fps)
    const gcs = [];
    const obs = new PerformanceObserver((l) => {
      for (const e of l.getEntries()) gcs.push(e);
    });
    obs.observe({ entryTypes: ['gc'] });
    await new Promise((r) => setTimeout(r, 20));
    const n0 = gcs.length;
    const t0 = performance.now();
    run(85000);
    const us = ((performance.now() - t0) * 1000) / (85000 * 12);
    await new Promise((r) => setTimeout(r, 50));
    obs.disconnect();
    console.log(`[brain] ${perUpdate.toFixed(2)} bytes allocated per update, ${gcs.length - n0} GCs in 1.02 M updates, ${us.toFixed(2)} us per update`);
    expect(perUpdate).toBeLessThan(4); // boxed doubles on the decision ticks (the RNG); the per-frame part allocates nothing
    expect(gcs.length - n0).toBeLessThanOrEqual(1);
  }, 120000);

  it('update returns the same intent (and the same nested objects) every frame; numeric fields stay numbers', () => {
    const { list, run } = crowd();
    const I = list[0].brain.intent;
    const face = I.face;
    const props = I.props;
    const arm = I.arm;
    run(600);
    expect(list[0].brain.update(1 / 60, list[0].ctx)).toBe(I);
    expect(I.face).toBe(face);
    expect(I.props).toBe(props);
    expect(I.arm).toBe(arm);
    for (const k of ['speed', 'x', 'z', 'yaw', 'gazeX', 'gazeY', 'gazeZ', 'fade', 'turnT', 'turnDur']) expect(typeof I[k]).toBe('number');
  });

  it('decision rates: the per-update cost at 10 / 20 / 30 Hz', () => {
    const out = {};
    for (const hz of [10, 20, 30]) {
      const { run } = crowd(hz);
      run(20000);
      let best = Infinity;
      for (let k = 0; k < 3; k++) {
        const t0 = performance.now();
        run(20000);
        best = Math.min(best, ((performance.now() - t0) * 1000) / (20000 * 12));
      }
      out[hz] = best;
    }
    console.log(`[brain] us per update (12 people, 60 fps, best of 3): 10 Hz ${out[10].toFixed(2)}, 20 Hz ${out[20].toFixed(2)}, 30 Hz ${out[30].toFixed(2)}`);
    expect(out[20]).toBeLessThan(25); // generous: a loaded CI box; the measured number is in docs/people/brain.md
  }, 120000);
});
