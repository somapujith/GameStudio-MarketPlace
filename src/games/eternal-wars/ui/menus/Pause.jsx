// The pause menu (UI agent), menu 'pause'. Left: a painted panel with a quiet list (Resume, Settings, Return to the hall in a run
// (asks once), Leave the game); the painted plate sits behind the item you are on. Right, during a run: the blessings the prince holds (painted icons in rarity frames, giver, level, what
// they do) and the run so far. Esc / P / Start close it (the core); B closes it here.
import { useContext, useRef, useState } from 'react';
import { Icon, castIcon } from '../Icons.jsx';
import { giverInfo, rarityInfo } from '../art.js';
import { blessingElement, fmtNum, fmtTime, realmLabel } from '../format.js';
import { useMenuInput } from '../useMenuInput.js';
import { MenuLeaving } from '../menuExit.js';
import { ArtIcon, Divider, IconFrame, Plate, refuse } from '../kit/Kit.jsx';
import { blessingIconUrl } from '../kit/icons.js';
import { BEAT } from '../kit/motion.js';
import { uiSound } from '../kit/sound.js';
import { cardTag } from './offer.js';
import { RichText } from './Offer.jsx';
import Ambient from '../kit/Ambient.jsx';
import { InkPanel, MenuTitle, leaveGame, motionEnv, useMenuSwap } from './Frame.jsx';

export const inRun = (snap) => !!snap && !['title', 'hall'].includes(snap.phase) && !!snap.realm && snap.realm !== 'hall';

/** Leave the run for the hall: the run's abandon() when it has one, else toHall(). */
export function returnToHall(ctx) {
  if (ctx.state?.menu) ctx.closeMenu?.();
  if (typeof ctx.run?.abandon === 'function') ctx.run.abandon();
  else ctx.run?.toHall?.();
}

function BlessingRow({ b }) {
  const giver = giverInfo(b.giver);
  const rar = rarityInfo(b.rarity);
  return (
    <li className="ew-prow">
      <IconFrame rarity={rar.id} className="ew-prow-icon">
        <ArtIcon url={blessingIconUrl(b)} fallback={<Icon name={castIcon(blessingElement(b))} size="62%" />} />
      </IconFrame>
      <div className="ew-prow-main">
        <p className="ew-prow-head">
          <b>{b.name || 'Blessing'}</b>
          {b.level > 1 && <span className="ew-prow-lv ew-num">Lv.{b.level}</span>}
        </p>
        <p className="ew-prow-meta" style={{ '--rar': rar.color }}>
          <span className="ew-prow-rar">{rar.name}</span> {cardTag(b).toLowerCase()}, from {giver.name}
        </p>
        {b.text && (
          <p className="ew-prow-text">
            <RichText text={b.text} />
          </p>
        )}
      </div>
    </li>
  );
}

function RunSide({ snap }) {
  const list = Array.isArray(snap.blessings) ? snap.blessings : [];
  const facts = [
    ['Cleared', fmtNum(snap.chambers ?? Math.max(0, (snap.depth || 1) - 1))],
    ['Foes', fmtNum(snap.kills || 0)],
    ['Time', fmtTime(snap.time || 0)],
  ];
  // the second panel: it comes from the right a beat after the menu (one hero per entrance: the menu's own panel has the crest)
  return (
    <InkPanel kind="burst-r" boxClass="ew-pause-sidebox" className="ew-pause-side" delay={SIDE_DELAY} flecks={SIDE_FLECKS}>
      <MenuTitle title="Blessings held" align="left" divider={false} />
      {list.length ? (
        <ul className="ew-plist">
          {list.slice(0, 8).map((b, i) => (
            <BlessingRow key={b.id || i} b={b} />
          ))}
        </ul>
      ) : (
        <p className="ew-pause-none">No blessings yet. The shrines of the realm are waiting.</p>
      )}
      <Divider size="l" className="ew-pause-div" />
      <dl className="ew-pause-facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="ew-num">{v}</dd>
          </div>
        ))}
      </dl>
    </InkPanel>
  );
}

const SIDE_DELAY = 90;
const SIDE_FLECKS = [{ n: 8, seed: 12, x: '97%', y: '4%', dir: -50 }];
const MAIN_FLECKS = [
  { n: 9, seed: 4, x: '4%', y: '2%', dir: -130 },
  { n: 6, seed: 7, x: '96%', y: '98%', dir: 40 },
];

export default function Pause({ game, snap, onSettings, onLeave = leaveGame }) {
  const ctx = game.ctx;
  const root = useRef(null);
  const [confirm, setConfirm] = useState(false);
  const leaving = useContext(MenuLeaving);
  const swap = useMenuSwap();
  const { reduced, tier } = motionEnv(ctx);
  const resume = () => {
    if (ctx.state?.menu === 'pause') ctx.closeMenu();
  };
  useMenuInput({ game, menu: 'pause', rootRef: root, onBack: resume, inputOpen: swap ? BEAT.inputOpen / 2 : BEAT.inputOpen });
  const where = realmLabel(snap);
  const run = inRun(snap);
  const abandon = (e) => {
    if (confirm) return returnToHall(ctx);
    setConfirm(true);
    refuse(e.currentTarget); // asks again: the row shakes red once (the warning appears under the list)
    uiSound(ctx, 'error', { menu: 'pause' });
  };
  // the rows arrive together with the panel (no stagger); the list is content, so it lands with the panel's ink
  return (
    <div className={`ew-menu ew-pause is-inkexit ${run ? 'is-run' : ''} ${leaving ? 'is-leaving' : ''} ${swap ? 'is-swap' : ''}`} ref={root}>
      <div className="ew-scrim" />
      {/* the world is held still under the pause: dust and a few embers keep the screen breathing (one canvas) */}
      {!reduced && (
        <div className="ew-menu-ambient">
          <Ambient preset="menu" tier={tier} seed={19} />
        </div>
      )}
      <div className="ew-pause-row">
        <InkPanel kind="burst-l" boxClass="ew-pause-mainbox" className="ew-pause-main" crest flecks={MAIN_FLECKS}>
          <MenuTitle title="Paused" sub={[where.title, where.sub].filter(Boolean).join(', ')} />
          <nav className="ew-pause-list">
            <Plate tone="quiet" className="is-wide" halo={1} onClick={resume} data-autofocus data-ui="resume" data-sound="back">
              Resume
            </Plate>
            <Plate tone="quiet" className="is-wide" halo={2} onClick={onSettings} data-ui="settings">
              Settings
            </Plate>
            {run && (
              <Plate
                tone={confirm ? 'danger' : 'quiet'}
                className="is-wide"
                halo={3}
                onClick={abandon}
                onBlur={() => setConfirm(false)}
                data-ui="return-hall"
                data-sound={confirm ? undefined : 'none'}
              >
                {confirm ? 'Abandon this run? Again' : 'Return to the hall'}
              </Plate>
            )}
            <Plate tone="quiet" className="is-wide" halo={4} onClick={() => onLeave()} data-ui="leave">
              Leave the game
            </Plate>
          </nav>
          {confirm && <p className="ew-pause-warn">The blessings of this life are lost; what you earned is kept.</p>}
        </InkPanel>
        {run && <RunSide snap={snap} />}
      </div>
    </div>
  );
}
