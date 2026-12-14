// Online, the local cook's hands start on the frame the player acts (predictEvents, fed by the room session's onPredict), the server's echo
// does not restart them, and a refusal lets them glide back. The REAL viewmodel and action player inside the real sync layer (stall and fx are
// stubs: no WebGL).
import { describe, expect, it, vi } from 'vitest';
import { Group, PerspectiveCamera, Scene, Vector3 } from 'three';
import { LAYOUT, STATIONS } from '../../../../shared/tiffin-centre/catalog.js';
import { createSync } from './sync.js';
import { createHandPredictor, predictKey } from './vm.js';
import { disposeModelCache } from '../models/util.js';
import { afterAll } from 'vitest';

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
const state = () => ({
  tick: 5, cfg: { stations: ['tawa1', 'chai1', 'prep1'], spots: 6, menu: ['dosa'], hour: [18, 19], stock: true, heat: true, gas: true },
  shiftTicks: 100, order: ['p1'], players: { p1: { id: 'p1', name: 'Me', at: 'tawa1', hands: [] } },
  stations: { tawa1: { slots: [{ st: 'empty' }], heat: 50, gunk: 0, tendAt: 0 }, chai1: { slots: [{ st: 'empty' }] }, prep1: { slots: [{ st: 'empty', item: null }, { st: 'empty', item: null }] } },
  customers: [], stock: { batter_dosa: 12, sambar: 8 }, fresh: { batter_dosa: 90 }, gas: { u: 800, sw: 0 }, off: [], events: [],
});

function mk() {
  const scene = new Scene();
  const camera = new PerspectiveCamera(74, 1.6, 0.05, 160);
  scene.add(camera);
  const stall = stubStall();
  const sync = createSync({ scene, camera, stall, fx: { burst: vi.fn(), emit: vi.fn(), floatText: vi.fn() }, art: { blob: () => null }, tr: { track: (o) => o }, quality: {}, reducedMotion: false, onShake: vi.fn() });
  sync.setMe('p1');
  sync.setState(state(), 1000);
  let t = 0;
  const frame = (dt = 1 / 60) => {
    t += dt;
    sync.advance(dt);
    sync.update(dt, t, 1000 + t * 1000, { yaw: 0, pitch: 0 });
  };
  for (let i = 0; i < 90; i++) frame(); // settle: the cook is standing at the tawa, hands at rest
  return { sync, stall, frame };
}
const cook = { type: 'cook-start', station: 'tawa1', slot: 0, dish: 'dosa', by: 'p1' };

