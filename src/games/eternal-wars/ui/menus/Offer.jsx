// The blessing offer (UI agent), menu 'offer' with snapshot `offer: [{ id, giver, side, kind, slot, pair, name, text, rarity, level,
// replaces, levelTo?, soma? }]` and `offerKind` ('blessing' | 'soma' | 'forge'). The giver's painted portrait stands at the left, their
// sigil, name and spoken line head the screen, and three cards rise in. Each card is a HAND-PAINTED frame whose metal and carving is
// the rarity (common bronze, rare silver-blue, epic violet and gold, divine gold with a sun crest); the blessing's painted icon sits in
// the frame's round socket. Cards show the giver, name, slot tag, the description with numbers and status words picked out, level
// buds, "Replaces ..." and "New".
// Pick: click / tap, 1 2 3, arrows + Enter, d-pad + A. The chosen card stamps and the others fall away, then ctx.run.choose(id).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon, castIcon } from '../Icons.jsx';
import { Glyph } from '../Glyph.jsx';
import { ART, SIDES, giverInfo, paletteVars, rarityInfo } from '../art.js';
import { blessingElement } from '../format.js';
import { useMenuInput } from '../useMenuInput.js';
import { ArtIcon, Divider, Pips, Plate } from '../kit/Kit.jsx';
import { blessingIconUrl, iconUrl } from '../kit/icons.js';
import { uiSound } from '../kit/sound.js';
import { markSeen, seenSet } from '../hud.js';
import { cardMarkers, cardTag, giverLine, offerGiver, offerTitle, richText } from './offer.js';
import './offer.css';

const DIGITS = {
  Digit1: 0,
  Digit2: 1,
  Digit3: 2,
  Numpad1: 0,
  Numpad2: 1,
  Numpad3: 2,
};
export const CHOOSE_MS = 460;

/** Pick a card once: the run's choose(), then close the offer unless the run already opened something else. */
export function chooseBlessing(ctx, card) {
  if (!card) return false;
  ctx.emit?.('ui:choose', { id: card.id, giver: card.giver });
  ctx.run?.choose?.(card.id);
  if (ctx.state?.menu === 'offer') ctx.closeMenu?.();
  return true;
}

/** A description with its numbers and status words picked out. */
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

export function OfferCard({ card, index, device, onPick, seen, state = null }) {
  const giver = giverInfo(card.giver);
  const side = SIDES[card.side] || SIDES[giver.side] || { id: card.side || 'forge', name: 'Forge' };
  const rarity = rarityInfo(card.rarity);
  const el = blessingElement(card);
  const m = cardMarkers(card, seen);
  const who = m.pair ? `${m.pair[0]} + ${m.pair[1]}` : card.side === 'forge' ? 'Mayasura' : giver.name;
  return (
    <button
      type="button"
      className={`ew-card is-${side.id} is-${rarity.id} ${state ? `is-${state}` : ''} ew-anim`}
      style={{
        ...paletteVars(card.side === 'forge' ? 'mayasura' : card.giver),
        '--i': index,
      }}
      onClick={() => onPick(card)}
      data-autofocus={index === 0 ? '' : undefined}
      data-ui={`offer-${card.id}`}
      data-sound="none"
      aria-label={`${card.name}. ${rarity.name} ${cardTag(card)}. ${card.text || ''}`}
    >
      <span className="ew-card-bg" aria-hidden="true" />
      {device === 'kb' && <kbd className="ew-key ew-card-num">{index + 1}</kbd>}
      {m.isNew && <span className="ew-card-new">New</span>}
      <span className="ew-card-icon" aria-hidden="true">
        <ArtIcon url={blessingIconUrl(card)} fallback={<Icon name={castIcon(el)} size="62%" />} />
      </span>
      <span className="ew-card-giver">
        {who}
        {!m.pair && (
          <>
            <i aria-hidden="true"> · </i>
            {side.name}
          </>
        )}
      </span>
      <span className="ew-card-name">{card.name || 'A blessing'}</span>
      <span className="ew-card-tag">{cardTag(card)}</span>
      <span className="ew-card-text">
        <RichText text={card.text || ''} />
      </span>
      <span className="ew-card-foot">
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
        <span className="ew-card-rarity">{rarity.name}</span>
      </span>
    </button>
  );
}

