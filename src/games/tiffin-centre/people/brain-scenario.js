// Tiffin Centre people: a whole shift of brains, headless (pure; for the tests and for tuning).
// A tiny stand-in for the engine (customers arrive at free spots, wait with draining patience, get their dishes one by one, eat,
// pay or walk away, leave), the dialogue director (people speak a line now and then, at most two at once), the world events, the
// GHMC inspector, the delivery rider and another player's cook. Every person gets a brain and is updated every frame exactly the way
// the runtime will do it (one reused ctx per person, companions = the party, neighbours = the people at the next spots).
//
//   const shift = simulateShift({ seed: 1, seconds: 600, dt: [0.008, 0.05] });
//   shift.people -> [{ id, role, kind, spot, brain, bases: [{ t, base, reason, mode, stage }], gestures: [{ t, wt, clip, id }], ... }]
import { nextFloat, seedToUint32 } from '../../../../shared/rng.js';
import { CUSTOMER_KINDS, LAYOUT, EAT_TICKS, PAY_WINDOW, PATIENCE_REFILL } from '../../../../shared/tiffin-centre/catalog.js';
import { arrivalStart, departureEnd } from '../scene/interp.js';
import { inspectorPos } from '../scene/ops-view.js';
import { createBrain } from './brain.js';

const KINDS = Object.keys(CUSTOMER_KINDS);
const QUALITIES = ['perfect', 'perfect', 'good', 'good', 'good', 'ok', 'ok', 'broken'];
const DISHES_FOOD = ['dosa', 'masala_dosa', 'idly', 'vada', 'poori'];
const DISHES_DRINK = ['irani_chai', 'filter_coffee'];

/** The ctx every person gets (the runtime should build its ctx objects the same way: one factory, every key present). */
export function makeCtx(events = { rain: 0, power: 0, cricket: 0, festival: 0 }, extra = true) {
  return {
    phase: 'wait', mood: 'waiting', patience: 1, served: 0, quality: 'good', speaking: 0, events, companions: [], neighbours: [],
    cook: { x: 0, z: LAYOUT.cookZ }, self: { x: 0, z: 0, yaw: 0 }, spot: { x: NaN, z: NaN }, exit: { x: NaN, z: NaN }, hasExit: false, t: 0,
    got: [], extra, regular: false, parcel: false, outcome: null, verdict: null, speed: 0, work: null, cheer: 0,
  };
}

/**
 * Run a shift. Options:
 *   seed, seconds (600), dt: a number (fixed step) or [min, max] (seeded random steps), hz (decision rate), spots (6),
 *   events: { rain: [from, to], power: [from, to], cricket: [from, to], festival: [from, to] } (seconds),
 *   inspector: [from, to] | null, rider: at seconds | null, cook: true, pedestrians: 0, families: true, extra: true,
 *   speech: true, record: true, gap: [min, max] seconds between arrivals at a free spot, patience: [min, max] seconds.
 */
