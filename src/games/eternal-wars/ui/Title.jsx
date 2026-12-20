// The title screen (UI agent), snap.phase === 'title': the painted key art full-bleed with a slow push-in, a lacquer scrim rising from
// the bottom, the Eternal Wars wordmark (gilded Eczar with the Devanagari title over it, a flourish and the kicker), and a column of
// plates: Begin (ctx.run.toHall()) and Settings. Enter / gamepad A begins; arrows / d-pad move.
import { useRef } from 'react';
import { Icon } from './Icons.jsx';
import { Glyph } from './Glyph.jsx';
import { TITLE_BG } from './art.js';
import { useMenuInput } from './useMenuInput.js';
import { flushInput } from './flush.js';
import { Divider, Plate } from './kit/Kit.jsx';
import { Corner } from './kit/Ornaments.jsx';
import { uiSound } from './kit/sound.js';
import './title.css';

export function Wordmark({ className = '' }) {
  return (
    <h1 className={`ew-wordmark ${className}`} aria-label="Eternal Wars">
      <span className="ew-wordmark-deva" aria-hidden="true" lang="sa">
        अनन्त युद्ध
      </span>
      <span className="ew-wordmark-a" aria-hidden="true">
        Eternal
      </span>
      <span className="ew-wordmark-b" aria-hidden="true">
        Wars
      </span>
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
      <span className="ew-title-corners" aria-hidden="true">
        <Corner className="is-tl" />
        <Corner className="is-tr" />
        <Corner className="is-bl" />
        <Corner className="is-br" />
      </span>
      <div className="ew-title-main">
        <Wordmark />
        <Divider className="ew-title-div" />
        <p className="ew-title-kicker">Fight up through the realms of the afterlife</p>
        <div className="ew-title-actions">
          <Plate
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
          <Plate
            tone="quiet"
            className="ew-title-settings"
            onClick={onSettings}
            data-ui="title-settings"
            icon={<Icon name="gear" size="1em" />}
          >
            Settings
          </Plate>
        </div>
      </div>
      <p className="ew-title-foot">Jalebi Games</p>
    </div>
  );
}
