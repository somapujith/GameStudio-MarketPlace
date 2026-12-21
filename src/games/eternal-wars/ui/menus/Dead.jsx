// The end of a life (UI agent). menu 'dead': "Yama awaits", and Chitragupta, keeper of the ledger, reads the run from a painted panel
// (chambers, foes, Punya, gold, time), each figure counting up. Return to Yama -> ctx.run.toHall(). menu 'slice-end': the same
// ledger under the Paataala seal, "To be continued", Return to the hall.
// Motion (menus/endBeat.js has the numbers; end.css the CSS): the world cuts dark in ONE frame and holds; a dark red pool of ink
// spreads where the prince fell; ash falls and faint souls drift (one ambient canvas, fading in). At ~1.25 s the banner sweeps out
// from the middle as two vermilion brush strokes with gold chevron caps, the title lands on it (1.2x -> 1 in 120 ms) and creeps;
// the seal stamps (leaf + flecks); Chitragupta enters from dark (150 ms, a 20 px slide) and breathes; the ledger lands in ink
// (blot, reveal, leaf, flecks) and its rows count up in turn; then the way back, on a stroke. Input opens with the button.
// The slice end is the same language in gold, sooner. Leaving: the stage fades, the dark holds until the rebirth ink covers it.
import { useContext, useMemo, useRef } from 'react';
import { ART } from '../art.js';
import { fellWhere, fmtNum, fmtTime, ledgerRows } from '../format.js';
import { useMenuInput } from '../useMenuInput.js';
import { MenuLeaving } from '../menuExit.js';
import { Divider, Frame, Plate, idleStyle } from '../kit/Kit.jsx';
import Ambient from '../kit/Ambient.jsx';
import { Flecks, InkBlot, Leaf, inkClass, inkStyle } from '../kit/ink.js';
import { BEAT, useCountUp } from '../kit/motion.js';
import { uiSound } from '../kit/sound.js';
import { motionEnv, panelLanded } from './Frame.jsx';
import { bandPolygon, endBeats } from './endBeat.js';
import './panels.css';
import './end.css';

export const LEDGER_STEP_MS = 220;
/** When the ledger's rows start counting on a death screen (ms after it opens). */
export const LEDGER_START_MS = endBeats('crimson').rows;

/** Back to the hall from a finished run; closes the menu unless the run already moved on. */
export function backToHall(ctx, menu) {
  ctx.emit?.('ui:return-hall', { from: menu });
  ctx.run?.toHall?.();
  if (ctx.state?.menu === menu) ctx.closeMenu?.();
}

function LedgerRow({ row, i, ctx, reduced, start }) {
  const ref = useRef(null);
  const fmt = row.kind === 'time' ? fmtTime : fmtNum;
  useCountUp(ref, row.n, {
    from: 0,
    delay: start + i * LEDGER_STEP_MS,
    reduced,
    fmt,
    onTick: () => uiSound(ctx, 'tick'),
  });
  return (
    <div
      className={`ew-ledger-row ${row.tone ? `is-${row.tone}` : ''}`}
      style={{
        animationDelay: reduced ? '0ms' : `${Math.max(0, start - 120 + i * LEDGER_STEP_MS)}ms`,
      }}
    >
      <dt>{row.label}</dt>
      <dd className="ew-num" ref={ref}>
        {fmt(row.n)}
      </dd>
    </div>
  );
}

/** Chitragupta's palm-leaf ledger. `at`: when its ink lands (ms); `start`: when the rows count. */
export function Ledger({ snap, ctx, reduced, title = 'The ledger of Chitragupta', at = 0, start = LEDGER_START_MS, leaving = false }) {
  const rows = ledgerRows(snap);
  const landed = panelLanded(at);
  return (
    <div className="ew-ledgerbox">
      {!leaving && <InkBlot kind="burst-r" ms={BEAT.blotInk} delay={at} hold={60} inset="-3% -2%" />}
      <Frame className={`ew-ledger ${inkClass('burst-r')}`} style={inkStyle(BEAT.panelInk, at + BEAT.inkLead)}>
        <p className="ew-ledger-title">{title}</p>
        <dl className="ew-ledger-rows">
          {rows.map((r, i) => (
            <LedgerRow key={r.id} row={r} i={i} ctx={ctx} reduced={reduced} start={start} />
          ))}
        </dl>
        <Leaf delay={landed} />
      </Frame>
      {!leaving && <Flecks n={9} seed={14} x="97%" y="6%" dir={-40} delay={landed} />}
      {!leaving && <Flecks n={7} seed={15} x="3%" y="94%" dir={150} delay={landed + 30} />}
    </div>
  );
}

