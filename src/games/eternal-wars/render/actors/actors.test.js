import { describe, expect, it } from 'vitest';
import { B, NB, makeLayout } from './rig.js';
import { DESIGNS, KINDS, designKindFor } from './designs.js';
import { DUR, PL, R_S, R_Y, R_YAW, addLayers, blendPose, clipDur, clipOf, clipPose, compilePose, createChain, familyOf, runPhaseRate, sampleTrack, spring, updateChain } from './pose.js';
import { ENEMY } from '../../sim/tuning.js';
import { chooseClip, CLIP_NAMES } from './clips.js';
import { npcsForChamber, sharedFor } from './shared.js';
import { shellLevel } from './shells.js';
import { WEAPONS, rackState } from './rack.js';

describe('the weapon rack', () => {
  it('shows all six weapons; without forge data only the Khadga is unlocked and equipped', () => {
    const s = rackState(null);
    expect(s.map((w) => w.id)).toEqual(WEAPONS);
    expect(s.filter((w) => w.unlocked).map((w) => w.id)).toEqual(['khadga']);
    expect(s.find((w) => w.equipped).id).toBe('khadga');
    const t = rackState({ weapons: [{ id: 'gada', unlocked: true, equipped: true }, { id: 'khadga', unlocked: true, equipped: false }] });
    expect(t.find((w) => w.equipped).id).toBe('gada');
    expect(t.filter((w) => w.unlocked).length).toBe(2);
  });
});

describe('rig layout', () => {
  it('accumulates joints from the offsets, and re-parents the cloth chain', () => {
    const l = makeLayout();
    expect(l.joint[B.hips * 3 + 1]).toBeCloseTo(0.98);
    expect(l.joint[B.chest * 3 + 1]).toBeCloseTo(1.32);
    expect(l.joint[B.uArmL * 3]).toBeCloseTo(0.25); // the left arm is on +x
    const w = makeLayout({ tail0: ['hips', 0, 0, -0.14] });
    expect(w.parent[B.tail0]).toBe(B.hips);
    expect(w.joint[B.tail1 * 3 + 1]).toBeCloseTo(0.98 - 0.32);
  });
});

describe('designs', () => {
  it('every kind builds one skinned geometry with colours and bone weights, small enough for an integrated GPU', () => {
    for (const kind of KINDS) {
      const d = DESIGNS[kind]();
      const g = d.geo.all;
      expect(g.attributes.skinIndex.count).toBe(g.attributes.position.count);
      expect(g.attributes.color.count).toBe(g.attributes.position.count);
      expect(g.index.count / 3).toBeLessThan(9000);
      const si = g.attributes.skinIndex.array;
      for (let i = 0; i < si.length; i++) expect(si[i]).toBeLessThan(NB);
      expect(d.geo.slots.length).toBeGreaterThan(1);
      expect(d.geo.slots.length).toBeLessThan(13);
    }
  });
  it('unknown kinds borrow a stand-in', () => {
    expect(designKindFor('player')).toBe('prince');
    expect(designKindFor('naga')).toBe('spear');
    expect(designKindFor('brute')).toBe('brute');
  });
});

