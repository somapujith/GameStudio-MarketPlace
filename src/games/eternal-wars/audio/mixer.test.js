import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS, approach, busGains, densityLevel, distanceGain, duckFor, hasSettings, intensityFor, musicScene, normalizeSettings,
  panFor, sliderGain, voiceCapFor,
} from './mixer.js';

describe('settings', () => {
  it('defaults to 0.8 / 0.6 / 0.9 when nothing is saved', () => {
    expect(normalizeSettings(null)).toEqual({ volume: 0.8, music: 0.6, sfx: 0.9, muted: false });
    expect(normalizeSettings(undefined)).toEqual({ ...DEFAULT_SETTINGS });
    expect(normalizeSettings('junk')).toEqual({ ...DEFAULT_SETTINGS });
  });

  it('clamps, ignores broken values and accepts { settings } payloads', () => {
    expect(normalizeSettings({ volume: 2, music: -1, sfx: '0.5' })).toEqual({ volume: 1, music: 0, sfx: 0.5, muted: false });
    expect(normalizeSettings({ volume: 'loud', music: null, sfx: NaN })).toEqual({ ...DEFAULT_SETTINGS });
    expect(normalizeSettings({ settings: { music: 0.2 } }).music).toBe(0.2);
    expect(normalizeSettings({ muted: true }).muted).toBe(true);
  });

  it('a partial update keeps the rest of the current settings', () => {
    const cur = { volume: 0.5, music: 0.1, sfx: 0.3, muted: false };
    expect(normalizeSettings({ sfx: 1 }, cur)).toEqual({ volume: 0.5, music: 0.1, sfx: 1, muted: false });
  });

  it('knows whether a payload carries settings', () => {
    expect(hasSettings({ volume: 1 })).toBe(true);
    expect(hasSettings({ settings: { sfx: 0 } })).toBe(true);
    expect(hasSettings({})).toBe(false);
    expect(hasSettings(null)).toBe(false);
  });
});

describe('volume curves', () => {
  it('slider gain is perceptual: 0 silent, 1 unity, monotonic, quieter than linear in between', () => {
    expect(sliderGain(0)).toBe(0);
    expect(sliderGain(1)).toBe(1);
    expect(sliderGain(0.5)).toBeCloseTo(0.25, 6);
    let prev = -1;
    for (let v = 0; v <= 1.0001; v += 0.05) {
      const g = sliderGain(v);
      expect(g).toBeGreaterThanOrEqual(prev);
      expect(g).toBeLessThanOrEqual(v + 1e-9);
      prev = g;
    }
    expect(sliderGain(-3)).toBe(0);
    expect(sliderGain(7)).toBe(1);
  });

  it('bus gains follow the sliders, mute silences the master only', () => {
    const g = busGains({ volume: 0.8, music: 0.6, sfx: 0.9 });
    expect(g.master).toBeCloseTo(0.64, 6);
    expect(g.music).toBeCloseTo(0.36, 6);
    expect(g.sfx).toBeCloseTo(0.81, 6);
    expect(busGains({ volume: 1, muted: true }).master).toBe(0);
  });
});

describe('ducking', () => {
  it('no menu (or the title menu): nothing ducked', () => {
    expect(duckFor(null)).toEqual({ music: 1, sfx: 1 });
    expect(duckFor('title')).toEqual({ music: 1, sfx: 1 });
  });
  it('the last kill slow motion draws the music back, never the effects', () => {
    expect(duckFor(null, { slow: true })).toEqual({ music: 0.5, sfx: 1 });
    expect(duckFor('pause', { slow: true }).music).toBe(duckFor('pause').music);
  });
  it('dialogue lowers the music but never silences it', () => {
    const d = duckFor('dialogue');
    expect(d.music).toBeGreaterThan(0.2);
    expect(d.music).toBeLessThan(1);
    expect(d.sfx).toBeGreaterThan(0.5);
  });
  it('pause ducks harder than dialogue; other menus dip the music a little', () => {
    expect(duckFor('pause').music).toBeLessThan(duckFor('dialogue').music);
    expect(duckFor('pause').sfx).toBeLessThan(duckFor('dialogue').sfx);
    const m = duckFor('offer');
    expect(m.music).toBeGreaterThan(duckFor('dialogue').music);
    expect(m.music).toBeLessThan(1);
  });
  it('the player dying sinks the music under the gong', () => {
    expect(duckFor(null, { dead: true }).music).toBeLessThanOrEqual(0.3);
    expect(duckFor('pause', { dead: true }).music).toBeLessThanOrEqual(duckFor('pause').music);
  });
});

