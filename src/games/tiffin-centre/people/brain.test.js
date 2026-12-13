import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LAYOUT } from '../../../../shared/tiffin-centre/catalog.js';
import { arrivalStart } from '../scene/interp.js';
import {
  CLIPS, CLIPS_CORE, CLIPS_EXTRA, CLIP_SET, COOLDOWN, DWELL, FALLBACK, GESTURE_DUR, MIN_PRIORITY_HOLD, MOMENT_SLOT, createBrain, momentTime,
  setClipDurations,
} from './brain.js';
import { simulateShift } from './brain-scenario.js';

const LOCO = new Set(['walk', 'walk_slow', 'walk_fast', 'run', 'turn_l90', 'turn_r90', 'turn_180']);
const FIDGET_CLIPS = new Set(['scratch_head', 'touch_face', 'yawn', 'stretch', 'cough', 'dust', 'shrug', 'headshake', 'talk_angry', 'point']);
const BUSY_SHIFT = {
  seconds: 600, dt: [0.008, 0.05], pedestrians: 5, inspector: [280, 310], rider: 120,
  events: { rain: [60, 170], cricket: [200, 330], power: [360, 395], festival: [420, 560] },
};

/** One customer at spot 2, scripted by the time t (s): walks in, waits, two dishes (perfect, broken), eats, pays, leaves. */
function scriptCustomer({ role = 'student', seed = 5, dt = 1 / 60, hz, seconds = 62, extra = true, script = null, traits = null } = {}) {
  const brain = createBrain({ role, seed, hz, traits });
  const st = arrivalStart(2);
  const ctx = {
    phase: 'wait', patience: 1, served: 0, quality: 'good', speaking: 0, events: { rain: 0, power: 0, cricket: 0, festival: 0 }, companions: [],
    neighbours: [], cook: { x: 0, z: 0 }, self: { x: st.x, z: st.z, yaw: 0.9 }, spot: { x: LAYOUT.spotX(2), z: LAYOUT.spotZ }, t: 0, got: [],
    extra, outcome: null,
  };
  const log = { bases: [], gestures: [], frames: [] };
  let lastBase = null;
  let lastG = 0;
  const N = Math.round(seconds / dt);
  for (let n = 1; n <= N; n++) {
    const t = n * dt;
    ctx.t = t;
    (script || defaultScript)(ctx, t);
    const I = brain.update(dt, ctx);
    if (I.base !== lastBase) {
      log.bases.push({ t, base: I.base, reason: I.reason, stage: I.stage });
      lastBase = I.base;
    }
    if (I.gestureId !== lastG) {
      lastG = I.gestureId;
      log.gestures.push({ t, clip: I.gesture, why: I.gestureWhy });
    }
    log.frames.push({
      t, base: I.base, gesture: I.gesture, mode: I.mode, stage: I.stage, gaze: I.gaze, right: I.props.right, left: I.props.left, arm: I.arm.mode,
      armT: I.arm.t, bites: I.arm.n, talk: I.face.talk, smile: I.face.smile, frown: I.face.frown, speed: I.speed, x: I.x, z: I.z, moving: I.moving,
    });
    if (I.done) break;
  }
  return { brain, log };
}

function defaultScript(ctx, t) {
  ctx.events.rain = t > 12 && t < 20 ? 1 : 0;
  ctx.speaking = (t > 3 && t < 5.5) || (t > 31 && t < 33) ? 1000 : 0;
  if (t < 30) {
    ctx.phase = 'wait';
    ctx.patience = Math.max(0, 1 - t / 60);
  } else if (t < 38) {
    ctx.phase = 'wait';
    ctx.served = 1;
    ctx.quality = 'perfect';
    ctx.got = ['dosa'];
    ctx.patience = 0.75 - (t - 30) / 60;
  } else if (t < 42) {
    ctx.phase = 'eat';
    ctx.served = 2;
    ctx.quality = 'broken';
    ctx.got = ['dosa', 'vada'];
    ctx.patience = 1;
  } else if (t < 49) {
    ctx.phase = 'pay';
    ctx.patience = Math.max(0, 1 - (t - 42) / 9);
  } else {
    ctx.phase = 'leave';
    ctx.outcome = 'paid';
  }
}

