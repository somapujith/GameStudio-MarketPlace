// Menu exits (UI agent): when a menu closes, UiRoot keeps it mounted for EXIT_MS with frozen data inside <MenuLeaving value={true}>
// so it can fade out; useMenuInput reads the context and lets go of the keyboard / pad at once (a leaving menu never acts).
import { createContext } from 'react';

export const MenuLeaving = createContext(false);
export const EXIT_MS = 200;
/**
 * How long each menu stays mounted after it closes (its exit animation; kit/MOTION.md rule 2: control has already returned).
 * A screen whose exit plays more than a fade (the boon choice: the chosen card, the ink pulling back) lists its time here.
 */
export const EXIT_MS_BY_MENU = Object.freeze({ offer: 440, rack: 240, dead: 260, 'slice-end': 260 });
export const exitMsFor = (menu) => EXIT_MS_BY_MENU[menu] ?? EXIT_MS;
