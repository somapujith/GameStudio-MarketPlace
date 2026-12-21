// The weapon rack (UI agent), menu 'rack': Mayasura's forge with all six weapons. Snapshot `forge { weapons: [{ id, name, unlocked,
// equipped, price, playable? }], ashtadhatu }` (completed from the design data when keys are missing). Equip -> ctx.run.equip(id),
// Unlock -> ctx.run.unlock(id). Slice 1 plays the Khadga only: the others show their price and "Coming soon". Esc / B closes.
// Mayasura stands at the left; the panel holds six carved niches (painted weapons; locked ones are dark silhouettes with a price)
// and the chosen weapon large on a sunburst, with its Devanagari name and meaning, what it does, a speed / reach / weight feel and
// the action plate. Equipping stamps an "Equipped" seal; a price you cannot pay shakes and sounds 'error'.
// Motion (kit/MOTION.md): Mayasura steps in from dark (150 ms, a 20 px slide) and breathes; the panel lands in ink from his side
// (blot, reveal, leaf, flecks) with every niche in it (no stagger); embers rise from the forge behind it (one ambient canvas). A niche
// you are on lifts 1.05x / 3 px with gold flecks drifting off its edges; the chosen weapon floats and sways on its sunburst; equipping
// stamps the seal with one leaf frame in the weapon's own shape and flecks; a locked weapon refuses (red flash, shake, 'error').
import { useContext, useRef, useState } from 'react';
import { Icon } from '../Icons.jsx';
import { Glyph } from '../Glyph.jsx';
import { ART, paletteVars } from '../art.js';
import { forgeView, fmtNum, weaponAction } from '../format.js';
import { useMenuInput } from '../useMenuInput.js';
import { MenuLeaving } from '../menuExit.js';
import { ArtIcon, Divider, Halo, Pips, Plate, Success, idleStyle, refuse } from '../kit/Kit.jsx';
import Ambient from '../kit/Ambient.jsx';
import { Flecks, Leaf } from '../kit/ink.js';
import { BEAT, useCountUp } from '../kit/motion.js';
import { iconUrl } from '../kit/icons.js';
import { uiSound } from '../kit/sound.js';
import { InkPanel, motionEnv, useMenuSwap } from './Frame.jsx';
import './rack.css';
import './fit.css';

const STATE_LABEL = {
  equipped: 'Equipped',
  equip: 'Ready',
  unlock: 'Locked',
  short: 'Locked',
  soon: 'Coming soon',
};
const FEEL = [
  ['speed', 'Speed'],
  ['reach', 'Reach'],
  ['weight', 'Weight'],
];

function Price({ value }) {
  return (
    <span className="ew-price">
      <span className="ew-price-icon">
        <ArtIcon url={iconUrl('currency', 'ashtadhatu')} fallback={<Icon name="ashtadhatu" size="100%" />} />
      </span>
      <b className="ew-num">{fmtNum(value)}</b>
    </span>
  );
}

function WeaponArt({ id, locked }) {
  return (
    <span className={`ew-weapon-art ${locked ? 'is-locked' : ''}`}>
      <ArtIcon url={iconUrl('weapons', id)} fallback={<Icon name={id} size="100%" />} />
    </span>
  );
}

function ActionPlate({ w, act, ashtadhatu, onEquip, onUnlock, onShort }) {
  switch (act) {
    case 'equipped':
      return (
        <Plate className="ew-rack-act is-state" disabled>
          Equipped
        </Plate>
      );
    case 'equip':
      return (
        <Plate className="ew-rack-act" onClick={() => onEquip(w)} data-ui={`equip-${w.id}`} data-sound="none">
          Equip the {w.name}
        </Plate>
      );
    case 'unlock':
      return (
        <Plate className="ew-rack-act" onClick={() => onUnlock(w)} data-ui={`unlock-${w.id}`} data-sound="none">
          Unlock for <Price value={w.price} />
        </Plate>
      );
    case 'short':
      return (
        <Plate className="ew-rack-act is-short" onClick={() => onShort(w)} data-ui={`short-${w.id}`} data-sound="error">
          Needs <Price value={w.price} />
          <span className="ew-rack-more">({fmtNum(Math.max(0, w.price - ashtadhatu))} more)</span>
        </Plate>
      );
    default:
      return (
        <Plate className="ew-rack-act" disabled>
          Coming soon
        </Plate>
      );
  }
}

const PANEL_FLECKS = [
  { n: 9, seed: 21, x: '3%', y: '4%', dir: -140 },
  { n: 7, seed: 22, x: '97%', y: '96%', dir: 35 },
];

