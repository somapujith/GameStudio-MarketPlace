import { describe, expect, it } from 'vitest';
import {
  ledgerRows,
  castElement,
  currencies,
  fellWhere,
  fmtNum,
  fmtTime,
  forgeView,
  glyphFor,
  bindingGlyphs,
  codeLabel,
  setKeyBindings,
  hpFrac,
  promptGlyph,
  realmLabel,
  summaryStats,
  typedCount,
  weaponAction,
} from './format.js';
import { giverInfo, portraitUrl, WEAPONS } from './art.js';

describe('fmtTime / fmtNum / hpFrac', () => {
  it('formats run times', () => {
    expect(fmtTime(0)).toBe('0:00');
    expect(fmtTime(75)).toBe('1:15');
    expect(fmtTime(412.9)).toBe('6:52');
    expect(fmtTime(3725)).toBe('1:02:05');
    expect(fmtTime(-4)).toBe('0:00');
    expect(fmtTime('junk')).toBe('0:00');
  });
  it('groups digits and rounds', () => {
    expect(fmtNum(1234)).toBe('1,234');
    expect(fmtNum(41.6)).toBe('42');
    expect(fmtNum(undefined)).toBe('0');
  });
  it('gives a 0..1 health fraction', () => {
    expect(hpFrac(50, 100)).toBe(0.5);
    expect(hpFrac(120, 100)).toBe(1);
    expect(hpFrac(10, 0)).toBe(0);
  });
});

describe('currencies', () => {
  it('prefers snap.currency', () => {
    expect(currencies({ currency: { punya: 5, gold: 7, ashtadhatu: 2 }, punya: 99 })).toEqual({ punya: 5, gold: 7, ashtadhatu: 2 });
  });
  it('reads flat keys', () => {
    expect(currencies({ punya: 3, gold: 40, ashtadhatu: 1 })).toEqual({
      punya: 3,
      gold: 40,
      ashtadhatu: 1,
    });
  });
  it('falls back to the older contract: banked meta.gems + this run', () => {
    expect(currencies({ meta: { gems: 10 }, runGems: 4 })).toEqual({
      punya: 14,
      gold: 0,
      ashtadhatu: 0,
    });
    expect(currencies({ forge: { ashtadhatu: 6 } }).ashtadhatu).toBe(6);
  });
  it('is all zeros for an empty snapshot', () => {
    expect(currencies({})).toEqual({ punya: 0, gold: 0, ashtadhatu: 0 });
    expect(currencies()).toEqual({ punya: 0, gold: 0, ashtadhatu: 0 });
  });
});

describe('realmLabel / fellWhere', () => {
  it('names the hall', () => {
    expect(realmLabel({ phase: 'hall', realm: 'hall' })).toEqual({
      title: 'Hall of Yama',
      sub: '',
    });
    expect(realmLabel({})).toEqual({ title: 'Hall of Yama', sub: '' });
  });
  it('names the realm and the chamber', () => {
    expect(realmLabel({ phase: 'chamber', realm: 'paataala', depth: 2 })).toEqual({ title: 'Paataala', sub: 'Chamber 2' });
    expect(
      realmLabel({
        phase: 'chamber',
        realm: 'paataala',
        realmName: 'Paataala',
        depth: 0,
      }).sub,
    ).toBe('Arrival');
    expect(
      realmLabel({
        phase: 'chamber',
        realm: 'paataala',
        depth: 3,
        chamberLabel: 'The sealed gate',
      }).sub,
    ).toBe('The sealed gate');
  });
  it('says where the run ended', () => {
    expect(fellWhere({ summary: { realm: 'paataala', depth: 2 } })).toBe('Paataala, chamber 2');
    expect(fellWhere({ realm: 'hall' })).toBe('the Hall of Yama');
  });
});