describe('vocabulary', () => {
  it('the clip lists are exactly the contract in docs/people/PLAN.md', () => {
    const plan = readFileSync(new URL('../../../../docs/people/PLAN.md', import.meta.url), 'utf8');
    const section = (from, to) => {
      const i = plan.indexOf(from);
      const j = plan.indexOf(to, i + from.length);
      return [...plan.slice(i + from.length, j).matchAll(/`([a-z0-9_]+)`/g)].map((m) => m[1]);
    };
    expect([...CLIPS_CORE]).toEqual(section('`core` (loaded with the game):', '`extra`'));
    expect([...CLIPS_EXTRA]).toEqual(section('`extra` (lazy, after the reveal):', '(Each maps'));
    expect(CLIPS.length).toBe(46);
    for (const [k, v] of Object.entries(FALLBACK)) {
      expect(CLIPS_EXTRA).toContain(k);
      if (v !== null) expect(CLIPS_CORE).toContain(v);
    }
    for (const c of CLIPS_EXTRA) expect(Object.hasOwn(FALLBACK, c)).toBe(true);
    for (const k of Object.keys(GESTURE_DUR)) expect(CLIP_SET.has(k)).toBe(true);
    for (const k of Object.keys(DWELL)) expect(CLIP_SET.has(k)).toBe(true);
    for (const k of Object.keys(COOLDOWN)) expect(CLIP_SET.has(k)).toBe(true);
  });

  it('every clip any brain emits in a busy shift (all roles, every event) is in the vocabulary', () => {
    const s = simulateShift({ seed: 11, ...BUSY_SHIFT });
    const seen = new Set();
    for (const p of s.people) {
      for (const b of p.bases) {
        expect(CLIP_SET.has(b.base), `${p.role} base ${b.base}`).toBe(true);
        seen.add(b.base);
      }
      for (const g of p.gestures) {
        expect(CLIP_SET.has(g.clip), `${p.role} gesture ${g.clip}`).toBe(true);
        seen.add(g.clip);
      }
    }
    // and the shift exercises most of it
    expect(seen.size).toBeGreaterThanOrEqual(38);
    const roles = new Set(s.people.map((p) => p.role));
    for (const r of ['office', 'student', 'family', 'uncle', 'autowala', 'techie', 'family-kid', 'rider', 'inspector', 'cook', 'pedestrian']) expect(roles).toContain(r);
  });

  it('before the extra library has loaded (ctx.extra === false) only core clips come out', () => {
    const s = simulateShift({ seed: 12, ...BUSY_SHIFT, seconds: 300, extra: false });
    const core = new Set(CLIPS_CORE);
    for (const p of s.people) {
      for (const b of p.bases) expect(core.has(b.base), `${p.role} base ${b.base}`).toBe(true);
      for (const g of p.gestures) expect(core.has(g.clip), `${p.role} gesture ${g.clip}`).toBe(true);
    }
  });
});

describe('no flip-flop: minimum dwell over a 10-minute shift at random frame times (8-50 ms)', () => {
  const EXEMPT = new Set(['phase', 'leave', 'speech', 'speech-end', 'chat-end', 'arrive', 'approach', 'depart', 'init', 'work', 'verdict']);
  for (const seed of [21, 22, 23]) {
    it(`seed ${seed}`, () => {
      const s = simulateShift({ seed, ...BUSY_SHIFT });
      let checked = 0;
      for (const p of s.people) {
        const bs = p.bases.filter((b) => !LOCO.has(b.base));
        for (let i = 1; i < bs.length; i++) {
          const prev = bs[i - 1];
          const cur = bs[i];
          const held = cur.t - prev.t;
          if (EXEMPT.has(cur.reason)) continue;
          checked++;
          const min = cur.reason === 'idle' ? 3 : MIN_PRIORITY_HOLD;
          expect(held, `${p.role} ${prev.base} -> ${cur.base} (${cur.reason}) after ${held.toFixed(2)} s`).toBeGreaterThanOrEqual(min - 0.12);
          if (i >= 2 && bs[i - 2].base === cur.base && !EXEMPT.has(prev.reason)) {
            expect(cur.t - bs[i - 2].t, `${p.role} flip-flop ${cur.base} <-> ${prev.base}`).toBeGreaterThanOrEqual(3 - 0.12);
          }
        }
        // the game-ai flicker check: never more than 3 pose changes in any 3-second window while standing
        for (let i = 3; i < bs.length; i++) {
          if (bs[i].t - bs[i - 3].t < 3) {
            const reasons = [bs[i - 2].reason, bs[i - 1].reason, bs[i].reason];
            expect(reasons.every((r) => EXEMPT.has(r)), `${p.role} flicker ${bs.slice(i - 3, i + 1).map((b) => `${b.base}@${b.t.toFixed(1)}(${b.reason})`).join(' ')}`).toBe(true);
          }
        }
      }
      expect(checked).toBeGreaterThan(300);
    });
  }
});

