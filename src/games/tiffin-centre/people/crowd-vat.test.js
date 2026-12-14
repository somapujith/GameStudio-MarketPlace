import { describe, expect, it } from 'vitest';
import { cycleRate, framePair, framesFor, frameTime, layoutBytes, octPack, octUnpack, pickGait, planLayout, VAT_SHIFT, VAT_WIDTH, VAT_PARS } from './crowd-vat.js';

describe('octahedral normals in one float32', () => {
  it('round-trips any unit vector within 0.1 degree and packs to an exact float32 integer', () => {
    let worst = 0;
    const out = [0, 0, 0];
    for (let i = 0; i < 2000; i++) {
      // a spread of directions, both hemispheres, the poles and the seams included
      const th = Math.acos(1 - (2 * (i + 0.5)) / 2000);
      const ph = i * 2.399963;
      const n = [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)];
      const p = octPack(n[0], n[1], n[2]);
      expect(Number.isInteger(p)).toBe(true);
      expect(p).toBeLessThan(2 ** 24);
      expect(Math.fround(p)).toBe(p);
      octUnpack(p, out);
      const dot = n[0] * out[0] + n[1] * out[1] + n[2] * out[2];
      worst = Math.max(worst, Math.acos(Math.min(1, dot)));
    }
    for (const n of [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]) {
      octUnpack(octPack(...n), out);
      expect(out[0]).toBeCloseTo(n[0], 3);
      expect(out[1]).toBeCloseTo(n[1], 3);
      expect(out[2]).toBeCloseTo(n[2], 3);
    }
    expect((worst * 180) / Math.PI).toBeLessThan(0.1);
  });

  it('survives a zero vector (a degenerate normal) with a valid unit vector', () => {
    const v = octUnpack(octPack(0, 0, 0));
    expect(Math.hypot(...v)).toBeCloseTo(1, 5);
  });
});

describe('frame layout', () => {
  it('stacks every avatar block after the last, clip runs inside a block', () => {
    const L = planLayout([
      { id: 'a', V: 1000, clips: [{ name: 'walk', frames: 24, dur: 1.2, speed: 1.3 }, { name: 'idle', frames: 30, dur: 5 }] },
      { id: 'b', V: 700, clips: [{ name: 'walk', frames: 20, dur: 1.1, speed: 1.25 }] },
    ]);
    expect(L.avatars[0].base).toBe(0);
    expect(L.avatars[0].clips.walk).toMatchObject({ start: 0, frames: 24, speed: 1.3, loop: true });
    expect(L.avatars[0].clips.idle).toMatchObject({ start: 24, frames: 30, speed: 0 });
    expect(L.avatars[0].frames).toBe(54);
    expect(L.avatars[1].base).toBe(54 * 1000);
    expect(L.texels).toBe(54 * 1000 + 20 * 700);
    expect(L.width).toBe(VAT_WIDTH);
    expect(L.height).toBe(Math.ceil(L.texels / VAT_WIDTH));
    expect(layoutBytes(L)).toBe(L.width * L.height * 16);
    expect(1 << VAT_SHIFT).toBe(VAT_WIDTH);
  });

  it('refuses more texels than a float can index exactly', () => {
    expect(() => planLayout([{ id: 'x', V: 1 << 20, clips: [{ name: 'walk', frames: 20, dur: 1 }] }])).toThrow(/2\^24/);
  });

  it('frames per clip: fps x duration, clamped; a one-shot keeps its last frame', () => {
    expect(framesFor(1.2, 20)).toBe(24);
    expect(framesFor(1.2, 20, { loop: false })).toBe(25);
    expect(framesFor(40, 10, { max: 40 })).toBe(40);
    expect(framesFor(0.1, 10)).toBe(6);
    expect(frameTime({ loop: true, dur: 1.2, frames: 24 }, 12)).toBeCloseTo(0.6);
    expect(frameTime({ loop: false, dur: 1.2, frames: 25 }, 24)).toBeCloseTo(1.2);
  });

  it('the shader indexes texels the same way as the layout (base + frame * V + vertex, split by the width)', () => {
    expect(VAT_PARS).toContain('int(vatRef.z) + f * int(vatRef.y) + int(vatRef.x)');
    expect(VAT_PARS).toContain(`idx & ${VAT_WIDTH - 1}`);
    expect(VAT_PARS).toContain(`idx >> ${VAT_SHIFT}`);
  });
});

describe('framePair', () => {
  const clip = { start: 100, frames: 10, loop: true };
  it('wraps a loop: the frame after the last is the first', () => {
    expect(framePair(clip, 0.05)).toEqual({ f0: 100, f1: 101, t: expect.closeTo(0.5, 6) });
    expect(framePair(clip, 0.95)).toEqual({ f0: 109, f1: 100, t: expect.closeTo(0.5, 6) });
    expect(framePair(clip, 3.95)).toEqual({ f0: 109, f1: 100, t: expect.closeTo(0.5, 6) });
    expect(framePair(clip, -0.05)).toEqual({ f0: 109, f1: 100, t: expect.closeTo(0.5, 6) });
  });
  it('clamps a one-shot at its ends', () => {
    const once = { start: 0, frames: 5, loop: false };
    expect(framePair(once, -1)).toEqual({ f0: 0, f1: 1, t: 0 });
    expect(framePair(once, 2)).toEqual({ f0: 3, f1: 4, t: 1 });
  });
  it('the far LOD snaps to the nearest frame (one fetch)', () => {
    const p = framePair(clip, 0.07, undefined, true);
    expect(p.f0).toBe(p.f1);
    expect(p.f0).toBe(101);
    expect(p.t).toBe(0);
    expect(framePair(clip, 0.96, undefined, true).f0).toBe(100);
  });
});

describe('speed -> playback (no foot sliding)', () => {
  const walk = { speed: 1.25, dur: 1.2, frames: 24 };
  it('a planted foot covers exactly the ground the body covers', () => {
    // in the clip, a planted foot slides back at clip.speed while the clip plays at rate 1; at ground speed v the cycle advances v / stride a second
    for (const v of [0.9, 1.1, 1.25, 1.5]) {
      const rate = cycleRate(walk, v); // cycles a second
      const footBack = rate * walk.dur * walk.speed; // metres a second the foot moves back in the body's frame
      expect(footBack).toBeCloseTo(v, 9);
    }
    expect(cycleRate(walk, 0)).toBe(0);
    expect(cycleRate({ speed: 0, dur: 4 }, 1.2)).toBe(0);
  });
  it('picks the gait nearest in ratio and keeps it inside its band (hysteresis)', () => {
    const slow = { name: 'walk_slow', speed: 0.85 };
    const norm = { name: 'walk', speed: 1.25 };
    const fast = { name: 'walk_fast', speed: 1.7 };
    const g = [slow, norm, fast];
    expect(pickGait(g, 0.8)).toBe(slow);
    expect(pickGait(g, 1.2)).toBe(norm);
    expect(pickGait(g, 1.8)).toBe(fast);
    expect(pickGait(g, 1.5, norm)).toBe(norm); // 1.5 / 1.25 = 1.2: still inside the band
    expect(pickGait(g, 1.65, norm)).toBe(fast);
    expect(pickGait([{ speed: 0 }], 1)).toBe(null);
  });
});
