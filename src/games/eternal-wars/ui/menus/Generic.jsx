// A menu the UI does not know yet (a station another part opened): a small gilded card with Close, so the player is never stuck paused.
import { useRef } from 'react';
import { useMenuInput } from '../useMenuInput.js';
import { Frame } from '../kit/Kit.jsx';
import { CloseButton, MenuTitle } from './Frame.jsx';

const TITLES = {
  wheel: 'The Wheel of Karma',
  mirror: 'The mirror',
  records: 'The book of deeds',
  court: 'The court of Yama',
};

export default function Generic({ game, name, device }) {
  const root = useRef(null);
  const close = () => {
    if (game.ctx.state?.menu === name) game.ctx.closeMenu();
  };
  useMenuInput({ game, menu: name, rootRef: root, onBack: close });
  return (
    <div className="ew-menu ew-generic" ref={root}>
      <div className="ew-scrim" />
      <Frame className="ew-generic-panel ew-anim" crest>
        <MenuTitle kicker="Not yet" title={TITLES[name] || 'Sealed'} sub="This awakens soon." />
        <CloseButton onClick={close} device={device} />
      </Frame>
    </div>
  );
}
