// The blessing choice (UI agent), menu 'offer' with snapshot `offer: [{ id, giver, side, name, text, rarity, slot?, level? }]`:
// three cards like concept 08: the giver's painted face, name, the blessing, its slot and rarity; Deva cards gold and blue, Asura violet.
// Pick: click / tap, 1 2 3, arrows + Enter, d-pad + A.  -> ctx.run.choose(id), then the menu closes (if the run has not moved on already).
import { useRef } from 'react';
import { Icon, castIcon } from '../Icons.jsx';
import { ELEMENTS, SIDES, SLOTS, giverInfo, rarityInfo } from '../art.js';
import { blessingElement } from '../format.js';
import { useMenuInput } from '../useMenuInput.js';
import { MenuTitle } from './Frame.jsx';

const DIGITS = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 };

/** Pick a card once: the run's choose(), then close the offer unless the run already opened something else. */
export function chooseBlessing(ctx, card) {
  if (!card) return false;
  ctx.emit?.('ui:choose', { id: card.id, giver: card.giver });
  ctx.run?.choose?.(card.id);
  if (ctx.state?.menu === 'offer') ctx.closeMenu?.();
  return true;
}

export function OfferCard({ card, index, device, onPick }) {
  const giver = giverInfo(card.giver);
  const side = SIDES[card.side] || SIDES[giver.side];
  const rarity = rarityInfo(card.rarity);
  const el = blessingElement(card);
  const slot = SLOTS[card.slot] || null;
  return (
    <button
      type="button"
      className={`ew-card is-${side.id} is-${rarity.id}`}
      style={{ '--rar': rarity.color, '--el': ELEMENTS[el]?.color, '--side': side.color }}
      onClick={() => onPick(card)}
      data-autofocus={index === 0 ? '' : undefined}
      data-ui={`offer-${card.id}`}
    >
      {device === 'kb' && <span className="ew-card-num">{index + 1}</span>}
      <span className="ew-card-face">
        {giver.face ? <img src={giver.face} alt="" draggable="false" /> : <Icon name={castIcon(el)} size="60%" />}
        <span className="ew-card-el">
          <Icon name={castIcon(el)} size="100%" />
        </span>
      </span>
      <span className="ew-card-giver">
        {giver.name}
        <em>{side.name}</em>
      </span>
      <span className="ew-card-name">{card.name || 'A blessing'}</span>
      {slot && <span className="ew-card-slot">{slot}</span>}
      <span className="ew-card-text">{card.text || ''}</span>
      <span className="ew-card-rarity">
        {rarity.name}
        {card.level > 1 ? ` · level ${card.level}` : ''}
      </span>
    </button>
  );
}

export default function Offer({ game, snap, device }) {
  const ctx = game.ctx;
  const root = useRef(null);
  const picked = useRef(false);
  const offer = Array.isArray(snap.offer) ? snap.offer.slice(0, 3) : [];
  const pick = (card) => {
    if (picked.current) return;
    picked.current = chooseBlessing(ctx, card);
  };
  useMenuInput({
    game,
    menu: 'offer',
    rootRef: root,
    onKey: (e) => {
      const i = DIGITS[e.code];
      if (i == null || !offer[i]) return false;
      pick(offer[i]);
      return true;
    },
  });
  return (
    <div className="ew-menu ew-offer" ref={root}>
      <MenuTitle title="Choose a blessing" sub="It stays with you for the rest of the run." />
      <div className="ew-cards">
        {offer.length ? (
          offer.map((c, i) => <OfferCard key={c.id || i} card={c} index={i} device={device} onPick={pick} />)
        ) : (
          <div className="ew-empty">
            <p>The shrine is silent.</p>
            <button type="button" className="ew-btn" onClick={() => ctx.closeMenu()} data-autofocus>
              Continue
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
