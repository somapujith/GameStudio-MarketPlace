// Render tests of the Eternal Wars UI with a fake game + snapshot (server-side markup; the click paths are covered through the
// exported handlers they call: chooseBlessing, backToHall, returnToHall, the dialogue controller in layout.test.js).
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import UiRoot, { flushInput } from './index.jsx';
import Hud, { cooldownOf, gemFills } from './Hud.jsx';
import Dialogue, { portraitFor } from './Dialogue.jsx';
import Offer, { chooseBlessing } from './menus/Offer.jsx';
import Rack from './menus/Rack.jsx';
import Dead, { SliceEnd, backToHall } from './menus/Dead.jsx';
import Pause, { inRun, returnToHall } from './menus/Pause.jsx';
import Settings from './menus/Settings.jsx';
import Title from './Title.jsx';
import TouchControls, { stickVector } from './Touch.jsx';
import { hurtStrength } from './Overlays.jsx';
import { DEFAULTS } from './settings.js';
import { SAMPLE } from './debug.js';
import { EternalWarsCover, EternalWarsIcon } from '@/components/art/hub/index.js';
import manifest from '../manifest.js';

function makeGame() {
  const ctx = {
    state: { menu: null, paused: false, prompt: null },
    quality: { tier: 'medium', reducedMotion: false },
    emit: vi.fn(),
    on: vi.fn(() => () => {}),
    openMenu: vi.fn((n) => (ctx.state.menu = n)),
    closeMenu: vi.fn(() => (ctx.state.menu = null)),
    toast: vi.fn(),
    run: { choose: vi.fn(), toHall: vi.fn(), equip: vi.fn(), unlock: vi.fn() },
    dialogue: { next: vi.fn(), skip: vi.fn() },
    input: {
      press: vi.fn(),
      release: vi.fn(),
      setTouchStick: vi.fn(),
      setEnabled: vi.fn(),
    },
    save: { get: vi.fn((k, d) => d), set: vi.fn() },
    view: { setQuality: vi.fn() },
    sim: {
      state: {
        player: {
          hp: 64,
          maxHp: 100,
          gems: 2,
          gemMax: 3,
          gemT: 0.5,
          action: 'idle',
          charge: 0,
        },
      },
    },
  };
  return { ctx, on: vi.fn(() => () => {}) };
}
const html = (C, props) => renderToStaticMarkup(createElement(C, props));
const baseSnap = {
  phase: 'chamber',
  realm: 'paataala',
  depth: 2,
  hp: 64,
  maxHp: 100,
  gems: 2,
  gemMax: 3,
  gemT: 0.5,
  menu: null,
};