describe('frame-rate independence', () => {
  /**
   * The same clips at (nearly) the same moments. A continuous input crossing a threshold inside one decision tick can be seen one tick
   * apart at two frame rates (the ctx is sampled per frame), so the comparison is a longest common subsequence: at least 85% of the
   * clips line up, and every one that does lines up in time within `tol`.
   */
  const comparable = (a, b, tol) => {
    const x = a.map((q) => q.base ?? q.clip);
    const y = b.map((q) => q.base ?? q.clip);
    const L = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    expect(L[0][0], `${x.join(' ')}\n${y.join(' ')}`).toBeGreaterThanOrEqual(Math.ceil(0.85 * Math.max(x.length, y.length)));
    for (let i = 0, j = 0; i < x.length && j < y.length; ) {
      if (x[i] === y[j]) {
        expect(Math.abs(a[i].t - b[j].t), `${x[i]} at ${a[i].t.toFixed(2)} / ${b[j].t.toFixed(2)}`).toBeLessThan(tol);
        i++;
        j++;
      } else if (L[i + 1][j] >= L[i][j + 1]) i++;
      else j++;
    }
  };
  for (const role of ['student', 'uncle', 'family', 'office']) {
    it(`${role}: the same seed at 30 and 144 fps gives the same clips at the same moments`, () => {
      for (const seed of [1, 2, 3]) {
        const a = scriptCustomer({ role, seed, dt: 1 / 30 });
        const b = scriptCustomer({ role, seed, dt: 1 / 144 });
        comparable(a.log.bases, b.log.bases, 0.25);
        comparable(a.log.gestures, b.log.gestures, 0.25);
      }
    });
  }
  it('a cook and a pedestrian too', () => {
    for (const role of ['cook', 'pedestrian']) {
      const run = (dt) => {
        const brain = createBrain({ role, seed: 9 });
        const ctx = { phase: 'idle', speed: 0, work: null, cheer: 0, events: { rain: 0, power: 0, cricket: 0, festival: 0 }, self: { x: 0, z: 0.2, yaw: Math.PI }, t: 0 };
        const bases = [];
        const gestures = [];
        let lb = null;
        let lg = 0;
        for (let n = 1; n <= Math.round(90 / dt); n++) {
          const t = n * dt;
          ctx.t = t;
          const k = Math.floor(t / 10) % 3;
          ctx.phase = role === 'cook' ? ['idle', 'work', 'walk'][k] : t % 30 < 20 ? 'idle' : 'walk';
          ctx.work = ctx.phase === 'work' ? (t % 20 < 10 ? 'tawa' : 'serve') : null;
          ctx.speed = ctx.phase === 'walk' ? 1.3 : 0;
          ctx.cheer = Math.floor(t / 17);
          ctx.events.cricket = t > 40 ? 1 : 0;
          const I = brain.update(dt, ctx);
          if (I.base !== lb) bases.push({ t, base: (lb = I.base) });
          if (I.gestureId !== lg) gestures.push({ t, clip: I.gesture, id: (lg = I.gestureId) });
        }
        return { bases, gestures };
      };
      const a = run(1 / 30);
      const b = run(1 / 144);
      comparable(a.bases, b.bases, 0.25);
      comparable(a.gestures, b.gestures, 0.25);
    }
  });
});

describe('patience escalation', () => {
  /** A customer who is never served: patience drains 1 -> 0 over 100 s. */
  const drain = (role, seed) =>
    scriptCustomer({
      role, seed, seconds: 105, script: (ctx, t) => {
        ctx.phase = 'wait';
        ctx.patience = Math.max(0, 1 - t / 100);
      },
    });

  it('stages go calm -> bored -> impatient -> angry in order as patience drains, never back', () => {
    for (const role of ['student', 'office', 'uncle', 'techie', 'autowala', 'family']) {
      for (const seed of [1, 2]) {
        const { log } = drain(role, seed);
        const stages = log.frames.filter((f) => f.mode === 'stand').map((f) => f.stage);
        for (let i = 1; i < stages.length; i++) expect(stages[i]).toBeGreaterThanOrEqual(stages[i - 1]);
        expect(new Set(stages)).toEqual(new Set([0, 1, 2, 3]));
      }
    }
  });

  it('the body language follows: calm idles and the phone first, impatience and anger at the end', () => {
    const byStage = [new Map(), new Map(), new Map(), new Map()];
    const angryG = [0, 0, 0, 0];
    for (const role of ['student', 'office', 'uncle', 'techie', 'autowala', 'family']) {
      for (let seed = 1; seed <= 6; seed++) {
        const { log } = drain(role, seed);
        for (const f of log.frames) {
          if (f.mode !== 'stand') continue;
          const m = byStage[f.stage];
          m.set(f.base, (m.get(f.base) || 0) + 1);
          if (f.gesture === 'talk_angry' || f.gesture === 'headshake') angryG[f.stage]++;
        }
      }
    }
    const share = (st, clips) => {
      let n = 0;
      let tot = 0;
      for (const [k, v] of byStage[st]) {
        tot += v;
        if (clips.includes(k)) n += v;
      }
      return n / tot;
    };
    const cross = ['impatient', 'shake_leg', 'angry_idle'];
    expect(share(0, cross)).toBe(0); // never impatient while calm
    expect(share(0, ['angry_idle'])).toBe(0);
    expect(share(1, ['angry_idle'])).toBe(0);
    expect(share(3, ['impatient', 'shake_leg', 'angry_idle'])).toBeGreaterThan(0.5);
    expect(share(0, ['phone_text', 'idle', 'idle2', 'wait', 'newspaper', 'bag', 'thoughtful', 'look_around', 'phone_talk'])).toBeGreaterThan(0.9);
    expect(angryG[0] + angryG[1]).toBe(0); // no headshakes or angry words at the cook before they are impatient
    expect(angryG[3]).toBeGreaterThan(0);
  });

  it('they calm down again when a dish arrives (the refill), and smile at a good one', () => {
    const { log } = scriptCustomer({
      role: 'office', seed: 4, seconds: 80, script: (ctx, t) => {
        ctx.phase = 'wait';
        ctx.patience = t < 60 ? Math.max(0, 1 - t / 60) : 0.75;
        ctx.served = t < 60 ? 0 : 1;
        ctx.quality = 'perfect';
      },
    });
    const before = log.frames.filter((f) => f.t > 55 && f.t < 60);
    const after = log.frames.filter((f) => f.t > 64 && f.t < 66);
    expect(Math.max(...before.map((f) => f.stage))).toBe(3);
    expect(Math.max(...after.map((f) => f.stage))).toBeLessThanOrEqual(1);
    expect(log.gestures.find((g) => g.t > 60 && g.t < 61.2)?.clip).toBe('nod');
    const smileAt = log.frames.find((f) => f.t > 62).smile; // the smile of a good plate (it fades back to their usual face after ~3 s)
    expect(smileAt).toBeGreaterThan(before[before.length - 1].smile + 0.3);
  });
});