function GiverHead({ giver, kind, offer }) {
  const t = offerTitle(giver, kind);
  const line = giverLine(giver, offer);
  const sigil =
    giver === 'soma' ? iconUrl('currency', 'soma') : giver === 'mayasura' ? iconUrl('weapons', 'khadga') : iconUrl('givers', giver);
  return (
    <header className="ew-offer-head ew-anim">
      <span className="ew-offer-sigil" aria-hidden="true">
        <ArtIcon url={sigil} fallback={<Icon name={castIcon(giverInfo(giver).element)} size="60%" />} />
      </span>
      <h2 className="ew-offer-name">{t.title}</h2>
      <p className="ew-offer-sub">{t.sub}</p>
      <Divider size="s" className="ew-offer-div" />
      {line && <p className="ew-offer-line">{line}</p>}
    </header>
  );
}

function Hints({ device, n }) {
  if (device === 'touch') return <p className="ew-offer-hint ew-anim">Tap a blessing to take it</p>;
  return (
    <p className="ew-offer-hint ew-anim">
      {device === 'kb' && (
        <span>
          {Array.from({ length: n }, (_, i) => (
            <kbd key={i} className="ew-key">
              {i + 1}
            </kbd>
          ))}
          Choose
        </span>
      )}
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
  const offer = Array.isArray(snap.offer) ? snap.offer.slice(0, 3) : [];
  const kind = snap.offerKind || null;
  const giver = offerGiver(offer, kind);
  const offerKey = offer.map((c) => c?.id).join('|');
  const seen = useMemo(() => seenSet(ctx.save?.get?.('seenBlessings', [])), [ctx]);
  useEffect(() => {
    if (!offerKey) return;
    ctx.save?.set?.('seenBlessings', markSeen(ctx.save?.get?.('seenBlessings', []), offerKey.split('|')));
  }, [ctx, offerKey]);

  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const pick = (card) => {
    if (picked.current || !card) return;
    picked.current = true;
    setChosen(card.id);
    uiSound(ctx, 'reward', { el: card.id });
    timer.current = setTimeout(() => chooseBlessing(ctx, card), reduced ? 90 : CHOOSE_MS);
  };
  useMenuInput({
    game,
    menu: 'offer',
    rootRef: root,
    onKey: (e) => {
      const i = DIGITS[e.code];
      if (i == null || !offer[i]) return false;
      root.current?.querySelectorAll('.ew-card')[i]?.focus();
      pick(offer[i]);
      return true;
    },
  });
  const portrait = giver && giver !== 'soma' ? `${ART}/portraits/${giver}.webp` : null;
  return (
    <div className={`ew-menu ew-offer ${chosen ? 'is-choosing' : ''}`} ref={root} style={paletteVars(giver)}>
      <div className="ew-scrim" />
      <div className="ew-offer-wash" aria-hidden="true" />
      {portrait && <img className="ew-offer-portrait ew-anim" src={portrait} alt="" draggable="false" />}
      {giver === 'soma' && (
        <span className="ew-offer-vessel ew-anim" aria-hidden="true">
          <ArtIcon url={iconUrl('currency', 'soma')} />
        </span>
      )}
      <div className="ew-offer-main">
        {giver && <GiverHead giver={giver} kind={kind} offer={offer} />}
        <div className="ew-cards" role="group" aria-label="Choose a blessing">
          {offer.length ? (
            offer.map((c, i) => (
              <OfferCard
                key={c.id || i}
                card={c}
                index={i}
                device={device}
                onPick={pick}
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
        {offer.length > 0 && <Hints device={device} n={offer.length} />}
      </div>
    </div>
  );
}
