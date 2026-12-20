// The blessing offer (UI agent), menu 'offer' with snapshot `offer: [{ id, giver, side, kind, slot, pair, name, text, rarity, level,
// replaces, levelTo?, soma?, stats? }]` and `offerKind` ('blessing' | 'soma' | 'forge'). Two beats, animation everywhere:
//
//  1. THE GIVER SPEAKS (blessing / forge): while the gift collapses into light in the world (render/vfx/boon.js) the screen dims, the
//     giver's painted portrait slides in lit from behind in their colour, the name tab (with who they are) wipes in, the box draws
//     in and their line types out. E / Enter / Space / click / A: the first press finishes the line, the next goes on; Esc / B goes on.
//  2. THE CHOICE: the world blurs and darkens; the prince's portrait slides in at the left with a rim of the giver's light; the gift's
//     orb blazes top-left, its rays turning and flickering, light streaking across the banner; the banner unrolls and its letter-spaced
//     title ("BLESSINGS OF INDRA") drops in letter by letter over the giver's epithet; the frame's gold line traces itself round and
//     its corners pop; "Choose one:" and the three cards stagger in, each icon in a rarity-tinted gold diamond with a slow shimmer,
//     the name and its rarity, the description with bold keywords, a stat line (old -> new in green). Focus (mouse, keys, pad, touch)
//     lifts and lights a card and opens the little keyword panels beside the frame. Choosing flashes the card, the others fall away,
//     then the whole screen leaves (banner rolls up, the orb flares out) and ctx.run.choose(id).
// Pick: click / tap, 1 2 3, arrows + Enter, d-pad + A. Reduced motion: everything fades (ew.css), loops stop.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, castIcon } from '../Icons.jsx';
import { Glyph } from '../Glyph.jsx';
import { ART, SIDES, SPEAKERS, giverInfo, paletteVars, rarityInfo } from '../art.js';
import { blessingElement, typedCount, TYPE_CPS } from '../format.js';
import { focusInitial, useMenuInput } from '../useMenuInput.js';
import { NEXT_KEYS } from '../dialogue.js';
import { ArtIcon, Nameplate, Pips, Plate } from '../kit/Kit.jsx';
import { blessingIconUrl, iconUrl } from '../kit/icons.js';
import { uiSound } from '../kit/sound.js';
import { markSeen, seenSet } from '../hud.js';
import { KEYWORDS, cardKeywords, cardMarkers, cardTag, giverLine, offerBanner, offerGiver, richText } from './offer.js';
import { cardStats } from './boonStats.js';
import './offer.css';

const DIGITS = {
  Digit1: 0,
  Digit2: 1,
  Digit3: 2,
  Numpad1: 0,
  Numpad2: 1,
  Numpad3: 2,
};
/** From the pick to ctx.run.choose: the chosen card flashes, the others fall, the screen leaves. */
export const CHOOSE_MS = 640;
/** The world's collapse into light plays first (render/vfx/boon.js: the pop is at 0.3 s), then the giver appears. */
export const GREET_DELAY_MS = 260;
/** The giver's colour of light (the same as the world's beam and orb: render/vfx/pickups.js GIVER_COLOURS). */
export const GIVER_LIGHT = Object.freeze({
  indra: '#d6ecff',
  agni: '#ff8a2a',
  varuna: '#2ed3c2',
  vishasura: '#a64dff',
  mayasura: '#ffb35a',
  soma: '#cfe3ff',
});

/** Pick a card once: the run's choose(), then close the offer unless the run already opened something else. */
export function chooseBlessing(ctx, card) {
  if (!card) return false;
  ctx.emit?.('ui:choose', { id: card.id, giver: card.giver });
  ctx.run?.choose?.(card.id);
  if (ctx.state?.menu === 'offer') ctx.closeMenu?.();
  return true;
}

/** A description with its numbers, status words and keywords picked out. */
export function RichText({ text }) {
  return richText(text).map((s, i) =>
    s.t === 'text' ? (
      s.v
    ) : (
      <em key={i} className={`ew-rt is-${s.t} ${s.el ? `is-${s.el}` : ''}`}>
        {s.v}
      </em>
    ),
  );
}

/** Does this giver speak before the choice (a painted portrait and a line)? */
export function giverSpeaks(giver) {
  return !!giver && giver !== 'soma' && !!SPEAKERS[giver];
}

