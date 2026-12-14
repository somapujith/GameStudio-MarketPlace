import { describe, expect, it } from 'vitest';
import { PEOPLE_KNOBS, assetBaseParam, clipMetaFor, avatarUrl, joinUrl, libraryUrls, parseManifest, peopleKnobs, pickAvatar, shiftAvatars } from './manifest.js';

const M = {
  version: 1,
  avatars: [
    { id: 'uncle-kurta', sex: 'm', age: 'elder', height: 1.7, hip: 0.9, roles: ['uncle'], files: { hi: 'people/uncle-kurta.glb', lo: 'people/uncle-kurta.lo.glb' } },
    { id: 'abaya', sex: 'f', age: 'adult', roles: ['family', 'office'], files: { hi: 'people/abaya.glb', lo: 'people/abaya.lo.glb' } },
    { id: 'office-m', sex: 'm', roles: ['office', 'techie'], files: { hi: 'people/office-m.glb' } },
    { id: 'kid', sex: 'f', age: 'child', height: 1.2, roles: ['child'], files: { hi: 'people/kid.glb', lo: 'people/kid.lo.glb' } },
    { id: 'broken' },
  ],
  clips: { walk: { lib: 'core', loop: true, speed: 1.01, src: { m: 'm_walk_neutral_01' }, bySex: { m: { speed: 1.0117 }, f: { speed: 1.2138 } } }, wave: { lib: 'core', loop: false }, turn_l90: { lib: 'core', loop: false, turn: 90 } },
  rig: { hip: { m: 0.895, f: 0.919 } },
  libs: { core: { m: 'anims/m-core.glb', f: 'anims/f-core.glb' }, extra: { m: 'anims/m-extra.glb' } },
};

describe('manifest', () => {
  it('normalises avatars and drops the unusable ones', () => {
    const m = parseManifest(M);
    expect(m.avatars.map((a) => a.id)).toEqual(['uncle-kurta', 'abaya', 'office-m', 'kid']);
    const kid = m.avatars[3];
    expect(kid.age).toBe('child');
    expect(kid.hip).toBeCloseTo(1.2 * 0.53, 6);
    expect(m.avatars[2].files.lo).toBe('people/office-m.glb'); // no lo file: the hi one
    expect(m.clips.wave.loop).toBe(false);
  });
  it('refuses a manifest with no avatars or no core library', () => {
    expect(() => parseManifest({ libs: { core: { m: 'x' } }, avatars: [] })).toThrow();
    expect(() => parseManifest({ avatars: M.avatars })).toThrow();
    expect(() => parseManifest(null)).toThrow();
  });
  it('resolves files against the base URL', () => {
    const m = parseManifest(M);
    expect(avatarUrl(m.avatars[0], 'lo', '/models/tiffin/')).toBe('/models/tiffin/people/uncle-kurta.lo.glb');
    expect(avatarUrl(m.avatars[0], 'hi', '/models/tiffin')).toBe('/models/tiffin/people/uncle-kurta.glb');
    expect(joinUrl('/base/', '/x.glb')).toBe('/base/x.glb');
    expect(libraryUrls(m, 'extra', '/m/')).toEqual({ m: '/m/anims/m-extra.glb' });
  });
  it('picks an avatar for a role, deterministically, falling back by age', () => {
    const m = parseManifest(M);
    expect(pickAvatar(m, { role: 'uncle', seed: 3 }).id).toBe('uncle-kurta');
    const a = pickAvatar(m, { role: 'office', seed: 11 });
    expect(['abaya', 'office-m']).toContain(a.id);
    expect(pickAvatar(m, { role: 'office', seed: 11 }).id).toBe(a.id);
    expect(pickAvatar(m, { role: 'child', seed: 1 }).id).toBe('kid');
    expect(pickAvatar(m, { role: 'inspector', seed: 1 }).age).not.toBe('child'); // nobody has the role: a grown-up
    // the assets' role names: `family-kid` is our `child`, `rider` our `delivery`
    const m2 = parseManifest({ ...M, avatars: [...M.avatars, { id: 'rider', sex: 'm', roles: ['rider'], files: { hi: 'r.glb' } }, { id: 'kid2', sex: 'm', age: 'child', roles: ['family-kid'], files: { hi: 'k.glb' } }] });
    expect(pickAvatar(m2, { role: 'delivery', seed: 3 }).id).toBe('rider');
    expect(['kid', 'kid2']).toContain(pickAvatar(m2, { role: 'child', seed: 3 }).id);
    expect(pickAvatar(m, { role: 'office', seed: 11, sex: 'f' }).id).toBe('abaya');
    expect(pickAvatar(m, { role: 'office', seed: 11, avoid: new Set([a.id]) }).id).not.toBe(a.id);
    expect(pickAvatar(m, { role: 'office', seed: 2, ready: (id) => id === 'office-m' }).id).toBe('office-m');
  });
  it('reads the per-sex clip values and the rig hip', () => {
    const m = parseManifest(M);
    expect(clipMetaFor(m, 'f').walk.speed).toBeCloseTo(1.2138, 6);
    expect(clipMetaFor(m, 'm').walk.speed).toBeCloseTo(1.0117, 6);
    expect(clipMetaFor(m, 'f').turn_l90.turn).toBe(90);
    expect(clipMetaFor(m, 'm').wave.loop).toBe(false);
    expect(m.rig.hip).toEqual({ m: 0.895, f: 0.919 });
  });
  it('lists every avatar a shift can bring', () => {
    expect(shiftAvatars(parseManifest(M)).sort()).toEqual(['abaya', 'kid', 'office-m', 'uncle-kurta']);
  });
});