describe('castElement', () => {
  it('is null (the plain gem bolt) without a cast blessing', () => {
    expect(castElement({})).toBeNull();
    expect(
      castElement({
        blessings: [{ id: 'indra-strike', giver: 'indra', slot: 'strike' }],
      }),
    ).toBeNull();
  });
  it("follows the cast blessing's giver", () => {
    expect(castElement({ blessings: [{ id: 'x', giver: 'agni', slot: 'cast' }] })).toBe('fire');
    expect(
      castElement({
        blessings: [{ id: 'vishasura-cast', giver: 'vishasura' }],
      }),
    ).toBe('shadow');
    expect(
      castElement({
        blessings: [{ id: 'x', giver: 'agni', slot: 'cast', element: 'water' }],
      }),
    ).toBe('water');
  });
  it('reads the castKind when there is no blessing list', () => {
    expect(castElement({ castKind: 'wave' })).toBe('water');
  });
});

describe('forgeView / weaponAction', () => {
  it('completes a missing forge from the design: six weapons, the Khadga equipped, balance prices', () => {
    const f = forgeView({});
    expect(f.weapons.map((w) => w.id)).toEqual(['khadga', 'gada', 'dhanush', 'chakra', 'urumi', 'katar']);
    expect(f.weapons[0]).toMatchObject({
      unlocked: true,
      equipped: true,
      playable: true,
    });
    expect(f.weapons.find((w) => w.id === 'katar')).toMatchObject({
      price: 8,
      unlocked: false,
      playable: true, // all six weapons are in the build (run/forge.js PLAYABLE)
    });
    expect(forgeView({ forge: { weapons: [{ id: 'katar', playable: false }] } }).weapons.find((w) => w.id === 'katar').playable).toBe(false); // the run can still hold one back
    expect(f.ashtadhatu).toBe(0);
  });
  it('takes the snapshot values', () => {
    const f = forgeView({
      forge: {
        weapons: [{ id: 'gada', unlocked: true, equipped: true, price: 3 }],
        ashtadhatu: 9,
      },
    });
    expect(f.ashtadhatu).toBe(9);
    expect(f.weapons.find((w) => w.id === 'gada')).toMatchObject({
      unlocked: true,
      equipped: true,
    });
    expect(f.weapons.find((w) => w.id === 'khadga').equipped).toBe(false); // another weapon is equipped
  });
  it('decides the button', () => {
    const [khadga, gada] = forgeView({}).weapons;
    expect(weaponAction(khadga, 0)).toBe('equipped');
    expect(weaponAction(gada, 0)).toBe('short'); // every weapon is playable now: locked and not affordable
    expect(weaponAction({ ...gada, playable: true }, 10)).toBe('unlock');
    expect(weaponAction({ ...gada, playable: true }, 1)).toBe('short');
    expect(weaponAction({ ...gada, playable: true, unlocked: true }, 0)).toBe('equip');
    expect(weaponAction(null, 0)).toBe('soon');
  });
  it('has the six design weapons with descriptions', () => {
    expect(WEAPONS).toHaveLength(6);
    for (const w of WEAPONS) expect(w.what.length).toBeGreaterThan(5);
  });
});

describe('summaryStats', () => {
  it('lists chambers, foes, Punya, gold and time from the summary', () => {
    const rows = summaryStats({
      summary: { chambers: 2, kills: 14, punya: 12, gold: 80, time: 143 },
    });
    const by = Object.fromEntries(rows.map((r) => [r.id, r.value]));
    expect(by).toMatchObject({
      chambers: '2',
      kills: '14',
      punya: '12',
      gold: '80',
      time: '2:23',
    });
  });
  it('falls back to live run keys and a dash for an unknown time', () => {
    const rows = summaryStats({ kills: 3, runGems: 5, depth: 1 });
    const by = Object.fromEntries(rows.map((r) => [r.id, r.value]));
    expect(by).toMatchObject({
      chambers: '1',
      kills: '3',
      punya: '5',
      time: '-',
    });
    expect(by.gold).toBeUndefined();
  });
});

describe('glyphs and whole lines', () => {
  it('shows the key, the pad button or nothing on touch', () => {
    expect(glyphFor('strike', 'kb')).toBe('J');
    expect(glyphFor('interact', 'pad')).toBe('B');
    expect(glyphFor('dash', 'touch')).toBeNull();
    expect(promptGlyph({ key: 'F' }, 'kb')).toBe('F');
    expect(promptGlyph({ key: 'F' }, 'pad')).toBe('B');
  });
  it('never types a line out: the whole line is there from the first frame', () => {
    expect(typedCount('hello world', 0, 48)).toBe(11);
    expect(typedCount('hello world', 0.1)).toBe(11);
    expect(typedCount('hello world', 0, 48, true)).toBe(11);
    expect(typedCount('', 0)).toBe(0);
    expect(typedCount(null, 0)).toBe(0);
  });
});

