// The blessing offer (UI agent + UI motion), menu 'offer' with snapshot `offer: [{ id, giver, side, kind, slot, pair, name, text, rarity,
// level, replaces, levelTo?, soma?, stats? }]` and `offerKind` ('blessing' | 'soma' | 'forge'). It moves by kit/MOTION.md; the beats
// are OFFER_T (offer.js), the look is offer.css. Hard paint everywhere: the gift's light is flat shards, rings and bands, never a glow.
//
//  1. THE GIVER SPEAKS (blessing / forge). While the gift collapses into light in the world (render/vfx/boon.js) the scrim comes up; at
//     260 ms the giver's portrait arrives white-hot and cools over 300 ms while it slides 20 px toward the box in 150 ms, a painted
//     flare and a light column shoot from it, and behind it shards of their light turn slowly, a new one every 200-250 ms (offer/
//     Rays.jsx). The box's wet ink lands, its brush stroke uncovers the WHOLE line (no typewriter), the name tab strokes in after it.
//     A press is taken from 560 ms (E / Enter / Space / click / A; Esc / B at once); the box's ink pulls back, the giver leaves the way
//     it came, still moving, and 170 ms later the choice starts. The giver's particles (<Ambient preset="offer">) drift throughout.
//  2. THE CHOICE. The dim drops at once. Ink bursts from the orb's corner and the panel is revealed inside it (0-330 ms), one frame of
//     gold leaf, flecks fly off its corners. The three cards land TOGETHER under one giver-tinted wash that clears in 300 ms. The orb
//     is the hero: a white starburst in 4 drawn frames, a light streak along the banner, inked rings settling by 530 ms, then its light
//     breathes at random 0.5-1.5 s half-cycles while its shards turn. The banner strokes in, its title lands from 1.2x and creeps.
//     The first card takes the highlight at 250 ms; input opens at 600 ms (earlier presses are ignored) with the keyword panels.
//     Focus (mouse, keys, pad): a 100 ms highlight frame, a hover sound, a halo of gold flecks along the card's edges (offer/Halo.jsx).
//  3. THE PICK. ctx.run.choose at once (chooseBlessing: control is back immediately). The chosen card reads pale gold for one frame,
//     then the giver's brush streaks sweep off it; the other cards, the panel and the banner leave as their ink played backwards; the
//     whole screen is gone by 420 ms. UiRoot remounts a frozen copy of the closed menu inside <MenuLeaving value>; that copy reads the
//     pick back (noteOffer) and plays the exit from where the live screen left it (--xt).
// Pick: click / tap, 1 2 3, arrows + Enter, d-pad + A. Reduced motion: plain fades, no particles, no loops (offer.css).
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, castIcon } from '../Icons.jsx';
import { Glyph } from '../Glyph.jsx';
import { ART, SIDES, SPEAKERS, giverInfo, paletteVars, rarityInfo } from '../art.js';
import { blessingElement } from '../format.js';
import { focusInitial, useMenuInput } from '../useMenuInput.js';
import { NEXT_KEYS } from '../dialogue.js';
import { MenuLeaving } from '../menuExit.js';
import { ArtIcon, Nameplate, Pips, Plate } from '../kit/Kit.jsx';
import Ambient from '../kit/Ambient.jsx';
import { Flecks, InkBlot, Leaf, inkClass, inkStyle } from '../kit/ink.js';
import { BEAT } from '../kit/motion.js';
import { blessingIconUrl, iconUrl } from '../kit/icons.js';
import { uiSound } from '../kit/sound.js';
import { markSeen, seenSet } from '../hud.js';
import { KEYWORDS, OFFER_T, cardKeywords, cardMarkers, cardTag, giverLine, offerBanner, offerGiver, richText } from './offer.js';
import { cardStats } from './boonStats.js';
import { breathe, prefersReduced, streakSpecs } from './offer/fx.js';
import Rays from './offer/Rays.jsx';
import Halo from './offer/Halo.jsx';
import './offer.css';

const DIGITS = {
  Digit1: 0,
  Digit2: 1,
  Digit3: 2,
  Numpad1: 0,
  Numpad2: 1,
  Numpad3: 2,
};
/** From the pick to ctx.run.choose: none. The run takes the blessing at once and the player moves again (kit/MOTION.md rule 2). */
export const CHOOSE_MS = 0;
/** How long the pick's exit plays (on the leaving copy; menuExit.js keeps it mounted EXIT_MS_BY_MENU.offer). */
export const PICK_EXIT_MS = OFFER_T.gone;
/** The world's collapse into light plays first (render/vfx/boon.js: the pop is at 0.3 s), then the giver appears. */
export const GREET_DELAY_MS = OFFER_T.greetDelay;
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