describe('space', () => {
  it('pans lightly by x relative to the player, clamped', () => {
    expect(panFor(0, 0)).toBe(0);
    expect(panFor(5, 0)).toBeGreaterThan(0);
    expect(panFor(-5, 0)).toBeLessThan(0);
    expect(panFor(100, 0)).toBe(0.6);
    expect(panFor(-100, 0)).toBe(-0.6);
    expect(panFor(5, 5)).toBe(0);
    expect(panFor(undefined, 0)).toBe(0);
  });
  it('attenuates with distance, never below 60 %', () => {
    expect(distanceGain(0, 0, 0, 0)).toBe(1);
    expect(distanceGain(10, 0, 0, 0)).toBeLessThan(1);
    expect(distanceGain(1000, 0, 0, 0)).toBeCloseTo(0.6, 6);
    expect(distanceGain(NaN, 0, 0, 0)).toBe(1);
  });
});

describe('combat intensity', () => {
  it('0 enemies is calm, rises with each enemy, saturates at 1', () => {
    expect(intensityFor(0)).toBe(0);
    let prev = 0;
    for (let n = 1; n <= 8; n++) {
      const x = intensityFor(n);
      expect(x).toBeGreaterThanOrEqual(prev);
      expect(x).toBeLessThanOrEqual(1);
      prev = x;
    }
    expect(intensityFor(1)).toBeGreaterThan(0.3);
    expect(intensityFor(5)).toBe(1);
    expect(intensityFor(-2)).toBe(0);
  });
  it('density levels 0..3 from intensity, capped on the low tier', () => {
    expect(densityLevel(0)).toBe(0);
    expect(densityLevel(intensityFor(1))).toBe(1);
    expect(densityLevel(intensityFor(3))).toBe(2);
    expect(densityLevel(intensityFor(6))).toBe(3);
    expect(densityLevel(1, 2)).toBe(2);
  });
  it('approach rises fast and falls slow, never overshoots', () => {
    const up = approach(0, 1, 1, 1, 4);
    const down = 1 - approach(1, 0, 1, 1, 4);
    expect(up).toBeGreaterThan(down);
    expect(up).toBeLessThan(1);
    expect(approach(0.5, 0.5, 1)).toBe(0.5);
    expect(approach(0.2, 1, 0)).toBe(0.2); // no time passed: no change
    expect(approach(0.2, 1, 0.1, 0)).toBe(1); // a zero time constant snaps
  });
});

describe('music scene', () => {
  it('title screen plays the title theme regardless of the chamber', () => {
    expect(musicScene({ phase: 'title', realm: 'hall' })).toEqual({ theme: 'title', intensity: 0 });
  });
  it('the hall is calm, Paataala follows the enemies alive', () => {
    expect(musicScene({ phase: 'hall', realm: 'hall', enemiesAlive: 4 })).toEqual({ theme: 'hall', intensity: 0 });
    expect(musicScene({ phase: 'chamber', realm: 'paataala', enemiesAlive: 0 }).intensity).toBe(0);
    expect(musicScene({ phase: 'chamber', realm: 'paataala', enemiesAlive: 3 }).intensity).toBeGreaterThan(0.5);
    expect(musicScene({ phase: 'chamber', realm: 'paataala' }).theme).toBe('paataala');
  });
  it('later realms fall back to the Paataala music; no chamber -> silence', () => {
    expect(musicScene({ phase: 'chamber', realm: 'svarga' }).theme).toBe('paataala');
    expect(musicScene({ phase: 'hall' }).theme).toBe(null);
  });
  it('voice caps: low < medium < high', () => {
    expect(voiceCapFor('low')).toBeLessThan(voiceCapFor('medium'));
    expect(voiceCapFor('medium')).toBeLessThan(voiceCapFor('high'));
    expect(voiceCapFor('weird')).toBe(voiceCapFor('medium'));
  });
});
