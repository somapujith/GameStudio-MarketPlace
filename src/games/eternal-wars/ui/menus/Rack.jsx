// The weapon rack (UI agent), menu 'rack': Mayasura's forge with all six weapons. Snapshot `forge { weapons: [{ id, name, unlocked,
// equipped, price, playable? }], ashtadhatu }` (completed from the design data when keys are missing). Equip -> ctx.run.equip(id),
// Unlock -> ctx.run.unlock(id). Slice 1 plays the Khadga only: the others show their price and "Coming soon". Esc / B closes.
import { useRef, useState } from 'react';
import { Icon } from '../Icons.jsx';
import { forgeView, fmtNum, weaponAction } from '../format.js';
import { useMenuInput } from '../useMenuInput.js';
import { CloseButton, MenuTitle, Panel } from './Frame.jsx';

const STATE_LABEL = { equipped: 'Equipped', equip: 'Ready', unlock: 'Locked', short: 'Locked', soon: 'Coming soon' };

function Price({ value }) {
  return (
    <span className="ew-price">
      <Icon name="ashtadhatu" size="1.2em" />
      {fmtNum(value)}
    </span>
  );
}

function ActionButton({ w, act, ashtadhatu, onEquip, onUnlock }) {
  switch (act) {
    case 'equipped':
      return (
        <button type="button" className="ew-btn ew-rack-act" disabled>
          <Icon name="check" size="1em" /> Equipped
        </button>
      );
    case 'equip':
      return (
        <button type="button" className="ew-btn is-coral ew-rack-act" onClick={() => onEquip(w)} data-ui={`equip-${w.id}`}>
          Equip the {w.name}
        </button>
      );
    case 'unlock':
      return (
        <button type="button" className="ew-btn is-coral ew-rack-act" onClick={() => onUnlock(w)} data-ui={`unlock-${w.id}`}>
          Unlock for <Price value={w.price} />
        </button>
      );
    case 'short':
      return (
        <button type="button" className="ew-btn ew-rack-act" disabled>
          Needs <Price value={w.price} /> ({fmtNum(Math.max(0, w.price - ashtadhatu))} more)
        </button>
      );
    default:
      return (
        <button type="button" className="ew-btn ew-rack-act" disabled>
          <Icon name="lock" size="1em" /> Coming soon
        </button>
      );
  }
}

export default function Rack({ game, snap, device }) {
  const ctx = game.ctx;
  const root = useRef(null);
  const { weapons, ashtadhatu } = forgeView(snap);
  const [selId, setSel] = useState(() => (weapons.find((w) => w.equipped) || weapons[0]).id);
  const sel = weapons.find((w) => w.id === selId) || weapons[0];
  const act = weaponAction(sel, ashtadhatu);
  const close = () => {
    if (ctx.state?.menu === 'rack') ctx.closeMenu();
  };
  useMenuInput({
    game,
    menu: 'rack',
    rootRef: root,
    onBack: close,
    onMove: (el) => {
      if (el.dataset.weapon) setSel(el.dataset.weapon);
    },
  });

  const equip = (w) => {
    ctx.run?.equip?.(w.id);
    ctx.emit?.('ui:equip', { id: w.id });
  };
  const unlock = (w) => {
    const ok = ctx.run?.unlock?.(w.id);
    ctx.emit?.('ui:unlock', { id: w.id, ok: ok !== false });
  };

  return (
    <div className="ew-menu ew-rack" ref={root}>
      <Panel className="ew-rack-panel" variant={2}>
        <div className="ew-rack-head">
          <MenuTitle title="The weapon rack" sub="Mayasura forges six weapons for the prince." />
          <div className="ew-rack-bank" title="Ashtadhatu, the sacred eight-metal alloy">
            <Icon name="ashtadhatu" size="1.6em" />
            <span>
              <b>{fmtNum(ashtadhatu)}</b> Ashtadhatu
            </span>
          </div>
          <CloseButton onClick={close} device={device} />
        </div>
        <div className="ew-rack-body">
          <div className="ew-rack-grid" role="listbox" aria-label="Weapons">
            {weapons.map((w) => {
              const a = weaponAction(w, ashtadhatu);
              return (
                <button
                  key={w.id}
                  type="button"
                  role="option"
                  aria-selected={w.id === sel.id}
                  className={`ew-wtile is-${a} ${w.id === sel.id ? 'is-sel' : ''}`}
                  onFocus={() => setSel(w.id)}
                  onClick={() => setSel(w.id)}
                  data-autofocus={w.id === selId ? '' : undefined}
                  data-ui={`weapon-${w.id}`}
                  data-weapon={w.id}
                >
                  <span className="ew-wtile-icon">
                    <Icon name={w.id} size="100%" />
                  </span>
                  <span className="ew-wtile-name">{w.name}</span>
                  <span className="ew-wtile-state">{w.unlocked || w.equipped ? STATE_LABEL[a] : <Price value={w.price} />}</span>
                  {!w.unlocked && <Icon name="lock" size="0.95em" className="ew-wtile-lock" />}
                </button>
              );
            })}
          </div>
          <div className="ew-rack-detail" aria-live="polite">
            <div className="ew-rack-big">
              <Icon name={sel.id} size="100%" />
            </div>
            <h3 className="ew-rack-name">{sel.name}</h3>
            <p className="ew-rack-what">{sel.what}</p>
            <p className="ew-rack-short">{sel.short}</p>
            <ul className="ew-rack-facts">
              <li>{sel.plays}</li>
              <li>{sel.moves}</li>
            </ul>
            {!sel.playable && <p className="ew-rack-soon">Mayasura is still forging this one. Coming soon.</p>}
            <ActionButton w={sel} act={act} ashtadhatu={ashtadhatu} onEquip={equip} onUnlock={unlock} />
          </div>
        </div>
      </Panel>
    </div>
  );
}