export default function Rack({ game, snap, device }) {
  const ctx = game.ctx;
  const root = useRef(null);
  const actRow = useRef(null);
  const bank = useRef(null);
  const leaving = useContext(MenuLeaving);
  const swap = useMenuSwap();
  const { reduced, tier } = motionEnv(ctx);
  const { weapons, ashtadhatu } = forgeView(snap);
  const [selId, setSel] = useState(() => (weapons.find((w) => w.equipped) || weapons[0]).id);
  const [stamp, setStamp] = useState(null);
  const sel = weapons.find((w) => w.id === selId) || weapons[0];
  const act = weaponAction(sel, ashtadhatu);
  // the bank counts down when a weapon is bought (not on open: it starts from what it shows)
  useCountUp(bank, ashtadhatu, { from: ashtadhatu, reduced, fmt: fmtNum, onTick: () => uiSound(ctx, 'tick') });
  const close = () => {
    if (ctx.state?.menu === 'rack') ctx.closeMenu();
  };
  useMenuInput({
    game,
    menu: 'rack',
    rootRef: root,
    onBack: close,
    inputOpen: BEAT.inputOpen,
    onMove: (el) => {
      if (el.dataset.weapon) setSel(el.dataset.weapon);
    },
  });

  const equip = (w) => {
    ctx.run?.equip?.(w.id);
    ctx.emit?.('ui:equip', { id: w.id });
    uiSound(ctx, 'reward', { el: `equip-${w.id}` });
    setStamp({ id: w.id, key: performance.now(), word: 'Equipped' });
  };
  const unlock = (w) => {
    const ok = ctx.run?.unlock?.(w.id);
    ctx.emit?.('ui:unlock', { id: w.id, ok: ok !== false });
    uiSound(ctx, ok === false ? 'error' : 'reward', { el: `unlock-${w.id}` });
    if (ok === false) refuse(actRow.current);
    else setStamp({ id: w.id, key: performance.now(), word: 'Forged' });
  };
  const bankBox = useRef(null);
  // cannot afford it: the row shakes red and so does the bank it is short of (the plate itself sounds 'error', data-sound)
  const short = () => {
    refuse(actRow.current);
    refuse(bankBox.current);
  };
  const pickTile = (w, el) => {
    // a second press on a weapon you cannot take yet refuses (the action plate below says why)
    if (w.id === selId && !w.unlocked && !w.equipped) {
      refuse(el);
      uiSound(ctx, 'error', { el: `weapon-${w.id}` });
    }
    setSel(w.id);
  };
  const stamped = stamp?.id === sel.id ? stamp : null;
  const art = iconUrl('weapons', sel.id);

  return (
    <div className={`ew-menu ew-rack is-inkexit ${leaving ? 'is-leaving' : ''} ${swap ? 'is-swap' : ''}`} ref={root} style={paletteVars('mayasura')}>
      <div className="ew-scrim" />
      <div className="ew-rack-wash" aria-hidden="true" />
      {!reduced && (
        <div className="ew-rack-ambient">
          <Ambient preset="menu" giver="mayasura" tier={tier} seed={13} />
        </div>
      )}
      <div className="ew-rack-smithbox ew-anim">
        <div className="ew-rack-smithbreath ew-anim-loop" style={idleStyle(17, 4600)}>
          <img className="ew-rack-smith" src={`${ART}/portraits/mayasura.webp`} alt="" draggable="false" />
          <img className="ew-rack-smith is-dark" src={`${ART}/portraits/mayasura.webp`} alt="" draggable="false" aria-hidden="true" />
        </div>
      </div>
      <InkPanel kind="burst-l" boxClass="ew-rack-box" className="ew-rack-panel" flecks={PANEL_FLECKS}>
        <header className="ew-rack-head">
          <div className="ew-rack-titles">
            <h2 className="ew-h2 ew-gilded">The weapon rack</h2>
          </div>
          <div className="ew-rack-bank" ref={bankBox} title="Ashtadhatu, the sacred eight-metal alloy">
            <span className="ew-rack-bank-icon">
              <ArtIcon url={iconUrl('currency', 'ashtadhatu')} fallback={<Icon name="ashtadhatu" size="100%" />} />
            </span>
            <span>
              <b ref={bank}>{fmtNum(ashtadhatu)}</b> Ashtadhatu
            </span>
          </div>
          <Plate
            tone="quiet"
            size="sm"
            className="ew-close"
            onClick={close}
            data-ui="close"
            data-sound="back"
            glyph={device === 'touch' ? <Icon name="close" size="1em" /> : <Glyph action="back" device={device} />}
          >
            Close
          </Plate>
        </header>
        <Divider className="ew-rack-div" />
        <div className="ew-rack-body">
          <div className="ew-rack-left">
            <div className="ew-rack-grid" role="listbox" aria-label="Weapons">
              {weapons.map((w, i) => {
                const a = weaponAction(w, ashtadhatu);
                const locked = !w.unlocked && !w.equipped;
                return (
                  <button
                    key={w.id}
                    type="button"
                    role="option"
                    aria-selected={w.id === sel.id}
                    className={`ew-wtile is-${a} ${w.id === sel.id ? 'is-sel' : ''}`}
                    style={{ '--i': i }}
                    onFocus={() => setSel(w.id)}
                    onClick={(e) => pickTile(w, e.currentTarget)}
                    data-autofocus={w.id === selId ? '' : undefined}
                    data-ui={`weapon-${w.id}`}
                    data-weapon={w.id}
                    data-sound="none"
                  >
                    <span className="ew-wtile-niche">
                      <WeaponArt id={w.id} locked={locked} />
                      {locked && (
                        <span className="ew-wtile-lock">
                          <Icon name="lock" size="100%" />
                        </span>
                      )}
                      {/* just forged: the lock breaks off and falls away */}
                      {!locked && stamp?.id === w.id && stamp.word === 'Forged' && (
                        <span className="ew-wtile-lock is-breaking" key={`l${stamp.key}`} aria-hidden="true">
                          <Icon name="lock" size="100%" />
                        </span>
                      )}
                    </span>
                    <Halo n={8} seed={i + 5} />
                    {/* the niche itself takes the moment too: one leaf frame, flecks off its top */}
                    {stamp?.id === w.id && <Success key={stamp.key} n={8} seed={i + 40} x="50%" y="8%" dir={-90} arc={150} spread={3} />}
                    <span className="ew-wtile-name">{w.name}</span>
                    <span className="ew-wtile-state">{w.unlocked || w.equipped ? STATE_LABEL[a] : <Price value={w.price} />}</span>
                  </button>
                );
              })}
            </div>
            <p className="ew-rack-quote">
              “Steel listens to the hand that strikes it true. Bring me Ashtadhatu, prince, and I will forge you more.”
              <b>Mayasura</b>
            </p>
          </div>
          <div className="ew-rack-detail" aria-live="polite" key={sel.id}>
            <div className="ew-rack-stage">
              <span className="ew-rack-big" key={stamped ? stamped.key : 'idle'}>
                <span className="ew-rack-float ew-anim-loop" style={idleStyle(sel.id.length + 3, 3800)}>
                  <WeaponArt id={sel.id} locked={!sel.unlocked && !sel.equipped} />
                  {stamped && (
                    <span className="ew-rack-leafbox" style={{ WebkitMaskImage: `url(${art})`, maskImage: `url(${art})` }}>
                      <Leaf delay={60} />
                    </span>
                  )}
                </span>
              </span>
              {stamped && (
                <span className="ew-rack-stamp" key={`s${stamped.key}`}>
                  <span>{stamped.word}</span>
                </span>
              )}
              {stamped && <Flecks key={`f${stamped.key}`} n={12} seed={Math.round(stamped.key) % 50} x="50%" y="55%" dir={-90} arc={220} spread={4.5} delay={60} />}
            </div>
            <p className="ew-rack-deva" lang="sa">
              {sel.deva}
            </p>
            <h3 className="ew-rack-name">{sel.name}</h3>
            {/* the meaning of the name, unless the line under it already says it */}
            {!String(sel.what || '').toLowerCase().includes(String(sel.means || '~').toLowerCase().replace(/^the /, '')) && (
              <p className="ew-rack-means">{sel.means}</p>
            )}
            <p className="ew-rack-what">{sel.what}</p>
            <ul className="ew-rack-facts">
              <li>{sel.plays}</li>
              <li>{sel.moves}</li>
            </ul>
            <dl className="ew-rack-feel">
              {FEEL.map(([k, label]) => (
                <div key={k}>
                  <dt>{label}</dt>
                  <dd>
                    <Pips n={5} on={sel.feel?.[k] || 0} label={`${label} ${sel.feel?.[k] || 0} of 5`} />
                  </dd>
                </div>
              ))}
            </dl>
            {!sel.playable && <p className="ew-rack-soon">Mayasura is still forging this one.</p>}
            <div className="ew-rack-actrow" ref={actRow}>
              <ActionPlate w={sel} act={act} ashtadhatu={ashtadhatu} onEquip={equip} onUnlock={unlock} onShort={short} />
            </div>
          </div>
        </div>
      </InkPanel>
    </div>
  );
}