describe('neighbours never fidget in sync', () => {
  it('two people at neighbouring spots never start the same fidget within 2 s', () => {
    for (const seed of [31, 32, 33]) {
      const s = simulateShift({ seed, ...BUSY_SHIFT, seconds: 600, gap: [1, 4] });
      const customers = s.people.filter((p) => p.cust);
      let pairs = 0;
      for (const p of customers) {
        for (const g of p.gestures) {
          if (g.why !== 'fidget') continue;
          for (const q of customers) {
            if (q === p || Math.abs(q.spot - p.spot) > 1) continue;
            for (const h of q.gestures) {
              if (h.clip !== g.clip || h.why !== 'fidget') continue;
              pairs++;
              expect(Math.abs(h.t - g.t), `${p.role}@${p.spot} and ${q.role}@${q.spot} both ${g.clip} at ${g.t.toFixed(2)} / ${h.t.toFixed(2)}`).toBeGreaterThanOrEqual(2);
            }
          }
        }
      }
      expect(pairs).toBeGreaterThan(50);
    }
  });
});

describe('served, eating, paying, leaving', () => {
  it('a perfect dish gets a nod and a smile, a broken one a headshake and a frown', () => {
    const { log } = scriptCustomer({ role: 'student', seed: 3 });
    const nod = log.gestures.find((g) => g.t >= 30 && g.t < 31.2);
    expect(nod.clip).toBe('nod');
    const shake = log.gestures.find((g) => g.t >= 38 && g.t < 39.2);
    expect(shake.clip).toBe('headshake');
    const f = (t) => log.frames.find((x) => x.t >= t);
    expect(f(31.5).smile).toBeGreaterThan(0.5);
    expect(f(39.6).frown).toBeGreaterThan(0.4);
  });

  it('eating: bites with the right hand (arm.mode eat, t 0 -> 1 -> 0, n counts), nothing held; a chai is sipped from a glass', () => {
    const { log } = scriptCustomer({ role: 'uncle', seed: 8 });
    const eat = log.frames.filter((f) => f.t > 38.2 && f.t < 42);
    expect(eat.every((f) => f.arm === 'eat' && f.right === null)).toBe(true);
    expect(Math.max(...eat.map((f) => f.armT))).toBeGreaterThan(0.99);
    expect(eat[eat.length - 1].bites).toBeGreaterThanOrEqual(1);
    expect(eat.filter((f) => f.armT > 0.5).some((f) => f.gaze === 'plate' || f.gaze === 'cook' || f.gaze === 'friend' || f.gaze === 'street')).toBe(true);
    // chai only
    const chai = scriptCustomer({
      role: 'uncle', seed: 8, seconds: 26, script: (ctx, t) => {
        ctx.phase = t < 12 ? 'wait' : 'eat';
        ctx.served = t < 12 ? 0 : 1;
        ctx.got = ['irani_chai'];
        ctx.patience = 1;
      },
    });
    const sip = chai.log.frames.filter((f) => f.t > 12.2 && f.t < 22);
    expect(sip.every((f) => f.right === 'glass' && f.arm === 'none')).toBe(true);
    expect(sip.some((f) => f.base === 'drink_idle')).toBe(true);
    expect(sip.some((f) => f.gesture === 'drink')).toBe(true);
  });

  it('paying: the note in the right hand held out over the counter (arm.mode pay), eyes on the cook; the note goes when collected', () => {
    const { log } = scriptCustomer({ role: 'office', seed: 2 });
    const pay = log.frames.filter((f) => f.t > 43 && f.t < 49);
    expect(pay.every((f) => f.right === 'note' && f.arm === 'pay' && f.gaze === 'cook')).toBe(true);
    expect(pay.find((f) => f.t > 43.2).armT).toBeGreaterThan(0.95);
    // impatient with the note out when it is not taken
    expect(pay.some((f) => f.t > 47 && f.base === 'impatient')).toBe(true);
    const after = log.frames.filter((f) => f.t > 49.1 && f.t < 50);
    expect(after.every((f) => f.right !== 'note')).toBe(true);
    expect(after[after.length - 1].armT).toBeLessThan(0.1);
  });

  it('leaving happy: a wave or a nod at the cook BEFORE the first step; angry: a headshake or angry words, then a brisk walk; unpaid: off at once', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { log } = scriptCustomer({ role: 'student', seed });
      const bye = log.gestures.find((g) => g.t >= 49);
      expect(['wave', 'nod']).toContain(bye.clip);
      const firstStep = log.frames.find((f) => f.t > 49 && f.moving);
      expect(firstStep.t).toBeGreaterThan(bye.t + GESTURE_DUR[bye.clip] * 0.8);
      expect(log.frames[log.frames.length - 1].x).not.toBeCloseTo(LAYOUT.spotX(2), 1); // walked off
    }
    const leave = (outcome, seed) =>
      scriptCustomer({
        role: 'autowala', seed, seconds: 30, script: (ctx, t) => {
          ctx.phase = t < 10 ? 'wait' : 'leave';
          ctx.patience = t < 10 ? 0.5 : 0;
          ctx.outcome = t < 10 ? null : outcome;
        },
      }).log;
    for (let seed = 1; seed <= 6; seed++) {
      const a = leave('angry', seed);
      expect(['headshake', 'talk_angry']).toContain(a.gestures.find((g) => g.t >= 10).clip);
      expect(a.bases.some((b) => b.t > 10 && b.base === 'walk_fast')).toBe(true);
      expect(a.frames.find((f) => f.t > 10.5).frown).toBeGreaterThan(0.3);
      const u = leave('unpaid', seed);
      expect(u.gestures.filter((g) => g.t >= 10 && g.clip === 'wave')).toEqual([]);
      const go = u.frames.find((f) => f.t > 10 && f.moving);
      expect(go.t).toBeLessThan(10.7);
      expect(u.bases.some((b) => b.t > 10 && (b.base === 'walk_fast' || b.base === 'run'))).toBe(true);
    }
  });

  it('walking in: from the street onto the spot, glancing at the menu, then (mostly) a greeting to the cook', () => {
    let greeted = 0;
    let menu = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { log } = scriptCustomer({ role: 'family', seed, seconds: 14, script: (ctx) => ((ctx.phase = 'wait'), (ctx.patience = 1)) });
      const walk = log.frames.filter((f) => f.moving);
      expect(walk.length).toBeGreaterThan(100);
      const arrived = log.frames.find((f) => f.mode === 'greet');
      expect(arrived.x).toBe(LAYOUT.spotX(2));
      expect(arrived.z).toBe(LAYOUT.spotZ);
      if (log.gestures.some((g) => g.why === 'greet' && (g.clip === 'nod' || g.clip === 'wave'))) greeted++;
      if (log.frames.some((f) => f.mode === 'greet' && f.gaze === 'menu')) menu++;
    }
    expect(greeted).toBeGreaterThanOrEqual(7); // most nod or wave; a few just get on with it
    expect(menu).toBe(10);
  });
});

