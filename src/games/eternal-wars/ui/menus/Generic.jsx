// A menu the UI does not know yet (a station another part opened): a small gilded card with Close, so the player is never stuck paused.
// It arrives and leaves like every panel (menus/Frame.jsx InkPanel).
import { useContext, useRef } from 'react';
import { useMenuInput } from '../useMenuInput.js';
import { MenuLeaving } from '../menuExit.js';
import { BEAT } from '../kit/motion.js';
import Ambient from '../kit/Ambient.jsx';
import { CloseButton, InkPanel, MenuTitle, motionEnv, useMenuSwap } from './Frame.jsx';

const TITLES = {
  wheel: 'The Wheel of Karma',
  mirror: 'The mirror',
  records: 'The book of deeds',
  court: 'The court of Yama',
};

export default function Generic({ game, name, device }) {
  const root = useRef(null);
  const leaving = useContext(MenuLeaving);
  const swap = useMenuSwap();
  const { reduced, tier } = motionEnv(game.ctx);
  const close = () => {
    if (game.ctx.state?.menu === name) game.ctx.closeMenu();
  };
  useMenuInput({ game, menu: name, rootRef: root, onBack: close, inputOpen: BEAT.inputOpen });
  return (
    <div className={`ew-menu ew-generic is-inkexit ${leaving ? 'is-leaving' : ''} ${swap ? 'is-swap' : ''}`} ref={root}>
      <div className="ew-scrim" />
      {!reduced && (
        <div className="ew-menu-ambient">
          <Ambient preset="menu" tier={tier} seed={29} />
        </div>
      )}
      <InkPanel kind="burst-c" boxClass="ew-generic-box" className="ew-generic-panel">
        <MenuTitle title={TITLES[name] || 'Sealed'} sub="This awakens soon." />
        <CloseButton onClick={close} device={device} />
      </InkPanel>
    </div>
  );
}