// What the live screen last showed: { key, phase, pick, pickAt }. The leaving copy UiRoot mounts once the menu has closed is a NEW
// instance (its state starts fresh), so it reads this to play the right exit from the right moment.
let shown = null;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/** Record what the live offer shows (exported for tests). */
export function noteOffer(rec) {
  shown = rec ? { ...rec } : null;
}
/** What the leaving copy of offer `key` plays: { phase, pick, xt (ms already spent in the pick's exit) }. */
export function leavingView(key, at = now()) {
  if (!shown || shown.key !== key) return { phase: 'choose', pick: null, xt: 0 };
  const xt = shown.pickAt != null ? Math.max(0, Math.min(PICK_EXIT_MS, at - shown.pickAt)) : 0;
  return { phase: shown.phase || 'choose', pick: shown.pick || null, xt: Math.round(xt) };
}

/** An exit's ink timing, shifted back by the time the exit has already run (--xt, set on the screen). */
const exitInk = (ms, delay = 0) => ({ '--ink-ms': `${ms}ms`, '--ink-delay': `calc(${delay}ms + var(--xt, 0ms))` });

/** A random, out-of-phase idle loop for one mount: { '--<name>-d', '--<name>-delay' } (MOTION.md rule 11). */
function useLoop(name, min, max) {
  const [v] = useState(() => {
    const d = Math.round(min + Math.random() * (max - min));
    return { [`--${name}-d`]: `${d}ms`, [`--${name}-delay`]: `${-Math.round(Math.random() * d)}ms` };
  });
  return v;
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
export function GemFrame({ url, fallback, rarity = 'common', style }) {
  return (
    <span className={`ew-gem is-${rarity}`} aria-hidden="true" style={style}>
      <span className="ew-gem-plate" />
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

/** The giver's brush streaks sweeping off the chosen card (one-shot; the exit's --xt keeps them in step on the leaving copy). */
function PickStreaks({ seed }) {
  const specs = useMemo(() => streakSpecs(9, seed), [seed]);
  return (
    <span className="ew-bstreaks" aria-hidden="true">
      {specs.map((s, i) => (
        <i
          key={i}
          className={s.dir < 0 ? 'is-l' : undefined}
          style={{ '--y': `${s.y}%`, '--x0': `${s.x}%`, '--len': `${s.len}em`, '--th': `${s.th}em`, '--dx': `${s.dx}em`, '--d': `${s.d}ms`, '--ms': `${s.ms}ms` }}
        />
      ))}
    </span>
  );
}

export function OfferCard({ card, index, device, onPick, onFocusCard, seen, state = null, focused = false, reduced = false, inkOut = true }) {
  const giver = giverInfo(card.giver);
  const side = SIDES[card.side] || SIDES[giver.side] || { id: card.side || 'forge', name: 'Forge' };
  const rarity = rarityInfo(card.rarity);
  const el = blessingElement(card);
  const m = cardMarkers(card, seen);
  const who = m.pair ? `${m.pair[0]} + ${m.pair[1]}` : card.side === 'forge' ? 'Mayasura' : giver.name;
  const stat = cardStats(card, 1)[0];
  const statText = stat ? ` ${stat.label} ${stat.from != null ? `${stat.from} to ` : ''}${stat.to}${stat.unit ? ` ${stat.unit}` : ''}.` : '';
  const shine = useLoop('gs', 3800, 6200);
  const out = state === 'dismissed' && inkOut;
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
      <span className={`ew-card-in ${out ? inkClass('burst-l', 'out') : ''}`} style={out ? exitInk(200, 0) : undefined}>
        <span className="ew-card-bg" aria-hidden="true" />
        <span className="ew-card-hl" aria-hidden="true" />
        <span className="ew-card-pointer" aria-hidden="true" />
        <GemFrame url={blessingIconUrl(card)} fallback={<Icon name={castIcon(el)} size="62%" />} rarity={rarity.id} style={shine} />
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
        <span className="ew-card-wash" aria-hidden="true" />
        <span className="ew-card-shade" aria-hidden="true" />
        {!state && <Halo active={focused} reduced={reduced} />}
        <span className="ew-card-flash" aria-hidden="true" />
        {state === 'chosen' && !reduced && <PickStreaks seed={index + 1} />}
      </span>
    </button>
  );
}

// ------------------------------------------------------------------ the orb top-left: the hero of the choice's entrance
const BEAMS = [-9, 5, 19, 33, 126];
// painted stars as crossed flat bars inside ONE layer (no clip-path: a clipped, animated layer is costly to raster on an integrated GPU)
const BURST = [1, 0.62, 0.86, 0.55, 1, 0.66, 0.8, 0.58]; // 16 points, every other one short
const FLARE = [1, 0.74, 1, 0.74]; // 8 points
function BoonOrb({ giver, live, reduced }) {
  const sigil =
    giver === 'soma' ? iconUrl('currency', 'soma') : giver === 'mayasura' ? iconUrl('weapons', 'khadga') : iconUrl('givers', giver);
  const pool = useRef(null);
  const beams = useRef([]);
  useEffect(() => {
    if (!live || reduced || prefersReduced()) return undefined;
    // the orb's light breathes at random 0.5-1.5 s half-cycles (never on a beat); each long beam flickers on its own
    const stops = [breathe(pool.current, { from: 1, to: 0.62, min: 500, max: 1500, delay: OFFER_T.ringsEnd })];
    beams.current.forEach((b, i) => stops.push(breathe(b, { from: 1, to: 0.3 + (i % 3) * 0.12, min: 400, max: 900, delay: OFFER_T.ringsEnd + i * 37 })));
    return () => stops.forEach((s) => s());
  }, [live, reduced]);
  return (
    <div className="ew-borb" aria-hidden="true">
      <span className="ew-borb-pool">
        <i ref={pool} />
      </span>
      {live && <Rays n={10} className="ew-borb-rays" life={[2400, 3400]} scale={[0.7, 1.15]} live={3} start={OFFER_T.orbAt + 180} reduced={reduced} />}
      <span className="ew-borb-beams">
        {BEAMS.map((a, i) => (
          <i key={i} style={{ '--a': `${a}deg`, '--b': i }}>
            <b ref={(n) => (beams.current[i] = n)} />
          </i>
        ))}
      </span>
      <span className="ew-borb-burst">
        {BURST.map((len, k) => (
          <i key={k} style={{ '--k': k, '--len': len }} />
        ))}
      </span>
      <span className="ew-borb-streak" />
      <span className="ew-borb-rings">
        {[0, 1, 2].map((k) => (
          <i key={k} style={{ '--k': k }} />
        ))}
      </span>
      <span className="ew-borb-disc">
        <span className="ew-borb-face">
          <ArtIcon url={sigil} fallback={<Icon name={castIcon(giverInfo(giver).element)} size="60%" />} />
        </span>
        <span className="ew-borb-hot" />
      </span>
    </div>
  );
}

/**
 * Decodes the exit's ink sheets at their exit sizes while the player chooses (an almost invisible ink block under the panel): an
 * ink sheet used for the first time is not ready for a frame or two, and a masked element hides until it is (kit/ink.js).
 */
function ExitWarm() {
  return (
    <span className="ew-bwarm" aria-hidden="true">
      <i className="is-tl" />
      <i className="is-l" />
      <i className="is-stroke" />
    </span>
  );
}

function Banner({ giver, kind, ink }) {
  const { title, epithet } = offerBanner(giver, kind);
  const words = title.split(' ');
  const glint = useLoop('gl', 4600, 7000);
  return (
    <header className={`ew-bbanner ${ink.className}`} style={{ ...ink.style, ...glint }}>
      <span className="ew-bbanner-plate" aria-hidden="true" />
      <span className="ew-bbanner-end is-l" aria-hidden="true" />
      <span className="ew-bbanner-end is-r" aria-hidden="true" />
      <h2 className="ew-bbanner-title" aria-label={title}>
        {words.map((w, wi) => (
          <span key={wi} className="ew-bbanner-word" aria-hidden="true">
            {[...w].map((ch, ci) => (
              <span key={ci} className="ew-bbanner-ch">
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
  return (
    <svg className="ew-bframe-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <rect className="ew-bframe-trace is-out" x="0.3" y="0.3" width="99.4" height="99.4" />
      <rect className="ew-bframe-trace is-in" x="1.3" y="1.1" width="97.4" height="97.8" />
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
  const breath = useLoop('br', 1600, 2500);
  const rim = useLoop('rim', 2200, 3600);
  return (
    <div className="ew-bhero" aria-hidden="true" style={{ '--hero': `url('${src}')`, ...breath, ...rim }}>
      <span className="ew-bhero-fig">
        <img className="ew-bhero-img" src={src} alt="" draggable="false" decoding="sync" />
        <span className="ew-bhero-rim" />
        <span className="ew-bhero-dark" />
      </span>
    </div>
  );
}

function Vessel() {
  const breath = useLoop('br', 1600, 2500);
  return (
    <span className="ew-offer-vessel" aria-hidden="true" style={breath}>
      <span className="ew-offer-vessel-in">
        <ArtIcon url={iconUrl('currency', 'soma')} />
      </span>
    </span>
  );
}

// ------------------------------------------------------------------ beat 1: the giver speaks
function Greeting({ giver, line, device, leaving, onAdvance, reduced }) {
  const info = SPEAKERS[giver] || {};
  const name = info.name || giverInfo(giver).name;
  const sub = info.title || giverInfo(giver).title;
  const por = `${ART}/portraits/${giver}.webp`;
  const breath = useLoop('br', 1600, 2500);
  const T = OFFER_T;
  const boxInk = leaving ? { className: inkClass('stroke', 'out'), style: inkStyle(BEAT.bubbleOut, 0) } : { className: inkClass('stroke'), style: inkStyle(BEAT.bubbleIn, T.lineAt) };
  const nameInk = leaving ? { className: inkClass('stroke', 'out'), style: inkStyle(BEAT.bubbleOut, 0) } : { className: inkClass('stroke'), style: inkStyle(200, T.nameAt) };
  return (
    <div
      className={`ew-bgreet ${leaving ? 'is-leaving' : ''}`}
      onClick={onAdvance}
      role="dialog"
      aria-label={`${name} speaks`}
      style={{ '--gd': `${T.greetDelay}ms`, '--por': `url('${por}')` }}
    >
      <div className="ew-bgreet-por">
        <span className="ew-bgreet-flare" aria-hidden="true">
          {FLARE.map((len, k) => (
            <i key={k} style={{ '--k': k, '--len': len }} />
          ))}
        </span>
        <span className="ew-bgreet-streak" aria-hidden="true" />
        <Rays n={14} className="ew-bgreet-rays" start={T.greetDelay + 120} reduced={reduced} />
        <span className="ew-bgreet-fig">
          <span className="ew-bgreet-breath" style={breath}>
            <img className="ew-bgreet-img" src={por} alt="" draggable="false" decoding="sync" />
            <span className="ew-bgreet-hot" aria-hidden="true" />
            {leaving && <span className="ew-bgreet-dark" aria-hidden="true" />}
          </span>
        </span>
      </div>
      <div className="ew-bgreet-box">
        {!leaving && !reduced && <InkBlot kind="stroke" ms={BEAT.blotInk} delay={T.boxAt} hold={100} />}
        <div className={`ew-bgreet-ink ${boxInk.className}`} style={boxInk.style}>
          <span className="ew-bgreet-bg" aria-hidden="true" />
          <p className="ew-bgreet-text" aria-live="polite">
            {line}
          </p>
          <span className="ew-bgreet-next" aria-hidden="true">
            {device === 'touch' ? <Icon name="next" size="0.9em" /> : <Glyph action="interact" device={device} keyLabel="E" />}
            <span className="ew-bgreet-chev" />
          </span>
        </div>
        <Nameplate className={`ew-bgreet-name ${nameInk.className}`} style={nameInk.style} sub={sub}>
          {name}
        </Nameplate>
      </div>
    </div>
  );
}

function Hints({ device }) {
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

/** The offer screen; keyed by the offer itself, so a new offer is a fresh screen (and a fresh entrance). */
export default function Offer(props) {
  const offer = Array.isArray(props.snap?.offer) ? props.snap.offer.slice(0, 3) : [];
  const offerKey = `${offer.map((c) => c?.id).join('|')}/${props.snap?.offerKind || ''}`;
  return <OfferScreen key={offerKey} {...props} offer={offer} offerKey={offerKey} />;
}

function OfferScreen({ game, snap, device, reduced = false, offer, offerKey }) {
  const ctx = game.ctx;
  const leaving = useContext(MenuLeaving);
  const root = useRef(null);
  const kind = snap.offerKind || null;
  const giver = offerGiver(offer, kind);
  const line = giverLine(giver, offer);
  const speaks = giverSpeaks(giver) && !!line && offer.length > 0;
  // the leaving copy (a new instance) starts where the live screen left off
  const [left] = useState(() => (leaving ? leavingView(offerKey) : null));
  const [phase, setPhase] = useState(left ? left.phase : speaks ? 'greet' : 'choose');
  const [greetLeaving, setGreetLeaving] = useState(!!left && left.phase === 'greet');
  const [chosen, setChosen] = useState(left?.pick || null);
  const [xt] = useState(left ? left.xt : 0);
  const [focus, setFocus] = useState(0);
  const [focusOn, setFocusOn] = useState(false);
  const [ready, setReady] = useState(false);
  const [keysTop, setKeysTop] = useState(null);
  const picked = useRef(!!left);
  const readyRef = useRef(false);
  const focusRef = useRef(0);
  const openedAt = useRef(0);
  const seen = useMemo(() => seenSet(ctx.save?.get?.('seenBlessings', [])), [ctx]);

  useEffect(() => {
    if (leaving || !offer.length) return;
    ctx.save?.set?.('seenBlessings', markSeen(ctx.save?.get?.('seenBlessings', []), offer.map((c) => c?.id).filter(Boolean)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, offerKey, leaving]);
  useEffect(() => {
    if (!leaving && !picked.current) noteOffer({ key: offerKey, phase, pick: null, pickAt: null }); // a pick notes itself (pick())
  }, [leaving, offerKey, phase]);
  useEffect(() => {
    openedAt.current = now();
  }, []);
  // while the giver speaks, decode the choice's pictures off the main thread (its first frame then only composites them)
  useEffect(() => {
    if (leaving || phase !== 'greet') return;
    for (const im of root.current?.querySelectorAll('.ew-bstage img') || []) im.decode?.().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const timers = useRef([]);
  const later = (ms, fn) => timers.current.push(setTimeout(fn, ms));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // ---- beat 1
  const goChoose = () => {
    if (leaving || phase !== 'greet' || greetLeaving) return;
    uiSound(ctx, 'tick', { el: 'offer-greet' });
    setGreetLeaving(true);
    later(reduced ? 0 : OFFER_T.greetOut, () => setPhase('choose'));
  };
  const advanceGreet = () => {
    if (phase !== 'greet') return;
    if (!reduced && now() - openedAt.current < OFFER_T.greetAccept) return; // the line has to be seen first
    goChoose();
  };

  // ---- beat 2: the first card takes the highlight as the cards land; input (and the keyword panels) open at BEAT.inputOpen
  useEffect(() => {
    if (phase !== 'choose' || leaving) return undefined;
    const ts = [
      setTimeout(
        () => {
          focusInitial(root.current?.querySelector('.ew-cards'));
          setFocusOn(true);
        },
        reduced ? 0 : OFFER_T.focusAt,
      ),
      setTimeout(() => {
        readyRef.current = true;
        setReady(true);
      }, OFFER_T.inputOpen),
    ];
    return () => ts.forEach(clearTimeout);
  }, [phase, reduced, leaving]);

  // the keyword panels sit level with the card in focus; every focus change is heard
  const focusCard = (i) => {
    if (leaving || picked.current) return;
    if (i !== focusRef.current) {
      focusRef.current = i;
      setFocus(i);
      uiSound(ctx, 'hover', { el: offer[i]?.id, menu: 'offer' });
    }
    const stage = root.current?.querySelector('.ew-bstage');
    const el = root.current?.querySelectorAll('.ew-card')[i];
    if (stage && el) setKeysTop(Math.round(el.getBoundingClientRect().top - stage.getBoundingClientRect().top));
  };

  // ---- beat 3: the run takes the blessing at once (one painted frame later: the press is SEEN in the very next frame, then the
  // menu closes and UiRoot remounts the leaving copy, whose mount cost would otherwise hide the first frame of the exit)
  const pending = useRef(null);
  const commit = () => {
    const card = pending.current;
    pending.current = null;
    if (card) chooseBlessing(ctx, card);
  };
  useEffect(() => () => commit(), []); // never lose a pick, whatever unmounts the screen
  const pick = (card) => {
    if (leaving || picked.current || !card || phase !== 'choose' || !readyRef.current) return;
    picked.current = true;
    noteOffer({ key: offerKey, phase: 'choose', pick: card.id, pickAt: now() });
    setChosen(card.id);
    uiSound(ctx, 'reward', { el: card.id });
    pending.current = card;
    if (reduced || typeof requestAnimationFrame !== 'function') commit();
    else requestAnimationFrame(() => setTimeout(commit, 0));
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
      // a held Enter / Space repeats the focused card's click: only a fresh press may pick
      if (e.repeat && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space')) return true;
      const i = DIGITS[e.code];
      if (i == null || !offer[i]) return false;
      if (!readyRef.current) return true; // too early: a held key must not pick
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

  const choosing = phase !== 'greet' && (!!chosen || leaving);
  const enter = phase === 'choose' && !choosing;
  const exiting = leaving && phase !== 'greet'; // the ink exits run on the leaving copy (the live one only flashes the pick first)
  const phaseCls = exiting ? 'leave' : phase;
  /** An element's ink: drawn in on the choice's entrance, played backwards on its exit (leaving copy), none before. */
  const ink = (k, ms, delay, outMs, outDelay) =>
    exiting ? { className: inkClass(k, 'out'), style: exitInk(outMs, outDelay) } : enter ? { className: inkClass(k), style: inkStyle(ms, delay) } : { className: '', style: undefined };
  const panel = ink('burst-tl', BEAT.panelInk, OFFER_T.panelAt, OFFER_T.exitInk, 30);
  const banner = ink('stroke', BEAT.bannerIn - 60, 60, 200, 40);
  const focused = offer[Math.min(focus, offer.length - 1)] || null;
  return (
    <div
      className={`ew-menu ew-offer is-${phaseCls} ${choosing ? 'is-choosing' : ''} ${speaks ? 'has-greet' : ''} ${ready ? 'is-ready' : ''} ${leaving ? 'is-copy' : ''} is-inkexit`}
      ref={root}
      style={{ ...paletteVars(giver), '--light': GIVER_LIGHT[giver] || '#ffe998', '--xt': `${-xt}ms` }}
      data-giver={giver || undefined}
    >
      <div className="ew-offer-dim" aria-hidden="true" />
      {!leaving && <Ambient preset="offer" giver={giver} tier={ctx.quality?.tier || 'medium'} reduced={reduced} className="ew-offer-amb" />}
      {phase === 'greet' && (
        <Greeting giver={giver} line={line} device={device} leaving={greetLeaving} onAdvance={advanceGreet} reduced={reduced} />
      )}
      <div className="ew-bstage" inert={phase !== 'choose' || undefined}>
        {giver && giver !== 'soma' && <Hero />}
        {giver === 'soma' && <Vessel />}
        {giver && <Banner giver={giver} kind={kind} ink={banner} />}
        {giver && <BoonOrb giver={giver} live={enter} reduced={reduced} />}
        <div className="ew-bpanel">
          {enter && !reduced && <InkBlot kind="burst-tl" ms={BEAT.blotInk} hold={140} />}
          {enter && ready && !reduced && <ExitWarm />}
          <section className={`ew-bframe ${enter ? panel.className : ''}`} style={enter ? panel.style : undefined}>
            <span className={`ew-bframe-skin ${exiting ? panel.className : ''}`} style={exiting ? panel.style : undefined} aria-hidden="true">
              <span className="ew-bframe-bg" />
              <FrameLines />
            </span>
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
                    focused={focusOn && focus === i && !choosing}
                    reduced={reduced}
                    inkOut={exiting}
                    state={choosing ? (chosen === c.id ? 'chosen' : 'dismissed') : null}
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
            {enter && !reduced && <Leaf delay={OFFER_T.landed} />}
          </section>
          {enter && !reduced && (
            <>
              <Flecks n={9} seed={3} x="2%" y="1.5%" dir={-135} arc={110} delay={OFFER_T.landed} />
              <Flecks n={7} seed={8} x="98%" y="98.5%" dir={45} arc={110} delay={OFFER_T.landed + 30} />
            </>
          )}
        </div>
        {phase === 'choose' && ready && !choosing && <KeywordPanel card={focused} device={device} top={keysTop} />}
        {offer.length > 0 && <Hints device={device} />}
      </div>
    </div>
  );
}