// ------------------------------------------------------------------ the diamond: a rarity-tinted gold frame, the painted icon inside
const GEM_D = 'M50 2 L98 50 L50 98 L2 50 Z';
const GEM_IN = 'M50 11 L89 50 L50 89 L11 50 Z';
function Bud({ x, y, r }) {
  // a small lotus bud on a point of the diamond (three petals)
  return (
    <g transform={`translate(${x} ${y}) rotate(${r})`} className="ew-gem-bud">
      <path d="M0 -8 C4.5 -3.5 4.5 2 0 5 C-4.5 2 -4.5 -3.5 0 -8 Z" />
      <path d="M0 5 C-6 4 -9.5 0 -9.5 -4.5 C-5 -3.5 -2 0 0 5 Z" />
      <path d="M0 5 C6 4 9.5 0 9.5 -4.5 C5 -3.5 2 0 0 5 Z" />
    </g>
  );
}
export function GemFrame({ url, fallback, rarity = 'common' }) {
  return (
    <span className={`ew-gem is-${rarity}`} aria-hidden="true">
      <span className="ew-gem-glow" />
      <span className="ew-gem-art">
        <ArtIcon url={url} fallback={fallback} />
        <span className="ew-gem-shine ew-anim-loop" />
      </span>
      <svg className="ew-gem-frame" viewBox="-8 -8 116 116" preserveAspectRatio="xMidYMid meet">
        <path className="ew-gem-ink" d={GEM_D} />
        <path className="ew-gem-band" d={GEM_D} />
        <path className="ew-gem-hi" d={GEM_D} />
        <path className="ew-gem-in" d={GEM_IN} />
        <Bud x={50} y={2} r={0} />
        <Bud x={98} y={50} r={90} />
        <Bud x={50} y={98} r={180} />
        <Bud x={2} y={50} r={270} />
      </svg>
    </span>
  );
}

function StatLine({ s }) {
  if (!s) return null;
  return (
    <span className="ew-boon-stat">
      <span className="ew-boon-stat-label">{s.label}:</span>
      <span className="ew-boon-stat-val ew-num">
        {s.from != null && (
          <>
            <span className="is-from">{s.from}</span>
            <span className="ew-boon-arrow" aria-hidden="true" />
          </>
        )}
        <span className="is-to">
          {s.to}
          {s.unit ? <small> {s.unit}</small> : null}
        </span>
      </span>
    </span>
  );
}

export function OfferCard({ card, index, device, onPick, onFocusCard, seen, state = null }) {
  const giver = giverInfo(card.giver);
  const side = SIDES[card.side] || SIDES[giver.side] || { id: card.side || 'forge', name: 'Forge' };
  const rarity = rarityInfo(card.rarity);
  const el = blessingElement(card);
  const m = cardMarkers(card, seen);
  const who = m.pair ? `${m.pair[0]} + ${m.pair[1]}` : card.side === 'forge' ? 'Mayasura' : giver.name;
  const stat = cardStats(card, 1)[0];
  const statText = stat ? ` ${stat.label} ${stat.from != null ? `${stat.from} to ` : ''}${stat.to}${stat.unit ? ` ${stat.unit}` : ''}.` : '';
  return (
    <button
      type="button"
      className={`ew-card is-${side.id} is-${rarity.id} ${state ? `is-${state}` : ''}`}
      style={{
        ...paletteVars(card.side === 'forge' ? 'mayasura' : card.giver),
        '--i': index,
      }}
      onClick={() => onPick(card)}
      onFocus={() => onFocusCard?.(index)}
      onPointerEnter={() => onFocusCard?.(index)}
      data-autofocus={index === 0 ? '' : undefined}
      data-ui={`offer-${card.id}`}
      data-sound="none"
      aria-label={`${card.name}. ${rarity.name} ${cardTag(card)}. ${card.text || ''}${statText}`}
    >
      <span className="ew-card-in ew-anim">
        <span className="ew-card-bg" aria-hidden="true" />
        <span className="ew-card-sheen" aria-hidden="true" />
        <span className="ew-card-pointer" aria-hidden="true" />
        <GemFrame url={blessingIconUrl(card)} fallback={<Icon name={castIcon(el)} size="62%" />} rarity={rarity.id} />
        <span className="ew-card-body">
          <span className="ew-card-head">
            <span className="ew-card-name">{card.name || 'A blessing'}</span>
            <span className="ew-card-rarity">{rarity.name}</span>
          </span>
          <span className="ew-card-sub">
            <span className="ew-card-tag">{cardTag(card)}</span>
            <span className="ew-card-giver">
              {who}
              {!m.pair && card.side !== 'forge' ? ` · ${side.name}` : ''}
            </span>
            {m.isNew && <span className="ew-card-new">New</span>}
          </span>
          <span className="ew-card-text">
            <RichText text={card.text || ''} />
          </span>
          <span className="ew-card-foot">
            <StatLine s={stat} />
            {m.level && (
              <span className="ew-card-level">
                <Pips n={Math.min(10, Math.max(3, m.level.to))} on={m.level.from} next={m.level.to} />
                <span className="ew-num">
                  Lv.{m.level.from}
                  {m.level.to > m.level.from ? ` → ${m.level.to}` : ''}
                </span>
              </span>
            )}
            {m.replaces && (
              <span className="ew-card-replaces">
                Replaces <b>{m.replaces}</b>
              </span>
            )}
          </span>
        </span>
        {device === 'kb' && <kbd className="ew-key ew-card-num">{index + 1}</kbd>}
        <span className="ew-card-flash" aria-hidden="true" />
      </span>
    </button>
  );
}

