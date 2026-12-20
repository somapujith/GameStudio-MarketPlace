// The title screen (UI agent), snap.phase === 'title': the painted key art full-bleed (concept 12: the prince between the Asura lord and
// Indra), the Eternal Wars wordmark over a brush stroke, Begin (ctx.run.toHall()) and Settings. Enter / gamepad A begins.
import { useRef } from 'react';
import { BrushUnderline } from './Brush.jsx';
import { Icon } from './Icons.jsx';
import { Glyph } from './Glyph.jsx';
import { TITLE_BG } from './art.js';
import { useMenuInput } from './useMenuInput.js';
import { flushInput } from './flush.js';
import './title.css';

export function Wordmark({ className = '' }) {
  return (
    <h1 className={`ew-wordmark ${className}`} aria-label="Eternal Wars">
      <span className="ew-wordmark-a" aria-hidden="true">
        Eternal
      </span>
      <span className="ew-wordmark-b" aria-hidden="true">
        Wars
      </span>
      <BrushUnderline className="ew-wordmark-stroke" />
    </h1>
  );
}

export default function Title({ game, device, active = true, onSettings }) {
  const root = useRef(null);
  const ctx = game.ctx;
  const begin = () => {
    ctx.emit?.('ui:begin', {});
    flushInput(ctx); // the Enter that clicked Begin is also queued as 'interact' in the core
    ctx.run?.toHall?.();
  };
  useMenuInput({ game, menu: null, rootRef: root, active });
  return (
    <div className="ew-title" ref={root}>
      <div className="ew-title-bg" style={{ backgroundImage: `url(${TITLE_BG})` }} />
      <div className="ew-title-scrim" />
      <div className="ew-title-main">
        <Wordmark />
        <p className="ew-title-kicker">Fight up through the realms of the afterlife</p>
        <div className="ew-title-actions">
          <button type="button" className="ew-btn is-coral ew-title-begin" onClick={begin} data-autofocus data-ui="begin">
            <span>Begin</span>
            {device !== 'touch' && <Glyph action="confirm" device={device} />}
          </button>
          <button type="button" className="ew-btn is-ghost" onClick={onSettings} data-ui="title-settings">
            <Icon name="gear" size="1.05em" />
            <span>Settings</span>
          </button>
        </div>
      </div>
      <p className="ew-title-foot">Jalebi Games</p>
    </div>
  );
}