describe('speech (the dialogue director through setSpeaking)', () => {
  it('talks while the line lasts (base talk, face.talk up), then goes back to what they were doing', () => {
    const { log } = scriptCustomer({
      role: 'techie', seed: 7, seconds: 40, script: (ctx, t) => {
        ctx.phase = 'wait';
        ctx.patience = 0.9;
        ctx.speaking = t > 20 && t < 23 ? 500 : 0;
      },
    });
    const before = log.frames.find((f) => f.t > 19.9).base;
    const during = log.frames.filter((f) => f.t > 20.5 && f.t < 23);
    expect(during.every((f) => f.base === 'talk' || f.base === 'talk_excited')).toBe(true);
    expect(during[during.length - 1].talk).toBeGreaterThan(0.9);
    const after = log.frames.find((f) => f.t > 24.5);
    expect(after.talk).toBeLessThan(0.1);
    if (!['talk', 'listen'].includes(before)) expect(after.base).toBe(before);
  });
  it('talking while walking moves only the mouth', () => {
    const { log } = scriptCustomer({ role: 'student', seed: 2, seconds: 4, script: (ctx) => ((ctx.phase = 'wait'), (ctx.speaking = 2000)) });
    const walking = log.frames.filter((f) => f.moving && f.t > 1);
    expect(walking.every((f) => f.base === 'walk' || f.base === 'walk_fast' || f.base === 'walk_slow')).toBe(true);
    expect(walking[walking.length - 1].talk).toBeGreaterThan(0.9);
  });
});

