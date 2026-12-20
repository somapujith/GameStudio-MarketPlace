// The end of a life (UI agent). menu 'dead': Yama's seal stamps down in crimson over an oxblood wash, "Yama awaits", and
// Chitragupta, keeper of the ledger, reads the run from a palm-leaf manuscript (chambers, foes, Punya, gold, time) with each figure
// counting up in turn. Return to Yama -> ctx.run.toHall(). menu 'slice-end': the same ledger under a gold Paataala seal,
// "To be continued", Return to the hall.
import { useRef } from 'react';
import { ART } from '../art.js';
import { fellWhere, fmtNum, fmtTime, ledgerRows } from '../format.js';
import { useMenuInput } from '../useMenuInput.js';
import { Divider, Plate } from '../kit/Kit.jsx';
import { Seal } from '../kit/Ornaments.jsx';
import { useCountUp } from '../kit/motion.js';
import { uiSound } from '../kit/sound.js';
import './end.css';

export const LEDGER_START_MS = 650;
export const LEDGER_STEP_MS = 220;

/** Back to the hall from a finished run; closes the menu unless the run already moved on. */
export function backToHall(ctx, menu) {
  ctx.emit?.('ui:return-hall', { from: menu });
  ctx.run?.toHall?.();
  if (ctx.state?.menu === menu) ctx.closeMenu?.();
}

function LedgerRow({ row, i, ctx, reduced }) {
  const ref = useRef(null);
  const fmt = row.kind === 'time' ? fmtTime : fmtNum;
  useCountUp(ref, row.n, {
    from: 0,
    delay: LEDGER_START_MS + i * LEDGER_STEP_MS,
    reduced,
    fmt,
    onTick: () => uiSound(ctx, 'tick'),
  });
  return (
    <div
      className={`ew-ledger-row ${row.tone ? `is-${row.tone}` : ''}`}
      style={{
        animationDelay: `${LEDGER_START_MS - 200 + i * LEDGER_STEP_MS}ms`,
      }}
    >
      <dt>{row.label}</dt>
      <dd className="ew-num" ref={ref}>
        {fmt(row.n)}
      </dd>
    </div>
  );
}

/** Chitragupta's palm-leaf ledger. */
export function Ledger({ snap, ctx, reduced, title = 'The ledger of Chitragupta' }) {
  const rows = ledgerRows(snap);
  return (
    <div className="ew-ledger">
      <span className="ew-ledger-hole is-l" aria-hidden="true" />
      <span className="ew-ledger-hole is-r" aria-hidden="true" />
      <p className="ew-ledger-title">{title}</p>
      <dl className="ew-ledger-rows">
        {rows.map((r, i) => (
          <LedgerRow key={r.id} row={r} i={i} ctx={ctx} reduced={reduced} />
        ))}
      </dl>
    </div>
  );
}

function EndScreen({ game, snap, menu, tone, seal, title, sub, note, action, ui, reduced }) {
  const root = useRef(null);
  const ctx = game.ctx;
  useMenuInput({ game, menu, rootRef: root });
  return (
    <div className={`ew-menu ew-end is-${tone}`} ref={root}>
      <div className="ew-end-wash" />
      <img className="ew-end-keeper ew-anim" src={`${ART}/portraits/chitragupta.webp`} alt="" draggable="false" />
      <div className="ew-end-main">
        <div className="ew-end-stamp ew-anim" onAnimationStart={() => tone === 'gold' && uiSound(ctx, 'reward', { el: `stamp-${menu}` })}>
          <span className="ew-end-splash" aria-hidden="true" />
          <Seal word={seal} />
        </div>
        <h2 className="ew-end-title ew-gilded ew-anim">{title}</h2>
        <p className="ew-end-sub ew-anim">{sub}</p>
        <Divider className="ew-end-div ew-anim" />
        <Ledger snap={snap} ctx={ctx} reduced={reduced} />
        <p className="ew-end-note ew-anim">{note}</p>
        <Plate size="lg" className="ew-end-btn ew-anim" onClick={() => backToHall(ctx, menu)} data-autofocus data-ui={ui}>
          {action}
        </Plate>
      </div>
    </div>
  );
}

export default function Dead({ game, snap, reduced = false }) {
  return (
    <EndScreen
      game={game}
      snap={snap}
      menu="dead"
      tone="crimson"
      seal="यम"
      title="Yama awaits"
      sub={`You fell in ${fellWhere(snap)}. The pool of rebirth calls you back.`}
      note="You keep the Punya you earned. Spend it in the hall, then rise again."
      action="Return to Yama"
      ui="return-yama"
      reduced={reduced}
    />
  );
}

export function SliceEnd({ game, snap, reduced = false }) {
  return (
    <EndScreen
      game={game}
      snap={snap}
      menu="slice-end"
      tone="gold"
      seal="पाताल"
      title="To be continued"
      sub="Beyond the sealed gate, the gatekeeper of Paataala waits. The way is not open yet."
      note="The next realm is being forged. Everything you earned is kept."
      action="Return to the hall"
      ui="return-hall"
      reduced={reduced}
    />
  );
}
