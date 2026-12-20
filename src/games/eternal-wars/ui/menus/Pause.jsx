// The pause menu (UI agent), menu 'pause': Resume, Settings, Return to the hall (in a run, asks once), Leave the game (-> its page).
// Esc / P / Start close it (the core does that); B closes it here.
import { useRef, useState } from 'react';
import { Icon } from '../Icons.jsx';
import { realmLabel } from '../format.js';
import { useMenuInput } from '../useMenuInput.js';
import { MenuTitle, Panel, leaveGame } from './Frame.jsx';

export const inRun = (snap) => !!snap && !['title', 'hall'].includes(snap.phase) && !!snap.realm && snap.realm !== 'hall';

/** Leave the run for the hall: the run's abandon() when it has one, else toHall(). */
export function returnToHall(ctx) {
  if (ctx.state?.menu) ctx.closeMenu?.();
  if (typeof ctx.run?.abandon === 'function') ctx.run.abandon();
  else ctx.run?.toHall?.();
}

export default function Pause({ game, snap, onSettings, onLeave = leaveGame }) {
  const ctx = game.ctx;
  const root = useRef(null);
  const [confirm, setConfirm] = useState(false);
  const resume = () => {
    if (ctx.state?.menu === 'pause') ctx.closeMenu();
  };
  useMenuInput({ game, menu: 'pause', rootRef: root, onBack: resume });
  const where = realmLabel(snap);
  const run = inRun(snap);
  return (
    <div className="ew-menu ew-pause" ref={root}>
      <Panel className="ew-pause-panel" variant={3}>
        <MenuTitle title="Paused" sub={[where.title, where.sub].filter(Boolean).join(' · ')} />
        <div className="ew-pause-list">
          <button type="button" className="ew-btn is-coral" onClick={resume} data-autofocus data-ui="resume">
            Resume
          </button>
          <button type="button" className="ew-btn is-ghost" onClick={onSettings} data-ui="settings">
            <Icon name="gear" size="1em" /> Settings
          </button>
          {run && (
            <button
              type="button"
              className={`ew-btn is-ghost ${confirm ? 'is-confirm' : ''}`}
              onClick={() => (confirm ? returnToHall(ctx) : setConfirm(true))}
              onBlur={() => setConfirm(false)}
              data-ui="return-hall"
            >
              {confirm ? 'Abandon this run? Press again' : 'Return to the hall'}
            </button>
          )}
          <button type="button" className="ew-btn is-ghost" onClick={() => onLeave()} data-ui="leave">
            Leave the game
          </button>
        </div>
      </Panel>
    </div>
  );
}
