// The title screen (UI agent), snap.phase === 'title': the painted key art full-bleed with a slow push-in, darkened at the foot, the
// Eternal Wars wordmark (Eczar with the Devanagari title over it, a painted divider and a line), and two plates: Begin
// (ctx.run.toHall()) and Settings. Enter / gamepad A begins; arrows / d-pad move.
import { useRef } from 'react';
import { Glyph } from './Glyph.jsx';
import { ART, TITLE_BG } from './art.js';
import { useMenuInput } from './useMenuInput.js';
import { flushInput } from './flush.js';
import { Divider, Plate } from './kit/Kit.jsx';
import { uiSound } from './kit/sound.js';
import './title.css';

export function Wordmark({ className = '' }) {
  // the painted logo (assets-source/eternal-wars/keyart/logo-a.png, cut out): carved gold with the Devanagari title
  return (
    <h1 className={`ew-wordmark is-painted ${className}`} aria-label="Eternal Wars">
      <img className="ew-wordmark-img" src={`${ART}/logo.webp`} alt="" draggable="false" />
    </h1>
  );
}

export default function Title({ game, device, active = true, onSettings }) {
  const root = useRef(null);
  const ctx = game.ctx;
  const begin = () => {
    ctx.emit?.('ui:begin', {});
    uiSound(ctx, 'reward', { el: 'begin' });
    flushInput(ctx); // the Enter that clicked Begin is also queued as 'interact' in the core
    ctx.run?.toHall?.();
  };
  useMenuInput({ game, menu: null, rootRef: root, active });
  return (
    <div className="ew-title" ref={root}>
      <div className="ew-title-bg ew-anim-loop" style={{ backgroundImage: `url(${TITLE_BG})` }} />
      <div className="ew-title-scrim" />
      <div className="ew-title-main">
        <Wordmark />
        <Divider size="l" className="ew-title-div" />
        <p className="ew-title-kicker">Fight up through the realms of the afterlife</p>
        <div className="ew-title-actions">
          <Plate
            tone="quiet"
            size="lg"
            className="ew-title-begin"
            onClick={begin}
            data-autofocus
            data-ui="begin"
            data-sound="none"
            glyph={device !== 'touch' ? <Glyph action="confirm" device={device} /> : null}
          >
            Begin
          </Plate>
          <Plate tone="quiet" size="lg" className="ew-title-settings" onClick={onSettings} data-ui="title-settings">
            Settings
          </Plate>
        </div>
      </div>
      <p className="ew-title-foot">Jalebi Games</p>
    </div>
  );
}