// ------------------------------------------------------------------ the orb top-left
function BoonOrb({ giver }) {
  const sigil =
    giver === 'soma' ? iconUrl('currency', 'soma') : giver === 'mayasura' ? iconUrl('weapons', 'khadga') : iconUrl('givers', giver);
  return (
    <div className="ew-borb" aria-hidden="true">
      <span className="ew-borb-beams">
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} style={{ '--b': i }} />
        ))}
      </span>
      <span className="ew-borb-rays is-a" />
      <span className="ew-borb-rays is-b" />
      <span className="ew-borb-halo" />
      <span className="ew-borb-core">
        <ArtIcon url={sigil} fallback={<Icon name={castIcon(giverInfo(giver).element)} size="60%" />} />
      </span>
      <span className="ew-borb-ring" />
      <span className="ew-borb-flare" />
    </div>
  );
}

function Banner({ giver, kind }) {
  const { title, epithet } = offerBanner(giver, kind);
  const words = title.split(' ');
  let n = 0;
  return (
    <header className="ew-bbanner">
      <span className="ew-bbanner-plate" aria-hidden="true" />
      <span className="ew-bbanner-end is-l" aria-hidden="true" />
      <span className="ew-bbanner-end is-r" aria-hidden="true" />
      <h2 className="ew-bbanner-title" aria-label={title}>
        {words.map((w, wi) => (
          <span key={wi} className="ew-bbanner-word" aria-hidden="true">
            {[...w].map((ch, ci) => (
              <span key={ci} className="ew-bbanner-ch" style={{ '--i': n++ }}>
                {ch}
              </span>
            ))}
          </span>
        ))}
      </h2>
      {epithet && <p className="ew-bbanner-epithet">{epithet}.</p>}
      <span className="ew-bbanner-glint" aria-hidden="true" />
    </header>
  );
}

function FrameLines() {
  // the gold line that traces itself round the choice frame (pathLength 100: the CSS draws it with the dash offset)
  return (
    <svg className="ew-bframe-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <rect className="ew-bframe-trace is-out" x="0.3" y="0.3" width="99.4" height="99.4" pathLength="100" />
      <rect className="ew-bframe-trace is-in" x="1.3" y="1.1" width="97.4" height="97.8" pathLength="100" />
    </svg>
  );
}

function KeywordPanel({ card, device, top }) {
  const keys = cardKeywords(card, 3);
  if (!card || !keys.length) return null;
  return (
    <aside className="ew-bkeys" key={card.id} aria-label="Keywords" style={top != null ? { '--kt': `${top}px` } : undefined}>
      {keys.map((k, i) => {
        const kw = KEYWORDS[k];
        return (
          <div key={k} className={`ew-bkey ${kw.el ? `is-${kw.el}` : ''}`} style={{ '--i': i }}>
            <p className="ew-bkey-name">
              {kw.name}
              {kw.action && device !== 'touch' && <Glyph action={kw.action} device={device} className="ew-bkey-glyph" />}
            </p>
            <p className="ew-bkey-text">{kw.text}</p>
          </div>
        );
      })}
    </aside>
  );
}