describe('the world: rain, cricket, festival, power cut', () => {
  it('rain: umbrella owners put theirs up, the others hurry in and brush the water off', () => {
    let umbrellas = 0;
    let hurried = 0;
    for (let seed = 1; seed <= 16; seed++) {
      const { brain, log } = scriptCustomer({ role: 'uncle', seed, seconds: 25, script: (ctx) => ((ctx.phase = 'wait'), (ctx.patience = 1), (ctx.events.rain = 1)) });
      const standing = log.frames.filter((f) => f.t > 15 && f.mode === 'stand');
      if (standing.every((f) => f.base === 'umbrella' || f.base === 'talk')) {
        umbrellas++;
        expect(standing.every((f) => f.left === 'umbrella')).toBe(true);
      } else {
        hurried++;
        expect(log.bases.some((b) => b.base === 'walk_fast')).toBe(true);
        expect(log.gestures.some((g) => g.clip === 'dust')).toBe(true);
      }
      expect(brain.profile.umbrella).toBeGreaterThan(0);
    }
    expect(umbrellas).toBeGreaterThan(4);
    expect(hurried).toBeGreaterThan(0);
  });

  it('cricket: cheers and claps at the big moments, staggered, and not everybody', () => {
    const s = simulateShift({ seed: 41, seconds: 200, pedestrians: 6, events: { cricket: [20, 200] }, gap: [1, 3], patience: [80, 120] });
    const reacts = [];
    for (const p of s.people) for (const g of p.gestures) if ((g.clip === 'cheer' || g.clip === 'clap') && p.role !== 'cook') reacts.push({ t: g.t, p });
    expect(reacts.length).toBeGreaterThan(20);
    // group by moment (the shared TV moments are MOMENT_SLOT apart)
    const moments = [];
    for (let k = 0; k * MOMENT_SLOT < 200; k++) {
      const m = momentTime(k);
      if (m < 25) continue;
      const near = reacts.filter((r) => r.t >= m && r.t < m + 2.2);
      if (near.length >= 3) moments.push(near.map((r) => r.t).sort((a, b) => a - b));
    }
    expect(moments.length).toBeGreaterThan(3);
    for (const ts of moments) {
      expect(ts[ts.length - 1] - ts[0]).toBeGreaterThan(0.3); // spread out, a wave of reactions
      let same = 0;
      for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] < 0.01) same++;
      expect(same).toBeLessThanOrEqual(1);
    }
  });

  it('cricket: the TV is across the road behind them, so they turn over the shoulder to watch (and back again)', () => {
    let turned = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const brain = createBrain({ role: 'student', seed, traits: { cheer: 1 } });
      const x = LAYOUT.spotX(1);
      const ctx = { phase: 'wait', patience: 1, events: { cricket: 1 }, cook: { x: 0, z: 0 }, self: { x, z: LAYOUT.spotZ, yaw: 0 }, spot: { x, z: LAYOUT.spotZ }, t: 0 };
      let maxTurn = 0;
      for (let n = 1; n <= 60 * 120; n++) {
        ctx.t = n / 60;
        const I = brain.update(1 / 60, ctx);
        if (I.gaze === 'street' && I.gazeZ < -10) maxTurn = Math.max(maxTurn, Math.abs(I.yaw));
        if (n === 60 * 120) expect(Math.abs(I.yaw)).toBeLessThan(1.2);
      }
      if (maxTurn > 0.7) turned++;
    }
    expect(turned).toBeGreaterThanOrEqual(5);
  });

  it('festival: claps here and there, a cheerful student dances once', () => {
    const { log } = scriptCustomer({
      role: 'student', seed: 3, seconds: 160, traits: { dance: 1, cheer: 1 }, script: (ctx) => {
        ctx.phase = 'wait';
        ctx.patience = 1;
        ctx.events.festival = 1;
      },
    });
    const claps = log.gestures.filter((g) => g.clip === 'clap');
    const dances = log.gestures.filter((g) => g.clip === 'dance');
    expect(claps.length).toBeGreaterThanOrEqual(2);
    expect(dances.length).toBe(1);
  });

  it('power cut: eyes up within a second or two, a look around, phone torches out', () => {
    let up = 0;
    let torches = 0;
    let looks = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { log } = scriptCustomer({
        role: 'student', seed, seconds: 30, script: (ctx, t) => {
          ctx.phase = 'wait';
          ctx.patience = 0.9;
          ctx.events.power = t > 15 ? 1 : 0;
        },
      });
      if (log.frames.some((f) => f.t > 15 && f.t < 17.2 && f.gaze === 'up')) up++;
      if (log.frames.some((f) => f.t > 17 && f.right === 'phone')) torches++;
      if (log.frames.some((f) => f.t > 15 && f.t < 20 && f.base === 'look_around')) looks++;
    }
    expect(up).toBeGreaterThanOrEqual(10);
    expect(torches).toBeGreaterThanOrEqual(5);
    expect(looks).toBeGreaterThanOrEqual(6);
  });
});

