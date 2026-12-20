// Eternal Wars: constants shared by every part of the game (lead). See ARCHITECTURE.md for the conventions.
export const GAME_ID = 'eternal-wars';
export const STEP = 1 / 60; // fixed simulation step (s)
export const SNAPSHOT_HZ = 10; // UI snapshot rate
export const INPUT_BUFFER_S = 0.12; // a press survives this long if the sim cannot take it yet (hitstop, busy)

/**
 * The fixed isometric view: the camera looks down 30 degrees from the horizontal (a floor circle reads as a 2:1 ellipse), turned 45 degrees
 * about the vertical so it sits toward +x +z looking at -x -z (the floor grid reads as 2:1 diamonds). Screen-up on the floor is VIEW_FWD,
 * screen-right is VIEW_RIGHT. Input is screen-relative (input.js turns it by VIEW_YAW); render/camera.js and the arenas use the same numbers.
 */
export const VIEW_YAW = Math.PI / 4;
export const VIEW_PITCH = Math.PI / 6;
export const VIEW_RIGHT = Object.freeze({ x: Math.cos(VIEW_YAW), z: -Math.sin(VIEW_YAW) });
export const VIEW_FWD = Object.freeze({ x: -Math.sin(VIEW_YAW), z: -Math.cos(VIEW_YAW) });
/** A screen-relative direction (sx right, sz down, as from WASD or a stick) -> the world floor direction. */
export function screenToWorldDir(sx, sz, out = { x: 0, z: 0 }) {
  out.x = sx * VIEW_RIGHT.x - sz * VIEW_FWD.x;
  out.z = sx * VIEW_RIGHT.z - sz * VIEW_FWD.z;
  return out;
}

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
