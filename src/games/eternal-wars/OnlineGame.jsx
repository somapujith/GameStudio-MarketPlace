// Eternal Wars online game screen: EMPTY PLACEHOLDER. The real screen joins the room from useParams().code
// (docs/ADDING_A_GAME.md section 1); until then anyone who reaches this route sees the friendly "coming soon" card.
import Unavailable from '@/platform/game/Unavailable.jsx';
import { GAME_ID, GAME_NAME } from '@shared/eternal-wars/catalog.js';

export default function EternalWarsGame() {
  return <Unavailable reason="soon" game={{ id: GAME_ID, name: GAME_NAME }} fullscreen />;
}