describe('social', () => {
  it('a family: the parent glances at the child, the child fidgets more and looks up at the parent; they leave together', () => {
    let kidG = 0;
    let parentG = 0;
    let parentLooks = 0;
    let kidLooks = 0;
    for (const seed of [51, 52, 53]) {
      const s = simulateShift({ seed, seconds: 400, families: true, patience: [60, 90], speech: false });
      for (const p of s.people.filter((q) => q.role === 'family' && q.cust.members.length === 2)) {
        const kid = p.cust.members[1];
        const fid = (q) => q.gestures.filter((g) => FIDGET_CLIPS.has(g.clip) || g.clip === 'point').length;
        kidG += fid(kid);
        parentG += fid(p);
      }
    }
    // gaze at each other (sampled frames)
    const s2 = simulateShift({
      seed: 54, seconds: 120, families: true, patience: [90, 120], speech: false, onFrame: (p, I) => {
        if (I.gaze === 'friend' && p.role === 'family') parentLooks++;
        if (I.gaze === 'friend' && p.role === 'family-kid') kidLooks++;
      },
    });
    expect(kidG).toBeGreaterThan(parentG * 1.3);
    expect(parentLooks).toBeGreaterThan(50);
    expect(kidLooks).toBeGreaterThan(50);
    for (const p of s2.people.filter((q) => q.role === 'family-kid' && q.gone)) {
      const parent = p.cust.members[0];
      const kidGo = p.bases.find((b) => b.reason === 'depart' || LOCO.has(b.base) && b.t > p.born + 8);
      const parentGo = parent.bases.find((b) => (b.reason === 'depart' || LOCO.has(b.base)) && b.t > parent.born + 8);
      if (kidGo && parentGo) expect(kidGo.t).toBeGreaterThanOrEqual(parentGo.t - 0.2);
    }
  });

  it('neighbours chat: one talks while the other listens, they look at each other, sometimes laugh', () => {
    // two sociable uncles side by side, waiting a long time
    const mk = (seed, spot) => {
      const brain = createBrain({ role: 'uncle', seed, traits: { social: 1, phone: 0, paper: 0 } });
      const ctx = { phase: 'wait', patience: 0.9, events: {}, companions: [], neighbours: [], cook: { x: 0, z: 0 }, self: { x: LAYOUT.spotX(spot), z: LAYOUT.spotZ, yaw: 0 }, spot: { x: LAYOUT.spotX(spot), z: LAYOUT.spotZ }, t: 0 };
      return { brain, ctx };
    };
    const a = mk(61, 2);
    const b = mk(62, 3);
    a.ctx.neighbours.push(b.brain);
    b.ctx.neighbours.push(a.brain);
    let talkA = 0;
    let both = 0;
    let lookEach = 0;
    let laughs = 0;
    let lastL = [0, 0];
    const dt = 1 / 50;
    for (let n = 1; n <= 300 * 50; n++) {
      a.ctx.t = b.ctx.t = n * dt;
      const ia = a.brain.update(dt, a.ctx);
      const ib = b.brain.update(dt, b.ctx);
      if (ia.base === 'talk' && ia.reason === 'chat') {
        talkA++;
        if (ib.base === 'listen') both++;
        if (ia.gaze === 'friend' && ib.gaze === 'friend') lookEach++;
      }
      for (const [k, i] of [[0, ia], [1, ib]]) {
        if (i.gestureId !== lastL[k] && i.gesture === 'laugh') laughs++;
        lastL[k] = i.gestureId;
      }
    }
    expect(talkA).toBeGreaterThan(500);
    expect(both / talkA).toBeGreaterThan(0.95);
    expect(lookEach / talkA).toBeGreaterThan(0.9);
    expect(laughs).toBeGreaterThan(0);
  });
});

describe('the other roles', () => {
  it('the GHMC inspector: clipboard always, reads and writes, looks the stall over, nods or shakes his head at the verdict', () => {
    for (const [seed, verdict] of [[1, 'pass'], [2, 'fail']]) {
      const brain = createBrain({ role: 'inspector', seed });
      const ctx = { phase: 'wait', events: {}, cook: { x: 0, z: 0 }, self: { x: 6.8, z: -4.95, yaw: -1 }, spot: { x: 3.8, z: -2.15 }, exit: { x: 7.3, z: -5.5 }, t: 0, verdict: null };
      const bases = new Set();
      const gaze = new Set();
      const gestures = [];
      let lg = 0;
      for (let n = 1; n <= 60 * 60; n++) {
        const t = n / 60;
        ctx.t = t;
        ctx.verdict = t > 30 ? verdict : null;
        ctx.phase = t > 40 ? 'leave' : 'wait';
        const I = brain.update(1 / 60, ctx);
        expect(I.props.left).toBe('clipboard');
        if (!LOCO.has(I.base)) bases.add(I.base);
        if (I.mode === 'stand') gaze.add(I.gaze);
        if (I.gestureId !== lg) gestures.push({ t, clip: I.gesture, why: I.gestureWhy });
        lg = I.gestureId;
      }
      expect(bases.has('documents_check')).toBe(true);
      expect(bases.has('documents_note')).toBe(true);
      expect(gaze.has('stall')).toBe(true);
      const v = gestures.find((g) => g.t > 30 && g.why === 'react');
      expect(v.clip).toBe(verdict === 'pass' ? 'nod' : 'headshake');
      expect(v.t).toBeLessThan(31);
    }
  });

  it('the delivery rider: in fast, the bag, the phone while he waits, a wave', () => {
    let busy = 0;
    let waitingN = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { log } = scriptCustomer({ role: 'rider', seed, seconds: 40, script: (ctx, t) => ((ctx.phase = t < 30 ? 'wait' : 'leave'), (ctx.patience = 0.8), (ctx.outcome = t < 30 ? null : 'paid'), (ctx.parcel = true)) });
      expect(log.bases.find((b) => LOCO.has(b.base) && !b.base.startsWith('turn')).base).toBe('walk_fast');
      expect(log.frames.every((f) => f.left === 'bag')).toBe(true);
      const waiting = log.frames.filter((f) => f.mode === 'stand');
      waitingN += waiting.length;
      busy += waiting.filter((f) => f.base === 'phone_text' || f.base === 'bag').length;
      expect(log.gestures.some((g) => g.clip === 'wave')).toBe(true);
    }
    expect(busy / waitingN).toBeGreaterThan(0.5); // mostly on his phone (the next order) or holding the bag
  });

  it("another player's cook: work_table at the stations, work_mid to serve, crouch at the gas, walks by speed, cheers on a combo", () => {
    const brain = createBrain({ role: 'cook', seed: 4 });
    const ctx = { phase: 'idle', work: null, speed: 0, cheer: 0, events: {}, self: { x: 0, z: 0.2, yaw: Math.PI }, t: 0 };
    const at = (phase, work, speed, secs) => {
      ctx.phase = phase;
      ctx.work = work;
      ctx.speed = speed;
      let I;
      for (let n = 0; n < secs * 60; n++) {
        ctx.t += 1 / 60;
        I = brain.update(1 / 60, ctx);
      }
      return I;
    };
    expect(at('work', 'tawa', 0, 1).base).toBe('work_table');
    expect(at('work', 'serve', 0, 1).base).toBe('work_mid');
    expect(at('work', 'gas', 0, 1).base).toBe('crouch');
    expect(at('walk', null, 1.2, 0.5).base).toBe('walk');
    expect(at('walk', null, 5.5, 0.5).base).toBe('run');
    expect(at('walk', null, 5.5, 0.5).speed).toBe(5.5);
    const idle = at('idle', null, 0, 2);
    expect(['idle', 'idle2', 'wait', 'look_around', 'thoughtful', 'phone_text', 'bag', 'phone_talk']).toContain(idle.base);
    ctx.cheer = 1;
    at('idle', null, 0, 0.1);
    ctx.cheer = 2;
    const I = at('idle', null, 0, 0.5);
    expect(I.gesture).toBe('cheer');
  });
});

