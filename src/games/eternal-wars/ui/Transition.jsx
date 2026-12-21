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

/** The longest the drain waits for the new scene to settle (its first frames can stall while it is built), ms. */
const SETTLE_MAX_MS = 700;

/**
 * The flood: the ink, and under it the same drawings in a colour, raised a little, so a thin band of colour rides its front.
 * The drain (phase 'in') waits under solid ink until the new scene draws smoothly again (two quick frames in a row), so the stall of
 * building it never eats the drain; onDrain(endsAt) tells the overlay when the ink will be gone.
 */
const Flood = memo(function Flood({ kind, phase, duration, tone, edge, onDrain }) {
  const t = floodTiming(kind, phase, duration);
  const [go, setGo] = useState(phase !== 'in');
  const [delay, setDelay] = useState(t.delay);
  useEffect(() => {
    if (phase !== 'in') return undefined;
    let raf = 0;
    let last = 0;
    let calm = 0;
    const t0 = performance.now();
    // a room wipe resumes the game after its 'in' phase: stop waiting in time to drain before that (no solid ink over a live room)
    const settleMax = kind === 'chamber' ? Math.min(SETTLE_MAX_MS, Math.max(0, (duration || 0) * 1000 - t.ms)) : SETTLE_MAX_MS;
    const tick = (now) => {
      calm = last && now - last < 40 ? calm + 1 : 0;
      last = now;
      if (calm >= 2 || now - t0 > settleMax) {
        const d = Math.max(0, t.delay - (now - t0)); // the held beat counts the wait
        setDelay(d);
        setGo(true);
        onDrain?.(now + d + t.ms);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!go) {
    return <i className={`ew-tr-flood is-${tone} is-solid`} />;
  }
  const mode = phase === 'in' ? 'out' : 'in';
  return (
    <>
      <i className={`ew-tr-flood is-edge is-${edge} ${inkClass('flood', mode)}`} style={inkStyle(t.ms, delay)} />
      <i className={`ew-tr-flood is-${tone} ${inkClass('flood', mode)}`} style={inkStyle(t.ms, delay)} />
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
        <i className="ew-flare" style={{ '--flare-at': `${CARD_BEAT.at}ms` }} aria-hidden="true" />
        {!reduced && <Flecks n={10} seed={63} x="50%" y="50%" dir={-90} arc={300} spread={3.6} delay={CARD_BEAT.at} />}
        {['l', 'r'].map((side) => (
          <span key={side} className={`ew-captrack is-${side}`} style={{ '--track-at': `${CARD_BEAT.at}ms`, '--track-ms': `${CARD_BEAT.in}ms` }} aria-hidden="true">
            <i className={`ew-realmcard-cap is-${side}`} />
          </span>
        ))}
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
  const safety = useRef([]); // the lift / clear timers of the current transition: a new one cancels them
  const drainEnd = useRef(0); // when the drain's ink will be gone (performance.now ms); 0 = not started
  const waiting = useRef(false); // 'done' came while the drain still waited for the scene to settle
  const live = useRef({ reduced });
  live.current.reduced = reduced;
  const finish = useRef(null);

  useEffect(() => {
    const ctx = game.ctx;
    const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));
    const safe = (fn, ms) => safety.current.push(setTimeout(fn, ms));
    const offT = ctx.on('transition', (d) => {
      if (d.phase === 'out') {
        // a new transition: the last one's leftover lift / clear timers must not lift this overlay halfway through its 'out'
        for (const id of safety.current) clearTimeout(id);
        safety.current = [];
      }
      dispatch({ type: 'transition', ...d });
      drainEnd.current = 0;
      waiting.current = false;
      if (d.phase === 'in') {
        const realm = d.realm || ctx.state?.chamber?.realm || ctx.run?.state?.realm || 'paataala';
        const c = realmCard(d.kind, realm);
        if (c) {
          setCard({ ...c, realm: REALM_BACKDROPS[realm] ? realm : 'paataala', key: Date.now() });
          later(() => uiSound(ctx, 'reward', { el: 'realm-card' }), CARD_BEAT.at);
          later(() => setCard(null), CARD_MS);
        }
        safe(() => dispatch({ type: 'clear' }), (d.duration || 1) * 1000 + 1500); // safety: never stay covered
      }
    });
    // the overlay lifts once the ink has drained (the game itself resumes at once: control is back while the last of it clears)
    const lift = () => safe(() => dispatch({ type: 'done' }), Math.max(60, Math.min(1500, drainEnd.current - performance.now() + 30)));
    finish.current = () => {
      if (!waiting.current) return;
      waiting.current = false;
      lift();
    };
    const offD = ctx.on('transition:done', (d) => {
      if (!drainEnd.current && transitionLook(d?.kind, live.current.reduced).ink) {
        waiting.current = true; // the drain has not started yet: lift when it ends (finish), or at the safety timeout
        safe(() => dispatch({ type: 'done' }), 1500);
        return;
      }
      lift();
    });
    return () => {
      offT();
      offD();
      for (const id of [...timers.current, ...safety.current]) clearTimeout(id);
      timers.current = [];
      safety.current = [];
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
            <Flood
              key={t.phase}
              kind={t.kind}
              phase={t.phase}
              duration={t.duration}
              tone={look.tone}
              edge={look.edge}
              onDrain={(at) => {
                drainEnd.current = at;
                finish.current?.();
              }}
            />
          ) : (
            <div className="ew-tr-fade" key={t.phase} />
          )}
        </div>
      )}
      {card && <RealmCard key={card.key} card={card} reduced={reduced} tier={tier} />}
    </>
  );
}
