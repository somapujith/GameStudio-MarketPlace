// The real people inside the real sync layer (stall and fx are stubs, the people library is the synthetic rig of people/rig.fixture.js: no GLB, no
// WebGL): the customer build queue never waits for a download, customers can be tapped while they walk up, and a newcomer never stands inside someone
// who is still leaving the same spot.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { LAYOUT, STATIONS } from '../../../../shared/tiffin-centre/catalog.js';
import { createSync } from './sync.js';
import { disposeModelCache } from '../models/util.js';
import { makeLib } from '../people/rig.fixture.js';

afterAll(() => disposeModelCache());

const stubStall = (ids = ['tawa1', 'chai1', 'prep1']) => {
  const stations = new Map();
  for (const id of ids) {
    const g = new Group();
    g.position.set(STATIONS[id].x, 0, STATIONS[id].z);
    const prop = { group: g, playAction: vi.fn(), playTend: vi.fn(), setSlot: vi.fn(), setBurner: vi.fn(), setHeat: vi.fn(), update() {}, dispose() {} };
    stations.set(id, { id, kind: STATIONS[id].kind, group: g, prop, anchors: [new Vector3(0, 0.95, 0.1), new Vector3(0.2, 0.95, 0.1)], front: id === 'prep1' ? -1 : 1 });
  }
  return {
    stations, binPos: new Vector3(LAYOUT.bin.x, 0, LAYOUT.bin.z), counterY: 0.97, setStations: vi.fn(), setSpots() {}, setMenu: vi.fn(), setGas: vi.fn(),
    setPan: vi.fn(), setShelf: vi.fn(), bumpBin: vi.fn(), roofGaps: [{ x: -1, w: 0.06 }],
    slotWorld(id, i, out) {
      const s = stations.get(id);
      if (!s) return false;
      out.copy(s.anchors[i] || s.anchors[0]).add(s.group.position);
      return true;
    },
  };
};

/** The fixture library with the loading API sync uses. `ready` / `failed`: avatar ids; request() is recorded. */
export function fakePeople({ ready = ['t', 'kid'], failed = [] } = {}) {
  const { lib } = makeLib();
  const R = new Set(ready);
  const F = new Set(failed);
  const requests = [];
  Object.assign(lib, {
    variant: 'lo',
    stats: { errors: [] },
    isReady: (id) => R.has(id),
    isLoaded: (id) => R.has(id),
    hasFailed: (id) => F.has(id),
    canLoad: () => true,
    request: (id) => {
      requests.push(id);
      return F.has(id) ? Promise.reject(new Error(`people: 404 ${id}`)) : new Promise(() => {});
    },
    tick() {},
    loadRest() {},
    extraLoaded: () => false,
    loaded: () => [...R],
    materials: () => [],
    setRenderer() {},
    uploadAll() {},
    dispose() {},
  });
  return { lib, requests, ready: R, failed: F };
}

const baseState = (customers = [], tick = 5) => ({
  tick, cfg: { stations: ['tawa1', 'chai1', 'prep1'], spots: 6, menu: ['dosa'], hour: [18, 19], stock: true, heat: true, gas: true },
  shiftTicks: 400, order: ['p1'], players: { p1: { id: 'p1', name: 'Me', at: 'tawa1', hands: [] } },
  stations: { tawa1: { slots: [{ st: 'empty' }], heat: 50, gunk: 0, tendAt: 0 }, chai1: { slots: [{ st: 'empty' }] }, prep1: { slots: [{ st: 'empty', item: null }, { st: 'empty', item: null }] } },
  customers, stock: { batter_dosa: 12, sambar: 8 }, fresh: { batter_dosa: 90 }, gas: { u: 800, sw: 0 }, off: [], events: [],
});
export const customer = (id, spot, extra = {}) => ({ id, name: id, kind: 'office', spot, st: 'waiting', arrivedAt: 5, patience: 60, wants: ['dosa'], got: [], ...extra });

export function mkSync(people) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(74, 1.6, 0.05, 160);
  scene.add(camera);
  const sync = createSync({ scene, camera, stall: stubStall(), fx: { burst: vi.fn(), emit: vi.fn(), floatText: vi.fn() }, art: { blob: () => null }, tr: { track: (o) => o }, quality: {}, reducedMotion: false, onShake: vi.fn(), people });
  sync.setMe('p1');
  sync.setState(baseState(), 1000); // the first state: nobody yet
  let t = 0;
  const frame = (dt = 1 / 60) => {
    t += dt;
    sync.advance(dt);
    sync.update(dt, t, 1000 + t * 1000, { yaw: 0, pitch: 0 });
  };
  for (let i = 0; i < 10; i++) frame();
  return { sync, frame, state: baseState, time: () => t };
}

