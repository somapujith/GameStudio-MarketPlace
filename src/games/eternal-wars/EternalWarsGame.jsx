// The Eternal Wars screen (lead): a full-screen canvas + the React UI on top. The game (game/Game.js) never touches React;
// it publishes a snapshot ~10x a second and events on game.on(fn). The UI (ui/index.jsx, UI agent) renders from those.
import { useEffect, useRef, useState } from 'react';
import '@fontsource-variable/bricolage-grotesque';
import { createGame } from './game/Game.js';
import UiRoot from './ui/index.jsx';

const wantDebug = () => import.meta.env.DEV || new URLSearchParams(location.search).has('debug');

export default function EternalWarsGame() {
  const canvasRef = useRef(null);
  const [game, setGame] = useState(null);
  const [snap, setSnap] = useState(null);
  const [failed, setFailed] = useState(null);

  useEffect(() => {
    let g = null;
    try {
      g = createGame({ canvas: canvasRef.current, onSnapshot: setSnap, debug: wantDebug() });
      g.start();
      setGame(g);
      setSnap(g.snapshot());
    } catch (err) {
      console.error('[eternal-wars] failed to start', err);
      setFailed(String(err?.message || err));
    }
    return () => g?.dispose();
  }, []);

  return (
    <div className="ew-screen" style={{ position: 'fixed', inset: 0, overflow: 'hidden', background: '#18152f', touchAction: 'none', userSelect: 'none' }}>
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
      {game && <UiRoot game={game} snap={snap} />}
      {failed && (
        <div style={{ position: 'fixed', inset: 0, display: 'grid', placeContent: 'center', color: '#ffe998', textAlign: 'center' }}>
          <h1>Eternal Wars could not start</h1>
          <p>{failed}</p>
        </div>
      )}
    </div>
  );
}