describe('HUD', () => {
  it('draws health, the cast gems, currencies, the room title and the blessing tray, and no ability buttons', () => {
    const h = html(Hud, {
      game: makeGame(),
      snap: { ...baseSnap, ...SAMPLE.hud, prompt: null },
      device: 'kb',
      touch: false,
    });
    expect(h).toMatch(/>64<\/b><span class="ew-hpbar-max"> \/ <span>100</);
    expect(h).toContain('aria-label="Health"');
    expect(h).toContain('ew-hpbar-frame');
    expect(h).toContain('ew-hpbar-trail');
    expect(h).toContain('ew-hpbar-ghost'); // where a heal is going
    expect(h).toContain('2 of 3 cast gems');
    expect(h.match(/class="ew-pip-gem"/g)).toHaveLength(3);
    expect(h).toContain('data-el="shadow"'); // the gems take the held cast blessing's element (Vishasura)
    expect(h.match(/class="ew-hpbar-tick"/g)).toHaveLength(3); // a tick every 25 health
    expect(h).toContain('/art/eternal-wars/icons/currency/punya.webp');
    expect(h).toContain('/art/eternal-wars/icons/blessings/indra-strike.webp');
    expect(h).toContain('पाताल'); // the room title, shown on entry
    expect(h).toContain('ew-roomtitle-end is-l'); // between painted gold ends
    expect(h).toContain('>42<');
    expect(h).toContain('>135<');
    expect(h).toContain('Paataala');
    expect(h).toContain('Chamber 2');
    // the tray: all four slots (special empty), the legendary in the passive column
    expect(h.match(/class="ew-bd /g)).toHaveLength(5);
    expect(h.match(/ew-bd is-\w+ is-empty is-slot/g)).toHaveLength(1);
    expect(h).toContain('/art/eternal-wars/icons/slots/special.webp');
    expect(h).toContain('ew-bd is-divine is-held g-varuna is-passive'); // the frame's metal is the rarity, the colours the giver's
    expect(h).toContain('--g-1:#52d8c9');
    expect(h.match(/class="ew-bd-pips"/g)).toHaveLength(1); // Venom Bolt, level 2
    expect(h).toContain('Special: no blessing yet');
    expect(h).not.toContain('data-ability'); // no ability buttons after the first chamber
    expect(h).not.toContain('ew-realm'); // no permanent room plate
  });
  it('teaches the keys in the first chamber only, or always with hints on', () => {
    const first = { ...baseSnap, depth: 1 };
    const h = html(Hud, { game: makeGame(), snap: first, device: 'kb', touch: false });
    for (const id of ['strike', 'cast', 'dash', 'special']) expect(h).toContain(`data-ability="${id}"`);
    expect(h).toContain('>L-click<'); // the strike key (game/input.js BINDINGS: left click)
    expect(html(Hud, { game: makeGame(), snap: first, device: 'kb', touch: false, hints: 'off' })).not.toContain('ew-hints');
    expect(html(Hud, { game: makeGame(), snap: baseSnap, device: 'kb', touch: false, hints: 'always' })).toContain('ew-hints');
  });
  it('shows the prompt pill with the key for the device', () => {
    const snap = {
      ...baseSnap,
      prompt: { id: 'door', text: 'Take the door', key: 'E' },
    };
    expect(html(Hud, { game: makeGame(), snap, device: 'kb', touch: false })).toMatch(/ew-key[^>]*>E<\/kbd>.*<b>Take<\/b> the door/);
    const gift = html(Hud, { game: makeGame(), snap: { ...snap, prompt: { id: 'run', text: "Accept Agni's blessing", key: 'E' } }, device: 'kb', touch: false });
    expect(gift).toContain('<b>Accept</b> Agni&#x27;s blessing');
    expect(gift).toContain('/art/eternal-wars/icons/givers/agni.webp'); // the target's icon
    expect(html(Hud, { game: makeGame(), snap, device: 'pad', touch: false })).toContain('ew-pad-b');
    expect(
      html(Hud, {
        game: makeGame(),
        snap: { ...snap, menu: 'offer' },
        device: 'kb',
        touch: false,
      }),
    ).not.toContain('Take the door');
  });
  it('moves to the touch layout without key hints', () => {
    const h = html(Hud, {
      game: makeGame(),
      snap: { ...baseSnap, depth: 1 },
      device: 'touch',
      touch: true,
    });
    expect(h).toContain('ew-hud is-touch');
    expect(h).not.toContain('data-ability');
  });
  it('survives an empty snapshot', () => {
    expect(() => html(Hud, { game: makeGame(), snap: {}, device: 'kb', touch: false })).not.toThrow();
  });
  it('computes gem fills and cooldowns', () => {
    expect(gemFills(2, 3, 0.5)).toEqual([1, 1, 0.5]);
    expect(gemFills(3, 3, 0.9)).toEqual([1, 1, 1]);
    expect(gemFills(0, 0, 0)).toEqual([]);
    expect(cooldownOf({ cd: { dash: 0.4 } }, 'dash')).toBe(0.4);
    expect(cooldownOf({ dashCd: 0.3, dashCdMax: 0.6 }, 'dash')).toBe(0.5);
    expect(cooldownOf({ gems: 0, gemT: 0.25 }, 'cast')).toBe(0.75);
    expect(cooldownOf({ gems: 1 }, 'cast')).toBe(0);
    expect(cooldownOf(null, 'dash')).toBe(0);
  });
});

describe('dialogue box', () => {
  const snap = { ...baseSnap, menu: 'dialogue', ...SAMPLE.dialogue };
  it('shows the portrait, the name plate, the line, Next and Skip', () => {
    const h = html(Dialogue, {
      game: makeGame(),
      snap,
      device: 'kb',
      reduced: false,
    });
    expect(h).toContain('/art/eternal-wars/portraits/vishasura.webp');
    expect(h).toContain('Vishasura');
    expect(h).toContain('So Yama sends us a prince.');
    expect(h).toContain('data-ui="dialogue-next"');
    expect(h).toContain('data-ui="dialogue-skip"');
    expect(h).toContain('Skip');
    expect(h).toContain('>Esc<');
    expect(h).toContain('2 / 7');
    expect(h).toContain('ew-letterbox is-top');
  });
  it('lands the whole line inside a brush stroke, a divine speaker with painted rays and their own particles', () => {
    const h = html(Dialogue, { game: makeGame(), snap, device: 'kb', reduced: false });
    expect(h).not.toContain('is-typing'); // no typewriter: the line is all there, uncovered by the stroke
    expect(h).toMatch(/class="ew-frame is-panel ew-dlg-box ew-ink ew-ink--stroke"/);
    expect(h).toMatch(/ew-dlg-name ew-ink ew-ink--stroke/);
    expect(h).toContain('ew-ink-blot ew-ink--stroke');
    expect(h).toContain('ew-dlg-edge');
    expect(h).toContain('ew-flecks');
    expect(h).toContain('ew-dlg-por is-left is-divine');
    expect((h.match(/class="ew-dlg-ray /g) || []).length).toBe(20); // medium tier
    expect(h).toContain('ew-dlg-flare');
    expect(h).toContain('ew-ambient');
    expect(h).toContain('--rev:340ms');
    const r = html(Dialogue, { game: makeGame(), snap, device: 'kb', reduced: true });
    expect(r).toContain('So Yama sends us a prince.');
    expect(r).not.toContain('ew-dlg-ray');
    expect(r).not.toContain('ew-ambient');
    expect(r).not.toContain('ew-dlg-edge');
  });
  it('the prince is mortal: no white-hot arrival, no rays; his box strokes in from his side', () => {
    const h = html(Dialogue, { game: makeGame(), snap: { ...snap, ...SAMPLE['dialogue-prince'] }, device: 'kb' });
    expect(h).toContain('ew-dlg-por is-right');
    expect(h).not.toContain('is-divine');
    expect(h).not.toContain('ew-dlg-ray');
    expect(h).toContain('ew-ink--stroke-r');
  });
  it('puts the prince on the right and falls back to a name plate without art', () => {
    expect(
      html(Dialogue, {
        game: makeGame(),
        snap: { ...snap, ...SAMPLE['dialogue-prince'] },
        device: 'kb',
      }),
    ).toContain('is-right');
    const h = html(Dialogue, {
      game: makeGame(),
      snap: { ...snap, ...SAMPLE['dialogue-stranger'] },
      device: 'kb',
    });
    expect(h).toContain('ew-dlg-line is-solo');
    expect(h).not.toContain('<img');
    expect(h).toContain('The Gatekeeper');
  });
  it('says Close on the last line and uses pad glyphs on a gamepad', () => {
    const last = {
      ...snap,
      dialogue: { ...snap.dialogue, index: 6, total: 7 },
    };
    const h = html(Dialogue, {
      game: makeGame(),
      snap: last,
      device: 'pad',
      reduced: true,
    });
    expect(h).toContain('ew-pad');
    expect(portraitFor({ speaker: 'gatekeeper' })).toBeNull();
    expect(portraitFor({ speaker: 'indra' })).toBe('/art/eternal-wars/portraits/indra.webp');
    expect(portraitFor({ speaker: 'yama' })).toBe('/art/eternal-wars/portraits/yama.webp');
    expect(portraitFor({ speaker: 'x', portrait: '/a.webp' })).toBe('/a.webp');
    expect(portraitFor(null)).toBeNull();
  });
});

describe('blessing offer', () => {
  const snap = { ...baseSnap, menu: 'offer', ...SAMPLE.offer };
  it('draws three cards with faces, names, slots, rarity and side', () => {
    const h = html(Offer, { game: makeGame(), snap, device: 'kb' });
    expect(h.match(/class="ew-card /g)).toHaveLength(3);
    expect(h).toContain('Vajra Strike');
    expect(h).toContain('Venom Bolt');
    expect(h).toContain('/art/eternal-wars/portraits/indra.webp'); // the giver speaks first, in their painted portrait
    expect(h).toContain('King of the Devas'); // the name tab's subtitle
    expect(h).toContain('/art/eternal-wars/portraits/prince.webp'); // then the prince stands lit by the gift
    expect(h).toContain('/art/eternal-wars/icons/givers/indra.webp'); // the orb carries the giver's sigil
    expect(h).toContain('/art/eternal-wars/icons/blessings/vishasura-cast.webp');
    expect(h).toContain('aria-label="Blessings of Indra"'); // the banner (letter by letter)
    expect(h).toContain('thousand-eyed'); // the giver's epithet
    expect(h).toContain('ew-offer is-greet');
    expect(h).toMatch(/class="ew-rt is-kw ">strikes</); // keywords in bold
    expect(h).toContain('ew-boon-stat'); // a stat line read from the blessing data
    expect(h).toContain('Lightning damage:');
    expect(h).toContain('Replaces <b>Ember Step</b>');
    expect(h).toContain('ew-card-new'); // never offered before (the fake save is empty)
    expect(h).toMatch(/class="ew-rt is-num ">2</);
    expect(h).toContain('ew-card is-asura is-epic');
    expect(h).toContain('ew-card is-deva is-rare');
    expect(h).toContain('>Rare');
    expect(h).toContain('>Cast<');
    expect(h).toContain('ew-card-num'); // 1 2 3 on a keyboard
  });
  it('hides the number keys on touch and offers a way out of an empty shrine', () => {
    expect(html(Offer, { game: makeGame(), snap, device: 'touch' })).not.toContain('ew-card-num');
    expect(
      html(Offer, {
        game: makeGame(),
        snap: { ...snap, offer: null },
        device: 'kb',
      }),
    ).toContain('Continue');
  });
  it('choosing calls run.choose and closes the offer unless the run moved on', () => {
    const g = makeGame();
    g.ctx.state.menu = 'offer';
    chooseBlessing(g.ctx, SAMPLE.offer.offer[2]);
    expect(g.ctx.run.choose).toHaveBeenCalledWith('vishasura-cast');
    expect(g.ctx.closeMenu).toHaveBeenCalledTimes(1);
    const g2 = makeGame();
    g2.ctx.run.choose = vi.fn(() => (g2.ctx.state.menu = 'dialogue'));
    g2.ctx.state.menu = 'offer';
    chooseBlessing(g2.ctx, SAMPLE.offer.offer[0]);
    expect(g2.ctx.closeMenu).not.toHaveBeenCalled();
    expect(chooseBlessing(g2.ctx, null)).toBe(false);
  });
});

describe('weapon rack', () => {
  it('shows the six weapons, the equipped Khadga and prices (all six playable: none says Coming soon)', () => {
    const h = html(Rack, {
      game: makeGame(),
      snap: { ...baseSnap, menu: 'rack', ...SAMPLE.rack },
      device: 'kb',
    });
    for (const n of ['Khadga', 'Gada', 'Dhanush', 'Chakra', 'Urumi', 'Katar']) expect(h).toContain(`>${n}<`);
    expect(h.match(/class="ew-wtile /g)).toHaveLength(6);
    expect(h).toContain('ew-wtile is-equipped is-sel');
    expect(h).toContain('Equipped');
    expect(h).not.toContain('ew-wtile is-soon');
    expect(h).toContain('>8<'); // the Katar's price
    expect(h).toContain('<b>3</b> Ashtadhatu');
    expect(h).toContain('The prince&#x27;s straight sword');
  });
  it('works without a forge in the snapshot', () => {
    const h = html(Rack, { game: makeGame(), snap: baseSnap, device: 'pad' });
    expect(h).toContain('Khadga');
    expect(h).toContain('<b>0</b> Ashtadhatu');
  });
});

describe('death, slice end and pause', () => {
  it('Yama awaits with the run summary', () => {
    const h = html(Dead, {
      game: makeGame(),
      snap: { ...baseSnap, menu: 'dead', ...SAMPLE.dead },
    });
    expect(h).toContain('Yama awaits');
    expect(h).toContain('Paataala, chamber 2');
    expect(h).toContain('Foes defeated');
    expect(h).toContain('>9<');
    expect(h).toContain('Punya earned');
    expect(h).toContain('2:23');
    expect(h).toContain('Return to Yama');
  });
  it('returns to the hall from the death screen', () => {
    const g = makeGame();
    g.ctx.state.menu = 'dead';
    backToHall(g.ctx, 'dead');
    expect(g.ctx.run.toHall).toHaveBeenCalled();
    expect(g.ctx.closeMenu).toHaveBeenCalled();
  });
  it('the slice-end card', () => {
    const h = html(SliceEnd, {
      game: makeGame(),
      snap: { ...baseSnap, menu: 'slice-end', ...SAMPLE['slice-end'] },
    });
    expect(h).toContain('To be continued');
    expect(h).toContain('Return to the hall');
    expect(h).toContain('Ashtadhatu');
  });
  it('pause offers the hall only during a run', () => {
    expect(html(Pause, { game: makeGame(), snap: baseSnap })).toContain('Return to the hall');
    expect(
      html(Pause, {
        game: makeGame(),
        snap: { ...baseSnap, phase: 'hall', realm: 'hall' },
      }),
    ).not.toContain('Return to the hall');
    expect(inRun({ phase: 'hall', realm: 'hall' })).toBe(false);
    expect(inRun(baseSnap)).toBe(true);
    const g = makeGame();
    g.ctx.state.menu = 'pause';
    returnToHall(g.ctx);
    expect(g.ctx.closeMenu).toHaveBeenCalled();
    expect(g.ctx.run.toHall).toHaveBeenCalled();
    g.ctx.run.abandon = vi.fn();
    returnToHall(g.ctx);
    expect(g.ctx.run.abandon).toHaveBeenCalled();
  });
  it('settings show quality, volumes and reduced motion', () => {
    const h = html(Settings, {
      game: makeGame(),
      device: 'kb',
      settings: DEFAULTS,
      onChange: vi.fn(),
      onBack: vi.fn(),
    });
    expect(h).toContain('Graphics');
    expect(h.match(/type="range"/g)).toHaveLength(3);
    expect(h).toContain('Reduced motion');
  });
});

describe('title, touch and the root', () => {
  it('the title screen has the key art, wordmark, Begin and Settings', () => {
    const h = html(Title, {
      game: makeGame(),
      device: 'kb',
      onSettings: vi.fn(),
    });
    expect(h).toContain('/art/eternal-wars/title.webp');
    expect(h).toContain('aria-label="Eternal Wars"');
    expect(h).toContain('Begin');
    expect(h).toContain('Settings');
  });
  it('touch controls: stick, four buttons, pause and the gem count', () => {
    const h = html(TouchControls, {
      game: makeGame(),
      snap: { ...baseSnap, prompt: { id: 'x', text: 'Talk', key: 'E' } },
    });
    expect(h).toContain('ew-stick');
    for (const n of ['strike', 'dash', 'cast', 'special']) expect(h).toContain(`ew-tbtn is-${n}`);
    expect(h).toContain('aria-label="Pause"');
    expect(h).toContain('ew-prompt is-touch');
    expect(h).toContain('ew-tbtn-count">2<');
  });
  it('maps the stick and the hurt flash', () => {
    expect(stickVector(0, 0, 50)).toEqual({ x: 0, z: 0, len: 0 });
    const v = stickVector(100, 0, 50);
    expect(v.x).toBeCloseTo(1);
    expect(v.z).toBeCloseTo(0);
    expect(stickVector(0, -25, 50).z).toBeCloseTo(-0.5);
    expect(hurtStrength(0, 100)).toBe(0.45);
    expect(hurtStrength(50, 100)).toBe(1);
  });
  it('UiRoot renders the title, the HUD, a menu and nothing without a snapshot', () => {
    const g = makeGame();
    expect(html(UiRoot, { game: g, snap: null })).toBe('');
    expect(html(UiRoot, { game: g, snap: { phase: 'title', menu: null } })).toContain('ew-title');
    const hud = html(UiRoot, { game: g, snap: baseSnap });
    expect(hud).toContain('ew-hud');
    expect(hud).not.toContain('ew-title');
    expect(html(UiRoot, { game: g, snap: { ...baseSnap, menu: 'dead' } })).toContain('Yama awaits');
    expect(html(UiRoot, { game: g, snap: { ...baseSnap, menu: 'wheel' } })).toContain('The Wheel of Karma');
    expect(
      html(UiRoot, {
        game: g,
        snap: { ...baseSnap, menu: 'dialogue', ...SAMPLE.dialogue },
      }),
    ).toContain('ew-dlg');
  });
  it('the hub cover and icon paint the key art and the prince over a flat stand-in', () => {
    const cover = html(EternalWarsCover, { title: 'Eternal Wars' });
    expect(cover).toContain('/art/eternal-wars/cover.webp');
    expect(cover).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(cover).toContain('aria-label="Eternal Wars"');
    const icon = html(EternalWarsIcon, { size: 48, rounded: true });
    expect(icon).toContain('/art/eternal-wars/icon.webp');
    expect(icon).toContain('clip-path');
    expect(manifest.art.cover).toBe(EternalWarsCover);
    expect(manifest.art.icon).toBe(EternalWarsIcon);
  });
  it('flushes the keys pressed inside a menu', () => {
    const g = makeGame();
    flushInput(g.ctx);
    expect(g.ctx.input.setEnabled).toHaveBeenNthCalledWith(1, false);
    expect(g.ctx.input.setEnabled).toHaveBeenNthCalledWith(2, true);
    g.ctx.input.flush = vi.fn();
    flushInput(g.ctx);
    expect(g.ctx.input.flush).toHaveBeenCalled();
    expect(() => flushInput({})).not.toThrow();
  });
});
