// Menu exits (UI agent): when a menu closes, UiRoot keeps it mounted for EXIT_MS with frozen data inside <MenuLeaving value={true}>
// so it can fade out; useMenuInput reads the context and lets go of the keyboard / pad at once (a leaving menu never acts).
import { createContext } from 'react';

export const MenuLeaving = createContext(false);
export const EXIT_MS = 200;