describe('poses', () => {
  it('compiles sparse descriptions and aims the weapon with _blade', () => {
    const p = compilePose({ uArmR: [-0.5, 0, 0], fArmR: [-0.7, 0, 0], _blade: 0.3, _y: -0.1 });
    expect(p.length).toBe(PL);
    expect(p[R_S]).toBe(1);
    expect(p[R_Y]).toBeCloseTo(-0.1);
    expect(p[B.handR * 3] + p[B.uArmR * 3] + p[B.fArmR * 3]).toBeCloseTo(0.3);
  });
  it('samples tracks with clamping at both ends', () => {
    const a = compilePose({ _y: 0 });
    const b = compilePose({ _y: 1 });
    const out = new Float32Array(PL);
    expect(sampleTrack(out, [[0, a], [1, b, (t) => t]], 0.25)[R_Y]).toBeCloseTo(0.25);
    expect(sampleTrack(out, [[0, a], [1, b]], -1)[R_Y]).toBe(0);
    expect(sampleTrack(out, [[0, a], [1, b]], 2)[R_Y]).toBe(1);
    expect(blendPose(out, a, b, 0.5)[R_Y]).toBeCloseTo(0.5);
  });
  it('picks the clip from the sim fields', () => {
    expect(clipOf({ action: 'strike', combo: 3 })).toBe('strike3');
    expect(clipOf({ action: 'strike', combo: 5 })).toBe('strike5'); // the katar's five-jab chain
    expect(clipOf({ action: 'strike', combo: 9 })).toBe('strike5');
    expect(clipOf({ action: 'move', speed: 2 })).toBe('run');
    expect(clipOf({ action: 'idle', speed: 3 })).toBe('run');
    expect(clipOf({ action: 'idle', speed: 0 })).toBe('idle');
    expect(clipOf({ action: 'idle', talking: true })).toBe('talk');
    expect(clipOf({ action: 'windup' })).toBe('windup');
    expect(clipOf({ action: 'attack', alive: false })).toBe('dead');
    expect(clipOf({ action: 'idle', rising: true })).toBe('rise');
    expect(clipOf({ action: 'idle', spawning: true })).toBe('spawn');
    expect(clipOf({ action: 'special', releasing: true })).toBe('release');
  });
  it('the three strikes are distinct arcs and the third is heavy (lower and longer)', () => {
    const out = new Float32Array(PL);
    const hit = (c) => Float32Array.from(clipPose(out, 'hero', c, DUR[c] * 0.55));
    const s1 = hit('strike1');
    const s2 = hit('strike2');
    const s3 = hit('strike3');
    // strike 1 sweeps right-to-left (the arm ends yawed left), strike 2 the other way
    expect(s1[B.uArmR * 3 + 1]).toBeGreaterThan(0.3);
    expect(s2[B.uArmR * 3 + 1]).toBeLessThan(-0.3);
    expect(s3[R_Y]).toBeLessThan(s1[R_Y]);
    expect(DUR.strike3).toBeGreaterThan(DUR.strike1);
  });
  it('wind-ups follow the telegraph fill', () => {
    const out = new Float32Array(PL);
    const a = Float32Array.from(clipPose(out, 'brute', 'windup', 0, { telegraphT: 0 }));
    const b = Float32Array.from(clipPose(out, 'brute', 'windup', 0, { telegraphT: 1 }));
    expect(b[B.uArmR * 3]).toBeLessThan(a[B.uArmR * 3] - 1); // the mace goes up overhead
  });
  it('the dancer whirls one whole turn out of her lunge, so the spin ends where it started', () => {
    const out = new Float32Array(PL);
    const d = clipDur('dancer', 'recover');
    const mid = clipPose(out, 'dancer', 'recover', d * 0.3)[R_YAW];
    expect(mid).toBeGreaterThan(1);
    const end = clipPose(out, 'dancer', 'recover', d)[R_YAW];
    expect(end).toBeCloseTo(Math.PI * 2, 3);
  });
  it('the enemies time their clips with the sim, and strike in beats: snap, overshoot, settle', () => {
    for (const f of ['spear', 'brute', 'dancer']) {
      expect(clipDur(f, 'windup')).toBe(ENEMY[f].windup);
      expect(clipDur(f, 'attack')).toBe(ENEMY[f].attackT);
      expect(clipDur(f, 'recover')).toBe(ENEMY[f].recover);
      const out = new Float32Array(PL);
      // the attack's end is the recover's start (no pop between the two clips)
      const end = Float32Array.from(clipPose(out, f, 'attack', clipDur(f, 'attack')));
      const start = Float32Array.from(clipPose(out, f, 'recover', 0));
      for (let i = 0; i < PL; i++) if (i !== R_YAW) expect(Math.abs(end[i] - start[i])).toBeLessThan(1e-4);
      // the held windup trembles in its last beat, and the attack starts from the windup's extreme
      const w = Float32Array.from(clipPose(out, f, 'windup', 0, { telegraphT: 0.86 }));
      const a0 = Float32Array.from(clipPose(out, f, 'attack', 0));
      expect(Math.abs(w[B.uArmR * 3] - a0[B.uArmR * 3])).toBeLessThan(0.05);
    }
  });
  it('the special charges with the charge and every family has a stand pose', () => {
    const out = new Float32Array(PL);
    const lo = clipPose(out, 'hero', 'special', 0, { charge: 0 })[R_Y];
    const hi = clipPose(out, 'hero', 'special', 0, { charge: 1 })[R_Y];
    expect(hi).toBeLessThan(lo);
    for (const k of KINDS) expect(clipPose(out, familyOf(k), 'idle', 0).length).toBe(PL);
  });
  it('layers the run cycle with opposite legs and keeps feet planted to speed', () => {
    const out = compilePose({});
    addLayers(out, 'hero', 'run', { phase: 0, amount: 1 }); // the left foot's contact: left leg forward, right leg back
    expect(out[B.thighL * 3]).toBeLessThan(0);
    expect(out[B.thighR * 3]).toBeGreaterThan(0);
    expect(runPhaseRate(6.5, 1, 'hero')).toBeCloseTo((6.5 / 2.6) * Math.PI * 2); // the sprint's 2.6 m stride
    expect(runPhaseRate(6.8)).toBeCloseTo((6.8 / 1.7) * Math.PI * 2);
  });
});