describe('art', () => {
  it('knows the givers', () => {
    expect(giverInfo('vishasura')).toMatchObject({
      side: 'asura',
      element: 'shadow',
      name: 'Vishasura',
    });
    expect(giverInfo('indra').face).toBe('/art/eternal-wars/givers/indra.webp');
    expect(giverInfo('nobody')).toMatchObject({ side: 'deva', face: null });
  });
  it('builds portrait urls', () => {
    expect(portraitUrl('yama')).toBe('/art/eternal-wars/portraits/yama.webp');
    expect(portraitUrl('yama', '/custom/x.webp')).toBe('/custom/x.webp');
    expect(portraitUrl('yama', 'Chitragupta')).toBe('/art/eternal-wars/portraits/chitragupta.webp');
    expect(portraitUrl(null)).toBeNull();
  });
});

describe('ledgerRows', () => {
  it('turns the summary into counted figures in reading order', () => {
    const rows = ledgerRows({
      summary: {
        chambers: 3,
        kills: 21,
        punya: 26,
        gold: 152,
        ashtadhatu: 1,
        time: 412,
      },
    });
    expect(rows.map((r) => r.id)).toEqual(['chambers', 'kills', 'punya', 'gold', 'ashtadhatu', 'time']);
    expect(rows.find((r) => r.id === 'time')).toMatchObject({
      n: 412,
      kind: 'time',
    });
    expect(rows.find((r) => r.id === 'punya').tone).toBe('gold');
  });
  it('falls back to the live run keys and drops what the run lacks', () => {
    const rows = ledgerRows({ depth: 2, kills: 4, runPunya: 7 });
    expect(rows.map((r) => r.id)).toEqual(['chambers', 'kills', 'punya', 'time']);
    expect(rows[0].n).toBe(2);
    expect(rows[2].n).toBe(7);
    expect(ledgerRows().map((r) => r.n)).toEqual([0, 0, 0, 0]);
  });
});

describe('glyphs from the game bindings', () => {
  it('labels codes and mouse buttons', () => {
    expect(codeLabel('KeyQ')).toBe('Q');
    expect(codeLabel('ShiftLeft')).toBe('Shift');
    expect(codeLabel('Escape')).toBe('Esc');
    expect(codeLabel('Digit1')).toBe('1');
    expect(codeLabel('Mouse0')).toBe('L-click');
    expect(codeLabel('MouseRight')).toBe('R-click');
    expect(codeLabel('rmb')).toBe('R-click');
  });
  it('reads either table shape; a mouse button wins, then the first key', () => {
    const a = bindingGlyphs({ KeyJ: 'strike', Mouse0: 'strike', Space: 'dash', ShiftLeft: 'dash', KeyQ: 'cast', Mouse2: 'special', KeyW: 'up' });
    expect(a).toMatchObject({ strike: 'L-click', dash: 'Space', cast: 'Q', special: 'R-click', interact: 'E' });
    expect(a.up).toBeUndefined();
    const b = bindingGlyphs({ strike: ['KeyJ', 'Mouse0'], special: { keys: ['KeyL'], mouse: ['Mouse2'] }, cast: ['KeyQ', 'KeyK'] });
    expect(b).toMatchObject({ strike: 'L-click', special: 'R-click', cast: 'Q', dash: 'Space' });
    expect(bindingGlyphs(null).strike).toBe('J');
  });
  it('setKeyBindings switches every glyph, null restores the defaults', () => {
    setKeyBindings({ KeyQ: 'cast' });
    expect(glyphFor('cast', 'kb')).toBe('Q');
    expect(glyphFor('cast', 'pad')).toBe('RT');
    setKeyBindings(null);
    expect(glyphFor('cast', 'kb')).toBe('K');
  });
});