describe('people knobs per tier', () => {
  it('has defaults for every tier, lo files below medium, near people always animated', () => {
    for (const t of ['min', 'lite', 'low', 'medium', 'high']) {
      const k = peopleKnobs(t);
      expect(k.peopleFiles).toBe(t === 'medium' || t === 'high' ? 'hi' : 'lo');
      expect(k.peopleFarAnimHz).toBeGreaterThan(0);
      expect(k.peopleMax).toBeGreaterThan(0);
    }
    expect(Object.keys(PEOPLE_KNOBS)).toEqual(['min', 'lite', 'low', 'medium', 'high']);
  });
  it('the quality table wins key by key; a bad file variant falls back', () => {
    const k = peopleKnobs('medium', { peopleMax: 4, peopleShadows: false, peopleFiles: 'xx' });
    expect(k.peopleMax).toBe(4);
    expect(k.peopleShadows).toBe(false);
    expect(k.peopleFiles).toBe('hi');
    expect(peopleKnobs('nope').peopleFiles).toBe('hi');
  });
});

describe('asset base overrides (?tcpeoplebase / ?tccrowdbase)', () => {
  it('a production build takes only a same-origin absolute path', () => {
    expect(assetBaseParam('?tcpeoplebase=/alt/people', 'tcpeoplebase')).toBe('/alt/people/');
    expect(assetBaseParam('?tcpeoplebase=/alt/', 'tcpeoplebase')).toBe('/alt/');
    expect(assetBaseParam('?x=1&tccrowdbase=/a-b/c.d/', 'tccrowdbase')).toBe('/a-b/c.d/');
    for (const bad of ['//evil.example/', '%2F%2Fevil.example%2F', 'https://evil.example/', 'http:/evil', '/\\evil.example/', '%2F%5Cevil.example', 'evil/', '/a b/', 'javascript:alert(1)']) {
      expect(assetBaseParam(`?tcpeoplebase=${bad}`, 'tcpeoplebase')).toBe(null);
    }
    expect(assetBaseParam('', 'tcpeoplebase')).toBe(null);
    expect(assetBaseParam('?tcpeoplebase=', 'tcpeoplebase')).toBe(null);
  });
  it('a dev build takes any URL (another stream\'s dev server)', () => {
    expect(assetBaseParam('?tccrowdbase=http%3A%2F%2F127.0.0.1%3A5811%2Fmodels%2Ftiffin', 'tccrowdbase', { dev: true })).toBe('http://127.0.0.1:5811/models/tiffin/');
  });
});