describe('predicted first-person hands (online)', () => {
  it('start on the first frame after the dispatch, and the echo does not restart them', () => {
    const { sync, stall, frame } = mk();
    const vm = sync.viewmodel;
    expect(vm.isFallback).not.toBe(true);
    const p0 = vm.probe().R.pos.clone();
    sync.predictEvents({ events: [cook] }); // the dispatch (from the HUD, between two frames)
    frame();
    expect(vm.action).toBe('tawa-oil');
    expect(vm.probe().R.pos.distanceTo(p0)).toBeGreaterThan(0.003); // moving on that very frame
    expect(stall.stations.get('tawa1').prop.playAction).toHaveBeenCalled();
    for (let i = 0; i < 15; i++) frame(); // a 250 ms round trip later the server's echo arrives, mid-pour
    const phase = vm.probe().phase;
    const kind = vm.action;
    sync.handleEvents([cook]);
    frame();
    expect(vm.action).toBe(kind); // not restarted from the oil
    expect(vm.probe().phase).toBeGreaterThan(phase);
  });

  it('without a prediction (solo, a teammate) the event plays as before', () => {
    const { sync, frame } = mk();
    sync.handleEvents([cook]);
    frame();
    expect(sync.viewmodel.action).toBe('tawa-oil');
    // an echo of an event that was not predicted is just an event
    for (let i = 0; i < 60; i++) frame();
    sync.handleEvents([cook]);
    frame();
    expect(sync.viewmodel.action).toBe('tawa-oil');
  });

  it('a refusal from the server lets the hands go: they glide back to rest, no snap', () => {
    const { sync, frame } = mk();
    const vm = sync.viewmodel;
    sync.predictEvents({ events: [cook] });
    for (let i = 0; i < 10; i++) frame();
    expect(vm.action).not.toBe(null);
    let prev = vm.probe().R.pos.clone();
    sync.predictEvents({ refused: true });
    let moved = 0;
    for (let i = 0; i < 40; i++) {
      frame();
      const p = vm.probe().R.pos;
      expect(p.distanceTo(prev)).toBeLessThan(3.5 / 60);
      moved = Math.max(moved, p.distanceTo(prev));
      prev = p.clone();
    }
    expect(vm.action).toBe(null);
    expect(moved).toBeGreaterThan(0);
    expect(vm.probe().R.off).toBeLessThan(0.02); // nearly at rest after 0.67 s
    // a refusal with nothing pending changes nothing
    sync.handleEvents([cook]);
    frame();
    sync.predictEvents({ refused: true });
    frame();
    expect(vm.action).toBe('tawa-oil');
  });

  it('a predicted walk starts at once; the server catching up keeps it, no echo for 3 s walks the cook back', () => {
    const { sync, frame } = mk();
    const x0 = sync.me().x;
    sync.predictEvents({ move: 'chai1' });
    frame();
    expect(sync.me().dir).not.toBe(0); // walking on the first frame, before any state from the server
    for (let i = 0; i < 90; i++) frame();
    const xc = sync.me().x;
    expect(Math.abs(xc - x0)).toBeGreaterThan(0.5);
    expect(sync.meAt()).toBe('chai1');
    // the server agrees: it stays
    const s2 = state();
    s2.players.p1.at = 'chai1';
    sync.setState(s2, 2000);
    for (let i = 0; i < 200; i++) frame();
    expect(sync.me().x).toBeCloseTo(xc, 6);
    // a walk the server never confirms: after 3 s the cook goes back to where the server has it
    sync.predictEvents({ move: 'tawa1' });
    for (let i = 0; i < 60; i++) frame();
    expect(sync.meAt()).toBe('tawa1');
    for (let i = 0; i < 4 * 60; i++) frame();
    expect(sync.meAt()).toBe('chai1');
    expect(sync.me().x).toBeCloseTo(xc, 6);
  });

  it('a refusal lets go of the refused action only: the server answers in order, so it is the oldest one still waiting', () => {
    const { sync, frame } = mk();
    const vm = sync.viewmodel;
    const chai = { type: 'cook-start', station: 'chai1', slot: 0, dish: 'chai', by: 'p1' };
    sync.predictEvents({ events: [cook] }); // tap 1
    for (let i = 0; i < 4; i++) frame();
    sync.predictEvents({ events: [chai] }); // tap 2, before tap 1's answer
    for (let i = 0; i < 6; i++) frame();
    const kind = vm.action;
    expect(kind).not.toBe('tawa-oil'); // tap 2's hands are playing
    const phase = vm.probe().phase;
    sync.predictEvents({ refused: true }); // the server refused tap 1
    frame();
    expect(vm.action).toBe(kind); // tap 2's hands keep playing: no snap to rest
    expect(vm.probe().phase).toBeGreaterThan(phase);
    const ph2 = vm.probe().phase;
    sync.handleEvents([chai]); // tap 2's echo: still predicted, not replayed from the start
    frame();
    expect(vm.action).toBe(kind);
    expect(vm.probe().phase).toBeGreaterThan(ph2);
  });

  it('the refused one is the running one: its hands go to rest; an older one already echoed is not touched', () => {
    const { sync, frame } = mk();
    const vm = sync.viewmodel;
    const chai = { type: 'cook-start', station: 'chai1', slot: 0, dish: 'chai', by: 'p1' };
    sync.predictEvents({ events: [cook] });
    for (let i = 0; i < 4; i++) frame();
    sync.handleEvents([cook]); // tap 1 accepted (its echo comes first)
    sync.predictEvents({ events: [chai] });
    for (let i = 0; i < 4; i++) frame();
    sync.predictEvents({ refused: true }); // tap 2 refused
    for (let i = 0; i < 40; i++) frame();
    expect(vm.action).toBe(null);
  });

  it('a refused walk goes back to where the server has the cook at once (not after 3 s)', () => {
    const { sync, frame } = mk();
    sync.predictEvents({ move: 'chai1' });
    for (let i = 0; i < 20; i++) frame();
    expect(sync.meAt()).toBe('chai1');
    sync.predictEvents({ refused: true });
    frame();
    expect(sync.meAt()).toBe('tawa1');
    // a walk the server already made is not the refused one: an older hands prediction is
    const { sync: s2, frame: f2 } = mk();
    s2.predictEvents({ events: [cook] });
    f2();
    s2.predictEvents({ move: 'chai1' });
    for (let i = 0; i < 5; i++) f2();
    s2.predictEvents({ refused: true }); // the cook (older) was refused, the walk is still on its way
    f2();
    expect(s2.meAt()).toBe('chai1');
  });

  it('the predictor: one echo per prediction, oldest first, forgotten after its window', () => {
    const pr = createHandPredictor({ windowS: 2 });
    expect(predictKey(cook)).toBe('cook-start|tawa1|0|');
    expect(pr.confirm(cook, 0)).toBe(false);
    pr.add(cook, 0);
    pr.add(cook, 0.1);
    expect(pr.pending).toBe(2);
    expect(pr.confirm(cook, 0.5)).toBe(true);
    expect(pr.confirm({ ...cook, slot: 1 }, 0.5)).toBe(false);
    expect(pr.confirm(cook, 0.6)).toBe(true);
    expect(pr.confirm(cook, 0.7)).toBe(false);
    pr.add(cook, 1);
    expect(pr.confirm(cook, 3.5)).toBe(false); // too late: it was a refusal we never heard of, or a lost echo
    const tok = pr.add({ type: 'serve', customer: 'c1', by: 'p1' }, 4);
    expect(pr.refuse()).toBe(tok);
    expect(pr.refuse()).toBe(0);
    for (let i = 0; i < 20; i++) pr.add({ type: 'serve', customer: `c${i}` }, 5);
    expect(pr.pending).toBe(8);
  });
});
