// The full-screen transition overlay (UI agent): listens to `transition` / `transition:done` and paints an ink wipe or a fade, out over
// `duration` (the screen covers) and in over `duration` (it uncovers). On 'descent' the realm's title card covers the arrival: the
// lead's painted backdrop full-bleed with a slow pan, the Devanagari name, the realm in gilded capitals, its epithet and a flourish,
// inside a frame of carved corners. It holds, then dissolves into the scene.
import { memo, useEffect, useReducer, useRef, useState } from 'react';
import { REALM_BACKDROPS, REALM_DEVA } from './art.js';
import { CARD_HOLD_MS, realmCard, reduceTransition, transitionLook } from './transition.js';
import { Divider } from './kit/Kit.jsx';
import { Corner } from './kit/Ornaments.jsx';
import { uiSound } from './kit/sound.js';
import './transition.css';

const f = (n) => Math.round(n * 10) / 10;
function edgePath(seed) {
  // a 160 x 100 sheet of ink with brush-ragged left and right edges
  let s = seed;
  const r = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const pts = [];
  for (let y = 0; y <= 100; y += 4) pts.push([148 + r() * 10 + (y % 8 ? 2 : 0), y]);
  for (let y = 100; y >= 0; y -= 4) pts.push([2 + r() * 10 + (y % 8 ? 0 : 2), y]);
  return `M${pts.map(([x, y]) => `${f(x)} ${y}`).join('L')}Z`;
}
const EDGE = edgePath(7);

const InkSheet = memo(function InkSheet({ tone }) {
  const main = tone === 'crimson' ? '#1e0710' : '#0d0915';
  const band = tone === 'crimson' ? '#9e1f34' : '#d6a54e';
  return (
    <svg className="ew-tr-sheet" viewBox="0 0 160 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={EDGE} fill={main} />
      <path d="M140 0C137 30 143 60 138 100L134 100C138 64 132 30 136 0Z" fill={band} opacity=".92" />
      <path d="M131 0C129 34 133 70 130 100L129 100C131 70 127 34 130 0Z" fill="#fff3cf" opacity=".55" />
      <path d="M24 0C27 30 21 66 25 100L21 100C17 66 23 30 20 0Z" fill={band} opacity=".55" />
    </svg>
  );
});

export function RealmCard({ card, reduced, ms }) {
  const bg = REALM_BACKDROPS[card.realm] || REALM_BACKDROPS.paataala;
  return (
    <div className={`ew-realmcard ${reduced ? 'is-reduced' : ''}`} role="status" style={{ '--card-ms': `${ms}ms` }}>
      <div className="ew-realmcard-bg" style={{ backgroundImage: `url(${bg})` }} />
      <div className="ew-realmcard-shade" />
      <span className="ew-realmcard-corners" aria-hidden="true">
        <Corner className="is-tl" />
        <Corner className="is-tr" />
        <Corner className="is-bl" />
        <Corner className="is-br" />
      </span>
      <div className="ew-realmcard-text">
        {REALM_DEVA[card.realm] && (
          <p className="ew-realmcard-deva" lang="sa">
            {REALM_DEVA[card.realm]}
          </p>
        )}
        <h2 className="ew-realmcard-title">{card.title}</h2>
        <Divider className="ew-realmcard-line" />
        <p className="ew-realmcard-sub">{card.sub}</p>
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
          const ms = (d.duration || 1) * 1000 + CARD_HOLD_MS;
          setCard({ ...c, realm: REALM_BACKDROPS[realm] ? realm : 'paataala', key: Date.now(), ms });
          uiSound(ctx, 'reward', { el: 'realm-card' });
          later(() => setCard(null), ms);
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
  return (
    <>
      {t && (
        <div
          key={t.n}
          className={`ew-tr is-${look.variant} is-${look.dir} is-${look.tone} is-${t.phase}`}
          style={{ '--tr-dur': `${t.duration}s` }}
          aria-hidden="true"
        >
          {look.variant === 'wipe' ? (
            <div className="ew-tr-ink" key={t.phase}>
              <InkSheet tone={look.tone} />
            </div>
          ) : (
            <div className="ew-tr-fade" key={t.phase} />
          )}
        </div>
      )}
      {card && <RealmCard key={card.key} card={card} reduced={reduced} ms={card.ms} />}
    </>
  );
}
