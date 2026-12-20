// The pause menu (UI agent), menu 'pause'. Left: a painted panel with a quiet list (Resume, Settings, Return to the hall in a run
// (asks once), Leave the game); the painted plate sits behind the item you are on. Right, during a run: the blessings the prince holds (painted icons in rarity frames, giver, level, what
// they do) and the run so far. Esc / P / Start close it (the core); B closes it here.
import { useRef, useState } from 'react';
import { Icon, castIcon } from '../Icons.jsx';
import { SIDES, giverInfo, rarityInfo } from '../art.js';
import { blessingElement, fmtNum, fmtTime, realmLabel } from '../format.js';
import { useMenuInput } from '../useMenuInput.js';
import { ArtIcon, Divider, Frame, IconFrame, Plate } from '../kit/Kit.jsx';
import { blessingIconUrl } from '../kit/icons.js';
import { stagger } from '../kit/motion.js';
import { cardTag } from './offer.js';
import { RichText } from './Offer.jsx';
import { MenuTitle, leaveGame } from './Frame.jsx';

export const inRun = (snap) => !!snap && !['title', 'hall'].includes(snap.phase) && !!snap.realm && snap.realm !== 'hall';

/** Leave the run for the hall: the run's abandon() when it has one, else toHall(). */
export function returnToHall(ctx) {
  if (ctx.state?.menu) ctx.closeMenu?.();
  if (typeof ctx.run?.abandon === 'function') ctx.run.abandon();
  else ctx.run?.toHall?.();
}

function BlessingRow({ b, i }) {
  const giver = giverInfo(b.giver);
  const rar = rarityInfo(b.rarity);
  return (
    <li className="ew-prow ew-anim" style={stagger(i, 120)}>
      <IconFrame rarity={rar.id} className="ew-prow-icon">
        <ArtIcon url={blessingIconUrl(b)} fallback={<Icon name={castIcon(blessingElement(b))} size="62%" />} />
      </IconFrame>
      <div className="ew-prow-main">
        <p className="ew-prow-head">
          <b>{b.name || 'Blessing'}</b>
          {b.level > 1 && <span className="ew-prow-lv ew-num">Lv.{b.level}</span>}
        </p>
        <p className="ew-prow-meta" style={{ '--rar': rar.color }}>
          <span className="ew-prow-rar">{rar.name}</span> · {cardTag(b)} · {giver.name} ({(SIDES[b.side] || SIDES[giver.side])?.name})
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
  return (
    <Frame className="ew-pause-side ew-anim" corners>
      <MenuTitle kicker="This life" title="Blessings held" align="left" divider={false} />
      {list.length ? (
        <ul className="ew-plist">
          {list.slice(0, 8).map((b, i) => (
            <BlessingRow key={b.id || i} b={b} i={i} />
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
    </Frame>
  );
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
  let i = 0;
  return (
    <div className={`ew-menu ew-pause ${run ? 'is-run' : ''}`} ref={root}>
      <div className="ew-scrim" />
      <Frame className="ew-pause-main ew-anim" crest>
        <MenuTitle kicker={[where.title, where.sub].filter(Boolean).join(' · ')} title="Paused" />
        <nav className="ew-pause-list">
          <Plate
            tone="quiet"
            className="is-wide ew-anim"
            style={stagger(i++, 80)}
            onClick={resume}
            data-autofocus
            data-ui="resume"
            data-sound="back"
          >
            Resume
          </Plate>
          <Plate tone="quiet" className="is-wide ew-anim" style={stagger(i++, 80)} onClick={onSettings} data-ui="settings">
            Settings
          </Plate>
          {run && (
            <Plate
              tone={confirm ? 'danger' : 'quiet'}
              className="is-wide ew-anim"
              style={stagger(i++, 80)}
              onClick={() => (confirm ? returnToHall(ctx) : setConfirm(true))}
              onBlur={() => setConfirm(false)}
              data-ui="return-hall"
            >
              {confirm ? 'Abandon this run? Again' : 'Return to the hall'}
            </Plate>
          )}
          <Plate tone="quiet" className="is-wide ew-anim" style={stagger(i++, 80)} onClick={() => onLeave()} data-ui="leave">
            Leave the game
          </Plate>
        </nav>
        {confirm && <p className="ew-pause-warn">The blessings of this life are lost; what you earned is kept.</p>}
      </Frame>
      {run && <RunSide snap={snap} />}
    </div>
  );
}