/** The banner: two brush strokes sweep out from the middle (stroke-r to the left, stroke to the right), capped with gold chevrons. */
function Banner({ tone, at, title }) {
  const shapes = useMemo(() => ({ l: bandPolygon(tone === 'gold' ? 21 : 7, 'l'), r: bandPolygon(tone === 'gold' ? 22 : 8, 'r') }), [tone]);
  const done = at + BEAT.bannerIn;
  return (
    <div className="ew-end-banner" style={{ '--t-title': `${done}ms` }}>
      <span className="ew-end-band is-l">
        <i className={inkClass('stroke-r')} style={{ ...inkStyle(BEAT.bannerIn, at), clipPath: shapes.l }} />
      </span>
      <span className="ew-end-band is-r">
        <i className={inkClass('stroke')} style={{ ...inkStyle(BEAT.bannerIn, at), clipPath: shapes.r }} />
      </span>
      <i className="ew-flare" style={{ '--flare-at': `${at}ms`, '--flare-c': tone === 'gold' ? 'var(--ew-gold-0)' : '#ffd2a8' }} aria-hidden="true" />
      <Flecks n={9} seed={tone === 'gold' ? 35 : 34} x="50%" y="50%" dir={-90} arc={300} spread={3.4} delay={at} />
      {['l', 'r'].map((side) => (
        <span key={side} className={`ew-captrack is-${side}`} style={{ '--track-at': `${at}ms`, '--track-ms': `${BEAT.bannerIn}ms` }} aria-hidden="true">
          <i className={`ew-end-cap is-${side}`} />
        </span>
      ))}
      <h2 className="ew-end-title ew-anim">
        <span className="ew-end-title-creep ew-anim-loop" style={idleStyle(tone === 'gold' ? 5 : 4, 9000, 0.2)}>
          {title}
        </span>
      </h2>
      <Flecks n={8} seed={tone === 'gold' ? 31 : 30} x="2%" y="50%" dir={180} arc={90} spread={3.6} delay={done} />
      <Flecks n={8} seed={tone === 'gold' ? 33 : 32} x="98%" y="50%" dir={0} arc={90} spread={3.6} delay={done + 20} />
    </div>
  );
}

function EndScreen({ game, snap, menu, tone, seal, title, sub, note, action, ui, reduced: reducedProp }) {
  const root = useRef(null);
  const ctx = game.ctx;
  const leaving = useContext(MenuLeaving);
  const env = motionEnv(ctx);
  const reduced = reducedProp || env.reduced;
  const T = endBeats(tone, reduced);
  useMenuInput({ game, menu, rootRef: root, inputOpen: T.input });
  const vars = Object.fromEntries(Object.entries(T).map(([k, v]) => [`--t-${k}`, `${v}ms`]));
  const sealLanded = T.seal + 120;
  return (
    <div className={`ew-menu ew-end is-${tone} is-inkexit ${leaving ? 'is-leaving' : ''}`} ref={root} style={vars}>
      {/* the cut: dark in one frame, no fade */}
      <div className="ew-end-wash" />
      <i className="ew-end-pool" aria-hidden="true" />
      {!reduced && (
        <div className="ew-end-ambient">
          <Ambient preset={tone === 'gold' ? 'end' : 'dead'} tier={env.tier} reduced={reduced} seed={tone === 'gold' ? 5 : 3} />
        </div>
      )}
      <div className="ew-end-keeperbox ew-anim">
        <div className="ew-end-keeperbreath ew-anim-loop" style={idleStyle(9, 4200)}>
          <img className="ew-end-keeper" src={`${ART}/portraits/chitragupta.webp`} alt="" draggable="false" />
          <img className="ew-end-keeper is-dark" src={`${ART}/portraits/chitragupta.webp`} alt="" draggable="false" aria-hidden="true" />
        </div>
      </div>
      <div className="ew-end-main">
        <div
          className="ew-end-stamp ew-anim"
          onAnimationStart={(e) => e.target === e.currentTarget && uiSound(ctx, tone === 'gold' ? 'reward' : 'confirm', { el: `stamp-${menu}` })}
        >
          <span className={`ew-end-seal ${seal.length > 2 ? 'is-long' : ''}`} lang="sa">
            {seal}
          </span>
          <Leaf delay={sealLanded} className="ew-end-seal-leaf" />
          {!leaving && <Flecks n={9} seed={tone === 'gold' ? 41 : 40} x="50%" y="58%" dir={-90} arc={200} spread={3.4} delay={sealLanded} />}
        </div>
        <Banner tone={tone} at={T.banner} title={title} />
        <p className="ew-end-sub ew-anim">{sub}</p>
        <Divider className="ew-end-div ew-anim" />
        <Ledger snap={snap} ctx={ctx} reduced={reduced} at={T.ledger} start={T.rows} leaving={leaving} />
        <p className="ew-end-note ew-anim">{note}</p>
        <div className={`ew-end-btnrow ${inkClass('stroke')}`} style={inkStyle(260, T.button)}>
          <Plate size="lg" className="ew-end-btn" onClick={() => backToHall(ctx, menu)} data-autofocus data-ui={ui}>
            {action}
          </Plate>
        </div>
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