describe('the decision rate knob and helpers', () => {
  it('the decision rate (brainHz) only changes reaction latency, not behaviour: the same mix at 10 and 30 Hz', () => {
    const mix = (hz) => {
      const time = new Map();
      let gestures = 0;
      for (const seed of [71, 72, 73, 74]) {
        const s = simulateShift({ seed, seconds: 600, hz, dt: 1 / 60, pedestrians: 3, events: { cricket: [100, 250], rain: [300, 420] } });
        for (const p of s.people) {
          for (let i = 0; i < p.bases.length; i++) {
            const b = p.bases[i];
            const end = i + 1 < p.bases.length ? p.bases[i + 1].t : s.t;
            if (LOCO.has(b.base)) continue;
            time.set(b.base, (time.get(b.base) || 0) + (end - b.t));
          }
          gestures += p.gestures.length;
        }
      }
      let tot = 0;
      for (const v of time.values()) tot += v;
      const share = {};
      for (const [k, v] of time) share[k] = v / tot;
      return { share, gestures };
    };
    const a = mix(10);
    const b = mix(30);
    let tv = 0;
    for (const k of new Set([...Object.keys(a.share), ...Object.keys(b.share)])) tv += Math.abs((a.share[k] || 0) - (b.share[k] || 0));
    expect(tv / 2).toBeLessThan(0.08); // total variation distance between the two pose mixes
    expect(Math.abs(a.gestures - b.gestures) / b.gestures).toBeLessThan(0.12);
  }, 60000);

  it('a far person updated at 2 Hz (dt 0.5) keeps real time: arrives when a 60 fps one does', () => {
    const arrive = (dt) => {
      const brain = createBrain({ role: 'office', seed: 5 });
      const st = arrivalStart(1);
      const ctx = { phase: 'wait', patience: 1, events: {}, cook: { x: 0, z: 0 }, self: { x: st.x, z: st.z, yaw: 0.5 }, spot: { x: LAYOUT.spotX(1), z: LAYOUT.spotZ }, t: 0 };
      for (let n = 1; n <= 20 / dt; n++) {
        ctx.t = n * dt;
        if (brain.update(dt, ctx).arrived) return n * dt;
      }
      return Infinity;
    };
    expect(Math.abs(arrive(0.5) - arrive(1 / 60))).toBeLessThanOrEqual(0.5);
  });

  it('setHz and setClipDurations', () => {
    const b = createBrain({ role: 'student', seed: 1 });
    expect(b.hz).toBeCloseTo(20, 9);
    b.setHz(10);
    expect(b.hz).toBeCloseTo(10, 9);
    b.setHz(1000);
    expect(b.hz).toBeCloseTo(60, 9);
    const nod = GESTURE_DUR.nod;
    setClipDurations({ nod: { dur: 1.7 }, wave: { dur: 'x' }, cough: { dur: 99 } });
    expect(GESTURE_DUR.nod).toBe(1.7);
    expect(GESTURE_DUR.cough).toBe(1.6);
    GESTURE_DUR.nod = nod;
  });

  it('the cricket moments are shared by everybody and come in about 30% of the slots', () => {
    let n = 0;
    for (let k = 0; k < 2000; k++) {
      const m = momentTime(k);
      if (m >= 0) {
        n++;
        expect(m).toBeGreaterThanOrEqual(k * MOMENT_SLOT);
        expect(m).toBeLessThan((k + 1) * MOMENT_SLOT);
      }
      expect(momentTime(k)).toBe(m);
    }
    expect(n / 2000).toBeGreaterThan(0.25);
    expect(n / 2000).toBeLessThan(0.35);
  });
});
