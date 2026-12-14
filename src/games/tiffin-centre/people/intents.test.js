import { describe, expect, it } from 'vitest';
import { createBasicBrain, patienceBand } from './intents.js';

const ctx = (o = {}) => ({ phase: 'wait', mood: 'waiting', patience: 1, served: 0, quality: 'good', speaking: false, events: { rain: 0, power: 0, cricket: 0, festival: 0 }, t: 0, ...o });

describe('stand-in brain (brain contract interface)', () => {
  it('returns the same intent object every call', () => {
    const b = createBasicBrain({ role: 'office', seed: 1 });
    const a = b.update(0.016, ctx());
    expect(b.update(0.016, ctx())).toBe(a);
  });
  it('escalates the base clip with falling patience, with hysteresis', () => {
    expect(patienceBand(0.9)).toBe(0);
    expect(patienceBand(0.5)).toBe(1);
    expect(patienceBand(0.3)).toBe(2);
    expect(patienceBand(0.1)).toBe(3);
    expect(patienceBand(0.64, 1)).toBe(1); // just above the edge: stays bored
    expect(patienceBand(0.7, 1)).toBe(0);
    const b = createBasicBrain({ role: 'uncle', kind: 'uncle', seed: 2 });
    expect(b.update(0.016, ctx({ patience: 0.9 })).base).toBe('idle');
    expect(b.update(0.016, ctx({ patience: 0.3 })).base).toBe('impatient');
    expect(b.update(0.016, ctx({ patience: 0.05 })).base).toBe('angry_idle');
    expect(b.intent.face.brow).toBe(1);
  });
  it('greets the cook on arrival, nods when served, waves when leaving happy, shakes the head when angry', () => {
    const b = createBasicBrain({ role: 'office', seed: 3 });
    b.update(0.016, ctx({ phase: 'arrive' }));
    const g0 = b.intent.gestureId;
    b.update(0.016, ctx({ phase: 'wait' }));
    expect(b.intent.gestureId).toBe(g0 + 1);
    expect(['nod', 'wave']).toContain(b.intent.gesture);
    b.update(0.016, ctx({ phase: 'wait', served: 1, quality: 'perfect' }));
    expect(b.intent.gesture).toBe('nod');
    expect(b.intent.face.smile).toBe(1);
    b.update(0.016, ctx({ phase: 'leave', leave: 'happy' }));
    expect(b.intent.gesture).toBe('wave');
    const c = createBasicBrain({ role: 'office', seed: 4 });
    c.update(0.016, ctx({ phase: 'leave', leave: 'angry' }));
    expect(c.intent.gesture).toBe('headshake');
    expect(c.intent.base).toBe('walk');
  });
  it('a gesture is a one-frame event (null on the next call), its id changes per new gesture', () => {
    const b = createBasicBrain({ role: 'office', seed: 5 });
    b.update(0.016, ctx({ phase: 'leave', leave: 'happy' }));
    const id = b.intent.gestureId;
    b.update(0.016, ctx({ phase: 'leave', leave: 'happy' }));
    expect(b.intent.gesture).toBeNull();
    expect(b.intent.gestureId).toBe(id);
  });
  it('holds the note when paying, eats looking at the plate, carries the role props', () => {
    const b = createBasicBrain({ role: 'office', seed: 6 });
    expect(b.update(0.016, ctx({ phase: 'pay' })).props.right).toBe('note');
    expect(b.update(0.016, ctx({ phase: 'eat' })).gaze).toBe('plate');
    const r = createBasicBrain({ role: 'delivery', kind: 'delivery', seed: 1 });
    const it = r.update(0.016, ctx({ phase: 'idle' }));
    expect(it.props.left).toBe('delivery-bag');
    const ins = createBasicBrain({ role: 'inspector', seed: 1 });
    expect(ins.update(0.016, ctx({ phase: 'idle' })).props.left).toBe('clipboard');
    expect(ins.update(0.016, ctx({ phase: 'idle', verdict: 'fail' })).gesture).toBe('headshake');
  });
  it('two customers never fidget in step (own random clocks)', () => {
    const a = createBasicBrain({ role: 'office', seed: 10 });
    const b = createBasicBrain({ role: 'office', seed: 11 });
    const ga = [];
    const gb = [];
    for (let i = 0; i < 60 * 40; i++) {
      if (a.update(1 / 60, ctx()).gesture) ga.push(i);
      if (b.update(1 / 60, ctx()).gesture) gb.push(i);
    }
    expect(ga.length).toBeGreaterThan(1);
    expect(ga.filter((f) => gb.includes(f)).length).toBe(0);
  });
  it('an umbrella in the rain while walking', () => {
    const b = createBasicBrain({ role: 'student', kind: 'student', seed: 1 });
    expect(b.update(0.016, ctx({ phase: 'arrive', events: { rain: 1 } })).props.right).toBe('umbrella');
  });
});
