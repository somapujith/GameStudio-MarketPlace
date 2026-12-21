// The full-screen transition overlay (UI agent): listens to `transition` / `transition:done` and floods the screen with ink as a phase
// 'out' ends, then drains it as phase 'in' begins (transition.js: which ink, which colour, when). On 'descent' the realm's banner
// covers the arrival: two brush strokes sweep out from the middle carrying the lead's painted panorama, gold chevron caps, flecks,
// the Devanagari name, the realm's name creeping slowly, its epithet, embers and a soul or two drifting inside it; it holds, then the
// words tint to vermilion and everything fades (the motion study's location card: ~0.33 s in, 2.75 s hold, 0.5 s out).
import { memo, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { REALM_BACKDROPS, REALM_DEVA } from './art.js';
import { CARD_BEAT, CARD_MS, floodTiming, realmCard, reduceTransition, transitionLook } from './transition.js';
import { Divider } from './kit/Kit.jsx';
import Ambient from './kit/Ambient.jsx';
import { Flecks, inkClass, inkStyle } from './kit/ink.js';
import { uiSound } from './kit/sound.js';
import { bandPolygon } from './menus/endBeat.js';
import './transition.css';

/** The flood: the ink, and under it the same drawings in a colour, raised a little, so a thin band of colour rides its front. */
const Flood = memo(function Flood({ kind, phase, duration, tone, edge }) {
  const t = floodTiming(kind, phase, duration);
  const mode = phase === 'in' ? 'out' : 'in';
  return (
    <>
      <i className={`ew-tr-flood is-edge is-${edge} ${inkClass('flood', mode)}`} style={inkStyle(t.ms, t.delay)} />
      <i className={`ew-tr-flood is-${tone} ${inkClass('flood', mode)}`} style={inkStyle(t.ms, t.delay)} />
    </>
  );
});

export function RealmCard({ card, reduced, tier = 'medium' }) {
  const bg = REALM_BACKDROPS[card.realm] || REALM_BACKDROPS.paataala;
  const shapes = useMemo(() => ({ l: bandPolygon(51, 'l', 18), r: bandPolygon(52, 'r', 18) }), []);
  const done = CARD_BEAT.at + CARD_BEAT.in;
  const style = {
    '--card-ms': `${CARD_MS}ms`,
    '--card-at': `${CARD_BEAT.at}ms`,
    '--card-done': `${done}ms`,
    '--card-out': `${done + CARD_BEAT.hold}ms`,
    '--card-out-ms': `${CARD_BEAT.out}ms`,
  };
  const half = (side) => (
    <span className={`ew-realmcard-half is-${side}`}>
      <i className={inkClass(side === 'l' ? 'stroke-r' : 'stroke')} style={{ ...inkStyle(CARD_BEAT.in, CARD_BEAT.at), clipPath: shapes[side] }}>
        <span className="ew-realmcard-art ew-anim-loop" style={{ backgroundImage: `url(${bg})` }} />
      </i>
    </span>
  );
  return (
    <div className={`ew-realmcard ${reduced ? 'is-reduced' : ''}`} role="status" style={style}>
      <div className="ew-realmcard-band">
        {half('l')}
        {half('r')}
        {!reduced && (
          <span className="ew-realmcard-life">
            <Ambient preset="dialogue" tier={tier} seed={card.key % 97 || 7} />
          </span>
        )}
        <i className="ew-realmcard-cap is-l" aria-hidden="true" />
        <i className="ew-realmcard-cap is-r" aria-hidden="true" />
        <div className="ew-realmcard-text">
          {REALM_DEVA[card.realm] && (
            <p className="ew-realmcard-deva" lang="sa">
              {REALM_DEVA[card.realm]}
            </p>
          )}
          <h2 className="ew-realmcard-title">
            <span className="ew-realmcard-creep">{card.title}</span>
          </h2>
          <Divider size="l" className="ew-realmcard-line" />
          <p className="ew-realmcard-sub">{card.sub}</p>
        </div>
        {!reduced && <Flecks n={10} seed={61} x="3%" y="50%" dir={180} arc={100} spread={4.2} delay={done} />}
        {!reduced && <Flecks n={10} seed={62} x="97%" y="50%" dir={0} arc={100} spread={4.2} delay={done + 20} />}
      </div>
    </div>
  );
}

export default function Transition({ game, reduced }) {
  const [t, dispatch] = useReducer(reduceTransition, null);
  const [card, setCard] = useState(null);
  const timers = useRef([]);

  useEffect(() => {
    const ctx = game.ctx;
    const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));
    const offT = ctx.on('transition', (d) => {
      dispatch({ type: 'transition', ...d });
      if (d.phase === 'in') {
        const realm = d.realm || ctx.state?.chamber?.realm || ctx.run?.state?.realm || 'paataala';
        const c = realmCard(d.kind, realm);
        if (c) {
          setCard({ ...c, realm: REALM_BACKDROPS[realm] ? realm : 'paataala', key: Date.now() });
          later(() => uiSound(ctx, 'reward', { el: 'realm-card' }), CARD_BEAT.at);
          later(() => setCard(null), CARD_MS);
        }
        later(() => dispatch({ type: 'clear' }), (d.duration || 1) * 1000 + 1500); // safety: never stay covered
      }
    });
    const offD = ctx.on('transition:done', () => later(() => dispatch({ type: 'done' }), 60));
    return () => {
      offT();
      offD();
      for (const id of timers.current) clearTimeout(id);
      timers.current = [];
    };
  }, [game]);

  const look = t ? transitionLook(t.kind, reduced) : null;
  const tier = game.ctx?.quality?.tier || 'medium';
  return (
    <>
      {t && (
        <div
          key={t.n}
          className={`ew-tr is-${look.variant} is-${look.dir} is-${look.tone} is-${t.phase} ${look.ink ? 'is-flood' : ''}`}
          style={{ '--tr-dur': `${t.duration}s` }}
          aria-hidden="true"
        >
          {look.ink ? (
            <Flood key={t.phase} kind={t.kind} phase={t.phase} duration={t.duration} tone={look.tone} edge={look.edge} />
          ) : (
            <div className="ew-tr-fade" key={t.phase} />
          )}
        </div>
      )}
      {card && <RealmCard key={card.key} card={card} reduced={reduced} tier={tier} />}
    </>
  );
}