export function simulateShift(opts = {}) {
  const {
    seed = 1, seconds = 600, dt = [0.008, 0.05], hz, spots = 6, events = {}, inspector = null, rider = null, cook = true, pedestrians = 0,
    families = true, extra = true, speech = true, record = true, gap = [3, 14], patience = [28, 55], onFrame = null,
  } = opts;
  const R = { rng: seedToUint32(`shift:${seed}`) };
  const rnd = (a, b) => a + (b - a) * nextFloat(R);
  const people = [];
  const live = [];
  const spotState = Array.from({ length: spots }, (_, i) => ({ i, cust: null, freeAt: rnd(0.5, 6) + i * 0.7 }));
  let nextId = 1;
  let t = 0;
  let speakingUntil = [0, 0]; // two utterance slots (the director's MAX_ACTIVE)
  const world = { rain: 0, power: 0, cricket: 0, festival: 0 };

  function addPerson(role, kind, extraOpts, ctxInit) {
    const id = nextId++;
    const brain = createBrain({ role, kind, seed: `${seed}:${id}:${role}`, hz, id, ...extraOpts });
    // one literal for every person (same keys, same order, numbers always numbers): the brain's reads of ctx stay monomorphic
    const ctx = makeCtx(world, extra);
    for (const k of Object.keys(ctxInit)) {
      if (k === 'self' || k === 'spot' || k === 'exit') {
        if (ctxInit[k]) Object.assign(ctx[k], ctxInit[k]);
        if (k === 'exit') ctx.hasExit = !!ctxInit[k];
      } else ctx[k] = ctxInit[k];
    }
    const p = { id, role, kind: brain.kind, brain, ctx, bases: [], gestures: [], frames: 0, lastBase: null, lastGid: 0, born: t, gone: false, maxSpeed: 0, track: [] };
    people.push(p);
    live.push(p);
    return p;
  }

  function seatCustomer(sp) {
    const kind = KINDS[Math.floor(nextFloat(R) * KINDS.length)];
    const st = arrivalStart(sp.i);
    const sx = LAYOUT.spotX(sp.i);
    const fam = families && kind === 'family';
    const regular = nextFloat(R) < 0.2;
    const parcel = !fam && nextFloat(R) < 0.12;
    const n = 1 + Math.floor(nextFloat(R) * (fam ? 3 : 2));
    const order = [];
    for (let k = 0; k < n; k++) order.push(nextFloat(R) < 0.25 ? DISHES_DRINK[k % 2] : DISHES_FOOD[Math.floor(nextFloat(R) * DISHES_FOOD.length)]);
    const pmax = rnd(patience[0], patience[1]) * (CUSTOMER_KINDS[kind].patience || 1);
    const cust = {
      spot: sp.i, st: 'waiting', patience: pmax, pmax, order, got: [], qs: [], eatLeft: 0, payLeft: 0, collectAt: 0, members: [], outcome: null,
      nextServe: t + rnd(6, 16),
    };
    const lead = addPerson(kind, kind, { sex: nextFloat(R) < 0.35 ? 'f' : 'm' }, {
      self: { x: st.x, z: st.z, yaw: Math.atan2(sx - st.x, LAYOUT.spotZ - st.z) }, spot: { x: fam ? sx - 0.22 : sx, z: LAYOUT.spotZ }, regular, parcel,
    });
    lead.cust = cust;
    lead.spot = sp.i;
    cust.members.push(lead);
    if (fam) {
      const kid = addPerson('family-kid', 'family', {}, {
        self: { x: st.x - Math.sign(st.x - sx) * 0.5, z: st.z - 0.4, yaw: lead.ctx.self.yaw }, spot: { x: sx + 0.3, z: LAYOUT.spotZ + 0.05 }, regular, parcel,
      });
      kid.cust = cust;
      kid.spot = sp.i;
      cust.members.push(kid);
      lead.ctx.companions.push(kid.brain);
      kid.ctx.companions.push(lead.brain);
    }
    sp.cust = cust;
    if (speech) say(lead, rnd(1800, 3200), rnd(0.2, 1.5));
  }

  const pendingSpeech = [];
  function say(p, ms, after = 0) {
    pendingSpeech.push({ p, ms, at: t + after });
  }

  // the inspector, the rider, another cook, pedestrians
  let insp = null;
  let ins = null;
  if (inspector) ins = { from: inspector[0], to: inspector[1], verdictAt: inspector[0] + (inspector[1] - inspector[0]) * 0.7, p: null };
  let cookP = null;
  if (cook) {
    cookP = addPerson('cook', 'cook', {}, { phase: 'idle', self: { x: 1.3, z: LAYOUT.cookZ + 0.3, yaw: Math.PI } });
    cookP.walk = { x: 1.3, to: 1.3, workUntil: 0, nextJob: 2 };
  }
  for (let k = 0; k < pedestrians; k++) {
    const p = addPerson('pedestrian', 'pedestrian', { sex: k % 3 === 0 ? 'f' : 'm' }, { phase: 'idle', self: { x: -6 + k * 0.8, z: -14.5 - (k % 2) * 0.6, yaw: Math.PI } });
    p.ped = true;
  }
  // pedestrians in a crowd: everyone is everyone's neighbour
  const peds = people.filter((p) => p.ped);
  for (const p of peds) for (const q of peds) if (q !== p) p.ctx.neighbours.push(q.brain);

  function rebuildNeighbours() {
    for (const p of live) {
      if (!p.cust) continue;
      p.ctx.neighbours.length = 0;
      for (const q of live) {
        if (q === p || !q.cust || q.cust === p.cust || q.gone) continue;
        if (Math.abs(q.spot - p.spot) === 1) p.ctx.neighbours.push(q.brain);
      }
    }
  }

  const level = (span) => (span && t >= span[0] && t < span[1] ? Math.min(1, (t - span[0]) / 3, (span[1] - t) / 3) : 0);
  let riderDone = rider == null;
  let tick = 0;

  while (t < seconds) {
    const step = typeof dt === 'number' ? dt : rnd(dt[0], dt[1]);
    t += step;
    // the world
    world.rain = level(events.rain);
    world.power = level(events.power) > 0 ? 1 : 0;
    world.cricket = level(events.cricket);
    world.festival = level(events.festival);
    // the engine, about once a second (ticks) and the arrivals
    let changed = false;
    for (const sp of spotState) {
      if (!sp.cust && t >= sp.freeAt && !(ins && t >= ins.from && t < ins.to && sp.i === spots - 1)) {
        if (!riderDone && t >= rider) {
          riderDone = true;
          const st = arrivalStart(sp.i);
          const sx = LAYOUT.spotX(sp.i);
          const r = addPerson('rider', 'rider', {}, { self: { x: st.x, z: st.z, yaw: 1 }, spot: { x: sx, z: LAYOUT.spotZ }, parcel: true });
          const cust = { spot: sp.i, st: 'waiting', patience: 48, pmax: 48, order: ['dosa', 'dosa', 'idly', 'vada', 'dosa'], got: [], qs: [], eatLeft: 0, payLeft: 0, collectAt: 0, members: [r], outcome: null, nextServe: t + rnd(5, 9) };
          r.cust = cust;
          r.spot = sp.i;
          sp.cust = cust;
        } else seatCustomer(sp);
        changed = true;
      }
    }
    if (Math.floor(t) !== tick) {
      tick = Math.floor(t);
      for (const sp of spotState) {
        const c = sp.cust;
        if (!c) continue;
        if (c.st === 'waiting') {
          c.patience -= 1;
          if (t >= c.nextServe && c.got.length < c.order.length) {
            c.got.push(c.order[c.got.length]);
            c.qs.push(QUALITIES[Math.floor(nextFloat(R) * QUALITIES.length)]);
            c.patience = Math.min(c.pmax, c.patience + PATIENCE_REFILL * c.pmax);
            c.nextServe = t + rnd(5, 18);
            if (speech && nextFloat(R) < 0.4) say(c.members[0], rnd(1500, 2800), 0.5);
            if (c.got.length >= c.order.length) {
              c.st = 'eating';
              c.eatLeft = EAT_TICKS + (c.members[0].ctx.parcel ? 2 : 0);
            }
          }
          if (c.patience <= 0) leave(sp, 'angry');
        } else if (c.st === 'eating') {
          if (--c.eatLeft <= 0) {
            c.st = 'paying';
            c.payLeft = PAY_WINDOW;
            c.collectAt = t + rnd(1, 11);
            if (speech && nextFloat(R) < 0.5) say(c.members[0], rnd(1500, 2500), 0.3);
          }
        } else if (c.st === 'paying') {
          c.payLeft -= 1;
          if (t >= c.collectAt) leave(sp, 'paid');
          else if (c.payLeft <= 0) leave(sp, 'unpaid');
        }
        if (cookP && c.st === 'left') cookP.ctx.cheer++;
      }
    }
    function leave(sp, outcome) {
      const c = sp.cust;
      c.st = 'left';
      c.outcome = outcome;
      sp.cust = null;
      sp.freeAt = t + rnd(gap[0], gap[1]);
      for (const m of c.members) departureEnd(sp.i, LAYOUT.spotX(sp.i), m.ctx.exit);
      if (speech && outcome === 'angry') say(c.members[0], rnd(1800, 3000), 0);
      changed = true;
    }
    // the inspector
    if (ins && !ins.p && t >= ins.from) {
      const pos = inspectorPos(spots);
      ins.p = addPerson('inspector', 'inspector', {}, { self: { x: pos.x + 3, z: pos.z - 2.8, yaw: -1 }, spot: { x: pos.x, z: pos.z }, exit: { x: pos.x + 3.5, z: pos.z - 3.4 } });
      insp = ins.p;
    }
    if (insp) {
      insp.ctx.phase = t >= ins.to ? 'leave' : 'wait';
      if (t >= ins.to) insp.ctx.outcome = 'paid';
      if (t >= ins.verdictAt) insp.ctx.verdict = seed % 2 ? 'pass' : 'fail';
    }
    // the other cook: walks the line between jobs, works, idles
    if (cookP) {
      const w = cookP.walk;
      const c = cookP.ctx;
      if (w.x !== w.to) {
        const d = w.to - w.x;
        const s = Math.min(Math.abs(d), 2.2 * step);
        w.x += Math.sign(d) * s;
        c.phase = 'walk';
        c.speed = 2.2;
        c.work = null;
        if (w.x === w.to) w.workUntil = t + rnd(1.5, 5);
      } else if (t < w.workUntil) {
        c.phase = 'work';
        c.speed = 0;
        c.work = ['tawa', 'kadai', 'chai', 'serve', 'collect'][Math.floor(w.to + 3) % 5];
      } else {
        c.phase = 'idle';
        c.speed = 0;
        c.work = null;
        if (t >= w.nextJob) {
          w.to = [-2.6, -1.3, 0, 1.3, 2.6][Math.floor(nextFloat(R) * 5)];
          w.nextJob = t + rnd(4, 12);
        }
      }
      c.self.x = w.x;
    }
    if (changed) rebuildNeighbours();
    // speech: at most two lines at once
    for (let k = pendingSpeech.length - 1; k >= 0; k--) {
      const s = pendingSpeech[k];
      if (t < s.at) continue;
      const slot = speakingUntil[0] <= t ? 0 : speakingUntil[1] <= t ? 1 : -1;
      if (slot < 0) continue;
      speakingUntil[slot] = t + s.ms / 1000;
      s.p.speakUntil = t + s.ms / 1000;
      pendingSpeech.splice(k, 1);
    }
    // every person, every frame
    for (const p of live) {
      const ctx = p.ctx;
      ctx.t = t;
      ctx.speaking = p.speakUntil > t ? Math.round((p.speakUntil - t) * 1000) : 0;
      const c = p.cust;
      if (c) {
        ctx.phase = c.st === 'waiting' ? 'wait' : c.st === 'eating' ? 'eat' : c.st === 'paying' ? 'pay' : 'leave';
        ctx.mood = c.st === 'left' ? (c.outcome === 'angry' ? 'angry' : c.outcome === 'unpaid' ? 'walkaway' : 'happy') : c.st;
        ctx.patience = c.st === 'paying' ? Math.max(0, c.payLeft / PAY_WINDOW) : c.st === 'eating' ? 1 : Math.max(0, c.patience / c.pmax);
        ctx.served = c.got.length;
        ctx.quality = c.qs.length ? c.qs[c.qs.length - 1] : 'good';
        ctx.got = c.got;
        ctx.outcome = c.outcome;
      }
      if (cookP) {
        ctx.cook.x = cookP.walk ? (p === cookP ? 0 : cookP.walk.x) : 0;
      }
      const I = p.brain.update(step, ctx);
      p.frames++;
      if (!p.cust && p !== insp) {
        ctx.self.yaw = I.yaw;
      }
      if (record) {
        if (I.base !== p.lastBase) {
          p.bases.push({ t, base: I.base, reason: I.reason, mode: I.mode, stage: I.stage, moving: I.moving });
          p.lastBase = I.base;
        }
        if (I.gestureId !== p.lastGid) {
          p.lastGid = I.gestureId;
          if (I.gesture) p.gestures.push({ t, wt: t, clip: I.gesture, id: I.gestureId, why: I.gestureWhy });
        }
        if (I.speed > p.maxSpeed) p.maxSpeed = I.speed;
        if (p.track.length < 20000 && I.moving) p.track.push(t, I.x, I.z, I.yaw, I.speed);
      }
      if (onFrame) onFrame(p, I, t, step);
      if (I.done) p.gone = true;
    }
    for (let k = live.length - 1; k >= 0; k--) if (live[k].gone) live.splice(k, 1);
  }
  return { people, t, cook: cookP, inspector: insp };
}
