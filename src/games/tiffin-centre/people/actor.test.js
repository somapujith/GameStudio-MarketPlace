// The customer actor and the cook on the synthetic rig: the old customer / avatar API, the ring, the note, props, the family's child.
import { describe, expect, it } from 'vitest';
import { Group, Vector3 } from 'three';
import { makeLib } from './rig.fixture.js';
import { createActor } from './actor.js';
import { createCook } from './cook.js';
import { createBasicBrain } from './intents.js';

const run = (a, sec, dt = 1 / 60) => {
  for (let t = 0; t < sec - 1e-9; t += dt) a.update(dt, t);
};
const ringOf = (a) => a.group.getObjectByName('patience-ring');
const heldName = (p, side) => {
  const g = p.grip(side);
  return g && g.children[0] ? g.children[0].name : null;
};

describe('customer actor (real people)', () => {
  it('keeps the old customer API and the group name the perf probes look for', () => {
    const { lib } = makeLib();
    const a = createActor(lib, { kind: 'office', seed: 3 });
    for (const k of ['setMood', 'setPatience', 'setExpression', 'setSpeaking', 'lookAt', 'update', 'dispose']) expect(typeof a[k]).toBe('function');
    expect(a.group.name).toBe('customer-office');
    expect(a.real).toBe(true);
    expect(a.group.userData.height).toBeGreaterThan(1.5);
    expect(a.triangles).toBeGreaterThan(0);
  });
  it('a family brings its child (a second, shorter person)', () => {
    const { lib } = makeLib();
    const a = createActor(lib, { kind: 'family', seed: 1 });
    expect(a.people.length).toBe(2);
    expect(a.people[1].avatar.age).toBe('child');
  });
  it('shows the patience ring while waiting and paying, not while eating or walking', () => {
    const { lib } = makeLib();
    const a = createActor(lib, { kind: 'office', seed: 2 });
    a.setMood('waiting');
    a.setPhase('wait');
    a.setPatience(0.4);
    run(a, 0.1);
    expect(ringOf(a).visible).toBe(true);
    expect(ringOf(a).material.uniforms.uFill.value).toBeCloseTo(0.4, 6);
    a.setMood('eating');
    a.setPhase('eat');
    run(a, 0.1);
    expect(ringOf(a).visible).toBe(false);
    a.setPhase('arrive');
    run(a, 0.1);
    expect(ringOf(a).visible).toBe(false);
  });
  it('paying: the note in the right hand, the hand reaching over the counter', () => {
    const { lib } = makeLib();
    const a = createActor(lib, { kind: 'office', seed: 4 });
    const g = new Group();
    g.add(a.group);
    const pay = new Vector3(-0.15, 1.25, 0.4); // (within the synthetic arm's 0.54 m reach)
    a.setMood('paying');
    a.setPhase('pay');
    a.setPoints({ pay });
    run(a, 1.5);
    const p = a.people[0];
    expect(heldName(p, 'right')).toBe('prop-note');
    g.updateMatrixWorld(true);
    expect(p.bone('Bip01_R_Hand').getWorldPosition(new Vector3()).distanceTo(pay)).toBeLessThan(0.08);
  });
  it('eating: the right hand travels between the plate and the mouth', () => {
    const { lib } = makeLib();
    const a = createActor(lib, { kind: 'office', seed: 5 });
    const g = new Group();
    g.add(a.group);
    const plate = new Vector3(-0.12, 1.05, 0.3);
    a.setMood('eating');
    a.setPhase('eat');
    a.setPoints({ plate });
    const hand = a.people[0].bone('Bip01_R_Hand');
    let nearPlate = 9;
    let maxY = -9;
    for (let i = 0; i < 60 * 8; i++) {
      a.update(1 / 60, i / 60);
      g.updateMatrixWorld(true);
      const h = hand.getWorldPosition(new Vector3());
      nearPlate = Math.min(nearPlate, h.distanceTo(plate));
      maxY = Math.max(maxY, h.y);
    }
    expect(nearPlate).toBeLessThan(0.1);
    expect(maxY).toBeGreaterThan(1.45); // up at the mouth
  });
  it('a parcel is carried in the left hand; the brain\'s props win the right hand', () => {
    const { lib } = makeLib();
    const a = createActor(lib, { kind: 'office', seed: 6 });
    a.carry('left', 'bag');
    a.setPhase('wait');
    run(a, 0.1);
    expect(heldName(a.people[0], 'left')).toBe('prop-bag');
  });
  it('the rider and the inspector carry their things; no ring for them when asked', () => {
    const { lib } = makeLib();
    const r = createActor(lib, { kind: 'delivery', role: 'delivery', seed: 1, ring: false });
    r.setPhase('idle');
    run(r, 0.1);
    expect(r.group.name).toBe('official-delivery');
    expect(heldName(r.people[0], 'left')).toBe('prop-delivery-bag');
    expect(ringOf(r)).toBeUndefined();
    const i = createActor(lib, { kind: 'inspector', role: 'inspector', seed: 1, ring: false });
    i.setPhase('idle');
    run(i, 0.1);
    expect(heldName(i.people[0], 'left')).toBe('prop-clipboard');
  });
  it('runs any brain with the contract interface', () => {
    const { lib } = makeLib();
    const calls = [];
    const brain = (o) => {
      const b = createBasicBrain(o);
      return { update: (dt, ctx) => (calls.push(ctx.phase), b.update(dt, ctx)) };
    };
    const a = createActor(lib, { kind: 'office', seed: 7, brain });
    a.setPhase('pay');
    run(a, 0.05);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((p) => p === 'pay')).toBe(true);
  });
  it('disposes everything', () => {
    const { lib } = makeLib();
    const a = createActor(lib, { kind: 'family', seed: 8 });
    const g = new Group();
    g.add(a.group);
    run(a, 0.1);
    a.dispose();
    expect(a.group.parent).toBeNull();
  });
});

describe('real cook (phase B)', () => {
  it('has the avatar API, an apron in the player colour, the tool of the work pose in the hand', () => {
    const { lib } = makeLib();
    const c = createCook(lib, { color: '#12908e', name: 'Ravi' });
    for (const k of ['setPose', 'setHands', 'setFacing', 'setLane', 'setExpression', 'lookAt', 'update', 'dispose']) expect(typeof c[k]).toBe('function');
    let apron = null;
    c.group.traverse((o) => {
      if (o.isMesh && o.material?.color?.getHexString?.() === '12908e') apron = o;
    });
    expect(apron).not.toBeNull();
    c.setPose('work-tawa');
    run(c, 0.2);
    expect(c.person.grip('right').children.length).toBe(1);
    c.setPose('idle');
    run(c, 0.2);
    expect(c.person.grip('right').children.length).toBe(0);
    c.setPose('walk');
    run(c, 0.5);
    expect(c.person.state.playing).toBe('walk');
    c.dispose();
    expect(c.group.parent).toBeNull();
  });

  it('dispose frees the name tag texture with its material (one canvas texture per cook)', () => {
    const { lib } = makeLib();
    const c = createCook(lib, { color: '#12908e', name: 'Ravi' });
    let tag = null;
    c.group.traverse((o) => {
      if (o.isSprite) tag = o;
    });
    expect(tag?.material.map).toBeTruthy();
    const freed = { map: 0, mat: 0 };
    tag.material.map.addEventListener('dispose', () => freed.map++);
    tag.material.addEventListener('dispose', () => freed.mat++);
    c.dispose();
    expect(freed).toEqual({ map: 1, mat: 1 });
    c.dispose(); // twice: nothing more
    expect(freed).toEqual({ map: 1, mat: 1 });
  });
});
