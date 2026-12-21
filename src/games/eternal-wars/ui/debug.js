// UI debug hooks (UI agent): window.__eternalwars.debug.ui (dev and ?debug only). Shows any screen with sample data, for screenshots
// before the RUN / COMBAT parts publish the real keys:  __eternalwars.debug.ui.demo('offer')   ... .demo(null) clears.
// device('touch' | 'pad' | 'kb') switches the glyphs and the touch controls.
// demo names: kit (every kit piece), motion / motion:<giver> (the motion lab, kit/MotionLab.jsx), cleared, realm-card, hud, dialogue, dialogue-prince, dialogue-chitragupta, offer, rack, dead, slice-end, pause, settings, descent, rebirth, toast, hurt
import { setDevice } from './device.js';

export const SAMPLE = {
  hud: {
    blessings: [
      {
        id: 'indra-strike',
        giver: 'indra',
        side: 'deva',
        kind: 'slot',
        name: 'Vajra Strike',
        rarity: 'rare',
        slot: 'strike',
        level: 1,
        text: 'Your strikes call down lightning that leaps to 2 more foes.',
      },
      {
        id: 'vishasura-cast',
        giver: 'vishasura',
        side: 'asura',
        kind: 'slot',
        name: 'Venom Bolt',
        rarity: 'epic',
        slot: 'cast',
        level: 2,
        text: 'Your cast poisons: foes take 30 damage over 4 seconds.',
      },
      {
        id: 'agni-dash',
        giver: 'agni',
        side: 'deva',
        kind: 'slot',
        name: 'Ember Step',
        rarity: 'common',
        slot: 'dash',
        level: 1,
        text: 'Your dash leaves a trail of fire.',
      },
      {
        id: 'varuna-legendary',
        giver: 'varuna',
        side: 'deva',
        kind: 'legendary',
        name: 'Ocean Unbound',
        rarity: 'divine',
        level: 1,
        text: 'Slowed foes take 25% more damage from everything.',
      },
    ],
    chambers: 1,
    kills: 14,
    time: 187,
    currency: { punya: 42, gold: 135, ashtadhatu: 3 },
    realm: 'paataala',
    depth: 2,
    phase: 'chamber',
    prompt: { id: 'door', text: 'Take the door of Agni', key: 'E' },
  },
  dialogue: {
    dialogue: {
      id: 'vishasura-intro',
      speaker: 'vishasura',
      name: 'Vishasura',
      text: 'So Yama sends us a prince. Welcome to Paataala, the ruins of Tripura. Up there the Devas and my Asuras have been at war since before your grandfathers were born.',
      index: 1,
      total: 7,
    },
  },
  'dialogue-yama': {
    dialogue: {
      id: 'yama-first',
      speaker: 'yama',
      name: 'Yama',
      text: 'Rise, Amarendra. Your body lies in Mahishmati; your soul stands in my hall.',
      index: 0,
      total: 6,
    },
  },
  'dialogue-prince': {
    dialogue: {
      id: 'yama-first',
      speaker: 'prince',
      name: 'Amarendra',
      text: 'Then I will fight my way back to it, realm by realm, if that is the price.',
      index: 2,
      total: 6,
    },
  },
  'dialogue-chitragupta': {
    dialogue: {
      id: 'chitragupta-1',
      speaker: 'chitragupta',
      name: 'Chitragupta',
      text: 'Every deed is written here, prince. Even the ones you would rather I forgot.',
      index: 0,
      total: 4,
    },
  },
  'dialogue-stranger': {
    dialogue: {
      id: 'gate-1',
      speaker: 'gatekeeper',
      name: 'The Gatekeeper',
      text: 'None pass while I stand.',
      index: 0,
      total: 1,
    },
  },
  'dialogue-indra': {
    dialogue: {
      id: 'indra-1',
      speaker: 'indra',
      name: 'Indra',
      text: 'Lightning answers those who strike first.',
      index: 0,
      total: 1,
    },
  },
  offer: {
    offerKind: 'blessing',
    offer: [
      {
        id: 'indra-strike',
        giver: 'indra',
        side: 'deva',
        kind: 'slot',
        name: 'Vajra Strike',
        text: 'Your strikes call down lightning that leaps to 2 more foes.',
        rarity: 'rare',
        slot: 'strike',
        level: 1,
      },
      {
        id: 'indra-dash',
        giver: 'indra',
        side: 'deva',
        kind: 'slot',
        name: 'Thunder Step',
        text: 'Your dash leaves a storm cloud that shocks foes inside it.',
        rarity: 'common',
        slot: 'dash',
        level: 1,
        replaces: 'Ember Step',
      },
      {
        id: 'vishasura-cast',
        giver: 'vishasura',
        side: 'asura',
        kind: 'slot',
        name: 'Venom Bolt',
        text: 'Your cast poisons: foes take 30 damage over 4 seconds and deal 15% less.',
        rarity: 'epic',
        slot: 'cast',
        level: 1,
      },
    ],
  },
  'offer-divine': {
    offerKind: 'blessing',
    offer: [
      {
        id: 'agni-legendary',
        giver: 'agni',
        side: 'deva',
        kind: 'legendary',
        name: 'Pyre of Ages',
        text: 'Burning foes explode in fire when they fall, dealing 25 damage around them.',
        rarity: 'divine',
        level: 1,
      },
      {
        id: 'agni-strike',
        giver: 'agni',
        side: 'deva',
        kind: 'slot',
        name: 'Burning Blade',
        text: 'Strikes set foes on fire for 3 seconds.',
        rarity: 'rare',
        slot: 'strike',
        level: 1,
      },
      {
        id: 'alliance-agni-vishasura-0',
        giver: 'agni',
        side: 'deva',
        kind: 'alliance',
        pair: ['agni', 'vishasura'],
        name: 'Hellfire',
        text: 'Burning foes you strike are also weakened.',
        rarity: 'epic',
        level: 1,
      },
    ],
  },
  'offer-soma': {
    offerKind: 'soma',
    offer: [
      {
        id: 'indra-strike',
        giver: 'indra',
        side: 'deva',
        kind: 'slot',
        name: 'Vajra Strike',
        text: 'Your strikes call down lightning that leaps to 2 more foes.',
        rarity: 'rare',
        slot: 'strike',
        level: 2,
        levelTo: 3,
        soma: true,
      },
      {
        id: 'agni-dash',
        giver: 'agni',
        side: 'deva',
        kind: 'slot',
        name: 'Ember Step',
        text: 'Your dash leaves a trail of fire.',
        rarity: 'common',
        slot: 'dash',
        level: 1,
        levelTo: 2,
        soma: true,
      },
      {
        id: 'vishasura-passive0',
        giver: 'vishasura',
        side: 'asura',
        kind: 'passive',
        name: 'Thick Hide',
        text: 'Take 8% less damage.',
        rarity: 'epic',
        level: 3,
        levelTo: 4,
        soma: true,
      },
    ],
  },
  rack: {
    forge: {
      weapons: [
        {
          id: 'khadga',
          name: 'Khadga',
          unlocked: true,
          equipped: true,
          price: 0,
        },
        {
          id: 'gada',
          name: 'Gada',
          unlocked: false,
          equipped: false,
          price: 3,
        },
        {
          id: 'dhanush',
          name: 'Dhanush',
          unlocked: false,
          equipped: false,
          price: 4,
        },
        {
          id: 'chakra',
          name: 'Chakra',
          unlocked: false,
          equipped: false,
          price: 5,
        },
        {
          id: 'urumi',
          name: 'Urumi',
          unlocked: false,
          equipped: false,
          price: 6,
        },
        {
          id: 'katar',
          name: 'Katar',
          unlocked: false,
          equipped: false,
          price: 8,
        },
      ],
      ashtadhatu: 3,
    },
  },
  dead: {
    summary: {
      realm: 'paataala',
      depth: 2,
      chambers: 1,
      kills: 9,
      punya: 11,
      gold: 64,
      time: 143,
    },
  },
  'slice-end': {
    summary: {
      realm: 'paataala',
      depth: 3,
      chambers: 3,
      kills: 21,
      punya: 26,
      gold: 152,
      ashtadhatu: 1,
      time: 412,
    },
  },
};

