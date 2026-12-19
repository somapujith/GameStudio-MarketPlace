// STAND-IN (lead) until the UI agent replaces this folder: a title card, a text HUD, the prompt and a pause card.
import './ew.css';

export default function UiRoot({ game, snap }) {
  if (!snap) return null;
  const { ctx } = game;
  if (snap.phase === 'title') {
    return (
      <div className="ew-title">
        <h1>Eternal Wars</h1>
        <button type="button" onClick={() => ctx.run.toHall()}>Begin</button>
      </div>
    );
  }
  return (
    <div className="ew-ui">
      <div className="ew-hud">
        <span>HP {snap.hp}/{snap.maxHp}</span> <span>Gems {snap.gems}/{snap.gemMax}</span> <span>{snap.realmName} {snap.depth || ''}</span>{' '}
        <span>{snap.fps} fps</span>
      </div>
      {snap.prompt && (
        <div className="ew-prompt">
          <kbd>{snap.prompt.key}</kbd> {snap.prompt.text}
        </div>
      )}
      {snap.menu === 'pause' && (
        <div className="ew-pause">
          <h2>Paused</h2>
          <button type="button" onClick={() => ctx.closeMenu()}>Resume</button>
        </div>
      )}
    </div>
  );
}
