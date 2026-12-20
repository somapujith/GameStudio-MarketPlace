// The death screen (UI agent), menu 'dead': "Yama awaits" with the run's chambers, foes, Punya and time; Return to Yama -> ctx.run.toHall().
// Also the slice-end card (menu 'slice-end'): "To be continued", what was earned, Return to the hall.
import { useRef } from 'react';
import { fellWhere, summaryStats } from '../format.js';
import { useMenuInput } from '../useMenuInput.js';
import { MenuTitle, Panel, Stats } from './Frame.jsx';

/** Back to the hall from a finished run; closes the menu unless the run already moved on. */
export function backToHall(ctx, menu) {
  ctx.emit?.('ui:return-hall', { from: menu });
  ctx.run?.toHall?.();
  if (ctx.state?.menu === menu) ctx.closeMenu?.();
}

export default function Dead({ game, snap }) {
  const root = useRef(null);
  useMenuInput({ game, menu: 'dead', rootRef: root });
  return (
    <div className="ew-menu ew-dead" ref={root}>
      <div className="ew-dead-wash" />
      <Panel className="ew-end-panel" variant={0}>
        <MenuTitle title="Yama awaits" sub={`You fell in ${fellWhere(snap)}. The pool of rebirth calls you back.`} />
        <Stats rows={summaryStats(snap)} />
        <p className="ew-end-note">You keep the Punya you earned. Spend it in the hall, then try again.</p>
        <button type="button" className="ew-btn is-coral ew-end-btn" onClick={() => backToHall(game.ctx, 'dead')} data-autofocus data-ui="return-yama">
          Return to Yama
        </button>
      </Panel>
    </div>
  );
}

export function SliceEnd({ game, snap }) {
  const root = useRef(null);
  useMenuInput({ game, menu: 'slice-end', rootRef: root });
  return (
    <div className="ew-menu ew-sliceend" ref={root}>
      <Panel className="ew-end-panel" variant={2}>
        <MenuTitle title="To be continued" sub="Beyond the sealed gate, the gatekeeper of Paataala waits. The way is not open yet." />
        <Stats rows={summaryStats(snap)} />
        <p className="ew-end-note">The next realm is being forged. Everything you earned is kept.</p>
        <button type="button" className="ew-btn is-coral ew-end-btn" onClick={() => backToHall(game.ctx, 'slice-end')} data-autofocus data-ui="return-hall">
          Return to the hall
        </button>
      </Panel>
    </div>
  );
}