function Hero() {
  const src = `${ART}/portraits/prince.webp`;
  return (
    <div className="ew-bhero" aria-hidden="true" style={{ '--hero': `url('${src}')` }}>
      <span className="ew-bhero-back" />
      <span className="ew-bhero-fig">
        <img className="ew-bhero-img" src={src} alt="" draggable="false" />
        <span className="ew-bhero-wash" />
        <span className="ew-bhero-rim" />
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ beat 1: the giver speaks
function useTypewriter(key, text, reduced, delayMs) {
  const shown = useRef(null);
  const rest = useRef(null);
  const st = useRef({ start: 0, done: false });
  const [done, setDone] = useState(false);
  useEffect(() => {
    st.current = { start: performance.now() + delayMs, done: reduced || !text };
    setDone(st.current.done);
    let raf = 0;
    let last = -1;
    const write = (n) => {
      if (n === last) return;
      last = n;
      if (shown.current) shown.current.textContent = text.slice(0, n);
      if (rest.current) rest.current.textContent = text.slice(n);
    };
    const tick = () => {
      const n = st.current.done ? text.length : typedCount(text, Math.max(0, performance.now() - st.current.start) / 1000, TYPE_CPS, reduced);
      write(n);
      if (n >= text.length) {
        st.current.done = true;
        setDone(true);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [key, text, reduced, delayMs]);
  const reveal = () => {
    if (st.current.done) return false;
    st.current.done = true;
    if (shown.current) shown.current.textContent = text;
    if (rest.current) rest.current.textContent = '';
    setDone(true);
    return true;
  };
  return { shown, rest, done, reveal };
}

function Greeting({ giver, line, device, leaving, onAdvance, typer }) {
  const info = SPEAKERS[giver] || {};
  const name = info.name || giverInfo(giver).name;
  const sub = info.title || giverInfo(giver).title;
  return (
    <div className={`ew-bgreet ${leaving ? 'is-leaving' : ''}`} onClick={onAdvance} role="dialog" aria-label={`${name} speaks`}>
      <div className="ew-bgreet-por">
        <span className="ew-bgreet-light" aria-hidden="true" />
        <img className="ew-bgreet-img" src={`${ART}/portraits/${giver}.webp`} alt="" draggable="false" />
      </div>
      <div className="ew-bgreet-box">
        <span className="ew-bgreet-bg" aria-hidden="true" />
        <Nameplate className="ew-bgreet-name" sub={sub}>
          {name}
        </Nameplate>
        <p className={`ew-bgreet-text ${typer.done ? '' : 'is-typing'}`} aria-live="polite">
          <span ref={typer.shown} className="ew-dlg-shown" />
          <span ref={typer.rest} className="ew-dlg-rest">
            {line}
          </span>
        </p>
        <span className={`ew-bgreet-next ${typer.done ? 'is-ready' : ''}`} aria-hidden="true">
          {device === 'touch' ? <Icon name="next" size="0.9em" /> : <Glyph action="interact" device={device} keyLabel="E" />}
          <span className="ew-bgreet-chev" />
        </span>
      </div>
    </div>
  );
}

// eslint-disable-next-line no-unused-vars
function Hints({ device, n }) {
  if (device === 'touch') return <p className="ew-offer-hint">Tap a blessing to take it</p>;
  return (
    <p className="ew-offer-hint">
      <span>
        <Glyph action="confirm" device={device} />
        Take
      </span>
    </p>
  );
}

export default function Offer({ game, snap, device, reduced = false }) {
  const ctx = game.ctx;
  const root = useRef(null);
  const picked = useRef(false);
  const [chosen, setChosen] = useState(null);
  const [focus, setFocus] = useState(0);
  const [keysTop, setKeysTop] = useState(null);
  const [keysReady, setKeysReady] = useState(false);
  const offer = Array.isArray(snap.offer) ? snap.offer.slice(0, 3) : [];
  const kind = snap.offerKind || null;
  const giver = offerGiver(offer, kind);
  const offerKey = offer.map((c) => c?.id).join('|');
  const line = giverLine(giver, offer);
  const speaks = giverSpeaks(giver) && !!line && offer.length > 0;
  const [phase, setPhase] = useState(speaks ? 'greet' : 'choose');
  const [greetLeaving, setGreetLeaving] = useState(false);
  const seen = useMemo(() => seenSet(ctx.save?.get?.('seenBlessings', [])), [ctx]);
  useEffect(() => {
    if (!offerKey) return;
    ctx.save?.set?.('seenBlessings', markSeen(ctx.save?.get?.('seenBlessings', []), offerKey.split('|')));
  }, [ctx, offerKey]);

  const typer = useTypewriter(offerKey, line, reduced, reduced ? 0 : GREET_DELAY_MS + 380);
  const timers = useRef([]);
  const later = (ms, fn) => timers.current.push(setTimeout(fn, ms));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const goChoose = () => {
    if (phase !== 'greet' || greetLeaving) return;
    uiSound(ctx, 'tick', { el: 'offer-greet' });
    setGreetLeaving(true);
    later(reduced ? 0 : 200, () => setPhase('choose'));
  };
  const advanceGreet = () => {
    if (phase !== 'greet') return;
    if (!typer.reveal()) goChoose();
  };
  useEffect(() => {
    if (phase !== 'choose') return undefined;
    // the first card takes the focus as the cards land (keyboard and pad start there; the mouse just hovers); the keyword panels
    // come once the cards are in
    const t = setTimeout(() => focusInitial(root.current?.querySelector('.ew-cards')), reduced ? 0 : 460);
    const k = setTimeout(() => setKeysReady(true), reduced ? 0 : 820);
    return () => {
      clearTimeout(t);
      clearTimeout(k);
    };
  }, [phase, reduced]);
  // the keyword panels sit level with the card in focus
  const focusCard = (i) => {
    setFocus(i);
    const stage = root.current?.querySelector('.ew-bstage');
    const el = root.current?.querySelectorAll('.ew-card')[i];
    if (stage && el) setKeysTop(Math.round(el.getBoundingClientRect().top - stage.getBoundingClientRect().top));
  };

  const pick = (card) => {
    if (picked.current || !card || phase !== 'choose') return;
    picked.current = true;
    setChosen(card.id);
    uiSound(ctx, 'reward', { el: card.id });
    later(reduced ? 120 : CHOOSE_MS, () => chooseBlessing(ctx, card));
  };
  useMenuInput({
    game,
    menu: 'offer',
    rootRef: root,
    onKey: (e) => {
      if (phase === 'greet') {
        if (NEXT_KEYS.has(e.code)) {
          if (!e.repeat) advanceGreet();
          return true;
        }
        return false;
      }
      const i = DIGITS[e.code];
      if (i == null || !offer[i]) return false;
      root.current?.querySelectorAll('.ew-card')[i]?.focus();
      pick(offer[i]);
      return true;
    },
    onPad: (i) => {
      if (phase !== 'greet') return false;
      if (i === 0) advanceGreet();
      return i === 0;
    },
    onBack: () => {
      if (phase === 'greet') goChoose();
    },
    onMove: (el) => {
      const i = [...(root.current?.querySelectorAll('.ew-card') || [])].indexOf(el);
      if (i >= 0) focusCard(i);
    },
  });
  const focused = offer[Math.min(focus, offer.length - 1)] || null;
  return (
    <div
      className={`ew-menu ew-offer is-${phase} ${chosen ? 'is-choosing' : ''} ${speaks ? 'has-greet' : ''}`}
      ref={root}
      style={{ ...paletteVars(giver), '--light': GIVER_LIGHT[giver] || '#ffe998' }}
      data-giver={giver || undefined}
    >
      <div className="ew-offer-dim" aria-hidden="true" />
      <div className="ew-offer-wash" aria-hidden="true" />
      {phase === 'greet' && <Greeting giver={giver} line={line} device={device} leaving={greetLeaving} onAdvance={advanceGreet} typer={typer} />}
      <div className="ew-bstage" inert={phase !== 'choose' || undefined}>
        {giver && giver !== 'soma' && <Hero />}
        {giver === 'soma' && (
          <span className="ew-offer-vessel" aria-hidden="true">
            <ArtIcon url={iconUrl('currency', 'soma')} />
          </span>
        )}
        {giver && <Banner giver={giver} kind={kind} />}
        {giver && <BoonOrb giver={giver} />}
        <section className="ew-bframe">
          <span className="ew-bframe-bg" aria-hidden="true" />
          <FrameLines />
          {['tl', 'tr', 'bl', 'br'].map((c) => (
            <span key={c} className={`ew-bframe-corner is-${c}`} aria-hidden="true" />
          ))}
          <p className="ew-bframe-choose">{kind === 'soma' ? 'Choose one to strengthen:' : 'Choose one:'}</p>
          <div className="ew-cards" role="group" aria-label="Choose a blessing">
            {offer.length ? (
              offer.map((c, i) => (
                <OfferCard
                  key={c.id || i}
                  card={c}
                  index={i}
                  device={device}
                  onPick={pick}
                  onFocusCard={focusCard}
                  seen={seen}
                  state={chosen ? (chosen === c.id ? 'chosen' : 'dismissed') : null}
                />
              ))
            ) : (
              <div className="ew-empty">
                <p>The shrine is silent.</p>
                <Plate onClick={() => ctx.closeMenu()} data-autofocus>
                  Continue
                </Plate>
              </div>
            )}
          </div>
        </section>
        {phase === 'choose' && keysReady && !chosen && <KeywordPanel card={focused} device={device} top={keysTop} />}
        {offer.length > 0 && <Hints device={device} n={offer.length} />}
      </div>
    </div>
  );
}