export function installUiDebug(game, setPatch) {
  if (typeof window === 'undefined' || !window.__eternalwars?.debug) return () => {};
  const ctx = game.ctx;
  const ui = {
    /** Pretend the player uses 'kb' | 'pad' | 'touch' (glyphs, touch controls). */
    device: (d) => setDevice(d),
    /** Merge keys into the UI's snapshot (sample data); null clears. */
    show(patch) {
      setPatch(patch || null);
    },
    demo(name) {
      setPatch(null);
      if (ctx.state.menu === 'dialogue' && name && !name.startsWith('dialogue')) ctx.dialogue?.skip?.(); // the hall's greeting
      if (!name) {
        if (ctx.state.menu) ctx.closeMenu();
        return;
      }
      if (name === 'descent' || name === 'rebirth' || name === 'chamber') return ctx.transition?.(name, () => {});
      if (name === 'toast') {
        ctx.toast('+12 Punya', { tone: 'gold' });
        ctx.emit('run:blessing', { blessing: SAMPLE.offer.offer[0], replaced: null });
        return ctx.toast('The door of Agni opens', { tone: 'info' });
      }
      if (name === 'realm-card') return ctx.emit('transition', { kind: 'descent', phase: 'in', duration: 0.6, realm: 'paataala' });
      if (name === 'cleared') return ctx.emit('run:cleared', { depth: 2, chambers: 2, punya: 12, gold: 30 });
      if (name === 'hurt') return ctx.emit('player-hurt', { amount: 18, hp: 60 });
      if (name === 'kit') return setPatch({ ...SAMPLE.hud, __kit: true });
      if (name === 'motion' || name.startsWith('motion:')) return setPatch({ ...SAMPLE.hud, __motion: Date.now(), __motionGiver: name.split(':')[1] || 'agni' }); // the motion lab, replayed on every call
      const menu = name.startsWith('dialogue') ? 'dialogue' : name.startsWith('offer') ? 'offer' : name === 'hud' ? null : name;
      setPatch({ ...SAMPLE.hud, ...(SAMPLE[name] || {}) });
      if (menu) ctx.openMenu(menu);
      else if (ctx.state.menu) ctx.closeMenu();
    },
  };
  window.__eternalwars.debug.ui = ui;
  return () => {
    if (window.__eternalwars?.debug?.ui === ui) delete window.__eternalwars.debug.ui;
  };
}