describe('real people: the customer build queue never waits for a download', () => {
  it('a customer whose avatar is not on the GPU is built on the next frames with someone who is; the wanted one is fetched for later', () => {
    const P = fakePeople({ ready: ['kid'] }); // the adult avatar is still downloading (or its preload failed): nobody of the role is ready
    const { sync, frame } = mkSync(P.lib);
    sync.setState(baseState([customer('c1', 1)], 6), 1100);
    const t0 = performance.now();
    let frames = 0;
    while (!sync.actors.customers.has('c1') && frames < 10) {
      frame();
      frames++;
    }
    expect(sync.actors.customers.has('c1')).toBe(true);
    expect(frames).toBeLessThanOrEqual(3);
    expect(performance.now() - t0).toBeLessThan(400); // (the old wait spun 5 ms a frame for up to 4 s)
    expect(P.requests).toContain('t');
  });

  it('an avatar whose file failed is never requested again, and the customers queued behind are not held', () => {
    const P = fakePeople({ ready: ['kid'], failed: ['t'] });
    const { sync, frame } = mkSync(P.lib);
    sync.setState(baseState([customer('c1', 1), customer('c2', 2), customer('c3', 3)], 6), 1100);
    for (let i = 0; i < 6; i++) frame();
    for (const id of ['c1', 'c2', 'c3']) expect(sync.actors.customers.has(id)).toBe(true);
    expect(P.requests).toEqual([]);
  });
});

describe('real people: tappable while they walk up', () => {
  it('a customer walking in is a pick target for the last 1.5 m of the walk, not before; standing, always', () => {
    const P = fakePeople();
    const { sync, frame } = mkSync(P.lib);
    sync.setState(baseState([customer('c1', 2)], 6), 1100);
    for (let i = 0; i < 3 && !sync.actors.customers.has('c1'); i++) frame();
    const e = sync.actors.customers.get('c1');
    expect(e.phase).toBe('in');
    const has = (k) => sync.buildProxies(1e7 + k).some((p) => p.kind === 'customer' && p.target.id === 'c1');
    const spotZ = LAYOUT.spotZ + 0.4; // (sync's STEP_IN: where the brain stands them)
    let farSeen = false;
    let nearIn = false;
    for (let i = 0; i < 60 * 12 && e.phase !== 'stand'; i++) {
      frame();
      if (e.phase !== 'in') continue;
      const d = Math.hypot(e.x - e.sx, e.z - spotZ);
      const tappable = has(i * 200);
      if (d > 1.6) {
        expect(tappable).toBe(false);
        farSeen = true;
      }
      if (d < 1.4 && tappable) nearIn = true;
      if (d < 1.4) expect(tappable).toBe(true);
    }
    expect(farSeen).toBe(true); // it did walk in from the street
    expect(nearIn).toBe(true); // and could be tapped before it stood still
    expect(e.phase).toBe('stand');
    expect(has(9e6)).toBe(true);
  });
});

describe('real people: one spot, one person', () => {
  /** c1 walks up to spot 2 and stands; then leaves (angry / happy) and the engine gives spot 2 to c2 at once. Returns the trace. */
  function leaveAndReplace(outcome) {
    const P = fakePeople();
    const { sync, frame } = mkSync(P.lib);
    sync.setState(baseState([customer('c1', 2)], 6), 1100);
    for (let i = 0; i < 60 * 15; i++) {
      frame();
      if (sync.actors.customers.get('c1')?.phase === 'stand') break;
    }
    const e1 = sync.actors.customers.get('c1');
    expect(e1.phase).toBe('stand');
    sync.setState(baseState([customer('c1', 2, { st: 'left', outcome }), customer('c2', 2, { arrivedAt: 7 })], 7), 1200);
    let minD = Infinity;
    let together = 0;
    let c2Stood = false;
    let heldWhileAtSpot = false;
    for (let i = 0; i < 60 * 25; i++) {
      frame();
      const a = sync.actors.customers.get('c1');
      const b = sync.actors.customers.get('c2');
      if (a && !b && Math.hypot(a.x - a.sx, a.z - (LAYOUT.spotZ + 0.4)) < 0.3) heldWhileAtSpot = true;
      if (a && b) {
        together++;
        minD = Math.min(minD, Math.hypot(a.x - b.x, a.z - b.z));
      }
      if (b?.phase === 'stand') c2Stood = true;
      if (c2Stood && !a) break;
    }
    return { minD, together, c2Stood, heldWhileAtSpot, c2: sync.actors.customers.get('c2') };
  }

  for (const outcome of ['angry', 'happy']) {
    it(`a newcomer never stands inside a customer who is still leaving the spot (${outcome})`, () => {
      const r = leaveAndReplace(outcome);
      expect(r.together).toBeGreaterThan(0); // both were in the picture at some point (the leaver walking off, the newcomer walking in)
      expect(r.minD).toBeGreaterThan(0.6);
      expect(r.heldWhileAtSpot).toBe(true); // the newcomer waited (off the street) while the leaver was still on the spot
      expect(r.c2Stood).toBe(true);
      expect(Math.abs(r.c2.x - r.c2.sx)).toBeLessThan(0.05); // and took the spot
    });
  }
});