describe('springs and the cloth chain', () => {
  it('a critically damped spring settles on its target without overshooting', () => {
    const s = { x: 0, v: 0 };
    let max = 0;
    for (let i = 0; i < 240; i++) max = Math.max(max, spring(s, 1, 10, 1 / 60));
    expect(s.x).toBeCloseTo(1, 3);
    expect(max).toBeLessThan(1.0001);
  });
  it('running forward swings the sash back, the tip lagging behind the root', () => {
    const ch = createChain();
    for (let i = 0; i < 4; i++) updateChain(ch, 0, 7, 0, 1 / 60, i / 60);
    const early = [ch.p[0].x, ch.p[2].x];
    expect(early[0]).toBeGreaterThan(early[1]);
    for (let i = 0; i < 180; i++) updateChain(ch, 0, 7, 0, 1 / 60, i / 60);
    expect(ch.p[2].x).toBeGreaterThan(0.6);
    const still = createChain();
    for (let i = 0; i < 180; i++) updateChain(still, 0, 0, 0, 1 / 60, i / 60);
    expect(still.p[2].x).toBeLessThan(0.3);
  });
});

describe('model clips (the 3D swap)', () => {
  it('chooses by sim state with fallbacks to idle', () => {
    const full = new Set(CLIP_NAMES);
    expect(chooseClip('strike2', full)).toBe('strike2');
    expect(chooseClip('dead', full)).toBe('death');
    expect(chooseClip('windup', full)).toBe('special');
    expect(chooseClip('attack', full)).toBe('strike1');
    expect(chooseClip('stagger', full)).toBe('hurt');
    expect(chooseClip('spawn', full)).toBe('rise');
    const few = new Set(['idle', 'run', 'strike1']);
    expect(chooseClip('strike3', few)).toBe('strike1');
    expect(chooseClip('cast', few)).toBe('strike1');
    expect(chooseClip('talk', few)).toBe('idle');
    expect(chooseClip('somethingNew', few)).toBe('idle');
    expect(chooseClip('idle', ['Armature|Take'])).toBe('Armature|Take');
    expect(chooseClip('idle', new Set())).toBe(null);
  });
});

describe('npcs and shared state', () => {
  it('puts Yama on the throne, Chitragupta behind the desk and Vishasura on his station', () => {
    const ch = { stations: [{ id: 'pool', x: 0, z: 6 }, { id: 'throne', x: 0, z: -8 }, { id: 'desk', x: 6, z: -4 }, { id: 'vishasura', x: -3, z: 2, fx: 1, fz: 0 }] };
    const n = npcsForChamber(ch);
    expect(n.map((x) => x.kind)).toEqual(['yama', 'chitragupta', 'vishasura']);
    expect(n[0]).toMatchObject({ id: 'npc:yama', x: 0, z: -8 });
    expect(n[1].z).toBeLessThan(-4);
    expect(n[2]).toMatchObject({ fx: 1, fz: 0 });
    expect(npcsForChamber({ npcs: [{ kind: 'vishasura', x: 1, z: 2 }] })[0].id).toBe('npc:vishasura');
    expect(npcsForChamber(null)).toEqual([]);
  });
  it('keeps one shared state per context', () => {
    const ctx = {};
    expect(sharedFor(ctx)).toBe(sharedFor(ctx));
    expect(sharedFor({})).not.toBe(sharedFor(ctx));
  });
  it('quantises flash intensity into shared shell levels', () => {
    expect(shellLevel(0)).toBe(-1);
    expect(shellLevel(1)).toBe(0);
    expect(shellLevel(0.3)).toBe(2);
    expect(shellLevel(5)).toBe(0);
  });
});
