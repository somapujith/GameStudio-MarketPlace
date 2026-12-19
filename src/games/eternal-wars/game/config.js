// Eternal Wars: constants shared by every part of the game (lead). See ARCHITECTURE.md for the conventions.
export const GAME_ID = 'eternal-wars';
export const STEP = 1 / 60; // fixed simulation step (s)
export const SNAPSHOT_HZ = 10; // UI snapshot rate
export const INPUT_BUFFER_S = 0.12; // a press survives this long if the sim cannot take it yet (hitstop, busy)

/** three.js rotation.y that turns a model built facing +z toward the unit facing (fx, fz). */
export const rotYFor = (fx, fz) => Math.atan2(fx, fz);

export const REALMS = Object.freeze({
  hall: { id: 'hall', name: 'Hall of Yama' },
  paataala: { id: 'paataala', name: 'Paataala' },
  mahatala: { id: 'mahatala', name: 'Mahatala' },
  svarga: { id: 'svarga', name: 'Svarga' },
});
export const REALM_ORDER = Object.freeze(['paataala', 'mahatala', 'svarga']);

/** The base palette (concept art): indigo shadows, coral, peach and gold light. */
export const PALETTE = Object.freeze({ indigo: '#18152f', coral: '#ff5367', peach: '#ffce94', gold: '#ffe998' });
